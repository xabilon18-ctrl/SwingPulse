"""Completed-bar trend context shared by every SwingPulse screen.

The Daily 500 defines the main trend; each smaller chart uses its own 500
for direction. Channel geometry and MA ordering are separate observations.
"""
from __future__ import annotations

import math
import pandas as pd
import os
import sys
# The project root, for _active_config (the chart feed has it on the path
# already; a module imported on its own may not).
_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)
from _active_config import SIGNAL_TF_INTRADAY, SIGNAL_TF_HOURS, TIMEFRAME_TABLE  # noqa: E402

# The signals the Alerts tab lists on 15m and 2m (user, 2026-12-31: "give me B3
# and B4 ... on 15 and 2 minutes"), with their sell mirrors. 15m here, 2m in the app
# (modules/minute-signals.js).
MINUTE_CODES = ('B3', 'S3', 'B4', 'S4')
MINUTE_ALERT_DAYS = 3      # a weekend must not empty the list

UP, DOWN, UNKNOWN = 'UPTREND', 'DOWNTREND', 'NEUTRAL'


def _tf_hours(tf):
    """An intraday timeframe's bar length in hours (TIMEFRAME_TABLE `hours`,
    1 when not given; 4H's 4 from before its row went)."""
    if tf == '4H':
        return 4
    return next((t.get('hours', 1) for t in TIMEFRAME_TABLE if t['code'] == tf), 1)


def _num(value):
    return float(value) if value is not None and math.isfinite(float(value)) else None


def _recent(events, often=60):
    """The last 60 events besides B2/S2, plus the last `often` B2/S2: those fire
    often since 2026-12-23 and would push the older B1-B5 labels off the chart."""
    few = [i for i, e in enumerate(events) if e['code'] in ('B2', 'S2')][-often:]
    rest = [i for i, e in enumerate(events) if e['code'] not in ('B2', 'S2')][-60:]
    return [events[i] for i in sorted(few + rest)]


