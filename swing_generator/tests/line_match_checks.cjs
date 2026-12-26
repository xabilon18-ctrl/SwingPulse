const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const openChart = require('./chart_open.cjs');

// Every drawn line has the time grid's thickness at the same Thin / Medium /
// Thick setting, and its black (user, 2026-12-26: "They should be the same size
// ... and the same color black"), on phone, iPad and laptop. A ladder's 0% / 100%
// ends stay bold.
module.exports = async function checkLineMatch(browser, name = 'TEST', url = 'http://127.0.0.1:8000') {
  for (const [w, h] of [[390, 844], [1024, 768], [1440, 900]]) {
    const cx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block' });
    try {
      const page = await cx.newPage();
      await page.route('**/ma500/**', async r => {
        const f = path.join(__dirname, '../webapp/publish/browser-data', decodeURIComponent(new URL(r.request().url()).pathname.split('/ma500/')[1]));
        let b = fs.existsSync(f) ? fs.readFileSync(f) : Buffer.from('null');
        if (b[0] === 0x1f && b[1] === 0x8b) b = zlib.gunzipSync(b);
        await r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: b });
      });
      await page.goto(url, { waitUntil: 'networkidle' });
      if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
      await openChart(page, name, 'D');
      for (const v of [1, 2, 3]) {
        const r = await page.evaluate(([n, v]) => {
          const host = document.getElementById('chartFullHost'), b = host._reelCtx.b, N = b.t.length, c = b.c[N - 1], t = k => b.t[N - k];
          const base = { t1: t(60), t2: t(2), strokeWeight: v };
          const list = [
            { kind: 'channel', ...base, p1: c * .97, p2: c, up: c * .02, dn: -c * .02 },
            { kind: 'trend', ...base, p1: c * .95, p2: c * .98 }, { kind: 'hline', p: c * 1.01, strokeWeight: v },
            { kind: 'ladder', p1: c * .9, p4: c * 1.1, strokeWeight: v }];
          return { list, n };
        }, [name, v]);
        await page.evaluate(({ list, n }) => localStorage.setItem('sp-channels', JSON.stringify({ [n]: { D: list } })), r);
        await page.reload({ waitUntil: 'networkidle' });
        if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
        await openChart(page, name, 'D');
        const got = await page.evaluate(() => {
          const svg = document.querySelector('#chartFullHost svg.reel-svg');
          return [...svg.querySelectorAll('.reel-draw :is(.reel-ch-edge,.reel-ch-mid,.reel-ladder,.reel-ladder-sub)')].map(e => {
            const s = getComputedStyle(e), g = e.closest('.reel-draw');
            return { kind: g.dataset.strokeKind, cls: e.getAttribute('class'), w: parseFloat(s.strokeWidth), c: s.stroke, o: +s.strokeOpacity,
              key: /ladder-(key|bold)/.test(e.getAttribute('class')), k: svg.viewBox.baseVal.width > 1000 ? 360 / 520 : 1 };
          });
        });
        const at = `${w}px weight ${v}: `, want = [1, 1.7, 2.6][v - 1];
        for (const kind of ['channel', 'trend', 'hline', 'ladder']) assert.ok(got.some(x => x.kind === kind), at + kind + ' is drawn');
        for (const x of got.filter(x => !x.key)) {
          assert.ok(Math.abs(x.w - want * x.k) < 0.01, at + 'the grid\'s thickness: ' + JSON.stringify(x));
          assert.equal(x.o, 1, at + 'solid, not see-through: ' + JSON.stringify(x));
          assert.equal(x.c, 'rgb(0, 0, 0)', at + 'black: ' + JSON.stringify(x));
        }
        assert.ok(got.filter(x => x.key).every(x => x.w > want * x.k * 1.5), at + 'a ladder\'s ends stay bold');
      }
    } finally { await cx.close(); }
  }
  console.log('PASS: drawn lines match the time grid in thickness and black, on phone, iPad and laptop');
};
