"""Index CFD prices from Capital.com's public API (read-only use).

User, 2026-12-21: the EU indices (DAX, Euro Stoxx 50, FTSE ...) only have
exchange-hours bars on Yahoo, while the US indices are charted on their
nearly-24h futures. OANDA does not take South African residents, so the
round-the-clock EU index prices come from a Capital.com DEMO account instead
(its index CFDs trade Sunday night to Friday evening).

Credentials come from three GitHub repository secrets, passed in as
environment variables: CAPITAL_API_KEY, CAPITAL_API_PASSWORD (the key's own
custom password) and CAPITAL_IDENTIFIER (the login email). Every Capital.com
key can trade; this module only ever calls the session, markets and prices
endpoints. Nothing here may print a credential, a token or account details:
the repository is public, and so are its Actions logs.

Frames follow Yahoo's conventions, as exchange_feed's do: intraday bars on
tz-aware UTC instants, daily bars on a tz-naive UTC date, columns
Open/High/Low/Close/Volume. Prices are the bid/ask MID.
"""
from __future__ import annotations

import functools
import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

import pandas as pd

from config import CAPITAL_SCALE

DEMO_URL = 'https://demo-api-capital.backend-capital.com/api/v1'
LIVE_URL = 'https://api-capital.backend-capital.com/api/v1'
PRICES_MAX = 1000                 # bars per /prices request (API maximum)
WINDOW_BARS = 990                 # a request's span in bars: 999 passes, 1,000 is refused (2026-12-21)
PAUSE = 0.15                      # the limit is 10 requests/s per endpoint
RESOLUTION = {'1d': 'DAY', '1h': 'HOUR', '5m': 'MINUTE_5'}
STEP = {'1d': timedelta(days=1), '1h': timedelta(hours=1), '5m': timedelta(minutes=5)}
ENV_KEYS = ('CAPITAL_API_KEY', 'CAPITAL_API_PASSWORD', 'CAPITAL_IDENTIFIER')


class CapitalError(ValueError):
    """A refused or failed Capital.com request. Carries no credentials."""


def configured() -> bool:
    return all(os.environ.get(k) for k in ENV_KEYS)


def epic(source: str) -> str:
    """'CAPITAL:DE40' -> 'DE40'."""
    return source.split(':', 1)[1]


def _fmt(ts: datetime) -> str:
    """The API's date format: YYYY-MM-DDTHH:MM:SS, UTC, no zone suffix."""
    return ts.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S')


