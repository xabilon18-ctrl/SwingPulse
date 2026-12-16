"""
Golden-file regression tests for the SwingPulse signal engine.

Runs the production signal path over FROZEN price fixtures and compares the
result to a committed golden snapshot. Any change to workflow_signals.py /
signals.py / indicators.py / config.py / main.py that alters a single fire or
trend transition fails with a readable diff.

The frames come from main.py's own _daily_signal_frame / _h4_signal_frame /
_intraday_signal_frame — the functions production calls — not from a copy of
them here. Until 2026-10-16 this file kept its own add_signals() call; when
Daily and 4H moved to workflow_signals on 2026-10-11 that copy stayed behind,
and the golden kept passing while it pinned an engine production no longer
ran (inverting B1/S1 in the live engine left it green). check_coverage()
also fails if config.TIMEFRAMES gains a timeframe this file does not pin.

Also runs synthetic unit checks for past real bugs (zero-price bars, gap
fills, confidence-map fallback) so they can't regress silently.

Usage (from swing_generator/):
    python3 tests/golden_test.py                  # compare against golden
    python3 tests/golden_test.py --update         # regenerate golden snapshot
    python3 tests/golden_test.py --make-fixtures  # refreeze fixtures (rare!)

Notes:
  - signal_confidence is EXCLUDED from the golden — it's driven by
    confidence_map.json (a data file that legitimately regenerates); the
    lookup logic is unit-tested separately below.
  - The hash covers only per-bar signal/trend STRINGS, never floats, so a
    pandas version bump can't fail the test with 1e-15 wobble.
"""

import argparse
import hashlib
import json
import os
import sys

import pandas as pd

_TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
_GEN_DIR = os.path.dirname(_TESTS_DIR)
sys.path.insert(0, _GEN_DIR)

from _active_config import (MA_PERIODS, TIMEFRAMES,         # noqa: E402
                            TREND_DOWN_FRAC)
from signals import _signal_confidence                       # noqa: E402
import signals as _signals_mod                               # noqa: E402

FIXTURES_DIR = os.path.join(_TESTS_DIR, 'fixtures')
GOLDEN_PATH  = os.path.join(_TESTS_DIR, 'golden_signals.json')

# Diverse fixture set: US equity, crypto, forex, commodity, index, EU equity
# with zero-price bars (TEF), short-history IPO (CRWV)
FIXTURE_TICKERS = ['AAPL', 'NVDA', 'BTC-USD', 'ETH-USD', 'EURUSD=X',
                   'USDJPY=X', 'GC=F', 'CL=F', '^GSPC', '^GDAXI',
                   'TEF.MC', 'CRWV']

# Every signal timeframe in config.TIMEFRAMES must be pinned here or listed as
# unpinned with the reason — check_coverage() fails otherwise.
# 4H (pinned) and 30m (unpinned: no 5m fixture) left production 2026-11-11.
# 3H (signals from 2026-12-16, in 2H's place; 2H was pinned 2026-12-12 to
# 2026-12-16) is pinned on the same hourly fixtures.
PINNED_TFS   = ('D', '1H', '3H')
UNPINNED_TFS = {}

_DAILY_BARS  = 2600   # fixture size: enough for MA500 + years of signals
                      # — and, at 5 sessions a week, ~520 weekly bars, which is
                      #   just past the 500 a full weekly ribbon needs
_HOURLY_BARS = 6500   # → ~1080 4H bars


def _safe_name(ticker: str) -> str:
    return ticker.replace('=', '_').replace('^', 'IDX_').replace('.', '_')


def _fixture_path(ticker: str, tf: str) -> str:
    return os.path.join(FIXTURES_DIR, f'{_safe_name(ticker)}_{tf}.parquet')


# ---------------------------------------------------------------------------
# Fixture freezing (one-off; fixtures are committed and never auto-refresh)
# ---------------------------------------------------------------------------
def make_fixtures() -> None:
    from data_fetcher import _cache_path
    os.makedirs(FIXTURES_DIR, exist_ok=True)
    cols = ['Open', 'High', 'Low', 'Close', 'Volume']
    for t in FIXTURE_TICKERS:
        daily = pd.read_parquet(_cache_path(t))
        daily = daily[[c for c in cols if c in daily.columns]].tail(_DAILY_BARS)
        daily.to_parquet(_fixture_path(t, 'D'))
        hourly = pd.read_parquet(_cache_path(t, suffix='1h'))
        hourly = hourly[[c for c in cols if c in hourly.columns]].tail(_HOURLY_BARS)
        hourly.to_parquet(_fixture_path(t, '1h'))
        print(f'  froze {t}: {len(daily)} daily / {len(hourly)} hourly bars')


