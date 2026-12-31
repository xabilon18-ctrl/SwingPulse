"""Which Capital.com markets match the Yahoo futures the app reads (2026-12-31)?

Yahoo stopped sending bars for 20 futures on 2026-12-30. For each future this
searches Capital.com's markets and compares every candidate with the app's own
cached bars: level ratio, hourly and daily return correlation, how current its
last 5m bar is, its hours, and how far back it goes. Read-only: session, markets and prices.
Prints no credential, token or account detail (the Actions logs are public).

    python3 tools/check_capital_futures.py <cache_dir>
"""
from __future__ import annotations

import os
import sys
from datetime import datetime, timedelta, timezone

import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import capital_feed  # noqa: E402

# Yahoo symbol -> (epics to try, words to search for)
FUTURES = {
    'GC=F': (['GOLD'], ['Gold']), 'SI=F': (['SILVER'], ['Silver']),
    'HG=F': (['COPPER'], ['Copper']), 'PL=F': (['PLATINUM'], ['Platinum']),
    'PA=F': (['PALLADIUM'], ['Palladium']), 'CL=F': (['OIL_CRUDE'], ['Crude Oil']),
    'BZ=F': (['OIL_BRENT'], ['Brent']), 'NG=F': (['NATURALGAS'], ['Natural Gas']),
    'RB=F': (['GASOLINE'], ['Gasoline']), 'HO=F': (['HEATINGOIL'], ['Heating Oil']),
    'ZC=F': (['CORN'], ['Corn']), 'ZW=F': (['WHEAT'], ['Wheat']),
    'ZS=F': (['SOYBEAN'], ['Soybean']), 'ZO=F': (['OATS'], ['Oat']),
    'CT=F': (['COTTON'], ['Cotton']), 'CC=F': (['COCOA', 'USCOCOA'], ['Cocoa']),
    'KC=F': (['COFFEEARABICA'], ['Coffee']), 'SB=F': (['SUGAR'], ['Sugar']),
    'ES=F': (['US500'], []), 'NQ=F': (['US100'], []), 'YM=F': (['US30'], []),
    'RTY=F': (['RTY', 'US2000'], ['Russell']), 'NKD=F': (['J225', 'JP225'], ['Japan 225']),
}
CASH = {'ES=F': '^GSPC', 'NQ=F': '^NDX', 'YM=F': '^DJI', 'RTY=F': '^RUT', 'NKD=F': '^N225'}
TYPES = {'COMMODITIES', 'INDICES'}


def cached(cache: str, ticker: str, suffix: str = '') -> pd.Series:
    os.environ.setdefault('CACHE_DIR', cache)
    import data_fetcher
    name = os.path.basename(data_fetcher._cache_path(ticker, suffix=suffix))
    path = os.path.join(cache, name)
    if not os.path.exists(path):
        return pd.Series(dtype=float)
    s = pd.read_parquet(path)['Close'].dropna()
    if s.index.tz is not None:
        s.index = s.index.tz_convert('UTC').tz_localize(None)
    return s[~s.index.duplicated(keep='last')]


def against(cap: pd.Series, own: pd.Series) -> str:
    both = pd.concat([cap.rename('c'), own.rename('y')], axis=1).dropna()
    if len(both) < 10:
        return f'{len(both)} shared'
    r = both['c'] / both['y']
    corr = both.pct_change().dropna().corr().iloc[0, 1]
    return (f'{len(both)} shared, ratio {r.median():.4f} (last {r.iloc[-1]:.4f}, '
            f'{r.min():.4f}-{r.max():.4f}), corr {corr:.3f}')


def naive(s: pd.Series) -> pd.Series:
    if s.index.tz is not None:
        s.index = s.index.tz_convert('UTC').tz_localize(None)
    return s


def main() -> int:
    cache = os.path.abspath(sys.argv[1])
    s = capital_feed.Session()
    try:
        print(f'Login OK on the {s.login()} host')
    except capital_feed.CapitalError as exc:
        print(f'FAIL: {exc}')
        return 1
    now = datetime.now(timezone.utc)
    print(f'now {now:%Y-%m-%d %H:%M} UTC')
    for ysym, (epics, words) in FUTURES.items():
        tried, names = list(epics), {}
        for w in words:
            try:
                for m in s.search(w):
                    if m.get('instrumentType') in TYPES:
                        names[m['epic']] = m.get('instrumentName')
                        if m['epic'] not in tried:
                            tried.append(m['epic'])
            except capital_feed.CapitalError as exc:
                print(f'  search {w}: {exc}')
        h1, d1 = cached(cache, ysym, '1h'), cached(cache, CASH.get(ysym, ysym))
        print(f'\n=== {ysym}: cached 1h {len(h1)} to {h1.index[-1] if len(h1) else "-"}; '
              f'daily {len(d1)} to {d1.index[-1] if len(d1) else "-"}; candidates {names}')
        for epic in tried[:6]:
            try:
                got = s.market(epic)
                inst, snap = got.get('instrument', {}), got.get('snapshot', {})
                five = capital_feed.frame(s.raw_prices(epic, '5m', count=300), '5m')
                hour = naive(capital_feed.frame(s.raw_prices(epic, '1h'), '1h')['Close'])
                day = naive(capital_feed.frame(s.raw_prices(epic, '1d'), '1d')['Close'])
            except capital_feed.CapitalError as exc:
                print(f'  {epic}: {exc}')
                continue
            far = {}
            for iv, days in (('1h', 725), ('5m', 58), ('1d', 5000)):
                a = now - timedelta(days=days)
                try:
                    far[iv] = len(s.raw_prices(epic, iv, a, a + timedelta(days=3 if iv != '1d' else 9), count=20)) > 0
                except capital_feed.CapitalError:
                    far[iv] = False
            print(f'  {epic}: {inst.get("name")} [{inst.get("type")}] {inst.get("currency")} expiry {inst.get("expiry")} '
                  f'{snap.get("marketStatus")} delay {snap.get("delayTime")} bid {snap.get("bid")} ask {snap.get("offer")}; '
                  f'last 5m {five.index[-1] if len(five) else "-"}; history {far}')
            print(f'     1h vs {ysym}: {against(hour, h1)}')
            print(f'     1d vs {CASH.get(ysym, ysym)}: {against(day, d1)}')
            print(f'     hours {inst.get("openingHours")}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
