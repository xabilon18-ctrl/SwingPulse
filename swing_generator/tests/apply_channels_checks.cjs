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
  let seeded = null;
  for (const tf of ['D', '3H', '15m', '2m']) {
    await openChart(p, 'TEST', tf);
    await openMenu();
    await apply.click();
    const list = await saved(tf);
    assert.deepEqual(list.map(d => [d.role, d.strokeWeight]), [['previous', 1], ['current', 2]], tf + ' has both channels');
    // The widths pop up for the channel that is tapped, and go with a tap beside it
    // (user, 2027-01-01: "it's just taking space there ... let it pop up when I tap the channel").
    const widths = p.locator('#chartFull .reel-ch-widths'), read = async () => (await widths.locator('span').allTextContents()).join(' | ');
    assert.equal(await widths.count(), 0, tf + ' chart is free of the widths until a channel is tapped');
    await p.locator('#chartFull [data-act="draw-done"]').click();
    const spot = di => p.evaluate(di => {
      const host = document.querySelector('#chartFull .reel-chart').getBoundingClientRect();
      for (let y = host.top + 150; y < host.bottom - 90; y += 3) for (let x = host.left + 20; x < host.right - 80; x += 3) {
        const e = document.elementFromPoint(x, y), i = e && e.dataset && e.closest('#chartFull .reel-chart') ? e.dataset.di : undefined;
        if (di === null ? e && e.closest('#chartFull .reel-chart') && i === undefined : i === String(di)) return [x, y];
      }
      return null;
    }, di);
    for (const [di, want] of [[1, /^Width [\d.,]+( so far)? \| Previous [\d.,]+$/], [0, /^Width [\d.,]+ \| Current [\d.,]+( so far)?$/]]) {
      const at = await spot(di);
      if (!at) { assert.ok(tf !== 'D', 'a channel to tap on the Daily'); continue; }   // off the window
      await p.mouse.click(...at);
      assert.match(await read(), want, tf + ' tapped channel ' + di);
      const hit = await p.evaluate(() => { const box = e => e.getBoundingClientRect();
        return [...document.querySelectorAll('#chartFull [data-tools], #chartFull .cf-head, #chartFull .reel-foot')].filter(o => { const a = box(o);
          return a.width && [...document.querySelectorAll('#chartFull .reel-ch-widths')].some(w => { const c = box(w); return c.left < a.right && c.right > a.left && c.top < a.bottom && c.bottom > a.top; }); }).map(e => e.className); });
      assert.deepEqual(hit, [], tf + ' widths in the clear');
      if (di && tf === 'D' && process.env.WIDTH_SHOT) await p.screenshot({ path: process.env.WIDTH_SHOT });
      if (di && tf === 'D') {
        // Tapped, it takes a typed width, or the other channel's with one tap ("give me an option to tap on it and then type").
        const shape = async () => (await saved('D')).map(d => ({ up: d.up, dn: d.dn, w: Math.abs(d.up - d.dn) })), was = await shape(), box = p.locator('.reel-ch-box');
        seeded = await saved('D');
        await widths.click();
        await box.locator('input').fill('0');
        await box.locator('.is-set').click();
        assert.equal(await box.count(), 1, 'no width of nought');
        await box.locator('input').fill('40,5');
        await box.locator('.is-set').click();
        const typed = await shape();
        assert.ok(Math.abs(typed[1].w - 40.5) < 1e-6 && typed[1].up === was[1].up && typed[1].dn !== was[1].dn, 'typed; a falling channel keeps its upper edge: ' + JSON.stringify([was, typed]));
        assert.deepEqual(typed[0], was[0], 'the other channel is left alone');
        assert.match(await read(), /^Width 40\.50* \| Previous/);
        await widths.click();
        await box.locator('.is-same', { hasText: 'Same points' }).click();
        assert.ok(Math.abs((await shape())[1].w - was[0].w) < 1e-6, 'the same as the previous one');
        await p.locator('#chartFull [data-act="draw-undo"]').click();
        // "visually it looks bigger": the two as far apart across, on the screen, as each other.
        if (!(await widths.count())) await p.mouse.click(...await spot(1));
        await widths.click();
        if (process.env.BOX_SHOT) await p.screenshot({ path: process.env.BOX_SHOT });
        await box.locator('.is-same', { hasText: 'Same look' }).click();
        const across = await p.evaluate(() => [0, 1].map(di => {
          const ls = [...document.querySelectorAll(`#chartFull .reel-chart line[data-di="${di}"]`)].map(l => ['x1', 'y1', 'x2', 'y2'].map(k => +l.getAttribute(k)));
          const far = ls.map(([x1, y1, x2, y2]) => (y1 * (x2 - x1) - x1 * (y2 - y1)) / Math.hypot(x2 - x1, y2 - y1));
          return Math.max(...far) - Math.min(...far);
        }));
        assert.ok(across[0] > 5 && Math.abs(across[0] / across[1] - 1) < 0.01, 'the same size to the eye: ' + across);
        await p.locator('#chartFull [data-act="draw-undo"]').click();
        assert.ok(Math.abs((await shape())[1].w - 40.5) < 1e-6, 'Undo takes it back');
        if (!(await widths.count())) await p.mouse.click(...await spot(1));
        await p.locator('#chartFull [data-act="draw-lock"]').click();
        assert.ok(await widths.isDisabled(), 'a locked channel keeps its width');
        await p.locator('#chartFull [data-act="draw-lock"]').click();
      }
      await p.mouse.click(...await spot(null));
      assert.equal(await widths.count(), 0, tf + ' gone with a tap beside it');
    }
    await openMenu();
    await apply.click();
    assert.equal((await saved(tf)).length, 2, 'applying again replaces them');
  }

  // The user's own channel in one direction stays as drawn; only the other is placed.
  await openChart(p, 'TEST', 'D');
  const mine = await p.evaluate(seeded => {
    const all = JSON.parse(localStorage.getItem('sp-channels')), d = seeded[1];
    delete d.seed; delete d.role; delete d.own; d.up *= 2;
    all.TEST.D = [d];
    localStorage.setItem('sp-channels', JSON.stringify(all));
    return d;
  }, seeded);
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
