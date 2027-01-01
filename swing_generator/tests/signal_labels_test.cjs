// Signal and swing labels on the chart (user, 2026-12-23: "I need just one to be
// circled"; "the congestion of these labels"). Runs app.js's own label code.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const src = fs.readFileSync(path.join(__dirname, '../webapp/static/js/app.js'), 'utf8');
const a = src.indexOf('const SG_TFS = new Set'), z = src.indexOf('  // Every chart on screen, the full-screen one included.');
assert.ok(a > 0 && z > a, 'the label code is where this test looks for it');
const make = tfOverlay => new Function('tfOverlay', `
  const SIGNAL_TF = '3H', timeframe = 'D', escText = s => s, showPrice = (name, v) => String(v), reelParseTs = t => Date.parse(t);
  const SIG_MA = { B1: 1, B2: 1, B3: 1, B4: 1, S1: 1, S2: 1, S3: 1, S4: 1 };
  ${src.slice(a, z)}; return sgSvg;`)(tfOverlay);
const day = i => new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10);
const N = 300;
const bundle = (sg, swings = [], coming = []) => ({
  t: Array.from({ length: N }, (_, i) => day(i)), c: Array(N).fill(100), h: Array(N).fill(105), l: Array(N).fill(95),
  sg, context: { asOf: day(N - 1), swings, coming } });
const draw = (b, bw, on = { sigLbl: 1, swLbl: 1 }, maxX = Infinity, hits = []) => {
  const svg = make(on)(b, b, { y: p => 1000 - p }, i => i * bw, 1, maxX, hits);
  const num = (s, k) => +new RegExp(` ${k}="([-\\d.]+)"`).exec(s)[1];
  return [...svg.matchAll(/(<rect [^>]*>)?<text ([^>]*)>([^<]*)</g)].map(m => {
    const x = num(' ' + m[2], 'x'), y = num(' ' + m[2], 'y'), fs = +/font-size:([\d.]+)/.exec(m[2])[1];
    const w = m[3].length * fs * 0.58, x0 = /anchor="middle"/.test(m[2]) ? x - w / 2 : x;
    return { text: m[3], x, ring: /sg-ring/.test(m[1] || ''), coming: /sg-coming-lbl/.test(m[2]),
      box: m[1] ? [num(m[1], 'x'), num(m[1], 'x') + num(m[1], 'width'), num(m[1], 'y'), num(m[1], 'y') + num(m[1], 'height')]
        : [x0, x0 + w, y - fs * 0.75, y + fs * 0.2] };
  });
};
const apart = (ls, what) => ls.forEach((p, i) => ls.slice(i + 1).forEach(q => assert.ok(
  p.box[0] >= q.box[1] || p.box[1] <= q.box[0] || p.box[2] >= q.box[3] || p.box[3] <= q.box[2],
  `${what}: ${p.text} and ${q.text} overlap`)));

// The ring sits just right of the last candle and a little above its price
// (user, 2026-12-23, a dot on US100 Daily), wherever the signal fired.
const LAST = N - 1;
const beside = (l, bw, what) => {
  assert.ok(l.ring && l.box[0] > LAST * bw && l.box[0] < LAST * bw + 20, `${what}: ringed, just right of the last candle`);
  assert.ok(l.box[3] <= 1000 - 100 && l.box[3] > 1000 - 100 - 20, `${what}: just above the price`);
};
// US100 Daily, 23 Dec 2026: three B3s close together. Zoomed out, only the newest, ringed.
const b3 = bundle([[200, 'B3'], [228, 'B3'], [239, 'B3']]);
let hits = [], got = draw(b3, 0.5, undefined, Infinity, hits);
assert.deepEqual(got.map(l => l.text), ['B3'], 'one B3');
beside(got[0], 0.5, 'B3');
assert.deepEqual(hits.map(h => [h.code, h.at]), [['B3', day(239)]], 'a tap on it knows when it fired');
// Zoomed in, the earlier ones are back at their candles, without a ring.
got = draw(b3, 8);
assert.deepEqual(got.filter(l => !l.ring).map(l => l.x).sort(), [200 * 8, 228 * 8]);
assert.equal(got.filter(l => l.ring).length, 1);
// Zoomed in past the candle it fired on, the ring stays.
const cut = Object.fromEntries(['t', 'c', 'h', 'l'].map(k => [k, b3[k].slice(-20)]));
got = draw({ ...b3, ...cut, sg: [], context: { ...b3.context, events: null } }, 8);
assert.equal(got.length, 0);
{
  const svg = make({ sigLbl: 1 })(cut, b3, { y: p => 1000 - p }, i => i * 8, 1, 400);
  assert.ok(/sg-ring/.test(svg) && />B3</.test(svg), 'the active signal is always on screen with the last candle');
}
// An older run away from the active signal is still one label at its first bar.
got = draw(bundle([[50, 'S4'], [52, 'S4'], [200, 'B3']]), 4);
assert.deepEqual(got.filter(l => !l.ring).map(l => [l.text, l.x]), [['S4', 200]]);
// No room right of the last candle, or that candle not on screen: at its own candle.
for (const [b, maxX] of [[b3, LAST * 8 + 5], [{ ...b3, context: { ...b3.context, asOf: day(N + 5) } }, Infinity]]) {
  const l = draw(b, 8, undefined, maxX).find(q => q.ring);
  assert.equal(l.x, 239 * 8);
  assert.ok(l.box[3] - (1000 - 95) < 60, 'just under its low');
}

