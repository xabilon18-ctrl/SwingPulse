// The live-price Worker (cron-worker /live), offline: crypto symbols go to the
// exchange their chart reads, everything else to Yahoo as before (2026-10-19).
import assert from 'node:assert/strict';
import worker from '../webapp/cron-worker/src/index.js';

const seen = [];
globalThis.fetch = async url => {
  url = String(url);
  seen.push(url);
  const json = body => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  if (url.startsWith('https://data-api.binance.vision/api/v3/ticker/price'))
    return json([{ symbol: 'XRPUSDT', price: '1.3083' }, { symbol: 'POLUSDT', price: '0.21' }, { symbol: 'OTHER', price: '9' }]);
  if (url === 'https://api.exchange.coinbase.com/products/BTC-USD/ticker')
    return json({ price: '82305.83', time: '2026-10-19T10:00:00.000Z' });
  if (url.startsWith('https://query1.finance.yahoo.com/v8/finance/spark'))
    return json({ AAPL: { timestamp: [1792400000], close: [255.5] } });
  return new Response('not found', { status: 404 });
};

const res = await worker.fetch(new Request('https://w/live?s=BINANCE:XRPUSDT,BINANCE:POLUSDT,BINANCE:GONEUSDT,COINBASE:BTCUSD,AAPL'));
const out = await res.json();
assert.deepEqual(Object.keys(out).sort(), ['AAPL', 'BINANCE:POLUSDT', 'BINANCE:XRPUSDT', 'COINBASE:BTCUSD']);
assert.equal(out['BINANCE:XRPUSDT'][0], 1.3083);
assert.ok(Math.abs(out['BINANCE:XRPUSDT'][1] - Date.now() / 1000) < 5, 'Binance price is stamped now');
assert.deepEqual(out['COINBASE:BTCUSD'], [82305.83, Date.parse('2026-10-19T10:00:00Z') / 1000]);
assert.deepEqual(out.AAPL, [255.5, 1792400000]);
// One Binance request for all its pairs (a delisted one cannot fail the rest),
// and no crypto symbol is ever sent to Yahoo.
assert.equal(seen.filter(u => u.includes('binance')).length, 1);
assert.ok(seen.filter(u => u.includes('yahoo')).every(u => !u.includes('BINANCE') && !u.includes('COINBASE')));
console.log('PASS: live prices — Binance and Coinbase pairs from their exchanges, the rest from Yahoo');

// /bars (2026-12-22): 15-minute bars for the 15m chart on screen.
const T = 1792396800;   // a quarter hour
globalThis.fetch = async url => {
  url = String(url);
  const json = body => new Response(JSON.stringify(body));
  if (url.includes('/v8/finance/chart/AAPL')) return json({ chart: { result: [{
    timestamp: [T, T + 300, T + 600, T + 900, T + 1200],
    meta: { currentTradingPeriod: { regular: { start: T + 1200 - 23400 + 86400, end: T + 1200 + 86400 } } },
    indicators: { quote: [{ open: [10, 11, null, 13, 99], high: [12, 14, null, 15, 99], low: [9, 10, null, 12, 99], close: [11, 12, null, 14, 99] }] } }] } });
  if (url.includes('klines?symbol=XRPUSDT&interval=15m')) return json([[T * 1000, '1', '3', '0.5', '2', '7']]);
  if (url.includes('/BTC-USD/candles?granularity=900')) return json([[T + 900, 4, 8, 5, 6, 1], [T, 1, 5, 2, 3, 1]]);
  return new Response('no', { status: 404 });
};
const bars = await (await worker.fetch(new Request('https://w/bars?s=AAPL,GONE,BINANCE:XRPUSDT,COINBASE:BTCUSD,CAPITAL:SG25'))).json();
assert.deepEqual(bars, {
  AAPL: [[T, 10, 14, 9, 12], [T + 900, 13, 15, 12, 14]],   // the empty row and the closing print are left out
  'BINANCE:XRPUSDT': [[T, 1, 3, 0.5, 2]],
  'COINBASE:BTCUSD': [[T, 2, 5, 1, 3], [T + 900, 5, 8, 4, 6]],
});
console.log('PASS: /bars — 15-minute bars from Yahoo, Binance and Coinbase; a failed symbol is left out');

