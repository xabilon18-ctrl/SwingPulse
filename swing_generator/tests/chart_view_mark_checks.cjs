const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');
const { fixturePage } = require('./chart_autoplay_checks.cjs');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ▲ / ▼ (user, 2026-12-11: "this should be embedded with the buy and sell
// buttons"): one tap places a Position (entry, TP, SL) whose entry carries the
// solid Buy / Sell line, green or red, Thin (5 units, user 2026-11-25), with a
// dot and no BUY / SELL word on the line itself. Inside a channel that line
// fills the half of it the price is in.
module.exports = async function checkViewMarks(page0) {
  const page = await fixturePage(page0);
  await openChart(page, '');
  await page.locator('#chartFull .reel-chart svg.reel-svg').waitFor();
  for (const side of ['buy', 'sell']) {
    await page.locator(`#chartFull [data-act="view-mark"][data-side="${side}"]`).click();
    const seg = page.locator(`#chartFull .reel-chart .reel-pos-view.is-${side}`);
    await seg.waitFor({ state: 'attached' });
    const got = await seg.evaluate(e => ({
      width: parseFloat(getComputedStyle(e).strokeWidth),
      dot: !!e.parentNode.querySelector('.reel-view-tri.is-' + (e.classList.contains('is-buy') ? 'buy' : 'sell')),
      lines: e.closest('svg').querySelectorAll('.reel-pos-line').length,
    }));
    assert.equal(got.width, 5, `${side} line Thin is 5 units: ` + JSON.stringify(got));
    assert.ok(got.dot, `${side} anchor dot drawn: ` + JSON.stringify(got));
    assert.ok(got.lines >= 3, `one tap placed entry, TP and SL: ` + JSON.stringify(got));
    const labels = await page.locator('#chartFull .reel-chart .reel-pos-lbl').allTextContents();
    assert.ok(labels.some(t => t.startsWith(side.toUpperCase() + ' ')) && labels.some(t => t.startsWith('TP')) && labels.some(t => t.startsWith('SL')),
      `${side}: labelled ${side.toUpperCase()} / TP / SL: ` + labels.join(' | '));
    // Medium and Thick from the Position tab (user, 2026-12-12: "needs an
    // option it had before to make medium and bolder"): 9 and 16 units, as
    // a plain marker's.
    for (const [v, want] of [[2, 9], [3, 16]]) {
      await page.locator(`#chartFull .reel-pos-linew [data-act="draw-weight"][data-v="${v}"]`).click();
      await page.waitForFunction(([s, w]) => {
        const e = document.querySelector(`#chartFull .reel-chart .reel-pos-view.is-${s}`);
        return e && parseFloat(getComputedStyle(e).strokeWidth) === w;
      }, [side, want]);
      assert.equal(await page.locator(`#chartFull .reel-pos-linew [data-v="${v}"]`).getAttribute('aria-pressed'), 'true', `${side}: weight ${v} shown as picked`);
    }
    await page.locator('#chartFull .reel-toolbar [data-act="draw-delete"]').click();
  }
  assert.equal(await page.locator('#chartFull .cf-vm-pick').count(), 0, 'no menu: ▲ / ▼ place straight away');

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
  await p.locator('#chartFull [data-act="view-mark"][data-side="buy"]').click();
  const fit = await p.locator('#chartFull .reel-chart .reel-pos-view.is-buy').evaluate(ln => {
    const dot = ln.parentNode.querySelector('.reel-view-tri.is-buy');
    const x1 = +ln.getAttribute('x1'), x2 = +ln.getAttribute('x2'), cx = +dot.getAttribute('cx');
    return { x1, x2, cx, ratio: (cx - x1) / (x2 - cx) };
  });
  // Where the dot belongs: 4 / 10 of the way along the line. The SVG writes
  // each coordinate to 0.1 (posViewLineSvg), so it can be 0.1 off that. The
  // ratio itself was checked to 0.02 until 2026-12-12, when the fixture's
  // dates moved a day, the line came out 4.9 units long and rounding alone put
  // the ratio at 0.633: a 1 : 1 line would still miss here by about 0.5.
  const want = fit.x1 + (fit.x2 - fit.x1) * 0.4;
  assert.ok(fit.x2 > fit.x1 && Math.abs(fit.cx - want) <= 0.1 + 1e-9, 'the buy line runs from the middle line to the top edge (4 : 6 about the dot): ' + JSON.stringify({ ...fit, want }));
  await context.close();
  console.log('PASS: ▲ / ▼ place a Position with the Buy / Sell line on its entry, fitted to the channel half');
};
