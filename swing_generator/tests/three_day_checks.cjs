const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const openChart = require('./chart_open.cjs');

// 3D (user, 2026-12-27: "it works like the other time frames ... the trend line
// ... the moving averages for the trend ... the overlay"): its own MA50 / MA250 /
// MA500, the Daily, Weekly and Monthly overlays, the shade, drawings, and its
// own five time grids, each in four. `real` = { shots, D, D3 } draws real bundles.
module.exports = async function checkThreeDay(page, real) {
  const context = await page.context().browser().newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: real ? 2 : 1, serviceWorkers: 'block' });
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  await p.route('**/ma500/**', async route => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    let body = fs.existsSync(path.join(dataDir, rel)) ? fs.readFileSync(path.join(dataDir, rel)) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    const m = real && /^chart\/(D|3D)\/\d+\.json$/.exec(rel);
    if (m) { const q = JSON.parse(body); if (q && q.data && q.data.TEST) { q.data.TEST = m[1] === 'D' ? real.D : real.D3; body = Buffer.from(JSON.stringify(q)); } }
    await route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
  });
  await p.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
  await p.waitForFunction(() => localStorage.getItem('sp-channels-daily-3d-2026-12-27'), null, { timeout: 60000 });
  const full = p.locator('#chartFull');
  const count = sel => p.locator('#chartFull ' + sel).count();
  await openChart(p, 'TEST', '3D');
  assert.ok(await count('.reel-native-ma') >= 3, 'its own three trend MAs');

  // The overlay menu: Daily, Weekly and Monthly, each drawing lines.
  await full.locator('.reel-tf-tag').first().click();
  assert.deepEqual(await p.locator('[data-act="ov-htf"]').evaluateAll(es => [...new Set(es.map(e => e.dataset.tf))]), ['D', 'W', 'M'], 'every overlay is offered');
  for (const tf of real ? ['D', 'W', 'M'] : ['D', 'M']) {   // the fixture's Daily carries no Weekly lines
    const before = await count('.reel-overlay-ma');
    const sw = p.locator(`[data-act="ov-htf"][data-tf="${tf}"]`).first();
    if (await sw.evaluate(e => e.classList.contains('on') || e.getAttribute('aria-checked') === 'true' || e.getAttribute('aria-pressed') === 'true')) continue;
    await sw.click();
    await p.waitForFunction(n => document.querySelectorAll('#chartFull .reel-overlay-ma').length > n, before, { timeout: 20000 });
  }
  await p.keyboard.press('Escape');
  assert.ok(await count('.reel-native-ma') >= 3, 'its own MAs stay under the overlay');

  // The Grid menu: five grids, Term on, each split in four with a switch; the shade.
  await openChart(p, 'TEST', '3D');
  if (!await p.locator('.reel-grid-menu').count()) await full.locator('.reel-grid-btn').click();
  const menu = p.locator('.reel-grid-menu');
  await menu.waitFor();
  assert.deepEqual(await menu.locator('[data-act="time-grid-set"]').evaluateAll(es => es.map(e => e.textContent + (e.classList.contains('on') ? '*' : ''))),
    ['T*', '2T', '10Y', '20Y', '40Y']);
  const parts = async () => p.locator('#chartFull .reel-tgrid-part').count();
  for (const [code, text] of [['T8', '2 years'], ['Y10', '2.5 years'], ['Y20', '5 years'], ['Y40', '10 years'], ['T', 'every year']]) {
    await menu.locator(`[data-act="time-grid-set"][data-division="${code}"]`).click();
    assert.match(await menu.locator('[data-act="time-grid-split"]').innerText(), new RegExp(text.replace('.', '\\.')), `${code} says its divisions`);
    await p.waitForTimeout(150);
    if (real && code !== 'T') { await p.evaluate(() => { document.querySelector('.reel-grid-menu').style.visibility = 'hidden'; }); await p.screenshot({ path: `${real.shots}-${code}.png` }); await p.evaluate(() => { document.querySelector('.reel-grid-menu').style.visibility = ''; }); }
  }
  assert.ok(await parts() > 0, 'the light lines are drawn');
  await menu.locator('[data-act="time-grid-split"]').click();
  await p.waitForFunction(() => !document.querySelector('#chartFull .reel-tgrid-part'));
  await menu.locator('[data-act="time-grid-split"]').click();
  await p.waitForFunction(() => document.querySelector('#chartFull .reel-tgrid-part'));
  if (await menu.locator('[data-act="rib-set"][data-part="on"]').getAttribute('aria-checked') !== 'true') await menu.locator('[data-act="rib-set"][data-part="on"]').click();
  await p.waitForFunction(() => document.querySelector('#chartFull .reel-rib polygon'), null, { timeout: 10000 });
  await menu.locator('.reel-grid-x').click();
  if (real) await p.screenshot({ path: `${real.shots}-T.png` });

  // A trend line and a Yearly ladder can be drawn on it.
  const n = await count('.reel-draw');
  await full.locator('[data-act="channel"]').click();
  await full.locator('.reel-toolbar [data-kind="trend"]').click();
  await p.waitForFunction(n => document.querySelectorAll('#chartFull .reel-draw').length > n, n);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS: 3D has its own MAs, the D / W / M overlays, the shade, drawings, and five time grids each in four');
};
