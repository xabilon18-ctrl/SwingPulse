"""B3/B4 (S3/S4) check against random days (2026-12-15). Results: research/b3_b4_results.txt.

Rules as decided (the December 2026 decisions file, deleted 2026-12-23, in git rules 8-13), read as follows where the
decision leaves a detail open (marked *):
  Trend   = the side of the last MA500 cross. MAs in trend order at the touch (50 > 250 > 500).
  Touch*  = the candle's low is within 0.25 x ATR(14) of the MA, above or below it, and the
            candle closes above the MA. (0.1% touch also shown, for the open "touch size" item.)
  Sharp   = the touch candle closes in the top half of its range.
  B3      = sharp MA250 touch. Target a close above MA50; stop a close below MA250.
  B4      = sharp MA500 touch. Target a close above MA250, where it hands over to B3 (target a
            close above MA50, stop a close below MA250); stop a close below MA500 (= S1).
  60 candles* from the signal, handover included. One signal per code per 5 candles.
  The decided stop is a close beyond the MA; looser stops (2 closes, 0.5 / 1 ATR) also shown.
  Note: in this script S1 ends a B4 only through its own stop (a close below MA500).
  Sells mirror everything.
Baselines, given the same target and stop, every 5th day in the same trend with MAs in order:
  zone = the close sits in the signal's zone (B3: between MA250 and MA50; B4: MA500-MA250);
         unfair, as many of these days are already near the target;
  near = the close is above the MA and within 1 x ATR(14) of it: the fair comparison.
Result = % from the signal close to the close it ended on (+ is good for the signal).

Run:  python3 research/b3_b4_study.py DATA_DIR   (DATA_DIR as for b1_exit_study.py)
      python3 research/b3_b4_study.py APP_DIR --all
      (APP_DIR: one <NAME>.csv per instrument, Date,Open,High,Low,Close, built from the app's
      Daily chart chunks on R2, ma500/chart/D/<n>.json; results by asset class from
      ../Instruments.txt. Targets 'prior high' and 'none' are shown next to the decided MA50.)
"""
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(__file__))
from b1_exit_study import INSTRUMENTS, START, csv_name, load  # noqa: E402

TIMEOUT = 60


STOPS = ('close', '2 closes', '0.5 ATR', '1 ATR')


TARGETS = ('MA50', 'prior high', 'none')


def run_trade(d, s, j, code, stop='close', target='MA50'):
    """code 'B3' or 'B4'. stop: 'close' (decided: a close beyond the MA), '2 closes' (two in a
    row), '0.5 ATR' / '1 ATR' (a close that far beyond the MA, ATR of the signal candle).
    The same stop applies to MA500 in the B4 phase and to MA250 after the handover.
    target: 'MA50' (decided: a close beyond MA50 in the B3 phase), 'prior high' (a close beyond
    the highest high / lowest low of the 30 candles before the signal) or 'none' (only the stop
    or 60 candles end it). Returns (how, candles, pct)."""
    c, m50, m250, m500 = d.Close.values, d.m50.values, d.m250.values, d.m500.values
    gap = {'close': 0.0, '2 closes': 0.0, '0.5 ATR': 0.5, '1 ATR': 1.0}[stop] * d.atr.values[j]
    need = 2 if stop == '2 closes' else 1
    hi, lo = d.High.values, d.Low.values
    prior = hi[max(0, j - 30):j].max() if s > 0 else lo[max(0, j - 30):j].min()
    phase, beyond = code, 0
    for k in range(j + 1, min(len(d), j + 1 + TIMEOUT)):
        if phase == 'B4' and s * (c[k] - m250[k]) > 0:
            phase, beyond = 'B3', 0                          # automatic handover
            continue
        ma = m250[k] if phase == 'B3' else m500[k]
        beyond = beyond + 1 if s * (c[k] - (ma - s * gap)) < 0 else 0
        if beyond >= need:
            return 'stop', k - j, s * (c[k] / c[j] - 1) * 100
        hit = {'MA50': phase == 'B3' and s * (c[k] - m50[k]) > 0,
               'prior high': s * (c[k] - prior) >= 0, 'none': False}[target]
        if hit:
            return 'target', k - j, s * (c[k] / c[j] - 1) * 100
    k = min(len(d) - 1, j + TIMEOUT)
    return ('60 candles' if k == j + TIMEOUT else 'open'), k - j, s * (c[k] / c[j] - 1) * 100