// /hist (2026-12-28): one 2m or 5m chart's bars, the source's answer passed on.
const asked = [];
globalThis.fetch = async url => { asked.push(String(url)); return String(url).includes('GONE') ? new Response('x', { status: 404 }) : new Response('[[1]]'); };
const hist = q => worker.fetch(new Request('https://w/hist?' + q));
assert.equal(await (await hist('s=AAPL&i=2m')).text(), '[[1]]', 'Yahoo passes through as it is');
assert.match(asked[0], /chart\/AAPL\?interval=2m&period1=\d+/);
assert.ok(+asked[0].match(/period2=(\d+)/)[1] - +asked[0].match(/period1=(\d+)/)[1] < 15 * 86400, 'two weeks');
asked.length = 0;
assert.equal(await (await hist('s=BINANCE:XRPUSDT&i=2m')).text(), '[[[1]],[[1]],[[1]]]', 'three pages of an exchange, joined');
asked.length = 0;
await hist('s=COINBASE:BTCUSD&i=5m&from=' + (Math.floor(Date.now() / 1000) - 3600));
assert.equal(asked.length, 1, 'a refresh is one page');
assert.match(asked[0], /BTC-USD\/candles\?granularity=300/);
asked.length = 0;
await hist('s=AAPL&i=2m');
assert.match(asked[0], /chart\/AAPL\?interval=2m&/, "Yahoo's own 2m bars");
asked.length = 0;
await hist('s=BINANCE:XRPUSDT&i=2m'); await hist('s=COINBASE:BTCUSD&i=2m');
assert.ok(asked.length === 9 && asked.every(u => /interval=1m&|granularity=60&/.test(u)), 'an exchange has no 2m: its 1m bars');
asked.length = 0;
await hist('s=AAPL&i=10m'); await hist('s=BINANCE:XRPUSDT&i=10m'); await hist('s=COINBASE:BTCUSD&i=10m');
assert.ok(asked.length === 10 && asked.every(u => /interval=5m&|granularity=300&/.test(u)), 'nobody has 10m: 5m bars');
assert.ok(+asked[0].match(/period2=(\d+)/)[1] - +asked[0].match(/period1=(\d+)/)[1] < 60 * 86400, "inside Yahoo's 60 days of 5m");
const gone = await hist('s=GONE&i=5m');
assert.equal(gone.status, 502);
assert.deepEqual(await gone.json(), { error: 'source answered 404' }, "the source's status is passed on");
globalThis.fetch = async () => { throw new Error('inner detail'); };
assert.deepEqual(await (await hist('s=AAPL&i=5m')).json(), { error: 'source unreachable' }, 'no error text is passed on');
for (const bad of ['s=AAPL&i=1d', 's=AAPL&i=1m', 's=a/b&i=2m', 's=CAPITAL:AAPL&i=2m', 's=CAPITAL:GOLD%2F..&i=2m', 's=BINANCE:X%26a=1&i=2m', 'i=2m']) assert.equal((await hist(bad)).status, 400, bad);
console.log('PASS: /hist — 2m and 5m bars from Yahoo, Binance and Coinbase; anything else is refused');

