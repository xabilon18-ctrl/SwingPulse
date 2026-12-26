const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');

// Close-set dots (user, 2026-11-07, with a TradingView screenshot: "The dots
// look properly close together and tiny"; then "I only just asked for the
// spaces to be closed in ... the size is way too big on ours"). Option C,
// picked from four side by side: 1.2 CSS px dots, 2 gap (TradingView 1.5 / 2.5). Every fine dotted line here — the timelines on
// the default grid weight, the last-price line — must come out at exactly
// that on screen, whatever the chart's size, with square ends, and must keep
// its thickness (viewBox units: timeline 1 = Thin; last-price 1.7 = Medium since
// 2026-12-26: "all their medium should be the same size").
module.exports = async function checkDottedLines(page, name = 'TEST') {
  const measure = scope => page.evaluate(sel => {
    const svg = document.querySelector(sel);
    const k = svg.getScreenCTM().a;                     // CSS px per viewBox unit
    const out = {};
    for (const [key, q] of [['timeline', '.reel-tgrid:not(.reel-tgrid-admin):not(.reel-tgrid-year):not(.reel-tgrid-quarter):not(.reel-tgrid-month)'], ['last', '.reel-last-line']]) {
      const e = svg.querySelector(q);
      if (!e) continue;
      const c = getComputedStyle(e), da = c.strokeDasharray.split(/[ ,]+/).map(parseFloat);
      out[key] = { wUnits: parseFloat(c.strokeWidth), dot: +(da[0] * k).toFixed(2), gap: +(da[1] * k).toFixed(2), cap: c.strokeLinecap };
    }
    return out;
  }, scope);
  const check = (where, m) => {
    assert.ok(m.timeline && m.last, where + ': timeline and last-price line found: ' + JSON.stringify(m));
    const was = { timeline: 1, last: 1.7 };
    for (const [k, v] of Object.entries(m))
      assert.ok(Math.abs(v.dot - 1.2) < 0.05 && Math.abs(v.gap - 2) < 0.05 && v.cap === 'butt' && Math.abs(v.wUnits - was[k]) < 1e-6,
        where + ' ' + k + ': 1.2 dot, 2 gap, square ends, Thin / Medium thickness: ' + JSON.stringify(v));
  };
  await openChart(page, name, 'D');
  check('full screen', await measure('#chartFull .reel-chart svg'));
  await page.locator('#chartFull [data-act="chart-full-close"]').click();
  console.log('PASS: dotted lines are close-set (1.2 dot, 2 gap, Thin / Medium thickness) on the full-screen chart');
};