// B2/S2 bunched together are one label with a count, at the newest. Never
// ringed, no age. Any other signal in between starts a new bunch.
const b2s = bundle([[90, 'B3'], [100, 'B2'], [106, 'B2'], [112, 'B2'], [200, 'B2'], [206, 'B2'], [220, 'B3']]);
const texts = (b, bw) => draw(b, bw).filter(l => l.text.startsWith('B2')).map(l => l.text).sort();
assert.deepEqual(texts(b2s, 2), ['B2 ×2', 'B2 ×3']);
assert.deepEqual(texts(b2s, 20), ['B2', 'B2', 'B2', 'B2', 'B2'], 'zoomed in, one label each');
assert.deepEqual(texts(bundle([[100, 'B2'], [103, 'S1'], [106, 'B1'], [109, 'B2'], [111, 'B2'], [290, 'B3']]), 2), ['B2', 'B2 ×2'], 'not across a new trend');
assert.equal(draw(bundle([[100, 'B2'], [103, 'B2']]), 2).filter(l => l.ring).length, 0, 'a B2 is never ringed');
// US100: B2s of July to September, the B3 of 18 Dec, a B2 one candle later.
const us = bundle([[180, 'B2'], [190, 'B2'], [200, 'B2'], [210, 'B5'], [280, 'B3'], [281, 'B2']]);
got = draw(us, 0.5);
assert.deepEqual(got.filter(l => l.ring).map(l => l.text), ['B3'], 'the B3 stays the active signal');
assert.deepEqual(texts(us, 0.5), ['B2 ×3'], 'the count is the older bunch only; the new B2 waits for a zoom');
assert.deepEqual(texts(us, 40), ['B2', 'B2', 'B2', 'B2'], 'zoomed in, it is there');

got = draw(bundle([[298, 'B4']]), 2, undefined, 610);
assert.ok(got[0].box[1] <= 610, 'a label at the right edge is not cut off');

// Both switches on, crowded: nothing overlaps at any zoom, and there is one ring.
const crowded = bundle(
  [[180, 'B5'], [184, 'S3'], [186, 'B4'], [190, 'B3'], [195, 'B2'], [201, 'B2'], [207, 'B2'], [215, 'B5'], [228, 'B3'], [239, 'B3'], [297, 'B4']],
  [[170, 1], [176, 1, 1], [181, 2], [185, 2, 1], [210, 3], [214, 3, 1], [230, 4], [236, 4, 1]]
    .map(([i, n, r]) => ({ at: day(i), kind: 'top', n, price: 105, retest: !!r })),
  [{ code: 'S1', level: 95, pending: true, candles: 3 }, { code: 'B4', level: 95, pending: true }]);
for (const bw of [0.3, 0.5, 1, 2, 4, 8, 16]) {
  got = draw(crowded, bw);
  apart(got, `${bw} px a bar`);
  assert.equal(got.filter(l => l.ring).length, 1, `${bw}: one ring`);
  assert.equal(got.filter(l => l.coming).length, 2, `${bw}: both coming signals`);
}
// A candle never runs through a label: a spike beside a signal pushes it past.
const spike = bundle([[150, 'S3'], [290, 'B5']]);
spike.h[152] = 160;
const s3 = draw(spike, 4).find(l => l.text === 'S3');
const under = [...Array(N).keys()].filter(i => i * 4 >= s3.box[0] && i * 4 <= s3.box[1]).map(i => 1000 - spike.h[i]);
assert.ok(under.length && Math.min(...under) >= s3.box[3], 'S3 is above every candle under it');