// CAPITAL.COM (2026-12-31): one login, one price request for all, read only, the listed epics only.
const env = { CAPITAL_API_KEY: 'k-123', CAPITAL_API_PASSWORD: 'p-456', CAPITAL_IDENTIFIER: 'me@example.com' };
const calls = [], logged = [], logErr = console.error;
console.error = (...a) => logged.push(a.join(' '));
let expired = false, refuse = false, busy = false;
const side = v => ({ bid: v - 1, ask: v + 1 });
const candle = t => ({ snapshotTimeUTC: new Date(t * 1000).toISOString().slice(0, 19), openPrice: side(10), highPrice: side(14), lowPrice: side(8), closePrice: side(12) });
globalThis.fetch = async (url, o = {}) => {
  url = String(url); calls.push([o.method || 'GET', url]);
  if (refuse) return new Response('{"errorCode":"p-456"}', { status: 401 });
  if (url.endsWith('/session')) return new Response('{"timezoneOffset":2}', { headers: { CST: 'c', 'X-SECURITY-TOKEN': 't' } });
  assert.equal(o.headers.CST, 'c');
  if (expired) { expired = false; return new Response('{}', { status: 401 }); }
  if (busy) { busy = false; return new Response('{}', { status: 429 }); }
  if (url.includes('/markets?')) return new Response(JSON.stringify({ marketDetails: [
    { instrument: { epic: 'GOLD' }, snapshot: { bid: 3572, offer: 3573, updateTime: '2026-12-31T07:20:00.123' } },
    { instrument: { epic: 'USCOTTON' }, snapshot: { bid: 0.8476, offer: 0.8478, updateTime: '2026-12-31T07:20:00' } },
    { instrument: { epic: 'OIL_CRUDE' }, snapshot: { bid: 79, offer: 79.02, updateTime: '2026-12-31T07:20:00' } },
    { instrument: { epic: 'CORN' }, snapshot: { bid: null, offer: null } }] }));
  if (/from=.*T/.test(url) && calls.filter(c => c[1].includes('from=')).length === 2) return new Response('{}', { status: 404 });
  return new Response(JSON.stringify({ prices: [candle(T)] }));
};
const ask = async (path, e = env) => { const r = await worker.fetch(new Request('https://w' + path), e); return [r.status, await r.json()]; };
assert.deepEqual(await ask('/live?s=CAPITAL:GOLD', {}), [200, {}], 'without the secrets: left out');
assert.equal(calls.length, 0);
const at = Math.min(Date.parse('2026-12-31T05:20:00Z') / 1000, Math.floor(Date.now() / 1000));   // the account's clock is two hours ahead
assert.deepEqual((await ask('/live?s=CAPITAL:GOLD,CAPITAL:USCOTTON,CAPITAL:OIL_CRUDE,CAPITAL:CORN,CAPITAL:AAPL'))[1], { 'CAPITAL:GOLD': [3572.5, at], 'CAPITAL:USCOTTON': [84.77, at], 'CAPITAL:OIL_CRUDE': [79.01, at] });
await ask('/live?s=CAPITAL:GOLD');
assert.deepEqual(calls.map(c => c[0]), ['POST', 'GET'], 'one login, and the prices are kept ten seconds');
expired = true;
assert.deepEqual((await ask('/bars?s=CAPITAL:GOLD,CAPITAL:USCOTTON'))[1]['CAPITAL:USCOTTON'], [[T, 1000, 1400, 800, 1200]], 'a lapsed session logs in again; cotton in cents');
busy = true;
assert.equal((await ask('/bars?s=CAPITAL:OIL_BRENT'))[1]['CAPITAL:OIL_BRENT'].length, 1, 'refused for asking too fast: asked again');
calls.length = 0;
const [ok, pages] = await ask('/hist?s=CAPITAL:GOLD&i=2m');
assert.equal(ok, 200); assert.equal(calls.length, 6); assert.equal(pages.length, 5, 'a page with no bars is left out');
assert.ok(calls.every(([m, u]) => m === 'GET' && /\/prices\/GOLD\?resolution=MINUTE&max=1000&from=/.test(u)));
calls.length = 0;
const old = Math.floor(Date.now() / 1000) - 4 * 86400;
await ask(`/hist?s=CAPITAL:GOLD&i=2m&from=${old - 4 * 86400}&to=${old}`);
const span = calls.map(([, u]) => ['from', 'to'].map(k => Date.parse(new URL(u).searchParams.get(k) + 'Z') / 1000));
assert.ok(span.length === 6 && span[0][1] === old && span.at(-1)[0] === old - 4 * 86400, 'older days: the four before `to`, all of them');
refuse = true;
assert.deepEqual(await ask('/hist?s=CAPITAL:GOLD&i=2m'), [502, { error: 'source unreachable' }]);
assert.ok(!Object.values(env).some(v => logged.join().includes(v)), 'no credential is logged');
console.error = logErr;
console.log('PASS: Capital.com — /live, /bars and /hist read only, listed epics only, no credential passed on');