class Session:
    """One logged-in session. Tokens live only in this object."""

    def __init__(self, base: str | None = None):
        self.base = base
        self._headers: dict[str, str] = {}
        self._lock = threading.RLock()
        self._next = 0.0

    def _request(self, method: str, url: str, body: dict | None = None,
                 headers: dict | None = None, attempts: int = 4):
        data = json.dumps(body).encode() if body is not None else None
        hdrs = {'Accept': 'application/json', 'Content-Type': 'application/json',
                'User-Agent': 'SwingPulse/1.0', **(headers or {})}
        for attempt in range(attempts):
            req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
            try:
                with urllib.request.urlopen(req, timeout=30) as resp:
                    return json.loads(resp.read() or b'{}'), resp.headers
            except urllib.error.HTTPError as exc:
                try:
                    detail = json.loads(exc.read() or b'{}').get('errorCode', '')
                except Exception:
                    detail = ''
                if exc.code not in (429, 500, 502, 503, 504) or attempt == attempts - 1:
                    raise CapitalError(f'HTTP {exc.code} {detail}'.strip()
                                       + f' from {url.split("?")[0].split("/api/v1")[-1]}') from None
                wait = 2 ** attempt
            except (urllib.error.URLError, TimeoutError) as exc:
                if attempt == attempts - 1:
                    raise CapitalError(f'{type(exc).__name__} from '
                                       f'{url.split("?")[0].split("/api/v1")[-1]}') from None
                wait = 2 ** attempt
            time.sleep(min(wait, 20))
        return None, None

    def login(self) -> str:
        """Open a session on the demo host, else the live host. Returns 'demo'
        or 'live'. Raises CapitalError naming each host's refusal."""
        if not configured():
            raise CapitalError('Capital.com secrets are not set')
        body = {'identifier': os.environ['CAPITAL_IDENTIFIER'],
                'password': os.environ['CAPITAL_API_PASSWORD'],
                'encryptedPassword': False}
        key = {'X-CAP-API-KEY': os.environ['CAPITAL_API_KEY']}
        hosts = [self.base] if self.base else [DEMO_URL, LIVE_URL]
        refusals = []
        for base in hosts:
            try:
                _, headers = self._request('POST', f'{base}/session', body, key, attempts=2)
            except CapitalError as exc:
                refusals.append(f'{"demo" if base == DEMO_URL else "live"}: {exc}')
                continue
            cst, token = headers.get('CST'), headers.get('X-SECURITY-TOKEN')
            if cst and token:
                self.base = base
                self._headers = {'CST': cst, 'X-SECURITY-TOKEN': token}
                return 'demo' if base == DEMO_URL else 'live'
            refusals.append('no session tokens in the reply')
        raise CapitalError('login refused — ' + '; '.join(refusals))

    def _turn(self) -> dict:
        """Wait for this thread's turn to start a request; the session's headers."""
        with self._lock:
            if not self._headers:
                self.login()
            time.sleep(max(0.0, self._next - time.monotonic()))
            self._next = time.monotonic() + PAUSE
            return self._headers

    def get(self, path: str, **params):
        """GET, started at least PAUSE apart across threads (the API allows 10 a
        second; waiting for each answer took 17+ minutes for 20 new markets,
        2026-12-31), logging in again once if the session has expired (it
        lapses after 10 minutes without a request)."""
        query = urllib.parse.urlencode({k: v for k, v in params.items() if v is not None})
        used = self._turn()
        url = f'{self.base}/{path}' + (f'?{query}' if query else '')
        try:
            payload, _ = self._request('GET', url, headers=used)
        except CapitalError as exc:
            if 'HTTP 401' not in str(exc):
                raise
            with self._lock:
                if self._headers is used:      # not renewed by another thread meanwhile
                    self.login()
            payload, _ = self._request('GET', url, headers=self._turn())
        return payload or {}

    def search(self, term: str) -> list[dict]:
        return self.get('markets', searchTerm=term).get('markets', [])

    def market(self, epic: str) -> dict:
        return self.get(f'markets/{urllib.parse.quote(epic)}')

    def raw_prices(self, epic: str, interval: str, start: datetime | None = None,
                   end: datetime | None = None, count: int = PRICES_MAX) -> list[dict]:
        return self.get(f'prices/{urllib.parse.quote(epic)}', resolution=RESOLUTION[interval],
                        max=count, **{'from': _fmt(start) if start else None,
                                      'to': _fmt(end) if end else None}).get('prices', [])

    def download(self, epic: str, interval: str, start: datetime, end: datetime) -> pd.DataFrame:
        """Bars between start and end, in windows of WINDOW_BARS bars."""
        rows, cursor = [], start
        end = min(end, datetime.now(timezone.utc))
        while cursor < end:
            upto = min(cursor + STEP[interval] * WINDOW_BARS, end)
            rows += self._window(epic, interval, cursor, upto)
            cursor = upto
        return frame(rows, interval)

    def _window(self, epic: str, interval: str, start: datetime, end: datetime) -> list[dict]:
        """One window's bars. A window with no bars at all (a weekend, a
        holiday, before the history begins) answers 404 error.prices.not-found
        and is empty; one the API finds too long (400 error.invalid.max.daterange,
        as a full 1,000-bar window was on 2026-12-21) is split in half."""
        try:
            return self.raw_prices(epic, interval, start, end)
        except CapitalError as exc:
            if 'not-found' in str(exc):
                return []
            if 'max.daterange' not in str(exc) or end - start <= STEP[interval] * 2:
                raise
        mid = start + (end - start) / 2
        return self._window(epic, interval, start, mid) + self._window(epic, interval, mid, end)


def _mid(side: dict | None) -> float | None:
    if not side:
        return None
    bid, ask = side.get('bid'), side.get('ask')
    if bid is None or ask is None:
        return bid if ask is None else ask
    return (float(bid) + float(ask)) / 2


