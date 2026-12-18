"""signal_clusters.py — the Alerts tab's Signal clusters (2026-12-18).

User, 2026-12-18: "now let's fill in the signal clusters with real data", after
the Alerts Filter's Signal clusters section was laid out (B1/S1 on the
intraday signal timeframe, B1-B4 and S1-S4 on Daily). Asked first: a Daily
cluster is 6 or more instruments (the intraday one stays at 4 or more), the
days count runs to "next opposite reversal", and a signal-cluster pick works
alone (no other Alerts filter applies).

A cluster is config.SIGNAL_CLUSTER_MIN[tf] or more instruments whose CHART
MARKER (the bundle's `sg`, exactly what the chart draws) has the same code on
the same bar: the same 3H bar (its opening time, UTC), or the same Daily date.
For each member: the days until that instrument's next opposite reversal on
the same timeframe (a buy, B1-B4, runs to its next S1; a sell, S1-S4, to its
next B1), or, while none has come, the days so far (`open`).

The history is what the chart bundles hold (about a year of 3H, several years
of Daily). signal_clusters.json:
  {'generated_at', 'min': {tf: n},
   'tf': {tf: [[bar, code, reason, [[name, days, open], ...]], ...]}}
newest first; `bar` is 'YYYY-MM-DD HH:MM' (UTC) on 3H, 'YYYY-MM-DD' on Daily;
`reason` is what the instrument list itself shows (see reason()).
"""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime

BUYS = ('B1', 'B2', 'B3', 'B4')
SELLS = ('S1', 'S2', 'S3', 'S4')


def _ts(t: str) -> datetime:
    t = str(t)
    return datetime.strptime(t[:16], '%Y-%m-%d %H:%M') if len(t) > 10 else datetime.strptime(t[:10], '%Y-%m-%d')


def opposite(code: str) -> str:
    """The reversal that ends a signal's run: S1 after any buy, B1 after any sell."""
    return 'S1' if code in BUYS else 'B1'


# ── The reason from the data ────────────────────────────────────────────────

def currency_legs(name: str, group: str) -> list[tuple[str, int]]:
    """The currencies an instrument carries, +1 where the currency rises when
    the instrument rises: EURUSD up = EUR up, USD down."""
    if group == 'Currency' and len(name) == 6 and name.isalpha():
        return [(name[:3], 1), (name[3:], -1)]
    if group == 'Currency Index' and name.endswith('_IDX'):
        return [(name[:-4], 1)]
    if name == 'USDX':
        return [('USD', 1)]
    return []


def reason(code: str, names: list[str], meta: dict) -> str:
    """Facts the instrument list shows: the currency the pairs share and which
    way it went (at least 75% one way), the main groups, a sector held by at
    least half. One line."""
    d = 1 if code in BUYS else -1
    tally = defaultdict(lambda: {'up': [], 'down': []})
    for n in names:
        for ccy, sign in currency_legs(n, meta.get(n, {}).get('group', '')):
            tally[ccy]['up' if sign * d > 0 else 'down'].append(n)
    parts = []
    for ccy, t in sorted(tally.items(), key=lambda kv: -len(kv[1]['up']) - len(kv[1]['down'])):
        total = len(t['up']) + len(t['down'])
        if total < 2:
            continue
        side, same = ('stronger', t['up']) if len(t['up']) >= len(t['down']) else ('weaker', t['down'])
        if len(same) * 4 >= total * 3:
            parts.append(f'{ccy} {side} in {len(same)} of {total}')
        if len(parts) == 2:
            break
    groups = Counter(meta.get(n, {}).get('group') or 'Other' for n in names).most_common()
    shown = ', '.join(f'{g} {c}' for g, c in groups[:3]) + (f', +{len(groups) - 3} more' if len(groups) > 3 else '')
    parts.append(shown)
    sector, cnt = Counter(meta.get(n, {}).get('sector') or '' for n in names).most_common(1)[0]
    if sector and cnt >= 2 and cnt * 2 >= len(names):
        parts.append(f'{cnt} of {len(names)} {sector}')
    return ' · '.join(parts)


# ── Clusters ────────────────────────────────────────────────────────────────

def clusters_for(bundles: dict, min_size: int, now: datetime, daily: bool, meta: dict) -> list:
    """[[bar, code, reason, [[name, days, open], ...]], ...] newest first."""
    by_bar = defaultdict(list)
    for name, b in bundles.items():
        t = (b or {}).get('t') or []
        marks = sorted((i, code) for i, code in (b.get('sg') or []) if 0 <= i < len(t))
        marks = [(str(t[i]), code) for i, code in marks]
        for j, (at, code) in enumerate(marks):
            if code not in BUYS + SELLS:
                continue
            opp = opposite(code)
            nxt = next((a for a, c in marks[j + 1:] if c == opp), None)
            days = ((_ts(nxt) if nxt else now) - _ts(at)).total_seconds() / 86400
            bar = at[:10] if daily else at[:16]
            by_bar[(bar, code)].append([name, round(max(days, 0.0), 1), 0 if nxt else 1])
    out = [[bar, code, reason(code, [m[0] for m in members], meta), sorted(members)]
           for (bar, code), members in by_bar.items() if len(members) >= min_size]
    out.sort(key=lambda c: (c[0], c[1]), reverse=True)
    return out


def build_signal_clusters(built: dict, min_size: dict, meta: dict, now: datetime) -> dict:
    """built: {tf: {name: bundle}} for the signal timeframes, markers attached."""
    out = {'generated_at': now.strftime('%Y-%m-%dT%H:%M:%SZ'), 'min': {}, 'tf': {}}
    for tf, bundles in built.items():
        k = min_size.get(tf, min_size.get('intraday', 4))
        out['min'][tf] = k
        out['tf'][tf] = clusters_for(bundles or {}, k, now, tf == 'D', meta)
    return out
