// "Delayed 10h" (user, 2026-12-31): a future whose feed has died says so in words on
// its Watchlist row and its chart while its market is open, and stops when a price
// comes. Run from app_smoke.cjs with its browser.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');

module.exports = async browser => {
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  const read = rel => {
    const file = path.join(dataDir, rel);
    const body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
    return body[0] === 0x1f && body[1] === 0x8b ? zlib.gunzipSync(body) : body;
  };
  const NOW = Date.parse('2026-12-16T12:00:00Z');        // a Wednesday, CME open
  for (const width of [390, 1280]) {
    const errors = [], context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' }), page = await context.newPage();
    let dead = true;
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.install({ time: NOW });
    await page.route('**/ma500/**', route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
      return route.fulfill({ contentType: 'application/json', body: rel === 'quotes.json'
        ? JSON.stringify({ q: { TEST: { p: 100, pc: 99, t: new Date(NOW - 10.5 * 36e5).toISOString(), y: 'CL=F' } } }) : read(rel) });
    });
    await page.route('**/swingpulse-cron.xabilon18.workers.dev/**', route => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(dead || !/\/live/.test(route.request().url()) ? {} : { 'CL=F': [101, Math.floor(NOW / 1000)] }) }));
    await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    const row = page.locator('#wl2Body .wl2-row[data-wl-row="TEST"] .reel-late').first();
    await row.waitFor();
    assert.equal(await row.innerText(), 'Delayed 10h');
    await openChart(page, 'TEST', 'D');
    const mark = page.locator('#chartFull .reel-late');
    await mark.waitFor();
    assert.equal(await mark.innerText(), 'Delayed 10h');
    // Nothing covers it, and it covers nothing.
    // (The laptop header lets clicks through to the chart, so not for this look.)
    const hit = await mark.evaluate(e => { const r = e.getBoundingClientRect(); e.style.pointerEvents = 'auto';
      return [0.05, 0.5, 0.95].every(k => document.elementFromPoint(r.left + r.width * k, r.top + r.height / 2) === e); });
    assert.ok(hit, width + ': the mark is readable end to end');
    const over = await mark.evaluate(e => { const r = e.getBoundingClientRect();
      return [...document.querySelectorAll('#chartFull :is(.cf-sector, .cf-indices, .cf-actions, .reel-chg)')].filter(x => { const q = x.getBoundingClientRect();
        return q.width && q.left < r.right - 1 && q.right > r.left + 1 && q.top < r.bottom - 1 && q.bottom > r.top + 1; }).map(x => x.className); });
    assert.deepEqual(over, [], width + ': the mark runs into nothing');
    dead = false;
    await page.clock.runFor(31000);
    await page.waitForFunction(() => document.querySelector('#chartFull .reel-late').hidden, null, { timeout: 15000 });
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS: a dead future says "Delayed 10h" on its row and chart, phone and laptop, until a price comes');
};
