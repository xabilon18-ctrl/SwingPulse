"""Provisional S1/B1 and B5/S5 check (2026-12-20). Results: research/trend_b5_results.txt.

Rules as decided on 20 Dec 2026 (the December 2026 decisions file, deleted 2026-12-23, in git rules 22-34), read as
follows where the decision leaves a detail open (marked *):

Section 1, trend change at MA500 (rules 32-33):
  A Daily close past MA500 against the trend is a provisional S1 (B1 in a downtrend).
  Cancelled  = K closes in a row back past MA500 within W candles; the K-th close is a B4 (S4).
  Stands     = no such run within W candles; the trend changes at the first close past MA500.
  Decided: W = 10, K = 2. Also shown: other W / K, and "every cross" (old rule 2: any close past
  MA500 changes the trend).
  Retest*    = after an S1 that stands, a candle whose high reaches MA500 from below (within
  0.25 x ATR(14)) and closes below it (rule 33's confirmation). Mirror for B1.
  Results are signed (+ is good for the signal), % from the signal close:
    S1/B1 that stand : from the first close past MA500 (the early warning) and from the
                       decision candle W candles later (when it is known to stand);
    cancelled (B4/S4): from the K-th close back.
  "Wrong at 60" = 60 candles later the close is back on the other side of MA500.

Section 2, B5 / S5 (rules 22-31), in the trend that section 1 gives with W = 10, K = 2:
  Top*     = the highest high since the last top, fixed at the first close below MA50 after it
             (rule 28 is proposed, not agreed: it is the only top rule that does not clash with
             B2-B4). Wicks within 3% of the previous unbroken top are the same top (rule 31);
             its level is the higher wick. Bottoms mirror.
  B5       = a Daily close above the top's level (rule 22). Also shown: the intraday cross
             (the first version of the rule) and no 3% merge.
  Cancel   = a Daily close back below the level (rule 24); B5 may fire again later.
  Scrapped = a Daily close below MA50 (rule 29). Also ended by a trend change or 60 candles*.
  n-th B5  = how many B5s the trend has had before, to test "late B5 is weak".
  Baseline = every 5th candle in the same trend with the close on the trend side of MA50.

Run:  python3 research/trend_b5_study.py DATA_DIR
      (DATA_DIR: one CSV per instrument as written by b1_exit_study.py --download, or any
      Date,Open,High,Low,Close file named by csv_name; finished bars only.)
"""
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(__file__))
from b1_exit_study import INSTRUMENTS, START, csv_name, load  # noqa: E402

W_DEC, K_DEC, BAND_DEC = 10, 2, 0.03
HORIZONS = (20, 60, 120)
NAMED = ('US500', 'Gold', 'ETH', 'BTC', 'US100')


def fwd(c, j, h, s):
    """Signed % change from close j to close j+h, or nan if the data ends first."""
    return s * (c[j + h] / c[j] - 1) * 100 if j + h < len(c) else np.nan


def trend_walk(d, W, K):
    """Returns (events, side): side[i] is +1 / -1 / 0 (no MA500 yet) per candle, as known with
    hindsight of the W-candle window; events are dicts of the provisional crosses."""
    c, m, hi, lo, atr = (d.Close.values, d.m500.values, d.High.values, d.Low.values,
                         d.atr.values)
    n = len(c)
    side = np.zeros(n)
    ok = np.where(~np.isnan(m))[0]
    if len(ok) == 0:
        return [], side
    i = ok[0]
    cur = 1 if c[i] >= m[i] else -1
    events = []
    while i < n:
        side[i] = cur
        if cur * (c[i] - m[i]) < 0:
            j, run, cancel = i, 0, None
            for k in range(j + 1, min(n, j + 1 + W)) if W else ():
                run = run + 1 if cur * (c[k] - m[k]) > 0 else 0
                if run >= K:
                    cancel = k
                    break
            if cancel is not None:
                side[j:cancel + 1] = cur
                events.append(dict(j=j, k=cancel, s=cur, kind='cancelled'))
                i = cancel + 1
                continue
            if j + W >= n:
                break                        # still inside the window at the end of the data
            cur = -cur
            side[j:j + W + 1] = cur
            ev = dict(j=j, k=j + W, s=cur, kind='stands')
            # rule 33 retest: price comes back to MA500 from the new side and is rejected
            for r in range(j + 1, min(n, j + 121)):
                reach = hi[r] >= m[r] - 0.25 * atr[r] if cur < 0 else lo[r] <= m[r] + 0.25 * atr[r]
                if reach and cur * (c[r] - m[r]) > 0:
                    ev['retest'] = r - j
                    break
            events.append(ev)
            i = j + W + 1
            continue
        i += 1
    return events, side


