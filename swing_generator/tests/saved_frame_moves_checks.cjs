const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// A saved frame moves with the chart (user, 2026-12-29: "If it moves a day, it
// should move a day", and the next day "I don't want to see it saved on that
// frame that I was looking at yesterday"). Saved on a chart some candles
// shorter, then opened on the whole one.
const LATER = { D: 5, '3H': 8, '15m': 96 };
module.exports = async function checkSavedFrameMoves(page) {
  const context = await page.context().browser().newContext({ viewport: { width: 390, height: 844 } });
  const p = await context.newPage(), errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  let cut = true;
  await p.route('**/swingpulse-cron.xabilon18.workers.dev/**', r => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
  await p.route('**/ma500/**', async route => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    let body = fs.existsSync(path.join(dataDir, rel)) ? fs.readFileSync(path.join(dataDir, rel)) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    const tf = (/^chart\/(D|3H|15m)\/\d+\.json$/.exec(rel) || [])[1];
    if (tf) {
      const j = JSON.parse(body);
      for (const b of Object.values(j.data)) {
        delete b.forming; delete b.sg; delete b.xm;
        // The fixture's last Daily candle jumps from 89 to 130: left out, so the
        // price check below is the only one where price leaves the frame.
        const n = b.t.length - 1 - (cut ? LATER[tf] : 0), keep = (b.mi || []).filter(i => i < n).length;
        for (const k of ['t', 'o', 'h', 'l', 'c', 'v']) if (Array.isArray(b[k])) b[k] = b[k].slice(0, n);
        b.m = b.m.map(s => s.slice(0, b.mi ? keep : Math.ceil(n / (b.ms || 1)))); if (b.mi) b.mi = b.mi.slice(0, keep);
      }
      body = JSON.stringify(j);
    }
    await route.fulfill({ contentType: 'application/json', body });
  });
  const url = process.env.SMOKE_URL || 'http://127.0.0.1:8000';
  const load = async () => {
    await p.goto(url, { waitUntil: 'networkidle' });
    if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
  };
  const host = p.locator('#chartFull .reel-chart');
  const read = () => host.evaluate(h => { const c = h._reelCtx, s = c.b._src || c.bundle, n = s.t.length, iso = t => Date.parse(t.replace(' ', 'T') + (t.length > 10 ? 'Z' : ''));
    return { n, pan: c.pan, win: c.win, lo: c.sc.lo, hi: c.sc.hi, first: s.t.indexOf(c.b.t[0]), last: iso(s.t[n - 1]), c: s.c[n - 1], start: c.b.t[0], end: s.t[n - 1] }; });
  const near = (a, b, m) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${m}: ${a} vs ${b}`);
  await load();
  const was = {};
  for (const tf of Object.keys(LATER)) {
    await openChart(p, 'TEST', tf);
    await p.locator('#chartFull [data-act="chart-view-save"]').click();
    was[tf] = await read();
  }
  cut = false;
  await load();
  for (const [tf, k] of Object.entries(LATER)) {
    await openChart(p, 'TEST', tf);
    const now = await read();
    assert.equal(now.n - was[tf].n, k, tf + ' has the later candles');
    assert.deepEqual([now.pan, now.win], [was[tf].pan, was[tf].win], tf + ' keeps its zoom and the newest candle its place');
    assert.equal(now.first - was[tf].first, k, tf + ' drops a candle for each new one');
    near(now.lo, was[tf].lo, tf + ' floor holds while price is inside'); near(now.hi, was[tf].hi, tf + ' top holds');
  }

  // Price has left the saved window: the newest close is back at its height.
  // And a copied frame, which holds dates only, moves on from when it was made.
  const D = was.D, prices = await p.evaluate(() => { const all = JSON.parse(localStorage.getItem('sp-views')), v = all['TEST|D'];
    for (const k of ['lo', 'hi', 'close']) v[k] /= 2;
    localStorage.setItem('sp-views', JSON.stringify(all)); return v; });
  await load();
  await openChart(p, 'TEST', 'D');
  let now = await read();
  near((now.c - now.lo) / (now.hi - now.lo), (prices.close - prices.lo) / (prices.hi - prices.lo), 'price that moved a lot is still in the frame, where it was');
  await p.evaluate(([start, end, at]) => {
    localStorage.setItem('sp-views', JSON.stringify({ 'TEST|D': { v: 3, start, end, from: 'GOLD', top: 0.2, bot: 0.2 } }));
    localStorage.setItem('sp-views-mod', JSON.stringify({ 'TEST|D': at }));
  }, [D.start, D.end, D.last + 3600e3]);
  await load();
  await openChart(p, 'TEST', 'D');
  now = await read();
  assert.equal(now.first - D.first, LATER.D, 'a copied frame moves too');
  assert.equal(now.pan, 0, 'with its newest candle where it was');
  // Copied from a chart whose market was shut: counted from ITS newest candle.
  await p.evaluate(([start, last]) => {
    const all = JSON.parse(localStorage.getItem('sp-views'));
    all['GOLD|D'] = { v: 2, start, last, slots: 100, lo: 1, hi: 2, pan: 0 };
    localStorage.setItem('sp-views', JSON.stringify(all));
    localStorage.setItem('sp-views-mod', JSON.stringify({ 'TEST|D': Date.now() }));
  }, [D.start, D.end]);
  await load();
  await openChart(p, 'TEST', 'D');
  assert.equal((await read()).first - D.first, LATER.D, 'a copy counts from the newest candle of the chart it came from');

  // Left open, moved by hand, and come back to after hours away: the frame again.
  const box = await host.boundingBox();
  await p.mouse.move(box.x + 120, box.y + 300); await p.mouse.down(); await p.mouse.move(box.x + 260, box.y + 300, { steps: 8 }); await p.mouse.up();
  await p.waitForFunction(() => document.querySelector('#chartFull .reel-chart')._reelCtx.pan > 0);
  await p.waitForTimeout(600);
  const away = ms => p.evaluate(ms => {
    const real = Date.now.bind(Date), flip = v => { Object.defineProperty(document, 'hidden', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
    flip(true); Date.now = () => real() + ms; flip(false); Date.now = real; delete document.hidden;
  }, ms);
  await away(60e3);
  assert.ok((await read()).pan > 0, 'a minute away changes nothing');
  await away(2 * 3600e3);
  assert.equal((await read()).pan, 0, 'back on the saved frame after hours away');
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS: a saved frame moves with the chart (Daily, 3H, 15m, copies, price, after hours away)');
};
if (require.main === module) (async () => {
  const browser = await require('playwright').chromium.launch();
  await module.exports(await browser.newPage());
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
