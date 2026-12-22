// 15m chart with live bars (user, 2026-12-22: no waiting for the hourly run):
// the fixture's 15m bundle has its last five bars taken off, as if the run
// were 75 minutes old, and /bars returns them. The chart must show every one,
// the newest as the forming bar that the live price moves, and go back to the
// published bars when /bars fails. Run from app_smoke.cjs with its browser.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');

module.exports = async (browser, shot) => {
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  const read = rel => {
    const file = path.join(dataDir, rel);
    const body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
    return body[0] === 0x1f && body[1] === 0x8b ? zlib.gunzipSync(body) : body;
  };
  const Q = 9e5, stamp = ms => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  for (const works of [true, false]) {
    const errors = [], context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    const cid = JSON.parse(read('chart/index.json')).chunks.TEST;
    const chunk = JSON.parse(read(`chart/15m/${cid}.json`)), b = chunk.data.TEST;
    const GONE = 5, nowQ = Math.floor(Date.now() / Q) * Q, n = b.t.length;
    b.t = b.t.map((_, i) => stamp(nowQ - (n - 1 - i) * Q));       // the newest bar is the open quarter hour
    const bars = b.t.map((t, i) => [Date.parse(t.replace(' ', 'T') + 'Z') / 1000, b.o[i] + 4, b.h[i] + 4, b.l[i] + 4, b.c[i] + 4]).slice(-96);
    const all = { t: [...b.t], c: [...b.c] };
    for (const k of ['t', 'o', 'h', 'l', 'c']) b[k] = b[k].slice(0, n - GONE);
    delete b.forming; delete b.mi; b.ms = 3;
    b.m = b.m.map(s => s.slice(0, Math.floor((n - GONE - 1) / 3) + 1));
    let live = null;
    await page.route('**/ma500/**', route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
      const body = rel === `chart/15m/${cid}.json` ? JSON.stringify(chunk)
        : rel === 'quotes.json' ? JSON.stringify({ q: { TEST: { p: all.c[n - 1], pc: all.c[n - 1], t: new Date(Date.now() - 36e5).toISOString(), y: 'TEST-Y', b: 0 } } })
        : read(rel);
      return route.fulfill({ contentType: 'application/json', body });
    });
    const cors = { 'access-control-allow-origin': '*' };
    await page.route('**/swingpulse-cron.xabilon18.workers.dev/**', route => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/bars') return works ? route.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ 'TEST-Y': bars }) })
        : route.fulfill({ status: 500, headers: cors, body: 'x' });
      return route.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(live == null ? {} : { 'TEST-Y': [live, Math.floor(Date.now() / 1000)] }) });
    });
    await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await openChart(page, 'TEST', '15m');
    const last = () => page.evaluate(() => {
      const c = document.querySelector('#chartFull .reel-chart')._reelCtx, x = c.b, k = x.t.length;
      return { t: x.t.slice(-6), c: x.c.slice(-6), pub: (c.bundle._base || c.bundle).t.length, k };
    });
    if (works) {
      await page.waitForFunction(t => document.querySelector('#chartFull .reel-chart')?._reelCtx?.b.t.at(-1) === t, all.t[n - 1], { timeout: 15000 });
      const got = await last();
      assert.deepEqual(got.t, all.t.slice(-6), 'every quarter hour since the run is on the chart');
      got.c.forEach((c, i) => assert.ok(Math.abs(c - all.c[n - 6 + i]) < 1e-6, 'on the published price level'));
      assert.equal(got.pub, n - GONE, 'the published bundle is untouched');
      if (shot) await page.screenshot({ path: shot });
    } else {
      await page.waitForTimeout(1500);
      assert.equal((await last()).t.at(-1), all.t[n - GONE - 1], 'no live bars: the chart is as published');
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS: 15m chart adds the bars since the hourly run, and keeps the published chart when they cannot be had');
};
