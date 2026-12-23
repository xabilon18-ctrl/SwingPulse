"""Daily/4H closed-bar signal rules for the shared SwingPulse workflow.

No Daily-direction gate is applied to 4H: a native sell can be a minor move
inside a Daily uptrend, and the mirrored buy is equally eligible.
"""
import math
import pandas as pd

RULE_VERSION = 'daily500-4h-v3'   # v3 (2026-12-23): B2/S2 also in clean trends
CODES = {'B1', 'S1', 'B2', 'S2', 'B3', 'S3', 'B4', 'S4'}
SWING_CODES = {'B5', 'S5'}

# The 20 Dec 2026 rules (in plain words: HOW_I_READ_THE_MARKET.md;
# user, 2026-12-21: "use your defaults"):
#   * a close past MA500 against the trend is PROVISIONAL. It becomes B1/S1
#     when no CANCEL_CLOSES closes in a row come back within WINDOW candles;
#     the code is written on the candle where that is known (the cross candle
#     is kept in `trend_cross_at` for the chart), so no bar is ever rewritten.
#     Cancelled: the CANCEL_CLOSES-th close back is a B4/S4 of the trend.
#   * a top is the highest high before CANCEL_CLOSES closes in a row below
#     MA50, counted while closes are above it (bottoms
#     mirror); wicks within BAND of the previous unbroken top are the same top.
#     B5/S5 = a close beyond that top/bottom; a close back cancels it and it
#     may fire again; a close past MA50 ends it. Written to `swing_signal`,
#     not `primary_signal`, so the Daily table and the ledger are unchanged.
WINDOW = {'D': 20}
WINDOW_INTRADAY = 16
CANCEL_CLOSES = 2
BAND = {'D': 0.03}
BAND_INTRADAY = 0.01


def window_for(tf):
    return WINDOW.get(tf, WINDOW_INTRADAY)


def band_for(tf):
    return BAND.get(tf, BAND_INTRADAY)


