const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');
const { fixturePage } = require('./chart_autoplay_checks.cjs');

// Long press: magnifier or time line (user, 2026-12-14: "Tap 1 ... tap 2, and
// it switches ... 1 will be for the magnifying glass, and the other one is to
// see time ... it must show me the year and the month"). The switch in the
// corner of the full-screen chart flips what a long press shows; it is kept on
// the device. In time mode a held finger draws a vertical line through the bar
// under it, with that bar's date (month and year) on the date row; no
// magnifier, no pan; letting go removes it.
module.exports = async function checkChartTimeLine(page0) {
  const page = await fixturePage(page0);
  await page.evaluate(() => { try { localStorage.removeItem('sp-press-mode'); } catch (_) {} });
  await openChart(page, '');
  // Earlier checks can leave another timeframe in use: start on Daily, and
  // leave the one found (later checks open on it).
  const tf0 = await page.evaluate(() => document.body.dataset.tf);
  await page.evaluate(() => window.SP.setTimeframe('D'));
  await page.waitForFunction(() => document.body.dataset.tf === 'D' && document.querySelector('#chartFull .reel-chart')._reelCtx);
  await page.locator('#chartFull .reel-chart svg.reel-svg').waitFor();
  const host = page.locator('#chartFull .reel-chart');
  const sw = page.locator('#chartFull .reel-press-mode');
  const box = await host.boundingBox();
  // Aim at a real bar left of the middle (earlier checks may leave the chart
  // panned, so a fixed fraction of the width can be empty space).
  const aimX = () => page.evaluate(() => {
    const h = document.querySelector('#chartFull .reel-chart'), c = h._reelCtx, s = h.querySelector('svg.reel-svg').getBoundingClientRect();
    const k = s.width / c.L.W, n = c.b.c.length;
    const xs = [...Array(n).keys()].map(i => c.L.x0 + i * c.bw + c.bw / 2).filter(v => v > c.L.x1 * 0.15 && v < c.L.x1 * 0.5);
    return s.x + xs[Math.floor(xs.length / 2)] * k;
  });
  let x = await aimX();
  const y = box.y + box.height * 0.5;
  const frame = () => page.evaluate(() => { const c = document.querySelector('#chartFull .reel-chart')._reelCtx; return JSON.stringify([c.sc.lo, c.sc.hi, c.bw, c.b._from, c.b.c && c.b.c.length]); });
  const hold = async (px, py) => { await page.mouse.move(px, py); await page.mouse.down(); await page.waitForTimeout(700); };

  // Default: the switch shows the magnifier and a long press opens the glass.
  assert.equal(await sw.count(), 1, 'one switch on the full-screen chart');
  assert.match(await sw.getAttribute('aria-label'), /shows the magnifier/);
  const sb = await sw.boundingBox(), svgBox = await page.locator('#chartFull svg.reel-svg').boundingBox();
  assert.ok(sb.x + sb.width > svgBox.x + svgBox.width - 2 && sb.y > svgBox.y + svgBox.height * 0.8,
    'the switch sits in the bottom-right corner: ' + JSON.stringify({ sb, svgBox }));
  assert.ok(sb.width >= 40 && sb.height >= 40, 'the switch is a thumb-sized target: ' + JSON.stringify(sb));

  // Tap 1 -> time line. It does not open the instrument or pan the chart.
  const f0 = await frame();
  await sw.click();
  assert.match(await sw.getAttribute('aria-label'), /shows the time line/);
  assert.equal(await page.evaluate(() => localStorage.getItem('sp-press-mode')), 'time', 'kept on this device');
  assert.equal(await page.locator('#chartFull.open').count(), 1, 'full screen stays open');
  assert.equal(await frame(), f0, 'the tap did not move the chart');

  await hold(x, y);
  const line = page.locator('#chartFull .reel-tline');
  await line.waitFor({ state: 'attached', timeout: 2000 });
  assert.equal(await page.locator('#chartFull .reel-loupe').count(), 0, 'no magnifier in time mode');
  const got = await page.evaluate(() => {
    const h = document.querySelector('#chartFull .reel-chart'), c = h._reelCtx;
    const el = h.querySelector('.reel-tline'), bar = el.querySelector('.reel-tline-bar'), pill = el.querySelector('.reel-tline-date');
    const s = h.querySelector('svg.reel-svg').getBoundingClientRect(), br = bar.getBoundingClientRect(), pr = pill.getBoundingClientRect();
    const i = +el.dataset.bar, k = s.width / c.L.W;
    return { text: pill.textContent, i, n: c.b.c.length,
      lineX: br.x + br.width / 2, barX: s.x + (c.L.x0 + i * c.bw + c.bw / 2) * k,
      lineTop: br.top, lineBot: br.bottom, plotTop: s.y + c.L.py0 * (s.height / c.L.H),
      dateY: s.y + c.L.dateY * (s.height / c.L.H), pillMid: pr.top + pr.height / 2, pillL: pr.left, pillR: pr.right,
      plotR: s.x + c.L.x1 * k };
  });
  assert.ok(Math.abs(got.lineX - got.barX) < 1, 'the line runs through the centre of a bar: ' + JSON.stringify(got));
  assert.ok(Math.abs(got.lineX - x) <= 10, 'the line is at the finger: ' + JSON.stringify({ got, x }));
  assert.ok(got.i >= 0 && got.i < got.n, 'it is on a bar of the chart');
  assert.ok(Math.abs(got.lineTop - got.plotTop) < 2, 'it starts at the top of the plot');
  assert.ok(Math.abs(got.pillMid - got.dateY) < 12 && got.lineBot <= got.pillMid + 1, 'the date sits on the date row, under the line: ' + JSON.stringify(got));
  assert.ok(got.pillR <= got.plotR + 1, 'the date stays left of the price scale');
  // Daily: weekday, day, month and year.
  assert.match(got.text, /^\w{3},? \d{1,2} [A-Z][a-z]{2,3} \d{4}$/, 'Daily reads the day, month and year: ' + got.text);

  // It follows the finger sideways, bar by bar; the chart does not pan.
  await page.mouse.move(x + 80, y + 30, { steps: 6 });
  const i1 = await page.evaluate(() => +document.querySelector('#chartFull .reel-tline').dataset.bar);
  assert.ok(i1 > got.i, 'it moves right with the finger: ' + JSON.stringify({ i0: got.i, i1 }));
  assert.equal(await frame(), f0, 'the chart does not pan under the line');
  await page.mouse.up();
  assert.equal(await line.count(), 0, 'letting go removes it');
  assert.equal(await page.locator('#chartFull.open').count(), 1, 'full screen stays open');

  // Monthly reads month and year, Yearly the year, 2H (as 1H) day, month,
  // year and the hour in SAST: the bar's UTC time plus 2 hours.
  const read = async tf => {
    await page.evaluate(tf => window.SP.setTimeframe(tf), tf);
    await page.waitForFunction(tf => document.body.dataset.tf === tf && document.querySelector('#chartFull .reel-chart')._reelCtx, tf);
    await page.waitForTimeout(300);
    x = await aimX();
    await hold(x, y);
    await line.waitFor({ state: 'attached', timeout: 2000 });
    const r = await page.evaluate(() => {
      const h = document.querySelector('#chartFull .reel-chart'), c = h._reelCtx, el = h.querySelector('.reel-tline');
      const i = +el.dataset.bar, src = c.b._src || c.b, j = i + (c.b._src ? c.b._from : 0);
      return { text: el.querySelector('.reel-tline-date').textContent, t: src.t[j] };
    });
    await page.mouse.up();
    return r;
  };
  const mo = await read('M');
  assert.match(mo.text, /^[A-Z][a-z]{2,3} \d{4}$/, 'Monthly reads month and year: ' + JSON.stringify(mo));
  assert.equal(mo.text, new Date(mo.t.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }));
  const yr = await read('Y');
  assert.equal(yr.text, yr.t.slice(0, 4), 'Yearly reads the year: ' + JSON.stringify(yr));
  const h2 = await read('3H');
  const sast = new Date(Date.parse(h2.t.replace(' ', 'T') + ':00Z') + 2 * 3600e3);
  assert.equal(h2.text.slice(-10), `${String(sast.getUTCHours()).padStart(2, '0')}:${String(sast.getUTCMinutes()).padStart(2, '0')} SAST`,
    '2H reads the hour in SAST (the feed is UTC): ' + JSON.stringify(h2));
  assert.match(h2.text, /^\d{1,2} [A-Z][a-z]{2,3} \d{4} · \d{2}:\d{2} SAST$/, '2H reads day, month, year and hour: ' + h2.text);
  await page.evaluate(() => window.SP.setTimeframe('D'));

  // Survives a reload; tap 2 -> the dashed cross, tap 3 -> back to the magnifier.
  await page.reload({ waitUntil: 'networkidle' });
  if (await page.locator('.up-skip').isVisible().catch(() => false)) await page.locator('.up-skip').click();
  await openChart(page, '');
  await page.locator('#chartFull .reel-chart svg.reel-svg').waitFor();
  assert.match(await sw.getAttribute('aria-label'), /shows the time line/, 'the choice survives a reload');
  await sw.click();
  assert.match(await sw.getAttribute('aria-label'), /shows the price and time cross/);
  // Price and time (user, 2026-12-23): the level line is 80px above the finger (2026-12-25), and the
  // price on the scale is the one the chart has there.
  x = await aimX();
  await hold(x, y);
  await page.locator('#chartFull .reel-tline-price').waitFor({ timeout: 2000 });
  const readCross = () => page.evaluate(() => {
    const h = document.querySelector('#chartFull .reel-chart'), c = h._reelCtx, q = k => h.querySelector('.reel-tline-' + k);
    const s = h.querySelector('svg.reel-svg').getBoundingClientRect(), l = q('level').getBoundingClientRect(), p = q('price').getBoundingClientRect();
    return { y: l.y + l.height / 2, tagY: p.y + p.height / 2, tagL: p.left, tagR: p.right, plotR: s.x + c.L.x1 / c.L.W * s.width, right: s.right,
      text: q('price').textContent, date: q('date').textContent, at: c.sc.inv((l.y + l.height / 2 - s.y) / s.height * c.L.H),
      fill: ['bar', 'level'].map(k => getComputedStyle(q(k)).backgroundImage) };
  });
  const cr = await readCross();
  if (process.env.TL_SHOTS) await page.screenshot({ path: `${process.env.TL_SHOTS}/cross.png` });
  assert.ok(Math.abs(cr.y - (y - 80)) < 2 && Math.abs(cr.tagY - (y - 80)) < 2, 'the level line and its price are above the finger: ' + JSON.stringify({ cr, y }));
  assert.ok(cr.tagR <= cr.right + 1 && cr.tagL > cr.plotR - 12, 'the price is on the price scale: ' + JSON.stringify(cr));
  const shown = +cr.text.replace(/[^0-9.]/g, '');
  assert.ok(Math.abs(shown - cr.at) <= Math.max(1, Math.abs(cr.at) * 0.01), 'the price is the one at the cross: ' + JSON.stringify(cr));
  assert.ok(cr.date, 'the date shows too');
  assert.ok(cr.fill.every(f => /repeating-linear-gradient/.test(f)), 'both lines are dashed');
  await page.mouse.move(x, y - 60, { steps: 3 });
  assert.notEqual((await readCross()).text, cr.text, 'the price follows the finger');
  await page.mouse.up();
  assert.equal(await page.locator('#chartFull .reel-tline').count(), 0, 'gone on release');
  await sw.click();
  assert.match(await sw.getAttribute('aria-label'), /shows the magnifier/);
  x = await aimX();
  await hold(x, y);
  await page.locator('#chartFull .reel-loupe').waitFor({ timeout: 2000 });
  assert.equal(await page.locator('#chartFull .reel-tline').count(), 0, 'no time line in magnifier mode');
  await page.mouse.up();
  await page.evaluate(tf => window.SP.setTimeframe(tf), tf0);
  await page.waitForFunction(tf => document.body.dataset.tf === tf, tf0);
  await page.close();
  console.log('PASS: the corner switch flips the long press between magnifier, time line and dashed cross; the cross reads price and date');
};
