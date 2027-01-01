/**
 * SwingPulse run scheduler — see wrangler.toml for the why.
 *
 * scheduled  → POST /repos/{REPO}/actions/workflows/{WORKFLOW}/dispatches
 *              (:25 always; :55 only when no run started since — see backup)
 * GET /      → a one-line health check (no secrets, no side effects)
 */
async function dispatch(env, reason) {
  const res = await fetch(
    `https://api.github.com/repos/${env.REPO}/actions/workflows/${env.WORKFLOW}/dispatches`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.GH_TOKEN}`,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'swingpulse-cron',
      },
      body: JSON.stringify({ ref: env.REF }),
    });
  // 204 = accepted. Anything else is logged (wrangler tail / dashboard logs).
  if (res.status !== 204) {
    console.error(`dispatch failed (${reason}): ${res.status} ${await res.text()}`);
  } else {
    console.log(`dispatched (${reason})`);
  }
  return res.status;
}

/**
 * Backup at :55 (2026-10-20 at :35; both moved 20 minutes on 2026-11-24 so
 * delayed Yahoo feeds have closed the hour, see wrangler.toml). The :25
 * dispatch is a single attempt, and on
 * 2026-10-20 the 14:05 one never reached GitHub — no run, no failure, so the
 * Publish Watchdog (which fires on a run COMPLETING) saw nothing and the app sat
 * on 13:05 data until 15:05. Here: if no run on REF was created in the last 45
 * minutes, dispatch one. A healthy :25 run was created 30 minutes earlier, so
 * this normally does nothing. If GitHub cannot be asked, dispatch anyway — the
 * publish concurrency group makes a second run wait instead of overlapping.
 * A recent run that already FINISHED without success is retried too
 * (2026-10-28: the 10:05 and 11:05 runs failed and the backup skipped both,
 * because all it asked was whether a run had been created). One still running
 * is left alone; if it fails after :55 the next :25 is the retry.
 */
const BACKUP_CRON = '55 * * * *', RECENT_MS = 45 * 60000;

async function backup(env, reason, now = Date.now()) {
  try {
    const res = await fetch(
      `https://api.github.com/repos/${env.REPO}/actions/workflows/${env.WORKFLOW}/runs?branch=${encodeURIComponent(env.REF)}&per_page=1`,
      {
        headers: {
          'Authorization': `Bearer ${env.GH_TOKEN}`,
          'Accept': 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'swingpulse-cron',
        },
      });
    if (res.ok) {
      const run = (await res.json()).workflow_runs?.[0];
      const last = Date.parse(run?.created_at);
      if (now - last < RECENT_MS) {
        if (run.status !== 'completed' || run.conclusion === 'success') {
          console.log(`backup not needed (${reason}): last run created ${new Date(last).toISOString()}, ${run.conclusion || run.status}`);
          return 0;
        }
        return dispatch(env, `${reason} retry of ${run.conclusion} run ${run.id}`);
      }
    } else {
      console.error(`backup check failed (${reason}): ${res.status}`);
    }
  } catch (err) {
    console.error(`backup check failed (${reason}): ${err}`);
  }
  return dispatch(env, reason + ' backup');
}

/**
 * GET /live?s=SYM,SYM,...  → {"SYM": [lastPrice, unixSeconds], ...}
 *
 * Live prices for the app's Watchlist (2026-09-24). Browsers cannot call
 * Yahoo directly (no CORS), so this relays its spark endpoint: 20 symbols per
 * upstream request (Yahoo answers 400 above that), range=1d&interval=5m
 * (~34 KB per 20 symbols). NB range=1h came back EMPTY when called from
 * Cloudflare (measured 2026-09-24) — it only worked from a home connection.
 * A symbol whose market printed nothing in the last hour is simply absent;
 * the app keeps the last published price for it. Capped at 200 symbols a call
 * (10 upstream requests; the free plan allows 50 subrequests).
 */
const LIVE_MAX = 200, LIVE_BATCH = 20;
// Crypto comes from the exchange the user's TradingView chart reads
// (exchange_feed.py, 2026-10-19): quotes.json names it as 'BINANCE:XRPUSDT' or
// 'COINBASE:BTCUSD'. Binance through its market-data host (api.binance.com
// refuses some locations); ONE request for every Binance price, so a delisted
// pair can never fail the others. Coinbase per product.
const BINANCE_PRICES = 'https://data-api.binance.vision/api/v3/ticker/price';
const COINBASE_PRODUCTS = 'https://api.exchange.coinbase.com/products/';