def frame_context(frame, tf, now=None):
    """Use full, unrounded history; never a projected MA or a forming candle."""
    now = pd.Timestamp(now) if now is not None else pd.Timestamp.now(tz='UTC')
    now = now.tz_localize('UTC') if now.tzinfo is None else now.tz_convert('UTC')
    times = pd.to_datetime(frame.index, utc=True)
    duration = pd.Timedelta(days=1) if tf == 'D' else pd.Timedelta(hours=_tf_hours(tf))
    closed = frame.loc[times + duration <= now]
    # A futures contract change is taken out before anything is judged
    # (data_fetcher.on_daily_contract); a past price is then reported on the
    # contract its own candle is drawn on.
    drawn = lambda stamp, price: price      # noqa: E731
    if 'Roll' in closed.columns and len(closed):
        from data_fetcher import continuous
        back = closed['Roll'] / closed['Roll'].iloc[-1]
        drawn = lambda stamp, price: price / float(back.loc[stamp])      # noqa: E731
        closed = continuous(closed)
    if closed.empty:
        return {'direction': UNKNOWN, 'asOf': None, 'mas': {}, 'events': []}
    close = closed['Close']
    mas = {p: close.rolling(p, min_periods=p).mean() for p in (50, 250, 500)}
    direction, since, events = UNKNOWN, None, []
    # Equality retains the last confirmed side. A missing average cannot
    # create a trend, and the first available side is not a crossover alert.
    for stamp, price, average in zip(closed.index, close, mas[500]):
        if pd.isna(price) or pd.isna(average):
            continue
        equal = math.isclose(float(price), float(average), rel_tol=1e-12, abs_tol=1e-12)
        next_direction = direction if equal else UP if price > average else DOWN
        if next_direction != direction:
            since = pd.Timestamp(stamp).strftime('%Y-%m-%d' if tf == 'D' else '%Y-%m-%d %H:%M')
            if direction != UNKNOWN:
                events.append({'at': since, 'code': 'B1' if next_direction == UP else 'S1',
                               'price': float(drawn(stamp, price)), 'ma500': float(drawn(stamp, average))})
            direction = next_direction
    values = {str(p): _num(s.iloc[-1]) for p, s in mas.items() if pd.notna(s.iloc[-1])}
    if pd.isna(close.iloc[-1]) or '500' not in values:
        direction, since = UNKNOWN, None
    stack = None
    if len(values) == 3:
        a, b, c = (values[str(p)] for p in (50, 250, 500))
        state = 'BULL' if a > b > c else 'BEAR' if a < b < c else 'MIXED'
        pairs = [(abs(values[str(a)] - values[str(b)]) / abs(values[str(b)]) * 100, f'{a}x{b}')
                 for a, b in ((50, 250), (250, 500), (50, 500)) if values[str(b)] != 0]
        gap, pair = min(pairs) if pairs else (None, '')
        state_history = pd.Series('MIXED', index=closed.index)
        state_history[(mas[50] > mas[250]) & (mas[250] > mas[500])] = 'BULL'
        state_history[(mas[50] < mas[250]) & (mas[250] < mas[500])] = 'BEAR'
        warm = mas[500].notna()
        changes = state_history[warm].ne(state_history[warm].shift())
        changed = changes.index[changes]
        flip = len(closed) - 1 - closed.index.get_loc(changed[-1]) if len(changed) else None
        stack = {'state': state, 'gap': gap, 'pair': pair, 'flip': flip}
    # The chart feed and production rows use the exact same signal engine.
    # 1H took 4H's place on 2026-11-04 (4H removed), 2H took 1H's on 2026-12-12,
    # 3H took 2H's on 2026-12-16.
    if tf in ('D', '1H', '2H', '3H', '4H'):
        from workflow_signals import add_workflow_signals
        extras = {}
        signalled = add_workflow_signals(closed, tf=tf, extras=extras)
        fmt = '%Y-%m-%d' if tf == 'D' else '%Y-%m-%d %H:%M'
        events = []
        for stamp, row in signalled[signalled.primary_signal.ne('') | signalled.swing_signal.ne('')].iterrows():
            # B5/S5 on Daily only (user, 2026-12-31: "B5 only applies to the daily charts").
            for code in (row.primary_signal, row.swing_signal if tf == 'D' else ''):
                if not code:
                    continue
                e = {'at': pd.Timestamp(stamp).strftime(fmt), 'code': code, 'price': float(drawn(stamp, row.Close))}
                # A B1/S1 is known when its window has passed (`at`); the chart
                # puts its label on the candle that crossed MA500 (`from`).
                if code in ('B1', 'S1') and pd.notna(row.trend_cross_at):
                    e['from'] = pd.Timestamp(row.trend_cross_at).strftime(fmt)
                events.append(e)
        # The trend's direction is the engine's: a provisional cross does not
        # change it until its window passes (20 Dec 2026 rules).
        engine_dir = signalled.established_trend.iloc[-1]
        if engine_dir in (UP, DOWN) and direction != UNKNOWN:
            crossed = signalled.trend_cross_at.dropna()
            if len(crossed):
                since = pd.Timestamp(crossed.iloc[-1]).strftime(fmt)
            direction = engine_dir
        swings = [{'at': pd.Timestamp(s['at']).strftime(fmt), 'kind': s['kind'], 'n': s['n'],
                   'price': float(drawn(s['at'], s['price'])), 'retest': s['retest']} for s in extras.get('swings', [])[-16:]]
        coming = [c for c in extras.get('coming', []) if tf == 'D' or c['code'] not in ('B5', 'S5')]
        # `provisional`: a close past MA500 is waiting out its window, so the
        # direction may differ from the side of MA500 the close is on.
        return {'direction': direction, 'asOf': pd.Timestamp(closed.index[-1]).strftime(fmt),
                'since': since, 'close': _num(close.iloc[-1]), 'mas': values, 'stack': stack,
                'events': _recent(events), 'swings': swings, 'coming': coming,
                'provisional': any(c.get('pending') for c in coming)}
    return {'direction': direction, 'asOf': pd.Timestamp(closed.index[-1]).strftime('%Y-%m-%d' if tf == 'D' else '%Y-%m-%d %H:%M'),
            'since': since, 'close': _num(close.iloc[-1]), 'mas': values, 'stack': stack,
            'events': events[-60:]}


def minute_events(frame, now):
    """[[code, bar start, price], ...] of MINUTE_CODES on a finished 15m frame,
    the last MINUTE_ALERT_DAYS days. On one contract, as frame_context."""
    from workflow_signals import add_workflow_signals
    judged = frame
    if 'Roll' in frame.columns:
        from data_fetcher import continuous
        judged = continuous(frame)
    codes = add_workflow_signals(judged, tf='15m').primary_signal
    since = now - pd.Timedelta(days=MINUTE_ALERT_DAYS)
    return [[code, pd.Timestamp(t).strftime('%Y-%m-%d %H:%M'), float(price)]
            for t, code, price in zip(frame.index, codes, frame['Close']) if code in MINUTE_CODES and t >= since]