def events(d, up, code, touch, sharp, random_zone=False, near=False):
    s = 1 if up else -1
    c, hi, lo = d.Close.values, d.High.values, d.Low.values
    m50, m250, m500, atr = d.m50.values, d.m250.values, d.m500.values, d.atr.values
    ma = m250 if code == 'B3' else m500
    trend, last, out = 0, -99, []
    for j in range(1, len(d) - 1):
        if np.isnan(m500[j - 1]) or np.isnan(atr[j]):
            continue
        if c[j] > m500[j] and c[j - 1] <= m500[j - 1]:
            trend = 1
            continue
        if c[j] < m500[j] and c[j - 1] >= m500[j - 1]:
            trend = -1
            continue
        if trend != s or d.index[j] < START:
            continue
        if not (s * (m50[j] - m250[j]) > 0 and s * (m250[j] - m500[j]) > 0):
            continue
        if near:
            if j % 5 == 0 and 0 < s * (c[j] - ma[j]) <= atr[j]:
                out.append(j)
            continue
        if random_zone:
            upper = m50[j] if code == 'B3' else m250[j]
            if j % 5 == 0 and s * (c[j] - ma[j]) > 0 and s * (upper - c[j]) > 0:
                out.append(j)
            continue
        wick = lo[j] if up else hi[j]
        tol = 0.25 * atr[j] if touch == 'atr' else 0.001 * ma[j]
        if abs(wick - ma[j]) > tol or s * (c[j] - ma[j]) <= 0:
            continue
        rng = hi[j] - lo[j]
        if sharp is not None and rng > 0:
            top_half = (c[j] - lo[j]) / rng >= 0.5 if up else (hi[j] - c[j]) / rng >= 0.5
            if top_half != sharp:
                continue
        if j - last >= 5:
            out.append(j)
            last = j
    return out


def table(rows):
    return pd.DataFrame(rows).T.to_string()


def summarise(res):
    r = pd.DataFrame(res, columns=['how', 'candles', 'pct'])
    r = r[r.how != 'open']
    if not len(r):
        return {'signals': 0, 'target %': 0, 'stop %': 0, '60 candles %': 0, 'avg %': 0.0,
                'median %': 0.0, 'worst %': 0.0, 'median candles': 0}
    return {'signals': len(r), 'target %': round((r.how == 'target').mean() * 100),
            'stop %': round(r.how.str.startswith('stop').mean() * 100),
            '60 candles %': round((r.how == '60 candles').mean() * 100),
            'avg %': round(r.pct.mean(), 2), 'median %': round(r.pct.median(), 2),
            'worst %': round(r.pct.min(), 1), 'median candles': int(r.candles.median()) if len(r) else 0}


