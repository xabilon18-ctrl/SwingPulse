/* The current and previous trend channels, placed the way the user draws them
   (user, 2026-12-29: "it has to have both. I need to see what the previous
   trend was, and what the current trend is"). Measured on the user's own Daily
   and 3H channels on the indices, gold, the dollar index, Bitcoin and Ether only (user, 2026-12-29: "You can only study from the ones
   I'm telling you now"):
   - a trend runs from its B1 / S1 (MA500 cross that stood) to the next one,
     and its leg from the turning point before that signal (lowest low before a
     B1, highest high before an S1);
   - the trend-side edge runs parallel to MA500 (user, same day: "the trend line
     is in parallel with the 500-day moving average"), as it slopes over the
     leg's last quarter, and meets it at the trend's end. A Daily leg under 500
     candles slopes as price does instead (MA500 still holds the trend before
     it, and the user's lines follow price there), as does any leg MA500 still
     points against;
   - the midline sits on the furthest price got from that edge, the far edge
     mirrors it, so width = 2 x that reach;
   - a current trend that has not reached as far yet is drawn at the previous
     channel's width, with its own width so far kept in `own`.
   The hold rule is workflow_signals.py's: a cross stands after `hold` candles
   and is cancelled by two closes in a row back over MA500. */
(function (root) {
  'use strict';
  // workflow_signals.window_for: 20 on Daily, 16 on anything shorter. 2m, 5m and
  // 15m since 2026-12-29 (user: "the logic is the same for the channels"); they
  // carry no B1 / S1 marks of their own, only their own MA500's crosses.
  const HOLD = { D: 20, '3H': 16, '15m': 16, '10m': 16, '5m': 16, '2m': 16 };
  const CANCEL_CLOSES = 2, SLOW = 500;

  function average(c, period) {
    const out = new Array(c.length).fill(null);
    let sum = 0, bad = 0;
    for (let i = 0; i < c.length; i++) {
      if (c[i] == null) bad++; else sum += c[i];
      if (i >= period) { if (c[i - period] == null) bad--; else sum -= c[i - period]; }
      if (i >= period - 1 && !bad) out[i] = sum / period;
    }
    return out;
  }

  // [{ i, d, at }]: the candle that crossed, the direction and the candle that
  // confirmed it, confirmed ones only.
  function trends(c, m, hold) {
    const out = [];
    let d = 0, cross = -1, back = 0;
    for (let i = 0; i < c.length; i++) {
      if (c[i] == null || m[i] == null || c[i] === m[i]) continue;
      const side = c[i] > m[i] ? 1 : -1;
      if (!d) { d = side; out.push({ i, d, at: i }); continue; }
      if (cross >= 0) {
        back = side === d ? back + 1 : 0;
        if (back >= CANCEL_CLOSES) cross = -1;
        else if (i - cross >= hold) { d = -d; out.push({ i: cross, d, at: i }); cross = -1; back = 0; }
      } else if (side !== d) { cross = i; back = 0; }
    }
    return out;
  }

  // Least-squares slope of v over candles from..to.
  function slopeOf(v, from, to) {
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = from; i <= to; i++) if (v[i] != null) { const x = i - from; n++; sx += x; sy += v[i]; sxx += x * x; sxy += x * v[i]; }
    const den = n * sxx - sx * sx;
    return n > 2 && den ? (n * sxy - sx * sy) / den : 0;
  }

  // The channel of trend k, or null when it has no room to fit one.
  function fit(b, m, list, k, tf) {
    const { i: from, d } = list[k], end = k + 1 < list.length ? list[k + 1].i : b.c.length - 1;
    const near = d > 0 ? b.l : b.h, far = d > 0 ? b.h : b.l;
    let turn = -1;
    for (let i = k ? list[k - 1].i : 0; i <= from; i++)
      if (near[i] != null && (turn < 0 || d * (near[i] - near[turn]) < 0)) turn = i;
    if (turn < 0 || end - turn < 2 || m[end] == null) return null;
    // The first of these that runs the trend's own way: a short leg's price can
    // slope against it by the time the next signal ends it.
    const ma = slopeOf(m, end - Math.floor((end - turn) / 4), end), price = slopeOf(b.c, turn, end);
    const slope = (tf === 'D' && end - turn < SLOW ? [price, ma] : [ma, price])
      .concat((m[end] - near[turn]) / (end - turn)).find(v => d * v > 0);
    if (!slope) return null;
    const edge = i => m[end] + slope * (i - end);
    let reach = 0;
    for (let i = turn; i <= end; i++) if (far[i] != null) reach = Math.max(reach, d * (far[i] - edge(i)));
    if (!(reach > 0)) return null;
    return { d, turn, from, end, near: edge(turn), slope, own: 2 * reach };
  }

  function drawing(b, f, width, role) {
    const mid = f.near + f.d * width / 2;
    return { kind: 'channel', t1: String(b.t[f.turn]), p1: mid, t2: String(b.t[f.end]), p2: mid + f.slope * (f.end - f.turn),
      up: width / 2, dn: -width / 2, seed: 1, role, own: f.own, dash: true, strokeWeight: role === 'current' ? 2 : 1 };
  }

  // THE MINUTE CHARTS (user, 2026-12-31, US100 15m, with a picture of what Apply
  // channels drew and of what "it should have done"): "It doesn't give direction".
  // MA500 is flat there by the time a trend ends, and a dip just under it had
  // counted as a trend. So on these:
  // - a cross that hardly leaves MA500 is part of the trend before it;
  // - the trend-side edge runs from the turning point along price itself, under
  //   the lows of a rise (over the highs of a fall): of a finished trend up to
  //   where price first came back to MA500 after its furthest point;
  // - the midline sits on the furthest reach. A current trend is measured from
  //   where the last one stopped gaining, so the range at the top counts.
  const SWING = { '15m': 1, '10m': 1, '5m': 1, '2m': 1 }, MINOR = 0.2;

  // trends() without the minor ones, read left to right so a trend once counted
  // never disappears: a new one counts when price has got a fifth as far from
  // MA500 as in the trend before it (`at`: the candle that did it).
  function majorTrends(b, m, list) {
    const out = [], size = [], n = b.c.length;
    list.forEach((t, k) => {
      const end = k + 1 < list.length ? list[k + 1].i : n - 1, far = t.d > 0 ? b.h : b.l, had = size.length - 1;
      const need = had < 0 || out[had].d === t.d ? 0 : MINOR * size[had];
      let most = 0, at = need ? -1 : t.i;
      for (let i = t.i; i <= end; i++) {
        if (far[i] == null || m[i] == null) continue;
        most = Math.max(most, t.d * (far[i] - m[i]));
        if (at < 0 && most >= need) at = i;
      }
      if (had >= 0 && out[had].d === t.d) size[had] = Math.max(size[had], most);      // back from a minor one
      else if (at >= 0) { out.push({ ...t, at: Math.max(t.at, at) }); size.push(most); }
    });
    return out;
  }
  const listOf = (b, m, tf) => { const list = trends(b.c, m, HOLD[tf]); return SWING[tf] ? majorTrends(b, m, list) : list; };

  function extreme(v, from, to, sign) {      // the highest (sign 1) or lowest (-1) candle
    let at = -1;
    for (let i = Math.max(0, from); i <= to; i++) if (v[i] != null && (at < 0 || sign * (v[i] - v[at]) > 0)) at = i;
    return at;
  }
  function fitSwing(b, m, list, k) {
    const { i: from, d } = list[k], current = k + 1 === list.length, last = b.c.length - 1;
    const near = d > 0 ? b.l : b.h, far = d > 0 ? b.h : b.l;
    const turn = extreme(near, k ? list[k - 1].i : 0, from, -d);
    let end = current ? last : list[k + 1].i;
    if (turn < 0 || end - turn < 8) return null;
    if (!current) {
      const top = extreme(far, turn, end, d);
      for (let i = top + 1; i <= end; i++) if (near[i] != null && m[i] != null && d * (near[i] - m[i]) <= 0) { end = i; break; }
    }
    // The steepest line from the turn with all of price on its own side. The
    // first quarter is left out: a round top would lay it flat.
    let slope = null;
    for (let i = turn + Math.max(4, Math.ceil((end - turn) / 4)); i <= end; i++) {
      if (near[i] == null) continue;
      const v = (near[i] - near[turn]) / (i - turn);
      if (slope == null || d * (v - slope) < 0) slope = v;
    }
    if (slope == null || !(d * slope > 0)) return null;
    // Where the last trend stopped gaining, for a current one.
    let since = turn;
    if (current && k) {
      const before = fitSwing(b, m, list, k - 1);
      if (before && before.reachAt < turn) since = before.reachAt;
    }
    let reach = 0, reachAt = turn;
    for (let i = since; i <= end; i++) {
      const v = far[i] == null ? 0 : d * (far[i] - near[turn] - slope * (i - turn));
      if (v > reach) { reach = v; reachAt = i; }
    }
    return reach > 0 ? { d, turn, from, end, near: near[turn], slope, own: 2 * reach, reachAt } : null;
  }

  // { current, previous }: drawings or null, from a whole chart bundle.
  function place(b, tf) {
    const none = { current: null, previous: null };
    if (!b || !HOLD[tf] || !b.c || b.c.length <= SLOW) return none;
    const m = average(b.c, SLOW), list = listOf(b, m, tf), n = list.length;
    if (SWING[tf]) {
      const c = n ? fitSwing(b, m, list, n - 1) : null, p = n > 1 ? fitSwing(b, m, list, n - 2) : null;
      return { current: c && drawing(b, c, c.own, 'current'), previous: p && drawing(b, p, p.own, 'previous') };
    }
    // The first entry is where MA500 begins, not a B1 / S1.
    const cur = n ? fit(b, m, list, n - 1, tf) : null, prev = n > 1 ? fit(b, m, list, n - 2, tf) : null;
    return { current: cur && drawing(b, cur, Math.max(cur.own, prev ? prev.own : 0), 'current'),
      previous: prev && drawing(b, prev, prev.own, 'previous') };
  }

  const width = ch => Math.abs(ch.up - ch.dn);
  const rising = ch => ch.t1 < ch.t2 ? ch.p2 > ch.p1 : ch.p2 < ch.p1;

  const api = Object.freeze({ HOLD, average, trends, list: (b, tf) => listOf(b, average(b.c, SLOW), tf), place, width, rising });
  (root.SwingPulseModules ||= {}).trendChannels = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
