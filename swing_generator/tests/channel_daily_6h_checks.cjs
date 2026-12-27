const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const openChart = require('./chart_open.cjs');

// Daily channels show on 6H as standard (user, 2026-12-26): the saved ones
// once per device, and every new one. Other drawings, and channels on other
// charts, stay where they are.
module.exports = async function checkChannelDaily6h(page) {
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
  const bars = await (async () => {
    const dir = path.join(dataDir, 'chart/D');
    for (const f of fs.readdirSync(dir)) {
      let b = fs.readFileSync(path.join(dir, f));
      if (b[0] === 0x1f && b[1] === 0x8b) b = zlib.gunzipSync(b);
      const d = JSON.parse(b).data;
      if (d && d.TEST) return d.TEST;
    }
    throw new Error('no TEST Daily chart in the fixture');
  })();
  const n = bars.t.length, c = bars.c[n - 1];
  const ch = (k, more) => ({ kind: 'channel', t1: bars.t[n - 60], p1: c * k, t2: bars.t[n - 1], p2: c * k * 1.02, up: c * 0.02, dn: -c * 0.02, ...more });
  const linked = ch(1, { link: 'Lold', tfs: ['D', 'M'] });
  await p.addInitScript(s => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('sp-channels', JSON.stringify(s));
  }, { TEST: { D: [ch(0.98), ch(0.98), linked, { kind: 'hline', p: c }], M: [ch(0.9), linked], '3H': [ch(0.95)] } });
  const load = async () => {
    if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
    await p.waitForFunction(() => localStorage.getItem('sp-channels-daily-6h-2026-12-26') && localStorage.getItem('sp-channels-daily-3d-2026-12-27'), null, { timeout: 60000 });
  };
  const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem('sp-channels') || '{}').TEST || {});
  const shown = (got, tf) => (got[tf] || []).filter(d => !d.link || d.tfs.includes(tf));
  await p.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  await load();
  let got = await stored();
  assert.deepEqual(got.D.map(d => d.tfs), [['6H', 'D', '3D'], ['6H', 'D', '3D'], ['6H', 'D', '3D', 'M'], undefined], 'saved Daily channels gain 6H and 3D and keep the rest; a line does not');
  assert.equal(new Set(got.D.slice(0, 3).map(d => d.link)).size, 3, 'each channel has its own link, exact duplicates too');
  assert.equal(shown(got, '6H').length, 3, '6H shows the three Daily channels only: ' + JSON.stringify(got['6H']));
  assert.equal(shown(got, '3D').length, 3, '3D shows the three Daily channels (2026-12-27)');
  assert.equal(shown(got, '3H').length, 1, '3H is unchanged');
  assert.equal(shown(got, 'M').length, 2, 'Monthly is unchanged');
  await openChart(p, 'TEST', '6H');
  assert.equal(await p.locator('#chartFull .reel-draw').count(), 3, 'the 6H chart draws them');
  await p.locator('#chartFull [data-act="chart-full-close"]').click();
  await openChart(p, 'TEST', '3D');
  assert.equal(await p.locator('#chartFull .reel-draw').count(), 3, 'the 3D chart draws them');
  if (process.env.SHOT_3D) await p.screenshot({ path: process.env.SHOT_3D });
  await p.locator('#chartFull [data-act="chart-full-close"]').click();
  // A new one, drawn on Daily; then one drawn on 6H, which stays there.
  for (const tf of ['D', '6H']) {
    await openChart(p, 'TEST', tf);
    await p.locator('#chartFull [data-act="channel"]').click();
    await p.locator('#chartFull .reel-toolbar [data-kind="channel"]').click();
    await p.locator('#chartFull [data-act="chart-full-close"]').click();
  }
  got = await stored();
  assert.equal(shown(got, 'D').length, 5, 'the 6H channel is not on Daily');
  assert.equal(shown(got, '6H').length, 5, 'the new Daily channel is on 6H, beside the one drawn there');
  assert.equal(shown(got, '3D').length, 4, 'the new Daily channel is on 3D, the 6H one is not');
  // Switched off by hand, it stays off: the update runs once.
  await p.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('sp-channels'));
    for (const list of Object.values(all.TEST)) for (const d of list) if (d.link === 'Lold') d.tfs = ['D', 'M'];
    localStorage.setItem('sp-channels', JSON.stringify(all));
  });
  await p.reload({ waitUntil: 'networkidle' });
  await load();
  got = await stored();
  assert.deepEqual(got.D.find(d => d.link === 'Lold').tfs, ['D', 'M'], '6H switched off by hand stays off');
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS: Daily channels show on 6H (saved and new); other drawings and charts unchanged');
};
