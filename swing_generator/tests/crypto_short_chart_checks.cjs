// Crypto bars (2m, 15m) and live prices (user, 2026-12-28: "Crypto have no
// data", then "fix the crypto live prices and 15m bars too"): asked of the
// exchange itself, then of the cron Worker's /hist. On a deployed page (live)
// BTCUSD and SOLUSDT must open with real bars: made-up answers cannot show an
// exchange refusing us or a policy blocking its host. Run from app_smoke.cjs.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');

// The opening view is 240 bars; a value on MA500 needs 500 behind it.
const FULL = len => {
  const b = document.querySelector('#chartFull .reel-chart')?._reelCtx?.b;
  if (!b || b.t.length < 240 || !(b.m?.[2]?.at(-1) > 0)) return false;
  const at = i => Date.parse(b.t.at(i).replace(' ', 'T') + 'Z') / 1000;
  return at(-1) - at(-2) <= 4 * len;
};

async function liveCheck(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage(), said = [];
  page.on('console', m => { if (/hist|Content Security|CORS/i.test(m.text())) said.push(m.text()); });
  await page.goto(process.env.SMOKE_URL, { waitUntil: 'networkidle' });
  if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
  for (const name of ['BTCUSD', 'SOLUSDT']) {
    await openChart(page, name, 'D');
    for (const tf of ['2m']) {
      let ok = false;
      for (let go = 0; go < 3 && !ok; go++) {            // an exchange may drop one request
        await page.evaluate(() => window.SP.setTimeframe('D'));
        await page.evaluate(x => window.SP.setTimeframe(x), tf);
        ok = await page.waitForFunction(FULL, { '2m': 120 }[tf], { timeout: 30000 }).then(() => true, () => false);
      }
      assert.ok(ok, `${name} ${tf}: no chart. ` + said.join(' | '));
      const held = await page.evaluate(() => { const b = document.querySelector('#chartFull .reel-chart')._reelCtx.bundle; return { n: b.t.length, from: b.t[0], ma: b.m[2].filter(v => v == null).length }; });
      console.log(`${name} ${tf}: ` + JSON.stringify(held));
      assert.ok(said.length || held.n >= 2160 && held.ma === 0, `${name} ${tf}: four days with MA500 all the way: ` + JSON.stringify(held));
    }
  }
  // The live prices and the 15m chart's bars, asked by the page itself.
  let got = {};
  for (let go = 0; go < 3 && !(got.prices === 2 && got.btc > 80 && got.sol > 80); go++) got = await page.evaluate(async () => {
    const m = window.SwingPulseModules.livePrices, ask = (...a) => fetch(...a);
    const bars = async s => { try { return m.parseHist(s, await Promise.all(m.exchangeUrls(s, '15m').map(async u => (await fetch(u)).json())), 900).length; } catch (e) { return String(e); } };
    const p = await m.exchangePrices(['COINBASE:BTCUSD', 'BINANCE:SOLUSDT'], ask, 10000);
    return { prices: Object.values(p).filter(v => Date.now() / 1000 - v[1] < 600).length, btc: await bars('COINBASE:BTCUSD'), sol: await bars('BINANCE:SOLUSDT') };
  });
  assert.ok(got.prices === 2 && got.btc > 80 && got.sol > 80, 'crypto prices and 15m bars: ' + JSON.stringify(got) + ' ' + said.join(' | '));
  await context.close();
  console.log('PASS: live 2m crypto charts' + (said.length ? ' (some through the relay: ' + said[0] + ')' : ', straight from the exchange'));
}

