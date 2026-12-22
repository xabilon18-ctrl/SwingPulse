"""Check the Capital.com index feed (2026-12-21).

Logs in with the CAPITAL_* secrets and reports, for each index the app reads
from Capital.com (config.CAPITAL_SOURCE) plus a few candidates: trading hours,
which UTC hours have hourly bars, how far back HOUR, MINUTE_5 and DAY history
reach, with --download the app's own full download (two years of 1h, 60 days
of 5m) and how long it takes, and with --level how far its hourly closes sit from Yahoo's cash
index over the hours both trade. Read-only: session, markets and prices only.

Prints nothing secret: no credential, token, account id or balance (the
repository and its Actions logs are public). Exits 1 when the login fails or
an epic in config.CAPITAL_SOURCE returns no recent hourly bars.

    python3 tools/check_capital_feed.py [--level] [--download] [--list-indices]
"""
from __future__ import annotations

import os
import sys
import time
from collections import Counter
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import capital_feed  # noqa: E402
from config import CAPITAL_SOURCE  # noqa: E402

CANDIDATES = {}
DEPTH = {'1h': [60, 240, 365, 729], '5m': [7, 30, 60], '1d': [365 * 5, 365 * 10, 365 * 20]}
WINDOW_DAYS = {'1h': 5, '5m': 1, '1d': 5}   # under 1,000 bars, the API's cap


def has_bars(s: capital_feed.Session, epic: str, interval: str, days_ago: int) -> str:
    start = datetime.now(timezone.utc) - timedelta(days=days_ago)
    try:
        rows = s.raw_prices(epic, interval, start, start + timedelta(days=WINDOW_DAYS[interval]), count=10)
    except capital_feed.CapitalError as exc:
        return f'no ({exc})'
    return 'yes' if rows else 'no (empty)'


def level_gap(ticker: str, recent) -> str:
    """Median (Capital - Yahoo cash) over hourly closes both printed."""
    try:
        import yfinance as yf
        cash = yf.Ticker(ticker).history(period='30d', interval='1h')['Close']
    except Exception as exc:
        return f'Yahoo unavailable ({type(exc).__name__})'
    if cash.empty:
        return 'Yahoo returned nothing'
    cash.index = cash.index.tz_convert('UTC').floor('h')
    both = recent['Close'].to_frame('c').join(cash.rename('y'), how='inner').dropna()
    if both.empty:
        return 'no shared hours'
    gap = both['c'] - both['y']
    pct = gap / both['y'] * 100
    return (f'{len(both)} shared hours; median gap {gap.median():+.2f} ({pct.median():+.3f}%), '
            f'range {pct.min():+.3f}% to {pct.max():+.3f}%')


def list_indices(s: capital_feed.Session) -> None:
    """Every index market Capital.com lists, from its market navigation tree."""
    try:
        top = s.get('marketnavigation').get('nodes', [])
    except capital_feed.CapitalError as exc:
        print(f'market navigation: {exc}')
        return
    print('Top-level nodes: ' + ', '.join(f"{n.get('name')} [{n.get('id')}]" for n in top))
    queue = [n for n in top if 'indic' in (n.get('name') or '').lower()]
    seen, markets = set(), {}
    while queue and len(seen) < 60:
        node = queue.pop(0)
        if node.get('id') in seen:
            continue
        seen.add(node.get('id'))
        try:
            got = s.get(f"marketnavigation/{node['id']}", limit=500)
        except capital_feed.CapitalError as exc:
            print(f"  node {node.get('name')}: {exc}")
            continue
        queue += got.get('nodes', [])
        for m in got.get('markets', []):
            markets[m.get('epic')] = m
    print(f'{len(markets)} index markets in {len(seen)} nodes:')
    for epic, m in sorted(markets.items()):
        print(f"  {epic} | {m.get('instrumentName')} | {m.get('instrumentType')} | {m.get('marketStatus')}")
    print()


