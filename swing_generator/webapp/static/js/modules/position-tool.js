/* Position drawing: the trade maths behind it (sizes, rand rates, swaps, stages). No DOM. */
(function (root) {
  'use strict';

  // Sizes on the user's XM Standard rand account, read from the XM statements
  // of November 2026: FX opens at 1,000 units and moves in steps of 100
  // (0.001 lot), GOLD in whole ounces, BTC in 0.01, ETH from 0.02 in 0.01.
  const SIZE_FX = { min: 1000, step: 100 };
  const SIZE_BY_NAME = {
    GOLD: { min: 1, step: 1, unit: 'oz' },
    BTCUSD: { min: 0.01, step: 0.01, unit: 'BTC' },
    ETHUSD: { min: 0.02, step: 0.01, unit: 'ETH' },
  };

  // Swap in rand per night for the smallest amount, from the same statements.
  // Plus = the user earns, minus = the user pays. XM changes these over time.
  const SWAPS = {
    EURAUD: { sell: 0.145 },
    AUDCHF: { buy: 1.16 },
    USDCHF: { buy: 1.06 },
    USDNOK: { buy: -1.57 },
    GOLD: { sell: 2.79 },
    BTCUSD: { buy: -4.27, sell: -2.81 },
    ETHUSD: { buy: -0.26, sell: -0.18 },
  };
  const SWAP_DATE = 'XM statements, Nov 2026';

  // The currency an instrument is priced in, or null when SwingPulse cannot
  // say (stocks and indices outside the US, which also quote in cents).
  function quoteCcy(name, assetClass) {
    const n = String(name || '');
    if (assetClass === 'Currency') return /^[A-Z]{6}$/.test(n) ? n.slice(3) : null;
    if (assetClass === 'Crypto') return /^[A-Z]+(USD|EUR|GBP|JPY)$/.test(n) ? n.slice(-3) : null;
    if (assetClass === 'Commodity') return 'USD';
    if (/^(US|NYSE)/.test(String(assetClass || ''))) return 'USD';
    return null;
  }

  function spec(name, assetClass) {
    const n = String(name || '');
    const q = quoteCcy(n, assetClass);
    if (assetClass === 'Currency' && q) {
      const jpy = q === 'JPY';
      return { q, base: n.slice(0, 3), unit: n.slice(0, 3), pip: jpy ? 0.01 : 0.0001, ...SIZE_FX, mode: 'fx' };
    }
    const sz = SIZE_BY_NAME[n] || (assetClass === 'Crypto' ? { min: 0.01, step: 0.01, unit: n.replace(/(USD|EUR|GBP|JPY)$/, '') } : { min: 1, step: 1, unit: 'units' });
    return { q, base: n, unit: sz.unit, pip: null, min: sz.min, step: sz.step, mode: assetClass === 'Crypto' ? 'daily' : 'fx' };
  }

  // 1 unit of currency `q` in rand, from instrument prices (`priceOf(name)`
  // returns a price or null): direct ZAR pairs first, then through USD.
  function zarRate(q, priceOf) {
    if (!q) return null;
    if (q === 'ZAR') return { v: 1, via: [] };
    const px = n => { const v = priceOf(n); return Number.isFinite(v) && v > 0 ? v : null; };
    if (px(q + 'ZAR')) return { v: px(q + 'ZAR'), via: [q + 'ZAR'] };
    if (px('ZAR' + q)) return { v: 1 / px('ZAR' + q), via: ['ZAR' + q] };
    const usdZar = px('USDZAR');
    if (!usdZar) return null;
    if (q === 'USD') return { v: usdZar, via: ['USDZAR'] };
    if (px(q + 'USD')) return { v: px(q + 'USD') * usdZar, via: [q + 'USD', 'USDZAR'] };
    if (px('USD' + q)) return { v: usdZar / px('USD' + q), via: ['USD' + q, 'USDZAR'] };
    return null;
  }

  // Swap charges over `days` nights from `start` (a Date): FX and metals skip
  // weekends and count Wednesday 3 times; crypto counts every night.
  function charges(start, days, mode) {
    let n = 0;
    for (let i = 0; i < days; i++) {
      const wd = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i).getDay();
      if (mode === 'daily') n += 1; else if (wd === 3) n += 3; else if (wd !== 0 && wd !== 6) n += 1;
    }
    return n;
  }

  const dirOf = d => d.tp > d.p ? 'buy' : d.tp < d.p ? 'sell' : (d.sl < d.p ? 'buy' : d.sl > d.p ? 'sell' : '');

  // Everything the chart and the settings row show for one Position drawing.
  // `rate` is rand per unit of the quote currency (null = unknown), `now` the
  // latest price, `today` a Date for the swap count.
  function evaluate(d, sp, rate, now, today) {
    const dir = dirOf(d);
    const sg = dir === 'buy' ? 1 : dir === 'sell' ? -1 : 0;
    const amt = d.amt > 0 ? d.amt : sp.min;
    const fills = [{ p: d.p, a: amt }];
    const out = { dir, amt, rate, issues: [] };
    out.stopOk = !!sg && sg * (d.p - d.sl) > 0;
    const sumAt = (price, k) => fills.slice(0, k).reduce((x, f) => x + sg * (price - f.p) * f.a, 0);
    const stage = (label, stop) => {
      const total = fills.reduce((x, f) => x + f.a, 0);
      return { label, amt: total, avg: fills.reduce((x, f) => x + f.p * f.a, 0) / total, stop,
               q: sumAt(stop, fills.length), tq: sumAt(d.tp, fills.length) };
    };
    out.stages = [stage('Entry', d.sl)];
    let prevP = d.p, prevSl = d.sl;
    (Array.isArray(d.adds) ? d.adds : []).forEach((a, i) => {
      const k = i + 1;
      if (!(sg * (a.p - prevP) > 0)) out.issues.push(`Add ${k} is not at a better price than the fill before it.`);
      else if (!(sg * (d.tp - a.p) > 0)) out.issues.push(`Add ${k} is at or past the target.`);
      if (!(sg * (a.p - a.sl) > 0)) out.issues.push(`The stop for add ${k} is on the wrong side of its entry.`);
      else if (sg * (a.sl - prevSl) < 0) out.issues.push(`Add ${k} moves the stop further away.`);
      fills.push({ p: a.p, a: a.amt > 0 ? a.amt : sp.min });
      out.stages.push(stage(`+ Add ${k}`, a.sl));
      prevP = a.p; prevSl = a.sl;
    });
    if (!out.stopOk) out.issues.unshift(`The stop is on the wrong side of the entry for a ${dir || 'trade'}.`);
    const last = out.stages[out.stages.length - 1];
    out.totalAmt = last.amt; out.avg = last.avg; out.finalStop = last.stop;
    out.nowQ = Number.isFinite(now) ? sumAt(now, fills.length) : null;
    out.nightly = null; out.nights = 0; out.swapZ = 0;
    const sw = SWAPS[d.name] && SWAPS[d.name][dir];
    if (sw != null) out.nightly = sw * (last.amt / sp.min);
    const start = d.opened ? new Date(d.opened + 'T00:00:00') : today;
    if (d.hold > 0) out.nights = charges(start, Math.floor(d.hold), sp.mode);
    if (out.nightly != null) out.swapZ = out.nightly * out.nights;
    if (rate) {
      out.stages.forEach(st => { st.z = st.q * rate; st.tz = st.tq * rate; });
      const worst = out.stages.reduce((w, st) => (st.z < w.z ? st : w), out.stages[0]);
      out.worst = worst;
      out.profitZ = last.tz + out.swapZ;
      out.lossZ = Math.max(0, -worst.z);
      out.nowZ = out.nowQ == null ? null : out.nowQ * rate;
      out.rr = out.lossZ > 0 ? out.profitZ / out.lossZ : null;
      out.winBE = out.lossZ > 0 && out.profitZ > 0 ? out.lossZ / (out.profitZ + out.lossZ) * 100 : null;
      out.pctBal = d.bal > 0 ? out.lossZ / d.bal * 100 : null;
      const base = out.stages[0];
      out.stages.slice(1).forEach(st => { if (st.z < base.z - 0.005) out.issues.push(`A stop-out after ${st.label.slice(2).toLowerCase()} loses more than the first trade risked.`); });
      // The largest first-trade amount that keeps the loss inside the risk limit.
      const perUnit = Math.abs(d.p - d.sl) * rate;
      if (out.stopOk && perUnit > 0 && d.bal > 0 && d.risk > 0) {
        const raw = d.bal * d.risk / 100 / perUnit;
        const st = sp.step, dec = (String(st).split('.')[1] || '').length;
        out.sizedRaw = raw;
        out.sized = +(Math.floor(raw / st + 1e-9) * st).toFixed(dec);
      }
    }
    return out;
  }

  const api = Object.freeze({ spec, quoteCcy, zarRate, charges, evaluate, dirOf, SWAPS, SWAP_DATE });
  (root.SwingPulseModules ||= {}).positionTool = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
