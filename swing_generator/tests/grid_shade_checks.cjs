// Shading every other gap (user, 2026-11-29: "Just make sure the shades works
// properly while all white on white"). On a full-screen Daily chart with the
// Term grid, grey shading on and the chart pinched out over the time ahead:
// every unshaded gap is exactly the chart's own white from top to bottom, every
// shaded gap is one even colour from top to bottom, and the two alternate, out
// past the newest bar too. Read off the pixels of a screenshot, not the SVG,
// so a tint from anything drawn over a gap would fail it. Run from
// app_smoke.cjs with its browser, on a page of its own.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');

module.exports = async browser => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  await page.route('**/ma500/**', async route => {
    const relative = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    const file = path.join(dataDir, relative);
    let body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    await route.fulfill({ contentType: 'application/json', body });
  });
  await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
  await openChart(page, 'TEST', 'D');

  // Term grid, shading on, grey; then close the menu.
  const menuBtn = page.locator('#chartFull [data-act="grid-menu"]').first();
  const menu = page.locator('.reel-grid-menu');
  const openMenu = async () => { if (!await menu.count()) { await menuBtn.click(); await menu.waitFor(); } };
  await openMenu();
  await menu.locator('[data-act="time-grid-set"][data-division="T"]').click();
  await openMenu();
  if (await menu.locator('[data-act="grid-set"][data-part="on"]').getAttribute('aria-checked') !== 'true')
    await menu.locator('[data-act="grid-set"][data-part="on"]').click();
  await openMenu();
  await menu.locator('[data-act="grid-set"][data-part="color"]').last().click();
  if (await menu.count()) await menuBtn.click();
  await page.waitForFunction(() => !document.querySelector('.reel-grid-menu'));

  // Pinched out so several terms of the time ahead are on screen.
  const host = page.locator('#chartFull .reel-chart');
  const box = await host.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 3; i++) { await page.keyboard.down('Control'); await page.mouse.wheel(0, 80); await page.keyboard.up('Control'); }
  await page.waitForTimeout(300);

  // The gaps, in page pixels: between consecutive Term lines inside the plot.
  const geo = await host.evaluate(h => {
    const svg = h.querySelector('svg'), r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal, L = h._reelCtx.L;
    const sx = r.width / vb.width, sy = r.height / vb.height;
    const xs = [...h.querySelectorAll('.reel-tgrid-g line')].map(l => +l.getAttribute('x1')).filter(x => x > L.x0 && x < L.x1).sort((a, b) => a - b);
    const edges = [L.x0, ...xs, L.x1].map(x => r.left + x * sx);
    return { edges, top: r.top + L.gTop * sy, bot: r.top + L.gBot * sy, bg: getComputedStyle(h).backgroundColor };
  });
  assert.ok(geo.edges.length >= 5, 'several term gaps on screen: ' + geo.edges.length);
  const shot = await page.screenshot();
  // Pixels read in a blank page's canvas (no image library needed).
  const reader = await context.newPage();
  await reader.setContent('<canvas></canvas>');
  const gaps = await reader.evaluate(async ({ png, g }) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + png;
    await img.decode();
    const c = document.querySelector('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const out = [];
    // The top 25% sits under the glass header; sample below it, avoiding
    // the line itself and the bars on the left.
    const y0 = Math.round(g.top + (g.bot - g.top) * 0.3), y1 = Math.round(g.bot - 4);
    for (let i = 0; i + 1 < g.edges.length; i++) {
      const a = g.edges[i], z = g.edges[i + 1];
      if (z - a < 12) continue;
      const x = Math.round((a + z) / 2);
      const seen = new Map();
      for (let y = y0; y <= y1; y += 3) {
        const [r, gg, b] = ctx.getImageData(x, y, 1, 1).data;
        const k = `${r},${gg},${b}`;
        seen.set(k, (seen.get(k) || 0) + 1);
      }
      out.push({ x, colours: [...seen.entries()].sort((p, q) => q[1] - p[1]) });
    }
    return out;
  }, { png: shot.toString('base64'), g: geo });
  await reader.close();

  // Each gap is one colour top to bottom: its main colour is at least 80% of
  // the samples. The rest (~12% on the fixture) are the horizontal price lines
  // crossing it; a tint over a fifth of a gap or more fails here, and a tint
  // over a whole gap changes its main colour, which the checks below catch.
  assert.ok(gaps.length >= 4, 'at least four gaps: ' + JSON.stringify(gaps.map(gp => gp.colours.slice(0, 2))));
  // A gap holding the price bars (dark pixels) is left out of this one.
  const ink = gp => gp.colours.some(([k]) => k.split(',').every(v => +v < 120));
  gaps.filter(gp => !ink(gp)).forEach(gp => {
    const total = gp.colours.reduce((s, [, n]) => s + n, 0);
    assert.ok(gp.colours[0][1] / total >= 0.8, `a gap is one colour top to bottom (${gp.colours[0][1]}/${total}): ${JSON.stringify(gp.colours.slice(0, 6))}`);
  });
  const main = gaps.map(gp => gp.colours[0][0]);
  const white = '255,255,255';
  for (let i = 1; i < main.length; i++)
    assert.notEqual(main[i], main[i - 1], `neighbouring gaps alternate: ${main.join(' | ')}`);
  const whites = main.filter(c => c === white), shaded = main.filter(c => c !== white);
  assert.ok(whites.length && shaded.length, `both white and shaded gaps: ${main.join(' | ')}`);
  // Same rect, fill and opacity can still rasterise one level of 255 apart when
  // a gap's edge moves by a fraction of a pixel (2026-12-25); any real tint is more.
  const rgb = shaded.map(c => c.split(',').map(Number));
  assert.ok([0, 1, 2].every(ch => Math.max(...rgb.map(c => c[ch])) - Math.min(...rgb.map(c => c[ch])) <= 1),
    `every shaded gap is the same colour: ${shaded.join(' | ')}`);
  assert.equal(geo.bg, 'rgb(255, 255, 255)', 'the chart itself is white');
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS: shading every other gap: white gaps pure white, shaded gaps one even colour, alternating over the time ahead');
};
