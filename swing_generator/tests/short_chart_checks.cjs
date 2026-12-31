// 1m and 2m charts (user, 2026-12-28, back 2026-12-31): charts only, their bars from the cron
// Worker's /hist. Opened from Yahoo-shaped bars on the app's level with exact
// MAs; a new bar arrives on the next poll; a failure says so and a second
// opening asks again. Run from app_smoke.cjs with its browser.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');
const clockJump = require('./clock_jump.cjs');

module.exports = async browser => {
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  const read = rel => {
    const file = path.join(dataDir, rel);
    const body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
    return body[0] === 0x1f && body[1] === 0x8b ? zlib.gunzipSync(body) : body;
  };
  const stamp = s => new Date(s * 1000).toISOString().slice(0, 16).replace('T', ' ');
  for (const [tf, len, ccy] of [['1m', 60, true], ['1m', 60, false], ['2m', 120, true], ['2m', 120, false]]) {
    const errors = [], context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    const B = 4, now = Math.floor(Date.now() / 1000 / len) * len, N = 1500;
    const close = t => 100 + Math.sin(t / len / 40) * 2 + B;    // the feed trades 4 above the app's level
    let newest = now - len, down = true;
    const asked = [];
    await page.route('**/ma500/**', route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
      if (ccy && rel === 'signals.json') {
        const j = JSON.parse(read(rel));
        for (const r of j.data || []) if (r.instrument_name === 'TEST') Object.assign(r, { group: 'Currency', sector: 'Currency', asset_class: 'Currency' });
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(j) });
      }
      if (/^chart\/(D\/)?\d+\.json$/.test(rel)) {   // the Daily chart up to today's bar
        const j = JSON.parse(read(rel)), b = j.data && j.data.TEST;
        if (b) { const by = Math.floor(Date.now() / 864e5) * 864e5 - Date.parse(b.t.at(-1));
          b.t = b.t.map(t => new Date(Date.parse(t) + by).toISOString().slice(0, 10)); delete b.forming; }
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(j) });
      }
      return route.fulfill({ contentType: 'application/json', body: rel === 'quotes.json'
        ? JSON.stringify({ q: { TEST: { p: 100, pc: 100, t: new Date(Date.now() - 36e5).toISOString(), y: 'TEST-Y', b: B } } }) : read(rel) });
    });
    await page.route('**/swingpulse-cron.xabilon18.workers.dev/**', route => {
      const u = new URL(route.request().url()), headers = { 'access-control-allow-origin': '*' };
      if (u.pathname !== '/hist') return route.fulfill({ contentType: 'application/json', headers, body: '{}' });
      asked.push(u.search);
      if (down) return route.fulfill({ status: 502, headers, body: '{}' });
      const from = +u.searchParams.get('from') || newest - (N - 1) * len, t = [];
      for (let x = from; x <= newest; x += len) t.push(x);
      const c = t.map(close);
      return route.fulfill({ contentType: 'application/json', headers, body: JSON.stringify({ chart: { result: [{ timestamp: t, meta: {},
        indicators: { quote: [{ open: c, high: c.map(v => v + 0.1), low: c.map(v => v - 0.1), close: c }] } }] } }) });
    });
    // 2m has no switches saved: it takes 1m's, once (user, 2026-12-30).
    // A Yearly ladder saved before 1m existed: 10% lines at 90 and 120, the
    // chart (98 to 102) inside one gap so its split lines are never too close.
    await page.addInitScript(() => localStorage.setItem('sp-overlay', JSON.stringify({ v: 2, set: 'std', layers: {}, htf: { '1m': { D: true, W: true, M: true } } })));
    await page.addInitScript(() => localStorage.setItem('sp-channels', JSON.stringify({ TEST: { Y: [{ kind: 'ladder', p1: 90, p4: 180, strokeWeight: 2 }] } })));
    await page.clock.install();
    await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await openChart(page, 'TEST', 'D');
    const go = to => page.evaluate(x => window.SP.setTimeframe(x), to);
    await go(tf);
    await page.waitForFunction(() => /No chart data/.test(document.querySelector('#chartFull').textContent), null, { timeout: 15000 });
    down = false;
    await go('D'); await go(tf);                                   // asks again
    const last = () => page.evaluate(() => { const b = document.querySelector('#chartFull .reel-chart')?._reelCtx?.b;
      return b && { t: b.t.at(-1), c: b.c.at(-1), p: b.p, m: b.m.map(s => s.at(-1)), n: b.t.length }; });
    const waitBar = t => page.waitForFunction(x => document.querySelector('#chartFull .reel-chart')?._reelCtx?.b?.t.at(-1) === x, t, { timeout: 15000 });
    await waitBar(stamp(newest));
    const mean = per => { let s = 0; for (let i = 0; i < per; i++) s += close(newest - i * len) - B; return s / per; };
    let got = await last();
    assert.ok(Math.abs(got.c - (close(newest) - B)) < 1e-6, "on the app's price level");
    assert.deepEqual(got.p, [50, 250, 500]);
    got.p.forEach((per, i) => assert.ok(Math.abs(got.m[i] - mean(per)) < 1e-6, `MA${per}: ${got.m[i]} vs ${mean(per)}`));
    // Its 10% gaps: in 96, on a currency 108 (user, 2026-12-30).
    // Counted from the price between two neighbouring lines: how many fit on
    // screen depends on the time of day the wave above is caught at.
    const parts = await page.evaluate(() => { const sc = document.querySelector('#chartFull .reel-chart')._reelCtx.sc;
      const p = [...document.querySelectorAll('#chartFull .reel-draw .reel-ladder-sub')].map(e => sc.inv(+e.getAttribute('y1'))).sort((a, b) => a - b);
      return { lines: p.length, n: p.length > 2 ? 30 / ((p.at(-1) - p[0]) / (p.length - 1)) : 0 }; });
    const want = ccy ? 108 : 96;
    assert.ok(Math.abs(parts.n - want) < 0.5, `${tf}${ccy ? ' currency' : ''}: ${want} parts, got ` + JSON.stringify(parts));
    // Each label is its own line's: two decimals under a 0.25% step (3.96, not 4), else one, as on 15m.
    {
      const said = await page.evaluate(() => [...document.querySelectorAll('#chartFull .reel-draw .reel-ladder-sublbl')].map(e => parseFloat(e.textContent)));
      assert.ok(said.length > 2 && said.every(v => { const k = v / (10 / want); return Math.abs(k - Math.round(k)) * 10 / want < (10 / want < 0.25 ? 0.0051 : 0.051); }), 'labels: ' + said.join(' '));
    }
    // The Daily overlay MAs cross a window that holds no daily close (user,
    // 2026-12-29: "hardly loading"): every one runs from edge to edge.
    const daily = await page.evaluate(() => { const h = document.querySelector('#chartFull .reel-chart'), L = h._reelCtx.L;
      const g = [...h.querySelectorAll('.reel-ov')].find(x => /--ov-oD-ma/.test(x.getAttribute('style')));
      return { L: [L.x0, L.x1], lines: [...(g ? g.querySelectorAll('.reel-overlay-ma') : [])].map(e => e.getAttribute('points').split(' ').map(q => +q.split(',')[0])) }; });
    const xs = daily.lines.flat();
    assert.ok(daily.lines.length && Math.min(...xs) <= daily.L[0] && Math.max(...xs) >= daily.L[1] - 40, tf + ' Daily overlay MAs drawn: ' + JSON.stringify(daily));
    // Those past the top or bottom are named there: one a timeframe each way,
    // the nearest, at the price its line has now (user, 2026-12-29).
    const edge = await page.evaluate(() => { const h = document.querySelector('#chartFull .reel-chart'), { sc, L, b, bw } = h._reelCtx;
      const x = Math.min(L.x1, L.x0 + b.c.length * bw) - 0.01, at = {};
      for (const g of h.querySelectorAll('.reel-ov')) { const tag = /--ov-o(\w)-ma/.exec(g.getAttribute('style'))[1];
        for (const e of g.querySelectorAll('.reel-overlay-ma')) { const q = e.getAttribute('points').split(' ').map(s => s.split(',').map(Number));
          for (let i = 1; i < q.length; i++) if (q[i - 1][0] <= x && q[i][0] >= x) (at[tag] = at[tag] || []).push(sc.inv(q[i - 1][1] + (q[i][1] - q[i - 1][1]) * (x - q[i - 1][0]) / (q[i][0] - q[i - 1][0]))); } }
      const want = Object.entries(at).flatMap(([t, vs]) => [[Math.min(...vs.filter(v => v > sc.hi)), '↑'], [Math.max(...vs.filter(v => v < sc.lo)), '↓']].filter(([v]) => isFinite(v)).map(([v, a]) => [t, v, a]));
      const T = [...h.querySelectorAll('.reel-ov-edge')], ys = T.map(e => +e.getAttribute('y')).sort((p, q) => p - q);
      return { want, got: T.map(e => { const m = /^(\w)\d+ ([\d,.]+) (.)$/.exec(e.textContent); return [m[1], +m[2].replace(/,/g, ''), m[3]]; }), gap: Math.min(...ys.slice(1).map((y, i) => y - ys[i])), ys, plot: [L.py0, L.py1], inside: ys.every(y => y > L.py0 && y < L.py1) }; });
    assert.ok(edge.got.length && edge.got.length === edge.want.length && edge.inside && edge.gap >= 30
      && edge.want.every(([t, v, a]) => edge.got.some(g => g[0] === t && g[2] === a && Math.abs(g[1] - v) < v * 0.002)), tf + ' edge labels: ' + JSON.stringify(edge));
    // Zoomed far out in price, every line is still drawn (user, 2026-12-29).
    const box = await page.locator('#chartFull .reel-chart').boundingBox();
    const ax = box.x + box.width - 8, spanNow = () => page.evaluate(() => { const sc = document.querySelector('#chartFull .reel-chart')._reelCtx.sc; return sc.hi - sc.lo; });
    for (let i = 0; i < 12 && await spanNow() < 140; i++) {
      await page.mouse.move(ax, box.y + box.height * .35); await page.mouse.down();
      await page.mouse.move(ax, box.y + box.height * .7, { steps: 6 }); await page.mouse.up();
    }
    const far = await page.evaluate(() => { const sc = document.querySelector('#chartFull .reel-chart')._reelCtx.sc;
      const y = [...document.querySelectorAll('#chartFull .reel-draw .reel-ladder-sub')].map(e => sc.y(sc.inv(+e.getAttribute('y1'))));
      const p = y.map(v => sc.inv(v)).filter(v => v > 90.01 && v < 119.99);
      return { gap: Math.abs(sc.y(90) - sc.y(120)), inGap: p.length, whole: sc.lo < 90 && sc.hi > 120 }; });
    assert.ok(far.whole && far.gap / want < 14, 'zoomed out past the crowding limit: ' + JSON.stringify(far));
    assert.equal(far.inGap, want - 1, tf + ' keeps every line: ' + JSON.stringify(far));
    newest = now;                                                  // a bar later
    const before = asked.length;
    await clockJump(page, 61000);
    // Got stuck here once on CI (2026-12-29, cause not found): say what was asked for.
    await waitBar(stamp(newest)).catch(async e => {
      const at = await page.evaluate(() => { const h = document.querySelector('#chartFull .reel-chart'), c = h?._reelCtx;
        return { now: new Date().toISOString(), busy: h?._reelBusy?.(), shown: c?.b?.t.at(-1), bundle: c?.bundle?.t.at(-1), hidden: document.hidden }; });
      console.log('NO NEW BAR ' + JSON.stringify({ tf, ccy, want: stamp(newest), asks: asked.slice(before), errors, ...at }));
      throw e;
    });
    got = await last();
    got.p.forEach((per, i) => assert.ok(Math.abs(got.m[i] - mean(per)) < 1e-6, `MA${per} after the new bar`));
    assert.match(asked.at(-1), /&from=\d+$/, 'a refresh asks only for the newest bars');
    // Scrolled back past the first bar the overlay stays, and starts on that bar
    // (user, 2026-12-31: "the overlay disappears").
    for (let i = 0; i < 40 && await page.evaluate(() => document.querySelector('#chartFull .reel-chart')._reelCtx.b._from >= 0); i++) {
      await page.mouse.move(box.x + 30, box.y + box.height * .45); await page.mouse.down();
      await page.mouse.move(box.x + box.width - 60, box.y + box.height * .45, { steps: 4 }); await page.mouse.up();
    }
    const back = await page.evaluate(() => { const h = document.querySelector('#chartFull .reel-chart'), { L, b, bw } = h._reelCtx;
      return { from: b._from, first: L.x0 - b._from * bw, starts: [...h.querySelectorAll('.reel-overlay-ma')].map(e => +e.getAttribute('points').split(',')[0]) }; });
    assert.ok(back.from < 0 && back.starts.length && Math.abs(Math.min(...back.starts) - back.first) < 1, tf + ' overlay at the first bar: ' + JSON.stringify(back));
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS: 1m and 2m charts from /hist: level, MAs, new bars, and a retry after a failure');
};