def minute_alerts(events, now=None):
    """alerts_15m.json: every instrument's minute_events, newest first, in the
    shape of workflow_ev up to the price."""
    now = pd.Timestamp(now) if now is not None else pd.Timestamp.now(tz='UTC')
    since = (now - pd.Timedelta(days=MINUTE_ALERT_DAYS)).strftime('%Y-%m-%d %H:%M')
    ev = [[name, '15m', code, 0, 1 if code[0] == 'B' else -1, at, price]
          for name, rows in events.items() for code, at, price in rows or [] if at >= since]
    ev.sort(key=lambda e: e[5], reverse=True)
    return {'generated_at': now.strftime('%Y-%m-%dT%H:%M:%SZ'), 'ev': ev}


def workflow_context(built):
    """Compact all-instrument context; no per-chart downloads needed for filters."""
    # Swings and coming signals stay in each chart's own bundle: in this
    # all-instrument file they would add about 1 MB for nothing.
    # B2/S2 the same: the last 10 are plenty for the filters.
    return {tf: {name: {k: _recent(v, 10) if k == 'events' else v
                        for k, v in b['context'].items() if k not in ('swings', 'coming')}
                 for name, b in built.get(tf, {}).items() if b.get('context')}
            for tf in ('D', SIGNAL_TF_INTRADAY)}


def workflow_alerts(built, now=None):
    """Independent Daily and intraday signals (SIGNAL_TF_INTRADAY: 1H took 4H's
    place on 2026-11-04, 2H took 1H's on 2026-12-12, 3H took 2H's on 2026-12-16);
    its MA interactions in its
    own direction are entry context."""
    now = pd.Timestamp(now) if now is not None else pd.Timestamp.now(tz='UTC')
    now = now.tz_localize('UTC') if now.tzinfo is None else now.tz_convert('UTC')
    ev = []
    for tf in ('D', SIGNAL_TF_INTRADAY):
        cutoff = now - pd.Timedelta(days=10 if tf == 'D' else 5)
        for name, b in built.get(tf, {}).items():
            for e in b.get('context', {}).get('events', []):
                if e['code'] not in ('B1', 'S1', 'B2', 'S2', 'B3', 'S3', 'B4', 'S4'):
                    continue    # B5/S5: chart labels only, not Alerts yet
                stamp = pd.Timestamp(e['at'], tz='UTC')
                if stamp < cutoff:
                    continue
                ev.append([name, tf, e['code'], 500 if e['code'] in ('B1', 'S1') else 0,
                           1 if e['code'].startswith('B') else -1, e['at'], e['price'], None, None, None])
    # Current entry context is explicitly separate from historical setup events.
    # These are completed intraday interactions, not a second independent signal stream.
    entries = {}
    for name, b in built.get(SIGNAL_TF_INTRADAY, {}).items():
        h1 = b.get('context', {})
        direction = h1.get('swingDirection') or h1.get('direction')
        if direction not in (UP, DOWN):
            continue
        if 'entries' in b.get('context', {}):
            matches = [e for e in b['context']['entries'] if e['direction'] == direction]
            if matches:
                entries[name] = sorted(matches, key=lambda e: e['at'], reverse=True)[:3]
            continue
        matches = []
        for i, kind, period, side, value in b.get('xm', []):
            if not 0 <= i < len(b['c']):
                continue
            prev, current = b['c'][i - 1] if i else None, b['c'][i]
            crossed = prev is not None and current is not None and value is not None and (prev-value)*(current-value) < 0
            j = i + 1 if kind == 'after' or crossed else i
            if j >= len(b['t']):
                continue
            stamp = pd.Timestamp(b['t'][j], tz='UTC')
            if stamp + pd.Timedelta(hours=SIGNAL_TF_HOURS) > now or stamp < now - pd.Timedelta(days=5):
                continue
            dr = UP if (side == 'up' if kind == 'after' else side == 'dn') else DOWN
            if dr != direction:
                continue
            matches.append({'at': b['t'][j], 'kind': 'cross' if kind == 'after' else 'touch',
                            'period': period, 'level': value, 'price': b['c'][j], 'direction': dr})
        if matches:
            entries[name] = sorted(matches, key=lambda e: e['at'], reverse=True)[:3]
    ev.sort(key=lambda e: e[5], reverse=True)
    ev.sort(key=lambda e: 0 if e[1] == 'D' and e[2] in ('B1', 'S1') else 1)
    return {'workflow_version': 1, 'workflow_ev': ev, 'linked_entries': entries}
