const assert = require('node:assert/strict');
const openChart = require('./chart_open.cjs');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// A new ladder lands on screen however many linked drawings the chart keeps
// out of sight (user, 2026-11-26: "Ladder not able to be placed on us500
// monthly chart"). Every linked drawing has a copy in every timeframe's list;
// channelAdd counted them all and moved a new ladder 12% of the scale lower
// for each. The scale stretches to take in a drawing off screen, but no
// ladder line is drawn below price 0: on US500 (lows of 4.4 in 1927) about
// eight unseen copies were enough to put every line there, and nothing
// appeared. TEST trades 69 to 131, so it takes 25 here. A ladder left
// wholly below zero by that is deleted once, with its linked copies; others
// are kept. Since 2026-12-12 ladders are drawn on Yearly only: the unseen
// copies are 25 lines linked to Daily and 1H (any linked drawing counted),
// and the new ladder is drawn on Yearly.
module.exports = async function checkLadderOffset(page) {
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
  // 25 lines shown on Daily and 1H (copies in the Yearly list), and one
  // Yearly ladder already saved below zero by the old offset.
  const TFS = ['Y', 'M', 'D', '2H', '1H'];
  const hidden = [...Array(25)].map((_, i) => ({ kind: 'hline', p: 90 + i, link: 'Lline' + i, tfs: ['D', '1H'] }));
  const ghost = { kind: 'ladder', p1: -900, p4: -800, link: 'Lghost', home: 'Y', tfs: ['1H', '2H', 'D', 'M', 'Y'], strokeWeight: 2 };
  const list = () => [...hidden.map(d => ({ ...d })), { ...ghost }];
  await p.addInitScript(s => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('sp-channels', JSON.stringify(s));
  }, { TEST: Object.fromEntries(TFS.map(tf => [tf, list()])) });
  await p.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
  await p.waitForFunction(() => localStorage.getItem('sp-ladder-subzero-2026-11-26'), null, { timeout: 60000 });
  const saved = () => p.evaluate(TFS => {
    const a = JSON.parse(localStorage.getItem('sp-channels') || '{}').TEST || {};
    return Object.fromEntries(TFS.map(tf => [tf, a[tf] || []]));
  }, TFS);
  let s = await saved();
  assert.deepEqual(TFS.map(tf => s[tf].filter(d => d.link === 'Lghost').length), [0, 0, 0, 0, 0], 'the ladder wholly below zero is deleted on every timeframe');
  assert.deepEqual(TFS.map(tf => s[tf].filter(d => /^Lline/.test(d.link)).length), [25, 25, 25, 25, 25], 'the other drawings are kept');

  await openChart(p, 'TEST', 'Y');
  assert.equal(await p.locator('#chartFull .reel-draw').count(), 0, 'Yearly shows none of the Daily lines');
  await p.locator('#chartFull [data-act="channel"]').click();
  await p.locator('#chartFull .reel-toolbar [data-kind="ladder"]').click();
  s = await saved();
  const mine = s.Y.filter(d => d.kind === 'ladder' && d.home === 'Y');
  assert.equal(mine.length, 1, 'one new Yearly ladder saved');
  const lines = await p.locator('#chartFull .reel-draw .reel-ladder').count();
  assert.ok(lines >= 6, 'the new ladder is on screen: ' + lines + ' lines, ' + JSON.stringify({ p1: mine[0].p1, p4: mine[0].p4 }));
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS: a new ladder lands on screen past unseen linked copies; ladders below zero cleared');
};
