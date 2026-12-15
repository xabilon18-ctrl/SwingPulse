"""B1/S1 failure-exit study (2026-12-15). Results: research/b1_exit_results.txt.

Rule under test (user, 2026-12-15): B1 stays on until the first B2; S1 until the first S2.
Question: what ends a B1 when the trend fails and B2 never comes?

Definitions (Daily, finished bars, Yahoo history, B1s counted from 2008-01-01):
  B1  = a close crosses above MA500 (no all-MA check).
  B2  = a close below MA50, then a close back above MA50 that is also above MA500.
        A candle that crosses back above MA500 is a B1 (B1 beats B2), not a B2.
  An episode starts at a B1 when none is open and ends at the first B2 or at the exit.
  A B1 re-fire inside an open episode does not restart it (the exit line stays put).
  Sells mirror everything.
  result  = price change from the B1 close to the close where the episode ended
            (signed: + is good for the signal).
  against = the worst close-to-close move against the signal while it was on.

Section 2 (--one-state): only one of B1/S1 on at a time; an opposite MA500 cross is ignored
while one is on, and it ends only at its 2-signal or at a 3 ATR / 10% exit.

DECISION (user, 2026-12-15, "Copper is S1 since 11 Dec"): every MA500 cross is a change in
trend, so the opposite cross ends the signal. That is the row "any close past MA500" in
section 1, and it needs no separate exit. See research/signal_decisions_2026-12.md.

Run:  python3 research/b1_exit_study.py DATA_DIR [--download] [--one-state]
      (--download fetches the 13 instruments with yfinance into DATA_DIR first)
"""
import os
import sys

import numpy as np
import pandas as pd

START = pd.Timestamp('2008-01-01')
INSTRUMENTS = {'^NDX': 'US100', 'BTC-USD': 'BTC', 'GC=F': 'Gold', '^GSPC': 'US500',
               '^GDAXI': 'DAX', '^N225': 'Nikkei', 'ETH-USD': 'ETH', 'SI=F': 'Silver',
               'CL=F': 'Oil', 'EURUSD=X': 'EURUSD', 'JPY=X': 'USDJPY', 'HG=F': 'Copper',
               '^FTSE': 'FTSE'}


def csv_name(ticker):
    return ticker.replace('^', '').replace('=', '') + '.csv'


def download(data_dir):
    import yfinance as yf
    os.makedirs(data_dir, exist_ok=True)
    for t in INSTRUMENTS:
        d = yf.Ticker(t).history(period='max', interval='1d', auto_adjust=False)
        d.index = d.index.tz_localize(None).normalize()
        d[['Open', 'High', 'Low', 'Close']].to_csv(os.path.join(data_dir, csv_name(t)))


def load(path, today):
    d = pd.read_csv(path, index_col=0, parse_dates=True)
    d = d[d.index < today].dropna(subset=['Close'])     # finished bars only
    for p in (50, 250, 500):
        d[f'm{p}'] = d.Close.rolling(p, min_periods=p).mean()
    pc = d.Close.shift()
    tr = pd.concat([d.High - d.Low, (d.High - pc).abs(), (d.Low - pc).abs()], axis=1).max(axis=1)
    d['atr'] = tr.rolling(14).mean()
    return d


def rules():
    r = {'none (B2 only)': lambda **k: False,
         'any close past MA500 (app now)': lambda wrong, **k: wrong}
    for n in (5, 10, 20, 40):
        r[f'{n} closes in a row past MA500'] = (lambda n: lambda run, **k: run >= n)(n)
    for m in (3, 5, 8):
        r[f'{m} ATR past the B1 close'] = (lambda m: lambda move_atr, **k: move_atr <= -m)(m)
    for p in (5, 10):
        r[f'{p}% past the B1 close'] = (lambda p: lambda move_pct, **k: move_pct <= -p)(p)
    r['past MA500 and MA50 turning against'] = lambda wrong, ma50_against, **k: wrong and ma50_against
    r['past MA500 and MA500 turning against'] = lambda wrong, ma500_against, **k: wrong and ma500_against
    for n in (60, 120):
        r[f'{n} candles time limit'] = (lambda n: lambda age, **k: age >= n)(n)
    return r


def episodes(d, up, rule):
    c, m50, m500, a = d.Close.values, d.m50.values, d.m500.values, d.atr.values
    s = 1 if up else -1
    out, i, n = [], 1, len(d)
    while i < n:
        if (np.isnan(m500[i - 1]) or d.index[i] < START
                or not (s * (c[i] - m500[i]) > 0 >= s * (c[i - 1] - m500[i - 1]))):
            i += 1
            continue
        armed, run, j, end, how, worst = s * (c[i] - m50[i]) < 0, 0, i + 1, None, None, 0.0
        while j < n:
            wrong = s * (c[j] - m500[j]) < 0
            recross = (not wrong) and s * (c[j - 1] - m500[j - 1]) <= 0
            run = run + 1 if wrong else 0
            worst = min(worst, s * (c[j] / c[i] - 1) * 100)
            if armed and s * (c[j] - m50[j]) > 0 and not wrong and not recross:
                end, how = j, 'B2'
                break
            if rule(wrong=wrong, run=run, age=j - i,
                    move_pct=s * (c[j] / c[i] - 1) * 100,
                    move_atr=s * (c[j] - c[i]) / a[i],
                    ma50_against=s * (m50[j] - m50[j - 10]) < 0,
                    ma500_against=s * (m500[j] - m500[j - 10]) < 0):
                end, how = j, 'exit'
                break
            if s * (c[j] - m50[j]) < 0:
                armed = True
            j += 1
        if end is None:
            end, how = n - 1, 'open'
        out.append(dict(start=d.index[i].date(), end=d.index[end].date(), how=how,
                        candles=end - i, result=round(s * (c[end] / c[i] - 1) * 100, 1),
                        against=round(worst, 1)))
        i = end + 1
    return pd.DataFrame(out)


