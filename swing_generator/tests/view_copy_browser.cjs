// Copy a saved frame to the market (2026-12-18). The fixture's one stock is
// served under four names: two more stocks, an energy and a metals market, so
// the copy reaches the stocks only. Run like app_smoke.cjs: build the UI and
// the fixture, serve webapp/publish/ui on port 8000, then node this file.
const { chromium } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('node:assert/strict');

const EXTRA = {
  TEST2: { group: 'US Equity', asset_class: 'Equity', industry: 'Software' },
  TEST3: { group: 'US Equity', asset_class: 'Equity', industry: 'Software' },
  OILX: { group: 'Commodities', asset_class: 'Commodity', industry: 'Energy' },
  METX: { group: 'Commodities', asset_class: 'Commodity', industry: 'Metals' },
};

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  await page.route('**/ma500/**', async route => {
    const relative = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    const file = path.join(dataDir, relative);
    let body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    let json = null;
    try { json = JSON.parse(body); } catch (_) { /* not JSON: served as is */ }
    if (json && relative === 'signals.json') {
      const test = json.data.find(r => r.instrument_name === 'TEST');
      for (const [name, meta] of Object.entries(EXTRA)) json.data.push({ ...test, ...meta, instrument_name: name, ticker: name });
      body = JSON.stringify(json);
    } else if (json && /^chart\/(\w+\/)?index\.json$/.test(relative) && json.chunks) {
      for (const name of Object.keys(EXTRA)) json.chunks[name] = json.chunks.TEST;
      body = JSON.stringify(json);
    } else if (json && /^chart\/\w+\/\d+\.json$/.test(relative) && json.data && json.data.TEST) {
      for (const name of Object.keys(EXTRA)) json.data[name] = json.data.TEST;
      body = JSON.stringify(json);
    }
    await route.fulfill({ contentType: 'application/json', body });
  });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    // TEST3 already has a view of its own on Daily.
    localStorage.setItem('sp-views', JSON.stringify({ 'TEST3|D': { v: 2, start: '2024-01-02', slots: 120, lo: 1, hi: 2 } }));
  });
  await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
  await page.evaluate(() => window.SP.navigateToTab('charts'));
  await page.evaluate(() => window.SP.setTimeframe('D'));
  await page.waitForFunction(() => document.body.dataset.tf === 'D');
  const open = async name => {
    await page.evaluate(n => window.SP.openChartFor(n), name);
    await page.waitForFunction(n => document.getElementById('chartFull')?.dataset.name === n
      && document.querySelector('#chartFull .reel-chart')?._reelCtx, name, { timeout: 60000 });
  };
  const views = () => page.evaluate(() => JSON.parse(localStorage.getItem('sp-views') || '{}'));
  const strip = page.locator('#viewCopyStrip');
  const save = page.locator('#chartFull [data-act="chart-view-save"]').first();
  const host = page.locator('#chartFull .reel-chart').first();

  await open('TEST');
  // Move the frame off its opening window, so the copy has something to carry.
  let grip = null;
  for (let i = 0; i < 40 && !grip; i++) { grip = await host.locator('.reel-tgrip').boundingBox(); if (!grip) await page.waitForTimeout(50); }
  const gx = grip.x + grip.width / 2, gy = grip.y + grip.height / 2;
  await page.mouse.move(gx, gy); await page.mouse.down();
  await page.mouse.move(gx - 60, gy, { steps: 8 }); await page.mouse.up();
  const frame = await host.evaluate(h => {
    const c = h._reelCtx; return { win: c.win, t0: c.b.t[0] };
  });

  await save.click();
  assert.equal(await save.getAttribute('aria-pressed'), 'true', 'Save lights up');
  await strip.waitFor();
  assert.match(await strip.innerText(), /Copy to other Stocks · Daily charts/, 'the strip names the market and timeframe');
  // It sits over the footer, not over the Save button's row.
  const sb = await strip.boundingBox(), fb = await page.locator('#chartFull > .reel-foot').boundingBox();
  assert.ok(sb.y + sb.height <= fb.y + 1 && sb.x >= 0 && sb.x + sb.width <= 390, 'strip above the footer, on screen: ' + JSON.stringify(sb));

  await strip.locator('[data-copy="choose"]').click();
  const choose = await strip.innerText();
  assert.match(choose, /Only unsaved \(1\)/, 'one stock without a view: ' + choose);
  assert.match(choose, /Replace all \(2\)/, 'two other stocks; Energy and Metals left out: ' + choose);

  await strip.locator('[data-copy="new"]').click();
  let v = await views();
  const copied = v['TEST2|D'];
  assert.ok(copied && copied.v === 3 && copied.from === 'TEST', 'TEST2 gets a copied view: ' + JSON.stringify(copied));
  assert.ok(copied.start.slice(0, 10) === frame.t0.slice(0, 10), `copied start is the frame's: ${copied.start} vs ${frame.t0}`);
  assert.ok(copied.end > copied.start);
  assert.equal(v['TEST3|D'].v, 2, 'TEST3 keeps its own view');
  assert.ok(!v['OILX|D'] && !v['METX|D'], 'other markets untouched');
  assert.match(await strip.innerText(), /Copied to 1 chart/);

  await strip.locator('[data-copy="undo"]').click();
  v = await views();
  assert.ok(!v['TEST2|D'], 'Undo takes the copy back');
  assert.equal(v['TEST3|D'].v, 2);
  assert.equal(await strip.count(), 0, 'strip closes after Undo');

  // Save again (forget, then save) and replace all.
  await save.click(); await save.click();
  await strip.locator('[data-copy="choose"]').click();
  await strip.locator('[data-copy="all"]').click();
  v = await views();
  assert.equal(v['TEST2|D'].v, 3);
  assert.equal(v['TEST3|D'].v, 3, 'Replace all overrides the saved one');
  assert.match(await strip.innerText(), /Copied to 2 charts/);

  // The copied chart opens on the frame's dates with its own prices.
  await open('TEST2');
  const got = await host.evaluate(h => {
    const c = h._reelCtx, b = c.b;
    const lows = b.l.filter(x => x != null), highs = b.h.filter(x => x != null);
    return { win: c.win, t0: b.t[0], lo: c.sc.lo, hi: c.sc.hi, minL: Math.min(...lows), maxH: Math.max(...highs) };
  });
  assert.equal(got.t0.slice(0, 10), frame.t0.slice(0, 10), 'TEST2 starts where TEST was saved');
  assert.ok(Math.abs(got.win - frame.win) <= 1, `same width: ${got.win} vs ${frame.win}`);
  assert.ok(got.lo <= got.minL && got.hi >= got.maxH && got.lo > got.minL - (got.maxH - got.minL) * 0.2,
    'price fits its own candles: ' + JSON.stringify(got));
  assert.equal(await save.getAttribute('aria-pressed'), 'true', 'TEST2 reads Saved');
  assert.equal(await strip.count(), 0, 'no strip carried to another chart');

  // Undo after Replace all puts TEST3's own view back.
  await open('TEST');
  await save.click(); await save.click();
  await strip.locator('[data-copy="choose"]').click();
  await strip.locator('[data-copy="all"]').click();
  await strip.locator('[data-copy="undo"]').click();
  v = await views();
  assert.equal(v['TEST3|D'].v, 3, 'TEST3 back to what it had before this copy (the earlier copy)');

  // Reload: copies survive and open the same way.
  await page.reload({ waitUntil: 'networkidle' });
  if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
  await page.evaluate(() => window.SP.navigateToTab('charts'));
  await page.evaluate(() => window.SP.setTimeframe('D'));
  await open('TEST3');
  assert.equal((await host.evaluate(h => h._reelCtx.b.t[0])).slice(0, 10), frame.t0.slice(0, 10), 'copied view after a reload');

  assert.equal(errors.length, 0, errors.join('\n'));
  await browser.close();
  console.log('view copy: ok');
})().catch(e => { console.error(e); process.exit(1); });
