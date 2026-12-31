// Alerts on 15m and 2m (user, 2026-12-31): 15m from alerts_15m.json, 2m worked out
// from the bars of the instruments on the lists. Run from app_smoke.cjs.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const { events } = require('../webapp/static/js/modules/minute-signals.js');
const dataDir = path.join(__dirname, '../webapp/publish/browser-data');

// Waves across MA500, ending now.
const end = Math.floor(Date.now() / 120000) * 120, rows = [];
for (let i = 0, last = 100; i < 1600; i++) {
  const c = 100 + 2 * Math.sin(i / 40);
  rows.push([end - (1599 - i) * 120, last, Math.max(last, c) + .01, Math.min(last, c) - .01, c]); last = c;
}
const day = events(rows.slice(0, -1)).filter(e => e.t * 1000 > Date.now() - 864e5 + 6e4);
const yahoo = from => { const r = rows.filter(x => x[0] >= from), col = k => r.map(x => x[k]);
  return { chart: { result: [{ meta: {}, timestamp: col(0), indicators: { quote: [{ open: col(1), high: col(2), low: col(3), close: col(4) }] } }] } }; };

module.exports = async browser => {
  assert.ok(day.some(e => /1/.test(e.code)) && day.some(e => /[34]/.test(e.code)), 'the made-up bars fire');
  const ago = h => new Date(Date.now() - h * 36e5).toISOString().slice(0, 16).replace('T', ' ');
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    const errors = [], asked = [], context = await browser.newContext({ viewport }), page = await context.newPage(), wide = viewport.width > 1000;
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/swingpulse-cron.xabilon18.workers.dev/**', r => {
      const u = new URL(r.request().url()), s = u.searchParams.get('s');
      if (u.pathname === '/hist') asked.push(s);
      return r.fulfill({ status: s === 'BAD' && u.pathname === '/hist' ? 502 : 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(u.pathname === '/hist' ? yahoo(+u.searchParams.get('from') || 0) : {}) });
    });
    await page.route('**/ma500/**', route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]), f = path.join(dataDir, rel);
      let body = fs.existsSync(f) ? fs.readFileSync(f) : Buffer.from('null');
      if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
      if (rel === 'signals.json') { const j = JSON.parse(body); j.data = ['TEST', 'BROKEN', 'OTHER'].map(n => ({ ...j.data[0], instrument_name: n })); body = JSON.stringify(j); }
      if (rel === 'quotes.json') body = JSON.stringify({ q: Object.fromEntries([['TEST', 'TST'], ['BROKEN', 'BAD'], ['OTHER', 'OTH']].map(([n, y]) => [n, { p: 101, pc: 100, y, t: new Date().toISOString() }])) });
      if (rel === 'alerts_15m.json') body = JSON.stringify({ generated_at: 'x', ev: [['TEST', '15m', 'B3', 0, 1, ago(1), 105], ['OTHER', '15m', 'S4', 0, -1, ago(2), 107]] });
      return route.fulfill({ contentType: 'application/json', body });
    });
    await page.addInitScript(() => {
      if (!localStorage.getItem('sp-watchlists')) localStorage.setItem('sp-watchlists', JSON.stringify({ lists: [{ id: 'a', name: 'Mine', items: ['TEST', 'BROKEN'] }], mod: 1 }));
      if (!localStorage.getItem('swingpulse-al-ui')) localStorage.setItem('swingpulse-al-ui', JSON.stringify({ scope: 'mine', tf: '3H' }));
    });
    await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await page.evaluate(() => window.SP.navigateToTab('scanner'));
    const box = wide ? page.locator('.al-box').first() : page.locator('#alertsPane'), rowsOf = tf => box.locator(`.al-row[data-al-tf="${tf}"]`);
    await box.locator('[data-al-tf="15m"].al-chip').click();
    await rowsOf('15m').first().waitFor();
    assert.deepEqual(await rowsOf('15m').evaluateAll(l => l.map(r => r.dataset.alOpen)), ['TEST'], 'my lists only');
    assert.deepEqual(asked, [], 'no 2m bars asked for until 2m is shown');
    await box.locator('[data-al-tf="2m"].al-chip').click();
    await rowsOf('2m').first().waitFor();
    await page.waitForFunction(() => /1 without/.test(document.querySelector('.al-mn')?.textContent || ''));
    assert.match(await box.locator('.al-mn').innerText(), /1 of 2 checked, 1 without 2-minute bars/);
    assert.equal(await rowsOf('2m').count(), day.length);
    assert.match(await rowsOf('2m').first().innerText(), new RegExp(day[day.length - 1].code + ' (turns|pullback)'));
    assert.deepEqual([...new Set(asked)].sort(), ['BAD', 'TST'], 'nothing off the lists is asked for');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/minute-${viewport.width}.png` });
    // The pick stays; B3 · B4 alone on 3H too.
    if (wide) { assert.equal(await page.locator('.al-box').count(), 2); assert.equal(await page.locator('.al-box').nth(1).getAttribute('aria-label'), 'Daily alerts'); }
    else {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'four timeframes fit the phone');
      await page.locator('.al-smart [data-al-kind="b1"]').click();
      assert.equal(await rowsOf('2m').count(), day.filter(e => /1/.test(e.code)).length, 'B1 and S1 alone');
      await page.locator('[data-al-tf="3H"].al-chip').click();
      await page.locator('.al-smart [data-al-kind="b34"]').click();
      assert.ok((await rowsOf('3H').locator('.al-what b').allInnerTexts()).every(t => !/^[BS][12]/.test(t)));
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS: signals on 15m and 2m in Alerts, 2m from the lists only');
};
