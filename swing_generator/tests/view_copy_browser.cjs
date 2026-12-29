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
  // Indices copy within their own group (2026-12-19): US to US only.
  USA1: { group: 'US Index', asset_class: 'Index', industry: '' },
  USA2: { group: 'US Index', asset_class: 'Index', industry: '' },
  EUR1: { group: 'EU Index', asset_class: 'Index', industry: '' },
  CCYI: { group: 'Currency Index', asset_class: 'Index', industry: '' },
  CAN1: { group: 'CA Index', asset_class: 'Index', industry: '' },
  ASIA1: { group: 'Asia Index', asset_class: 'Index', industry: '' },
  ASIA2: { group: 'Asia Index', asset_class: 'Index', industry: '' },
  // Round-the-clock ones share the US group on every chart but 1m, 5m and 15m.
  DAX: { group: 'EU Index', asset_class: 'Index', industry: '' },
  NI225: { group: 'Asia Index', asset_class: 'Index', industry: '' },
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
      // TEST2 trades at ten times TEST's price, like ETH beside BTC: a copy
      // must give it the same proportions, not TEST's prices.
      const t = json.data.TEST, x10 = a => a.map(v => v == null ? v : v * 10);
      json.data.TEST2 = { ...t, o: x10(t.o), h: x10(t.h), l: x10(t.l), c: x10(t.c), m: t.m.map(x10) };
      // USA2 sits far above zero, like EU50 beside US100.
      const up = a => a.map(v => v == null ? v : v + 200);
      json.data.USA2 = { ...t, o: up(t.o), h: up(t.h), l: up(t.l), c: up(t.c), m: t.m.map(up) };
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

  // Squeeze the price so there is room around the candles, as on the user's
  // BTC Yearly (candles in the bottom quarter), then save.
  {
    const b = await host.boundingBox();
    await page.mouse.move(b.x + b.width - 8, b.y + b.height * .5); await page.mouse.down();
    await page.mouse.move(b.x + b.width - 8, b.y + b.height * .75, { steps: 8 }); await page.mouse.up();
  }
  await save.click();
  assert.equal(await save.getAttribute('aria-pressed'), 'true', 'Save lights up');
  const srcPrice = await host.evaluate(h => {
    const c = h._reelCtx, b = c.b, lows = b.l.filter(x => x != null), highs = b.h.filter(x => x != null);
    return { lo: c.sc.lo, hi: c.sc.hi, minL: Math.min(...lows), maxH: Math.max(...highs) };
  });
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
  // The source's spacing in candle-heights around TEST2's own candles
  // (2026-12-19): the same proportions at ten times the price.
  const room = g => ({ top: (g.hi - g.maxH) / (g.maxH - g.minL), bot: (g.minL - g.lo) / (g.maxH - g.minL) });
  const want = room(srcPrice), have = room(got);
  assert.ok(Math.abs(want.top - have.top) < 0.03 && Math.abs(want.bot - have.bot) < 0.03,
    `same spacing at 10x the price: ${JSON.stringify(want)} vs ${JSON.stringify(have)}`);
  assert.ok(want.top > 0.5, 'the source was saved with room above its candles: ' + JSON.stringify(want));
  assert.ok(got.hi > srcPrice.hi * 5, 'TEST2 on its own price scale, not TEST\'s: ' + JSON.stringify(got));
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

  // Index groups and a frame that shows zero (2026-12-19): a copy from a US
  // index reaches the US indices only, and keeps zero and the high at the
  // same heights, so USA2 (far above zero) shows its true size.
  {
    await open('USA1');
    const t0 = await host.evaluate(h => ({ start: h._reelCtx.b.t[0], win: h._reelCtx.win }));
    await page.evaluate(t => {
      const v = JSON.parse(localStorage.getItem('sp-views') || '{}');
      v['USA1|D'] = { v: 2, start: t.start, slots: t.win, lo: -5, hi: 400 };
      localStorage.setItem('sp-views', JSON.stringify(v));
    }, t0);
    await page.reload({ waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await page.evaluate(() => window.SP.navigateToTab('charts'));
    await page.evaluate(() => window.SP.setTimeframe('D'));
    await open('USA1');
    const src = await host.evaluate(h => {
      const c = h._reelCtx, highs = c.b.h.filter(x => x != null);
      return { lo: c.sc.lo, hi: c.sc.hi, maxH: Math.max(...highs) };
    });
    assert.deepEqual([src.lo, src.hi], [-5, 400], 'USA1 opens on its frame with zero in view');
    await save.click(); await save.click();   // forget, then save that frame again
    assert.match(await strip.innerText(), /Copy to other US indices · Daily charts/, 'the US indices group: ' + await strip.innerText());
    await strip.locator('[data-copy="choose"]').click();
    assert.match(await strip.innerText(), /Replace all \(3\)/, 'USA2, the DAX and the Nikkei, not the EU or currency index: ' + await strip.innerText());
    await strip.locator('[data-copy="all"]').click();
    const vv = await views();
    assert.ok(vv['USA2|D'] && Number.isFinite(vv['USA2|D'].zhi) && Number.isFinite(vv['USA2|D'].zlo), 'zero kept: ' + JSON.stringify(vv['USA2|D']));
    assert.ok(!vv['EUR1|D'] && !vv['CCYI|D'], 'EU and currency indices untouched');
    await open('USA2');
    const tgt = await host.evaluate(h => {
      const c = h._reelCtx, highs = c.b.h.filter(x => x != null), lows = c.b.l.filter(x => x != null);
      return { lo: c.sc.lo, hi: c.sc.hi, maxH: Math.max(...highs), minL: Math.min(...lows) };
    });
    const near = (a, b) => Math.abs(a - b) < 0.02;
    assert.ok(near(tgt.hi / tgt.maxH, src.hi / src.maxH) && near(tgt.lo / tgt.maxH, src.lo / src.maxH),
      `zero and the high at the same heights: ${JSON.stringify({ src, tgt })}`);
    assert.ok(tgt.lo <= 0 && tgt.minL > 250, 'USA2 shows zero and sits far above it, not stretched: ' + JSON.stringify(tgt));
  }

  // 15m, 5m and 1m: every region copies to its own (user, 2026-12-29); Daily
  // above keeps the round-the-clock indices together.
  for (const tf of ['D', '15m']) {
    await page.evaluate(t => window.SP.setTimeframe(t), tf);
    await page.waitForFunction(t => document.body.dataset.tf === t, tf);
    const reach = async name => {
      await open(name);
      if (await save.getAttribute('aria-pressed') === 'true') await save.click();
      await save.click();
      await strip.locator('[data-copy="choose"]').click();
      const text = await strip.innerText();
      await strip.locator('[data-copy="all"]').click();
      const got = Object.entries(await views()).filter(([k, x]) => k.endsWith('|' + tf) && x.from === name).map(([k]) => k.split('|')[0]).sort();
      await strip.locator('[data-copy="undo"]').click();
      return { text, got };
    };
    const eu = await reach('DAX'), us = await reach('USA1'), asia = await reach('ASIA1');
    if (tf === 'D') assert.deepEqual([eu.got, us.got], [['NI225', 'USA1', 'USA2'], ['DAX', 'NI225', 'USA2']], 'Daily as before');
    else {
      assert.match(eu.text, /EU indices · 15m/);
      assert.deepEqual([eu.got, us.got, asia.got], [['EUR1'], ['NI225', 'USA2'], ['ASIA2']], '15m: each region its own, the Nikkei with the US');
    }
  }
  await page.evaluate(() => window.SP.setTimeframe('D'));
  await page.waitForFunction(() => document.body.dataset.tf === 'D');

  // Time grid per index group (2026-12-19): an EU index's grid choice leaves
  // the US indices on theirs.
  {
    const grid = async (name, pick) => {
      await open(name);
      const btn = page.locator('#chartFull [data-act="grid-menu"]').first();
      await btn.click();
      const menu = page.locator('.reel-grid-menu');
      await menu.waitFor();
      const label = await menu.locator('.reel-time-grid-label').first().innerText();
      if (pick) await menu.locator(`[data-act="time-grid-set"][data-division="${pick}"]`).first().click();
      const on = await menu.locator('[data-act="time-grid-set"].on').first().getAttribute('data-division');
      await btn.click();
      return { label, on };
    };
    const us0 = await grid('USA1');
    assert.match(us0.label, /US indices/, 'the US group is named: ' + us0.label);
    const eu = await grid('EUR1', us0.on === 'M9' ? 'Y' : 'M9');
    assert.match(eu.label, /EU indices/);
    assert.notEqual(eu.on, us0.on, 'the EU index took the new grid');
    assert.equal((await grid('USA2')).on, us0.on, 'the US indices keep theirs');
    assert.equal((await grid('CCYI')).on, us0.on, 'the currency indices keep theirs');
    assert.equal((await grid('CAN1')).on, eu.on, 'Canada follows the EU indices');
    assert.equal((await grid('ASIA1')).on, eu.on, 'an Asian index follows the EU indices');
  }

  // Storage full (2026-12-19, "could not save your last change" on every
  // reopen): recovery copies fill the device, then a save of the work drops
  // the oldest copies until it fits, and says nothing.
  await open('TEST');
  if (await save.getAttribute('aria-pressed') === 'true') await save.click();
  await page.waitForTimeout(2500);   // let the app's own recovery copy settle first
  const fill = () => page.evaluate(() => {
    const used = () => { let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += k.length + localStorage.getItem(k).length; } return n; };
    if (!window.__realSet) window.__realSet = Storage.prototype.setItem;
    Storage.prototype.setItem = window.__realSet;
    // On disk the views must be written anew (they stay in the app's memory),
    // so the next save GROWS storage; five big recovery copies fill the rest.
    localStorage.removeItem('sp-views'); localStorage.removeItem('sp-views-mod');
    const pad = 'x'.repeat(200000);
    localStorage.setItem('sp-work-backups', JSON.stringify([1, 2, 3, 4, 5].map(i => ({ pad, i }))));
    window.__quota = used() + 50;   // no room for any write that grows
    const real = window.__realSet;
    Storage.prototype.setItem = function (k, v) {
      const old = this.getItem(k);
      if (used() - (old == null ? 0 : k.length + old.length) + k.length + String(v).length > window.__quota)
        throw new DOMException('full', 'QuotaExceededError');
      return real.call(this, k, v);
    };
  });
  const disk = () => page.evaluate(() => ({
    views: JSON.parse(localStorage.getItem('sp-views') || '{}'),
    filler: JSON.parse(localStorage.getItem('sp-work-backups') || '[]').filter(c => c.pad).length,
    notice: !!document.querySelector('#spNotice.show'),
  }));
  await fill();
  await save.click();   // the save itself, before any recovery copy is taken
  let full = await disk();
  assert.ok(full.views['TEST|D'], 'Save stored the view on a full device');
  assert.ok(full.filler < 5, `an old recovery copy made room (${full.filler} of 5 left)`);
  assert.equal(full.notice, false, 'no "could not save" notice');
  await page.waitForTimeout(2500);
  await fill();
  await strip.locator('[data-copy="choose"]').click();
  await strip.locator('[data-copy="all"]').click();
  full = await disk();
  assert.ok(full.views['TEST2|D'] && full.views['TEST2|D'].v === 3, 'the copy stored on a full device: ' + Object.keys(full.views));
  assert.ok(full.filler < 5 && !full.notice, 'room made again, no notice: ' + JSON.stringify({ filler: full.filler, notice: full.notice }));
  assert.ok(!('tf' in full.views['TEST2|D']) && !('savedAt' in full.views['TEST2|D']), 'copies are slim: ' + JSON.stringify(full.views['TEST2|D']));

  assert.equal(errors.length, 0, errors.join('\n'));
  await browser.close();
  console.log('view copy: ok');
})().catch(e => { console.error(e); process.exit(1); });
