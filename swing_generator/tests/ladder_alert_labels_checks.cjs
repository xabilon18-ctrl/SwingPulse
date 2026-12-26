const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');

// A ladder's alert bell and its labels on 1H. Ladders are drawn on Yearly
// only since 2026-12-12 (user: "Remove last two", the Monthly and Daily
// ladders, then "Delete"); this was the Daily ladder's check before. A
// ladder drawn on Yearly shows on every timeframe; on 1H each 10% gap is
// split (twelve, LADDER_HOME_SUB.Y): the 10% lines keep their big black
// labels, the finer steps get small grey ones, and Yearly itself never shows
// the finer steps.
module.exports = async function checkLadderAlertLabels(page, name = 'TEST') {
  const openFull = tf => openChart(page, name, tf);
  const close = () => page.locator('#chartFull [data-act="chart-full-close"]').click();
  const main = () => page.locator('#chartFull .reel-draw .reel-ladder-lbl').allTextContents();
  const sub = () => page.locator('#chartFull .reel-draw .reel-ladder-sublbl').allTextContents();
  const subLines = () => page.locator('#chartFull .reel-draw .reel-ladder-sub').count();

  // Off Yearly there is no Ladder tool.
  await openFull('D');
  await page.locator('#chartFull [data-act="channel"]').click();
  assert.equal(await page.locator('#chartFull .reel-toolbar [data-kind="ladder"]').count(), 0, 'no Ladder tool on Daily');
  await page.locator('#chartFull [data-act="channel"]').click();
  await close();

  // Draw it on Yearly, with its % labels on.
  await openFull('Y');
  await page.locator('#chartFull [data-act="channel"]').click();
  const tb = page.locator('#chartFull .reel-toolbar');
  await tb.locator('[data-kind="ladder"]').click();
  // % labels are on from the start (2026-11-13).
  if (!(await tb.locator('[data-act="draw-labels"]').isVisible())) await tb.locator('.reel-draw-fold').click();
  // Phone alerts on its lines (2026-11-03): the bell is a press / unpress
  // switch stored on the ladder, which the sync Worker reads after each run.
  const bell = tb.locator('[data-act="draw-alert"]');
  assert.equal(await bell.getAttribute('aria-pressed'), 'false', 'alerts start off');
  await bell.click();
  assert.equal(await tb.locator('[data-act="draw-alert"]').getAttribute('aria-pressed'), 'true', 'the bell turns alerts on');
  const stored = await page.evaluate(n => {
    const all = JSON.parse(localStorage.getItem('sp-channels') || '{}');
    return ((all[n] && all[n].Y) || []).filter(d => d && d.kind === 'ladder').pop();
  }, name);
  assert.equal(stored && stored.alert, true, 'the ladder is saved with its alert on');
  assert.ok(stored && stored.link && stored.home === 'Y' && ['3H', 'D', 'M', 'Y'].every(t => stored.tfs.includes(t)),
    'a ladder drawn on Yearly shows on every timeframe: ' + JSON.stringify(stored && stored.tfs));
  assert.ok((await main()).length, 'Yearly labels: ' + (await main()).join(' '));
  assert.equal(await subLines(), 0, 'no sub-lines on Yearly itself');
  await page.locator('#chartFull [data-act="channel"]').click();
  await close();

  await openFull('3H');
  // Zoom the price scale in until the finer steps have room for labels.
  // (A Yearly 10% gap split in twelve takes about seven steps on TEST.)
  for (let i = 0; i < 10 && !(await sub()).length; i++) {
    // The grip is rebuilt with every repaint: re-measure until it is back.
    let g = null;
    for (let k = 0; k < 40 && !g; k++) { g = await page.locator('#chartFull .reel-ygrip').boundingBox({ timeout: 1000 }).catch(() => null); if (!g) await page.waitForTimeout(50); }
    assert.ok(g, '2H: price-axis grip is on screen');
    await page.mouse.move(g.x + g.width / 2, g.y + g.height * .55); await page.mouse.down();
    await page.mouse.move(g.x + g.width / 2, g.y + g.height * .55 - 160, { steps: 8 }); await page.mouse.up();
  }
  const m = await main(), s = await sub();
  const tenth = t => Math.abs(parseFloat(t) / 10 - Math.round(parseFloat(t) / 10)) < 1e-6;
  assert.ok(m.length && m.every(t => /^-?\d+(\.\d+)?%$/.test(t) && tenth(t)), '2H: the big labels are the 10% lines: ' + m.join(' '));
  // Big (10%) and small (finer) labels are told apart by size and colour.
  const look = await page.evaluate(() => { const st = q => { const e = document.querySelector('#chartFull ' + q); if (!e) return null; const c = getComputedStyle(e); return { size: parseFloat(c.fontSize), fill: c.fill }; };
    return { big: st('.reel-ladder-lbl'), small: st('.reel-ladder-sublbl') }; });
  assert.ok(look.small && look.big && look.small.size < look.big.size && look.small.fill !== look.big.fill, '2H: small grey vs big black labels: ' + JSON.stringify(look));
  assert.ok(await subLines() > 0, '2H: the 10% gaps are subdivided');
  assert.ok(s.length && s.every(t => /^-?\d+(\.\d+)?%$/.test(t) && !tenth(t)), '2H: finer steps carry small plain labels between the 10% lines: ' + s.join(' '));
  // The finer lines are clearly visible (2026-11-03: "The lines too light")
  // and never thicker than the 10% lines.
  // Any of the ladder's own lines in view counts: zoomed in, only the bold
  // 0% / 100% (key) line may be on screen (a red smoke run, 2026-12-12).
  const lw = await page.evaluate(() => {
    const w = e => { const c = getComputedStyle(e); return { w: parseFloat(c.strokeWidth), o: +c.strokeOpacity }; };
    const g = [...document.querySelectorAll('#chartFull .reel-draw')].filter(x => x.querySelector('.reel-ladder-sub')).pop();
    return { sub: w(g.querySelector('.reel-ladder-sub')), own: [...g.querySelectorAll('.reel-ladder.reel-ladder-daily')].map(e => w(e).w) };
  });
  assert.ok(lw.sub.o >= 0.8, '2H: the finer lines are dark enough: ' + JSON.stringify(lw));
  // Same thickness as the 10% lines since 2026-12-26 (user: every dotted line at the time grid's size).
  assert.ok(lw.own.length && lw.sub.w <= Math.min(...lw.own), '2H: finer lines no thicker than the 10% lines: ' + JSON.stringify(lw));
  await close();
  console.log('PASS: Ladder tool on Yearly only; a Yearly ladder alerts, and on 2H shows big 10% and small grey split labels');
};