# ---------------------------------------------------------------------------
# Production-parity signal frames
# ---------------------------------------------------------------------------
def _signal_frame(ticker: str, tf: str):
    """Signal columns for one fixture, from the functions production calls."""
    from main import _daily_signal_frame, _intraday_signal_frame, _frame_1h, _frame_3h
    if tf == 'D':
        return _daily_signal_frame(pd.read_parquet(_fixture_path(ticker, 'D')))
    hourly = pd.read_parquet(_fixture_path(ticker, '1h'))
    if tf == '1H':
        # tf '1h' and asset_class as _compute_1h_state passes them; class only
        # moves signal_confidence, which the golden excludes.
        return _intraday_signal_frame(_frame_1h(hourly), '1h', 'Equity')
    if tf == '3H':
        # As _compute_3h_state: the 1H frame in session-anchored 3-hour bars.
        return _intraday_signal_frame(_frame_3h(hourly), '3h', 'Equity')
    raise ValueError(f'no golden frame for timeframe {tf!r}')


def check_coverage() -> list:
    """A production timeframe the golden does not pin is a failure, not a gap."""
    production = {tf for tf, _ in TIMEFRAMES}
    known = set(PINNED_TFS) | set(UNPINNED_TFS)
    return ([f'timeframe {tf} is in config.TIMEFRAMES but not pinned by the golden '
             f'(add it to PINNED_TFS, or to UNPINNED_TFS with the reason)'
             for tf in sorted(production - known)]
            + [f'timeframe {tf} is pinned but no longer in config.TIMEFRAMES'
               for tf in sorted(known - production)])


def _snapshot_one(df: pd.DataFrame) -> dict:
    """Fires + established-trend transitions + a float-free hash."""
    dates  = [str(ts.date()) if hasattr(ts, 'date') else str(ts) for ts in df.index]
    codes  = df['primary_signal'].astype(str).tolist()
    trends = df['established_trend'].astype(str).tolist()
    status = df['confirmation_status'].astype(str).tolist()

    fires = [{'date': dates[i], 'code': codes[i], 'status': status[i]}
             for i in range(len(dates)) if codes[i]]

    transitions = []
    prev = None
    for i, t in enumerate(trends):
        if t != prev:
            transitions.append({'date': dates[i], 'trend': t})
            prev = t

    h = hashlib.sha256('|'.join(codes + trends).encode()).hexdigest()[:16]
    return {'bars': len(dates), 'fires': fires,
            'trend_transitions': transitions, 'hash': h}


def build_snapshot() -> dict:
    snap = {}
    for t in FIXTURE_TICKERS:
        for tf in PINNED_TFS:
            df = _signal_frame(t, tf)
            if df is not None:
                snap[f'{t}|{tf}'] = _snapshot_one(df)
    return snap


# ---------------------------------------------------------------------------
# Comparison
# ---------------------------------------------------------------------------
def compare(golden: dict, current: dict) -> list:
    problems = []
    for key in sorted(set(golden) | set(current)):
        g, c = golden.get(key), current.get(key)
        if g is None or c is None:
            problems.append(f'{key}: {"missing from current" if c is None else "new (not in golden)"}')
            continue
        if g['hash'] == c['hash']:
            continue
        gf = {(f['date'], f['code']) for f in g['fires']}
        cf = {(f['date'], f['code']) for f in c['fires']}
        for d, code in sorted(cf - gf):
            problems.append(f'{key}: NEW fire {code} on {d}')
        for d, code in sorted(gf - cf):
            problems.append(f'{key}: LOST fire {code} on {d}')
        gt = {(t['date'], t['trend']) for t in g['trend_transitions']}
        ct = {(t['date'], t['trend']) for t in c['trend_transitions']}
        for d, tr in sorted(ct - gt):
            problems.append(f'{key}: NEW trend transition -> {tr or "(none)"} on {d}')
        for d, tr in sorted(gt - ct):
            problems.append(f'{key}: LOST trend transition -> {tr or "(none)"} on {d}')
        if cf == gf and ct == gt:
            problems.append(f'{key}: hash differs (status text or bar count changed: '
                            f'{g["bars"]} -> {c["bars"]} bars)')
    return problems