def summary(r):
    losing = r[r.result < 0]
    return {'episodes': len(r), 'ended by B2': int((r.how == 'B2').sum()),
            'ended by exit': int((r.how == 'exit').sum()), 'open now': int((r.how == 'open').sum()),
            'avg result %': round(r.result.mean(), 1), 'worst result %': round(r.result.min(), 1),
            'worst against %': round(r.against.min(), 1),
            'cases against > 15%': int((r.against < -15).sum()),
            'longest losing (candles)': int(losing.candles.max()) if len(losing) else 0}


def one_state(d, exit_kind, handover):
    """Section 2. exit_kind 'atr' (3 ATR) or 'pct' (10%). handover: when the exit fires with
    price on the other side of MA500, the opposite signal starts at that close."""
    c, m50, m500, a = d.Close.values, d.m50.values, d.m500.values, d.atr.values
    eps, state, n = [], None, len(d)
    for j in range(1, n):
        if np.isnan(m500[j - 1]) or d.index[j] < START:
            continue
        if state is None:
            for side in (1, -1):
                if side * (c[j] - m500[j]) > 0 >= side * (c[j - 1] - m500[j - 1]):
                    state = dict(s=side, i=j, armed=side * (c[j] - m50[j]) < 0, worst=0.0)
            continue
        s, i = state['s'], state['i']
        wrong = s * (c[j] - m500[j]) < 0
        recross = (not wrong) and s * (c[j - 1] - m500[j - 1]) <= 0
        state['worst'] = min(state['worst'], s * (c[j] / c[i] - 1) * 100)
        how = None
        if state['armed'] and s * (c[j] - m50[j]) > 0 and not wrong and not recross:
            how = 'B2'
        elif ((exit_kind == 'atr' and s * (c[j] - c[i]) / a[i] <= -3)
              or (exit_kind == 'pct' and s * (c[j] / c[i] - 1) * 100 <= -10)):
            how = 'exit'
        elif s * (c[j] - m50[j]) < 0:
            state['armed'] = True
        if how:
            eps.append(dict(side='B' if s > 0 else 'S', start=d.index[i].date(), how=how,
                            result=s * (c[j] / c[i] - 1) * 100, against=state['worst']))
            state = None
            if how == 'exit' and handover and wrong:
                state = dict(s=-s, i=j, armed=-s * (c[j] - m50[j]) < 0, worst=0.0)
    if state:
        s, i = state['s'], state['i']
        eps.append(dict(side='B' if s > 0 else 'S', start=d.index[i].date(), how='open',
                        result=s * (c[-1] / c[i] - 1) * 100, against=state['worst']))
    return pd.DataFrame(eps)


def main_one_state(data_dir, today):
    data = {nm: load(os.path.join(data_dir, csv_name(t)), today) for t, nm in INSTRUMENTS.items()}
    for handover in (False, True):
        rows = {}
        for kind, label in (('atr', '3 ATR'), ('pct', '10%')):
            r = pd.concat([one_state(d, kind, handover) for d in data.values()])
            for side in 'BS':
                x = r[r.side == side]
                rows[f'{label} {side}1'] = {
                    'signals': len(x), 'ended by B2/S2': int((x.how == 'B2').sum()),
                    'ended by exit': int((x.how == 'exit').sum()), 'open now': int((x.how == 'open').sum()),
                    'avg result %': round(x.result.mean(), 1), 'worst against %': round(x.against.min(), 1),
                    'cases against > 15%': int((x.against < -15).sum())}
        print(f'\n##### one state at a time, opposite signal starts at the exit: {handover}')
        print(pd.DataFrame(rows).T.to_string())


def main(data_dir, today):
    pd.set_option('display.width', 240)
    R = rules()
    data = {nm: load(os.path.join(data_dir, csv_name(t)), today) for t, nm in INSTRUMENTS.items()}
    for side in 'BS':
        pooled = {k: [] for k in R}
        for nm, d in data.items():
            for k, f in R.items():
                e = episodes(d, side == 'B', f)
                e['inst'] = nm
                pooled[k].append(e)
        print(f'\n##### {side}1 until {side}2 or exit: 13 instruments pooled')
        print(pd.DataFrame({k: summary(pd.concat(v)) for k, v in pooled.items()}).T.to_string())
        print(f'\n{side} side per instrument: episodes ended by {side}2 / worst move against')
        print(pd.DataFrame({k: pd.concat(v).groupby('inst').apply(
            lambda x: f"{(x.how == 'B2').sum()}/{x.against.min():.0f}%", include_groups=False)
            for k, v in pooled.items()}).to_string())


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    if '--download' in sys.argv:
        download(sys.argv[1])
    today = pd.Timestamp.now().normalize()
    if '--one-state' in sys.argv:
        main_one_state(sys.argv[1], today)
    else:
        main(sys.argv[1], today)