def compare(s: capital_feed.Session, epic: str, symbol: str) -> str:
    """How closely a Capital.com epic tracks a Yahoo symbol, hourly."""
    import yfinance as yf
    try:
        cap = capital_feed.frame(s.raw_prices(epic, '1h'), '1h')['Close']
    except capital_feed.CapitalError as exc:
        return f'{epic}: {exc}'
    y = yf.Ticker(symbol).history(period='60d', interval='1h')
    if y.empty:
        return f'{symbol}: Yahoo returned nothing'
    yc = y['Close'].copy()
    yc.index = yc.index.tz_convert('UTC').floor('h')
    both = cap.to_frame('c').join(yc[~yc.index.duplicated(keep='last')].rename('y'), how='inner').dropna()
    if len(both) < 10:
        return f'{epic} vs {symbol}: only {len(both)} shared hours'
    ratio = (both['c'] / both['y']).median()
    corr = both.pct_change().dropna().corr().iloc[0, 1]
    return (f'{epic} vs {symbol}: {len(both)} shared hours; level ratio {ratio:.4f} '
            f'(gap {(ratio - 1) * 100:+.2f}%); hourly-return correlation {corr:.3f}')


def sgx_front_symbol() -> str:
    """The SGX FTSE China A50 future CHINA50 reads now: the candidate month
    with the most volume over the last 5 days."""
    import yfinance as yf
    from data_fetcher import sgx_candidates
    best, vol = None, -1.0
    for sym in sgx_candidates('CN'):
        h = yf.Ticker(sym).history(period='5d', interval='1h')
        v = float(h['Volume'].sum()) if not h.empty else 0.0
        if v > vol:
            best, vol = sym, v
    return best


