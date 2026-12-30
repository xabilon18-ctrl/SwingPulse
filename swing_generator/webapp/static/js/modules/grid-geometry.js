/* Equal chart divisions and permanent references; no browser state. */
(function(root) {
  'use strict';
  const ADMINISTRATIONS = { 2009: 'Obama I', 2013: 'Obama II', 2017: 'Trump I', 2021: 'Biden', 2025: 'Trump II' };
  const isTermYear = y => ((y - 2025) % 4 + 4) % 4 === 0;
  function termLabel(year) { return ADMINISTRATIONS[year] ? `${year} · ${ADMINISTRATIONS[year]}` : String(year); }
  // A half term starts on a term year or two years after one (2027 = Trump II's second half).
  function halfTermLabel(year) { return isTermYear(year) ? termLabel(year) : `${year} · 2nd half`; }
  function partLabel(year, part, division) {
    if (/^Y\d*$/.test(division)) return String(year);
    if (division === 'T') return termLabel(year);
    if (division === 'T2') return halfTermLabel(year);
    if (division === 'M') return new Date(Date.UTC(year, part, 1))
      .toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }) + (part === 0 ? ' ' + year : '');
    // Nine months: `part` is the block's starting month (0 = January); the
    // year on every label, as no block repeats a month within a year.
    if (division === 'M9') return new Date(Date.UTC(year, part, 1))
      .toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }) + ' ' + year;
    return `${division}${part + 1}${part === 0 ? ' ' + year : ''}`;
  }

  // The equal-year frame every grid line is placed on: `anchor` is the bar
  // position of 1 January of the newest bar's year, `yearBars` how many bars
  // one calendar year spans on this bundle. Shared with the chart's opening
  // window (app.js reelQuarterView) so the frame and the lines agree.
  function yearFrame(src, barTimes) {
    const n = src && src.t ? src.t.length : 0;
    if (n < 2) return null;
    const bt = barTimes(src);
    const first = bt[0], last = bt[n - 1];
    if (!Number.isFinite(first) || !Number.isFinite(last) || last <= first) return null;
    const yearAt = ms => {
      const year = new Date(ms).getUTCFullYear();
      const start = Date.UTC(year, 0, 1), end = Date.UTC(year + 1, 0, 1);
      return year + (ms - start) / (end - start);
    };
    const yearBars = (n - 1) / (yearAt(last) - yearAt(first));
    if (!Number.isFinite(yearBars) || yearBars <= 0) return null;
    const anchorMs = Date.UTC(new Date(last).getUTCFullYear(), 0, 1);
    let anchor;
    if (anchorMs <= first) {
      anchor = (anchorMs - first) / ((last - first) / (n - 1));
    } else {
      let lo = 0, hi = n - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (bt[mid] <= anchorMs) lo = mid; else hi = mid; }
      const span = bt[hi] - bt[lo];
      anchor = lo + (span ? (anchorMs - bt[lo]) / span : 0);
    }
    return { anchor, yearBars, n };
  }

  // DAY AND WEEK GRIDS (15m, user, 2026-12-22). Unlike the year's equal parts
  // these stand on real boundaries: the first bar of each day, or of each week
  // (from Monday), in SAST, the user's zone. SAST midnight is also when the
  // forex week opens in northern winter, and no exchange session crosses it.
  // `parts` light lines split each block into equal parts of ITS OWN bars, so
  // a 26-bar stock day and a 96-bar crypto day both read in quarters. The
  // block in progress is given the usual length (the median of the last ten
  // finished ones), and blocks of that length carry on to the right edge.
  const SAST = 2 * 36e5, DAY = 864e5;
  function dayBlocks(times, week) {
    const key = ms => { const d = Math.floor((ms + SAST) / DAY); return week ? Math.floor((d + 3) / 7) : d; };
    const starts = [];
    let last = null, weekend = false;
    times.forEach((ms, i) => {
      const k = key(ms);
      if (k === last) return;
      last = k; starts.push({ i, k });
      if (!week && (k + 3) % 7 > 4) weekend = true;
    });
    return { starts, weekend };
  }
  // The usual length of a finished block, in bars. A 1m or 5m bundle can hold
  // no finished one (Coinbase: 21 hours of 1m; user, 2026-12-28: "This doesn't
  // look right", with tomorrow's line on the live price). Then it is worked
  // out: a market trading through midnight has a whole day of bars, one with
  // sessions its longest day so far; a week is seven of those days, or five.
  function usualBars(times, week, allWeek) {
    const n = times.length, { starts } = dayBlocks(times, week);
    const done = starts.slice(1, -1).map((s, j) => starts[j + 2].i - s.i).slice(-10).sort((a, b) => a - b);
    if (done.length) return done[done.length >> 1];
    if (week) return usualBars(times, false, allWeek) * (allWeek ? 7 : 5);
    const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b), bar = gaps[gaps.length >> 1];
    const seen = Math.max(...starts.map((s, j) => (j + 1 < starts.length ? starts[j + 1].i : n) - s.i));
    const cut = starts.length > 1 ? starts[starts.length - 1].i : 0;
    const through = allWeek || (cut > 0 && times[cut] - times[cut - 1] <= 3 * bar);
    return bar > 0 && through ? Math.max(seen, Math.round(DAY / bar)) : seen;
  }
  function dayWeekGrid(src, from, times, slots, division, allWeek) {
    const week = division.code === 'WK', n = times.length;
    const blocksSeen = dayBlocks(times, week), { starts } = blocksSeen, weekend = allWeek || blocksSeen.weekend;
    if (!starts.length) return [];
    const usual = usualBars(times, week, allWeek);
    // Next / previous block's key: a market that never trades at the weekend skips it.
    const step = (k, by) => { do k += by; while (!week && !weekend && (k + 3) % 7 > 4); return k; };
    const blocks = starts.map((s, j) => ({ at: s.i, k: s.k, len: j + 1 < starts.length ? starts[j + 1].i - s.i : Math.max(usual, n - s.i) }));
    // The bundle can start inside a block; that first one is the usual length, ending where it ends.
    if (blocks.length > 1 && blocks[0].len < usual) { blocks[0].at -= usual - blocks[0].len; blocks[0].len = usual; }
    const right = from + Math.max(slots, 0) + usual;
    for (let b = blocks[blocks.length - 1]; b.at + b.len <= Math.max(right, n) && blocks.length < 4000;) blocks.push(b = { at: b.at + b.len, k: step(b.k, 1), len: usual });
    while (blocks[0].at > from && blocks.length < 4000) blocks.unshift({ at: blocks[0].at - usual, k: step(blocks[0].k, -1), len: usual });
    // Shading counts blocks one after the other, from a number tied to the
    // date of the newest one, so a holiday never puts two shaded blocks side
    // by side and the colours stay put as the chart pans.
    const newest = starts[starts.length - 1].k, j0 = blocks.findIndex(b => b.k === newest);
    const base = week || weekend ? newest : Math.floor((newest + 3) / 7) * 5 + Math.min((newest + 3) % 7, 4);
    const out = [];
    blocks.forEach((b, j) => {
      const d = new Date((week ? b.k * 7 - 3 : b.k) * DAY), ord = base + j - j0;
      const label = d.toLocaleDateString('en-GB', { ...(week ? {} : { weekday: 'short' }), day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
      out.push({ fi: b.at - from, label, future: b.at > n - 1, par: ((ord % 2) + 2) % 2, ord,
        year: d.getUTCFullYear(), part: b.k, division: division.code });
      for (let p = 1; division.parted && p < division.split; p++) {
        const at = b.at + b.len * p / division.split;
        out.push({ fi: at - from, future: at > n - 1, fixedOnly: true, partLine: true, year: d.getUTCFullYear(), part: b.k });
      }
    });
    return out;
  }

  // 15m MONTHS (user, 2026-12-22: "split the month into four"). Real months
  // too: the year's equal parts put a stock's December line on 2 December.
  // Bars still to come (the rest of this month, the months ahead, a first
  // month the bundle starts inside) are counted at the bundle's own average
  // rate, so the month in progress closes on the true date as it nears.
  function monthGrid(src, from, times, slots, division) {
    const n = times.length;
    if (n < 2 || !(times[n - 1] > times[0])) return [];
    const rate = (n - 1) / (times[n - 1] - times[0]);
    const key = ms => { const d = new Date(ms + SAST); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
    const opens = k => Date.UTC(Math.floor(k / 12), k % 12, 1) - SAST;
    const at = new Map();
    times.forEach((ms, i) => { const k = key(ms); if (!at.has(k)) at.set(k, i); });
    const k0 = key(times[0]), k1 = key(times[n - 1]);
    // The first month: its own first bar unless the bundle starts well inside it.
    if (times[0] - opens(k0) > 4 * DAY) at.set(k0, -(times[0] - opens(k0)) * rate);
    const pos = k => k > k1 ? n + (opens(k) - times[n - 1]) * rate
      : at.has(k) ? at.get(k) : (opens(k) - times[0]) * rate;
    let a = k0, z = k1 + 1;
    while (pos(a) > from && a > k0 - 1200) a--;
    while (pos(z) < from + Math.max(slots, 0) && z < k1 + 1200) z++;
    const out = [];
    for (let k = a; k <= z; k++) {
      const p0 = pos(k), len = pos(k + 1) - p0, year = Math.floor(k / 12), part = k % 12;
      out.push({ fi: p0 - from, label: partLabel(year, part, 'M'), future: p0 > n - 1, par: k % 2, ord: k,
        year, part, division: 'M', ...(part === 0 ? { annual: true } : {}) });
      for (let p = 1; division.parted && p < division.split; p++) {
        const x = p0 + len * p / division.split;
        out.push({ fi: x - from, future: x > n - 1, fixedOnly: true, partLine: true, year, part });
      }
    }
    return out;
  }

  // `allWeek`: the market trades every day (crypto), also when the bundle is too
  // short to hold a weekend.
  function timeGrid(b, tf, { barTimes, getDivision, slots = 0, allWeek = false }) {
    const src = b._src || b, from = b._from || 0;
    const chosen = getDivision(tf);
    if (chosen.code === 'DY' || chosen.code === 'WK') return dayWeekGrid(src, from, barTimes(src), slots, chosen, allWeek);
    if (chosen.code === 'M' && ['1m', '2m', '5m', '10m', '15m'].includes(tf)) return monthGrid(src, from, barTimes(src), slots, chosen);
    // Measure the whole bundle in fractional calendar years. A single year
    // width is used everywhere: holidays and leap years cannot change a gap.
    // Anchor January of the newest year to its bar position; division labels
    // name equal year parts, not exact calendar-week/month start dates.
    const frame = yearFrame(src, barTimes);
    if (!frame) return [];
    const { anchor, yearBars, n } = frame;
    const bt = barTimes(src);
    const first = bt[0], last = bt[n - 1];
    const year = new Date(last).getUTCFullYear();
    const division = chosen, parts = division.parts;
    const step = yearBars / parts;
    // A window scrolled back past the oldest bar (negative `from`, app.js
    // reelSlice) needs lines for the years before the data too.
    const firstYear = new Date(first).getUTCFullYear() - 1 - (from < 0 ? Math.ceil(-from / yearBars) : 0);
    // How many years past the newest bar's year the window reaches (`slots`:
    // the window's width in bars, its right margin included), so the lines,
    // their labels and the shading carry on to the right edge however far the
    // chart is zoomed out (user, 2026-11-29, Yearly pinched out: "the time
    // ahead is not projected ... the shading should also apply"). The fixed
    // horizons below stay as the minimum.
    const reach = slots > 0 ? Math.min(1000, Math.max(0, Math.ceil((from + slots - anchor) / yearBars) + 1)) : 0;
    const ahead = min => Math.max(min, reach);
    const out = [];
    // Divisions longer than a year: [span in years, a year a line falls on].
    // Terms count from 2025; ten years fall on the decades and twenty on
    // 2000, 2020, 2040.
    // 40, 80 and 160 count from 2000, so each holds the one before it (2000
    // is a 10Y, 20Y, 40Y, 80Y and 160Y line alike).
    const multi = { T: [4, 2025], T2: [2, 2025], Y10: [10, 2020], Y20: [20, 2020],
                    Y40: [40, 2000], Y80: [80, 2000], Y160: [160, 2000] }[division.code];
    const termly = !!multi;
    // Nine months (2026-12-16): a line on every month that is a multiple of
    // nine months after January 2000, placed at its month on the same
    // equal-year geometry (month m of year y = y + m/12). With the thirds
    // switch, light lines at its 3rd and 6th month, outside the shading.
    const NINE_BASE = 2000;
    const ninths = division.code === 'M9';
    if (ninths) {
      for (let y = firstYear - 1; y <= year + ahead(4); y++) for (let m = 0; m < 12; m++) {
        const months = (y - NINE_BASE) * 12 + m, r = ((months % 9) + 9) % 9;
        const fi = anchor + (y - year + m / 12) * yearBars - from;
        if (r === 0) {
          const ord = months / 9;
          out.push({ fi, label: partLabel(y, m, 'M9'), future: fi > n - 1 - from,
            par: (ord % 2 + 2) % 2, ord, year: y, part: m, division: 'M9' });
        } else if (division.thirds && (r === 3 || r === 6)) {
          out.push({ fi, future: fi > n - 1 - from, fixedOnly: true, third: true, year: y, part: m });
        }
      }
    }
    if (termly) {
      // One equal division per span, on the same equal-year geometry;
      // shading alternates part by part.
      const [span, base] = multi;
      for (let y = firstYear - Math.max(3, span - 1); y <= year + ahead(Math.max(8, 2 * span)); y++) {
        if ((((y - base) % span) + span) % span) continue;
        const fi = anchor + (y - year) * yearBars - from;
        // `ord`: the line's place in the whole series (not the window), so a
        // chart that thins a crowded grid keeps the same lines as it pans.
        const ord = (y - base) / span;
        out.push({ fi, label: partLabel(y, 0, division.code), future: fi > n - 1 - from,
          par: (ord % 2 + 2) % 2, ord, year: y, part: 0, division: division.code });
      }
    }
    for (let y = firstYear; !termly && !ninths && y <= year + ahead(4); y++) {
      for (let k = 0; k < parts; k++) {
        const fi = anchor + ((y - year) * parts + k) * step - from;
        out.push({ fi, label: partLabel(y, k, division.code),
          future: fi > n - 1 - from, par: ((y * parts + k) % 2 + 2) % 2, ord: y * parts + k,
          year: y, part: k, division: division.code });
      }
    }
    // Quarter thirds (switch on the Q grid): two light, unlabelled lines in
    // each quarter on the same equal-year geometry. fixedOnly keeps them out
    // of the alternating shading, so the quarters shade exactly as before.
    // Half-year thirds (user, 2026-12-16: "divide the half time grid into 3
    // ... 2 months, 2 months, 2 months"): the same switch, at months 2 and 4.
    // Year thirds (same day: "the yearly time grid ... 4, 8, 12"): months 4 and 8.
    if (['Q', 'H', 'Y'].includes(division.code) && division.thirds) {
      for (let y = firstYear; y <= year + ahead(4); y++) for (let k = 0; k < parts; k++) for (const j of [1, 2]) {
        const fi = anchor + ((y - year) * parts + k + j / 3) * step - from;
        out.push({ fi, future: fi > n - 1 - from, fixedOnly: true, third: true, year: y, part: k });
      }
    }
    // Term fourths (switch on the T grid, Daily): three light, unlabelled
    // lines in each four-year term, on its years, outside the shading, like
    // the quarter thirds.
    if (division.code === 'T' && division.fourths) {
      for (let y = firstYear - 3; y <= year + ahead(8); y++) {
        if (isTermYear(y)) continue;
        const fi = anchor + (y - year) * yearBars - from;
        out.push({ fi, future: fi > n - 1 - from, fixedOnly: true, fourth: true, year: y, part: 0 });
      }
    }
    // Permanent reference lines share exactly the same equal-year geometry.
    // They never alter the selected grid's alternating shading intervals.
    const permanent = (fi, label, kind) => {
      // Never onto a light split line (a 9M third can fall on a term-year
      // January, 2026-12-16): the bold reference stands as its own line.
      let line = out.find(l => Math.abs(l.fi - fi) < 1e-7 && !l.third && !l.fourth);
      if (!line) {
        line = { fi, future: fi > n - 1 - from, fixedOnly: true };
        out.push(line);
      }
      line[kind] = true;
      // A term line keeps its own name ("2025 · Trump II") under the year's bold.
      if (!(kind === 'annual' && line.division === 'T')) line.label = label;
    };
    if (/^\d+[mH]$/.test(tf)) {
      // Bold lines one YEAR apart on every intraday chart (1H was quarters until
      // 2026-11-01; user: "the bolded vertical lines should be 1 year apart").
      for (let y = firstYear; y <= year + ahead(4); y++) {
        permanent(anchor + (y - year) * yearBars - from, String(y), 'annual');
      }
    } else if (tf === 'D') {
      // Daily's bold term lines over its year grid. Monthly has none:
      // its DIVISION is the term (chartPreferences default 'T'), so every line
      // there is the same light line.
      for (let y = firstYear; y <= year + ahead(4); y++) {
        if (!isTermYear(y)) continue;
        permanent(anchor + (y - year) * yearBars - from, termLabel(y), 'admin');
      }
    }
    out.sort((a, b) => a.fi - b.fi);
    return out;
  }

  // DATES BETWEEN THE GRID LINES, laptop and iPad (user, 2026-12-26: "this is a
  // laptop, it's bigger than the phone ... for all the grids ... if I've got
  // the grid on the quarterly, you can give me the ... months"). Returns sets
  // of { fi, label }, finest first; the chart draws the first one that fits.
  // `span` is the bar range on screen. Months and years stand on the same
  // equal-year geometry as the lines. Inside a month, week or day the label is
  // the real date (or SAST time) of the bar there.
  const INNER_MONTHS = { Q: [1], H: [1, 3], M9: [1, 3], Y: [1, 3, 6], T2: [1, 3, 6, 12], T: [1, 3, 6, 12],
    Y10: [12, 24, 60], Y20: [12, 24, 60, 120], Y40: [24, 60, 120, 240], Y80: [60, 120, 240, 480], Y160: [120, 240, 480, 960] };
  function innerDates(b, tf, { barTimes, getDivision, lines, span }) {
    const src = b._src || b, from = b._from || 0, times = barTimes(src), n = times.length;
    const code = getDivision(tf).code, [a, z] = span;
    if (n < 2) return [];
    const say = (ms, o) => new Date(ms).toLocaleString('en-GB', { timeZone: 'UTC', ...o }).replace(',', '');
    if (INNER_MONTHS[code]) {
      const frame = yearFrame(src, barTimes);
      if (!frame) return [];
      const year = new Date(times[n - 1]).getUTCFullYear();
      const month = fi => ((fi + from - frame.anchor) / frame.yearBars + year) * 12;
      return INNER_MONTHS[code].map(step => {
        const out = [];
        for (let m = Math.ceil(month(a) / step) * step; m <= month(z) && out.length < 2000; m += step) {
          const y = Math.floor(m / 12), k = m - y * 12;
          out.push({ fi: frame.anchor + (m / 12 - year) * frame.yearBars - from,
            label: k ? say(Date.UTC(2001, k, 1), { month: 'short' }) : String(y) });
        }
        return out;
      });
    }
    if (code === 'WK') {
      return [dayBlocks(times, false).starts.map(s => ({ fi: s.i - from, label: say(s.k * DAY, { weekday: 'short', day: 'numeric' }) }))
        .filter(d => d.fi >= a && d.fi <= z)];
    }
    const per = (times[n - 1] - times[0]) / (n - 1), at = lines.filter(l => !l.partLine).map(l => l.fi).sort((p, q) => p - q);
    return [4, 2].map(parts => {
      const out = [];
      for (let i = 1; i < at.length; i++) for (let j = 1; j < parts; j++) {
        const fi = at[i - 1] + (at[i] - at[i - 1]) * j / parts, bar = Math.round(fi + from);
        // A day's hours come from its bars only: ahead of price the session is not known.
        if (fi < a || fi > z || bar < 0 || (code === 'DY' && bar > n - 1)) continue;
        const ms = (bar < n ? times[bar] : times[n - 1] + (bar - n + 1) * per) + SAST;
        out.push({ fi, label: say(ms, code === 'DY' ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' }) });
      }
      return out;
    });
  }

  const api = Object.freeze({ dayBlocks, yearFrame, partLabel, timeGrid, innerDates });
  (root.SwingPulseModules ||= {}).gridGeometry = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
