const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Chart tabs (user, 2026-12-26: "how the browser works in terms of adding other tabs"):
// + adds one, each keeps its chart and timeframe, one dragged off the row becomes a
// window (laptop only). A chart in its own window ("just be like a chart, not an app"):
// only the chart and its tools, its own timeframe, and drawings shared with the app
// both ways with nothing lost. Run from app_smoke.cjs.
module.exports = async function checkChartWindow(page) {
  const browser = page.context().browser(), dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });
  const errors = [];
  context.on('page', q => q.on('pageerror', e => errors.push(e.message)));
  // Two instruments: copies of the fixture's one.
  const fixture = async route => {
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
  };
  await context.route('**/ma500/**', fixture);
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
  const tabs = q => q.locator('.ct-row .ct-tab').evaluateAll(ts => ts.map(t => (t.classList.contains('on') ? '*' : '') + t.querySelector('b').textContent + ' ' + t.querySelector('span').textContent));
  const add = q => q.locator(`${FULL} [data-act="ct-add"]:visible`).click();
  const drag = async (q, i, dx, dy) => {
    const b = await q.locator('.ct-tab').nth(i).boundingBox();
    await q.mouse.move(b.x + 30, b.y + 15); await q.mouse.down();
    await q.mouse.move(b.x + 30 + dx, b.y + 15 + dy, { steps: 8 }); await q.mouse.up();
  };
  // A tab of the chart on screen, pulled down off the row.
  const open = async () => {
    const n = await app.locator('.ct-tab').count();
    await add(app); await app.waitForFunction(k => document.querySelectorAll('.ct-tab').length === k, n ? n + 1 : 2);
    const [w] = await Promise.all([context.waitForEvent('page'), drag(app, n ? n : 1, 60, 260)]);
    await drawn(w, 'TEST'); await app.waitForFunction(k => document.querySelectorAll('.ct-tab').length === k, n);
    await drawn(app, 'TEST');
    return w;
  };

  // Tabs: one chart has no row; each tab its own chart and timeframe.
  const chartTop = q => q.evaluate(() => { const c = document.querySelector('#chartFull'), h = c.querySelector(':scope > .cf-head').getBoundingClientRect(); return Math.round(h.bottom - c.getBoundingClientRect().top); });
  const topOne = await chartTop(app);
  assert.deepEqual(await tabs(app), []);
  await add(app); await app.waitForFunction(() => document.querySelectorAll('.ct-tab').length === 2);
  await app.evaluate(() => window.SP.openChartFor('TEST2')); await drawn(app, 'TEST2');
  await app.evaluate(() => window.SP.setTimeframe('3H', 'TEST2'));
  await app.waitForFunction(() => document.querySelector('.ct-tab.on span')?.textContent === '3H'); await drawn(app, 'TEST2');
  assert.deepEqual(await tabs(app), ['TEST Daily', '*TEST2 3H']);
  await app.locator('.ct-tab .ct-name').first().click(); await drawn(app, 'TEST');
  assert.deepEqual(await tabs(app), ['*TEST Daily', 'TEST2 3H']); assert.match(await tf(app), /Daily/);
  await drag(app, 0, 320, 0); await app.waitForFunction(() => document.querySelectorAll('.ct-tab b')[1]?.textContent === 'TEST');
  assert.deepEqual(await tabs(app), ['TEST2 3H', '*TEST Daily'], 'dragged along the row: they change places');
  const cut = q => q.locator('.ct-tab b').evaluateAll(bs => bs.filter(b => b.scrollWidth > b.clientWidth).map(b => b.textContent));
  assert.deepEqual(await cut(app), [], 'every tab says its whole name');
  assert.ok(await chartTop(app) <= topOne + 1, `tabs take no height from the chart: ${topOne} to ${await chartTop(app)}`);
  // The line under the tabs is right under them.
  const gap = await app.evaluate(() => document.querySelector('#chartFull .cf-info > summary').getBoundingClientRect().top - document.querySelector('.ct-tab').getBoundingClientRect().bottom);
  assert.ok(gap >= 0 && gap <= 4, `space under the tabs: ${gap}`);
  // + pressed the moment a tab is let go counts.
  const plusAt = await app.locator('.ct-add').boundingBox();
  await drag(app, 1, -120, 0); await app.mouse.click(plusAt.x + 15, plusAt.y + 15);
  await app.waitForFunction(() => document.querySelectorAll('.ct-tab').length === 3);
  await app.locator('.ct-tab.on .ct-x').click(); await app.waitForFunction(() => document.querySelectorAll('.ct-tab').length === 2);
  // Twelve: the header keeps its height, the front tab and the + stay in sight.
  const twoTop = await chartTop(app);
  for (let n = 3; n <= 12; n++) { await add(app); await app.waitForFunction(k => document.querySelectorAll('.ct-tab').length === k, n); }
  await app.locator('.ct-tab').last().locator('.ct-name').click(); await app.waitForTimeout(400);
  const many = await app.evaluate(() => { const b = s => document.querySelector(s).getBoundingClientRect(), t = b('.ct-tabs'), o = b('.ct-tab.on'), p = b('.ct-add'), a = b('#chartFull .cf-actions'); return { front: o.left >= t.left - 1 && o.right <= t.right + 1, plus: p.right <= a.left, last: document.querySelector('.ct-tab:last-child').classList.contains('on') }; });
  assert.deepEqual(many, { front: true, plus: true, last: true }); assert.equal(await chartTop(app), twoTop, 'twelve tabs push nothing down');
  await app.evaluate(() => localStorage.setItem('sp-chart-tabs', '1|TEST2~3H|TEST~D'));
  await app.reload(); await drawn(app, 'TEST');
  if (await app.locator('.up-skip').isVisible().catch(() => false)) await app.locator('.up-skip').click();
  assert.deepEqual(await tabs(app), ['TEST2 3H', '*TEST Daily'], 'the tabs are back after a restart');
  await app.locator('.ct-tab .ct-x').first().click(); await app.waitForFunction(() => !document.querySelector('.ct-row')); await drawn(app, 'TEST');


  const win = await open();

  // Only the chart: no tabs, header or notifications; its tools are there.
  for (const s of ['#bottomNav', '.topbar-stack', '#tabNotifs', '#pane-watchlist', `${FULL} .dc-expand`, '#userPickerOverlay'])
    assert.equal(await win.locator(s).first().isVisible(), false, s + ' is not in a chart window');
  for (const a of ['channel', 'chart-tf-step', 'ct-add', 'desktop-list-toggle']) assert.equal(await act(win, a).isVisible(), true, a);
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

  // At rest the windows write nothing to each other (the recovery copy is made once,
  // 2 seconds after a drawing).
  await app.waitForTimeout(500);
  for (const q of [app, win]) await q.evaluate(() => { window._heard = []; window.addEventListener('storage', e => { if (!e.key.startsWith('sp-work-backups')) window._heard.push(e.key); }); });
  await app.waitForTimeout(1200);
  for (const q of [app, win]) assert.deepEqual(await q.evaluate(() => window._heard), [], 'no endless saving back and forth');

  // A reload keeps the chart, its timeframe and the drawings.
  await win.reload(); await drawn(win, 'TEST');
  assert.equal(await tf(win), was); assert.equal(await counts(win, 3), 3);
  const second = await open();
  assert.equal(await counts(second, 3), 3); assert.equal(context.pages().length, 3, 'as many windows as you like');
  assert.deepEqual(errors, []);

  // An iPad: tabs in the app, nothing opens outside it ("we just need ... a second tab").
  const pad = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 820, height: 1180 }, hasTouch: true, userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
  await pad.route('**/ma500/**', fixture);
  const ip = await pad.newPage();
  await ip.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  if (await ip.locator('.up-skip').isVisible().catch(() => false)) await ip.locator('.up-skip').click();
  await ip.evaluate(() => window.SP.openChartFor('TEST')); await drawn(ip, 'TEST');
  const padOne = await chartTop(ip);
  await add(ip); await ip.waitForFunction(() => document.querySelectorAll('.ct-tab').length === 2);
  await ip.evaluate(() => window.SP.openChartFor('TEST2')); await drawn(ip, 'TEST2');
  assert.deepEqual(await cut(ip), [], 'iPad: every tab says its whole name');
  assert.ok(await chartTop(ip) <= padOne + 1, `iPad: tabs take no height from the chart: ${padOne} to ${await chartTop(ip)}`);
  await drag(ip, 1, 0, 300); await ip.waitForTimeout(500);
  assert.equal(pad.pages().length, 1, 'no extra window on an iPad'); assert.equal(await ip.locator('.ct-tab').count(), 2);
  assert.ok(await ip.evaluate(() => { const r = document.querySelector('.ct-row').getBoundingClientRect(), c = document.querySelector('#chartFull').getBoundingClientRect(); return r.left >= c.left && r.right <= c.right; }), 'the row fits the chart upright');
  await pad.close();
  await context.close();
  console.log('PASS: chart tabs (added, switched, moved, kept; no windows on iPad); a tab pulled out is its own window (only the chart), with its own timeframe; drawings shared both ways, none lost');
};
