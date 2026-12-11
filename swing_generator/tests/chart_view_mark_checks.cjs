const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');
const { fixturePage } = require('./chart_autoplay_checks.cjs');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Buy / Sell markers (user, 2026-11-25: "Make the thick of buy and sell line
// thicker and remove any text on it"): a marker placed from the full-screen
// chart's ▲ / ▼ draws its line at the new Thin width (5 units, was 1.3), with
// an anchor dot and no BUY / SELL word.
// ▲ / ▼ open a Line / Position menu, and a line placed inside a channel
// fills the half of it the price is in (user, 2026-12-11).
module.exports = async function checkViewMarks(page0) {
  const page = await fixturePage(page0);
  await openChart(page, '');
  await page.locator('#chartFull .reel-chart svg.reel-svg').waitFor();
  for (const side of ['buy', 'sell']) {
    // ▲ / ▼ open a menu (2026-12-11): the line, or a Position on that side.
    await page.locator(`#chartFull .cf-vm-pick.is-${side} > summary`).click();
    const items = await page.locator(`#chartFull .cf-vm-pick.is-${side} .cf-actions-menu`).innerText();
    assert.ok(/line/i.test(items) && /position/i.test(items), `the ${side} menu offers a line and a position: ` + items);
    await page.locator(`#chartFull [data-act="view-mark"][data-side="${side}"]`).click();
    assert.equal(await page.locator(`#chartFull .cf-vm-pick.is-${side}`).evaluate(e => e.open), false, 'the menu closes on a pick');
    const g = page.locator(`#chartFull .reel-chart .reel-draw[data-stroke-kind="${side}"]`).last();
    await g.waitFor();
    const got = await g.evaluate(e => ({
      texts: [...e.querySelectorAll('text')].map(t => t.textContent),
      width: parseFloat(getComputedStyle(e.querySelector('.reel-entry')).strokeWidth),
      r: parseFloat(e.querySelector('.reel-view-tri').getAttribute('r')),
    }));
    assert.deepEqual(got.texts, [], `no text on the ${side} line: ` + JSON.stringify(got));
    assert.equal(got.width, 5, `${side} line Thin is 5 units: ` + JSON.stringify(got));
    assert.ok(got.r >= 5, `${side} anchor dot drawn: ` + JSON.stringify(got));
  }

  // Inside a channel the line fills the half the price is in (user,
  // 2026-12-11: "fit perfectly inside the channel in the half side where
  // price is"). A falling channel on TEST Daily, built so the latest close sits
  // in the upper half: the middle line meets that price 4 bars back and the
  // top edge 6 bars ahead, so the dot splits the line 4 : 6 (an unfitted
  // line is centred, 1 : 1).
  // Its own browser context: the checks after this one share the page's
  // storage, and this one stores a channel and opens TEST on Daily.
  const url = page.url();
  await page.close();
  const context = await page0.context().browser().newContext({ viewport: page0.viewportSize() || { width: 390, height: 844 } });
  const p = await context.newPage();
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  await p.route('**/ma500/**', async route => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    let body = fs.existsSync(path.join(dataDir, rel)) ? fs.readFileSync(path.join(dataDir, rel)) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    await route.fulfill({ contentType: 'application/json', body });
  });
  await p.goto(url, { waitUntil: 'networkidle' });
  if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
  await openChart(p, 'TEST', 'D');
  const seed = await p.locator('#chartFull .reel-chart').evaluate(h => {
    const vb = h._reelCtx.b._bars || h._reelCtx.b, b = vb._src || vb;
    let i = b.c.length - 1;
    while (i > 0 && b.c[i] == null) i--;
    const c = b.c[i], w = c * 0.2, m = -w / 20, p2 = c - 0.2 * w;
    return { kind: 'channel', t1: String(b.t[i - 20]), p1: p2 - m * 20, t2: String(b.t[i]), p2, up: w / 2, dn: -w / 2, dash: true };
  });
  await p.evaluate(ch => localStorage.setItem('sp-channels', JSON.stringify({ TEST: { D: [ch] } })), seed);
  await p.reload({ waitUntil: 'networkidle' });
  if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
  await openChart(p, 'TEST', 'D');
  await p.locator('#chartFull .cf-vm-pick.is-buy > summary').click();
  await p.locator('#chartFull [data-act="view-mark"][data-side="buy"]').click();
  const fit = await p.locator('#chartFull .reel-chart .reel-draw[data-stroke-kind="buy"]').last().evaluate(e => {
    const ln = e.querySelector('line.reel-entry'), dot = e.querySelector('.reel-view-tri');
    const x1 = +ln.getAttribute('x1'), x2 = +ln.getAttribute('x2'), cx = +dot.getAttribute('cx');
    return { x1, x2, cx, ratio: (cx - x1) / (x2 - cx) };
  });
  assert.ok(Math.abs(fit.ratio - 4 / 6) < 0.02, 'the buy line runs from the middle line to the top edge (4 : 6 about the dot): ' + JSON.stringify(fit));
  await context.close();
  console.log('PASS: Buy / Sell markers draw thicker with no text, from a Line / Position menu, fitted to the channel half');
};