def trend_rows(d, W, K):
    c, m = d.Close.values, d.m500.values
    events, _ = trend_walk(d, W, K)
    rows = []
    for e in events:
        if d.index[e['j']] < START:
            continue
        row = dict(kind=e['kind'], s=e['s'], retest=e.get('retest', np.nan))
        if e['kind'] == 'stands':
            for h in HORIZONS:
                row[f'early{h}'] = fwd(c, e['j'], h, e['s'])
                row[f'late{h}'] = fwd(c, e['k'], h, e['s'])
            if not pd.isna(row['retest']):
                r = e['j'] + int(row['retest'])
                for h in HORIZONS:
                    row[f'rt{h}'] = fwd(c, r, h, e['s'])
            j60 = e['j'] + 60
            row['wrong60'] = (e['s'] * (c[j60] - m[j60]) < 0) if j60 < len(c) else np.nan
        else:
            s = e['s']                            # the B4 / S4 trades with the trend that held
            for h in HORIZONS:
                row[f'b4{h}'] = fwd(c, e['k'], h, s)
            k60 = e['k'] + 60
            row['wrong60'] = (s * (c[k60] - m[k60]) < 0) if k60 < len(c) else np.nan
        rows.append(row)
    return rows


def b5_rows(d, side, band=BAND_DEC, trigger='close', timeout=60):
    c, hi, lo, m50 = d.Close.values, d.High.values, d.Low.values, d.m50.values
    n = len(c)
    rows = []
    s_prev, peak, top, top_hit, count = 0, -np.inf, None, False, 0
    on = None                                     # index of the open B5
    for i in range(1, n):
        s = side[i]
        if s == 0 or np.isnan(m50[i]):
            continue
        if s != s_prev:                           # new trend: start the count again
            s_prev, peak, top, top_hit, count, on = s, -np.inf, None, False, 0, None
        ext = hi[i] if s > 0 else -lo[i]
        sc = s * c[i]
        if on is not None:                        # the open B5 ends?
            how = None
            if s * (c[i] - m50[i]) < 0:
                how = 'scrapped (MA50)'
            elif sc < top:
                how = 'cancelled'
            elif i - on >= timeout:
                how = 'timeout'
            if how:
                rows[-1].update(how=how, bars=i - on)
                on = None
        cross = top is not None and ((sc > top) if trigger == 'close' else (ext > top))
        if cross and not top_hit and on is None and cross and d.index[i] >= START:
            count += 1
            row = dict(s=s, nth=count, how='open', bars=np.nan)
            for h in HORIZONS[:2]:
                row[f'r{h}'] = fwd(c, i, h, s)
            row['cancel10'] = False
            rows.append(row)
            on = i
            top_hit = True
        if on is None and top_hit and top is not None and sc < top:
            top_hit = False                       # caution stays on: it may fire again
        peak = max(peak, ext)
        if s * (c[i] - m50[i]) < 0 <= s * (c[i - 1] - m50[i - 1]) and np.isfinite(peak):
            if top is not None and abs(peak - top) <= band * abs(top):
                top = max(top, peak)              # same top (rule 31)
            else:
                top = peak
            top_hit = sc > top
            peak = -np.inf
    for r in rows:
        r['cancel10'] = r['how'] == 'cancelled' and r['bars'] <= 10
    return rows


def baseline(d, side):
    c, m50 = d.Close.values, d.m50.values
    out = []
    for i in range(0, len(c), 5):
        s = side[i]
        if s and d.index[i] >= START and not np.isnan(m50[i]) and s * (c[i] - m50[i]) > 0:
            out.append({f'r{h}': fwd(c, i, h, s) for h in HORIZONS[:2]})
    return out


def fmt(x, pct=False):
    if x is None or (isinstance(x, float) and np.isnan(x)):
        return '   -  '
    return f'{x:5.0f}%' if pct else f'{x:+6.1f}'


def mean(rows, key):
    v = np.array([r[key] for r in rows if key in r and not pd.isna(r[key])], dtype=float)
    return v.mean() if len(v) else np.nan


def share(rows, key):
    v = [bool(r[key]) for r in rows if key in r and not pd.isna(r[key])]
    return 100 * np.mean(v) if v else np.nan


