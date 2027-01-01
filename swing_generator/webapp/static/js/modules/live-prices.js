/* Visible Watchlist quote polling; DOM rendering belongs to the Watchlist. */
(function (root) {
  'use strict';
  // Crypto prices straight from the exchanges (2026-12-28: the cron Worker's
  // /live left Binance pairs out): { sym: [price, unix s] } as /live answers.
  // Binance in one request; it refuses the whole list for one delisted pair, so
  // then each is asked alone and the refused ones are left out from then on.
  // A pair that fails is missing here, and the Worker is asked for it.
  const EXCHANGE = /^(BINANCE|COINBASE):([A-Z0-9]{5,20})$/, refused = new Set();
  async function exchangePrices(symbols, fetcher, timeoutMs = 4000) {
    const out = {}, signal = AbortSignal.timeout(timeoutMs), opts = { cache: 'no-store', signal };
    const pairs = ex => symbols.filter(s => s.startsWith(ex + ':') && !refused.has(s)).map(s => EXCHANGE.exec(s)[2]);
    const ticker = 'https://data-api.binance.vision/api/v3/ticker/price?symbol';
    const keep = (sym, px, t) => { if (px > 0 && t > 0) out[sym] = [px, t]; };
    const now = () => Math.floor(Date.now() / 1000);
    const binance = async list => {
      const r = await fetcher(ticker + 's=' + encodeURIComponent(JSON.stringify(list)), opts);
      if (r.ok) return (await r.json()).forEach(x => keep('BINANCE:' + x.symbol, +x.price, now()));
      if (r.status !== 400) return;
      await Promise.allSettled(list.map(async p => {
        const one = await fetcher(ticker + '=' + p, opts);
        if (one.ok) keep('BINANCE:' + p, +(await one.json()).price, now());
        else if (one.status === 400) refused.add('BINANCE:' + p);
      }));
    };
    const coinbase = async p => {
      const r = await fetcher(`https://api.exchange.coinbase.com/products/${p.slice(0, -3)}-${p.slice(-3)}/ticker`, opts);
      if (!r.ok) return;
      const j = await r.json();
      keep('COINBASE:' + p, +j.price, Math.floor(Date.parse(j.time) / 1000));
    };
    const list = pairs('BINANCE');
    await Promise.allSettled([...(list.length ? [binance(list)] : []), ...pairs('COINBASE').map(coinbase)]);
    return out;
  }
  function create({ url, getQuotes, getVisibleNames, isActive, onUpdate, onUnavailable, fetcher = (...args) => fetch(...args), timeoutMs = 12000, intervalMs = 30000 }) {
    const quotes = {};
    let busy = false, timer = 0, lastReceivedAt = 0;
    async function poll() {
      if (busy || !isActive()) return false;
      const names = getVisibleNames(), data = getQuotes();
      if (!data || !names.length) return false;
      const symbols = new Set();
      names.forEach(n => { const q = data.q[n]; if (q) { if (q.y) symbols.add(q.y); if (q.yc) symbols.add(q.yc); } });
      if (!symbols.size) return false;
      busy = true;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const relay = async syms => {
          const response = await fetcher(url + '?s=' + syms.map(encodeURIComponent).join(','), { cache: 'no-store', signal: controller.signal });
          if (!response.ok) throw new Error('Price feed unavailable');
          return await response.json() || {};
        };
        const crypto = [...symbols].filter(s => EXCHANGE.test(s)), rest = [...symbols].filter(s => !EXCHANGE.test(s));
        // The two sources do not wait on each other's failure: crypto prices
        // are kept when the relay is down, and the poll still says it failed.
        let relayFailed = null;
        const [direct, relayed] = await Promise.all([crypto.length ? exchangePrices(crypto, fetcher) : {},
          rest.length ? relay(rest).catch(e => { relayFailed = e; return {}; }) : {}]);
        const missed = crypto.filter(s => !direct[s]);
        const got = { ...(missed.length ? await relay(missed).catch(() => ({})) : {}), ...relayed, ...direct };
        const valid = v => Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]) && v[1] > 0;
        let received = 0;
        names.forEach(n => {
          const q = data.q[n]; if (!q) return;
          const choices = [];
          if (q.y && valid(got && got[q.y])) choices.push({ p: got[q.y][0] - (q.b || 0), t: got[q.y][1] });
          if (q.yc && valid(got && got[q.yc])) choices.push({ p: got[q.yc][0], t: got[q.yc][1] });
          choices.sort((a, b) => b.t - a.t);
          if (choices.length) {
            if (!quotes[n] || choices[0].t >= quotes[n].t) quotes[n] = choices[0];
            received++;
          }
        });
        if (relayFailed) throw relayFailed;
        if (!received) throw new Error('No quotes received');
        lastReceivedAt = Date.now();
        onUpdate(names, lastReceivedAt);
        return true;
      } catch (_) { onUnavailable(names); return false; }
      finally { clearTimeout(timeout); busy = false; }
    }
    function start() { if (!timer) { poll(); timer = setInterval(poll, intervalMs); } }
    function stop() { if (timer) clearInterval(timer); timer = 0; }
    return { quotes, poll, start, stop, get running() { return !!timer; }, get busy() { return busy; }, get lastReceivedAt() { return lastReceivedAt; } };
  }
  // Where a crypto pair's 2m, 5m or 15m bars are asked for directly (2026-12-28: the
  // cron Worker got no bars from the exchanges, so crypto had no such chart):
  // the page URLs, newest first, or null for anything not on an exchange. Same
  // spans and pages as the Worker's /hist, which is the backup. 15m: the last
  // day only, to add to the published chart (backup /bars).
  // 2m (2026-12-30): neither exchange has it, so its 1m bars are asked for and
  // parseHist joins them in pairs.
  // 10m (2026-12-30): nobody has it, so 5m bars, joined the same way.
  const HIST = { '2m': [60, 7 * 86400], '5m': [300, 30 * 86400], '10m': [300, 45 * 86400], '15m': [900, 86400] };
  // `pages`: how many at most, when the usual few are not enough (chartFrom).
  function exchangeUrls(sym, tf, asked = 0, now = Math.floor(Date.now() / 1000), pages = 0) {
    const m = EXCHANGE.exec(sym || '');
    if (!m || !HIST[tf]) return null;
    const [len, back] = HIST[tf], from = Math.min(now, Math.max(now - back, asked || 0));
    const [size, usual] = m[1] === 'BINANCE' ? [1000, 3] : [300, 6], max = pages || usual, out = [];
    for (let end = now; end > from && out.length < max; end -= size * len) {
      const a = Math.max(from, end - (size - 1) * len);
      if (m[1] === 'BINANCE') out.push(`https://data-api.binance.vision/api/v3/klines?symbol=${m[2]}&interval=${{ '2m': '1m', '10m': '5m' }[tf] || tf}&startTime=${a * 1000}&endTime=${end * 1000}&limit=1000`);
      else {
        const iso = s => encodeURIComponent(new Date(s * 1000).toISOString());
        out.push(`https://api.exchange.coinbase.com/products/${m[2].slice(0, -3)}-${m[2].slice(-3)}/candles?granularity=${len}&start=${iso(a)}&end=${iso(end)}`);
      }
    }
    return out;
  }
  // The cron Worker's /hist answer for a 5m or 10m chart as [unix s, o, h, l, c]
  // rows, oldest first: Yahoo's chart body, or a list of exchange pages.
  function parseHist(sym, body, len) {
    const rows = new Map();
    // Exchange candles, oldest first; those inside one bar are joined.
    const join = list => list.sort((a, b) => a[0] - b[0]).forEach(([t, ...v]) => {
      const b = rows.get(t - t % len);
      if (!b) add(t, ...v);
      else if (v.every(x => Number.isFinite(x) && x > 0)) { b[2] = Math.max(b[2], v[1]); b[3] = Math.min(b[3], v[2]); b[4] = v[3]; }
    });
    const add = (t, ...v) => { if (Number.isFinite(t) && v.every(x => Number.isFinite(x) && x > 0)) rows.set(t - t % len, [t - t % len, ...v]); };
    if (/^BINANCE:/.test(sym)) join((body || []).flat().map(k => [k[0] / 1000, +k[1], +k[2], +k[3], +k[4]]));
    // Coinbase: [time, low, high, open, close, volume].
    else if (/^COINBASE:/.test(sym)) join((body || []).flat().map(k => [k[0], k[3], k[2], k[1], k[4]]));
    // Capital.com (2026-12-31): pages of bid and ask bars; cotton is in dollars there.
    else if (/^CAPITAL:/.test(sym)) join((body || []).flatMap(p => p.prices || []).map(p => [Date.parse(p.snapshotTimeUTC + 'Z') / 1000,
      ...['openPrice', 'highPrice', 'lowPrice', 'closePrice'].map(k => +((p[k]?.bid + p[k]?.ask) / 2 * (sym === 'CAPITAL:USCOTTON' ? 100 : 1)).toPrecision(9))]));
    else {
      const res = body?.chart?.result?.[0], q = res?.indicators?.quote?.[0];
      if (!q || !Array.isArray(res.timestamp)) return [];
      // A session market's closing print is an extra row stamped at the close.
      const reg = res.meta?.currentTradingPeriod?.regular, n = res.timestamp.length, last = res.timestamp[n - 1];
      const skip = reg && reg.end - reg.start < 80000 && last % 86400 === reg.end % 86400 ? n - 1 : n;
      // Yahoo stamps the newest row with the time of the last trade, inside
      // the bar it belongs to: joined to that bar.
      res.timestamp.slice(0, skip).forEach((t, i) => {
        const v = [q.open?.[i], q.high?.[i], q.low?.[i], q.close?.[i]], b = rows.get(t - t % len);
        if (b && v.every(x => Number.isFinite(x) && x > 0)) { b[2] = Math.max(b[2], v[1]); b[3] = Math.min(b[3], v[2]); b[4] = v[3]; }
        else if (!b) add(t, ...v);
      });
    }
    return [...rows.values()].sort((a, b) => a[0] - b[0]);
  }
  // CURRENCY INDICES (CCY_CNY ...) have no bars of their own anywhere: 2m's
  // are built from their pairs' own 2m bars, 5m and 10m from their 5m ones (user,
  // 2026-12-30: "build 5m and 10m for the currency indices"), as currency_index.py builds the hourly charts. A major
  // against the other seven; the others through their dollar pair against all
  // eight. [Yahoo pair, weight of its log], or null for anything else.
  const PAIR_ORDER = ['EUR', 'GBP', 'AUD', 'NZD', 'USD', 'CAD', 'CHF', 'JPY'];
  const CCY_MINORS = ['ZAR', 'MXN', 'SGD', 'SEK', 'NOK', 'TRY', 'PLN', 'HUF', 'CZK', 'CNY'];
  function currencyParts(sym) {
    const c = (/^CCY_([A-Z]{3})$/.exec(sym || '') || [])[1], major = PAIR_ORDER.includes(c);
    if (!major && !CCY_MINORS.includes(c)) return null;
    const a = major ? c : 'USD', w = 1 / (major ? 7 : 8), at = PAIR_ORDER.indexOf(a);
    const parts = PAIR_ORDER.filter(b => b !== a).map(b => PAIR_ORDER.indexOf(b) > at ? [`${a}${b}=X`, w] : [`${b}${a}=X`, -w]);
    return major ? parts : [[c === 'CNY' ? 'CNY=X' : `USD${c}=X`, -1], ...parts];
  }
  // The pairs' rows (parseHist) as the index's, `k` its level (quotes.json),
  // joined into bars of `len`. Open and close are exact; high and low are the
  // pairs' weighted. A pair that did not print a bar keeps its last for up to
  // `hold` rows (half an hour).
  function currencyRows(parts, lists, k, len, hold = 6) {
    const maps = lists.map(rows => new Map(rows.map(r => [r[0], r]))), out = new Map();
    const held = parts.map(() => null), age = parts.map(() => 0);
    for (const t of [...new Set(lists.flatMap(rows => rows.map(r => r[0])))].sort((x, y) => x - y)) {
      maps.forEach((m, i) => { const r = m.get(t); if (r) { held[i] = r; age[i] = 0; } else age[i]++; });
      if (held.some((r, i) => !r || age[i] > hold)) continue;
      const mix = (up, down) => k * Math.exp(parts.reduce((s, [, w], i) => s + w * Math.log(held[i][w > 0 ? up : down]), 0));
      const o = mix(1, 1), c = mix(4, 4), h = Math.max(mix(2, 3), o, c), l = Math.min(mix(3, 2), o, c), b = out.get(t - t % len);
      if (!b) out.set(t - t % len, [t - t % len, o, h, l, c]);
      else { b[2] = Math.max(b[2], h); b[3] = Math.min(b[3], l); b[4] = c; }
    }
    return [...out.values()];
  }
  // A 2m CHART HOLDS FOUR DAYS (user, 2027-01-01: "4 days for everything"): the
  // newest day and the three trading days before it, SAST days as the day grid
  // draws them, so the oldest goes when a new one begins. A finished Sunday of
  // under two hours (currencies reopen at 23:00 SAST in summer) is no day of
  // its own. The index of the first bar kept.
  const CHART_DAYS = 4, WARM = 500, OPENING_BARS = 240, SAST_S = 7200;
  const dayOf = s => Math.floor((s + SAST_S) / 86400);
  function daysStart(rows) {
    const days = [];
    rows.forEach((r, i) => { const k = dayOf(r[0]); if (!days.length || days[days.length - 1].k !== k) days.push({ k, i }); });
    const full = days.filter((d, j) => j === days.length - 1 || (d.k + 4) % 7 !== 0 || days[j + 1].i - d.i >= 60);
    return full.length < CHART_DAYS ? 0 : full[full.length - CHART_DAYS].i;
  }
  // Those four days, and the bars MA500 needs before them, are all in `rows`.
  const daysReady = rows => daysStart(rows) >= WARM;
  // Bars kept on the device and the newer ones, as one list; null when they do not
  // meet, or are on another level (the source changed its history): load afresh.
  function joinRows(kept, got) {
    const had = new Map(kept.slice(0, -1).map(r => [r[0], r[4]])), both = got.filter(r => had.has(r[0]));
    const same = both.filter(r => Math.abs(r[4] / had.get(r[0]) - 1) < 1e-4).length;
    return both.length >= 5 && same >= both.length * 0.8 ? [...kept.filter(r => r[0] < got[0][0]), ...got] : null;
  }
  // When they start on a market that never closes.
  const chartFrom = (now = Math.floor(Date.now() / 1000)) => (dayOf(now) - CHART_DAYS + 1) * 86400 - SAST_S - (WARM + 5) * 120;
  // Those rows as a chart bundle (chart_feed._bundle's shape): moved by
  // `shift` onto the app's price level, MAs exact on every bar, the last row as
  // the forming bar. 2m keeps its four days (never under the opening view's
  // bars: a share that hardly trades); the others drop the oldest once MA500 can be warm.
  function histBundle(rows, len, shift = 0, keep = 3000) {
    const n = rows.length - 1;
    if (n < 2) return null;
    const label = s => new Date(s * 1000).toISOString().slice(0, 16).replace('T', ' ');
    const p = [50, 250, 500].filter(per => n >= per), cut = len === 120 ? Math.max(0, Math.min(daysStart(rows), n - OPENING_BARS)) : Math.max(n - keep, n >= 1000 ? 500 : 0);
    const col = k => rows.map(r => r[k] - shift), c = col(4);
    const mas = p.map(per => {
      let sum = 0;
      return c.map((v, i) => { sum += v; if (i >= per) sum -= c[i - per]; return i >= per - 1 ? sum / per : null; });
    });
    const f = rows[n], [o, h, l] = [col(1), col(2), col(3)];
    return { t: rows.slice(cut, n).map(r => label(r[0])), o: o.slice(cut, n), h: h.slice(cut, n), l: l.slice(cut, n), c: c.slice(cut, n),
      p, ms: 1, mi: rows.slice(cut, n).map((_, i) => i), m: mas.map(s => s.slice(cut, n)),
      forming: { t: label(f[0]), closes_at: new Date((f[0] + len) * 1000).toISOString(), o: o[n], h: h[n], l: l[n], c: c[n], m: mas.map(s => s[n]) } };
  }
  const api = Object.freeze({ create, exchangePrices, exchangeUrls, parseHist, histBundle, daysStart, daysReady, joinRows, chartFrom, currencyParts, currencyRows });
  (root.SwingPulseModules ||= {}).livePrices = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
