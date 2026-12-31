const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const openChart = require('./chart_open.cjs');

// 6H and 3D removed (user, 2026-12-27: "delete the 6 hour and the 3 day"): a
// device last left on one opens on Daily, neither is offered, everything
// drawn on them is deleted ("they must go"), and a channel also shown on Daily
// stays on Daily, where a new one is on Daily alone.
module.exports = async function checkRetiredTimeframes(page) {
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  const read = rel => {
    const file = path.join(dataDir, rel);
    const body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
    return body[0] === 0x1f && body[1] === 0x8b ? zlib.gunzipSync(body) : body;
  };
  const cid = JSON.parse(read('chart/index.json')).chunks.TEST;
  const b = JSON.parse(read(`chart/D/${cid}.json`)).data.TEST, n = b.t.length, c = b.c[n - 1];
  const ch = (k, more) => ({ kind: 'channel', t1: b.t[n - 60], p1: c * k, t2: b.t[n - 1], p2: c * k * 1.02, up: c * 0.02, dn: -c * 0.02, ...more });
  const linked = ch(1, { link: 'Lold', tfs: ['1m', '6H', 'D', '3D'] });
  for (const old of ['6H', '3D']) {
    const context = await page.context().browser().newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const p = await context.newPage(), errors = [], asked = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.route('**/ma500/**', async route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
      asked.push(rel);
      await route.fulfill({ contentType: 'application/json', body: read(rel) });
    });
    await p.addInitScript(s => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('sp-channels', JSON.stringify(s.draw));
      localStorage.setItem('swingpulse-chart-tf', s.old);
      localStorage.setItem('swingpulse-tf', s.old);
    }, { old, draw: { TEST: { D: [linked], '6H': [linked, ch(0.9)], '3D': [linked, ch(0.95)], '1m': [linked, ch(0.85)] } } });
    await p.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
    assert.deepEqual(await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('sp-channels')).TEST)), ['D'], 'deleted as the app opens');
    await openChart(p, 'TEST');
    assert.equal(await p.evaluate(() => document.body.dataset.tf), 'D', `left on ${old}, it opens on Daily`);
    assert.deepEqual(await p.evaluate(() => window.SP_TIMEFRAMES.map(t => t.code)), ['2m', '15m', '3H', 'D', 'M', 'Y']);
    assert.equal(await p.locator('#chartFull .reel-draw').count(), 1, 'the linked channel is still on Daily');
    await p.locator('#chartFull [data-act="channel"]').click();
    await p.locator('#chartFull .reel-toolbar [data-kind="channel"]').click();
    await p.waitForFunction(() => document.querySelectorAll('#chartFull .reel-draw').length === 2);
    const got = await p.evaluate(() => JSON.parse(localStorage.getItem('sp-channels')).TEST);
    assert.equal(got.D.length, 2);
    assert.equal(got.D[1].link, undefined, 'a new Daily channel is on Daily alone');
    assert.ok(!('6H' in got) && !('3D' in got) && !('1m' in got), 'what was drawn on the old charts is deleted');
    assert.ok(!asked.some(r => /^chart\/(6H|3D)\//.test(r)), 'no request for a removed chart');
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS: 6H and 3D are gone; a device left on one opens on Daily, and what was drawn on them is deleted');
};
