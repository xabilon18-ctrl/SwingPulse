// Market > Movers and Ranking (user, 2026-12-31): the markets going up and the ones
// going down in two lists; the ranking's year and 3-month moves, and the record of
// the rule before it. Run from app_smoke.cjs.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');

const MOVES = { TEST: 1, UPA: 4, UPB: 9, DNA: -2, DNB: -7, FLAT: 0 };
const dataDir = path.join(__dirname, '../webapp/publish/browser-data');

module.exports = async browser => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    const errors = [], context = await browser.newContext({ viewport }), page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/swingpulse-cron.xabilon18.workers.dev/**', r => r.fulfill({ contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
    await page.route('**/ma500/**', route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]), f = path.join(dataDir, rel);
      let body = fs.existsSync(f) ? fs.readFileSync(f) : Buffer.from('null');
      if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
      if (rel === 'signals.json') { const j = JSON.parse(body); j.data = Object.keys(MOVES).map(n => ({ ...j.data[0], instrument_name: n })); body = JSON.stringify(j); }
      if (rel === 'quotes.json') body = JSON.stringify({ q: Object.fromEntries(Object.entries(MOVES).map(([n, m]) => [n, { p: 100 + m, pc: 100, t: new Date().toISOString() }])) });
      if (rel === 'rotation.json') body = JSON.stringify({ as_of: '2026-12-30', wheel: { week: '2026-12-25', sectors: [] },
        leaders: { list: [{ rank: 1, name: 'UPA', sector: 'Technology', cls: 'Equity', mom_12m: 41.9, mom_3m: 13, below_high: 2, steady: 90, score: 1.6 }] } });
      if (rel === 'rotation_paper.json') body = JSON.stringify({ started: '2026-12-31', holdings: ['UPA'], nav: [{ date: '2026-12-31', port: 99.9, basket: 100 }],
        retired: [{ started: '2026-09-10', nav: [{ date: '2026-12-30', port: 92.5, basket: 94.5 }] }] });
      return route.fulfill({ contentType: 'application/json', body });
    });
    await page.addInitScript(() => localStorage.setItem('swingpulse-dash-open', '{"leadersCard":true}'));
    await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await page.evaluate(() => window.SP.navigateToTab('dashboard'));
    const section = async k => { if (viewport.width < 700) await page.locator(`[data-mk-sec="${k}"]`).click(); };
    await section('movers');
    await page.locator('#dashMovers').waitFor({ state: 'visible' });
    const seen = await page.evaluate(() => [...document.querySelectorAll('#dashMovers .cf-gh, #dashMovers [data-wl-row]')].map(e => e.dataset.wlRow || e.textContent));
    assert.deepEqual(seen, ['Going up', 'UPB', 'UPA', 'TEST', 'Going down', 'DNB', 'DNA']);
    assert.match(await page.locator('#dashMovers .mk-note').textContent(), /previous day's close/);
    await section('ranking');
    const text = (await page.locator('#leadersBody').innerText()).replace(/\s+/g, ' ');
    assert.match(text, /still climbing/);
    assert.match(text, /3 months \+13\.0%.*\+41\.9%/);
    assert.match(text, /ranking before this one, 10 Sept?–30 Dec: -7\.50%, average basket -5\.50%/);
    assert.deepEqual(errors, []);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/lists-${viewport.width}.png` });
    await context.close();
  }
  console.log('PASS: movers up and down apart; the ranking says what it lists');
};
