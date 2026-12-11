const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');
const { fixturePage } = require('./chart_autoplay_checks.cjs');

// Position drawing (user, 2026-12-02: "apply to chart ... how do i place and
// removed ... can i hide and unhide"): ▲ places entry, target
// and stop lines; its tab edits the numbers and adds pyramid add-ons; "Hide
// positions" takes every Position off the chart and brings them back; the
// bin removes it. ▼ places a sell straight away (user, 2026-12-08: "Add a
// Buy/Sell choice when placing a Position"; one tap on the header ▲ / ▼, with
// the Buy / Sell line on the entry, since 2026-12-11).
module.exports = async function checkPositions(page0) {
  const page = await fixturePage(page0);
  await openChart(page, '');
  const full = page.locator('#chartFull');
  await full.locator('.reel-chart svg.reel-svg').waitFor();
  await full.locator('[data-act="channel"]').click();
  const toolbar = full.locator('.reel-toolbar');
  if (await toolbar.evaluate(el => el.classList.contains('is-collapsed'))) await toolbar.locator('.reel-draw-fold').click();
  // Placed from the header's ▲ / ▼ menu, no longer from the Draw grid
  // (user, 2026-12-11: "moved with these buttons of buy and sell and removed
  // from the drawing menu").
  assert.equal(await toolbar.locator('[data-act="channel-add"][data-kind="pos"]').count(), 0, 'the Draw grid has no Position tiles');
  const addPos = async dir => {
    await full.locator(`[data-act="view-mark"][data-side="${dir}"]`).click();
  };
  await addPos('buy');

  const lines = () => full.locator('.reel-chart .reel-pos-line');
  assert.equal(await lines().count(), 3, 'A new Position draws entry, target and stop');
  const labels = await full.locator('.reel-chart .reel-pos-lbl').allTextContents();
  assert.ok(labels.some(t => t.startsWith('BUY ')) && labels.some(t => t.startsWith('TP')) && labels.some(t => t.startsWith('SL')), 'labelled BUY / TP / SL: ' + labels.join(' | '));
  // SL and TP prices sit in tags on the right-hand scale; the labels carry the money only.
  const axisTags = await full.locator('.reel-chart .reel-pos-axis-tag').evaluateAll(els => els.map(e => e.getAttribute('class')));
  assert.ok(axisTags.some(c => c.includes('is-sl')) && axisTags.some(c => c.includes('is-tp')), 'SL and TP tags on the price scale: ' + axisTags.join(' | '));
  assert.equal(await full.locator('.reel-chart .reel-pos-axis-txt').count(), 2, '…each with its price');
  assert.ok(!labels.some(t => /^(SL|TP) \d/.test(t)), 'the SL / TP labels no longer repeat the price: ' + labels.join(' | '));
  // 2026-12-08: no shading between the lines, no pill behind the labels,
  // text in the line's colour, entry/target/stop dotted.
  assert.equal(await full.locator('.reel-chart .reel-pos-zone, .reel-chart .reel-pos-pill').count(), 0, 'no shaded zones or coloured label pills');
  // A soft see-through white box behind each label (2026-12-08, later).
  assert.equal(await full.locator('.reel-chart .reel-pos-bg').count(), await full.locator('.reel-chart .reel-pos-lbl').count(), 'every label has a soft box behind it');
  const bg = await full.locator('.reel-chart .reel-pos-bg').first().evaluate(e => { const c = getComputedStyle(e); return [c.fill, +c.fillOpacity]; });
  assert.ok(bg[0] === 'rgb(255, 255, 255)' && bg[1] > 0.5 && bg[1] < 1, 'the box is see-through white: ' + bg.join(' '));
  assert.equal(await full.locator('.reel-chart .reel-pos-lbl').first().evaluate(e => getComputedStyle(e).fontWeight), '400', 'labels are not bold');
  const fills = await full.locator('.reel-chart .reel-pos-lbl').evaluateAll(els => Object.fromEntries(els.map(e => [e.textContent.split(' ')[0], getComputedStyle(e).fill])));
  assert.equal(fills.BUY, 'rgb(37, 99, 235)', 'entry text is blue');
  assert.equal(fills.TP, 'rgb(21, 128, 61)', 'TP text is green');
  assert.equal(fills.SL, 'rgb(220, 38, 38)', 'SL text is red');
  assert.ok(!labels.some(t => /%/.test(t)), 'no percentage on the chart labels: ' + labels.join(' | '));
  // Full width (2026-12-08): every line starts at the plot's left edge.
  const xs = await lines().evaluateAll(els => els.map(e => +e.getAttribute('x1')));
  assert.ok(xs.every(x => x === xs[0]) && xs[0] < 20, 'the lines run across the whole plot: x1 = ' + xs.join(', '));
  const dash = await full.locator('.reel-chart .reel-pos-line.is-tp').first().evaluate(e => getComputedStyle(e).strokeDasharray);
  assert.ok(dash && dash !== 'none', 'the lines are dotted: ' + dash);
  assert.ok((await full.locator('.reel-draw.is-sel [data-h="pt"]').count()) >= 1, 'the target has a drag handle');

  // The fold control says "Adjust" in words, on a phone too (2026-12-08).
  const fold = toolbar.locator('.reel-draw-fold');
  assert.equal((await fold.locator('span').textContent()).trim(), 'Adjust', 'a selected Position\'s bar says Adjust');
  assert.ok(await fold.locator('span').isVisible(), '…and the word is visible');
  if (await toolbar.evaluate(el => el.classList.contains('is-collapsed'))) await fold.click();
  assert.equal(await toolbar.locator('[data-act="draw-tab"][aria-selected="true"]').getAttribute('data-tab'), 'pos', 'A Position opens on its own tab');
  const props = full.locator('.reel-pos-panel');
  await props.waitFor();
  // Flip / Add-on / Hide sit at the top of the tab, then the line's weight
  // (user, 2026-12-11: "the option to make red and green line bold not there
  // and the hide options ... are at the bottom. Move up").
  assert.equal(await props.evaluate(el => el.firstElementChild.querySelector('[data-act="pos-toggle"]') != null), true, 'Hide is in the first row of the Position tab');
  assert.deepEqual(await props.locator('[data-act="pos-vw"]').allTextContents(), ['Thin', 'Medium', 'Thick'], 'the Buy / Sell line has Thin / Medium / Thick');
  const lineW = () => full.locator('.reel-chart .reel-pos-view').evaluate(e => parseFloat(getComputedStyle(e).strokeWidth));
  assert.equal(await lineW(), 5, 'the line starts Thin');
  await props.locator('[data-act="pos-vw"][data-v="3"]').click();
  assert.equal(await lineW(), 16, 'Thick makes the line bold');
  await page.waitForFunction(() => (localStorage.getItem('sp-channels') || '').includes('"vw":3'));
  assert.equal(await full.locator('.reel-pos-panel [data-act="pos-vw"][data-v="3"]').getAttribute('aria-pressed'), 'true', '…and shows as chosen');

  // Flip turns the buy into a sell.
  await props.locator('[data-act="pos-flip"]').click();
  assert.ok((await full.locator('.reel-chart .reel-pos-lbl').allTextContents()).some(t => t.startsWith('SELL ')), 'Flip makes it a sell');

  // A typed amount is saved on the drawing.
  const amt = full.locator('.reel-pos-panel input[data-f="amt"]');
  await amt.fill('3');
  // While typing, the chart's TOTAL pill already shows the new size (before Enter).
  assert.ok((await full.locator('.reel-chart .reel-pos-lbl').allTextContents()).some(t => t.startsWith('TOTAL 3 ')), 'TOTAL follows the size as it is typed');
  await amt.press('Enter');
  const saved = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('sp-channels') || '{}'))
    .flatMap(per => Object.values(per)).flat().filter(d => d && d.kind === 'pos'));
  await page.waitForFunction(() => (localStorage.getItem('sp-channels') || '').includes('"amt":3'));
  assert.equal((await saved())[0].amt, 3, 'the amount is stored');

  // A pyramid add-on draws two more (dashed) lines and a stage list.
  await full.locator('.reel-pos-panel [data-act="pos-add"]').click();
  assert.equal(await lines().count(), 5, 'an add-on adds its entry and stop lines');
  assert.equal(await full.locator('.reel-chart .reel-pos-line.is-dash').count(), 2, '…drawn dashed');

  // Tapping a label of an unselected Position opens its Position tab.
  await toolbar.locator('[data-act="draw-done"]').click().catch(() => {});
  if (await full.evaluate(el => el.classList.contains('ch-editing'))) await full.locator('[data-act="channel"]').first().click();
  await full.locator('.reel-chart .reel-pos-tap').first().click();
  await full.locator('.reel-pos-panel').waitFor();
  assert.equal(await toolbar.locator('[data-act="draw-tab"][aria-selected="true"]').getAttribute('data-tab'), 'pos', 'tapping a Position label opens its adjustments');

  // Hide positions takes it off the chart; Show positions brings it back.
  await full.locator('.reel-pos-panel [data-act="pos-toggle"]').click();
  assert.equal(await lines().count(), 0, 'Hide positions removes them from the chart');
  assert.equal(await page.evaluate(() => localStorage.getItem('sp-pos-hidden')), '1');
  // …but its Buy / Sell line stays (user, 2026-12-11: "still keep the green
  // and red line in the channel"), on its own: no labels, nothing to grab.
  assert.equal(await full.locator('.reel-chart .reel-pos-view').count(), 1, 'a hidden Position keeps its Buy / Sell line');
  assert.equal(await full.locator('.reel-chart .reel-pos-lbl').count(), 0, '…without its labels');
  // While hidden, the chart says so, and tapping the tag shows them again
  // (user, 2026-12-08: "when this tool is hidden how will i known on the chart
  // and how can i unhide ?"). A real tap, so the chart's gestures must let it through.
  const tag = full.locator('.reel-chart .reel-pos-hidden');
  assert.equal((await tag.textContent()).trim(), '1 position hidden · Show', 'a hidden Position is announced on the chart');
  await tag.click();
  assert.equal(await lines().count(), 5, 'tapping the tag brings them back');
  assert.equal(await full.locator('.reel-chart .reel-pos-hidden').count(), 0, '…and the tag goes');
  assert.equal(await page.evaluate(() => localStorage.getItem('sp-pos-hidden')), '0');

  // The bin removes it.
  await toolbar.locator('[data-act="draw-delete"]').click();
  assert.equal(await lines().count(), 0, 'Delete removes the Position');
  assert.equal((await saved()).length, 0, '…from storage too');

  // Sell pos. places a sell: target below the entry, stop above it.
  await addPos('sell');
  assert.equal(await lines().count(), 3, 'A new sell Position draws entry, target and stop');
  const sellLabels = await full.locator('.reel-chart .reel-pos-lbl').allTextContents();
  assert.ok(sellLabels.some(t => t.startsWith('SELL ')), 'Sell pos. is labelled SELL: ' + sellLabels.join(' | '));
  await page.waitForFunction(() => (localStorage.getItem('sp-channels') || '').includes('"kind":"pos"'));
  const [sell] = await saved();
  assert.ok(sell.tp < sell.p && sell.sl > sell.p, `a sell's target is below its entry and its stop above (${sell.tp} < ${sell.p} < ${sell.sl})`);
  assert.equal(await full.locator('.reel-pos-panel .reel-pos-kv b').first().textContent(), 'SELL', 'the Position tab says SELL');
  await toolbar.locator('[data-act="draw-delete"]').click();
  assert.equal((await saved()).length, 0, 'the sell is deleted too');
  await page.close();
  console.log('PASS: Position drawing places (buy and sell), edits, pyramids, hides and deletes');
};
