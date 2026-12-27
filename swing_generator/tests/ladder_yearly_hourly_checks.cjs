const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const openChart = require('./chart_open.cjs');

// Yearly ladders on every timeframe (user, 2026-12-12: "The 1h split for 10%
// yearly should apply across all hourly time frames", then "as a standard
// yearly ladder should show on all timeframes with its splits"): once per
// device, every saved Yearly ladder is switched on for Yearly, Monthly,
// Daily, 2H and 1H, one with 1H switched off included; and on 3H (added
// 2026-12-16) by a second once-per-device pass, sp-ladder-yearly-3h-2026-12-16. Daily and Monthly
// ladders are left alone by it, and then deleted by the update after it
// (ladder_md_delete_checks).
// Fresh context: it starts from a device with those ladders saved.
module.exports = async function checkLadderYearlyHourly(page) {
  const context = await page.context().browser().newContext({ viewport: { width: 390, height: 844 } });
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  await p.route('**/ma500/**', async route => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    let body = fs.existsSync(path.join(dataDir, rel)) ? fs.readFileSync(path.join(dataDir, rel)) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    await route.fulfill({ contentType: 'application/json', body });
  });
  const lad = (link, home, tfs) => ({ kind: 'ladder', p1: 90, p4: 105, strokeWeight: 2, link, ...(home ? { home } : {}), tfs });
  const ladders = [lad('Lyr', 'Y', ['1H', 'D', 'M', 'Y']), lad('Lyroff', 'Y', ['D', 'M', 'Y']),
    lad('Lmon', 'M', ['1H', 'D', 'M']), lad('Lday', null, ['1H', 'D'])];
  const per = {};
  for (const tf of ['1H', 'D', 'M', 'Y']) per[tf] = ladders.map(d => ({ ...d, tfs: d.tfs.slice() }));
  await p.addInitScript(s => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('sp-channels', JSON.stringify(s));
  }, { TEST: per });
  await p.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  await p.waitForFunction(() => localStorage.getItem('sp-ladder-yearly-all-2026-12-12') && localStorage.getItem('sp-ladder-yearly-15m-2026-12-22') && localStorage.getItem('sp-ladder-yearly-6h-2026-12-26') && localStorage.getItem('sp-ladder-yearly-3d-2026-12-27') && localStorage.getItem('sp-ladder-md-delete-2026-12-12'), null, { timeout: 60000 });
  const got = await p.evaluate(() => JSON.parse(localStorage.getItem('sp-channels') || '{}').TEST || {});
  const tfsOf = (tf, link) => ((got[tf] || []).find(d => d && d.link === link) || {}).tfs;
  for (const tf of ['1H', 'D', 'M', 'Y']) {
    // Every timeframe the app shows: 1H is hidden since 2026-12-12.
    assert.deepEqual(tfsOf(tf, 'Lyr'), ['15m', '3H', '6H', 'D', '3D', 'M', 'Y'], tf + ': a Yearly ladder is on every timeframe');
    assert.deepEqual(tfsOf(tf, 'Lyroff'), ['15m', '3H', '6H', 'D', '3D', 'M', 'Y'], tf + ': a Yearly ladder with a timeframe off is switched back on everywhere');
    assert.equal(tfsOf(tf, 'Lmon'), undefined, tf + ': a Monthly ladder is not made Yearly (it is deleted)');
    assert.equal(tfsOf(tf, 'Lday'), undefined, tf + ': a Daily ladder is not made Yearly (it is deleted)');
  }
  assert.ok((got['3H'] || []).some(d => d && d.link === 'Lyr'), 'the Yearly ladder is copied onto 2H: ' + JSON.stringify(got['3H']));
  assert.ok((got['3H'] || []).some(d => d && d.link === 'Lyr'), 'the Yearly ladder is copied onto 3H: ' + JSON.stringify(got['3H']));
  assert.ok((got['6H'] || []).some(d => d && d.link === 'Lyr'), 'the Yearly ladder is copied onto 6H: ' + JSON.stringify(got['6H']));
  // On the small timeframes its 10% lines stand out from the division lines at
  // every size (user, 2026-12-26: "10, 20, 30, 40, 50 ... are a little bit bolder").
  for (const width of [390, 1440]) {
    await p.setViewportSize({ width, height: 844 });
    for (const weight of [1, 2, 3]) {
      await p.evaluate(v => {
        const all = JSON.parse(localStorage.getItem('sp-channels'));
        Object.values(all.TEST).flat().forEach(d => { if (d && d.kind === 'ladder') { d.strokeWeight = v; d.p1 = 60; d.p4 = 180; } });
        localStorage.setItem('sp-channels', JSON.stringify(all));
      }, weight);
      await p.reload({ waitUntil: 'networkidle' });
      if (await p.locator('.up-skip').isVisible()) await p.locator('.up-skip').click();
      for (const tf of ['D', '6H', '3H']) {
        // Measure this timeframe's own chart: the last one stays up for a moment,
        // then a placeholder while the bars load.
        await p.evaluate(tf => { if (document.body.dataset.tf !== tf) document.querySelector('#chartFullHost svg.reel-svg')?.setAttribute('data-before', ''); }, tf);
        await openChart(p, 'TEST', tf);
        await p.locator('#chartFullHost svg.reel-svg:not([data-before]) .reel-ladder-sub').first().waitFor({ state: 'attached' });
        const w = await p.evaluate(() => {
          const q = c => [...document.querySelectorAll('#chartFullHost svg.reel-svg ' + c)].map(e => parseFloat(getComputedStyle(e).strokeWidth));
          return { ten: q('.reel-ladder:not(.reel-ladder-key)'), split: q('.reel-ladder-sub'), ends: q('.reel-ladder-key') };
        });
        const at = `${width}px ${tf} weight ${weight}: ` + JSON.stringify(w);
        assert.ok(w.ten.length && w.split.length, 'the ladder is split ' + at);
        assert.ok(Math.min(...w.ten) >= Math.max(...w.split) * 1.7, '10% lines bolder than the division lines ' + at);
        assert.ok(w.ends.every(e => e > Math.max(...w.ten)), 'the ends stay the boldest ' + at);
      }
    }
  }
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS: every Yearly ladder on every timeframe once per device; Monthly and Daily ladders not made Yearly');
};