# ---------------------------------------------------------------------------
# Synthetic unit checks — past real bugs, pinned
# ---------------------------------------------------------------------------
def unit_checks() -> list:
    import numpy as np
    from backtest import simulate_trade, _add_atr
    failures = []

    def _mk(bars):
        df = pd.DataFrame(bars, columns=['Open', 'High', 'Low', 'Close'])
        df['Volume'] = 1000
        df.index = pd.date_range('2024-01-01', periods=len(df), freq='D')
        return _add_atr(df, period=3)

    # 1. Zero-price bars must be skipped, not read as gap fills (2026-07-10 bug)
    bars = [[100, 101, 99, 100]] * 6 + [[0, 0, 0, 0]] + [[100, 101, 99, 100]] * 10
    out = simulate_trade(_mk(bars), 5, 'long', 'D')
    if out is not None and out['pnl_pct'] < -50:
        failures.append('zero-price bar treated as a real gap fill (fake -100%)')

    # 2. A gap open beyond the stop must fill at the open, not the stop price
    bars = [[100, 101, 99, 100]] * 6 + [[80, 81, 79, 80]] + [[80, 81, 79, 80]] * 8
    out = simulate_trade(_mk(bars), 4, 'long', 'D')
    if out is None or out['exit_reason'] not in ('gap-stop', 'stop'):
        failures.append(f'gap-through-stop not detected (got {out and out["exit_reason"]})')
    elif out['exit_reason'] == 'gap-stop' and out['r_multiple'] > -1.0:
        failures.append('gap-stop filled better than -1R — gap fill not at the open')

    # 3. Confidence lookup fallback chain: TF|CODE|CLASS -> TF|CODE -> standard
    _signals_mod._conf_loaded = True
    _signals_mod._conf_tiers = {
        'D|B1|Crypto': {'tier': 'high'},
        'D|B1':        {'tier': 'low'},
    }
    if _signal_confidence('B1', 'D', 'Crypto') != 'high':
        failures.append('confidence lookup ignored the class-specific cell')
    if _signal_confidence('B1', 'D', 'Currency') != 'low':
        failures.append('confidence lookup did not fall back to TF|CODE')
    if _signal_confidence('B2', 'D', 'Currency') != 'standard':
        failures.append('confidence lookup did not default to standard')
    _signals_mod._conf_loaded = False   # restore lazy loading for golden run
    _signals_mod._conf_tiers = None

    # 4. trend_direction must read the RIBBON, not the MA500 anchor alone
    #    (2026-07-30 bug). The old rule was `UPTREND ⇔ Close > MA500` with
    #    DOWNTREND checked second, so while price stayed above the anchor the
    #    other 19 MAs had no vote and DOWNTREND was unreachable. The golden
    #    snapshot covers primary_signal / established_trend /
    #    confirmation_status only — it never looked at trend_direction, which is
    #    how this survived. Both fixtures below are COMPOUNDING uptrends: that
    #    is what drags MA500 far enough under price for a deep selloff to still
    #    close above the anchor, which is the whole shape of the bug (US100 4H
    #    2026-07-28: close 6% over an anchor drawn from 305 days of bars).
    from indicators import add_ma_ribbon, add_trend

    _rise = list(100 * np.exp(np.linspace(0, 1.6, max(MA_PERIODS) + 400)))
    _fall = list(100 * np.exp(np.linspace(1.6, 0, max(MA_PERIODS) + 400)))

    def _ribbon(closes):
        df = pd.DataFrame({'Close': closes})
        df['Open'] = df['High'] = df['Low'] = df['Close']
        df.index = pd.date_range('2018-01-01', periods=len(df), freq='D')
        p = [q for q in MA_PERIODS if q <= len(df)]
        last = add_trend(add_ma_ribbon(df, p), p).iloc[-1]
        mas = {q: last[f'ma_{q}'] for q in p if pd.notna(last.get(f'ma_{q}'))}
        held = sum(1 for m in mas.values() if last['Close'] > m)
        return last['trend_direction'], held, len(mas), last['Close'] > mas[max(p)]

    def _selloff(frac, bars=30):
        return _rise + list(np.linspace(_rise[-1], _rise[-1] * frac, bars))

    def _rally(frac, bars=40):
        return _fall + list(np.linspace(_fall[-1], _fall[-1] * frac, bars))

    # Selloff that cuts through the ribbon while price is STILL above MA500 —
    # it holds ONLY the anchor. Old rule: UPTREND. Correct: DOWNTREND. This is
    # the 2026-07-30 bug itself, and the one check here that must never be
    # relaxed.
    lbl, held, size, above_anchor = _ribbon(_selloff(0.72))
    if not above_anchor or held > size * TREND_DOWN_FRAC:
        failures.append(f'trend fixture drifted (holds {held}/{size}, above anchor '
                        f'{above_anchor}) — the above-anchor DOWNTREND case is '
                        f'no longer being exercised')
    elif lbl != 'DOWNTREND':
        failures.append(f'price below {size - held} of {size} MAs is not DOWNTREND '
                        f'(got {lbl}) — MA500-only rule regressed')

    # Price INSIDE the ribbon: neither trend. Reached from BELOW — a rally out
    # of a compounding decline that has recovered the fast and mid lines but
    # not the anchor.
    #
    # Rewritten 2026-09-09 with the ribbon cut to [50, 250, 500]. This used to
    # be a shallow selloff holding ~half of twenty MAs, and on three lines
    # "half the ribbon" no longer exists: a selloff that holds 2 of 3 while
    # above the anchor is holding MA250 and MA500 and is below MA50 only, which
    # is the SHALLOW PULLBACK the check below asserts must stay UPTREND — the
    # two fixtures had collapsed onto the same shape. Coming from below
    # separates them again: same "inside the ribbon" fraction, anchor not held.
    lbl, held, size, above_anchor = _ribbon(_rally(1.20))
    if above_anchor or not (size * TREND_DOWN_FRAC < held < size):
        failures.append(f'mid-ribbon fixture drifted (holds {held}/{size}, above '
                        f'anchor {above_anchor})')
    elif lbl != 'NEUTRAL':
        failures.append(f'price inside the ribbon ({held}/{size} held, below the '
                        f'anchor) is not NEUTRAL (got {lbl})')

    # Mirror: an unbroken rise holds every MA and must be UPTREND.
    lbl, held, size, _ = _ribbon(_rise)
    if held != size:
        failures.append(f'rise fixture does not hold the whole ribbon ({held}/{size})')
    elif lbl != 'UPTREND':
        failures.append(f'price above the whole ribbon is not UPTREND (got {lbl})')

    # A shallow dip below the FAST line stays UPTREND — the documented intent:
    # normal retracements must not read as downtrends. Deepened from a 3% /
    # 4-bar dip to 7% / 12 bars on 2026-09-09: the fast line moved 25 -> 50, and
    # a 4-bar dip no longer breaks a 50-bar average at all, so the old fixture
    # had stopped exercising anything (it held the whole ribbon).
    lbl, held, size, _ = _ribbon(_selloff(0.93, bars=12))
    if held >= size:
        failures.append('pullback fixture never dips below the fast MA')
    elif lbl != 'UPTREND':
        failures.append(f'shallow pullback below the fast MA no longer reads '
                        f'UPTREND (got {lbl})')

    failures += _daily_repair_checks()
    return failures


