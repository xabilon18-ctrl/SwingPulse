const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// "Update failed" is the hourly update's word (status.json). A device that could not
// load the data says so instead, keeps what it has, and loads again when the network
// is back (user, 2026-12-26). Run from app_smoke.cjs.
module.exports = async function checkLoadFailure(page) {
  const context = await page.context().browser().newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });
  const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  let down = true, failed = false;
  await context.route('**/ma500/**', async route => {
    if (down) return route.abort();
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
    let body = fs.existsSync(path.join(dataDir, rel)) ? fs.readFileSync(path.join(dataDir, rel)) : Buffer.from('null');
    if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
    if (rel === 'status.json' && failed) body = Buffer.from('{"state":"failed"}');
    await route.fulfill({ contentType: 'application/json', body });
  });
  const app = await context.newPage(), url = process.env.SMOKE_URL || 'http://127.0.0.1:8000';
  const says = (want, yes = true) => app.waitForFunction(([w, y]) => { const t = document.getElementById('dateBadge')?.textContent || ''; return y ? t === w : t && !/fail|load|No update/i.test(t); }, [want, yes], { timeout: 20000 });
  await app.goto(url, { waitUntil: 'domcontentloaded' });
  await says("Couldn't load");
  down = false;
  await app.evaluate(() => window.dispatchEvent(new Event('online')));
  await says('', false);
  failed = true;
  await app.reload({ waitUntil: 'domcontentloaded' });
  await says('Update failed');
  assert.match(await app.locator('#dateBadge').getAttribute('title'), /Data update failed/);
  await context.close();
  console.log("PASS: no connection says \"Couldn't load\" and recovers by itself; \"Update failed\" only when the hourly update failed");
};