// US100 Daily, 23 Dec 2026: a deep low a few candles before a B3 pushed its
// label down to MA500, where a B4 belongs. It stays at its own candle.
const deep = bundle([[239, 'B3'], [290, 'B5']]);
for (let i = 215; i < 225; i++) deep.l[i] = -200;
for (const bw of [0.3, 0.5, 1, 2, 4, 8]) {
  const l = draw(deep, bw).find(q => q.text === 'B3');
  assert.ok(l.box[3] - (1000 - 95) < 60, `${bw}: B3 is at its own low, not the older one`);
}
// Tops close together: the highest is labelled, never stacked over another's peak.
const tops = bundle([], [[200, 10, 160], [230, 11, 140], [250, 12, 180]].map(([i, n, price]) => ({ at: day(i), kind: 'top', n, price })));
for (const [i, h] of [[200, 160], [230, 140], [250, 180]]) tops.h[i] = h;
for (const bw of [0.3, 0.5, 1, 2, 4, 8]) {
  got = draw(tops, bw);
  assert.ok(got.some(l => l.text === 'Top (12th)'), `${bw}: the highest top shows`);
  for (const l of got) {
    const [i, h] = { 'Top (10th)': [200, 160], 'Top (11th)': [230, 140], 'Top (12th)': [250, 180] }[l.text];
    assert.ok(l.box[0] <= i * bw + 1 && l.box[1] >= i * bw - 1, `${bw}: ${l.text} is over its own peak`);
    assert.ok(1000 - h - l.box[3] < 30, `${bw}: ${l.text} is near its own peak`);
  }
}
assert.equal(draw(tops, 8).length, 3, 'zoomed in, all three tops show');

const swingTexts = draw(crowded, 40).map(l => l.text);
assert.equal(swingTexts.filter(t => t === 'retest').length, 4, 'zoomed in, every retest shows');
assert.equal(swingTexts.filter(t => t.startsWith('Top')).length, 4, 'zoomed in, every top shows');
apart(draw(crowded, 1, { swLbl: 1 }), 'swings alone');
assert.deepEqual(draw(crowded, 4, {}), [], 'both switches off: nothing');
// WHAT EACH SIGNAL MEANS (2026-12-26): one table in the app, its Daily copy in
// publish.py, and both in the words of HOW_I_READ_THE_MARKET.md.
const sw = src.slice(src.indexOf('  const SIG_WHAT = {'), src.indexOf('  function verdictOf('));
const sigWhat = new Function(`const SIGNAL_TF = '3H', timeframe = 'D';${sw}; return sigWhat;`)();
const py = fs.readFileSync(path.join(__dirname, '../webapp/publish.py'), 'utf8');
for (const code of ['B1', 'B2', 'B3', 'B4', 'S1', 'S2', 'S3', 'S4'])
  assert.ok(py.includes(`    '${code}': '${sigWhat(code, 'D')}',`), `${code} reads the same in app.js and publish.py`);
assert.match(sigWhat('B1', '3H'), /16 3H candles/);
for (const [where, text] of [['app.js', src], ['publish.py', py]])
  assert.doesNotMatch(text, /(crossed|closed) (above|below) all (three )?MAs|setup fails/, `${where} describes today's rules`);
// A row's signal: never B5/S5, and B2/S2 only on the candle it fires.
const at0 = src.indexOf('  function workflowRowValues()'), rv = src.slice(at0, src.indexOf('\n  }\n', at0) + 4);
const rowFor = events => new Function('events', `
  const SIGNAL_TF = '3H', SIGNAL_PREFIX = 'h3_', channelTrend = { workflow_version: 1 }, reelParseTs = t => Date.parse(t), allData = [{}];
  const SPTrendContext = { snapshot: () => ({ direction: 'UPTREND', asOf: '2026-12-24', close: 9, mas: {}, events }) };
  ${rv}; workflowRowValues(); return allData[0];`)(events);
const ev = (code, at) => ({ code, at, price: 5 });
let row = rowFor([ev('B4', '2026-12-01'), ev('B2', '2026-12-10'), ev('B5', '2026-12-24')]);
assert.deepEqual([row.last_signal, row.last_signal_type, row.last_signal_price, row.primary_signal], ['B4', 'B4', 5, '']);
assert.equal(row.h3_confirmation_status, '3H direction: uptrend');
row = rowFor([ev('B4', '2026-12-01'), ev('B2', '2026-12-24')]);
assert.deepEqual([row.last_signal, row.primary_signal], ['B2', 'B2'], 'a B2 shows while it is new');
// The track record shows when it was tested on the rules in use.
assert.match(src, /params\?\.engine === sigRes\.data\[0\]\.signal_rule_version/);
console.log('signal labels: OK');
