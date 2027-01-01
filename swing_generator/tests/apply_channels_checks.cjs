const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const T = require('../webapp/static/js/modules/trend-channels.js');

// Apply channels (user, 2026-12-29): the current and the previous trend's
// channel on Daily, 3H, 15m and 2m, never over the user's own, and their widths.
function rules() {
  // A cross that fails (two closes in a row back) is no trend; one that stands is.
  const m = new Array(60).fill(10), c = m.map((_, i) => i < 10 ? 11 : i < 15 ? 9 : i < 30 ? 11 : 9);
  assert.deepEqual(T.trends(c, m, 20), [{ i: 0, d: 1, at: 0 }, { i: 30, d: -1, at: 50 }]);
  assert.equal(T.trends(c.slice(0, 50), m, 20).length, 1, '20 candles after the cross, not 19');
  assert.equal(T.trends(c.slice(0, 51), m, 20).length, 2);

  // Up for 700 candles, then down for 80: the fall is still short of the rise.
  const close = []; for (let i = 0; i < 1320; i++) close.push(i < 600 ? 400 - i * 0.3 : i < 1240 ? 220 + (i - 600) * 0.5 : 540 - (i - 1240) * 2.5);
  const b = { t: close.map((_, i) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10)), c: close, h: close.map(v => v + 1), l: close.map(v => v - 1) };
  const { current, previous } = T.place(b, 'D');
  assert.ok(T.rising(previous) && !T.rising(current), 'one each way');
  assert.deepEqual([current.strokeWeight, previous.strokeWeight], [2, 1], 'current bold, previous not');
  const ma = T.average(close, 500), end = close.length - 1, k = b.t.indexOf(previous.t2);
  assert.ok(Math.abs(previous.p2 + previous.dn - ma[k]) < 1e-6, 'the previous lower edge meets MA500 where its trend ended');
  const slope = (previous.p2 - previous.p1) / (k - b.t.indexOf(previous.t1));
  assert.ok(Math.abs(slope - 0.5) < 0.05, 'and runs parallel to MA500, 0.5 a candle: ' + slope);
  assert.ok(Math.abs(current.p2 + current.up - ma[end]) < 1e-6, 'the current upper edge meets MA500 on the last candle');
  assert.ok(current.own < T.width(current) && Math.abs(T.width(current) - T.width(previous)) < 1e-6, 'a young trend is drawn at the previous width and keeps its own');
  // A fall whose price had turned up again by the next B1 still gets its channel.
  const v = []; for (let i = 0; i < 1500; i++) v.push(i < 700 ? 100 + i * 0.5 : i < 760 ? 450 - (i - 700) * 5 : i < 1100 ? 150 + (i - 760) * 0.75 : 405 + (i - 1100) * 0.5);
  const dip = T.place({ t: v.map((_, i) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10)), c: v, h: v.map(x => x + 1), l: v.map(x => x - 1) }, 'D');
  assert.ok(dip.previous && !T.rising(dip.previous) && T.rising(dip.current), 'both are placed');
  assert.deepEqual(T.place(b, '1H'), { current: null, previous: null });

  // THE MINUTE CHARTS follow price, not a flat MA500 (user, 2026-12-31, US100
  // 15m): a fall, a rise that goes flat, a dip just under MA500, then the turn.
  const w = []; for (let i = 0; i < 2300; i++) w.push(i < 700 ? 400 - i * 0.2 : i < 1300 ? 260 + (i - 700) * 0.4 : i < 1900 ? 500 - (i - 1300) * 0.02 : i < 1960 ? 474 : i < 2060 ? 495 : 495 - (i - 2060) * 0.5);
  const bars = n => ({ t: w.slice(0, n).map((_, i) => new Date(Date.UTC(2020, 0, 1) + i * 9e5).toISOString().slice(0, 16).replace('T', ' ')),
    c: w.slice(0, n), h: w.slice(0, n).map(v => v + 1), l: w.slice(0, n).map(v => v - 1) });
  const day = bars(2300), got = T.place(day, '15m'), at = t => day.t.indexOf(t);
  const steep = d => (d.p2 - d.p1) / (at(d.t2) - at(d.t1));
  assert.ok(T.rising(got.previous) && !T.rising(got.current), 'the rise, then the fall');
  assert.equal(at(got.previous.t1), 700, 'the rise is measured from its low, through the dip under MA500');
  assert.ok(steep(got.previous) > 0.1, 'and is not flat: ' + steep(got.previous));
  assert.equal(at(got.current.t1), 1300, 'the fall from its high');
  for (const [d, side] of [[got.previous, 'dn'], [got.current, 'up']])
    for (let i = at(d.t1) + (at(d.t2) - at(d.t1) >> 2); i <= at(d.t2); i++) {
      const edge = d.p1 + d[side] + steep(d) * (i - at(d.t1));
      assert.ok(side === 'dn' ? day.l[i] >= edge - 1e-6 : day.h[i] <= edge + 1e-6, 'price stays inside the ' + side + ' edge at ' + i);
    }
  // A trend once counted is never taken back by later candles.
  let known = [];
  for (let n = 600; n <= 2300; n += 25) {
    const list = T.list(bars(n), '15m').map(t => t.i + ':' + t.d);
    assert.deepEqual(list.slice(0, known.length), known, 'at ' + n);
    known = list;
  }
}

