// No old price on opening (user, 2026-12-03: "When app opens it shows old
// price before it updates"). Opening the app, and coming back to it after a
// poll interval or more, the Watchlist's price cells show a placeholder (the
// number transparent) until the first /live answer, then the live price. The
// offline fixture has no quotes.json, so this serves one for TEST (the run's
// price 101.25, an hour old) and holds the /live answer until told to.
// Run from app_smoke.cjs with its browser, on a page of its own.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('node:assert/strict');

module.exports = async browser => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  const runAt = new Date(Date.now() - 3600e3).toISOString();
  await page.route('**/ma500/**', async route => {
    const relative = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    if (relative === 'quotes.json')
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ q: { TEST: { p: 101.25, pc: 100, t: runAt, y: 'TEST-Y' } } }) });
    const file = path.join(dataDir, relative);
    let body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    await route.fulfill({ contentType: 'application/json', body });
  });
  // Each /live call waits for `release()`, then answers with `livePrice`.
  let livePrice = 102.5, release = null, liveCalls = 0;
  await page.route('**/swingpulse-cron.xabilon18.workers.dev/live**', async route => {
    liveCalls++;
    await new Promise(r => { release = r; });
    await route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ 'TEST-Y': [livePrice, Math.floor(Date.now() / 1000)] }) });
  });
  const cell = () => page.evaluate(() => {
    const e = document.querySelector('#wl2Body .wl2-row[data-wl-row="TEST"] .wl2-price');
    return e && { text: e.textContent, colour: getComputedStyle(e).color, waking: document.body.classList.contains('quotes-waking') };
  });
  const answered = async price => {
    for (let i = 0; i < 50 && !release; i++) await page.waitForTimeout(100);
    const r = release; release = null; r();
    await page.waitForFunction(p => {
      const e = document.querySelector('#wl2Body .wl2-row[data-wl-row="TEST"] .wl2-price');
      return e && e.textContent === p && !document.body.classList.contains('quotes-waking');
    }, price, { timeout: 5000 });
  };

  // 1. Opening: the run's price is on the row but not shown until /live answers.
  await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'domcontentloaded' });
  if (await page.locator('.up-skip').isVisible().catch(() => false)) await page.locator('.up-skip').click();
  await page.waitForFunction(() => document.querySelector('#wl2Body .wl2-row[data-wl-row="TEST"] .wl2-price'), null, { timeout: 30000 });
  for (let i = 0; i < 50 && !liveCalls; i++) await page.waitForTimeout(100);
  assert.ok(liveCalls > 0, 'the first live poll goes out once the rows are drawn');
  const waiting = await cell();
  assert.ok(waiting.waking && waiting.colour === 'rgba(0, 0, 0, 0)', 'opening: the old price is hidden until /live answers: ' + JSON.stringify(waiting));
  await answered('102.50');
  const shown = await cell();
  assert.notEqual(shown.colour, 'rgba(0, 0, 0, 0)', 'the live price is shown once it lands: ' + JSON.stringify(shown));

  // 2. Back after a short look away (under a poll interval): nothing is hidden.
  const setHidden = h => page.evaluate(h => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => h ? 'hidden' : 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, h);
  await setHidden(true);
  await setHidden(false);
  assert.equal((await cell()).waking, false, 'a quick look away does not hide the price');
  await answered('102.50');

  // 3. Back after a minute: the price from before is hidden until the new one lands.
  livePrice = 104;
  await setHidden(true);
  await page.evaluate(() => { const real = Date.now; Date.now = () => real() + 60000; });
  await setHidden(false);
  const back = await cell();
  assert.ok(back.waking && back.text === '102.50' && back.colour === 'rgba(0, 0, 0, 0)', 'coming back: the price from before is hidden: ' + JSON.stringify(back));
  await answered('104.00');

  assert.deepEqual(errors, [], 'no page errors');
  await page.context().close();
  console.log('PASS: no old price on opening (hidden until the live price lands, on open and on coming back)');
};