async function exchangePrices(syms, out) {
  const binance = syms.filter(s => s.startsWith('BINANCE:'));
  const coinbase = syms.filter(s => s.startsWith('COINBASE:'));
  const jobs = [];
  if (binance.length) jobs.push((async () => {
    try {
      const r = await fetch(BINANCE_PRICES);
      if (!r.ok) return;
      const want = new Set(binance.map(s => s.slice(8)));
      const now = Math.floor(Date.now() / 1000);   // the price is current as of this request
      for (const { symbol, price } of await r.json()) {
        const px = Number(price);
        if (want.has(symbol) && px > 0) out['BINANCE:' + symbol] = [px, now];
      }
    } catch (_) { /* leaves these symbols out; the app keeps the published price */ }
  })());
  for (const sym of coinbase) jobs.push((async () => {
    try {
      const pair = sym.slice(9), product = pair.slice(0, -3) + '-' + pair.slice(-3);
      const r = await fetch(COINBASE_PRODUCTS + product + '/ticker', { headers: { 'User-Agent': 'SwingPulse/1.0' } });
      if (!r.ok) return;
      const j = await r.json(), px = Number(j.price), t = Math.floor(Date.parse(j.time) / 1000);
      if (px > 0 && t > 0) out[sym] = [px, t];
    } catch (_) { /* as above */ }
  })());
  await Promise.all(jobs);
}
/**
 * CAPITAL.COM (user, 2026-12-31: "Let's switch to capital"): the indices,
 * metals, energy and grains whose bars the hourly run takes from there. The
 * user's DEMO account, read only: this file calls /session, /markets and
 * /prices, and only for the epics below (config.CAPITAL_SOURCE; the number is
 * config.CAPITAL_SCALE; tests/capital_feed_test.py compares them). Secrets
 * CAPITAL_API_KEY, CAPITAL_API_PASSWORD and CAPITAL_IDENTIFIER are put here by
 * deploy-app.yml; without them these symbols are left out. Never log a reply
 * of /session or a header.
 */
const CAPITAL_API = 'https://demo-api-capital.backend-capital.com/api/v1/';
const CAPITAL = { DE40: 1, EU50: 1, UK100: 1, FR40: 1, SP35: 1, NL25: 1, IT40: 1, SW20: 1, HK50: 1, AU200: 1, CN50: 1, SG25: 1,
  US500: 1, US100: 1, US30: 1, RTY: 1, J225: 1, GOLD: 1, SILVER: 1, COPPER: 1, PLATINUM: 1, PALLADIUM: 1, OIL_CRUDE: 1, OIL_BRENT: 1,
  NATURALGAS: 1, GASOLINE: 1, HEATINGOIL: 1, CORN: 1, WHEAT: 1, SOYBEAN: 1, OATS: 1, USCOTTON: 100 };
