"""Branch-only: download the 20 markets from Capital.com and compare with what the app has. Publishes nothing."""
import concurrent.futures as cf
import os
import sys
import time
import warnings
warnings.filterwarnings('ignore')
sys.path[:0] = [os.path.dirname(os.path.dirname(os.path.abspath(__file__))), os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'webapp')]
import numpy as np
import pandas as pd
import capital_feed
import chart_feed
import data_fetcher as d
from config import CAPITAL_SOURCE

T = [t for t in CAPITAL_SOURCE if t.endswith('=F') or t in ('^GSPC', '^NDX', '^DJI', '^RUT', '^N225')]
keys = {k: os.environ[k] for k in capital_feed.ENV_KEYS}


def old(fn, t):
    for k in keys:
        os.environ[k] = ''
    try:
        return fn(t)
    finally:
        os.environ.update(keys)


before = {t: (old(d.load_1h, t), old(d.load_5m, t)) for t in T}
t0 = time.time()
jobs = [(f, CAPITAL_SOURCE[t]) for t in T for f in (d.fetch_hourly, d.fetch_5m)]
with cf.ThreadPoolExecutor(8) as ex:
    list(ex.map(lambda j: j[0](j[1]), jobs))
print(f'DOWNLOAD {len(jobs)} files in {time.time() - t0:.0f}s', flush=True)
for t in T:
    h, m = d.load_1h(t), d.load_5m(t)
    raw = d._read_5m_raw(CAPITAL_SOURCE[t], suffix='1h')
    o1, o5 = before[t]
    out = [f'{t:6} 1h {len(h)} from {h.index[0].date()} | 5m {len(m)} from {m.index[0].date()} to {m.index[-1]}']
    for lab, new, was in (('1h', h, o1), ('5m', m, o5)):
        j = pd.concat([new['Close'].rename('n'), was['Close'].rename('w')], axis=1).dropna()
        r = (j.n / j.w)
        rec = r[r.index >= r.index[-1] - pd.Timedelta(days=60)]
        out.append(f'{lab} new/old last {r.iloc[-1]:.4f} 60d {rec.quantile(.05):.4f}..{rec.median():.4f}..{rec.quantile(.95):.4f} all {r.quantile(.05):.4f}..{r.quantile(.95):.4f}')
    day = d.scale_daily(t, pd.read_parquet(d._cache_path(t)))['Close'].dropna()
    c = h['Close'].groupby(d._trade_dates(h.index)).last()
    g = (c / day.reindex(c.index)).dropna()
    out.append(f'vs Daily close: 60d {g.tail(60).quantile(.05):.4f}..{g.tail(60).median():.4f}..{g.tail(60).quantile(.95):.4f} all {g.quantile(.05):.4f}..{g.quantile(.95):.4f}')
    s = np.log(d.continuous(h)['Close']).diff().abs()
    so = np.log(d.continuous(o1)['Close']).diff().abs()
    out.append(f'biggest 1h step {s.max():.3f} at {s.idxmax()} (old {so.max():.3f} at {so.idxmax()}); Roll {"Roll" in h.columns}; raw last {raw["Close"].iloc[-1]:.5g}')
    print('\n   '.join(out))
    q = chart_feed._quote_one(d.CACHE_DIR, t)
    q['oh'] = bool(q.get('oh'))
    print('   QUOTE', q, flush=True)
cu = d.load_5m('HG=F')['Close']
print('COPPER around the jump:', cu[(cu.pct_change().abs() > .01) & (cu.index > '2026-12-28')].round(3).to_dict())
s = capital_feed._session
got = s.get('markets', epics='GOLD,US500,USCOTTON')
print('KEYS', {k: type(v).__name__ for k, v in got.items()})
print('SNAP', [m.get('snapshot') for m in got.get('marketDetails', [])], [list(m) for m in got.get('marketDetails', [])][:1])
capital_feed.RESOLUTION['1m'] = 'MINUTE'
capital_feed.RESOLUTION['15m'] = 'MINUTE_15'
now = pd.Timestamp.now(tz='UTC').to_pydatetime()
for iv, n in (('1m', 990), ('15m', 96)):
    t0 = time.time()
    rows = s.raw_prices('GOLD', iv, now - pd.Timedelta(minutes=n * int(iv[:-1])), now)
    print('BARS', iv, len(rows), f'{time.time() - t0:.2f}s', rows[-1])
