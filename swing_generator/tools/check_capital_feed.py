"""Probe the Capital.com feed before the engine depends on it (2026-12-21).

Logs in with the CAPITAL_* secrets, finds Capital.com's code (epic) for each
index the app charts on exchange-hours data, and reports for each one:
its trading hours, which UTC hours actually have hourly bars, and how far back
the HOUR and DAY history reaches. Read-only: session, markets and prices only.

Prints nothing secret: no credential, token, account id or balance (the
repository and its Actions logs are public).

    python3 tools/check_capital_feed.py
"""
from __future__ import annotations

import os
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import capital_feed  # noqa: E402

# Yahoo ticker -> search terms, most specific first.
WANTED = {
    '^GDAXI': ['Germany 40', 'DAX'],
    '^STOXX50E': ['EU Stocks 50', 'Euro Stoxx 50', 'Europe 50'],
    '^FTSE': ['UK 100', 'FTSE 100'],
    '^FCHI': ['France 40', 'CAC 40'],
    '^IBEX': ['Spain 35', 'IBEX'],
    '^AEX': ['Netherlands 25', 'AEX'],
    'FTSEMIB.MI': ['Italy 40', 'FTSE MIB'],
    '^SSMI': ['Switzerland 20', 'SMI'],
    '^GSPTSE': ['Canada 60', 'TSX'],
    '^TWII': ['Taiwan', 'Taiwan Index'],
    '^HSI': ['Hong Kong 50', 'Hang Seng'],
    '^HSCE': ['China H-Shares', 'Hang Seng China Enterprises', 'China H'],
    '^STI': ['Singapore 30', 'Singapore'],
    '^AXJO': ['Australia 200', 'ASX 200'],
    '^J200.JO': ['South Africa 40', 'SA 40'],
    '2822.HK': ['China A50', 'China 50'],
    '^NDX': ['US Tech 100', 'US 100', 'Nasdaq 100'],     # reference: compare with NQ=F
}
DEPTH_DAYS_HOUR = [60, 120, 240, 365, 540, 729]
DEPTH_DAYS_DAY = [365 * 3, 365 * 6, 365 * 10, 365 * 15, 365 * 20]


def pick(markets: list[dict]) -> dict | None:
    """The spot index CFD: type INDICES, not a dated future."""
    for m in markets:
        name = (m.get('instrumentName') or '').lower()
        if m.get('instrumentType') == 'INDICES' and 'future' not in name and 'expir' not in name:
            return m
    return None


def has_bars(s: capital_feed.Session, epic: str, interval: str, days_ago: int) -> str:
    start = datetime.now(timezone.utc) - timedelta(days=days_ago)
    try:
        rows = s.raw_prices(epic, interval, start, start + timedelta(days=5), count=10)
    except capital_feed.CapitalError as exc:
        return f'no ({exc})'
    return 'yes' if rows else 'no (empty)'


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

    found = {}
    for ticker, terms in WANTED.items():
        print(f'=== {ticker}')
        chosen = None
        for term in terms:
            try:
                markets = s.search(term)
            except capital_feed.CapitalError as exc:
                print(f'  search {term!r}: {exc}')
                continue
            for m in markets[:6]:
                print(f'  search {term!r}: {m.get("epic")} | {m.get("instrumentName")} | '
                      f'{m.get("instrumentType")} | {m.get("marketStatus")}')
            chosen = pick(markets)
            if chosen:
                break
        if not chosen:
            print('  -> NO INDEX CFD FOUND\n')
            continue
        epic = chosen['epic']
        found[ticker] = epic
        print(f'  -> using {epic} ({chosen.get("instrumentName")})')
        try:
            info = s.market(epic)
            inst = info.get('instrument', {})
            print(f'  currency {inst.get("currency")}; opening hours {inst.get("openingHours")}')
        except capital_feed.CapitalError as exc:
            print(f'  market details: {exc}')
        try:
            recent = capital_feed.frame(s.raw_prices(epic, '1h'), '1h')
        except capital_feed.CapitalError as exc:
            print(f'  latest hourly bars: {exc}\n')
            continue
        if recent.empty:
            print('  latest hourly bars: none\n')
            continue
        weekday = recent[recent.index.dayofweek < 5]
        hours = Counter(weekday.index.hour)
        days = max(1, weekday.index.normalize().nunique())
        print(f'  latest 1000 hourly bars: {len(recent)} from {recent.index[0]} to {recent.index[-1]}; '
              f'last close {recent["Close"].iloc[-1]:.2f}')
        print(f'  weekday bars per day: {len(weekday) / days:.1f}; UTC hours present: '
              + ' '.join(f'{h:02d}' for h in sorted(hours)))
        print('  hourly history reaches back: ' + ', '.join(
            f'{d}d {has_bars(s, epic, "1h", d)}' for d in DEPTH_DAYS_HOUR))
        print('  daily history reaches back: ' + ', '.join(
            f'{d // 365}y {has_bars(s, epic, "1d", d)}' for d in DEPTH_DAYS_DAY))
        print()

    print('SUMMARY: ' + ', '.join(f'{t}={e}' for t, e in found.items()))
    missing = [t for t in WANTED if t not in found]
    if missing:
        print('NOT FOUND: ' + ', '.join(missing))
    return 0


if __name__ == '__main__':
    sys.exit(main())
