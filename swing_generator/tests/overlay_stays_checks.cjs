// The overlay MAs stay on the chart while a new publish is fetched, and when
// the fetch fails (user, 2026-12-29: "why are these overlaid lines appearing
// and disappearing? They should permanently be there").
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const openChart = require('./chart_open.cjs');
const clockJump = require('./clock_jump.cjs');

module.exports = async browser => {
  const dataDir = path.join(__dirname, '../webapp/publish/browser-data');
  const read = rel => { const f = path.join(dataDir, rel), b = fs.existsSync(f) ? fs.readFileSync(f) : Buffer.from('null');
    return b[0] === 0x1f && b[1] === 0x8b ? zlib.gunzipSync(b) : b; };
  for (const fails of [false, true]) {
    const errors = [], context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    let published = false, held = 0, letGo;
    const gate = new Promise(r => { letGo = r; });
    await page.route('**/ma500/**', async route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
      if (published && rel === 'summary.json') return route.fulfill({ contentType: 'application/json',
        body: JSON.stringify({ ...JSON.parse(read(rel)), fetched_at: new Date().toISOString() }) });
      // The Daily chart (it carries the overlay) is slow to come, or never does.
      if (published && /^chart\/(D\/)?\d+\.json$/.test(rel)) { held++; await gate; if (fails) return route.fulfill({ status: 503, body: '' }); }
      return route.fulfill({ contentType: 'application/json', body: read(rel) });
    });
    await page.route('**/swingpulse-cron.xabilon18.workers.dev/**', route => route.fulfill({ contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
    await page.addInitScript(() => localStorage.setItem('sp-overlay', JSON.stringify({ v: 2, set: 'std', layers: {}, htf: { '3H': { D: true, W: true, M: true } } })));
    await page.clock.install();
    await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await openChart(page, 'TEST', '3H');
    const lines = () => page.evaluate(() => document.querySelectorAll('#chartFull .reel-overlay-ma').length);
    // Any touch redraws the chart, as the live price does every 30 seconds.
    const touch = async () => { const b = await page.locator('#chartFull .reel-chart').boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 25, y, { steps: 4 }); await page.mouse.move(x, y, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(120); };
    await touch();
    const before = await lines();
    assert.ok(before > 0, 'overlay drawn');
    published = true;
    await clockJump(page, 31 * 60000);                      // the half-hourly refresh
    for (let i = 0; i < 100 && !held; i++) await page.waitForTimeout(50);
    assert.ok(held, 'the Daily chart is asked for again');
    await touch();
    assert.equal(await lines(), before, 'overlay kept while the new data is on its way');
    letGo();
    await page.waitForTimeout(500);
    await touch();
    assert.equal(await lines(), before, fails ? 'overlay kept when the new data cannot be had' : 'overlay drawn from the new data');
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS: overlay MAs stay on the chart through a new publish, and when it cannot be fetched');
};
