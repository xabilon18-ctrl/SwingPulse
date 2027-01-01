// JSE shares in rand (user, 2027-01-01: "I need to see the rands"). Their prices
// come in cents and stay so in the data and in saved drawings; the list, the chart
// and the typed boxes are in rand. Run from watchlist_cards_checks.cjs.
const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');

module.exports = async open => {
  const { context, p, errors } = await open({ viewport: { width: 390, height: 844 } }, ['TEST', 'TEST2', 'TEST3', 'TEST4'], { TEST: 'Equity' }, { TEST: { group: 'JSE' } });
  const at = { TEST: [70778, 71189], TEST2: [49420.5, 49315.8], TEST3: [582, 575.7] };
  await p.route('**/ma500/quotes.json*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ q: Object.fromEntries(Object.entries(at).map(([n, [v, pc]]) =>
    [n, { p: v, pc, t: new Date(Date.now() - 36e5).toISOString(), y: 'NOT-LIVE-' + n }])) }) }));
  await p.reload({ waitUntil: 'networkidle' });
  if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
  const px = n => p.locator(`#pane-watchlist [data-wl-row="${n}"] .wl2-px`).innerText().then(t => t.replace(/\s+/g, ' ').trim());
  assert.equal(await px('TEST'), 'R707.78 −4.11 −0.58%');
  assert.match(await px('TEST2'), /^49,420\.5 /, 'every other market as before');
  const rows = () => p.locator('#pane-watchlist [data-wl-row]').evaluateAll(els => els.map(e => e.dataset.wlRow).join(' '));
  await p.locator('#wl2DdFilter').click();
  await p.locator('#wl2MenuFilter [data-wl-mode="sort"]').click();
  await p.locator('#wl2MenuFilter [data-wl-sort="plow"]').click();
  assert.equal(await rows(), 'TEST3 TEST TEST2 TEST4', 'sorted by the rand price: R707.78 is below 49,420.5');
  await p.locator('#wl2MenuFilter [data-wl-done]').click();

  // The chart: its price scale, price tag and a trade's entry are the data / 100.
  await openChart(p, 'TEST', 'D');
  const full = p.locator('#chartFull'), num = s => +s.replace(/[R,]/g, '');
  const last = await full.locator('.reel-chart').evaluate(h => h._reelCtx.b.c.at(-1));
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.006, `${what}: ${a}, expected ${b}`);
  near(num(await full.locator('.reel-chart .reel-axis-last').last().textContent()), last / 100, 'the price tag');
  const scale = await full.locator('.reel-chart .reel-price-tick').allTextContents();
  assert.ok(scale.length > 2 && scale.every(t => num(t) < last / 20), 'the scale: ' + scale.join(' '));
  await full.locator('[data-act="channel"]').click();
  await full.locator('[data-act="view-mark"][data-side="buy"]').click();
  const pos = () => p.evaluate(() => JSON.parse(localStorage.getItem('sp-channels')).TEST.D.find(c => c.kind === 'pos'));
  const entry = (await pos()).p;
  near(entry, last, 'saved in the data\'s cents');
  const fold = full.locator('.reel-toolbar .reel-draw-fold');
  if (await full.locator('.reel-toolbar').evaluate(el => el.classList.contains('is-collapsed'))) await fold.click();
  const box = f => full.locator(`.reel-pos-panel input[data-f="${f}"]`);
  near(num(await box('p').inputValue()), entry / 100, 'the Entry box');
  const sl = +(entry / 100 * 0.9).toFixed(2);
  await box('sl').fill(String(sl)); await box('sl').press('Enter');
  near((await pos()).sl, sl * 100, 'a stop typed in rand is saved in cents');
  await box('amt').fill('100'); await box('amt').press('Enter');
  const loss = (entry / 100 - sl) * 100, sum = await full.locator('.reel-pos-sum').innerText();
  assert.ok(sum.includes('−R' + loss.toFixed(2)), `100 shares lose R${loss.toFixed(2)} at the stop: ${sum}`);
  assert.ok(!/Rand rate|not available/.test(sum), 'already rand, no rate');
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/rand.png' });
  assert.deepEqual(errors, []); await context.close();
  console.log('PASS: JSE shares show, sort and take prices in rand; the data stays in cents');
};
