const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ONLY YEARLY LADDERS (user, 2026-12-12: "Remove last two", the Monthly and
// Daily ladders, then "Delete"): once per device, every Monthly ladder
// (`home: 'M'`), every Daily ladder (linked, shown on Daily, no home) and any
// other non-Yearly ladder on the Daily or Monthly chart is deleted with all
// its linked copies. Yearly ladders, a ladder drawn on its own on 1H / 2H and
// other drawings are kept. Fresh context: it starts from a device with those
// saved. (This was the 2026-11-03 ladder cleanup check; that cleanup, which
// deleted ladders drawn on their own on 1H, is marked done here so the
// 1H-only ladders are seen to survive this update.)
module.exports = async function checkLadderMdDelete(page) {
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
  const lad = (p1, extra) => ({ kind: 'ladder', p1, p4: p1 + 30, strokeWeight: 2, ...extra });
  const mon = () => lad(90, { link: 'Lmon', home: 'M', tfs: ['1H', 'D', 'M'] });
  const day = () => lad(20, { link: 'Lday', tfs: ['1H', 'D'], dash: true });
  const dayOff1h = () => lad(30, { link: 'Ldonly', tfs: ['D'] });
  const yr = () => lad(60, { link: 'Lyr', home: 'Y', tfs: ['1H', '2H', 'D', 'M', 'Y'] });
  const own1h = () => lad(40, { link: 'Lh', tfs: ['1H', '2H'] });
  const seed = {
    TEST: {
      Y: [yr(), mon(), day()],
      M: [yr(), mon(), day(), dayOff1h(), lad(100)],
      D: [yr(), mon(), day(), dayOff1h(), lad(10)],
      '2H': [yr(), own1h()],
      '1H': [yr(), mon(), day(), dayOff1h(), own1h(), lad(50), { kind: 'trend', t1: '2026-01-01', p1: 1, t2: '2026-02-01', p2: 2 }],
    },
  };
  await p.addInitScript(s => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('sp-channels', JSON.stringify(s));
    localStorage.setItem('sp-ladder-cleanup-2026-11-03', '1');
  }, seed);
  await p.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  await p.waitForFunction(() => localStorage.getItem('sp-ladder-md-delete-2026-12-12'), null, { timeout: 60000 });
  const read = () => p.evaluate(() => JSON.parse(localStorage.getItem('sp-channels') || '{}').TEST || {});
  const got = await read();
  const links = tf => (got[tf] || []).filter(d => d && d.kind === 'ladder').map(d => d.link || 'p1=' + d.p1).sort();
  // Every linked drawing keeps a copy in every timeframe's list: the 1H / 2H
  // ladder's copies on Y, M and D are hidden there (its tfs) and kept.
  for (const tf of ['Y', 'M', 'D'])
    assert.deepEqual(links(tf), ['Lh', 'Lyr'], tf + ': only the Yearly ladder (and the 1H / 2H one\'s hidden copy) is left: ' + JSON.stringify(got[tf]));
  assert.deepEqual(links('2H'), ['Lh', 'Lyr'], '2H: the Yearly ladder and the 1H / 2H one are kept');
  assert.deepEqual(links('1H'), ['Lh', 'Lyr', 'p1=50'], '1H: the Monthly and Daily ladders and their copies are gone; the Yearly ladder and those drawn on 1H stay');
  for (const tf of ['Y', 'M', 'D', '2H', '1H'])
    assert.deepEqual((got[tf] || []).find(d => d.link === 'Lh').tfs, ['1H', '2H'], tf + ': the 1H / 2H ladder still shows on 1H and 2H only');
  const y = (got.Y || []).find(d => d.link === 'Lyr');
  assert.ok(y && y.home === 'Y' && y.p1 === 60 && y.tfs.join() === '2H,3H,D,M,Y', 'the Yearly ladder is kept, on the timeframes the app shows (1H hidden; 3H since 2026-12-16): ' + JSON.stringify(y));
  assert.equal((got['1H'] || []).filter(x => x.kind === 'trend').length, 1, 'other drawings are untouched');
  // Once only: a ladder put on Daily after it (as an older device's sync
  // might) survives a reload.
  await p.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('sp-channels'));
    all.TEST.D.push({ kind: 'ladder', p1: 70, p4: 100 });
    localStorage.setItem('sp-channels', JSON.stringify(all));
  });
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(1500);
  assert.ok((await read()).D.some(x => x.kind === 'ladder' && x.p1 === 70), 'the delete runs once per device');
  assert.equal(errors.length, 0, errors.join('\n'));
  await context.close();
  console.log('PASS: Monthly and Daily ladders deleted once per device, with their copies; Yearly and 1H / 2H ladders kept');
};
