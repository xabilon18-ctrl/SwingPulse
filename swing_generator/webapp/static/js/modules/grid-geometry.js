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

  function timeGrid(b, tf, { barTimes, getDivision, slots = 0 }) {
    const src = b._src || b, from = b._from || 0;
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
    const division = getDivision(tf), parts = division.parts;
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
      line.label = label;
    };
    if (tf === '1H' || tf === '2H' || tf === '3H') {
      // Bold lines one YEAR apart on 1H (and 2H, 3H) (1H was quarters until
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

  const api = Object.freeze({ yearFrame, partLabel, timeGrid });
  (root.SwingPulseModules ||= {}).gridGeometry = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