def main() -> int:
    if not capital_feed.configured():
        print('FAIL: CAPITAL_API_KEY / CAPITAL_API_PASSWORD / CAPITAL_IDENTIFIER not all set')
        return 1
    s = capital_feed.Session()
    try:
        where = s.login()
    except capital_feed.CapitalError as exc:
        print(f'FAIL: {exc}')
        return 1
    print(f'Login OK on the {where.upper()} host\n')
    if '--raw-daily' in sys.argv:
        for epic in ('SG25', 'DE40', 'US100'):
            rows = s.raw_prices(epic, '1d', count=4)
            for r in rows:
                print(f"  {epic} DAY snapshotTime={r.get('snapshotTime')} snapshotTimeUTC={r.get('snapshotTimeUTC')} "
                      f"close={r.get('closePrice')}")
            for years in (8, 10, 12, 14, 16, 18):
                print(f'  {epic} daily {years}y back: {has_bars(s, epic, "1d", int(years * 365.25))}')
        h = capital_feed.frame(s.raw_prices('SG25', '1h', count=30), '1h')
        print('  SG25 last hourly bars:', [f"{t:%a %H:%M}={c:.2f}" for t, c in h['Close'].tail(6).items()])
        return 0
    if '--compare' in sys.argv:
        front = sgx_front_symbol()
        print(f'CHINA50 front contract: {front}')
        for epic, symbol in (('CN50', front), ('SG25', '^STI'), ('HK50', '^HSCE'), ('HK50', '^HSI')):
            print('  ' + compare(s, epic, symbol))
        for epic in ('CHINAH', 'HSCEI', 'CN_H', 'CHINA_H', 'HKCH', 'CN50H', 'CA60', 'CAN60', 'TW', 'TWN', 'SG30', 'SGX30'):
            try:
                inst = s.market(epic).get('instrument', {})
                print(f'  epic {epic}: {inst.get("name")} ({inst.get("type")})')
            except capital_feed.CapitalError as exc:
                print(f'  epic {epic}: {str(exc).split(" from ")[0]}')
        for term in ('H-Shares', 'H Shares', 'HSCEI', 'Enterprises', 'China H', 'Canada', 'Taiwan', 'Singapore'):
            try:
                hits = s.search(term)
            except capital_feed.CapitalError as exc:
                hits, term = [], f'{term} ({exc})'
            print(f'  search {term!r}: ' + (', '.join(f"{m.get('epic')}={m.get('instrumentName')} [{m.get('instrumentType')}]"
                                                    for m in hits[:8]) or 'none'))
        return 0
    if '--list-indices' in sys.argv:
        list_indices(s)
        for term in ('Canada', 'Toronto', 'South Africa', 'Taiwan', 'China H', 'Hang Seng China', 'Singapore',
                     'Straits', 'India', 'Korea', 'Japan', 'China A50', 'New Zealand'):
            try:
                hits = [m for m in s.search(term) if m.get('instrumentType') == 'INDICES']
            except capital_feed.CapitalError as exc:
                hits, term = [], f'{term} ({exc})'
            print(f'search {term!r}: ' + (', '.join(f"{m.get('epic')}={m.get('instrumentName')}" for m in hits) or 'none'))
        return 0

    failed = []
    for ticker, source in {**CAPITAL_SOURCE, **CANDIDATES}.items():
        epic = capital_feed.epic(source)
        print(f'=== {ticker} -> {epic}{"" if ticker in CAPITAL_SOURCE else "  (candidate)"}')
        try:
            inst = s.market(epic).get('instrument', {})
            print(f'  {inst.get("name")}; currency {inst.get("currency")}; '
                  f'opening hours {inst.get("openingHours")}')
            recent = capital_feed.frame(s.raw_prices(epic, '1h'), '1h')
        except capital_feed.CapitalError as exc:
            print(f'  FAIL: {exc}\n')
            failed.append(ticker) if ticker in CAPITAL_SOURCE else None
            continue
        if recent.empty:
            print('  FAIL: no recent hourly bars\n')
            failed.append(ticker) if ticker in CAPITAL_SOURCE else None
            continue
        weekday = recent[recent.index.day_of_week < 5]
        hours = Counter(weekday.index.hour)
        days = max(1, weekday.index.normalize().nunique())
        print(f'  latest hourly bars: {len(recent)} to {recent.index[-1]}; last close {recent["Close"].iloc[-1]:.2f}; '
              f'{len(weekday) / days:.1f} weekday bars a day; UTC hours ' + ' '.join(f'{h:02d}' for h in sorted(hours)))
        for interval, days_list in DEPTH.items():
            print(f'  {interval} history: ' + ', '.join(
                f'{d}d {has_bars(s, epic, interval, d)}' for d in days_list))
        if '--download' in sys.argv:
            for interval in ('1h', '5m'):
                for n in (1000, 999, 750, 500):
                    end = datetime.now(timezone.utc) - timedelta(days=2)
                    try:
                        s.raw_prices(epic, interval, end - capital_feed.STEP[interval] * n, end, count=5)
                        verdict = 'ok'
                    except capital_feed.CapitalError as exc:
                        verdict = str(exc).split(' from ')[0]
                    print(f'  window {interval} x{n}: {verdict}')
            for interval, period in (('1h', 'max'), ('5m', '60d')):
                t0 = time.time()
                try:
                    df = capital_feed.download(source, interval, period=period)
                    print(f'  download {interval} {period}: {len(df)} bars, {df.index[0]} to {df.index[-1]}, '
                          f'{time.time() - t0:.1f}s')
                except capital_feed.CapitalError as exc:
                    print(f'  download {interval} {period}: FAIL {exc}')
                    failed.append(ticker)
        if '--level' in sys.argv:
            print(f'  level vs Yahoo {ticker}: {level_gap(ticker, recent)}')
        print()

    if failed:
        print('FAIL: no data for ' + ', '.join(failed))
        return 1
    print('OK: every configured epic answered')
    return 0


if __name__ == '__main__':
    sys.exit(main())
