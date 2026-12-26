const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// A chart in its own window (user, 2026-12-26: "just be like a chart, not an app"):
// only the chart and its tools, its own timeframe, and drawings shared with the app
// both ways with nothing lost. Run from app_smoke.cjs.
module.exports = async function checkChartWindow(page) {
  const browser = page.context().browser(), dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });
  const errors = [];
  context.on('page', q => q.on('pageerror', e => errors.push(e.message)));
  // Two instruments: copies of the fixture's one.
  await context.route('**/ma500/**', async route => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    let body = fs.existsSync(path.join(dataDir, rel)) ? fs.readFileSync(path.join(dataDir, rel)) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    if (/^signals\.json$|^chart\/.*\.json$/.test(rel)) {
      const q = JSON.parse(body);
      if (rel === 'signals.json') q.data = ['TEST', 'TEST2'].map(n => ({ ...q.data[0], instrument_name: n }));
      if (q && q.chunks && 'TEST' in q.chunks) q.chunks.TEST2 = q.chunks.TEST;
      if (q && q.data && q.data.TEST) q.data.TEST2 = q.data.TEST;
      body = Buffer.from(JSON.stringify(q));
    }
    await route.fulfill({ contentType: 'application/json', body });
  });
  const FULL = '#chartFull', act = (q, a) => q.locator(`${FULL} [data-act="${a}"]`).first();
  const drawn = (q, name) => q.waitForFunction(n => { const e = document.getElementById('chartFull'), h = e && e.querySelector('.reel-chart'); return e && e.dataset.name === n && h && h._reelCtx; }, name, { timeout: 30000 });
  const lines = q => q.locator(`${FULL} .reel-draw`).count();
  const tf = q => q.locator(`${FULL} .reel-tf-tag`).innerText();
  const counts = async (q, n) => { for (let i = 0; i < 40 && await lines(q) !== n; i++) await q.waitForTimeout(100); return lines(q); };
  const draw = async q => {
    await act(q, 'channel').click();
    await q.locator('[data-act="channel-add"][data-kind="hline"]').first().click();
    await act(q, 'channel').click();
  };

  const app = await context.newPage();
  await app.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  if (await app.locator('.up-skip').isVisible().catch(() => false)) await app.locator('.up-skip').click();
  await app.evaluate(() => window.SP.openChartFor('TEST')); await drawn(app, 'TEST');
  const open = async () => { const [w] = await Promise.all([context.waitForEvent('page'), act(app, 'chart-window').click()]); await drawn(w, 'TEST'); return w; };
  const win = await open();

  // Only the chart: no tabs, header or notifications; its tools are there.
  for (const s of ['#bottomNav', '.topbar-stack', '#tabNotifs', '#pane-watchlist', `${FULL} .dc-expand`, '#userPickerOverlay'])
    assert.equal(await win.locator(s).first().isVisible(), false, s + ' is not in a chart window');
  for (const a of ['channel', 'chart-tf-step', 'chart-window', 'desktop-list-toggle']) assert.equal(await act(win, a).isVisible(), true, a);
  const full = await win.locator(FULL).boundingBox(), size = await win.evaluate(() => [innerWidth, innerHeight]);
  assert.deepEqual([full.x, full.y, full.width, full.height], [0, 0, ...size], 'the chart fills the window');

  // Its own timeframe and instrument; the app's, and the saved one, stay.
  const was = await tf(app), saved = await app.evaluate(() => localStorage.getItem('swingpulse-chart-tf'));
  await win.locator(`${FULL} [data-act="chart-tf-step"][data-dir="1"]`).click();
  await win.waitForFunction(t => document.querySelector('#chartFull .reel-tf-tag')?.innerText !== t, was);
  assert.equal(await tf(app), was); assert.equal(await app.evaluate(() => localStorage.getItem('swingpulse-chart-tf')), saved);
  await win.evaluate(() => window.SP.openChartFor('TEST2')); await drawn(win, 'TEST2');
  assert.equal(await app.locator(FULL).getAttribute('data-name'), 'TEST', 'the app stays on its chart');
  assert.match(await win.title(), /^TEST2 · /);
  await win.evaluate(() => window.SP.setTimeframe('D', 'TEST2')); await drawn(win, 'TEST2');

  // Drawings: each window on its own chart, turn by turn. Neither save drops the other's.
  await draw(app); await draw(win); await draw(app); await draw(win);
  assert.equal(await counts(app, 2), 2); assert.equal(await counts(win, 2), 2);
  await win.evaluate(() => window.SP.openChartFor('TEST')); await drawn(win, 'TEST');
  assert.equal(await counts(win, 2), 2, 'the app\'s drawings are in the window');
  await draw(win);
  assert.equal(await counts(app, 3), 3, 'drawn in the window, on the app\'s chart at once');

  // At rest the windows write nothing to each other.
  await app.waitForTimeout(500);
  for (const q of [app, win]) await q.evaluate(() => { window._heard = []; window.addEventListener('storage', e => window._heard.push(e.key)); });
  await app.waitForTimeout(1200);
  for (const q of [app, win]) assert.deepEqual(await q.evaluate(() => window._heard), [], 'no endless saving back and forth');

  // A reload keeps the chart, its timeframe and the drawings.
  await win.reload(); await drawn(win, 'TEST');
  assert.equal(await tf(win), was); assert.equal(await counts(win, 3), 3);
  const second = await open();
  assert.equal(await counts(second, 3), 3); assert.equal(context.pages().length, 3, 'as many windows as you like');
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS: a chart opens in its own window (only the chart), with its own timeframe; drawings shared both ways, none lost');
};
