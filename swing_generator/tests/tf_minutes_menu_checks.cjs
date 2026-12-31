// The timeframe menu keeps 2m and 15m in one drop-down (user,
// 2026-12-28). Run from app_smoke.cjs with its browser.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');

module.exports = async (browser, shots) => {
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  for (const [width, height] of [[375, 812], [1280, 800]]) {
    const errors = [], context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/ma500/**', route => {
      const file = path.join(dataDir, decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]));
      const body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
      return route.fulfill({ contentType: 'application/json', body: body[0] === 0x1f && body[1] === 0x8b ? zlib.gunzipSync(body) : body });
    });
    await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await openChart(page, 'TEST', 'D');
    const menu = page.locator('#chartFull .reel-tf-menu'), tag = page.locator('#chartFull .reel-tf-tag');
    const shown = () => menu.locator('.reel-tf-row [data-act="tf-set"]').evaluateAll(bs => bs.filter(b => b.offsetParent).map(b => b.dataset.tf).sort());
    await tag.click();
    assert.deepEqual(await shown(), ['3H', 'D', 'M', 'Y'], width + ': the minute charts are behind one button');
    if (shots) await page.screenshot({ path: `${shots}/min-${width}-closed.png` });
    const size = () => menu.evaluate(m => { const r = m.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    const before = await size();
    await menu.locator('[data-act="tf-mins"]').click();
    assert.deepEqual(await size(), before, width + ': the menu does not grow');
    const at = await menu.locator('.reel-tf-sub .reel-tf-opt').evaluateAll(bs => bs.map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.left), r.top, document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b]; }));
    assert.ok(at.every((x, i) => x[2] && x[0] === at[0][0] && (!i || x[1] > at[i - 1][1])), width + ': one under the other, all tappable: ' + JSON.stringify(at));
    assert.deepEqual(await shown(), ['15m', '2m', '3H', 'D', 'M', 'Y'], width + ': a tap shows them');
    const fit = await menu.evaluate(m => { const r = m.getBoundingClientRect(); return [...m.querySelectorAll('.reel-tf-row .reel-tf-opt')].every(b => { const x = b.getBoundingClientRect(); return x.left >= r.left && x.right <= r.right + 1 && b.scrollWidth <= b.clientWidth + 1; }); });
    assert.ok(fit, width + ': every button fits');
    if (shots) await page.screenshot({ path: `${shots}/min-${width}-open.png` });
    await menu.locator('[data-tf="15m"][data-act="tf-set"]').click();
    await page.waitForFunction(() => document.body.dataset.tf === '15m');
    assert.equal(await menu.count(), 0, 'picking one closes the menu');
    await tag.click();
    assert.match(await menu.locator('[data-act="tf-mins"]').innerText(), /15m/, width + ': the button names the one in use');
    assert.deepEqual(await shown(), ['3H', 'D', 'M', 'Y'], width + ': the list starts closed');
    // 1m is off (user, 2026-12-31): a device left on it opens on 2m.
    await page.evaluate(() => { localStorage.setItem('swingpulse-chart-tf', '1m'); });
    await page.addInitScript(() => { if (!sessionStorage.getItem('left1m')) { sessionStorage.setItem('left1m', '1'); localStorage.setItem('swingpulse-chart-tf', '1m'); } });
    await page.reload({ waitUntil: 'networkidle' });
    await openChart(page, 'TEST');
    assert.equal(await page.evaluate(() => document.body.dataset.tf), '2m', width + ': left on 1m, it opens on 2m');
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS: 2m and 15m are in one drop-down in the timeframe menu, phone and laptop');
};
