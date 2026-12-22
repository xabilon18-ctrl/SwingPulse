const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// A watchlist deleted by mistake (user, 2026-12-22) comes back from a
// recovery copy on its own, with a Position drawing on the chart: that
// drawing used to make every new backup, and so every restore, fail.
// Fresh context: it starts from a device with that work saved.
module.exports = async function checkWatchlistRecovery(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p = await context.newPage(), errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('dialog', d => d.accept());
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  await p.route('**/ma500/**', async route => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    let body = fs.existsSync(path.join(dataDir, rel)) ? fs.readFileSync(path.join(dataDir, rel)) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    await route.fulfill({ contentType: 'application/json', body });
  });
  const pos = { kind: 'pos', t: '2026-12-01', p: 100, sl: 95, tp: 110 };
  const lists = [{ id: 'l1', name: 'Core', items: ['TEST'] }, { id: 'l2', name: 'Swing <b>', items: ['TEST'] }];
  const copy = { format: 'SwingPulseBackup', version: 1, user: '', savedAt: new Date(Date.now() - 36e5).toISOString(),
    data: { channels: {}, channelsMod: {}, notes: {}, watchlists: { lists, mod: 1 }, views: {}, grids: {}, overlay: {} } };
  await p.addInitScript(([d, l, c]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('sp-channels', JSON.stringify({ TEST: { D: [d] } }));
    localStorage.setItem('sp-watchlists', JSON.stringify({ lists: [l], mod: 2 }));
    localStorage.setItem('sp-work-backups', JSON.stringify([c]));
  }, [pos, lists[0], copy]);
  await p.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
  await p.locator('#userMenuBtn').click();
  await p.locator('#savedWorkBtn').click();
  const panel = p.locator('.saved-work-panel'), add = panel.locator('[data-work-lists]');
  // Give the seeded copy this app's chart settings, as every real copy has.
  await p.evaluate(() => {
    const c = JSON.parse(localStorage.getItem('sp-work-backups'));
    c[c.length - 1].data.overlay = c[0].data.overlay;
    localStorage.setItem('sp-work-backups', JSON.stringify(c));
  });
  await panel.locator('[data-work-close]').click();
  await p.locator('#userMenuBtn').click();
  await p.locator('#savedWorkBtn').click();
  await panel.locator('[data-work-history] button').last().click();
  assert.equal(await add.innerText(), 'Add back only: Swing <b>', 'it names the missing list');
  if (process.env.RECOVERY_SHOT) await p.screenshot({ path: process.env.RECOVERY_SHOT });
  await add.click();
  await p.waitForFunction(() => /Added back: Swing <b>/.test(document.querySelector('[data-work-message]').textContent));
  const read = key => p.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  assert.deepEqual((await read('sp-watchlists')).lists, lists, 'the list is back beside the others');
  assert.ok((await read('sp-watchlists')).mod > 2, 'stamped, so it reaches the other devices');
  assert.ok((await read('sp-channels')).TEST.D.some(d => d.kind === 'pos'), 'the newer drawing stays');
  await panel.locator('[data-work-history] button').last().click();
  assert.equal(await add.isVisible(), false, 'nothing left to add back');
  await panel.locator('[data-work-restore]').click();
  await p.waitForFunction(() => /Restored on this device/.test(document.querySelector('[data-work-message]').textContent));
  // A watchlist file adds its list and offers no Restore.
  const file = { format: 'SwingPulseBackup', version: 1, listsOnly: true, data: { watchlists: { lists: [{ id: 'l3', name: 'From file', items: ['\u00a7Tech', 'TEST'] }] } } };
  const load = () => panel.locator('[data-work-file]').setInputFiles({ name: 'w.json', mimeType: 'application/json', buffer: Buffer.from(process.env.LIST_FILE ? fs.readFileSync(process.env.LIST_FILE) : JSON.stringify(file)) });
  const before = await read('sp-channels');
  await load();
  await add.waitFor({ state: 'visible' });
  assert.equal(await panel.locator('[data-work-restore]').isVisible(), false, 'no Restore for a watchlist file');
  if (process.env.RECOVERY_SHOT) await p.screenshot({ path: process.env.RECOVERY_SHOT + '-file.png' });
  await add.click();
  await p.waitForFunction(() => /Added back: /.test(document.querySelector('[data-work-message]').textContent));
  assert.equal((await read('sp-watchlists')).lists.length, 3);
  assert.deepEqual(await read('sp-channels'), before, 'drawings untouched');
  await load();
  await p.waitForFunction(() => /already have/.test(document.querySelector('[data-work-message]').textContent));
  // Deleted instruments leave every list, with the heading they were alone
  // under; other headings, empty ones too, stay (user, 2026-12-22).
  await p.evaluate(() => {
    const w = JSON.parse(localStorage.getItem('sp-watchlists'));
    w.lists = [{ id: 'd', name: 'D', items: ['TEST', '\u00a7Sectors', 'ENERGY', 'REAL_ESTATE', '\u00a7Mixed', 'TECHNOLOGY', 'GOLD', '\u00a7Empty'] }];
    localStorage.setItem('sp-watchlists', JSON.stringify(w));
    localStorage.setItem('swingpulse-wl-ui', JSON.stringify({ list: 'd', mode: 'lists' }));
  });
  await p.reload({ waitUntil: 'networkidle' });
  if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
  await p.locator('[data-wl-edit]').first().click();
  assert.deepEqual(await p.locator('#wl2Body .wl2-erow').evaluateAll(r => r.map(x => x.dataset.n)),
    ['TEST', '\u00a7Mixed', 'GOLD', '\u00a7Empty'], 'deleted instruments are out of the list');
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS: a deleted watchlist is added back on its own, and Restore works with a Position drawing');
};
