const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const openChart = require('./chart_open.cjs');

// 6H (user, 2026-12-26): none of its own three trend MAs; the green / red shade
// lies on the blue Daily overlay lines; on or off, and how strong, as the shade
// on the other charts. `real` = { shots, name, D, H6 } draws real bundles.
module.exports = async function checkSixHourShade(page, real) {
  const context = await page.context().browser().newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: real ? 2 : 1, serviceWorkers: 'block' });
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  await p.route('**/ma500/**', async route => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    let body = fs.existsSync(path.join(dataDir, rel)) ? fs.readFileSync(path.join(dataDir, rel)) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    const m = real && /^chart\/(D|6H)\/\d+\.json$/.exec(rel);
    if (m) { const q = JSON.parse(body); if (q && q.data && q.data.TEST) { q.data.TEST = m[1] === 'D' ? real.D : real.H6; body = Buffer.from(JSON.stringify(q)); } }
    await route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
  });
  await p.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
  const full = p.locator('#chartFull');
  const menu = async on => {
    if (await p.locator('.reel-grid-menu').count()) await p.locator('.reel-grid-menu .reel-grid-x').click();
    if (on) { await full.locator('.reel-grid-btn').click(); await p.locator('.reel-grid-menu').waitFor(); }
  };
  const read = () => p.evaluate(() => ({
    own: document.querySelectorAll('#chartFull .reel-native-ma').length,
    daily: [...document.querySelectorAll('#chartFull .reel-overlay-ma')].map(e => getComputedStyle(e).stroke),
    shade: document.querySelectorAll('#chartFull .reel-rib polygon').length,
    fills: [...document.querySelectorAll('#chartFull .reel-rib')].map(e => getComputedStyle(e).fill),
    op: (e => e && +getComputedStyle(e).opacity)(document.querySelector('#chartFull .reel-rib-g')),
  }));

  // Daily: its own averages, the shade switched on at Strong.
  await openChart(p, 'TEST', 'D');
  assert.ok((await read()).own > 0, 'Daily keeps its trend MAs');
  await openChart(p, 'TEST', '6H');
  if (!(await read()).daily.length) {
    await full.locator('.reel-tf-tag').first().click();
    await p.locator('[data-act="ov-htf"][data-tf="D"]').first().click();
    await p.waitForFunction(() => document.querySelector('#chartFull .reel-overlay-ma'));
    await p.keyboard.press('Escape');
  }
  let got = await read();
  assert.equal(got.own, 0, '6H draws none of its own trend MAs');
  assert.equal(got.shade, 0, 'no shade while no other chart has it on');
  const blue = new Set(got.daily);
  await openChart(p, 'TEST', 'D');
  await menu(true);
  await p.locator('.reel-grid-menu [data-act="rib-set"][data-part="on"]').click();
  await p.locator('.reel-grid-menu [data-act="rib-set"][data-part="band"]').last().click();
  await menu(false);
  const day = await read();
  await openChart(p, 'TEST', '6H');
  got = await read();
  assert.ok(got.shade > 0, 'the shade shows on 6H once it is on for Daily: ' + JSON.stringify(got));
  assert.equal(got.own, 0);
  assert.equal(got.op, day.op, 'same strength as Daily');
  assert.ok(got.fills.every(f => ['rgb(34, 197, 94)', 'rgb(239, 68, 68)'].includes(f)), 'same green and red: ' + got.fills);
  assert.ok(got.daily.length && got.daily.every(c => blue.has(c)) && blue.size === 1, 'the Daily lines stay one colour (blue)');
  // Its edge lies ON the drawn Daily MA500 or MA50.
  const gap = await p.evaluate(() => {
    const pts = e => e.getAttribute('points').trim().split(/\s+/).map(q => q.split(',').map(Number));
    const lines = [...document.querySelectorAll('#chartFull .reel-overlay-ma')].map(pts);
    let worst = 0, n = 0;
    document.querySelectorAll('#chartFull .reel-rib polygon').forEach(g => {
      const P = pts(g), h = P.length / 2;
      for (let i = 0; i < h; i++) {
        const x = P[i][0], ys = [P[i][1], P[P.length - 1 - i][1]];
        let best = Infinity;
        lines.forEach(L => { for (let j = 1; j < L.length; j++) if (L[j - 1][0] <= x && L[j][0] >= x && L[j][0] > L[j - 1][0]) {
          const y = L[j - 1][1] + (L[j][1] - L[j - 1][1]) * (x - L[j - 1][0]) / (L[j][0] - L[j - 1][0]);
          ys.forEach(v => { best = Math.min(best, Math.abs(v - y)); }); } });
        if (best < Infinity) { worst = Math.max(worst, best); n++; }
      }
    });
    return { worst, n };
  });
  assert.ok(gap.n > 5 && gap.worst < 1.5, 'the shade starts on a Daily line: ' + JSON.stringify(gap));
  if (real) { await p.waitForTimeout(500); await p.screenshot({ path: `${real.shots}/6h_${real.name}.png` }); }
  // The 6H menu has no switch of its own; it says which chart it follows.
  await menu(true);
  assert.equal(await p.locator('.reel-grid-menu [data-act="rib-set"]').count(), 0);
  assert.match(await p.locator('.reel-rib-follow').textContent(), /same as Daily/);
  await menu(false);
  // Off on every other chart: off here.
  await openChart(p, 'TEST', 'D');
  await menu(true);
  await p.locator('.reel-grid-menu [data-act="rib-set"][data-part="on"]').click();
  await menu(false);
  await openChart(p, 'TEST', '6H');
  assert.equal((await read()).shade, 0, 'off with the others');
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS: 6H has no trend MAs of its own; its shade lies on the blue Daily lines and follows the other charts');
};
