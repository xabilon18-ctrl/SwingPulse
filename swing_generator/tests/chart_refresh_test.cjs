const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../webapp/static/js/app.js'), 'utf8');
const code = source.slice(source.indexOf('  async function chartFullRefresh()'), source.indexOf('  async function chartFullOpen('));

async function main() {
  const display = vm.createContext({});
  vm.runInContext(source.slice(source.indexOf('  function reelDisplayBundle('), source.indexOf('  // Build the whole chart as one SVG string.')), display);
  const closed = {t:['2026-10-10 08:00'],o:[10],h:[12],l:[9],c:[11],p:[50],ms:3,mi:[0],m:[[10]],sg:[[0,'B1']],forming:{t:'2026-10-10 12:00',o:11,h:14,l:10,c:13,m:[10.5]}};
  const snapshot = JSON.stringify(closed);
  const shown = display.reelDisplayBundle(closed);
  assert.equal(shown.c.at(-1),13);
  assert.equal(shown.m[0].at(-1),10.5);
  assert.equal(JSON.stringify(closed),snapshot,'Rendering must not change signal data');
  assert.equal(display.reelDisplayBundle(shown),shown,'Repaints must not duplicate the candle');
  assert.equal(shown.sg,closed.sg,'Signal indices remain on completed bars');
  // NEXT BAR FROM THE LIVE PRICE (2026-11-27): the forming hour has closed
  // and the run that adds the next one has not landed.
  const stretch = source.slice(source.indexOf('  function reelDisplayBundle('), source.indexOf('  // Build the whole chart as one SVG string.'));
  const ts = v => { const t = String(v).trim(); return Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(t) ? t + 'T00:00:00Z' : t.replace(' ', 'T') + (/Z$/.test(t) ? '' : 'Z')); };
  let price = null;
  const live = vm.createContext({ freshness: { timestamp: ts },
    reelLivePrice: (name, c0, from, until) => price && price.at >= from && price.at < until ? price.p : null,
    reelLiveForming: (b) => b.forming, reelLiveLastBar: () => null });
  vm.runInContext(stretch, live);
  const hourly = { t: ['2026-11-26 08:00', '2026-11-27 06:00'], o: [1, 100], h: [1, 101], l: [1, 99], c: [1, 100], p: [2], ms: 1, mi: [0, 1], m: [[1, 50]],
    forming: { t: '2026-11-27 07:00', closes_at: '2026-11-27T08:00:00Z', o: 100, h: 103, l: 98, c: 102, m: [101] } };
  price = { at: ts('2026-11-27 08:14'), p: 104 };
  let next = live.reelDisplayBundle(hourly, 'BTC', '1H');
  assert.deepEqual([next.t.at(-1), next.o.at(-1), next.c.at(-1), next.h.at(-1), next.l.at(-1)], ['2026-11-27 08:00', 102, 104, 104, 102]);
  assert.equal(next.t.at(-2), '2026-11-27 07:00', 'the closed forming hour stays before it');
  assert.equal(next.m[0].at(-1), (102 + 104) / 2, 'its MA point follows the price');
  assert.equal(next._live, true, 'the new hour is marked live');
  price = { at: ts('2026-11-27 08:20'), p: 101 };
  next = live.reelDisplayBundle(next, 'BTC', '1H');
  assert.deepEqual([next.c.at(-1), next.h.at(-1), next.l.at(-1)], [101, 104, 101], 'high and low keep every price seen');
  assert.equal(next.t.length, 4, 'a repaint redoes the bar, it does not add another');
  // A market that did not trade that hour a day earlier (a stock after its close) gets no bar.
  const stock = { ...hourly, t: ['2026-11-25 08:00', '2026-11-27 06:00'] };
  assert.equal(live.reelDisplayBundle(stock, 'AAPL', '1H').t.length, 3);
  // No live price in the next hour: the chart is as published, not marked live.
  price = null;
  assert.equal(live.reelDisplayBundle(hourly, 'BTC', '1H')._live, undefined);
  // Daily: the UTC day has turned before the run added the new day.
  const daily = { t: ['2026-11-21', '2026-11-26'], o: [1, 60], h: [1, 62], l: [1, 59], c: [1, 61], p: [2], ms: 1, mi: [0, 1], m: [[1, 31]] };
  price = { at: ts('2026-11-27 00:10'), p: 63 };
  next = live.reelDisplayBundle(daily, 'BTC', 'D');
  assert.deepEqual([next.t.at(-1), next.o.at(-1), next.c.at(-1)], ['2026-11-27', 61, 63]);
  assert.equal(next._live, true, 'the new day is marked live');

  // EVERY PRICE SEEN SINCE THE RUN (2026-12-28): wicks stay, a closed bar keeps its last price.
  const seenCode = source.slice(source.indexOf('  const LIVE_FORMING_BAND ='), source.indexOf('  const LIVE_CHART_TFS ='));
  const wl = {}, qs = { q: { BTC: { p: 102, t: '2026-11-27T07:28:00Z' } } };
  const sc = vm.createContext({ freshness: { timestamp: v => typeof v === 'number' ? v * 1000 : ts(v) }, wlLive: wl, quotesData: qs,
    wlQuote: n => { const q = qs.q[n], L = wl[n]; return L && L.t * 1000 >= ts(q.t) ? { p: L.p, t: L.t } : { p: q.p, t: q.t }; } });
  vm.runInContext(seenCode + stretch, sc);
  const tick = (at, p) => { wl.BTC = { t: ts(at) / 1000, p }; sc.reelSeenAdd(['BTC']); return sc.reelDisplayBundle(hourly, 'BTC', '1H'); };
  const ohlc = (b, i) => [b.t, b.o, b.h, b.l, b.c].map(a => a.at(i));
  tick('2026-11-27 07:30', 110);
  tick('2026-11-27 07:30', 95);   // same stamp, another price
  assert.deepEqual(ohlc(tick('2026-11-27 07:35', 104), -1), ['2026-11-27 07:00', 100, 110, 95, 104], 'the wick keeps every price seen');
  tick('2026-11-27 07:40', 200);  // off the level
  tick('2026-11-27 07:30', 200);  // ...and in the same slot as the spike: only it is left out
  let after = tick('2026-11-27 07:55', 105);
  assert.deepEqual(ohlc(after, -1), ['2026-11-27 07:00', 100, 110, 95, 105], 'a price off the level leaves no wick');
  after = tick('2026-11-27 08:00', 106);
  assert.deepEqual(ohlc(after, -2), ['2026-11-27 07:00', 100, 110, 95, 105], 'the closed bar keeps its last price and wick');
  assert.deepEqual(ohlc(after, -1), ['2026-11-27 08:00', 105, 106, 105, 106], 'the next bar opens where it closed');
  assert.equal(after._live, true);
  qs.q.BTC.t = '2026-11-27T07:50:00Z';   // a newer run: its candle has the earlier prices
  assert.deepEqual(ohlc(tick('2026-11-27 07:58', 103), -1), ['2026-11-27 07:00', 100, 105, 98, 103], 'a new run corrects the wick');

  // LIVE BARS ON 15m (2026-12-22): /bars fills the gap since the run.
  const S = v => ts(v) / 1000;
  const mk = t => ({ t, o: t.map(() => 100), h: t.map(() => 101), l: t.map(() => 99), c: t.map((_, i) => 100 + i), p: [2], ms: 1, mi: t.map((_, i) => i), m: [t.map(() => 100)] });
  const pub15 = { ...mk(['2026-12-22 09:00', '2026-12-22 09:15', '2026-12-22 09:30']), forming: { t: '2026-12-22 09:45', closes_at: '2026-12-22T10:00:00Z', o: 1, h: 1, l: 1, c: 1, m: [1] } };
  const rows = off => [['2026-12-22 09:00', 100], ['2026-12-22 09:15', 101], ['2026-12-22 09:30', 102], ['2026-12-22 09:45', 103], ['2026-12-22 10:00', 104], ['2026-12-22 10:15', 105]]
    .map(([t, c]) => [S(t), c + off, c + 1 + off, c - 1 + off, c + off]);
  const fill = (pub, bars, q = {}) => { live.__a = [pub, bars, q]; return vm.runInContext('reelWithLiveBars(__a[0], __a[1], 9e5, __a[2])', live); };
  vm.runInContext('var LIVE_FORMING_BAND = 0.25;', live);
  const was = JSON.stringify(pub15);
  for (const off of [0, 7]) {   // 7: a future above the cash level, taken off by the shared closes
    const f = fill(pub15, rows(off));
    assert.deepEqual([...f.t.slice(-2)], ['2026-12-22 09:45', '2026-12-22 10:00'], 'every finished bar since the run is added');
    assert.deepEqual([...f.c.slice(-2)], [103, 104]);
    assert.deepEqual([...f.m[0].slice(-2)], [102.5, 103.5], 'with its MA points');
    assert.deepEqual([f.forming.t, f.forming.c, f.forming.m[0], f.forming.closes_at], ['2026-12-22 10:15', 105, 104.5, '2026-12-22T10:30:00.000Z']);
    assert.equal(f.mi.length, f.m[0].length);
  }
  assert.equal(JSON.stringify(pub15), was, 'the published bundle is untouched');
  assert.equal(fill(pub15, rows(0).slice(0, 3)), pub15, 'nothing newer: as published');
  assert.equal(fill(pub15, rows(0).slice(4), { oh: [] }), pub15, 'a Capital.com index with no shared bar is left as published');
  assert.equal(fill(pub15, rows(900)).c.at(-1), 104, 'any level is matched on shared bars');
  assert.equal(fill(pub15, rows(900).slice(3)), pub15, 'off the level with nothing shared: not used');
  // Through the display: repaints redo it from the published bundle.
  Object.assign(live, { quotesData: { q: { X: {} } }, document: { hidden: false } });
  live.__rows = rows(0); vm.runInContext("liveBars.set('15m|X', { at: 1, bars: __rows })", live);
  price = null;
  let d15 = live.reelDisplayBundle(pub15, 'X', '15m');
  assert.equal(d15.t.at(-1), '2026-12-22 10:15');
  assert.equal(d15._base, pub15);
  assert.equal(live.reelDisplayBundle(d15, 'X', '15m').t.length, d15.t.length, 'a repaint adds nothing twice');
  assert.equal(live.reelDisplayBundle(pub15, 'X', '3H').t.at(-1), '2026-12-22 09:45', 'other timeframes are unchanged');

  const host = { innerHTML: 'old candles', _reelItem: { instrument_name: 'BTC' } };
  const item = { instrument_name: 'BTC', price: 123 };
  const bundle = { c: [100, 123] };
  const context = vm.createContext({
    chartFullName: 'BTC', timeframe: '30m', reelDataVersion: 'new publish',
    chartFullEl: () => ({ querySelector: () => host }),
    reelLoadChunk: async () => ({ BTC: bundle }), ovLoadHtf: async () => {},
    allData: [item], reelChartSvg: b => 'candles: ' + b.c.join(','),
    chartFullSyncButtons: () => {}, reelMatchPhoneStrokes: () => {},
  });
  vm.runInContext(code, context);
  await context.chartFullRefresh();
  assert.equal(host.innerHTML, 'candles: 100,123');
  assert.equal(host._reelItem, item);
  let finish;
  context.reelLoadChunk = () => new Promise(resolve => { finish = resolve; });
  const pending = context.chartFullRefresh();
  context.chartFullName = 'AAPL';
  host.innerHTML = 'AAPL candles';
  finish({ BTC: bundle });
  await pending;
  assert.equal(host.innerHTML, 'AAPL candles', 'Late response must not overwrite a different chart');
  assert.match(source, /renderAll\(\);\s+await chartFullRefresh\(\);/);
  console.log('Expanded chart refresh checks passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
