// New listings (user, 2026-12-21: "Show new listings with candles and no
// MAs"). A chart too short for the ribbon floor ships candle-only
// (chart_feed.CANDLES_ONLY): browser_fixture.py builds TEST as a 21-day,
// 147-hour listing with the real builders, and this page serves those
// bundles in TEST's place on Daily and 3H. Checks: the chart is drawn (no
// "No chart data"), every bar is there, no MA line is drawn, the candles
// fill the chart (it opens fitted to them), and nothing throws. Run from
// app_smoke.cjs with its browser, on a page of its own.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');

module.exports = async browser => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  const young = {};
  for (const tf of ['D', '3H'])
    young[tf] = JSON.parse(fs.readFileSync(path.join(dataDir, 'new-listing', tf + '.json'), 'utf8'));
  await page.route('**/ma500/**', async route => {
    const relative = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    const file = path.join(dataDir, relative);
    let body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    const chunk = /^chart\/(D|3H)\/0\.json$/.exec(relative);
    if (chunk) {
      const payload = JSON.parse(body.toString());
      payload.data.TEST = young[chunk[1]];
      body = Buffer.from(JSON.stringify(payload));
    }
    await route.fulfill({ contentType: 'application/json', body });
  });
  await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();

  for (const tf of ['D', '3H']) {
    await openChart(page, 'TEST', tf);
    const host = page.locator('#chartFull .reel-chart').first();
    await host.locator('svg').waitFor({ timeout: 60000 });
    const seen = await host.evaluate(h => {
      const b = h._reelCtx.b, svg = h.querySelector('svg');
      const bars = [...svg.querySelectorAll('path')].filter(p => /reel-bar/.test(p.getAttribute('stroke') || ''));
      // Where the candles sit: the x of every close tick (M x y H ...).
      const xs = bars.flatMap(p => [...p.getAttribute('d').matchAll(/M([\d.]+) [\d.]+H/g)].map(m => +m[1]));
      const width = svg.viewBox.baseVal && svg.viewBox.baseVal.width || svg.getBoundingClientRect().width;
      return { periods: b.p, closes: b.c.filter(c => c != null).length,
        ticks: bars.reduce((n, p) => n + (p.getAttribute('d').match(/H/g) || []).length, 0),
        spread: xs.length ? (Math.max(...xs) - Math.min(...xs)) / width : 0,
        maLines: svg.querySelectorAll('polyline.reel-native-ma').length,
        nodata: !!h.querySelector('.reel-nodata') };
    });
    const shipped = young[tf].c.length;
    assert.equal(seen.nodata, false, tf + ': drawn, not "No chart data"');
    assert.deepEqual(seen.periods, [], tf + ': no MAs');
    assert.equal(seen.maLines, 0, tf + ': no MA line is drawn: ' + JSON.stringify(seen));
    assert.ok(seen.closes >= shipped, `${tf}: every shipped bar is on the chart (${seen.closes} of ${shipped})`);
    // Each bar draws a close tick (an H), and an open tick where it has an open.
    assert.ok(seen.ticks >= shipped, `${tf}: a candle for every bar: ` + JSON.stringify(seen));
    // It opens fitted to its bars: Daily's term frame (mid-2023 to 2030) put
    // 21 bars in ~2% of the width, 3H's month frame a week of them in a third.
    assert.ok(seen.spread >= 0.6, `${tf}: the candles fill the chart, not a sliver of it: ` + JSON.stringify(seen));
  }
  assert.deepEqual(errors, []);
  await context.close();
};