module.exports = async function checkApplyChannels(page) {
  rules();
  const context = await page.context().browser().newContext({ viewport: { width: 390, height: 844 } });
  const p = await context.newPage(), errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  // 2m bars come from the cron Worker: a rise, then a fall of 80 bars.
  const nowS = Date.now() / 1000;
  let again = false;   // the fall has turned up again: one more trend
  await p.route('**/swingpulse-cron.xabilon18.workers.dev/**', route => {
    const u = new URL(route.request().url()), headers = { 'access-control-allow-origin': '*' };
    if (u.pathname !== '/hist') return route.fulfill({ contentType: 'application/json', headers, body: '{}' });
    const len = 120, newest = Math.floor(nowS / len) * len;
    const t = Array.from({ length: 1500 }, (_, i) => newest - (1499 - i) * len);
    const c = t.map((_, i) => again ? 83 + i * 0.01 - Math.max(0, Math.min(i, 1340) - 1240) * 0.1 + Math.max(0, i - 1340) * 0.09
      : 100 - (1499 - i) * 0.01 - Math.max(0, i - 1419) * 0.1);
    return route.fulfill({ contentType: 'application/json', headers, body: JSON.stringify({ chart: { result: [{ timestamp: t, meta: {},
      indicators: { quote: [{ open: c, high: c.map(v => v + 0.1), low: c.map(v => v - 0.1), close: c }] } }] } }) });
  });
  await p.route('**/ma500/**', async route => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    if (rel === 'quotes.json') return route.fulfill({ contentType: 'application/json',
      body: JSON.stringify({ q: { TEST: { p: 92, pc: 92, t: new Date((nowS - 3600) * 1000).toISOString(), y: 'TEST-Y', b: 0 } } }) });
    let body = fs.existsSync(path.join(dataDir, rel)) ? fs.readFileSync(path.join(dataDir, rel)) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    await route.fulfill({ contentType: 'application/json', body });
  });
  await p.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  const skip = async () => { if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click(); };
  await skip();
  const apply = p.locator('#chartFull [data-act="channels-apply"]');
  const saved = tf => p.evaluate(tf => (JSON.parse(localStorage.getItem('sp-channels') || '{}').TEST || {})[tf] || [], tf);
  const openMenu = async () => {
    if (await apply.isVisible().catch(() => false)) return;
    if (!(await p.locator('#chartFull [data-tools]').isVisible())) await p.locator('#chartFull [data-act="channel"]').click();
    if (!(await apply.isVisible())) await p.locator('#chartFull [data-act="draw-tools-toggle"]').first().click();
    await apply.waitFor({ state: 'visible' });
  };
  for (const tf of ['D', '3H', '15m', '2m']) {
    await openChart(p, 'TEST', tf);
    await openMenu();
    await apply.click();
    const list = await saved(tf);
    assert.deepEqual(list.map(d => [d.role, d.strokeWeight]), [['previous', 1], ['current', 2]], tf + ' has both channels');
    assert.match((await p.locator('#chartFull .reel-ch-widths').allTextContents()).join(' | '), /^Channel width [\d.,]+( so far)? \| Previous [\d.,]+ · now \d+% of it$/);
    // Clear of the drawing toolbar, the header and the footer (user, 2027-01-01: "It's covered").
    const clear = await p.evaluate(() => { const box = q => document.querySelector('#chartFull ' + q).getBoundingClientRect();
      const hit = [...document.querySelectorAll('#chartFull .reel-ch-widths')].flatMap(e => { const w = e.getBoundingClientRect();
        return ['[data-tools]', '.cf-head', '.reel-foot'].filter(q => { const o = box(q); return o.width && w.left < o.right && w.right > o.left && w.top < o.bottom && w.bottom > o.top; }); });
      return { tools: box('[data-tools]').width, hit, size: box('.reel-ch-widths').height }; });
    assert.ok(clear.tools > 0 && !clear.hit.length && clear.size >= 13, tf + ' widths in the clear with the toolbar open: ' + JSON.stringify(clear));
    await openMenu();
    await apply.click();
    assert.equal((await saved(tf)).length, 2, 'applying again replaces them');
  }

  // A busy chart, as on the user's US100 2m: ladder percentages, overlay MA names, a
  // hidden position's button and the toolbar. Nothing lies on the widths.
  const plain = await p.evaluate(() => {
    const was = localStorage.getItem('sp-channels'), all = JSON.parse(was), t = all.TEST['2m'][1].t1;
    const ladder = { kind: 'ladder', p1: 85, p4: 175, strokeWeight: 2, link: 'Lbusy', home: 'Y', tfs: ['2m', 'Y'] };
    all.TEST.Y = [ladder]; all.TEST['2m'].push({ ...ladder });
    all.TEST['2m'].push({ kind: 'pos', t, p: 95, sl: 94, tp: 97 });
    localStorage.setItem('sp-channels', JSON.stringify(all));
    localStorage.setItem('sp-pos-hidden', '1');
    localStorage.setItem('sp-overlay', JSON.stringify({ v: 2, set: 'std', layers: {}, htf: { '2m': { D: true, W: true, M: true } } }));
    return was;
  });
  await p.reload({ waitUntil: 'networkidle' });
  await skip();
  await openChart(p, 'TEST', '2m');
  await openMenu();
  await p.locator('#chartFull .reel-pos-hidden').waitFor();
  const busy = await p.evaluate(() => {
    const all = q => [...document.querySelectorAll('#chartFull ' + q)], box = e => e.getBoundingClientRect();
    const ws = all('.reel-ch-widths'), rest = [...all('.reel-chart svg text:not(.reel-ch-widths)'), ...all('.reel-pos-hidden'), ...all('[data-tools]')];
    const hit = rest.filter(e => { const o = box(e); return o.width && ws.some(x => { const w = box(x); return w.left < o.right && w.right > o.left && w.top < o.bottom && w.bottom > o.top; }); });
    return { lines: ws.length, left: Math.min(...ws.map(w => box(w).left)), ladder: all('.reel-ladder-sublbl').length, names: all('.reel-ov-edge').length, hit: hit.map(e => e.textContent.trim().slice(0, 30)) };
  });
  assert.ok(busy.lines === 2 && busy.ladder > 2 && busy.names > 0 && !busy.hit.length && busy.left > 0, 'a busy chart keeps the widths clear: ' + JSON.stringify(busy));
  if (process.env.BUSY_SHOT) await p.screenshot({ path: process.env.BUSY_SHOT });
  await p.evaluate(was => { localStorage.setItem('sp-channels', was); localStorage.setItem('sp-pos-hidden', '0'); localStorage.removeItem('sp-overlay'); }, plain);
  await p.reload({ waitUntil: 'networkidle' });
  await skip();

  // The user's own channel in one direction stays as drawn; only the other is placed.
  await openChart(p, 'TEST', 'D');
  const mine = await p.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('sp-channels')), d = all.TEST.D[1];
    delete d.seed; delete d.role; delete d.own; d.up *= 2;
    all.TEST.D = [d];
    localStorage.setItem('sp-channels', JSON.stringify(all));
    return d;
  });
  await p.reload({ waitUntil: 'networkidle' });
  await skip();
  await openChart(p, 'TEST', 'D');
  await openMenu();
  await apply.click();
  const both = await saved('D');
  assert.deepEqual(both[0], mine, 'the user\'s channel is untouched');
  assert.deepEqual(both.slice(1).map(d => d.role), ['previous']);

  // A Daily channel also shown on 3H is not the 3H trend: both are still placed.
  await p.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('sp-channels')), d = { ...all.TEST.D[0], link: 'Ltest', tfs: ['D', '3H'] };
    all.TEST = { D: [d], '3H': [{ ...d }] };
    localStorage.setItem('sp-channels', JSON.stringify(all));
  });
  await p.reload({ waitUntil: 'networkidle' });
  await skip();
  await openChart(p, 'TEST', '3H');
  await openMenu();
  await apply.click();
  assert.deepEqual((await saved('3H')).map(d => d.role || d.link), ['Ltest', 'previous', 'current']);

  // A NEW TREND ROLLS THE PAIR FORWARD on 2m and 15m, the user's own locked
  // channels too, and nothing else (user, 2026-12-29).
  const iso = back => new Date((Math.floor(nowS / 120) - back) * 120e3).toISOString().slice(0, 16).replace('T', ' ');
  const line = (up, extra) => ({ kind: 'channel', t1: iso(400), p1: 95, t2: iso(200), p2: up ? 97 : 93, up: 1, dn: -1, strokeWeight: 2, locked: true, ...extra });
  const others = [line(true, { strokeWeight: 3, id: 'thick' }), line(true, { link: 'Lroll', tfs: ['D', '2m'], t1: '2020-01-01', t2: '2020-06-01', id: 'daily' }), { kind: 'line', t1: iso(300), p1: 95, t2: iso(200), p2: 96, id: 'line' }];
  const put = async (tf, pair) => {
    await p.evaluate(([tf, list]) => localStorage.setItem('sp-channels', JSON.stringify({ TEST: { [tf]: list } })), [tf, others.concat(pair)]);
    await p.reload({ waitUntil: 'networkidle' });
    await skip();
    await openChart(p, 'TEST', tf);
    await p.waitForTimeout(300);
    return (await saved(tf)).filter(d => !['thick', 'daily', 'line'].includes(d.id));
  };
  const pair = seen => [line(false, { id: 'down', seen }), line(true, { id: 'up', seen })];
  let rolled = await put('2m', pair(iso(10)));
  assert.deepEqual(rolled.map(d => d.id), ['down', 'up'], 'no new trend: nothing changes');
  rolled = await put('2m', pair(iso(120)));
  assert.deepEqual(rolled.map(d => d.id || d.role), ['up', 'current'], 'one new trend: the oldest goes, the current one becomes the previous');
  assert.deepEqual([rolled[0].p1, rolled[0].p2, rolled[0].strokeWeight, rolled[1].strokeWeight], [95, 97, 1, 2], 'where the user drew it, Thin; the new one Medium');
  assert.ok(!T.rising(rolled[1]), 'the new trend is the fall');
  const kept = (await saved('2m')).filter(d => d.id && d.id !== 'up');
  assert.deepEqual(kept.map(d => d.id).sort(), ['daily', 'line', 'thick'], 'every other drawing stays');
  // Undo gives the old pair back, and it is not replaced again.
  await p.locator('#chartFull [data-act="channel"]').click();
  await p.locator('#chartFull [data-act="draw-undo"]').first().click();
  const pairNow = async () => (await saved('2m')).filter(d => ['down', 'up'].includes(d.id)).length;
  assert.equal(await pairNow(), 2, 'Undo brings both back');
  await p.reload({ waitUntil: 'networkidle' });
  await skip();
  await openChart(p, 'TEST', '2m');
  await p.waitForTimeout(300);
  assert.equal(await pairNow(), 2, 'and they stay');
  again = true;
  rolled = await put('2m', pair(iso(400)));
  assert.deepEqual(rolled.map(d => d.role), ['previous', 'current'], 'two new trends: both are replaced');
  assert.ok(T.rising(rolled[1]) && !T.rising(rolled[0]));
  rolled = await put('2m', []);
  assert.equal(rolled.length, 0, 'a chart without channels gets none');
  rolled = await put('D', [line(false, { id: 'down', seen: '2020-01-01' })]);
  assert.deepEqual(rolled.map(d => d.id), ['down'], 'never on Daily');

  // Not offered on the long charts.
  await openChart(p, 'TEST', 'M');
  assert.equal(await apply.count(), 0, 'no Apply channels on Monthly');
  assert.deepEqual(errors, []);
  await context.close();
};
if (require.main === module) (async () => {
  const browser = await require('playwright').chromium.launch();
  await module.exports(await browser.newPage());
  await browser.close();
  console.log('apply channels: ok');
})().catch(e => { console.error(e); process.exit(1); });