module.exports = async (browser, live) => {
  if (live) return liveCheck(browser);
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  const read = rel => {
    const file = path.join(dataDir, rel);
    const body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
    return body[0] === 0x1f && body[1] === 0x8b ? zlib.gunzipSync(body) : body;
  };
  const cors = { 'access-control-allow-origin': '*' };
  const price = t => 100 + Math.sin(t / 9000);
  const rowsOf = (sym, a, b, len) => {
    const out = [];
    for (let t = Math.ceil(a / len) * len; t <= b; t += len) {
      const p = price(t);
      out.push(sym === 'BINANCE' ? [t * 1000, String(p), String(p + 0.1), String(p - 0.1), String(p), '1'] : [t, p - 0.1, p + 0.1, p, p, 1]);
    }
    return sym === 'BINANCE' ? out : out.reverse();
  };
  // A currency index (user, 2026-12-30: the yuan index had no minute charts): from
  // its pairs, all asked for, on the level quotes.json gives; one pair missing
  // twice is no chart, never a wrong one; back again, it draws.
  for (const [tf, len] of [['2m', 120]]) {
    const errors = [], asked = [], context = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await context.newPage();
    let down = true;
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/ma500/**', route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
      return route.fulfill({ contentType: 'application/json', body: rel === 'quotes.json'
        ? JSON.stringify({ q: { TEST: { p: 100, pc: 100, t: new Date(Date.now() - 36e5).toISOString(), y: 'CCY_CNY', k: 700 } } }) : read(rel) });
    });
    await page.route('**/swingpulse-cron.xabilon18.workers.dev/**', route => {
      const u = new URL(route.request().url()), s = u.searchParams.get('s');
      if (u.pathname !== '/hist') return route.fulfill({ contentType: 'application/json', headers: cors, body: '{}' });
      asked.push(s); assert.equal(u.searchParams.get('i'), tf, 'their own ' + tf + ' bars');
      if (down && s === 'USDJPY=X') return route.fulfill({ status: 502, headers: cors, body: '{}' });
      const end = Math.floor(Date.now() / 1000 / len) * len, t = Array.from({ length: 2000 }, (_, i) => end - (1999 - i) * len).filter(x => x >= +u.searchParams.get('from'));
      const c = t.map(() => s === 'CNY=X' ? 7 : 1);        // so the index is 700 / 7 = 100
      return route.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ chart: { result: [{ timestamp: t, meta: {}, indicators: { quote: [{ open: c, high: c.map(v => v * 1.001), low: c.map(v => v * 0.999), close: c }] } }] } }) });
    });
    await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await openChart(page, 'TEST', 'D');
    await page.evaluate(x => window.SP.setTimeframe(x), tf);
    await page.waitForFunction(() => /No chart data/.test(document.querySelector('#chartFull').textContent), null, { timeout: 15000 });
    down = false;
    await page.evaluate(() => window.SP.setTimeframe('D'));
    await page.evaluate(x => window.SP.setTimeframe(x), tf);
    await page.waitForFunction(len => { const b = document.querySelector('#chartFull .reel-chart')?._reelCtx?.b; return b && b.t.length > 200 && (Date.parse(b.t.at(-1).replace(' ', 'T') + 'Z') - Date.parse(b.t.at(-2).replace(' ', 'T') + 'Z')) === len * 1000; }, len, { timeout: 15000 });
    const b = await page.evaluate(() => { const b = document.querySelector('#chartFull .reel-chart')._reelCtx.b; return { c: b.c.at(-2), o: b.o.at(-2), h: b.h.at(-2), l: b.l.at(-2) }; });
    assert.ok(Math.abs(b.c - 100) < 1e-6 && Math.abs(b.o - 100) < 1e-6 && b.h > 100.1 && b.l < 99.9 && b.h < 100.3, `yuan index ${tf}: ` + JSON.stringify(b));
    assert.deepEqual([...new Set(asked)].sort(), ['AUDUSD=X', 'CNY=X', 'EURUSD=X', 'GBPUSD=X', 'NZDUSD=X', 'USDCAD=X', 'USDCHF=X', 'USDJPY=X'], 'its eight pairs');
    assert.deepEqual(errors, []);
    await context.close();
  }
  // Capital.com: four days in several answers, then kept on the device (user, 2027-01-01:
  // "the chart should just be there"): after a reload it is drawn with every
  // answer held back, and the new bars follow. A day later only those are asked for.
  {
    const errors = [], asked = [], context = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await context.newPage();
    let hold = null, holdOld = null, newest = Math.floor(Date.now() / 120000) * 120 - 240;
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/ma500/**', route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
      return route.fulfill({ contentType: 'application/json', body: rel === 'quotes.json'
        ? JSON.stringify({ q: { TEST: { p: 100, pc: 100, t: new Date(Date.now() - 36e5).toISOString(), y: 'CAPITAL:GOLD' } } }) : read(rel) });
    });
    await page.route('**/swingpulse-cron.xabilon18.workers.dev/**', async route => {
      const u = new URL(route.request().url()), n = k => +u.searchParams.get(k);
      if (u.pathname !== '/hist') return route.fulfill({ contentType: 'application/json', headers: cors, body: '{}' });
      asked.push([n('from'), n('to')]);
      if (hold) await hold;
      if (holdOld && n('to')) await holdOld;
      const prices = [], side = v => ({ bid: v - 0.01, ask: v + 0.01 });
      for (let t = Math.ceil(n('from') / 60) * 60; t <= Math.min(n('to') || Infinity, newest + 60); t += 60) {
        const d = new Date(t * 1000); if (d.getUTCDay() % 6 === 0) continue;      // shut at the weekend
        prices.push({ snapshotTimeUTC: d.toISOString().slice(0, 19), openPrice: side(price(t)), highPrice: side(price(t) + 0.1), lowPrice: side(price(t) - 0.1), closePrice: side(price(t)) });
      }
      return route.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify([{ prices }]) }).catch(() => {});
    });
    const open = async () => {
      await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
      if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
      await openChart(page, 'TEST', 'D');
      await page.evaluate(() => window.SP.setTimeframe('2m'));
      await page.waitForFunction(() => document.querySelector('#chartFull .reel-chart')?._reelCtx?.bundle?.t.length > 600, null, { timeout: 15000 });
      return page.evaluate(() => { const b = document.querySelector('#chartFull .reel-chart')._reelCtx.bundle; return { n: b.t.length, from: b.t[0], cold: b.m[2].filter(v => v == null).length }; });
    };
    // Drawn on the first answer; the older days then come in under the same view.
    let freeOld; holdOld = new Promise(go => { freeOld = go; });
    const part = await open(), view = () => page.evaluate(() => { const c = document.querySelector('#chartFull .reel-chart')._reelCtx; return [c.win, c.pan, c.b.t[0]]; });
    assert.ok(part.cold > 0, 'the recent days, before the older ones have come: ' + JSON.stringify(part));
    const before = await view();
    freeOld(); holdOld = null;
    await page.waitForFunction(() => document.querySelector('#chartFull .reel-chart')._reelCtx.bundle.m[2][0] != null, null, { timeout: 15000 });
    assert.deepEqual(await view(), before, 'the view has not moved');
    const first = await page.evaluate(() => { const b = document.querySelector('#chartFull .reel-chart')._reelCtx.bundle; return { n: b.t.length, from: b.t[0], cold: b.m[2].filter(v => v == null).length }; });
    assert.ok(asked.length >= 2 && first.cold === 0, 'older days are asked for until MA500 covers all four: ' + JSON.stringify([asked.length, first]));
    await page.waitForFunction(async () => !!(await (await caches.open('sp-2m-bars')).keys()).length, null, { timeout: 5000 });
    let free; hold = new Promise(go => { free = go; });
    asked.length = 0; newest += 240;
    const again = await open();
    assert.equal(again.from, first.from, 'the same four days, drawn while the relay has not answered');
    for (let i = 0; i < 100 && !asked.length; i++) await page.waitForTimeout(100);
    assert.ok(asked.length && asked.every(([from, to]) => !to && from > newest - 86400 * 4), 'only the newer bars are asked for');
    free(); hold = null;
    const want = new Date(newest * 1000).toISOString().slice(0, 16).replace('T', ' ');
    if (new Date(newest * 1000).getUTCDay() % 6) await page.waitForFunction(t => document.querySelector('#chartFull .reel-chart')?._reelCtx?.b?.t.at(-1) >= t, want, { timeout: 15000 });
    // Kept a day ago: one answer, joined.
    await page.evaluate(async () => { const box = await caches.open('sp-2m-bars'), k = (await box.keys())[0], had = await (await box.match(k)).json();
      await box.put(k, new Response(JSON.stringify({ ...had, at: had.at - 864e5 }))); });
    asked.length = 0;
    const later = await open();
    assert.ok(asked.length && asked.every(([, to]) => !to) && later.cold === 0 && later.from === first.from, 'a day later the older days are not asked for again: ' + JSON.stringify([asked, later]));
    assert.deepEqual(errors, []);
    await context.close();
  }
  // Straight from each exchange, then with the exchange refusing.
  for (const [ex, tf, refuse] of [['COINBASE', '2m', false], ['BINANCE', '2m', false], ['BINANCE', '2m', true], ['COINBASE', '2m', true]]) {
    const len = { '2m': 120 }[tf], step = 60, errors = [], direct = [], relay = [], relayBars = [], relayLive = [];
    let quarter = 0;
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    const y = ex === 'COINBASE' ? 'COINBASE:BTCUSD' : 'BINANCE:SOLUSDT';
    await page.route('**/ma500/**', route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
      return route.fulfill({ contentType: 'application/json', body: rel === 'quotes.json'
        ? JSON.stringify({ q: { TEST: { p: 100, pc: 100, t: new Date(Date.now() - 36e5).toISOString(), y } } }) : read(rel) });
    });
    await page.route(/api\.exchange\.coinbase\.com|data-api\.binance\.vision/, route => {
      const u = new URL(route.request().url()), g = k => u.searchParams.get(k);
      if (/ticker/.test(u.pathname)) return route.fulfill(refuse ? { status: 429, headers: cors, body: '{}' } : { contentType: 'application/json', headers: cors,
        body: JSON.stringify(ex === 'BINANCE' ? [{ symbol: 'SOLUSDT', price: '101.25' }] : { price: '101.25', time: new Date().toISOString() }) });
      if (/granularity=900|interval=15m/.test(u.search)) {
        quarter++;
        if (refuse) return route.fulfill({ status: 429, headers: cors, body: '{}' });
        const now = Math.floor(Date.now() / 1000);
        return route.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(rowsOf(ex, now - 86400, now, 900)) });
      }
      direct.push(u.href);
      if (refuse) return route.fulfill({ status: 429, headers: cors, body: '{}' });
      const [a, b] = ex === 'BINANCE' ? [g('startTime') / 1000, g('endTime') / 1000] : [Date.parse(g('start')) / 1000, Date.parse(g('end')) / 1000];
      return route.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(rowsOf(ex, a, b, step)) });
    });
    await page.route('**/swingpulse-cron.xabilon18.workers.dev/**', route => {
      const u = new URL(route.request().url());
      if (u.pathname === '/bars') relayBars.push(u.search);
      if (u.pathname === '/live') relayLive.push(u.search);
      if (u.pathname !== '/hist') return route.fulfill({ contentType: 'application/json', headers: cors, body: '{}' });
      relay.push(u.search);
      const now = Math.floor(Date.now() / 1000);
      return route.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify([rowsOf(ex, now - 1500 * len, now, step)]) });
    });
    await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await openChart(page, 'TEST', 'D');
    await page.evaluate(x => window.SP.setTimeframe(x), tf);
    await page.waitForFunction(FULL, len, { timeout: 15000 });
    const ts = await page.evaluate(() => document.querySelector('#chartFull .reel-chart')._reelCtx.bundle.t.map(t => Date.parse(t.replace(' ', 'T') + 'Z') / 1000));
    assert.ok(ts.every((t, i) => !i || t - ts[i - 1] === len), `${ex} ${tf}: pages join with no gap`);
    // Four days: the newest and the three before it, whole (user, 2027-01-01).
    const sast = [...new Set(ts.map(t => Math.floor((t + 7200) / 86400)))];
    if (!refuse) assert.ok(sast.length >= 3 && sast.length <= 4 && (ts[0] + 7200) % 86400 === 0 && ts.length >= 2160, `${ex}: four days, got ${sast.length} from ${new Date(ts[0] * 1000).toISOString()}`);
    assert.ok(direct.length >= 3 && direct.every(u => ex === 'BINANCE' ? /symbol=SOLUSDT&interval=1m/.test(u) : /BTC-USD\/candles\?granularity=60&/.test(u)), direct[0]);
    assert.equal(relay.length > 0, refuse, `${ex} ${tf}: the relay is asked only when the exchange fails`);
    // The live price moves the open bar; refused, the relay is asked.
    if (!refuse) await page.waitForFunction(() => document.querySelector('#chartFull .reel-chart')?._reelCtx?.b?.c.at(-1) === 101.25, null, { timeout: 15000 });
    assert.equal(relayLive.length > 0, refuse, `${ex}: relay asked for the price`);
    await page.evaluate(() => window.SP.setTimeframe('15m'));
    for (let i = 0; i < 100 && !(quarter && (!refuse || relayBars.length)); i++) await page.waitForTimeout(100);
    assert.ok(quarter > 0, `${ex}: 15m bars asked of the exchange`);
    assert.equal(relayBars.length > 0, refuse, `${ex}: relay asked for the 15m bars`);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS: 15m bars, live prices, 2m crypto bars from Coinbase and Binance, the relay when they refuse');
};