def _daily_repair_checks() -> list:
    """data_fetcher.repair_daily (2026-10-31, PALLADIUM/PLATINUM/SILVER "bars
    breaking up"): flat and truncated daily bars rebuilt from the hourly feed,
    weekend stubs dropped. Real fixtures first, then synthetic shapes."""
    import numpy as np
    import data_fetcher as dfm
    failures = []

    def _fx(name):
        d = pd.read_parquet(_fixture_path(name, 'D'))
        h = pd.read_parquet(_fixture_path(name, '1h'))
        return d, h

    # Real raw Yahoo data. CL=F's daily already matches its hourly (1.00x):
    # nothing but its one weekend stub may move. GC=F's is truncated (1.50x)
    # and carries flat bars: widened, never narrowed, closes untouched.
    for tk, want_change in (('CL=F', False), ('GC=F', True), ('AAPL', False),
                            ('EURUSD=X', False), ('BTC-USD', False)):
        d, h = _fx(tk)
        r = dfm.repair_daily(tk, d, hourly=h)
        a = d.loc[r.index]
        moved = int(((a['High'] != r['High']) | (a['Low'] != r['Low'])
                     | (a['Open'] != r['Open'])).sum())
        if not (a['Close'] == r['Close']).all():
            failures.append(f'repair_daily changed a {tk} close')
        if (r['High'] < a['High'] - 1e-9).any() or (r['Low'] > a['Low'] + 1e-9).any():
            failures.append(f'repair_daily narrowed a {tk} bar')
        if want_change and moved < 100:
            failures.append(f'repair_daily left the truncated {tk} feed alone ({moved} bars)')
        if not want_change and moved:
            failures.append(f'repair_daily moved {moved} {tk} bars whose feed is not broken')
    d, h = _fx('BTC-USD')
    if len(dfm.repair_daily('BTC-USD', d, hourly=h)) != len(d):
        failures.append('repair_daily dropped crypto weekend bars')

    # Synthetic: weekdays, a flat bar, two weekend stubs, a 24h hourly feed.
    days = pd.bdate_range('2026-01-05', periods=60)
    daily = pd.DataFrame({'Open': 100.0, 'High': 101.0, 'Low': 99.0,
                          'Close': 100.0, 'Volume': 10}, index=days)
    flat_day = days[40]
    daily.loc[flat_day, ['Open', 'High', 'Low']] = 100.0
    fridays = days[days.day_of_week == 4]
    stubs = pd.DatetimeIndex([fridays[2] + pd.Timedelta(days=1),   # a Saturday
                              fridays[4] + pd.Timedelta(days=2)])  # a Sunday
    stub_rows = pd.DataFrame({'Open': 100.0, 'High': 100.0, 'Low': 100.0,
                              'Close': 100.0, 'Volume': 0}, index=stubs)
    daily = pd.concat([daily, stub_rows]).sort_index()
    hours = pd.date_range(days[0] - pd.Timedelta(hours=6), days[-1] + pd.Timedelta(hours=20), freq='h')
    hours = hours[hours.day_of_week < 5]
    hourly = pd.DataFrame({'Open': 100.0, 'High': 103.0, 'Low': 97.0, 'Close': 100.0}, index=hours)
    for tk, widen in (('XX=X', False), ('XX=F', True)):
        r = dfm.repair_daily(tk, daily, hourly=hourly)
        if (r.index.day_of_week >= 5).any():
            failures.append(f'{tk}: weekend stubs not dropped from a weekday market')
        if r.loc[flat_day, 'High'] - r.loc[flat_day, 'Low'] < 5.9:
            failures.append(f'{tk}: flat bar not rebuilt from the hourly range')
        if r.loc[flat_day, 'Close'] != 100.0:
            failures.append(f'{tk}: flat-bar repair moved the close')
        other = days[30]
        wide = r.loc[other, 'High'] - r.loc[other, 'Low']
        if widen and wide < 5.9:
            failures.append(f'{tk}: truncated futures bar (hourly 3x wider) not widened')
        if not widen and abs(wide - 2.0) > 1e-9:
            failures.append(f'{tk}: a non-futures bar with a range was widened')
    # Equity with no flat bar: returned as-is (no hourly read at all).
    clean = daily[daily.index.day_of_week < 5].copy()
    clean.loc[flat_day, ['High', 'Low']] = [101.0, 99.0]
    if not dfm.repair_daily('AAPL', clean, hourly=hourly).equals(clean):
        failures.append('repair_daily changed a clean equity frame')
    if not np.isfinite(dfm.repair_daily('XX=F', daily, hourly=hourly.iloc[:0])['High']).all():
        failures.append('repair_daily broke a frame with no hourly bars')
    return failures