const isCapital = s => s.startsWith('CAPITAL:') && Object.hasOwn(CAPITAL, s.slice(8));
// `capZone`: hours the account's clock is ahead of UTC; a price is stamped in it.
let capLogin = null, capAt = 0, capZone = 0, capPrices = null, capPricesAt = 0, capNext = 0;
function capitalLogin(env) {
  // One login for all requests of this instance; a session lapses after ten idle minutes.
  if (!capLogin || Date.now() - capAt > 9 * 60000) {
    capAt = Date.now();
    capLogin = fetch(CAPITAL_API + 'session', { method: 'POST', headers: { 'X-CAP-API-KEY': env.CAPITAL_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: env.CAPITAL_IDENTIFIER, password: env.CAPITAL_API_PASSWORD, encryptedPassword: false }) }).then(async r => {
      if (!r.ok) throw new Error('Capital.com login ' + r.status);
      capZone = Number((await r.json()).timezoneOffset) || 0;
      return { CST: r.headers.get('CST'), 'X-SECURITY-TOKEN': r.headers.get('X-SECURITY-TOKEN') };
    });
    capLogin.catch(() => { capAt = Date.now() - 9 * 60000 + 30000; });     // refused: not again for 30 seconds
  }
  return capLogin;
}
// Ten requests a second at most: they start 120 ms apart (2026-12-31: two charts
// opened together were refused, 429), and a refused one is asked once more.
async function capitalTurn(path, headers) {
  const wait = capNext - Date.now();
  capNext = Math.max(capNext, Date.now()) + 120;
  if (wait > 0) await new Promise(go => setTimeout(go, wait));
  return fetch(CAPITAL_API + path, { headers });
}
async function capitalGet(env, path) {
  if (!env.CAPITAL_API_KEY || !env.CAPITAL_API_PASSWORD || !env.CAPITAL_IDENTIFIER) throw new Error('Capital.com is not set up');
  const used = capitalLogin(env);
  let r = await capitalTurn(path, await used);
  if (r.status === 401) {
    if (capLogin === used) capLogin = null;
    r = await capitalTurn(path, await capitalLogin(env));
  } else if (r.status === 429) {
    await new Promise(go => setTimeout(go, 1000));
    r = await capitalTurn(path, await used);
  }
  return r;
}
const capMid = (p, k) => p && p.bid > 0 && p.ask > 0 ? +((p.bid + p.ask) / 2 * k).toPrecision(9) : null;
// Every epic in one request, kept 10 seconds, so more devices cost no more.
async function capitalPrices(env, syms, out) {
  try {
    if (!capPrices || Date.now() - capPricesAt > 10000) {
      capPricesAt = Date.now();
      capPrices = capitalGet(env, 'markets?epics=' + Object.keys(CAPITAL).join(',')).then(async r => {
        if (!r.ok) throw new Error('Capital.com answered ' + r.status);
        const got = {}, now = Math.floor(Date.now() / 1000);
        for (const { instrument, snapshot: s } of (await r.json()).marketDetails || []) {
          const px = capMid(s && { bid: s.bid, ask: s.offer }, CAPITAL[instrument?.epic]);
          const at = Math.floor(Date.parse((s?.updateTime || '') + 'Z') / 1000) - capZone * 3600;
          if (px && at > 0) got['CAPITAL:' + instrument.epic] = [px, Math.min(at, now)];
        }
        return got;
      });
    }
    const got = await capPrices;
    for (const s of syms) if (got[s]) out[s] = got[s];
  } catch (err) { capPrices = null; console.error('live', err.message); }
}
async function capitalBars(env, epic) {
  const r = await capitalGet(env, `prices/${epic}?resolution=MINUTE_15&max=96`);
  return r.ok ? ((await r.json()).prices || []).map(p => [Date.parse(p.snapshotTimeUTC + 'Z') / 1000,
    ...['openPrice', 'highPrice', 'lowPrice', 'closePrice'].map(k => capMid(p[k], CAPITAL[epic]))]).filter(b => b.every(v => v > 0)) : null;
}
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };

