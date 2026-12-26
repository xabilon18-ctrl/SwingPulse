const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const openChart = require('./chart_open.cjs');

// Laptop / iPad chart (user, 2026-12-26): the chart fills its box behind a
// clear header and footer; dates between the grid lines; the watchlist beside
// the expanded chart; left / right arrow keys step through it; Term on 6H.
module.exports = async function checkDesktopClear(page) {
  const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  // A second instrument, a copy of the fixture's one, so there is a next chart.
  await p.route('**/ma500/**', async route => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    let body = fs.existsSync(path.join(dataDir, rel)) ? fs.readFileSync(path.join(dataDir, rel)) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    if (/^signals\.json$|^chart\/.*\.json$/.test(rel)) {
      const q = JSON.parse(body);
      if (rel === 'signals.json' && q) q.data.push({ ...q.data[0], instrument_name: 'TEST2' });
      if (q && q.chunks && 'TEST' in q.chunks) q.chunks.TEST2 = q.chunks.TEST;
      if (q && q.data && q.data.TEST) q.data.TEST2 = q.data.TEST;
      body = Buffer.from(JSON.stringify(q));
    }
    await route.fulfill({ contentType: 'application/json', body });
  });
  await p.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
  assert.equal(await p.locator('.logo-text').evaluate(e => getComputedStyle(e).webkitTextFillColor), 'rgb(17, 17, 17)', 'SwingPulse is black');
  await openChart(p, 'TEST', 'D');
  const full = p.locator('#chartFull'), drawn = () => p.waitForTimeout(350);
  const look = () => p.evaluate(() => {
    const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); };
    const h = document.querySelector('#chartFullHost');
    const labels = [...h.querySelectorAll('.reel-tgrid-lbl, .reel-tgrid-sub')].map(e => ({ t: e.textContent, sub: e.classList.contains('reel-tgrid-sub'), size: getComputedStyle(e).fontSize, b: e.getBoundingClientRect() })).sort((a, b) => a.b.x - b.b.x);
    return { box: r('#chartFull'), host: r('#chartFullHost'), head: r('#chartFull > .cf-head'), foot: r('#chartFull > .reel-foot'),
      bg: ['.cf-head', '.reel-foot'].map(s => { const c = getComputedStyle(document.querySelector('#chartFull > ' + s)); return c.backgroundColor + c.backgroundImage; }),
      name: document.getElementById('chartFull').dataset.name,
      subs: labels.filter(l => l.sub).map(l => l.t), mains: labels.filter(l => !l.sub).map(l => l.t), sizes: [...new Set(labels.map(l => l.size))],
      clash: labels.some((l, i) => i && l.b.left < labels[i - 1].b.right + 2) };
  });
  const clear = (l, what) => {
    assert.deepEqual(l.host.map((v, i) => Math.abs(v - l.box[i]) <= 1), [true, true, true, true], what + ': the chart fills its box ' + JSON.stringify(l));
    assert.ok(l.bg.every(b => b === 'rgba(0, 0, 0, 0)none'), what + ': no panel behind the header or footer: ' + l.bg);
    assert.equal(l.clash, false, what + ': no two dates touch');
    assert.equal(l.sizes.length, 1, what + ': the dates in between are the same size');
  };
  clear(await look(), 'workspace');
  await full.locator('[data-act="desktop-expand"]').click(); await drawn();
  clear(await look(), 'expanded');
  // The chart can be dragged through the empty part of the header.
  assert.equal(await p.evaluate(() => !!document.elementFromPoint(innerWidth * 0.6, 20).closest('.reel-chart')), true, 'the header lets the chart be dragged');

  // Every grid gets dates in between where they fit.
  const grid = async code => {
    await full.locator('[data-act="grid-menu"]').first().click();
    await p.locator(`.reel-grid-menu [data-act="time-grid-set"][data-division="${code}"]`).click();
    if (await p.locator('.reel-grid-menu').count()) await p.locator('.reel-grid-menu .reel-grid-x').click();
    await drawn();
    return look();
  };
  for (const code of ['H', 'Y', 'T']) {
    const l = await grid(code); clear(l, 'Daily ' + code);
    assert.ok(l.subs.length > 2, `Daily ${code}: dates between the lines ${JSON.stringify(l.subs)}`);
  }
  await p.evaluate(() => window.SP.setTimeframe('6H')); await drawn();
  const q = await grid('Q'); clear(q, '6H Q');
  assert.ok(q.subs.length && q.subs.every(t => /^(Feb|Mar|May|Jun|Aug|Sept?|Nov|Dec)$/.test(t)), 'a quarter shows its other months: ' + JSON.stringify(q.subs));
  const m = await grid('M'); clear(m, '6H M');
  assert.ok(m.subs.length > 2 && m.subs.every(t => /^\d{1,2} [A-Z][a-z]{2,3}$/.test(t)), 'a month shows days: ' + JSON.stringify(m.subs));
  const term = await grid('T'); clear(term, '6H T');
  assert.equal(await p.evaluate(() => document.querySelector('#chartFull [data-cf-grid]').textContent.includes('T')), true, '6H takes the term grid');
  await full.locator('[data-act="grid-menu"]').first().click();
  const codes = await p.locator('.reel-grid-menu [data-act="time-grid-set"]').evaluateAll(b => b.map(e => e.dataset.division));
  assert.equal(codes.indexOf('T'), codes.indexOf('Y') + 1, 'Term sits right after Year: ' + codes);
  await p.locator('.reel-grid-menu .reel-grid-x').click();

  // The watchlist floats over the expanded chart; the chart keeps the screen.
  const side = p.locator('#desktopChartWatchlist');
  assert.equal(await side.isVisible(), false, 'closed until asked for');
  await full.locator('[data-act="desktop-list-toggle"]').click(); await drawn();
  assert.equal(await side.isVisible(), true);
  const sb = await side.boundingBox(), cb = await full.boundingBox();
  assert.deepEqual([cb.x, cb.width], [0, 1440], 'the chart keeps the whole width');
  const gap = 1440 - sb.x - sb.width;
  assert.ok(sb.x > 700 && gap >= 10 && gap <= 24, 'over the prices, clear of the screen edge: ' + JSON.stringify(sb));
  const hf = await look();
  const tools = await full.locator('.cf-actions').boundingBox(), top = sb.y - tools.y - tools.height, bottom = hf.foot[1] - sb.y - sb.height;
  assert.ok(top >= 2 && top <= 14 && bottom >= 0 && bottom <= 10, `from under the tools to the footer: ${top} / ${bottom}`);
  assert.ok(await side.evaluate(e => ['Top', 'Right', 'Bottom', 'Left'].every(k => parseFloat(getComputedStyle(e)['border' + k + 'Width']) >= 1)), 'a frame all the way round');
  const round = await side.evaluate(e => parseFloat(getComputedStyle(e).borderTopLeftRadius));
  assert.ok(round >= 20 && round <= 40, 'curvy corners, not a full capsule: ' + round);
  await full.locator('.cf-actions-more > summary').click();
  assert.equal(await side.isVisible(), false, 'a chart menu is not covered by the list');
  await full.locator('.cf-actions-more > summary').click();
  assert.equal(await side.isVisible(), true);
  await side.locator('[data-desktop-name="TEST2"]').click(); await drawn();
  let l = await look();
  assert.equal(l.name, 'TEST2', 'a tap in the list opens that chart');
  assert.equal(await full.evaluate(e => e.classList.contains('desktop-expanded')), true, 'still expanded');
  assert.equal(await side.isVisible(), true, 'the list stays open');
  // Arrow keys: right = next, left = back; not while typing.
  const names = await side.locator('[data-desktop-name]').evaluateAll(b => b.map(e => e.dataset.desktopName));
  await p.keyboard.press('ArrowLeft'); await drawn();
  assert.equal((await look()).name, names[(names.indexOf('TEST2') + names.length - 1) % names.length], 'left goes back');
  await p.keyboard.press('ArrowRight'); await drawn();
  assert.equal((await look()).name, 'TEST2', 'right goes forward');
  await side.locator('#reelSearch').focus();
  await p.keyboard.press('ArrowLeft'); await drawn();
  assert.equal((await look()).name, 'TEST2', 'the arrows belong to the search box while typing');
  await side.locator('[data-desktop-toggle]').click(); await drawn();
  assert.equal(await side.isVisible(), false);
  await full.locator('[data-act="desktop-expand"]').click(); await drawn();
  assert.equal(await p.locator('#desktopChartWorkspace > #pane-watchlist').isVisible(), true, 'the workspace has its list back');
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS: laptop / iPad chart behind a clear header and footer, dates between lines, side watchlist, arrow keys, Term on 6H');
};