# ---------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--profile', default='ma500')
    ap.add_argument('--update', action='store_true', help='regenerate golden snapshot')
    ap.add_argument('--make-fixtures', action='store_true', help='refreeze fixture data')
    args = ap.parse_args()

    if args.make_fixtures:
        make_fixtures()
        return

    print('Unit checks...', flush=True)
    failures = unit_checks() + check_coverage()
    for f in failures:
        print(f'  ✘ {f}')
    if not failures:
        print('  ✓ all passed')

    print('Golden snapshot...', flush=True)
    current = build_snapshot()

    if args.update:
        with open(GOLDEN_PATH, 'w') as f:
            json.dump(current, f, indent=1, sort_keys=True)
        n_fires = sum(len(v['fires']) for v in current.values())
        print(f'  ✓ golden updated: {len(current)} frames, {n_fires} fires -> {GOLDEN_PATH}')
        sys.exit(1 if failures else 0)

    if not os.path.exists(GOLDEN_PATH):
        print(f'  ✘ no golden file at {GOLDEN_PATH} — run with --update first')
        sys.exit(1)
    with open(GOLDEN_PATH) as f:
        golden = json.load(f)

    problems = compare(golden, current)
    if problems:
        print(f'  ✘ {len(problems)} differences vs golden:')
        for p in problems[:40]:
            print(f'    {p}')
        if len(problems) > 40:
            print(f'    ... and {len(problems) - 40} more')
        print('\n  If this change is INTENTIONAL: rerun the backtest, review the diff,')
        print('  then refresh the snapshot with: python3 tests/golden_test.py --update')
    else:
        n_fires = sum(len(v['fires']) for v in golden.values())
        print(f'  ✓ identical to golden ({len(golden)} frames, {n_fires} fires)')

    sys.exit(1 if (failures or problems) else 0)


if __name__ == '__main__':
    main()