async function livePrices(url, env) {
  const syms = [...new Set((url.searchParams.get('s') || '').split(',')
    .map(x => x.trim()).filter(x => /^[A-Za-z0-9^=.:\-]{1,24}$/.test(x) || isCapital(x)))].slice(0, LIVE_MAX);
  const out = {};
  const yahoo = syms.filter(s => !s.includes(':'));
  const batches = [];
  for (let i = 0; i < yahoo.length; i += LIVE_BATCH) batches.push(yahoo.slice(i, i + LIVE_BATCH));
  const crypto = exchangePrices(syms.filter(s => s.includes(':')), out), capital = syms.filter(isCapital);
  await Promise.all([crypto, capital.length ? capitalPrices(env, capital, out) : null, ...batches.map(async b => {
    try {
      const r = await fetch('https://query1.finance.yahoo.com/v8/finance/spark?symbols='
        + b.map(encodeURIComponent).join(',') + '&range=1d&interval=5m',
        { headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (!r.ok) return;
      const j = await r.json();
      // Price: `fulldayPrice` (Yahoo's current price) when present, else the
      // last 5m close. Time: the last 5m bar's timestamp, which is what shows
      // a delayed or closed market for what it is.
      for (const [sym, v] of Object.entries(j || {})) {
        if (!v) continue;
        const ts = Array.isArray(v.timestamp) ? v.timestamp : [], cl = Array.isArray(v.close) ? v.close : [];
        let px = null, t = null;
        for (let k = cl.length - 1; k >= 0; k--) if (cl[k] != null) { px = cl[k]; t = ts[k]; break; }
        if (typeof v.fulldayPrice === 'number') px = v.fulldayPrice;
        if (px != null && t != null) out[sym] = [px, t];
      }
    } catch (_) { /* one failed batch just leaves its symbols out */ }
  })]);
  return new Response(JSON.stringify(out), {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });
}

/**
 * GET /bars?s=SYM,SYM,...  → {"SYM": [[unixSeconds, open, high, low, close], ...], ...}
 *
 * The last 24 hours in 15-minute bars, oldest first, for the 15m chart on
 * screen (2026-12-22): the hourly run is up to ~75 minutes behind, and the app
 * adds the bars since (app.js reelFillLiveBars). The newest bar may still be
 * forming. Yahoo's 5m bars in 15-minute buckets, as the run builds them;
 * Binance and Coinbase pairs from their exchange. One upstream request a
 * symbol, so at most BARS_MAX (the free plan allows 50 subrequests). A symbol
 * that fails is left out; the app keeps its published chart.
 */
const BARS_MAX = 20, BAR_S = 900, BARS_BACK_S = 86400;

async function yahooBars(sym, now) {
  const r = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(sym)
    + `?interval=5m&period1=${now - now % BAR_S - BARS_BACK_S}&period2=${now + 300}&includePrePost=false`,
    { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) return null;
  const res = (await r.json())?.chart?.result?.[0], q = res?.indicators?.quote?.[0];
  if (!res || !q || !Array.isArray(res.timestamp)) return null;
  let ts = res.timestamp;
  // A session market's closing print comes as an extra row stamped at the
  // close itself (16:00 New York): not a bar of its own.
  const reg = res.meta?.currentTradingPeriod?.regular, last = ts[ts.length - 1];
  if (reg && reg.end - reg.start < 80000 && last % 86400 === reg.end % 86400) ts = ts.slice(0, -1);
  const out = [];
  ts.forEach((t, i) => {
    const [o, h, l, c] = [q.open?.[i], q.high?.[i], q.low?.[i], q.close?.[i]];
    if (![o, h, l, c].every(v => Number.isFinite(v) && v > 0)) return;
    const at = t - t % BAR_S, b = out[out.length - 1];
    if (b && b[0] === at) { b[2] = Math.max(b[2], h); b[3] = Math.min(b[3], l); b[4] = c; }
    else out.push([at, o, h, l, c]);
  });
  return out;
}
async function binanceBars(pair) {
  const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${pair}&interval=15m&limit=96`);
  return r.ok ? (await r.json()).map(k => [k[0] / 1000, +k[1], +k[2], +k[3], +k[4]]) : null;
}
async function coinbaseBars(pair, now) {
  const iso = s => encodeURIComponent(new Date(s * 1000).toISOString());
  const r = await fetch(COINBASE_PRODUCTS + pair.slice(0, -3) + '-' + pair.slice(-3)
    + `/candles?granularity=${BAR_S}&start=${iso(now - BARS_BACK_S)}&end=${iso(now)}`, { headers: { 'User-Agent': 'SwingPulse/1.0' } });
  // Coinbase: [time, low, high, open, close, volume], newest first.
  return r.ok ? (await r.json()).map(k => [k[0], k[3], k[2], k[1], k[4]]).sort((a, b) => a[0] - b[0]) : null;
}
async function liveBars(url, env) {
  const syms = [...new Set((url.searchParams.get('s') || '').split(',')
    .map(x => x.trim()).filter(x => /^[A-Za-z0-9^=.:\-]{1,24}$/.test(x) || isCapital(x)))].slice(0, BARS_MAX);
  const now = Math.floor(Date.now() / 1000), out = {};
  await Promise.all(syms.map(async s => {
    try {
      const bars = s.startsWith('BINANCE:') ? await binanceBars(s.slice(8))
        : s.startsWith('COINBASE:') ? await coinbaseBars(s.slice(9), now)
        : isCapital(s) ? await capitalBars(env, s.slice(8))
        : s.includes(':') ? null : await yahooBars(s, now);
      if (bars && bars.length) out[s] = bars;
    } catch (_) { /* leaves this symbol out */ }
  }));
  return new Response(JSON.stringify(out), {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });
}

/**
 * GET /hist?s=SYM&i=2m|5m|10m[&from=unixSeconds][&to=unixSeconds]  → the source's own answer
 *
 * The bars of one 2m or 5m chart (2026-12-28), which the hourly run does not
 * build. Two weeks of 2m or a month of 5m, or only the bars since `from` (the
 * app's refresh), or those up to `to` (a 2m chart's older days). Yahoo's body is passed through and exchange pages are joined
 * as text: a week of 1m bars is ~600 KB, too much to parse on the free plan's
 * CPU allowance. modules/live-prices.js parseHist reads both shapes.
 */
// 2m (2026-12-30): two weeks from Yahoo; the exchanges have none, so their 1m
// bars are sent and the app joins them in pairs.
// 10m (2026-12-30): nobody has it, so 45 days of 5m bars (Yahoo keeps 60),
// joined by the app in the same way.
const PAIRS = [60, 14 * 86400];     // what an exchange or Capital.com is asked for 2m
const HIST = { '2m': [120, 14 * 86400], '5m': [300, 30 * 86400], '10m': [300, 45 * 86400] };
async function histBars(url, env) {
  const sym = url.searchParams.get('s') || '', i = url.searchParams.get('i') || '';
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS };
  // `why`: the source's own status, so a refusal can be told from an outage.
  const fail = (status, why) => {
    if (why) console.error('hist', sym, i, why);
    return new Response(JSON.stringify(why ? { error: why } : {}), { status, headers });
  };
  if (!Object.hasOwn(HIST, i) || !/^(?:(?:BINANCE|COINBASE):[A-Z0-9]{5,20}|[A-Za-z0-9^=.\-]{1,24})$/.test(sym) && !isCapital(sym)) return fail(400);
  const step = i === '10m' ? '5m' : i;
  const pairs = i === '2m' && sym.includes(':');
  const [len] = pairs ? PAIRS : HIST[step], back = (pairs ? PAIRS : HIST[i])[1], now = Math.floor(Date.now() / 1000), asked = Number(url.searchParams.get('from')) || 0;
  const until = Math.min(now, Number(url.searchParams.get('to')) || now), from = Math.min(until, Math.max(now - back, asked));
  // Exchange pages, newest first: `size` bars each, `max` pages at most.
  const pages = (size, max) => {
    const out = [];
    for (let end = until; end > from && out.length < max; end -= size * len) out.push([Math.max(from, end - (size - 1) * len), end]);
    return out;
  };
  let urls;
  if (isCapital(sym)) {
    // 990 bars a page (its limit is under 1,000), six pages at most: four days
    // of 1m. A page inside a weekend is a 404: empty.
    const iso = s => new Date(s * 1000).toISOString().slice(0, 19);
    try {
      const got = await Promise.all(pages(990, 6).map(([a, b]) =>
        capitalGet(env, `prices/${sym.slice(8)}?resolution=MINUTE${step === '5m' ? '_5' : ''}&max=1000&from=${iso(a)}&to=${iso(b)}`)));
      const bad = got.find(r => !r.ok && r.status !== 404);
      if (bad) return fail(502, 'source answered ' + bad.status);
      return new Response('[' + (await Promise.all(got.filter(r => r.ok).map(r => r.text()))).join(',') + ']', { headers });
    } catch (err) { console.error('hist', err.message); return fail(502, 'source unreachable'); }
  }
  if (sym.startsWith('BINANCE:')) urls = pages(1000, 3).map(([a, b]) =>
    `https://data-api.binance.vision/api/v3/klines?symbol=${sym.slice(8)}&interval=${pairs ? '1m' : step}&startTime=${a * 1000}&endTime=${b * 1000}&limit=1000`);
  else if (sym.startsWith('COINBASE:')) {
    const pair = sym.slice(9), iso = s => encodeURIComponent(new Date(s * 1000).toISOString());
    urls = pages(300, 6).map(([a, b]) => `${COINBASE_PRODUCTS}${pair.slice(0, -3)}-${pair.slice(-3)}/candles?granularity=${len}&start=${iso(a)}&end=${iso(b)}`);
  } else urls = ['https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(sym)
    + `?interval=${step}&period1=${from}&period2=${until + 60}&includePrePost=false`];
  try {
    const got = await Promise.all(urls.map(u => fetch(u, { headers: { 'User-Agent': sym.includes(':') ? 'SwingPulse/1.0' : 'Mozilla/5.0' } })));
    const bad = got.find(r => !r.ok);
    if (bad) return fail(502, 'source answered ' + bad.status);
    if (!sym.includes(':')) return new Response(got[0].body, { headers });
    return new Response('[' + (await Promise.all(got.map(r => r.text()))).join(',') + ']', { headers });
  } catch (err) { console.error('hist', err); return fail(502, 'source unreachable'); }
}

export default {
  async scheduled(event, env, ctx) {
    if (!env.GH_TOKEN) { console.error('GH_TOKEN secret is not set'); return; }
    ctx.waitUntil(event.cron === BACKUP_CRON ? backup(env, event.cron) : dispatch(env, event.cron));
  },
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (url.pathname === '/live') return livePrices(url, env);
    if (url.pathname === '/bars') return liveBars(url, env);
    if (url.pathname === '/hist') return histBars(url, env);
    return new Response('swingpulse-cron: dispatches publish.yml at :25 every hour, 24/7 including weekends\n',
                        { headers: { 'content-type': 'text/plain' } });
  },
};
