const assert = require('node:assert/strict');

// The Horizontal line (user, 2026-12-23: "put price on it on the side ... when I
// move it around", "make it dotted, and dashed. With all the sizes"). Starts on
// an open full-screen chart; removes what it draws.
module.exports = async function checkHorizontalLine(page, shots) {
  const bar = page.locator('#chartFull .reel-toolbar');
  await page.locator('#chartFull [data-act="channel"]').click();
  const add = bar.locator('[data-act="channel-add"][data-kind="hline"]');
  const unfold = async () => { if (await bar.evaluate(e => e.classList.contains('is-collapsed'))) await bar.locator('.reel-draw-fold').click(); };
  if (!(await add.isVisible())) {
    await unfold();
    if (!(await add.isVisible())) await bar.locator('[data-act="draw-add"]').click();
  }
  await add.click();
  const sel = page.locator('#chartFull .reel-draw.is-sel');
  const line = sel.locator('.reel-ch-edge'), tag = page.locator('#chartFull .reel-lvl-tag').last();
  const style = () => line.evaluate(e => { const c = getComputedStyle(e); return { w: parseFloat(c.strokeWidth), dash: e.classList.contains('is-dash'), da: c.strokeDasharray }; });
  await tag.waitFor();
  // New: on the last close, its price beside the live price tag, not under it.
  // A chart redrawn in between has no box for a moment: ask again.
  const box = async l => { for (let i = 0; i < 20; i++) { const b = await l.boundingBox(); if (b) return b; await page.waitForTimeout(100); } return l.boundingBox(); };
  const own = await box(tag.locator('rect')), live = await box(page.locator('#chartFull .reel-last-tag').first());
  assert.equal(await tag.evaluate(e => !!e.closest('[clip-path]')), false, 'the price is not cut off with the plot');
  assert.ok(own.y >= live.y + live.height - 1 || own.y + own.height <= live.y + 1, 'the price is clear of the live price tag');
  assert.ok(own.x >= (await box(line)).x + (await box(line)).width - 1, 'the price is at the side, past the end of the line');

  // Style: dotted or dashed, each in three sizes.
  await unfold();   // the panel folds once a drawing is placed
  const style2 = bar.locator('[data-act="draw-tab"][data-tab="style"]');
  if (await style2.getAttribute('aria-selected') !== 'true') await style2.click();
  const seen = [];
  for (const v of ['0', '1']) {
    await bar.locator(`[data-act="draw-dash"][data-v="${v}"]`).click();
    for (const w of ['1', '2', '3']) {
      await bar.locator(`[data-act="draw-weight"][data-v="${w}"]`).click();
      const s = await style();
      assert.equal(s.dash, v === '1');
      assert.notEqual(s.da, 'none');
      seen.push(s);
    }
    const [a, b, c] = seen.slice(-3).map(s => s.w);
    assert.ok(a < b && b < c, `thin, medium and thick differ: ${a} ${b} ${c}`);
  }
  assert.notEqual(seen[2].da, seen[5].da, 'dotted and dashed look different');

  // Dragged, the price follows it before the finger lifts.
  const before = await tag.locator('text').textContent(), h = await box(line);
  const x = h.x + h.width / 2, y = h.y + h.height / 2, down = y + 90;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 45, { steps: 4 });
  await page.mouse.move(x, down, { steps: 4 });
  await page.waitForTimeout(150);
  const during = await tag.locator('text').textContent(), at = await box(tag.locator('rect'));
  if (shots) await page.screenshot({ path: `${shots}/hline-drag.png` });
  assert.notEqual(during, before, 'the price changes while the line moves');
  assert.ok(Math.abs(at.y + at.height / 2 - down) < 25, 'and stays level with it');
  await page.mouse.up();
  const saved = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('sp-channels') || '{}'))
    .flatMap(per => Array.isArray(per) ? per : Object.values(per)).flat().filter(d => d && d.kind === 'hline'));
  assert.ok(saved.some(d => d.dash === true && d.strokeWeight === 3), 'style and size are saved');
  await bar.locator('[data-act="draw-delete"]').click();
  await bar.locator('[data-act="draw-done"]').click();
  console.log('PASS: Horizontal line shows its price as it moves; dotted / dashed in three sizes');
};