def frame(prices: list[dict], interval: str) -> pd.DataFrame:
    """/prices rows -> a Yahoo-shaped frame (mid prices)."""
    cols = ['Open', 'High', 'Low', 'Close', 'Volume']
    out = []
    for p in prices:
        stamp = p.get('snapshotTimeUTC') or p.get('snapshotTime')
        o, h, low, c = (_mid(p.get(k)) for k in ('openPrice', 'highPrice', 'lowPrice', 'closePrice'))
        if stamp and None not in (o, h, low, c):
            out.append((stamp, o, h, low, c, float(p.get('lastTradedVolume') or 0)))
    if not out:
        return pd.DataFrame(columns=cols, dtype=float)
    df = pd.DataFrame(out, columns=['t', *cols]).drop_duplicates('t', keep='last')
    index = pd.DatetimeIndex(pd.to_datetime(df.pop('t'), utc=True))
    df.index = index.tz_localize(None).normalize() if interval == '1d' else index
    df.index.name = 'date'
    return df.sort_index().astype(float)


_session: Session | None = None
_session_lock = threading.Lock()


def download(source: str, interval: str, start=None, end=None, period: str | None = None) -> pd.DataFrame:
    """Bars for 'CAPITAL:DE40' between start and end, exchange_feed.download's
    contract: `period` ('60d'; 'max' means two years) replaces start, naive
    datetimes are UTC, and an empty answer raises. One logged-in session is
    shared by every thread of the run."""
    global _session
    if interval not in RESOLUTION:
        raise CapitalError(f'unsupported interval {interval!r} for {source}')

    def _utc(value):
        if value is None:
            return None
        ts = pd.Timestamp(value)
        ts = ts.tz_localize('UTC') if ts.tzinfo is None else ts.tz_convert('UTC')
        return ts.to_pydatetime()

    end = _utc(end) or datetime.now(timezone.utc)
    start = _utc(start)
    if period == 'max':      # Yahoo's word for the whole history: 25 years daily, 2 intraday
        start = end - timedelta(days=9131 if interval == '1d' else 729)
    elif period:
        start = end - timedelta(days=int(period.rstrip('d')))
    if start is None:
        start = end - timedelta(days=729)
    with _session_lock:
        if _session is None:
            _session = Session()
    df = _session.download(epic(source), interval, start, end)
    if df.empty:
        raise CapitalError(f'empty response from {source}')
    k = CAPITAL_SCALE.get(epic(source))
    if k:
        df[['Open', 'High', 'Low', 'Close']] *= k
    return df


DAYS = ('sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat')


def _minutes(hhmm: str, end: bool = False) -> int:
    h, m = (int(x) for x in hhmm.strip().split(':'))
    total = h * 60 + m
    return 1440 if end and total == 0 else total


def session_spans(opening_hours: dict | None) -> list[list[list[int]]] | None:
    """Capital.com's openingHours ({'mon': ['00:00 - 22:00', '22:05 - 00:00'],
    ..., 'zone': 'UTC'}) as minutes of the UTC day, Sunday first:
    [[[1380, 1440]], [[0, 1320], [1325, 1440]], ...]. None if unreadable or
    not in UTC. It is this week's schedule, so holidays are in it."""
    if not opening_hours or opening_hours.get('zone') != 'UTC':
        return None
    try:
        return [[[_minutes(a), _minutes(b, end=True)]
                 for a, b in (span.split('-') for span in opening_hours.get(day) or [])]
                for day in DAYS]
    except (ValueError, AttributeError):
        return None


@functools.lru_cache(maxsize=None)
def opening_hours(source: str) -> tuple | None:
    """This week's trading hours of 'CAPITAL:DE40' as session_spans (a tuple,
    to be cacheable), once per run; None if the request fails."""
    global _session
    try:
        with _session_lock:
            if _session is None:
                _session = Session()
        spans = session_spans(_session.market(epic(source)).get('instrument', {}).get('openingHours'))
    except CapitalError:
        return None
    return tuple(tuple(tuple(x) for x in day) for day in spans) if spans else None