def main(data_dir, today):
    pd.set_option('display.width', 220)
    data = {nm: load(os.path.join(data_dir, csv_name(t)), today) for t, nm in INSTRUMENTS.items()}
    for side in 'BS':
        up, s = side == 'B', 1 if side == 'B' else -1
        rows = {}
        for code in ('B3', 'B4'):
            label = code if up else 'S' + code[1]
            for name, kw in ((f'{label} sharp, 0.25 ATR touch (decided)', dict(touch='atr', sharp=True)),
                             (f'{label} NOT sharp, 0.25 ATR touch', dict(touch='atr', sharp=False)),
                             (f'{label} any close, 0.25 ATR touch', dict(touch='atr', sharp=None)),
                             (f'{label} sharp, 0.1% touch', dict(touch='pct', sharp=True)),
                             (f'random day in the {label} zone', dict(touch=None, sharp=None, random_zone=True)),
                             (f'random day closing within 1 ATR beyond the {label} MA',
                              dict(touch=None, sharp=None, near=True))):
                res = [run_trade(d, s, j, code) for d in data.values() for j in events(d, up, code, **kw)]
                rows[name] = summarise(res)
        print(f'\n##### {side} side: 13 instruments pooled, Daily, since 2008')
        print(table(rows))
        per = {}
        for nm, d in data.items():
            for code in ('B3', 'B4'):
                ev = events(d, up, code, 'atr', True)
                rz = events(d, up, code, None, None, near=True)
                a = summarise([run_trade(d, s, j, code) for j in ev])
                b = summarise([run_trade(d, s, j, code) for j in rz])
                per.setdefault(nm, {})[code if up else 'S' + code[1]] = \
                    f"{a['signals']}x tgt {a['target %']}% avg {a['avg %']:+.1f} | rnd avg {b['avg %']:+.1f}"
        print(f'\n{side} side per instrument (decided rule vs random day within 1 ATR of the MA)')
        print(table(per))
        rows = {}
        for code in ('B3', 'B4'):
            label = code if up else 'S' + code[1]
            for stop in STOPS:
                for kind, kw in (('signal', dict(touch='atr', sharp=True)),
                                 ('random', dict(touch=None, sharp=None, near=True))):
                    res = [run_trade(d, s, j, code, stop) for d in data.values() for j in events(d, up, code, **kw)]
                    rows[f'{label} {kind:6} | stop {stop}'] = summarise(res)
        print(f'\n{side} side: looser stops, decided signal vs random day within 1 ATR of the MA')
        print(table(rows))


def asset_classes(path):
    out = {}
    for line in open(path):
        parts = [x.strip() for x in line.split('|')]
        if len(parts) >= 4 and parts[0].isdigit():
            out[parts[2]] = parts[3]
    return out


def main_all(data_dir, today, instruments_txt):
    """--all: every <NAME>.csv in DATA_DIR (the app's Daily chart history), by asset class."""
    pd.set_option('display.width', 240)
    cls = asset_classes(instruments_txt)
    data = {}
    for f in sorted(os.listdir(data_dir)):
        if f.endswith('.csv'):
            d = load(os.path.join(data_dir, f), today)
            if len(d) > 600:
                data[f[:-4]] = d
    print(f'{len(data)} instruments')
    for side in 'BS':
        up, s = side == 'B', 1 if side == 'B' else -1
        ev = {}
        for code in ('B3', 'B4'):
            for kind, kw in (('signal', dict(touch='atr', sharp=True)),
                             ('not sharp', dict(touch='atr', sharp=False)),
                             ('random', dict(touch=None, sharp=None, near=True))):
                ev[code, kind] = {nm: events(d, up, code, **kw) for nm, d in data.items()}
        rows = {}
        for code in ('B3', 'B4'):
            label = code if up else 'S' + code[1]
            for target in TARGETS:
                for stop in STOPS:
                    for kind in ('signal', 'not sharp', 'random'):
                        if kind == 'not sharp' and (target, stop) != ('MA50', 'close'):
                            continue
                        res = [run_trade(data[nm], s, j, code, stop, target)
                               for nm, js in ev[code, kind].items() for j in js]
                        rows[f'{label} {kind:9} | target {target:10} | stop {stop}'] = summarise(res)
        print(f'\n##### {side} side, all instruments, Daily')
        print(table(rows))
        rows = {}
        for code in ('B3', 'B4'):
            label = code if up else 'S' + code[1]
            for kind in ('signal', 'random'):
                by = {}
                for nm, js in ev[code, kind].items():
                    by.setdefault(cls.get(nm, '?'), []).extend(run_trade(data[nm], s, j, code) for j in js)
                for c_, res in sorted(by.items()):
                    rows[f'{label} {kind:6} | {c_}'] = summarise(res)
        print(f'\n##### {side} side by asset class (decided target and stop)')
        print(table(rows))


if __name__ == '__main__':
    if '--all' in sys.argv:
        main_all(sys.argv[1], pd.Timestamp.now().normalize(),
                 os.path.join(os.path.dirname(__file__), '..', '..', 'Instruments.txt'))
        sys.exit()
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1], pd.Timestamp.now().normalize())