def main(data_dir):
    today = pd.Timestamp.now(tz='Africa/Johannesburg').tz_localize(None).normalize()
    data = {}
    for t, name in INSTRUMENTS.items():
        p = os.path.join(data_dir, csv_name(t))
        if os.path.exists(p):
            data[name] = load(p, today)
    groups = [(n,) for n in NAMED if n in data] + [tuple(data)]
    label = lambda g: g[0] if len(g) == 1 else f'all {len(g)}'  # noqa: E731

    print(f'Signals from {START.date()}; data to {max(d.index[-1] for d in data.values()).date()}.')
    print('Instruments:', ', '.join(data))
    print('\n== 1. Provisional S1/B1 at MA500 (W candles, K closes back to cancel) ==')
    print('stands: n | % wrong at 60 | early +60 +120 | late +60 +120 | % retested, from the '
          'retest +60 +120 | cancelled: n | % wrong at 60 | B4/S4 +60 +120')
    variants = [(0, 1), (5, 1), (5, 2), (10, 1), (10, 2), (10, 3), (20, 2)]
    for g in groups:
        print(f'-- {label(g)}')
        for W, K in variants:
            rows = [r for n in g for r in trend_rows(data[n], W, K)]
            st = [r for r in rows if r['kind'] == 'stands']
            ca = [r for r in rows if r['kind'] == 'cancelled']
            tag = 'every cross' if W == 0 else f'W={W:<2} K={K}'
            tag += '  <- decided' if (W, K) == (W_DEC, K_DEC) else ''
            ret = share([{'x': not pd.isna(r['retest'])} for r in st], 'x')
            print(f'{tag:22s} {len(st):4d} {fmt(share(st, "wrong60"), 1)} '
                  f'{fmt(mean(st, "early60"))} {fmt(mean(st, "early120"))} '
                  f'{fmt(mean(st, "late60"))} {fmt(mean(st, "late120"))} {fmt(ret, 1)} '
                  f'{fmt(mean(st, "rt60"))} {fmt(mean(st, "rt120"))} | '
                  f'{len(ca):4d} {fmt(share(ca, "wrong60"), 1)} '
                  f'{fmt(mean(ca, "b460"))} {fmt(mean(ca, "b4120"))}')

    print('\n== 2. B5 / S5 (trend from section 1, W=10 K=2) ==')
    print('n | +20 | +60 | % up at +60 | % cancelled in 10 | baseline +20 +60 | by nth: 1st, 2nd, '
          '3rd, 4th+ (+60, n)')
    for g in groups:
        print(f'-- {label(g)}')
        sides = {n: trend_walk(data[n], W_DEC, K_DEC)[1] for n in g}
        base = [r for n in g for r in baseline(data[n], sides[n])]
        for band, trig in ((BAND_DEC, 'close'), (BAND_DEC, 'wick'), (0.0, 'close')):
            rows = [r for n in g for r in b5_rows(data[n], sides[n], band, trig)]
            tag = f'{trig}, merge {band:.0%}' + ('  <- decided' if (band, trig) == (BAND_DEC, 'close') else '')
            up = share([{'x': r['r60'] > 0} for r in rows if not pd.isna(r['r60'])], 'x')
            nth = []
            for lo_, hi_ in ((1, 1), (2, 2), (3, 3), (4, 999)):
                sub = [r for r in rows if lo_ <= r['nth'] <= hi_]
                nth.append(f'{fmt(mean(sub, "r60"))} ({len(sub)})')
            print(f'{tag:28s} {len(rows):4d} {fmt(mean(rows, "r20"))} {fmt(mean(rows, "r60"))} '
                  f'{fmt(up, 1)} {fmt(share(rows, "cancel10"), 1)} | '
                  f'{fmt(mean(base, "r20"))} {fmt(mean(base, "r60"))} | ' + ' '.join(nth))
            if len(g) > 1 and (band, trig) == (BAND_DEC, 'close'):
                a = np.array([r['r60'] for r in rows if not pd.isna(r['r60'])])
                b = np.array([r['r60'] for r in base if not pd.isna(r['r60'])])
                se = np.sqrt(a.var() / len(a) + b.var() / len(b))
                print(f'   B5 +60 minus baseline: {a.mean() - b.mean():+.2f} points, '
                      f'standard error {se:.2f}')


if __name__ == '__main__':
    main(sys.argv[1])