def add_workflow_signals(frame, tf='D', extras=None):
    """Caller supplies completed bars. Keep legacy research rules unchanged.

    `extras`, when a dict, receives 'swings' and 'coming' (never df.attrs:
    pandas deep-copies attrs on every operation, which made a full data run
    several times slower on 2026-12-21)."""
    df = frame.copy()
    for period in (50, 250, 500):
        df[f'ma_{period}'] = df.Close.rolling(period, min_periods=period).mean()
    legacy = None
    if {'Open', 'High', 'Low'}.issubset(df.columns):
        from signals import add_signals
        legacy = add_signals(df, ma_periods=[50, 250, 500], refire_pct=0.0,
                             tf=RULE_VERSION + '-' + tf, recover_above_all=True)
    window, band = window_for(tf), band_for(tf)
    closes, anchors = df.Close.to_numpy(), df.ma_500.to_numpy()
    ma50 = df.ma_50.to_numpy()
    highs = df.High.to_numpy() if 'High' in df.columns else closes
    lows = df.Low.to_numpy() if 'Low' in df.columns else closes
    direction, run = '', 0
    pending = None          # {'j': cross candle, 'back': closes in a row back}
    sw = None               # swing state of the current trend
    swings = []             # [{'i', 'kind', 'n', 'price', 'retest'}]
    directions, runs, codes, descriptions, crosses, swing_codes = [], [], [], [], [], []

    def new_swing_state():
        return {'peak': None, 'peak_i': None, 'top': None, 'top_i': None, 'hit': False,
                'on': False, 'n': 0, 'broken': False, 'away': 0}

    for i, (close, anchor) in enumerate(zip(closes, anchors)):
        code, description = '', 'Daily MA500 history unavailable' if tf == 'D' else 'Native MA500 history unavailable'
        cross_at, swing_code = '', ''
        if pd.notna(close) and pd.notna(anchor):
            equal = math.isclose(float(close), float(anchor), rel_tol=1e-12, abs_tol=1e-12)
            side = '' if equal else 'UPTREND' if close > anchor else 'DOWNTREND'
            changed = False
            if not direction:
                if side:
                    direction, changed, sw = side, True, new_swing_state()
            elif pending is not None:
                pending['back'] = pending['back'] + 1 if side == direction else 0
                if pending['back'] >= CANCEL_CLOSES:
                    code = 'B4' if direction == 'UPTREND' else 'S4'
                    pending = None
                elif i - pending['j'] >= window:
                    j = pending['j']
                    direction = 'DOWNTREND' if direction == 'UPTREND' else 'UPTREND'
                    code, changed = ('B1' if direction == 'UPTREND' else 'S1'), True
                    cross_at = str(j)
                    pending = None
                    sw = new_swing_state()
                    d = 1 if direction == 'UPTREND' else -1
                    for k in range(j, i + 1):
                        ext = highs[k] if d > 0 else -lows[k]
                        if pd.notna(ext) and (sw['peak'] is None or ext > sw['peak']):
                            sw['peak'], sw['peak_i'] = ext, k
            elif side and side != direction:
                pending = {'j': i, 'back': 0}
            run = 1 if changed else run + 1 if direction else 0
            # Legacy B2-B4 / S2-S4: only on the trend's own side of MA500.
            if not code and legacy is not None:
                candidate = str(legacy.primary_signal.iloc[i])
                if candidate in CODES - {'B1', 'S1'}:
                    if (candidate.startswith('B') and direction == 'UPTREND' and close > anchor) or \
                            (candidate.startswith('S') and direction == 'DOWNTREND' and close < anchor):
                        code = candidate
            # B5/S5 and the trend's tops / bottoms.
            if sw is not None and direction and pd.notna(ma50[i]) and not changed:
                d = 1 if direction == 'UPTREND' else -1
                sc = d * close
                ext = highs[i] if d > 0 else -lows[i]
                if sw['on']:
                    if d * (close - ma50[i]) < 0:
                        sw['on'] = False          # ended at MA50: the top stays broken
                    elif sc < sw['top']:
                        sw['on'], sw['hit'], sw['broken'] = False, False, False
                if sw['top'] is not None and not sw['hit'] and not sw['on'] and sc > sw['top']:
                    swing_code = 'B5' if d > 0 else 'S5'
                    sw['hit'], sw['on'], sw['broken'] = True, True, True
                elif sw['top'] is not None and sw['hit'] and not sw['on'] and sc < sw['top']:
                    sw['hit'], sw['broken'] = False, False
                # The extreme counts only while closes are on the trend's side
                # of MA50; a pullback is CANCEL_CLOSES closes past MA50 in a row.
                if d * (close - ma50[i]) > 0:
                    sw['away'] = 0
                    if pd.notna(ext) and (sw['peak'] is None or ext > sw['peak']):
                        sw['peak'], sw['peak_i'] = ext, i
                else:
                    sw['away'] += 1
                if sw['away'] == CANCEL_CLOSES and sw['peak'] is not None:
                    kind = 'top' if d > 0 else 'bottom'
                    same = sw['top'] is not None and not sw['broken'] and \
                        abs(sw['peak'] - sw['top']) <= band * abs(sw['top'])
                    if same:
                        swings.append({'i': sw['peak_i'], 'kind': kind, 'n': sw['n'],
                                       'price': float(abs(sw['peak'])), 'retest': True})
                        sw['top'] = max(sw['top'], sw['peak'])
                    else:
                        sw['n'] += 1
                        sw['top'], sw['top_i'] = sw['peak'], sw['peak_i']
                        swings.append({'i': sw['peak_i'], 'kind': kind, 'n': sw['n'],
                                       'price': float(abs(sw['peak'])), 'retest': False})
                    sw['hit'], sw['broken'] = sc > sw['top'], False
                    sw['peak'], sw['peak_i'] = None, None
            role = 'Daily main trend' if tf == 'D' else f'{tf} direction'
            description = f'{role}: {direction.lower() or "unavailable"}'
            if code in ('B1', 'S1'):
                description += f' — closes stayed past MA500 for {window} candles'
            elif code in ('B4', 'S4') and legacy is not None and str(legacy.primary_signal.iloc[i]) != code:
                description += f' — {CANCEL_CLOSES} closes back across MA500 cancelled the provisional cross'
            elif code:
                description += f' — {code} pullback'
            if pending is not None:
                description += f' — provisional cross, {window - (i - pending["j"])} candles to confirm'
            directions.append(direction)
        else:
            directions.append('')
        runs.append(run if directions[-1] else 0)
        codes.append(code)
        descriptions.append(description)
        crosses.append(cross_at)
        swing_codes.append(swing_code)
    # Coming signals, from the last candle (for the chart's grey labels).
    coming = []
    last = len(closes) - 1
    if last >= 0 and directions and directions[-1] and pd.notna(anchors[last]):
        d = 1 if directions[-1] == 'UPTREND' else -1
        level = float(anchors[last])
        if pending is not None:
            coming.append({'code': 'S1' if d > 0 else 'B1', 'level': level, 'pending': True,
                           'candles': int(window - (last - pending['j']))})
            coming.append({'code': 'B4' if d > 0 else 'S4', 'level': level, 'pending': True})
        else:
            coming.append({'code': 'S1' if d > 0 else 'B1', 'level': level})
        if sw is not None and sw['top'] is not None and not sw['hit'] and not sw['on']:
            coming.append({'code': 'B5' if d > 0 else 'S5', 'level': float(abs(sw['top']))})
    if isinstance(extras, dict):
        extras['coming'] = coming
        extras['swings'] = [{'at': df.index[s_['i']], 'kind': s_['kind'], 'n': s_['n'],
                             'price': s_['price'], 'retest': s_['retest']} for s_ in swings]
    df['trend_cross_at'] = [df.index[int(c)] if c else pd.NaT for c in crosses]
    df['swing_signal'] = swing_codes
    df['primary_signal'] = codes
    df['signal_confidence'] = ['standard' if code else '' for code in codes]
    df['confirmation_status'] = descriptions
    df['established_trend'] = directions
    df['trend_direction'] = [direction or 'NEUTRAL' for direction in directions]
    df['trend_run_days'] = runs
    df['watch_flag'] = ''
    df['potential_turning_point_flag'] = ''
    df['new_trend_flag'] = [code in ('B1', 'S1') for code in codes]
    df['signal_rule_version'] = RULE_VERSION
    return df
