// Crypto bars (1m, 2m, 15m) and live prices (user, 2026-12-28: "Crypto have no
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
    for (const tf of ['2m', '1m']) {
      let ok = false;
      for (let go = 0; go < 3 && !ok; go++) {            // an exchange may drop one request
        await page.evaluate(() => window.SP.setTimeframe('D'));
        await page.evaluate(x => window.SP.setTimeframe(x), tf);
        ok = await page.waitForFunction(FULL, { '1m': 60, '2m': 120 }[tf], { timeout: 30000 }).then(() => true, () => false);
      }
      assert.ok(ok, `${name} ${tf}: no chart. ` + said.join(' | '));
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
  console.log('PASS: live 1m and 2m crypto charts' + (said.length ? ' (some through the relay: ' + said[0] + ')' : ', straight from the exchange'));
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
  for (const [tf, len] of [['1m', 60], ['2m', 120]]) {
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
  // Straight from each exchange, then with the exchange refusing.
  for (const [ex, tf, refuse] of [['COINBASE', '1m', false], ['BINANCE', '1m', false], ['COINBASE', '2m', false], ['BINANCE', '2m', true], ['COINBASE', '1m', true]]) {
    const len = { '1m': 60, '2m': 120 }[tf], step = 60, errors = [], direct = [], relay = [], relayBars = [], relayLive = [];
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
    const ts = await page.evaluate(() => document.querySelector('#chartFull .reel-chart')._reelCtx.b.t.slice(0, -1).map(t => Date.parse(t.replace(' ', 'T') + 'Z') / 1000));
    assert.ok(ts.every((t, i) => !i || t - ts[i - 1] === len), `${ex} ${tf}: pages join with no gap`);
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
  console.log('PASS: 15m bars, live prices, 1m and 2m crypto bars from Coinbase and Binance, the relay when they refuse');
};
