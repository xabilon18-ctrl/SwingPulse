const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Channels (user, 2026-12-01, phone screenshot of a VLO channel):
//  1. "In the glossy channel the bars and the MAs have to be on top": a
//     channel's coloured band and its glass are painted BELOW the moving
//     averages and the candles; its lines and handles stay above them.
//  2. "the middle ... has to always be in the middle and the points on each
//     side movable adjustable": the move square sits exactly halfway between
//     the two end dots, even when they are close together, and each end dot
//     still takes its own touch.
//  3. "add arrow in the channel for direction that can be switched on and
//     off", then one in each half, shorter, "multiple and a shade": the Arrow
//     switch stores `arrow: true` (off stores nothing) and draws short thin
//     arrows (2026-12-04, no halo, one colour with or without a fill) along both halves of the band, under
//     the price, pointing forward.
module.exports = async function checkChannelLayers(page) {
  const context = await page.context().browser().newContext({ viewport: { width: 390, height: 844 } });
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  await p.route('**/ma500/**', async route => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    let body = fs.existsSync(path.join(dataDir, rel)) ? fs.readFileSync(path.join(dataDir, rel)) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    await route.fulfill({ contentType: 'application/json', body });
  });
  // TEST's Daily bars end 2026-11-30 and trade 84 to 131. The two ends are a
  // few bars apart, so the square would have stepped aside before.
  const ch = { kind: 'channel', t1: '2026-09-01', p1: 110, t2: '2026-11-24', p2: 112, up: 22, dn: -22,
    fillOn: true, fillColor: '#3b82f6', fillA: 40, dash: true, strokeWeight: 1 };
  await p.addInitScript(s => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('sp-channels', JSON.stringify(s));
  }, { TEST: { D: [ch] } });
  await p.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
  await openChart(p, 'TEST', 'D');

  // 1. Layers.
  const order = await p.evaluate(() => {
    const svg = document.querySelector('#chartFull .reel-chart svg');
    const under = svg.querySelector('.reel-draw-under');
    const ma = svg.querySelector('.reel-native-ma'), bar = svg.querySelector('path[stroke="var(--reel-bar)"]');
    const line = svg.querySelector('.reel-draw .reel-ch-edge');
    const before = (a, b) => !!(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
    return { under: !!under, fillUnder: !!(under && under.querySelector('.reel-fill')), glassUnder: !!(under && under.querySelector('.reel-glass')),
      fillOver: !!svg.querySelector('.reel-draw .reel-fill'), underMa: before(under, ma), underBar: before(under, bar),
      lineOverBar: before(bar, line), lineOverMa: before(ma, line) };
  });
  assert.ok(order.fillUnder && order.glassUnder && !order.fillOver, 'the band and its glass are in the under-layer only: ' + JSON.stringify(order));
  assert.ok(order.underMa && order.underBar, 'the band is painted before the MAs and the candles: ' + JSON.stringify(order));
  assert.ok(order.lineOverBar && order.lineOverMa, 'the channel lines stay above the price: ' + JSON.stringify(order));

  // 2. Square in the middle; each end dot takes its own touch.
  await p.locator('#chartFull [data-act="channel"]').click();
  await p.waitForSelector('#chartFull .reel-draw [data-h="m"]');
  const h = await p.evaluate(() => {
    const svg = document.querySelector('#chartFull .reel-chart svg');
    const dot = id => svg.querySelector(`.reel-draw [data-h="${id}"]:not(.reel-ch-grab)`);
    const ctr = e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
    const a = ctr(dot('a')), b = ctr(dot('b')), m = ctr(dot('m'));
    const hit = pt => { const e = document.elementFromPoint(pt.x, pt.y); return e && e.dataset ? e.dataset.h : null; };
    return { a, b, m, gap: Math.abs(b.x - a.x), hitA: hit(a), hitB: hit(b), hitM: hit(m) };
  });
  assert.ok(h.gap < 84, 'the ends are close enough on screen that their full grab circles would overlap the square (the case that pushed it aside): ' + JSON.stringify(h));
  assert.ok(Math.abs(h.m.x - (h.a.x + h.b.x) / 2) < 0.6 && Math.abs(h.m.y - (h.a.y + h.b.y) / 2) < 0.6,
    'the move square is exactly halfway between the end dots: ' + JSON.stringify(h));
  assert.deepEqual([h.hitA, h.hitB, h.hitM], ['a', 'b', 'm'], 'each end dot and the square take their own touch: ' + JSON.stringify(h));

  // Dragging an end dot moves that end only.
  const before = await p.evaluate(() => JSON.parse(localStorage.getItem('sp-channels')).TEST.D[0]);
  await p.mouse.move(h.b.x, h.b.y);
  await p.mouse.down();
  await p.mouse.move(h.b.x + 8, h.b.y - 40, { steps: 6 });
  await p.mouse.up();
  const after = await p.evaluate(() => JSON.parse(localStorage.getItem('sp-channels')).TEST.D[0]);
  assert.ok(after.p2 > before.p2 && after.t1 === before.t1 && after.p1 === before.p1, 'the end dot drags its end: ' + JSON.stringify({ before, after }));

  // 3. Arrow switch.
  const toolbar = p.locator('#chartFull .reel-toolbar');
  if (await toolbar.evaluate(el => el.classList.contains('is-collapsed'))) await toolbar.locator('.reel-draw-fold').click();
  const styleTab = toolbar.locator('[data-act="draw-tab"][data-tab="style"]');
  if (await styleTab.count() && await styleTab.getAttribute('aria-selected') !== 'true') await styleTab.click();
  const sw = toolbar.locator('[data-act="draw-arrow"]');
  assert.equal(await p.locator('#chartFull .reel-ch-arrow').count(), 0, 'no arrow by default');
  assert.equal(await sw.getAttribute('aria-checked'), 'false', 'the Arrow switch starts off');
  await sw.click();
  await p.waitForSelector('#chartFull .reel-ch-arrow');
  const arrow = await p.evaluate(() => {
    const host = document.querySelector('#chartFull .reel-chart'), ctx = host._reelCtx;
    const d = document.querySelector('#chartFull .reel-ch-arrow-ink').getAttribute('d');
    const shafts = [...d.matchAll(/M([\d.-]+) ([\d.-]+)L([\d.-]+) ([\d.-]+)(?=M)/g)].map(m => m.slice(1).map(Number));
    const lastX = ctx.L.x0 + (ctx.b.c.length - 1) * ctx.bw + ctx.bw / 2;
    const g = document.querySelector('#chartFull .reel-ch-arrow'), bar = document.querySelector('#chartFull path[stroke="var(--reel-bar)"]');
    return { shafts, lastX, under: !!g.closest('.reel-draw-under'), beforeBars: !!(bar && (g.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING)), halo: !!document.querySelector('#chartFull .reel-ch-arrow-halo'),
      ink: getComputedStyle(document.querySelector('#chartFull .reel-ch-arrow-ink')).stroke,
      saved: JSON.parse(localStorage.getItem('sp-channels')).TEST.D[0].arrow, checked: document.querySelector('#chartFull [data-act="draw-arrow"]').getAttribute('aria-checked') };
  });
  assert.equal(arrow.saved, true, 'Arrow on is saved on the channel');
  assert.equal(arrow.checked, 'true', 'the switch shows on');
  assert.ok(arrow.shafts.length >= 2, 'several arrows, across both halves of the band: ' + JSON.stringify(arrow));
  // Thin, no halo, the channel's dark line colour, not white (user,
  // 2026-12-04: "The thickness on the arrows was not removed", "The white it
  // the white background is not visible").
  assert.ok(!arrow.halo && arrow.ink !== 'rgb(255, 255, 255)', 'a thin dark line with no halo: ' + JSON.stringify(arrow));
  // The same colour with a strong fill, a faint one and none (user,
  // 2026-12-04: "Has to be the same with or without background").
  // The Background switch and its Strength slider are on the Fill tab.
  const inkNow = () => p.evaluate(() => getComputedStyle(document.querySelector('#chartFull .reel-ch-arrow-ink')).stroke);
  const fillOn = () => p.evaluate(() => JSON.parse(localStorage.getItem('sp-channels')).TEST.D[0].fillOn);
  const fillSw = toolbar.locator('[data-act="draw-fill-toggle"]');
  await toolbar.locator('[data-act="draw-tab"][data-tab="fill"]').click();
  const strength = toolbar.locator('input[data-act="draw-fill-a"]');
  await strength.fill('50');
  assert.equal(await inkNow(), arrow.ink, 'a strong fill keeps the same arrow colour');
  await strength.fill('5');
  assert.equal(await inkNow(), arrow.ink, 'a faint fill keeps the same arrow colour');
  await strength.fill('40');
  const wasOn = await fillOn();
  await fillSw.click();
  await p.waitForFunction(on => !!JSON.parse(localStorage.getItem('sp-channels')).TEST.D[0].fillOn !== !!on, wasOn);
  await p.waitForFunction(() => document.querySelector('#chartFull .reel-ch-arrow'));
  assert.equal(await inkNow(), arrow.ink, 'with the fill switched the other way the arrow colour is the same');
  await fillSw.click();
  await p.waitForFunction(on => !!JSON.parse(localStorage.getItem('sp-channels')).TEST.D[0].fillOn === !!on, wasOn);
  await toolbar.locator('[data-act="draw-tab"][data-tab="style"]').click();
  assert.ok(arrow.shafts.every(([x1, y1, x2, y2]) => x2 > x1 && y2 < y1), 'a rising channel\'s arrows point up and forward in time: ' + JSON.stringify(arrow));
  assert.ok(arrow.under && arrow.beforeBars, 'the arrows are painted under the candles, in the under-layer: ' + JSON.stringify(arrow));
  await toolbar.locator('[data-act="draw-arrow"]').click();
  await p.waitForFunction(() => !document.querySelector('#chartFull .reel-ch-arrow'));
  assert.ok(!('arrow' in await p.evaluate(() => JSON.parse(localStorage.getItem('sp-channels')).TEST.D[0])), 'Arrow off stores no field');

  assert.deepEqual(errors, [], 'no page errors');
  await context.close();
  console.log('PASS: channel band under the price, square halfway between grabbable ends, direction arrow switch');
};
