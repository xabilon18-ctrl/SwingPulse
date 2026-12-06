// The user's list named AI becomes a copy of the Class group AI, once
// (app.js wlAiCopyOnce, 2026-12-06). Real app, real sync Worker in memory:
//  1. zabs, list AI = [old], list Banks = [JPM] -> AI replaced by the group in
//     divisions, Banks untouched, the done-mark synced.
//  2. A second zabs device pulls the store with the mark and does not replace
//     the list again, even after the AI list was edited.
//  3. hemi's list named AI is never touched.
// Serve webapp/publish/ui on port 8000 (browser_fixture.py data) first.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');

(async () => {
  const worker = (await import(pathToFileURL(path.resolve(__dirname, '../webapp/sync-worker/src/index.js')))).default;
  const disk = new Map();
  const env = { USER_DATA: { get: async k => disk.get(k) ?? null, put: async (k, v) => disk.set(k, v),
    delete: async k => disk.delete(k),
    list: async ({ prefix }) => ({ keys: [...disk.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })) }) } };
  for (const u of ['zabs', 'hemi']) disk.set(`auth:${u}`, crypto.createHash('sha256').update('test-token').digest('hex'));

  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  const read = rel => { let b = fs.readFileSync(path.join(dataDir, rel)); if (b[0] === 0x1f && b[1] === 0x8b) b = zlib.gunzipSync(b); return b; };
  const sig = JSON.parse(read('signals.json'));
  const base = sig.data[0];
  const extra = [['NVDA', 'US30/US100', 'Semiconductors'], ['ALAB', 'AI Semi', 'Semiconductors'],
                 ['CRWV', 'AI Theme', 'Software - Infrastructure'], ['JPM', 'US30', 'Banks - Diversified']];
  sig.data = sig.data.concat(extra.map(([n, g, i]) => ({ ...base, instrument_name: n, group: g, industry: i })));
  const signals = JSON.stringify(sig);

  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const errors = [];
  async function device(user, lists) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(([u, l]) => {
      if (localStorage.getItem('sp-user')) return;
      localStorage.setItem('sp-user', u); localStorage.setItem(`sp-sync-token__${u}`, 'test-token');
      if (l) localStorage.setItem(`sp-watchlists__${u}`, JSON.stringify({ lists: l, mod: 1 }));
    }, [user, lists]);
    await page.route('**/swingpulse-sync.xabilon18.workers.dev/**', async route => {
      const req = route.request();
      if (new URL(req.url()).pathname.startsWith('/run')) return route.fulfill({ status: 200, body: '{"ok":true}', contentType: 'application/json' });
      const res = await worker.fetch(new Request(req.url(), { method: req.method(), headers: req.headers(), body: req.postData() || undefined }), env);
      await route.fulfill({ status: res.status, body: await res.text(), contentType: 'application/json', headers: { 'access-control-allow-origin': '*' } });
    });
    await page.route('**/ma500/**', async route => {
      const rel = new URL(route.request().url()).pathname.split('/ma500/')[1];
      const body = rel === 'signals.json' ? signals : (fs.existsSync(path.join(dataDir, rel)) ? read(rel) : Buffer.from('null'));
      await route.fulfill({ body, contentType: 'application/json' });
    });
    await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    return page;
  }
  const store = (page, user) => page.evaluate(u => JSON.parse(localStorage.getItem(`sp-watchlists__${u}`) || 'null'), user);
  const waitMark = (page, user) => page.waitForFunction(u => (JSON.parse(localStorage.getItem(`sp-watchlists__${u}`) || '{}').aiCopy), user);
  const blob = user => JSON.parse(disk.get(user) || '{}');

  // 1. First zabs device replaces the AI list.
  const a = await device('zabs', [{ id: 'l1', name: 'AI', items: ['§Old', 'TEST'] }, { id: 'l2', name: 'Banks', items: ['JPM'] }]);
  await waitMark(a, 'zabs');
  const s1 = await store(a, 'zabs');
  const ai1 = s1.lists.find(l => l.id === 'l1');
  assert.deepEqual(ai1.items, ['§AI Semi', 'ALAB', '§AI Theme', 'CRWV', '§AI in other groups', 'NVDA'], 'AI list is the AI group, in divisions');
  assert.equal(ai1.name, 'AI', 'same list, same name');
  assert.deepEqual(s1.lists.find(l => l.id === 'l2').items, ['JPM'], 'other lists untouched');
  for (let i = 0; i < 50 && !(blob('zabs').watchlists || {}).aiCopy; i++) await new Promise(r => setTimeout(r, 200));
  assert.ok(blob('zabs').watchlists.aiCopy, 'done-mark reached the server');

  // 2. The user edits the list (on the server copy, as from another device); a
  //    new device pulls it and must keep the edit.
  const edited = blob('zabs');
  edited.watchlists.lists.find(l => l.id === 'l1').items = ['NVDA'];
  // Stamped in the past, as an earlier edit is: a copy made after it would win.
  edited.watchlists.mod = Date.now() - 1000;
  edited.lastModified = Date.now() - 1000;
  disk.set('zabs', JSON.stringify(edited));
  const b = await device('zabs', null);
  await b.waitForFunction(() => (JSON.parse(localStorage.getItem('sp-watchlists__zabs') || '{}').lists || []).length === 2);
  await b.waitForTimeout(3000);
  assert.deepEqual((await store(b, 'zabs')).lists.find(l => l.id === 'l1').items, ['NVDA'], 'second device keeps the edited list');

  // 3. hemi's AI list is not touched.
  const h = await device('hemi', [{ id: 'h1', name: 'AI', items: ['TEST'] }]);
  await h.waitForTimeout(2500);
  const sh = await store(h, 'hemi');
  assert.deepEqual(sh.lists[0].items, ['TEST'], "hemi's list is untouched");
  assert.ok(!sh.aiCopy, 'no mark for hemi');

  assert.deepEqual(errors, [], 'no page errors');
  await browser.close();
  console.log('PASS: AI list copied from the AI group once, synced mark stops a second copy, hemi untouched');
})().catch(e => { console.error(e); process.exit(1); });
