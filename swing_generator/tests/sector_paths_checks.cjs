// Market > Sector Rotation > Show paths (user, 2026-12-31): dotted paths; a tap on
// a line, or a name, highlights that sector and fades the others; a tap on a
// weekly point says its date. Run from app_smoke.cjs.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');

const WEEK = '2026-12-25', trail = pts => ({ trail: pts, strength: pts.at(-1)[0], direction: pts.at(-1)[1] });
const SECTORS = [
  { name: 'Technology', members: 20, zone: 'Leading', ...trail([[-8, -8], [-7, -4], [-6, 0.5], [-4, 4], [-1, 7], [2, 8], [5, 8], [7, 6]]) },
  { name: 'Healthcare', members: 20, zone: 'Weakening', ...trail([[8, 3], [7, 2], [7, 1], [6, -1], [5, -3], [4, -4], [3, -6], [2, -7]]) },
  { name: 'Energy', members: 20, zone: 'Lagging', ...trail([[-3, 3], [-4, 2], [-5, 1], [-6, -1], [-6, -3], [-5, -5], [-4, -6], [-3, -8]]) },
];
const ROTATION = { as_of: WEEK, wheel: { week: WEEK, sectors: SECTORS, previous: [] }, leaders: { list: [] } };
const dataDir = path.join(__dirname, '../webapp/publish/browser-data');

module.exports = async browser => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    const errors = [], context = await browser.newContext({ viewport }), page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/ma500/**', route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]), f = path.join(dataDir, rel);
      let body = fs.existsSync(f) ? fs.readFileSync(f) : Buffer.from('null');
      if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
      if (rel === 'rotation.json') body = JSON.stringify(ROTATION);
      return route.fulfill({ contentType: 'application/json', body });
    });
    await page.addInitScript(() => { localStorage.setItem('swingpulse-rot-paths', '1'); localStorage.setItem('swingpulse-dash-open', '{"rotationCard":true}'); });
    await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await page.evaluate(() => window.SP.navigateToTab('dashboard'));
    if (viewport.width < 700) await page.locator('[data-mk-sec="sectors"]').click();
    const wheel = page.locator('.rot-wheel');
    await wheel.waitFor({ state: 'visible' });
    await wheel.scrollIntoViewIfNeeded();
    const state = () => page.evaluate(() => ({ on: [...document.querySelectorAll('.rot-path.is-on')].map(g => g.dataset.rotPath),
      dim: document.querySelectorAll('.rot-path.is-dim').length, date: document.querySelector('.rot-date')?.textContent || '',
      dots: [...document.querySelectorAll('.rot-path polyline')].every(l => +l.getAttribute('stroke-dasharray').split(' ')[1] >= 4),
      said: document.querySelector('.rot-said').textContent }));
    // A place on a sector's line, `i` its week (halves are between two weeks).
    const tap = async (name, i) => { const p = await page.evaluate(([name, i]) => {
      const svg = document.querySelector('.rot-wheel'), l = [...svg.querySelectorAll('.rot-path')].find(g => g.dataset.rotPath === name).querySelector('polyline');
      const q = l.getAttribute('points').split(' ').map(s => s.split(',').map(Number)), a = q[Math.floor(i)], b = q[Math.ceil(i)], r = svg.getBoundingClientRect();
      return [r.left + (a[0] + b[0]) / 2 * r.width / 340, r.top + (a[1] + b[1]) / 2 * r.height / 270]; }, [name, i]);
      await page.mouse.click(...p); };
    let s = await state();
    assert.ok(s.dots && !s.on.length && !s.dim, 'all dotted, none faded: ' + JSON.stringify(s));
    await tap('Technology', 1.5);
    s = await state();
    assert.deepEqual([s.on, s.dim, s.date], [['Technology'], 2, ''], 'a tapped line stands out');
    assert.match(s.said, /Lagging 6 Nov → Improving 20 Nov → Leading 11 Dec/, s.said);
    await tap('Technology', 2);
    assert.equal((await state()).date, 'Fri 20 NovImproving');
    await tap('Technology', 7);
    assert.equal((await state()).date, 'Fri 25 DecLeading');
    await tap('Technology', 7);
    assert.equal((await state()).date, '', 'the same point again closes it');
    await page.locator('[data-rot-step="1"]').click();
    assert.deepEqual((await state()).on, ['Healthcare']);
    await page.locator('[data-rot-pick="Energy"]').click();
    assert.deepEqual((await state()).on, ['Energy']);
    await tap('Healthcare', 0.5);
    assert.deepEqual((await state()).on, ['Healthcare'], 'a faded line can still be tapped');
    const r = await wheel.boundingBox();
    await page.mouse.click(r.x + r.width * .5, r.y + r.height * .97);
    s = await state();
    assert.ok(!s.on.length && !s.dim, 'an empty spot shows all again');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS: sector paths are dotted, highlight on a tap and give each point its date');
};
