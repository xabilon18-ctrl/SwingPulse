// Live last candle on 3H and Daily (user, 2026-11-23: "price feed changes
// must happen on open chart", then "Do the smaller version, 1H and Daily";
// 2H since 1H was hidden, 2026-12-12: "keep the 2h active bar updated"; 3H
// since 2H was hidden, 2026-12-16).
// The fixture's bars are old, so each page here serves TEST's Daily bundle
// with its last bar re-dated, its 3H bundle with a forming bar for the
// current two hours, a quote, and a live relay whose price the test sets.
// Checks: today's open Daily bar and the forming hour follow the live price
// (close, high, MA end points), on the full-screen chart; a price off
// the candle's level changes nothing; yesterday's closed bar takes no live
// price, and today's bar opens from it when the run has not added it yet;
// a live bar has its dot. Run from app_smoke.cjs with its browser, on pages of its own.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');

module.exports = async browser => {
  const errors = [];
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - 864e5).toISOString().slice(0, 10);
  const hour = new Date(Math.floor(now.getTime() / 108e5) * 108e5);   // the 3H bar in progress
  const fmtHour = d => d.toISOString().slice(0, 13).replace('T', ' ') + ':00';
  const read = rel => {
    const file = path.join(dataDir, rel);
    let body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    return body;
  };

  // One page on Charts / Daily: TEST's last Daily bar dated `lastDay`.
  async function openPage(lastDay) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    // TEST's last Daily close, known before the page asks for its quote.
    const cid = JSON.parse(read('chart/index.json')).chunks.TEST;
    const db = JSON.parse(read(`chart/D/${cid}.json`)).data.TEST;
    const s = { page, context, dailyClose: db.c[db.c.length - 1], hourClose: null, live: null };
    await page.route('**/ma500/**', async route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
      if (rel === 'quotes.json')
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ q: { TEST: {
          p: s.dailyClose, pc: s.dailyClose, t: new Date(Date.now() - 600e3).toISOString(), y: 'TEST-Y' } } }) });
      let body = read(rel);
      if (/^chart\/(D|3D|3H)\/\d+\.json$/.test(rel)) {
        const chunk = JSON.parse(body), b = chunk.data && chunk.data.TEST;
        if (b) {
          const n = b.t.length;
          if (rel.startsWith('chart/D/')) {
            b.t[n - 1] = lastDay;
          } else if (rel.startsWith('chart/3D/')) {   // 2026-12-27: the days in progress
            const c = s.d3Close = b.c[n - 1];
            b.t[n - 1] = new Date(now.getTime() - 5 * 864e5).toISOString().slice(0, 10);
            b.forming = { t: today, closes_at: new Date(Date.parse(today) + 3 * 864e5).toISOString().replace('.000', ''),
              o: c, h: c, l: c, c, m: b.m.map(x => x[x.length - 1]), asof: today, live: true };
          } else {
            s.hourClose = b.c[n - 1];
            b.forming = { t: fmtHour(hour), closes_at: new Date(hour.getTime() + 108e5).toISOString().replace('.000', ''),
              o: s.hourClose, h: s.hourClose, l: s.hourClose, c: s.hourClose, m: b.m.map(x => x[x.length - 1]) };
          }
        }
        body = JSON.stringify(chunk);
      }
      await route.fulfill({ contentType: 'application/json', body });
    });
    await page.route('**/swingpulse-cron.xabilon18.workers.dev/live**', route => route.fulfill({
      contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(s.live == null ? {} : { 'TEST-Y': [s.live, Math.floor(Date.now() / 1000)] }) }));
    await page.clock.install();
    await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await openChart(page, 'TEST', 'D');
    return s;
  }
  const lastBar = (page, sel = '#chartFull .reel-chart') => page.evaluate(sel => {
    const ctx = document.querySelector(sel)?._reelCtx, b = ctx && ctx.b;
    if (!b) return null;
    const n = b.t.length, pub = ctx.bundle && (ctx.bundle._base || ctx.bundle);
    return { t: b.t[n - 1], c: b.c[n - 1], h: b.h[n - 1], p: b.p, m: b.m.map(x => x[x.length - 1]),
      base: pub ? pub.c[pub.c.length - 1] : null };
  }, sel);
  const waitClose = (page, v, sel = '#chartFull .reel-chart') => page.waitForFunction(([v, sel]) => {
    const b = document.querySelector(sel)?._reelCtx?.b;
    return b && Math.abs(b.c[b.c.length - 1] - v) < 1e-9;
  }, [v, sel], { timeout: 10000 });
  const poll = page => page.clock.fastForward(31000);   // the 30s live clock

  // DAILY, today's bar open: it follows the live price.
  let s = await openPage(today);
  const c0 = s.dailyClose, up = +(c0 * 1.03).toFixed(4);
  const before = await lastBar(s.page);
  s.live = up;
  await poll(s.page);
  await waitClose(s.page, up);
  const after = await lastBar(s.page);
  assert.equal(after.t, today, 'the last Daily bar is today');
  assert.equal(after.h, Math.max(before.h, up), 'its high widens to the live price');
  after.p.forEach((per, i) => assert.ok(Math.abs(after.m[i] - (before.m[i] + (up - c0) / per)) < 1e-6,
    `MA${per} end point follows: ${after.m[i]} vs ${before.m[i]}`));
  assert.equal(after.base, c0, 'the published bundle is untouched');
  // A live bar carries the dot on its close (user, 2026-11-27, A + G).
  assert.equal(await s.page.locator('#chartFull .reel-live-mark .reel-live-halo').count() > 0, true, 'the live bar has its pulse');
  // Pulse only (user, 2026-11-29: "remove the dot and leave the pulse").
  assert.equal(await s.page.locator('#chartFull .reel-live-mark circle:not(.reel-live-halo)').count(), 0, '…and no dot in its middle');
  // A price off the level (+60%) is not used: back to the published close.
  s.live = +(c0 * 1.6).toFixed(4);
  await poll(s.page);
  await waitClose(s.page, c0);
  assert.equal(await s.page.locator('#chartFull .reel-live-mark').count(), 0, 'a bar not following the price has no dot');
  // Closed and opened again, it is still on the live price.
  await s.page.locator('[data-act="chart-full-close"]').click();
  const down = +(c0 * 0.98).toFixed(4);
  s.live = down;
  await openChart(s.page, 'TEST');
  await poll(s.page);
  await waitClose(s.page, down, '#chartFull .reel-chart');
  assert.equal((await lastBar(s.page, '#chartFull .reel-chart')).t, today);

  // 3D: the days in progress follow it too (user, 2026-12-27).
  await s.page.evaluate(tf => window.SP.setTimeframe(tf), '3D');
  await s.page.waitForFunction(() => {
    const b = document.querySelector('#chartFull .reel-chart')?._reelCtx?.b, f = b && (b._src || b).forming;
    return f && f.live && document.body.dataset.tf === '3D' && b.t[b.t.length - 1] === f.t;
  }, null, { timeout: 60000 });
  const d3 = +(s.d3Close * 1.02).toFixed(4);
  s.live = d3;
  await poll(s.page);
  await waitClose(s.page, d3);
  const b3 = await lastBar(s.page);
  assert.deepEqual([b3.t, b3.h, b3.base], [today, d3, s.d3Close], 'the 3D candle in progress is last and follows; the closed ones do not');
  assert.equal(await s.page.locator('#chartFull .reel-live-mark').count() > 0, true, 'the 3D candle has its pulse');

  // 3H: the forming bar follows the live price.
  await s.page.evaluate(tf => window.SP.setTimeframe(tf), '3H');
  await s.page.waitForFunction(() => {
    const b = document.querySelector('#chartFull .reel-chart')?._reelCtx?.b;
    // The forming hour is on the whole bundle; ctx.b is the window on screen
    // (reelSlice), which keeps only the bars. The 3H opening view is last
    // month plus this one, so early in a month it is shorter than the
    // fixture's history and ctx.b is a slice without `forming` (2026-12-01:
    // this wait timed out on the 1st while the chart showed the hour).
    const f = b && (b._src || b).forming;
    return f && b.t[b.t.length - 1] === f.t;
  }, null, { timeout: 60000 });
  const h1 = +(s.hourClose * 1.01).toFixed(4);
  s.live = h1;
  await poll(s.page);
  await waitClose(s.page, h1);
  const hb = await lastBar(s.page);
  assert.equal(hb.t, fmtHour(hour), 'the forming 3H bar is the last candle');
  assert.equal(hb.h, h1, 'its high widens to the live price');
  // ...with the dot, and no time-left box under the price tag (removed 2026-11-27).
  assert.equal(await s.page.locator('#chartFull .reel-live-mark').count() > 0, true, 'the forming 3H bar has its dot');
  assert.equal(await s.page.locator('#chartFull .reel-live-left, #chartFull [data-live-left]').count(), 0, 'no countdown under the price tag');
  await s.context.close();

  // DAILY, the last bar is yesterday's (closed) and the run has not added
  // today's yet: yesterday keeps its close, and today's bar opens at it and
  // follows the live price (2026-11-27, the gap after the UTC day turns).
  s = await openPage(yesterday);
  const nextUp = +(s.dailyClose * 1.03).toFixed(4);
  s.live = nextUp;
  await poll(s.page);
  await waitClose(s.page, nextUp);
  const opened = await lastBar(s.page);
  assert.equal(opened.t, today, 'today\'s bar is started from the live price');
  assert.equal(opened.base, s.dailyClose, 'the published bundle is untouched');
  const prior = await s.page.evaluate(() => { const b = document.querySelector('#chartFull .reel-chart')._reelCtx.b, n = b.t.length;
    return { t: b.t[n - 2], c: b.c[n - 2], o: b.o[n - 1] }; });
  assert.deepEqual(prior, { t: yesterday, c: s.dailyClose, o: s.dailyClose }, 'a closed Daily bar keeps its close; the new one opens at it');
  await s.context.close();
  assert.deepEqual(errors, []);
};
