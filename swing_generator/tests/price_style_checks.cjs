// Price style (user, 2026-12-14: "add candlesticks to the charts ... I'll have
// all black, which is currently, and then I'll have another switch that
// switches to green and red ... black ... and then red and green for the
// candlesticks"). Two choices in the Grid menu: Bars / Candles, and a Green
// and red switch (off = all black). On the full-screen Daily chart:
//  - the default is what the chart always drew: one black OHLC bar path;
//  - Bars + green/red: an up path and a down path in the two colours, no black;
//  - Candles + black: every body solid black (user, 2026-12-14: "make the
//    black candles all solid"), none hollow, none green or red;
//  - Candles + green/red: filled green and red bodies, no black;
//  - the choice survives a reload (kept on the device).
// SHOTS_DIR set: a screenshot of each of the four.
// Run from app_smoke.cjs with its browser, on a page of its own.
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
  await page.route('**/ma500/**', async route => {
    const relative = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    const file = path.join(dataDir, relative);
    let body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    // The fixture's Daily bars open at their close (flat, all "up"). Open
    // each at the close before, so bars rise and fall and candles have bodies.
    if (relative === 'chart/D/0.json') {
      const j = JSON.parse(body), t = j.data && j.data.TEST;
      if (t) for (let i = 1; i < t.c.length; i++) {
        if (t.c[i] == null || t.c[i - 1] == null) continue;
        t.o[i] = t.c[i - 1];
        t.h[i] = Math.max(t.h[i] ?? t.c[i], t.o[i], t.c[i]) * 1.004;
        t.l[i] = Math.min(t.l[i] ?? t.c[i], t.o[i], t.c[i]) * 0.996;
      }
      body = Buffer.from(JSON.stringify(j));
    }
    await route.fulfill({ contentType: 'application/json', body });
  });
  await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
  await openChart(page, 'TEST', 'D');

  const menuBtn = page.locator('#chartFull [data-act="grid-menu"]').first();
  const menu = page.locator('.reel-grid-menu');
  const openMenu = async () => { if (!await menu.count()) { await menuBtn.click(); await menu.waitFor(); } };
  const closeMenu = async () => {
    if (await menu.count()) await menuBtn.click();
    await page.waitForFunction(() => !document.querySelector('.reel-grid-menu'));
  };
  const read = () => page.evaluate(() => {
    const svg = document.querySelector('#chartFull .reel-chart svg');
    const n = sel => svg.querySelectorAll(sel).length;
    return {
      black: n('path[stroke="var(--reel-bar)"]:not(.reel-candles)'),
      cBlack: n('.reel-candles'), hollow: n('path[fill="none"][class^="reel-candles"]'),
      cBlackFill: svg.querySelector('.reel-candles')?.getAttribute('fill') || null,
      up: n('.reel-bars-up'), dn: n('.reel-bars-dn'),
      cUp: n('.reel-candles-up'), cDn: n('.reel-candles-dn'),
      cDnFill: svg.querySelector('.reel-candles-dn')?.getAttribute('fill') || null,
    };
  });
  const shot = async name => {
    if (!process.env.SHOTS_DIR) return;
    await page.locator('#chartFull .reel-chart').screenshot({ path: path.join(process.env.SHOTS_DIR, name + '.png') });
  };
  const set = async (kind, rg) => {
    await openMenu();
    await menu.locator(`[data-act="price-set"][data-part="kind"][data-v="${kind}"]`).click();
    await openMenu();
    const sw = menu.locator('[data-act="price-set"][data-part="color"]');
    if ((await sw.getAttribute('aria-checked') === 'true') !== rg) await sw.click();
    await openMenu();
    assert.equal(await sw.getAttribute('aria-checked'), String(rg), 'the switch shows the colour in use');
    await closeMenu();
  };

  // Default: black OHLC bars, as before.
  let s = await read();
  assert.ok(s.black >= 1 && !s.up && !s.dn && !s.cUp && !s.cDn && !s.cBlack && !s.hollow, 'default is black bars: ' + JSON.stringify(s));
  await shot('1-bars-black');

  await set('bars', true);
  s = await read();
  assert.ok(s.up === 1 && s.dn === 1 && !s.black && !s.cUp && !s.hollow, 'bars in green and red: ' + JSON.stringify(s));
  await shot('2-bars-green-red');

  await set('candles', false);
  s = await read();
  assert.ok(s.black >= 1 && s.cBlack === 1 && s.cBlackFill === 'var(--reel-bar)' && !s.hollow && !s.cDn && !s.up && !s.dn && !s.cUp,
    'black candles: every body solid black: ' + JSON.stringify(s));
  await shot('3-candles-black');

  await set('candles', true);
  s = await read();
  assert.ok(s.cUp === 1 && s.cDn === 1 && s.cDnFill === 'var(--reel-bar-dn)' && s.up === 1 && s.dn === 1 && !s.black && !s.cBlack && !s.hollow,
    'candles in green and red: ' + JSON.stringify(s));
  await shot('4-candles-green-red');

  // Kept on this device.
  await page.reload({ waitUntil: 'networkidle' });
  if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
  await openChart(page, 'TEST', 'D');
  s = await read();
  assert.ok(s.cUp === 1 && s.cDn === 1 && !s.black, 'the choice survives a reload: ' + JSON.stringify(s));

  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
  console.log('OK price style: bars and candles, black and green/red');
};
