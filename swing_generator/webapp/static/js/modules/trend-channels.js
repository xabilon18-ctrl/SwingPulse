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
  // workflow_signals.window_for: 20 on Daily, 16 on anything shorter. 1m, 5m and
  // 15m since 2026-12-29 (user: "the logic is the same for the channels"); they
  // carry no B1 / S1 marks of their own, only their own MA500's crosses.
  const HOLD = { D: 20, '3H': 16, '15m': 16, '10m': 16, '5m': 16, '2m': 16, '1m': 16 };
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

  // { current, previous }: drawings or null, from a whole chart bundle.
  function place(b, tf) {
    const none = { current: null, previous: null };
    if (!b || !HOLD[tf] || !b.c || b.c.length <= SLOW) return none;
    const m = average(b.c, SLOW), list = trends(b.c, m, HOLD[tf]), n = list.length;
    // The first entry is where MA500 begins, not a B1 / S1.
    const cur = n ? fit(b, m, list, n - 1, tf) : null, prev = n > 1 ? fit(b, m, list, n - 2, tf) : null;
    return { current: cur && drawing(b, cur, Math.max(cur.own, prev ? prev.own : 0), 'current'),
      previous: prev && drawing(b, prev, prev.own, 'previous') };
  }

  const width = ch => Math.abs(ch.up - ch.dn);
  const rising = ch => ch.t1 < ch.t2 ? ch.p2 > ch.p1 : ch.p2 < ch.p1;

  const api = Object.freeze({ HOLD, average, trends, place, width, rising });
  (root.SwingPulseModules ||= {}).trendChannels = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
