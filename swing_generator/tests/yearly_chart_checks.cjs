// Yearly chart (user, 2026-11-23). The fixture's Yearly chart is TEST's closed
// years (from 2001) with the 10-year MA, and the year in progress as a forming
// candle, built by tools/publish_htf.py with Monthly (browser_fixture.py). The
// fixture's bars end yesterday, so on 1 January it has no year in progress: the
// check then adds one (2027-01-01: every release stopped on a fixed "2026").
// Checks: the Yearly button after Monthly, its own chunk map, the MA10 line, the forming
// candle and its "still forming" reading, its close following the live price
// (and ignoring one off its level), the 10/20-year grids alone with 10 by
// default and a choice that is saved, and the full-screen timeframe steps
// through it, and a pinch out reaches as far as Monthly's (2026-11-29).
// Run from app_smoke.cjs with its browser, on a page of its own.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');
const clockJump = require('./clock_jump.cjs');

module.exports = async browser => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  const unzip = b => (b[0] === 0x1f && b[1] === 0x8b ? zlib.gunzipSync(b) : b);
  const chunkFile = 'chart/Y/0.json';
  const published = JSON.parse(unzip(fs.readFileSync(path.join(dataDir, chunkFile))));
  const yb = published.data.TEST, closedYears = yb.t.map(t => +t.slice(0, 4));
  if (!yb.forming) {
    const year = closedYears[closedYears.length - 1] + 1, c = yb.c[yb.c.length - 1];
    yb.forming = { t: `${year}-01-01`, closes_at: `${year + 1}-01-01T00:00:00Z`, o: c, h: c + 1, l: c - 1, c,
      m: [(yb.c.slice(-9).reduce((a, v) => a + v, 0) + c) / 10],
      asof: new Date(Date.now() - 864e5).toISOString().slice(0, 10), live: true };
  }
  const forming = yb.forming, formingYear = +forming.t.slice(0, 4);
  assert.equal(formingYear, new Date().getUTCFullYear(), 'the year in progress is this year');
  // A quote for TEST (the fixture has none) and a live relay whose price the
  // test sets: the forming year follows it.
  const runAt = new Date(Date.now() - 3600e3).toISOString();
  await page.route('**/ma500/**', async route => {
    const relative = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    if (relative === 'quotes.json')
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ q: { TEST: { p: 130, pc: 128, t: runAt, y: 'TEST-Y' } } }) });
    const file = path.join(dataDir, relative);
    let body = fs.existsSync(file) ? unzip(fs.readFileSync(file)) : Buffer.from('null');
    if (relative === chunkFile) body = JSON.stringify(published);
    await route.fulfill({ contentType: 'application/json', body });
  });
  let livePrice = 140;
  await page.route('**/swingpulse-cron.xabilon18.workers.dev/live**', route => route.fulfill({
    contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ 'TEST-Y': [livePrice, Math.floor(Date.now() / 1000)] }) }));
  const open = async () => {
    await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await page.evaluate(() => window.SP.navigateToTab('charts'));
  };
  await page.clock.install();
  await open();
  assert.deepEqual(await page.evaluate(() => window.SP_TIMEFRAMES.map(t => t.code)), ['2m', '15m', '3H', 'D', 'M', 'Y'],
    'Yearly comes after Monthly');

  // Its own chunk map, like Monthly.
  const index = page.waitForResponse(r => r.url().includes('/ma500/chart/Y/index.json'));
  const chunk = page.waitForResponse(r => r.url().includes('/ma500/chart/Y/0.json'));
  await page.evaluate(tf => window.SP.setTimeframe(tf), 'Y');
  await Promise.all([index, chunk]);
  const host = page.locator('#chartFull .reel-chart').first();
  await host.locator('svg').waitFor({ timeout: 60000 });
  const read = () => host.evaluate(h => {
    const b = h._reelCtx.b, svg = h.querySelector('svg'), n = b.t.length;
    return { first: b.t[0], last: b.t[n - 1], bars: n, periods: b.p, lastClose: b.c[n - 1], lastHigh: b.h[n - 1],
      maLast: b.m[0] && b.m[0][b.m[0].length - 1],
      maLines: [...svg.querySelectorAll('polyline')].filter(p => /reel-ma|--sell/.test(p.getAttribute('stroke') || '')).length,
      labels: [...svg.querySelectorAll('text')].map(t => t.textContent.trim()).filter(t => /^\d{4}$/.test(t)) };
  });
  // The live price (140, inside the band around the published close 130) is in.
  await page.waitForFunction(() => {
    const h = document.querySelector('#chartFull .reel-chart'), b = h && h._reelCtx && h._reelCtx.b;
    return b && b.c[b.c.length - 1] === 140;
  }, null, { timeout: 10000 });
  let chart = await read();
  assert.ok(closedYears.length >= 20 && closedYears.every((y, i) => y === closedYears[0] + i) &&
    closedYears[closedYears.length - 1] === formingYear - 1, 'every closed year up to last year: ' + closedYears);
  assert.deepEqual([chart.first, chart.last, chart.bars], [yb.t[0], forming.t, closedYears.length + 1],
    'the closed years and this year forming: ' + JSON.stringify(chart));
  assert.deepEqual(chart.periods, [10], 'the 10-year MA');
  assert.ok(chart.maLines >= 1, 'the MA line is drawn: ' + JSON.stringify(chart));
  assert.equal(chart.lastHigh, 140, 'the forming high widens to the live price');
  const closes = await host.evaluate(h => h._reelCtx.b.c.slice(-10));
  assert.ok(Math.abs(chart.maLast - closes.reduce((a, v) => a + v, 0) / 10) < 1e-6, 'the MA point is redone with the live price');
  // Ten-year lines by default (user, 2026-11-24: "10 and 20 only"): 2010 and
  // 2020 inside TEST's years, labelled by year.
  assert.ok(['2010', '2020'].every(y => chart.labels.includes(y)) && chart.labels.every(y => +y % 10 === 0),
    'ten-year lines, labelled by decade: ' + chart.labels);
  assert.equal(await host.locator('svg text').evaluateAll(ts => ts.filter(t => /\d{4}-\d{2}-\d{2}/.test(t.textContent)).length), 0,
    'no full dates on the Yearly axis');

  // A price off the candle's level (more than 25% away) is not used: the
  // candle shows its published close until a price on its level comes.
  livePrice = 400;
  await clockJump(page, 31000);
  await page.waitForFunction(close => {
    const b = document.querySelector('#chartFull .reel-chart')._reelCtx.b;
    return b.c[b.c.length - 1] === close;
  }, forming.c, { timeout: 10000 });
  assert.equal((await read()).lastHigh, forming.h, 'its published high, not 400');
  livePrice = 125;
  await clockJump(page, 31000);
  await page.waitForFunction(() => {
    const b = document.querySelector('#chartFull .reel-chart')._reelCtx.b;
    return b.c[b.c.length - 1] === 125;
  }, null, { timeout: 10000 });

  // The Grid menu: 10Y, 20Y, 40Y, 80Y and 160Y (40/80/160 from 2026-11-29),
  // 10 on; 20 is saved across a reload.
  const gridBtn = page.locator('#chartFull [data-act="grid-menu"]').first();
  const codes = async () => {
    await gridBtn.click();
    await page.locator('.reel-grid-menu').waitFor();
    return page.locator('.reel-grid-menu [data-act="time-grid-set"]').evaluateAll(es =>
      es.map(e => e.dataset.division + (e.classList.contains('on') ? '*' : '')));
  };
  assert.deepEqual(await codes(), ['Y10*', 'Y20', 'Y40', 'Y80', 'Y160'], 'Yearly offers 10, 20, 40, 80 and 160 years');
  await page.locator('.reel-grid-menu [data-act="time-grid-set"][data-division="Y20"]').click();
  await page.waitForTimeout(300);
  if (await page.locator('.reel-grid-menu').count()) await gridBtn.click();
  await open();
  if (await page.evaluate(() => document.body.dataset.tf) !== 'Y') await page.evaluate(tf => window.SP.setTimeframe(tf), 'Y');
  await page.locator('#chartFull .reel-chart svg').first().waitFor({ timeout: 60000 });
  assert.deepEqual(await codes(), ['Y10', 'Y20*', 'Y40', 'Y80', 'Y160'], 'the Yearly grid choice is saved across a reload');
  await gridBtn.click();
  // Monthly keeps all of its own grids, 10Y and 20Y included.
  await page.evaluate(tf => window.SP.setTimeframe(tf), 'M');
  await page.locator('#chartFull .reel-chart svg').first().waitFor({ timeout: 60000 });
  const monthly = await codes();
  assert.ok(['Y10', 'Y20'].every(c => monthly.some(m => m.replace(/\*$/, '') === c)) && monthly.some(c => /^T\*?$/.test(c)),
    'Monthly grids unchanged: ' + monthly);
  await gridBtn.click();
  await page.evaluate(tf => window.SP.setTimeframe(tf), 'Y');
  await page.locator('#chartFull .reel-chart svg').first().waitFor({ timeout: 60000 });

  // Full screen: the last bar reads as the forming year, and ‹ › step M <- Y -> 2m.
  await openChart(page, 'TEST');
  await page.locator('#chartFull.open .reel-chart svg').waitFor({ timeout: 60000 });
  await page.locator('#chartFull .cf-info summary').click();
  await page.waitForFunction(() => /forming/i.test(document.querySelector('#chartFull .cf-info')?.innerText || ''), null, { timeout: 10000 });
  const info = await page.locator('#chartFull .cf-info').innerText();
  assert.match(info, /Still forming/i, info);
  assert.match(info, new RegExp(`\\b${formingYear}\\b`), `the forming bar reads ${formingYear}: ` + info);
  await page.locator('#chartFull .cf-info summary').click();

  // Pinch (user, 2026-11-29: "apply the same pinch across all time frames"):
  // pinched together all the way, Yearly's few bars compress as far as
  // Monthly's (REEL_ZOOM_OUT_MIN_SLOTS), not just three times its bars (87).
  const win = () => page.locator('#chartFull .reel-chart').evaluate(h => h._reelCtx.win);
  // A trackpad pinch over the chart's middle (the step buttons move the
  // pointer to the footer, so it goes back first).
  const pinchOut = async () => {
    const box = await page.locator('#chartFull .reel-chart').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 80; i++) { await page.keyboard.down('Control'); await page.mouse.wheel(0, 80); await page.keyboard.up('Control'); }
  };
  await pinchOut();
  const yearlyOut = await win();
  assert.ok(yearlyOut >= 1000, 'Yearly pinches out to 1000 slots, not 3x its bars: ' + yearlyOut);
  await page.locator('#chartFull [data-act="chart-tf-step"][data-dir="-1"]').click();
  await page.waitForFunction(() => /Monthly/.test(document.querySelector('#chartFull .reel-foot .reel-tf-tag')?.innerText || ''));
  await page.waitForFunction(() => (document.querySelector('#chartFull .reel-chart')?._reelCtx?.bundle?.c?.length || 0) > 26, null, { timeout: 60000 });
  await pinchOut();
  assert.equal(await win(), yearlyOut, 'Yearly pinches out as far as Monthly');
  await page.locator('#chartFull [data-act="chart-tf-step"][data-dir="1"]').click();
  await page.waitForFunction(() => /Yearly/.test(document.querySelector('#chartFull .reel-foot .reel-tf-tag')?.innerText || ''));

  const tag = () => page.locator('#chartFull .reel-foot .reel-tf-tag').innerText();
  await page.locator('#chartFull [data-act="chart-tf-step"][data-dir="-1"]').click();
  await page.waitForFunction(() => /Monthly/.test(document.querySelector('#chartFull .reel-foot .reel-tf-tag')?.innerText || ''));
  await page.locator('#chartFull [data-act="chart-tf-step"][data-dir="1"]').click();
  await page.waitForFunction(() => /Yearly/.test(document.querySelector('#chartFull .reel-foot .reel-tf-tag')?.innerText || ''));
  await page.locator('#chartFull [data-act="chart-tf-step"][data-dir="1"]').click();
  // The pill names the timeframe in full: 2m, first in the list, is "2-min".
  await page.waitForFunction(() => /\b2-min/.test(document.querySelector('#chartFull .reel-foot .reel-tf-tag')?.innerText || ''));
  assert.match(await tag(), /\b2-min/, 'Yearly wraps to 2m');
  assert.deepEqual(errors, []);
  await context.close();
};
