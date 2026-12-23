"""B2/S2 target-and-stop study (2026-12-15). Results: research/b2_lifecycle_results.txt.

Rules as decided (the December 2026 decisions file, deleted 2026-12-23, in git): the trend is the side of the last
MA500 cross. B2 (uptrend): a close below MA50, then a close back above MA50 that is also above
MA500 and is not itself an MA500 cross. 5-candle gap between B2s, as in the engine. S2 mirrors.
Entry = the B2 close. Everything is judged on closes. Every B2 also ends after 60 candles
(decision 13) and at S1 (a close below MA500).

Stops:    MA50     = a close back below MA50
          low      = a close below the pullback's lowest low (from the first close below MA50
                     to the B2 candle)
          MA250    = a close below MA250
Targets:  prior high = a close above the highest high of the 30 candles before the pullback
          2R / 3R    = a close at entry + 2x / 3x (entry - pullback low)
          none       = only the stop, S1 or 60 candles end it

Baseline: every 5th day in the same trend with a close beyond MA50 (like a B2 close), given the
same stop, S1 and 60-candle limit. Its "pullback low" is the 10-candle low and its "prior
high" the highest high of candles 10-40 back. Compare the "target none" rows, which do not
depend on those two choices.

DECISION (user, 2026-12-15): B2 ends at a B3, a B4, a close below MA250 or S1; no target and
no time limit; it can fire again while the trend lasts (closest row: stop MA250 | target none).
See the December 2026 decisions file, deleted 2026-12-23, in git rule 7.

Run:  python3 research/b2_lifecycle_study.py DATA_DIR   (DATA_DIR as for b1_exit_study.py)
"""
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(__file__))
from b1_exit_study import INSTRUMENTS, START, csv_name, load  # noqa: E402

TIMEOUT = 60
LOOKBACK = 30


def b2_events(d, up):
    s = 1 if up else -1
    c, hi, lo = d.Close.values, d.High.values, d.Low.values
    m50, m500 = d.m50.values, d.m500.values
    trend, armed_at, last, out = 0, None, -99, []
    for j in range(1, len(d)):
        if np.isnan(m500[j - 1]):
            continue
        cross_up = c[j] > m500[j] and c[j - 1] <= m500[j - 1]
        cross_dn = c[j] < m500[j] and c[j - 1] >= m500[j - 1]
        if cross_up or cross_dn:
            trend = 1 if cross_up else -1
            armed_at = None
            continue
        if trend != s or d.index[j] < START:
            continue
        if s * (c[j] - m50[j]) < 0:
            if armed_at is None:
                armed_at = j
            continue
        if armed_at is not None and s * (c[j] - m500[j]) > 0 and j - last >= 5:
            seg = slice(armed_at, j + 1)
            pull = lo[seg].min() if up else hi[seg].max()
            pre = slice(max(0, armed_at - LOOKBACK), armed_at)
            prior = hi[pre].max() if up else lo[pre].min()
            out.append((j, pull, prior))
            last = j
        armed_at = None
    return out


def simulate(d, up, j, pull, prior, stop, target):
    s = 1 if up else -1
    c, m50, m250, m500 = d.Close.values, d.m50.values, d.m250.values, d.m500.values
    entry, risk = c[j], abs(c[j] - pull)
    tgt = {'prior high': prior, '2R': entry + s * 2 * risk, '3R': entry + s * 3 * risk,
           'none': None}[target]
    if tgt is not None and s * (tgt - entry) <= 0:
        tgt = None          # already beyond the prior high: no target left
    for k in range(j + 1, min(len(d), j + 1 + TIMEOUT)):
        if s * (c[k] - m500[k]) < 0:
            return 'S1', k - j, s * (c[k] / entry - 1) * 100
        lvl = {'MA50': m50[k], 'low': pull, 'MA250': m250[k]}[stop]
        if s * (c[k] - lvl) < 0:
            return 'stop', k - j, s * (c[k] / entry - 1) * 100
        if tgt is not None and s * (c[k] - tgt) >= 0:
            return 'target', k - j, s * (c[k] / entry - 1) * 100
    k = min(len(d) - 1, j + TIMEOUT)
    how = '60 candles' if k == j + TIMEOUT else 'open'
    return how, k - j, s * (c[k] / entry - 1) * 100


