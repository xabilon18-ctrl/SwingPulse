// Where you left off (user, 2026-11-26: the installed app "opens fresh and
// resets"; chose "Always where I left off"). A first visit opens on the
// Watchlist; after that a reload or a fresh start comes back on the tab and
// the page scroll it was left on; a chart left open comes back as the list it
// was opened from (2026-11-29). A
// chart link in the URL wins over the saved place. Run from app_smoke.cjs
// with its browser, on a page of its own.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');

module.exports = async browser => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  await page.route('**/ma500/**', async route => {
    const relative = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    const file = path.join(dataDir, relative);
    let body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    await route.fulfill({ contentType: 'application/json', body });
  });
  const base = process.env.SMOKE_URL || 'http://127.0.0.1:8000';
  const skip = async () => { if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click(); };
  const activeTab = () => page.evaluate(() => document.querySelector('.nav-tab.active')?.dataset.tab ?? null);
  // The saved place is put back after the data load; wait for it to settle.
  const settled = () => page.waitForTimeout(1500);

  await page.goto(base, { waitUntil: 'networkidle' });
  await skip();
  assert.equal(await activeTab(), 'watchlist', 'a first visit opens on the Watchlist');

  // A chart left open (user, 2026-11-29: "open app on the last used list and
  // not chart"): the app reopens on the Watchlist it came from, chart closed.
  const name = 'TEST';
  await openChart(page, name, 'M');
  await page.reload({ waitUntil: 'networkidle' });
  await skip();
  await settled();
  assert.equal(await activeTab(), 'watchlist', 'a chart left open reopens on the Watchlist');
  assert.equal(await page.locator('#chartFull.open').count(), 0, 'and not on the chart');

  // Folded divisions stay folded through a reload.
  const head = page.locator('#pane-watchlist button.wl2-group').first();
  if (await head.count()) {
    const key = await head.getAttribute('data-wl-divfold');
    await head.click();
    // The heading with that key, found by comparing the attribute in the
    // page (no selector built from the key).
    const expanded = () => page.evaluate(k => [...document.querySelectorAll('#pane-watchlist button.wl2-group')]
      .find(b => b.dataset.wlDivfold === k)?.getAttribute('aria-expanded') ?? null, key);
    const tap = () => page.evaluate(k => [...document.querySelectorAll('#pane-watchlist button.wl2-group')]
      .find(b => b.dataset.wlDivfold === k)?.click(), key);
    assert.equal(await expanded(), 'false', 'tapping a heading folds it');
    await page.reload({ waitUntil: 'networkidle' });
    await skip();
    await settled();
    assert.equal(await expanded(), 'false', 'still folded after a reload');
    await tap();
    assert.equal(await expanded(), 'true', 'tapping again opens it');
  }

  // Market, scrolled down: the tab and the scroll come back.
  await page.locator('.nav-tab[data-tab="dashboard"]').click();
  await page.locator('#marketToday *').first().waitFor();
  // One section at a time on a phone (2026-12-25), the chosen one remembered.
  await page.locator('[data-mk-sec="range"]').click();
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#pane-dashboard .card')].filter(c => c.offsetHeight).map(c => c.id)), ['mkRanges'], 'only the chosen Market section shows');
  const room = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  const y = Math.min(400, Math.floor(room / 2));
  await page.evaluate(top => window.scrollTo({ top, behavior: 'instant' }), y);
  await page.reload({ waitUntil: 'networkidle' });
  await skip();
  await settled();
  assert.equal(await activeTab(), 'dashboard', 'reopens on the Market tab');
  assert.equal(await page.locator('#mkTabs .on').innerText(), '10-day range', 'on the section last read');
  if (y > 0) {
    const now = await page.evaluate(() => window.scrollY);
    assert.ok(Math.abs(now - y) <= 2, `back at the same scroll (${now} vs ${y})`);
  }

  // A chart link (a notification tap) wins over the saved place.
  await page.goto(`${base}/?chart=${encodeURIComponent(name)}&tf=D`, { waitUntil: 'networkidle' });
  await skip();
  await page.waitForFunction(() => document.body.dataset.tf === 'D', null, { timeout: 15000 });
  await settled();
  await page.locator(`#chartFull.open[data-name="${name}"]`).waitFor({ timeout: 10000 });
  assert.equal(await activeTab(), null, 'the link opens its chart, not the saved Market tab');

  assert.equal(errors.length, 0, errors.join('\n'));
  await page.context().close();
  console.log('PASS: reopens where you left off (tab, scroll; a chart reopens as its list); folds persist; a chart link wins');
};
