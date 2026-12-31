/* B1-B4 and S1-S4 on 2m bars, for the Alerts tab (user, 2026-12-31: "just do all
   signals"). Nothing builds 2m in the data run, so the app works them out from
   the bars it fetches. The same rules as Python's workflow_signals.py over
   signals.add_signals (HOW_I_READ_THE_MARKET.md);
   tests/minute_signals_test.py holds the two equal, bar by bar. */
(function (root) {
  'use strict';
  const WINDOW = 16, CANCEL_CLOSES = 2, TOUCH = 0.001, DEDUP = 5;
  const same = (a, b) => Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b), 1);

  // rows: FINISHED bars [unix s, open, high, low, close], oldest first.
  // -> [{ t, code, price }], oldest first; t is the bar's opening time.
  function events(rows) {
    const out = [], sums = { 50: 0, 250: 0, 500: 0 };
    let dir = '', pending = null;                  // workflow_signals: the MA500 trend
    let up = false, down = false, s1At = null;     // add_signals: the all-MA trend that arms B2-B4
    let armed = false;                             // a close past MA50 against it: B2/S2 may follow
    const fired = {};
    const can = (code, i) => fired[code] === undefined || i - fired[code] >= DEDUP;
    rows.forEach(([t, , high, low, close], i) => {
      for (const p of [50, 250, 500]) { sums[p] += close; if (i >= p) sums[p] -= rows[i - p][4]; }
      if (i < 499) return;
      const fast = sums[50] / 50, mid = sums[250] / 250, slow = sums[500] / 500;
      let setup = '';
      if (up ? close <= fast : down && close > fast) armed = true;
      if (close > Math.max(fast, mid, slow)) {
        if (!up && can('B1', i)) { fired.B1 = i; up = true; down = armed = false; s1At = null; }
        else if (up && armed) setup = 'B2';
      } else if (close < Math.min(fast, mid, slow)) {
        if (!down && can('S1', i)) { fired.S1 = i; down = true; up = armed = false; s1At = t; }
        else if (down && armed) setup = 'S2';
      } else if (close === slow && s1At !== null && t - s1At < 11 * 86400) {
        /* on MA500 itself, soon after a fall: add_signals fires no setup here */
      } else if (up && close > slow && low <= slow * (1 + TOUCH)) setup = 'B4';
      else if (up && low <= mid * (1 + TOUCH) && close > mid) setup = 'B3';
      else if (up && armed && close > fast) setup = 'B2';
      else if (down && close <= slow && high >= slow * (1 - TOUCH)) setup = 'S4';
      else if (down && high >= mid * (1 - TOUCH) && close < mid) setup = 'S3';
      else if (down && armed && close <= fast) setup = 'S2';
      if (setup) {
        if (!can(setup, i)) setup = '';
        else { fired[setup] = i; if (setup[1] === '2') armed = false; }
      }

      let code = '';
      const side = same(close, slow) ? '' : close > slow ? 'U' : 'D';
      if (!dir) dir = side;
      else if (pending) {
        pending.back = side === dir ? pending.back + 1 : 0;
        if (pending.back >= CANCEL_CLOSES) { code = dir === 'U' ? 'B4' : 'S4'; pending = null; }
        else if (i - pending.i >= WINDOW) { dir = dir === 'U' ? 'D' : 'U'; code = dir === 'U' ? 'B1' : 'S1'; pending = null; }
      } else if (side && side !== dir) pending = { i, back: 0 };
      if (!code && setup && (setup[0] === 'B' ? dir === 'U' && close > slow : dir === 'D' && close < slow)) code = setup;
      if (code) out.push({ t, code, price: close });
    });
    return out;
  }
  const api = Object.freeze({ events });
  (root.SwingPulseModules ||= {}).minuteSignals = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
