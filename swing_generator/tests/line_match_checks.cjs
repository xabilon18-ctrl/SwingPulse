const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const openChart = require('./chart_open.cjs');

// Every drawn line has the time grid's thickness at the same Thin / Medium /
// Thick setting, and its black (user, 2026-12-26: "They should be the same size
// ... and the same color black"), on phone, iPad and laptop. A ladder's 0% / 100%
// ends stay bold.
module.exports = async function checkLineMatch(browser, name = 'TEST', url = 'http://127.0.0.1:8000') {
  for (const [w, h, dpr] of [[390, 844, 1], [1024, 768, 1], [1440, 900, 2]]) {
    const cx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, serviceWorkers: 'block' });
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
      let thinner = 0;
      for (const v of [1, 2, 3]) {
        const r = await page.evaluate(([n, v]) => {
          const host = document.getElementById('chartFullHost'), b = host._reelCtx.b, N = b.t.length, c = b.c[N - 1], t = k => b.t[N - k];
          const base = { t1: t(60), t2: t(2), strokeWeight: v };
          const list = [
            { kind: 'channel', ...base, p1: c * .97, p2: c, up: c * .02, dn: -c * .02 },
            { kind: 'trend', ...base, p1: c * .95, p2: c * .98 }, { kind: 'hline', p: c * 1.01, strokeWeight: v },
            { kind: 'vline', t: t(20), strokeWeight: v }, { kind: 'triangle', ...base, p1: c * .97, p2: c * 1.02, t3: t(30), p3: c * .99 },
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
              grid: getComputedStyle(svg.querySelector('.reel-tgrid:not([class*="reel-tgrid-"])') || svg).strokeDasharray,
              key: /ladder-(key|bold)/.test(e.getAttribute('class')), crisp: s.shapeRendering === 'crispedges' || s.shapeRendering === 'crispEdges',
              dots: s.strokeWidth && parseFloat(s.strokeWidth) * svg.getBoundingClientRect().width / svg.viewBox.baseVal.width * devicePixelRatio, da: s.strokeDasharray, k: svg.viewBox.baseVal.width > 1000 ? 360 / 520 : 1 };
          });
        });
        const at = `${w}px weight ${v}: `, want = [1, 1.7, 2.6][v - 1];
        for (const kind of ['channel', 'trend', 'hline', 'vline', 'triangle', 'ladder']) assert.ok(got.some(x => x.kind === kind), at + kind + ' is drawn');
        for (const x of got.filter(x => !x.key)) {
          // A split ladder's 10% lines are bolder than its division lines.
          const w1 = /ladder-daily/.test(x.cls) ? [2, 3.2, 4.6][v - 1] : want;
          if (x.k === 1 || x.kind !== 'ladder') assert.ok(Math.abs(x.w - w1 * x.k) < 0.01, at + 'the grid\'s thickness: ' + JSON.stringify(x));
          assert.equal(x.o, 1, at + 'solid, not see-through: ' + JSON.stringify(x));
          if (x.grid !== 'none') assert.equal(x.da, x.grid, at + 'the grid\'s own dots: ' + JSON.stringify(x));
          assert.equal(x.c, 'rgb(0, 0, 0)', at + 'black: ' + JSON.stringify(x));
        }
        // On a wide chart a ladder is whole screen dots, so its black is not smeared
        // into greys (user, 2026-12-26: "on the laptop ... a little bit grayish").
        if (got[0].k !== 1) {
          const lad = got.filter(x => x.kind === 'ladder'), of = f => lad.filter(f).map(x => Math.round(x.dots));
          for (const x of lad) assert.ok(x.crisp && x.dots > 0.9 && Math.abs(x.dots - Math.round(x.dots)) < 0.03, at + 'whole screen dots: ' + JSON.stringify(x));
          const sub = of(x => /ladder-sub/.test(x.cls)), ten = of(x => !x.key && !/ladder-sub/.test(x.cls)), ends = of(x => /ladder-key/.test(x.cls));
          assert.ok(!sub.length || Math.min(...ten) > Math.max(...sub), at + `10% lines ${ten[0]} over division lines ${sub[0]}`);
          assert.ok(Math.min(...ends) > Math.max(...ten), at + `ends ${ends[0]} over 10% lines ${ten[0]}`);
          // Thin, Medium and Thick stay apart, also on a screen of one dot a pixel.
          assert.ok(v === 1 || Math.min(...ten) > thinner, at + `10% lines ${ten[0]} over the thinner choice's ${thinner}`);
          thinner = Math.max(...ten);
        }
        if (got.some(x => /ladder-sub/.test(x.cls))) assert.ok(got.some(x => /ladder-daily/.test(x.cls) && !x.key), at + 'the 10% lines stand out from the division lines');
        assert.ok(got.filter(x => x.key).every(x => x.w > want * x.k * 1.5), at + 'a ladder\'s ends stay bold');
      }
      // Dashed: the grid's own dashed line (year / term), same dash, gap, thickness and
      // colour, every size and the channel's middle too (user, 2026-12-26: "the same
      // size, the same length, same everything"). A ladder keeps its own thicknesses.
      for (const v of [1, 2, 3]) {
        await page.evaluate(([n, v]) => {
          const all = JSON.parse(localStorage.getItem('sp-channels'));
          all[n].D.forEach(d => { d.dash = true; d.strokeWeight = v; });
          localStorage.setItem('sp-channels', JSON.stringify(all));
        }, [name, v]);
        await page.reload({ waitUntil: 'networkidle' });
        if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
        await openChart(page, name, 'D');
        const d = await page.evaluate(v => {
          const svg = document.querySelector('#chartFullHost svg.reel-svg'), had = svg.dataset.gridWeight;
          const st = e => { const s = getComputedStyle(e); return { cls: e.getAttribute('class'), da: s.strokeDasharray, w: parseFloat(s.strokeWidth), c: s.stroke, o: s.strokeOpacity, cap: s.strokeLinecap, ve: s.vectorEffect }; };
          svg.dataset.gridWeight = v;
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
          line.setAttribute('class', 'reel-tgrid reel-tgrid-admin');
          svg.querySelector('.reel-tgrid-g').append(line);
          const grid = st(line);
          // Big screens draw every line at 360/520 (set when the chart is drawn).
          if (svg.viewBox.baseVal.width > 1000) grid.w *= 360 / 520;
          line.remove(); svg.dataset.gridWeight = had;
          return { grid, drawn: [...svg.querySelectorAll('.reel-draw :is(.reel-ch-edge,.reel-ch-mid).is-dash')].map(st),
            ladder: [...svg.querySelectorAll('.reel-draw :is(.reel-ladder:not(.reel-ladder-key),.reel-ladder-sub).is-dash')].map(st) };
        }, v);
        const at = `${w}px dashed weight ${v}: `, { cls, ...grid } = d.grid;
        assert.ok(d.drawn.some(x => /ch-mid/.test(x.cls)) && d.drawn.length === 4 && d.ladder.length, at + 'lines are drawn: ' + d.drawn.length);
        for (const { cls: c, w: xw, ...x } of d.drawn) {
          const { w: gw, ...rest } = grid;
          assert.deepEqual(x, rest, at + 'exactly the grid\'s dashed line: ' + c);
          assert.ok(Math.abs(xw - gw) < 0.01, at + `the grid's thickness ${gw}, not ${xw}: ` + c);
        }
        for (const x of d.ladder) assert.equal(x.da, grid.da, at + 'a ladder has the grid\'s dash: ' + x.cls);
      }
    } finally { await cx.close(); }
  }
  console.log('PASS: drawn lines match the time grid in thickness and black, on phone, iPad and laptop');
};