def ordered(d, j, s):
    return s * (d.m50.values[j] - d.m250.values[j]) > 0 and s * (d.m250.values[j] - d.m500.values[j]) > 0


def baseline_days(d, up):
    s = 1 if up else -1
    c, m50, m500, hi, lo = d.Close.values, d.m50.values, d.m500.values, d.High.values, d.Low.values
    trend, out = 0, []
    for j in range(1, len(d) - 1):
        if np.isnan(m500[j - 1]):
            continue
        if c[j] > m500[j] and c[j - 1] <= m500[j - 1]:
            trend = 1
            continue
        if c[j] < m500[j] and c[j - 1] >= m500[j - 1]:
            trend = -1
            continue
        if trend != s or d.index[j] < START or j % 5 or s * (c[j] - m50[j]) <= 0:
            continue
        pull = lo[max(0, j - 10):j + 1].min() if up else hi[max(0, j - 10):j + 1].max()
        prior = hi[max(0, j - 40):j - 10].max() if up else lo[max(0, j - 40):j - 10].min()
        out.append((j, pull, prior))
    return out


def compare(data, up):
    s = 1 if up else -1
    rows = {}
    for filt in ('all', 'MAs in order', 'MAs NOT in order'):
        for stop, target in (('MA250', 'prior high'), ('MA250', 'none'), ('low', 'prior high'), ('low', 'none')):
            res = {'B2': [], 'random': []}
            for d in data.values():
                for kind, ev in (('B2', b2_events(d, up)), ('random', baseline_days(d, up))):
                    for e in ev:
                        if filt == 'all' or (filt == 'MAs in order') == ordered(d, e[0], s):
                            res[kind].append(simulate(d, up, *e, stop, target))
            r, q = (pd.DataFrame(res[k], columns=['how', 'candles', 'pct']) for k in ('B2', 'random'))
            r, q = r[r.how != 'open'], q[q.how != 'open']
            rows[f'{filt:16} | stop {stop:5} | target {target}'] = {
                'signals': len(r), 'avg %': round(r.pct.mean(), 2), 'median %': round(r.pct.median(), 2),
                'random days': len(q), 'random avg %': round(q.pct.mean(), 2),
                'random median %': round(q.pct.median(), 2)}
    return pd.DataFrame(rows).T


def main(data_dir, today):
    pd.set_option('display.width', 220)
    data = {nm: load(os.path.join(data_dir, csv_name(t)), today) for t, nm in INSTRUMENTS.items()}
    for side in 'BS':
        up = side == 'B'
        events = {nm: b2_events(d, up) for nm, d in data.items()}
        rows = {}
        for stop in ('MA50', 'low', 'MA250'):
            for target in ('prior high', '2R', '3R', 'none'):
                res = [simulate(data[nm], up, *e, stop, target) for nm, ev in events.items() for e in ev]
                r = pd.DataFrame(res, columns=['how', 'candles', 'pct'])
                r = r[r.how != 'open']
                rows[f'stop {stop:5} | target {target}'] = {
                    'signals': len(r),
                    'target %': round((r.how == 'target').mean() * 100),
                    'stop %': round((r.how == 'stop').mean() * 100),
                    'S1 %': round((r.how == 'S1').mean() * 100),
                    '60 candles %': round((r.how == '60 candles').mean() * 100),
                    'avg result %': round(r.pct.mean(), 2),
                    'median result %': round(r.pct.median(), 2),
                    'worst %': round(r.pct.min(), 1),
                    'median candles': int(r.candles.median())}
        print(f'\n##### {side}2: 13 instruments pooled, Daily, since 2008')
        print(pd.DataFrame(rows).T.to_string())
        print(f'\n##### {side}2 against random days in the same trend')
        print(compare(data, up).to_string())


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1], pd.Timestamp.now().normalize())
