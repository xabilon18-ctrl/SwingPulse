const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// The Watchlist on a laptop and iPad (user, 2026-12-26): floating cards, the
// list, the chart of the row clicked and the notifications, with a divider to
// drag; the phone keeps its list and sheet. Run from app_smoke.cjs.
module.exports = async function checkWatchlistCards(page) {
  const browser = page.context().browser(), dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
  const NAMES = ['TEST', 'TEST2', 'TEST3', 'TEST4'];
  const open = async (options, list = ['TEST', '§Two', 'TEST2', 'TEST3'], classes = {}, nums = {}) => {
    const context = await browser.newContext({ serviceWorkers: 'block', ...options });
    const p = await context.newPage(), errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.addInitScript(items => {
      if (localStorage.getItem('sp-watchlists')) return;
      localStorage.setItem('sp-watchlists', JSON.stringify({ mod: 1, lists: [{ id: 'x1', name: 'Mine', items }] }));
      localStorage.setItem('swingpulse-wl-ui', JSON.stringify({ list: 'x1' }));
    }, list);
    // Copies of the fixture's instrument; B2 on TEST2 (on the list) and S1 on TEST4 (not on it).
    await p.route('**/ma500/**', async route => {
      const rel = decodeURIComponent(new URL(route.request().url()).pathname.split('/ma500/')[1]);
      let body = fs.existsSync(path.join(dataDir, rel)) ? fs.readFileSync(path.join(dataDir, rel)) : Buffer.from('null');
      if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
      if (/^signals\.json$|^trend_channels\.json$|^chart\/.*\.json$/.test(rel)) {
        const q = JSON.parse(body);
        if (rel === 'signals.json' && q) q.data = NAMES.map(n => ({ ...q.data[0], instrument_name: n, asset_class: classes[n] || 'Index', ...nums[n] }));
        // Today's marks come from the Daily events of the published trend.
        if (rel === 'trend_channels.json') for (const day of [q.workflow.D]) for (const n of NAMES) {
          const t = day.TEST, code = { TEST2: 'B2', TEST4: 'S1' }[n];
          day[n] = { ...t, events: t.events.filter(e => e.at !== t.asOf).concat(code ? [{ at: t.asOf, code, price: 100 }] : []) };
        }
        for (const n of NAMES.slice(1)) {
          if (q && q.chunks && 'TEST' in q.chunks) q.chunks[n] = q.chunks.TEST;
          if (q && q.data && q.data.TEST) q.data[n] = q.data.TEST;
        }
        body = Buffer.from(JSON.stringify(q));
      }
      // Alerts as the feed sends them: Daily B1 / S1 first, whatever their day.
      if (rel === 'alerts.json') {
        const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
        body = Buffer.from(JSON.stringify({ ev: [], linked_entries: {}, workflow_version: 1,
          workflow_ev: [['TEST3', 'B1', 3], ['TEST', 'B2', 1], ['TEST2', 'S2', 2]].map(([n, code, ago]) => [n, 'D', code, 0, code[0] === 'B' ? 1 : -1, day(ago), 100, null, null, null]) }));
      }
      await route.fulfill({ contentType: 'application/json', body });
    });
    await p.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
    return { context, p, errors };
  };
  const drawn = (p, name) => p.waitForFunction(n => { const e = document.getElementById('chartFull'), h = e && e.querySelector('.reel-chart'); return e && e.dataset.name === n && h && h._reelCtx && h._reelCtx.name === n; }, name, { timeout: 30000 });
  const row = (p, n) => p.locator(`#pane-watchlist [data-wl-row="${n}"]`);
  const counter = p => p.locator('#chartFull .cf-pos').innerText();

  // ── Move over a quarter; divisions off and on again (user, 2026-12-30) ──
  {
    const { context, p, errors } = await open({ viewport: { width: 390, height: 844 } }, ['TEST', '§Two', 'TEST2', 'TEST3', '§Three', 'TEST4']);
    const at = { TEST: 10, TEST2: 5, TEST3: 40, TEST4: 20 };   // % over the quarter; the year says the reverse
    await p.route('**/ma500/quotes.json*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ q: Object.fromEntries(NAMES.map(n =>
      [n, { p: 100, pc: 100, t: new Date(Date.now() - 36e5).toISOString(), y: n, r: [100, 100, 100 + at[n], 100 / (1 + at[n] / 100)] }])) }) }));
    const again = async () => { await p.reload({ waitUntil: 'networkidle' }); if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click(); };
    await again();
    const menu = p.locator('#wl2MenuFilter');
    const list = () => p.evaluate(() => [...document.querySelectorAll('#pane-watchlist .wl2-gname, #pane-watchlist [data-wl-row]')].map(e => e.dataset.wlRow || '§' + e.textContent).join(' '));
    await p.locator('#wl2DdFilter').click();
    await menu.locator('[data-wl-mode="sort"]').click();
    assert.equal(await menu.locator('[data-wl-flat]').count(), 0, 'By group has no divisions switch');
    await menu.locator('[data-wl-sort="up"]').click();
    assert.deepEqual(await menu.locator('[data-wl-move]').allInnerTexts(), ['1D', '1W', '1M', 'Quarter', '1Y']);
    await menu.locator('[data-wl-move="3m"]').click();
    assert.equal(await list(), 'TEST §Two TEST3 TEST2 §Three TEST4', 'divisions on: sorted inside each');
    await menu.locator('[data-wl-flat="1"]').click();
    assert.equal(await list(), 'TEST3 TEST4 TEST TEST2', 'off: one run, the highest first');
    assert.match(await p.locator('#pane-watchlist [data-wl-row="TEST3"]').innerText(), /Quarter \+40/);
    await menu.locator('[data-wl-sort="down"]').click();
    assert.equal(await list(), 'TEST2 TEST TEST4 TEST3', 'losers the same');
    const box = await menu.evaluate(m => { const r = m.getBoundingClientRect(); return [...m.querySelectorAll('[data-wl-flat], [data-wl-move]')].every(b => { const x = b.getBoundingClientRect(); return x.width > 0 && x.left >= r.left && x.right <= r.right + 1; }); });
    assert.ok(box, 'every choice fits the menu');
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/divisions.png' });
    await again();
    assert.equal(await list(), 'TEST2 TEST TEST4 TEST3', 'kept when the app opens again');
    await p.locator('#wl2DdFilter').click();
    await menu.locator('[data-wl-flat=""]').click();
    assert.equal(await list(), 'TEST §Two TEST2 TEST3 §Three TEST4', 'on again: the divisions are back');
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('sp-watchlists')).lists[0].items), ['TEST', '§Two', 'TEST2', 'TEST3', '§Three', 'TEST4'], 'the saved list is not touched');
    assert.deepEqual(errors, []); await context.close();
  }

  // ── By price, both ways (user, 2027-01-01) ──
  {
    const { context, p, errors } = await open({ viewport: { width: 390, height: 844 } }, ['TEST', '§Two', 'TEST2', 'TEST3', 'TEST4']);
    const at = { TEST: 1500, TEST2: 27230.4, TEST3: 0.00000299 };   // TEST4 has no price
    await p.route('**/ma500/quotes.json*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ q: Object.fromEntries(Object.entries(at).map(([n, v]) =>
      [n, { p: v, pc: v, t: new Date(Date.now() - 36e5).toISOString(), y: n }])) }) }));
    await p.reload({ waitUntil: 'networkidle' });
    if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
    const menu = p.locator('#wl2MenuFilter');
    const list = () => p.evaluate(() => [...document.querySelectorAll('#pane-watchlist .wl2-gname, #pane-watchlist [data-wl-row]')].map(e => e.dataset.wlRow || '§' + e.textContent).join(' '));
    await p.locator('#wl2DdFilter').click();
    await menu.locator('[data-wl-mode="sort"]').click();
    await menu.locator('[data-wl-sort="plow"]').click();
    assert.equal(await list(), 'TEST §Two TEST3 TEST2 TEST4', 'divisions on: cheapest first inside each, no price last');
    await menu.locator('[data-wl-flat="1"]').click();
    assert.equal(await list(), 'TEST3 TEST TEST2 TEST4', 'off: the whole list');
    await menu.locator('[data-wl-sort="phigh"]').click();
    assert.equal(await list(), 'TEST2 TEST TEST3 TEST4', 'highest first, no price still last');
    assert.ok(await menu.evaluate(m => { const r = m.getBoundingClientRect(); return [...m.querySelectorAll('[data-wl-sort]')].every(b => { const x = b.getBoundingClientRect(); return x.left >= r.left && x.right <= r.right; }); }), 'every sort fits the menu');
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/price.png' });
    assert.deepEqual(errors, []); await context.close();
  }

  // ── Longest trend and Most trends; trend age, volume, daily range (user, 2026-12-30) ──
  {
    const num = (volume_average, volume, atr_pct) => ({ volume_average, volume, atr_pct });
    const { context, p, errors } = await open({ viewport: { width: 390, height: 844 } }, ['TEST', '§Two', 'TEST2', 'TEST3', 'TEST4'], {},
      { TEST: num(100, 250, 2.4), TEST2: num(100, 120, 0.9), TEST3: num(100, 40, 7), TEST4: num(0, 0, 1.5) });
    const seg = (direction, start, days) => ({ direction, start, end: '2026-12-29', days, pct_move: 1 });
    await p.route('**/ma500/trends.json*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({
      TEST: [seg('UPTREND', '2026-01-05', 300), seg('DOWNTREND', '2025-01-05', 200)],
      TEST2: [seg('UPTREND', '2026-11-05', 50), seg('DOWNTREND', '2022-03-14', 1234), seg('UPTREND', '2021-01-05', 90)],
      TEST3: [seg('UPTREND', '2014-01-02', 4174)] }) }));
    await p.reload({ waitUntil: 'networkidle' });
    if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
    const menu = p.locator('#wl2MenuFilter');
    const list = () => p.evaluate(() => [...document.querySelectorAll('#pane-watchlist .wl2-gname, #pane-watchlist [data-wl-row]')].map(e => e.dataset.wlRow || '§' + e.textContent).join(' '));
    assert.equal(await p.locator('#pane-watchlist .wl2-trend').count(), 0, 'only under these sorts');
    await p.locator('#wl2DdFilter').click();
    await menu.locator('[data-wl-mode="sort"]').click();
    await menu.locator('[data-wl-sort="tlong"]').click();
    assert.equal(await list(), 'TEST §Two TEST3 TEST2 TEST4', 'longest first inside each division, no history last');
    await menu.locator('[data-wl-flat="1"]').click();
    assert.equal(await list(), 'TEST3 TEST2 TEST TEST4', 'longest first');
    await menu.locator('[data-wl-sort="tmost"]').click();
    assert.equal(await list(), 'TEST2 TEST TEST3 TEST4', 'most first');
    await p.keyboard.press('Escape');
    const tag = n => p.locator(`#pane-watchlist [data-wl-row="${n}"] .wl2-trend`).innerText();
    assert.equal(await tag('TEST2'), '3 trends · longest ▼ 1,234d from 14 Mar 2022');
    assert.equal(await tag('TEST3'), '1 trend · longest ▲ 4,174d from 2 Jan 2014');
    assert.equal(await tag('TEST4'), 'No trend history');
    if (await menu.isHidden()) await p.locator('#wl2DdFilter').click();
    await menu.locator('#wl2Clear').click();
    const chips = async k => (await menu.locator(`[data-wl-band^="${k}:"]`).allInnerTexts()).map(t => t.replace(/\s+/g, ' '));
    const names = async () => (await list()).split(' ').filter(n => !n.startsWith('§')).join(' ');
    await menu.locator('[data-wl-mode="trend"]').click();
    assert.deepEqual(await chips('age'), ['Any 4', 'Under 3 months 1', '3–12 months 1', '1–2 years 0', 'Over 2 years 1'], 'the trend running now, not the longest');
    await menu.locator('[data-wl-band="age:y2"]').click();
    assert.equal(await names(), 'TEST3');
    assert.match(await p.locator('#wl2Smart').innerText(), /Age over 2 years/, 'its own chip');
    await menu.locator('#wl2Clear').click();
    await menu.locator('[data-wl-mode="moves"]').click();
    assert.deepEqual(await chips('vol'), ['Any 4', 'Above average 2', '1.5× average 1', '2× average 1'], 'no volume is not low volume');
    assert.deepEqual(await chips('range'), ['Any 4', 'Under 1.5% 1', '1.5–3% 2', '3–5% 0', 'Over 5% 1']);
    await menu.locator('[data-wl-band="vol:x1"]').click();
    await menu.locator('[data-wl-band="range:mid"]').click();
    assert.equal(await names(), 'TEST', 'both together');
    assert.ok(await menu.locator('[data-wl-mode]').evaluateAll(els => els.every(e => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth)), 'seven tabs fit a phone');
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/moves.png' });
    await menu.locator('#wl2Clear').click();
    assert.equal(await names(), 'TEST TEST2 TEST3 TEST4', 'Reset clears them');
    await menu.locator('[data-wl-mode="sort"]').click();
    await menu.locator('[data-wl-sort="tmost"]').click();
    if (process.env.SHOTS) { await menu.locator('[data-wl-done]').click({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(400); await p.screenshot({ path: process.env.SHOTS + '/trends.png' }); }
    assert.deepEqual(errors, []); await context.close();
  }

  await require('./trend_jump_checks.cjs')(open);
  await require('./rand_checks.cjs')(open);

  // ── Crypto on top while every other market is shut (user, 2026-12-27) ──
  {
    const { context, p, errors } = await open({ viewport: { width: 390, height: 844 } }, ['TEST', '§Two', 'TEST2', 'TEST3', 'TEST4'], { TEST3: 'Crypto', TEST4: 'Crypto' });
    const shown = at => p.evaluate(at => { const real = Date.now; Date.now = () => Date.parse(at);
      document.querySelector('[data-wl-list="x1"]').click(); Date.now = real;
      return [...document.querySelectorAll('#pane-watchlist .wl2-gname, #pane-watchlist [data-wl-row]')].map(e => e.dataset.wlRow || '§' + e.textContent).join(' '); }, at);
    const usual = 'TEST §Two TEST2 TEST3 TEST4', first = '§Crypto · open now TEST3 TEST4 §Rest of the list TEST §Two TEST2';
    for (const [at, want, why] of [
      ['2027-01-08T23:30+02:00', usual, 'Friday, forex still open'], ['2027-01-09T00:30+02:00', first, 'Saturday, just after midnight'],
      ['2027-01-10T23:30+02:00', first, 'late on Sunday'], ['2027-01-11T00:30+02:00', usual, 'Monday: back to normal'],
      ['2027-07-11T23:30+02:00', usual, 'US summer: forex opens an hour earlier'],
      ['2026-12-25T12:00+02:00', first, 'Christmas Day'], ['2026-12-28T12:00+02:00', usual, 'the Monday after']]) assert.equal(await shown(at), want, why);
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('sp-watchlists')).lists[0].items), ['TEST', '§Two', 'TEST2', 'TEST3', 'TEST4'], 'the saved order is not touched');
    assert.deepEqual(errors, []); await context.close();
  }

  // ── Laptop ──
  {
    const { context, p, errors } = await open({ viewport: { width: 1440, height: 900 } });
    await drawn(p, 'TEST');   // opens by itself, on the list's first chart
    assert.equal(await p.locator('.nav-tab.active').getAttribute('data-tab'), 'watchlist');
    const box = async s => { const b = await p.locator(s).boundingBox(); return { l: b.x, r: b.x + b.width, w: b.width, h: b.height }; };
    let l = await box('#pane-watchlist'), c = await box('#chartFull'), n = await box('#dcNotifs');
    assert.ok(l.r < c.l && c.r < n.l && c.w > l.w * 1.5, 'list, chart, notifications: ' + JSON.stringify([l, c, n]));
    assert.ok(l.w >= 300 && l.w <= 360 && n.w < 60, 'room for the list, notifications folded');
    // The tabs are a strip down the side, level with the cards; no row on top.
    const rail = await p.locator('#bottomNav').boundingBox(), stage = await p.locator('#desktopChartStage').boundingBox(), bar = await p.locator('.topbar-stack').boundingBox();
    assert.ok(rail.x >= 8 && rail.width < 80 && rail.x + rail.width < l.l && Math.abs(rail.y - stage.y) <= 1 && Math.abs(rail.y + rail.height - stage.y - stage.height) <= 1, 'tabs beside the cards: ' + JSON.stringify([rail, stage]));
    assert.ok(stage.y - bar.y - bar.height <= 14, 'the cards start under the top bar');
    for (const s of ['#pane-watchlist', '#desktopChartStage', '#dcNotifs'])
      assert.ok(await p.locator(s).evaluate(e => { const g = getComputedStyle(e); return parseFloat(g.borderTopLeftRadius) >= 16 && parseFloat(g.borderTopWidth) >= 1 && g.boxShadow !== 'none'; }), s + ' is a floating card');
    assert.equal(await p.locator('#pane-watchlist .wl2-group').innerText().then(t => /two/i.test(t)), true, 'the list keeps its headings');
    assert.equal(await row(p, 'TEST2').locator('.wl2-sigm').innerText(), 'B2');
    assert.equal(await row(p, 'TEST').locator('.wl2-sigm').count(), 0);
    // A click shows the chart; the counter and the arrows are the list's.
    await row(p, 'TEST2').click(); await drawn(p, 'TEST2');
    assert.equal(await p.locator('.wl2-sheet').count(), 0, 'no sheet over it');
    assert.equal(await counter(p), '2/3');
    assert.equal(await row(p, 'TEST2').getAttribute('aria-current'), 'true');
    await p.keyboard.press('ArrowRight'); await drawn(p, 'TEST3');
    assert.equal(await row(p, 'TEST3').getAttribute('aria-current'), 'true', 'the list follows the arrows');
    await row(p, 'TEST3').locator('[data-wl-more]').click();
    assert.equal(await p.locator('.wl2-sheet').isVisible(), true, 'the ⋯ opens the sheet');
    await p.locator('.wl2-sheet [data-wl-act="close"]').first().click();
    // A long name is shortened; the price never leaves the card.
    assert.ok(await row(p, 'TEST2').evaluate(e => {
      e.querySelector('.wl2-full').textContent = 'A very long instrument name that cannot fit beside its price';
      const card = document.getElementById('pane-watchlist').getBoundingClientRect(), px = e.querySelector('.wl2-px').getBoundingClientRect();
      return px.width > 5 && px.right <= card.right - 8 && e.querySelector('.wl2-full').getBoundingClientRect().right <= px.left;
    }), 'the price stays in the list card');
    // Its scroll bar has no square track over the frame's round corners (user, 2026-12-26).
    assert.deepEqual(await p.locator('#pane-watchlist').evaluate(e => [getComputedStyle(e, '::-webkit-scrollbar').backgroundColor, getComputedStyle(e).scrollbarWidth]), ['rgba(0, 0, 0, 0)', 'auto']);
    // Notifications: the count, this list first, and a tap opens the chart.
    assert.equal(await p.locator('#dcNotifs .dc-notif-strip b').innerText(), '2', 'every signal of today');
    const badge = () => p.locator('#profileBtn, .um-chip').first().evaluate(e => getComputedStyle(e, '::after').display);
    assert.equal(await badge(), 'none', 'the number moved off the top bar');
    await p.locator('#dcNotifs [data-dc-notifs]').click();
    assert.equal(await p.locator('#dcNotifs .dc-list-head b').innerText(), '2');
    assert.deepEqual(await p.locator('#dcNotifs .dc-notif-list h4').allInnerTexts().then(a => a.map(t => t.toLowerCase())), ['your list · 1', 'other markets · 1']);
    assert.deepEqual(await p.locator('#dcNotifs [data-dc-notif]').evaluateAll(e => e.map(x => x.dataset.dcNotif)), ['TEST2', 'TEST4']);
    await p.locator('#dcNotifs [data-dc-notif="TEST4"]').click(); await drawn(p, 'TEST4');
    assert.equal(await counter(p), '–/3', 'not on this list');
    await p.keyboard.press('ArrowRight'); await drawn(p, 'TEST');
    // Another list: the chart stays, the counter is the new list's.
    await p.locator('#wl2Lists [data-wl-list="all"]').click();
    await p.waitForFunction(() => document.querySelector('#chartFull .cf-pos').textContent === '1/4');
    assert.equal(await p.locator('#chartFull').getAttribute('data-name'), 'TEST');
    // A timeframe change keeps all of it.
    await p.evaluate(() => window.SP.setTimeframe('3H'));
    await p.waitForFunction(() => document.body.dataset.tf === '3H'); await drawn(p, 'TEST');
    assert.equal(await row(p, 'TEST4').isVisible(), true);
    // Expand hides the tabs; Restore brings them back beside the chart.
    const expand = p.locator('#chartFull [data-act="desktop-expand"]');
    await expand.click(); await drawn(p, 'TEST');
    assert.equal(await p.locator('#bottomNav').isVisible(), false, 'no tabs on the expanded chart');
    await expand.click(); await drawn(p, 'TEST');
    assert.equal(await p.locator('#bottomNav').isVisible(), true, 'Restore: the tabs are back');
    // The divider: dragged, remembered with the open notifications, reset.
    const d = await p.locator('#dcDivider').boundingBox();
    await p.mouse.move(d.x + d.width / 2, 500); await p.mouse.down(); await p.mouse.move(d.x + d.width / 2 + 80, 500, { steps: 6 }); await p.mouse.up();
    const wide = (await box('#pane-watchlist')).w;
    assert.ok(Math.abs(wide - l.w - 80) <= 3, 'the list follows the divider: ' + wide);
    await p.reload({ waitUntil: 'networkidle' });
    if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
    await drawn(p, 'TEST');
    assert.ok(Math.abs((await box('#pane-watchlist')).w - wide) <= 2 && (await box('#dcNotifs')).w > 250, 'remembered');
    c = await box('#chartFull'); assert.ok(c.w >= 418, 'the chart keeps its room');
    await p.locator('#dcDivider').dblclick();
    assert.ok(Math.abs((await box('#pane-watchlist')).w - l.w) <= 2, 'double click: the usual width');
    // A chart opened from another tab: the Watchlist button floats the list over
    // it and never moves it (user, 2026-12-26: "it pushes the chart to the right.
    // I don't need that ... it needs to float across all charts").
    await p.evaluate(() => { document.querySelector('.nav-tab[data-tab="dashboard"]').click(); window.SP.navigateToTab('charts'); });
    await p.waitForFunction(() => document.querySelector('#desktopChartStage #chartFullHost')?._reelCtx);
    assert.equal(await p.locator('body.dc-split').count(), 0);
    const side = p.locator('#desktopChartWatchlist'), frame = () => p.locator('#chartFullHost').boundingBox();
    const was = await frame();
    assert.equal(await side.isVisible(), false, 'closed until asked for');
    await p.locator('#chartFull [data-act="desktop-list-toggle"]').click();
    assert.equal(await side.isVisible(), true);
    assert.deepEqual(await frame(), was, 'the chart does not move');
    await p.waitForTimeout(300);
    const sb = await side.boundingBox(), cf = await p.locator('#chartFull').boundingBox(), gap = cf.x + cf.width - sb.x - sb.width;
    assert.ok(sb.x > cf.x + cf.width / 2 && gap >= 10 && gap <= 24 && sb.y > cf.y && sb.y + sb.height < cf.y + cf.height, 'it floats inside the chart: ' + JSON.stringify([sb, cf]));
    await side.locator('[data-desktop-name="TEST3"]').click(); await drawn(p, 'TEST3');
    assert.equal(await side.isVisible(), true, 'and stays while you pick charts');
    await p.locator('#reelSearch').fill('NOTHING_LIKE_IT'); await p.locator('#desktopChartList .dc-empty').waitFor();
    assert.equal(await p.locator('#chartFull').getAttribute('data-name'), 'TEST3', 'a search with no match leaves the chart');
    await p.locator('#reelSearch').fill(''); await p.locator('[data-desktop-name="TEST"]').waitFor();
    await side.locator('[data-desktop-toggle]').click();
    assert.equal(await side.isVisible(), false);
    assert.deepEqual(await frame(), was);
    await p.locator('.nav-tab[data-tab="watchlist"]').click(); await p.waitForFunction(() => document.querySelector('body.dc-split #chartFullHost')?._reelCtx);
    await row(p, 'TEST').click(); await drawn(p, 'TEST');
    // Other tabs, and back.
    // Alerts, in the same cards (user, 2026-12-26: "you also need to put this in a
    // floater"): newest first, an alert's chart beside the list, the arrows follow it.
    await p.locator('.nav-tab[data-tab="scanner"]').click();
    await p.waitForFunction(() => document.querySelector('body.dc-split #pane-scanner.dc-list-pane .al-row.on') && document.querySelector('#desktopChartStage #chartFullHost')?._reelCtx);
    const al = await p.evaluate(() => ({ on: document.querySelector('.al-row.on').dataset.alOpen, chart: document.querySelector('#chartFull').dataset.name,
      tab: [...document.querySelectorAll('.nav-tab.active')].map(b => b.dataset.tab).join(), ats: [...document.querySelectorAll('#alertsPane .al-box:last-child .al-row[data-al-at]')].map(r => r.dataset.alAt).filter(Boolean),
      names: [...new Set([...document.querySelectorAll('#alertsPane .al-row[data-al-open]')].map(r => r.dataset.alOpen))] }));
    assert.equal(al.on, al.chart, 'the alert on the chart is marked'); assert.equal(al.tab, 'scanner');
    assert.equal(al.ats.length, 3); assert.deepEqual(al.ats, [...al.ats].sort().reverse(), 'alerts newest first');
    {
      const other = al.names.find(n => n !== al.chart);
      await p.locator(`#alertsPane .al-row[data-al-open="${other}"]`).first().click(); await drawn(p, other);
      assert.equal(await p.locator('.al-row.on').getAttribute('data-al-open'), other);
      assert.match(await p.locator('#chartFull .cf-pos').innerText(), new RegExp('/' + al.names.length + '$'), 'the arrows step through the alerts');
    }
    // Alerts keeps its own saved views (user, 2026-12-27): a chart saved in the
    // Watchlist opens on its dates, its prices fitted; Save here leaves that one alone.
    {
      const save = p.locator('#chartFull [data-act="chart-view-save"]'), views = () => p.evaluate(() => JSON.parse(localStorage.getItem('sp-views') || '{}'));
      const frame = () => p.evaluate(() => { const c = document.querySelector('#chartFullHost')._reelCtx, ok = v => v.filter(x => x != null);
        return { start: c.b.t[0], lo: c.sc.lo, hi: c.sc.hi, fill: (Math.max(...ok(c.b.h)) - Math.min(...ok(c.b.l))) / (c.sc.hi - c.sc.lo), saved: document.querySelector('#chartFull [data-act="chart-view-save"]').getAttribute('aria-pressed') }; });
      const go = async (tab, pane) => { await p.locator(`.nav-tab[data-tab="${tab}"]`).click(); await p.waitForFunction(id => document.querySelector(id + '.dc-list-pane') && document.querySelector('#desktopChartStage #chartFullHost')?._reelCtx, pane); await p.waitForTimeout(300); };
      const squeeze = async () => { const b = await p.locator('#chartFullHost').boundingBox(), x = b.x + b.width - 20, y = b.y + b.height * .3;
        await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x, y + 120, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(200); };
      await go('watchlist', '#pane-watchlist'); await squeeze(); await save.click();
      const main = await frame(), kept = await views(), key = Object.keys(kept)[0];
      assert.equal(main.saved, 'true'); assert.ok(main.fill < .85, 'squeezed for the test: ' + main.fill);
      await go('scanner', '#pane-scanner');
      const here = await frame();
      assert.equal(here.start, main.start, 'the saved dates'); assert.ok(here.fill > .88, 'prices fitted to the space: ' + here.fill); assert.equal(here.saved, 'false');
      await squeeze(); await save.click();
      const own = await frame(), both = await views();
      assert.deepEqual(both[key], kept[key], 'the Watchlist view is not touched'); assert.deepEqual(Object.keys(both).sort(), [key, key + '|A']);
      await go('watchlist', '#pane-watchlist'); assert.deepEqual(await frame(), main, 'the Watchlist opens as it was saved');
      await go('scanner', '#pane-scanner'); assert.deepEqual(await frame(), own, 'and Alerts as saved there');
      await save.click(); assert.deepEqual(await views(), kept, 'forgotten in Alerts only');
      await go('watchlist', '#pane-watchlist'); await save.click(); await go('scanner', '#pane-scanner');
    }
    // ... and it does not look like the Watchlist: a wide chart, the 3-hour and
    // Daily alerts in a box each under it. Its sizes are its own ("when I drag the
    // blocks, it affects this one here").
    {
    const stage = await p.locator('#desktopChartStage').boundingBox(), boxes = p.locator('#alertsPane .al-box');
    assert.deepEqual(await boxes.locator('header > b').allInnerTexts(), ['3-hour alerts', 'Daily alerts']);
    assert.deepEqual(await boxes.nth(0).locator('header [data-al-tf]').allInnerTexts(), ['2m', '15m', '3H'], 'the left box has the switch');
    const at = async () => [await boxes.nth(0).boundingBox(), await boxes.nth(1).boundingBox()];
    const [b3, bD] = await at();
    assert.ok(stage.y + stage.height < b3.y && Math.abs(b3.y - bD.y) <= 1 && Math.abs(b3.width - bD.width) <= 2
      && b3.x + b3.width < bD.x && Math.abs(stage.width - (bD.x + bD.width - b3.x)) <= 2, 'the chart on top, the two boxes side by side: ' + JSON.stringify([stage, b3, bD]));
    assert.equal(await boxes.nth(0).locator('.al-row[data-al-tf="D"]').count(), 0); assert.equal(await boxes.nth(1).locator('.al-row[data-al-tf="D"]').count(), 3, 'Daily alerts in the Daily box');
    assert.equal(await boxes.nth(1).evaluate(b => getComputedStyle(b.querySelector('.al-feed')).backgroundColor), 'rgba(0, 0, 0, 0)', 'no colour of another list');
    const pull = async (q, dx, dy) => { const b = await p.locator(q).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
      await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + dy, { steps: 3 }); await p.mouse.up(); };
    await pull('#dcDivider', 0, -60); await pull('#alDivider', 50, 0);
    const [m3, mD] = await at();
    assert.ok(Math.abs(m3.height - b3.height - 60) <= 2 && Math.abs(m3.width - b3.width - 50) <= 2 && Math.abs(bD.width - mD.width - 50) <= 2, 'both dividers move their boxes');
    await p.locator('.nav-tab[data-tab="watchlist"]').click(); await p.waitForFunction(() => document.querySelector('.dc-list-pane#pane-watchlist'));
    const listW = (await box('#pane-watchlist')).w;
    assert.ok(Math.abs(listW - l.w) <= 2, 'the Watchlist keeps its own width: ' + listW);
    await pull('#dcDivider', 40, 0);
    await p.locator('.nav-tab[data-tab="scanner"]').click(); await p.waitForFunction(() => document.querySelector('.dc-list-pane#pane-scanner'));
    assert.deepEqual(await at(), [m3, mD], 'and Alerts its own sizes');
    await p.locator('#dcDivider').dblclick(); await p.locator('#alDivider').dblclick();
    assert.deepEqual(await at(), [b3, bD], 'double click: the usual sizes');
    // The Filter opens above its button, for both boxes, and stays open over a pick.
    await p.locator('#alFilterBtn').click();
    const fm = await p.locator('#alMenuFilter').boundingBox(), fb = await p.locator('#alFilterBtn').boundingBox();
    assert.ok(fm.y >= 0 && fm.y + fm.height <= fb.y && fm.height > 250, 'the filter menu has room');
    assert.equal(await p.locator('#alMenuFilter [data-al-sigc]').count(), 9);
    await p.locator('#alMenuFilter [data-al-kind="sig"]').click(); await p.waitForTimeout(150);
    assert.equal(await p.locator('#alMenuFilter').isVisible(), true); assert.equal(await p.locator('#alFilterN').innerText(), '1');
    await p.locator('#alMenuFilter [data-al-reset]').click(); await p.keyboard.press('Escape');
    await p.locator('.nav-tab[data-tab="watchlist"]').click(); await p.locator('#dcDivider').dblclick();
    }
    // Market: two boxes side by side, each scrolling on its own; every floater has the shadow.
    await p.locator('.nav-tab[data-tab="dashboard"]').click();
    assert.equal(await p.locator('#desktopChartWorkspace').count(), 0);
    const one = await p.locator('#marketToday').boundingBox(), two = await p.locator('#marketMore').boundingBox();
    assert.ok(one.x + one.width < two.x && Math.abs(one.y - two.y) <= 1 && Math.abs(one.width - two.width) <= 1 && one.y + one.height <= 900, 'two boxes: ' + JSON.stringify([one, two]));
    const shadow = q => p.locator(q).evaluate(e => getComputedStyle(e).boxShadow);
    const black = await shadow('#bottomNav');
    for (const q of ['#marketToday', '#marketMore', '#tabNotifs']) assert.equal(await shadow(q), black, q + ': the same shadow');
    for (const t of ['dashboard']) {
      await p.locator(`.nav-tab[data-tab="${t}"]`).click();
      const pane = await p.locator('.tab-pane.active').boundingBox();
      // The notifications strip stays on every tab (user, 2026-12-26).
      const strip = p.locator('#tabNotifs');
      // Left open on the Watchlist, it is open here too.
      if (!await strip.locator('.dc-notif-strip').count()) await strip.locator('[data-dc-notifs]').click();
      const sb = await strip.boundingBox();
      assert.equal(await badge(), 'none', t + ': the number is on the strip, not on top');
      assert.equal(await strip.locator('.dc-notif-strip b').innerText(), '2', t + ': its number');
      const edge = () => p.locator('.tab-pane.active').boundingBox().then(b => b.x + b.width);
      assert.ok(await edge() <= sb.x, t + ' ends before the strip: ' + JSON.stringify([await edge(), sb, await p.evaluate(() => [innerWidth, document.body.className, getComputedStyle(document.querySelector('.content')).paddingRight])]));
      await strip.locator('[data-dc-notifs]').click();
      const card = await strip.boundingBox();
      assert.ok(card.width > 260 && await edge() <= card.x, t + ': open, it sits beside the page: ' + JSON.stringify(card));
      assert.equal(await strip.locator('[data-dc-notif]').count(), 2);
      await strip.locator('[data-dc-notifs]').click();
      assert.ok(pane.x >= rail.x + rail.width, t + ' starts beside the tabs');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), t + ' fits the width');
    }
    // From a notification there to its chart; opened over a chart it floats.
    await p.locator('#tabNotifs [data-dc-notifs]').click();
    await p.locator('#tabNotifs [data-dc-notif="TEST4"]').click(); await drawn(p, 'TEST4');
    const still = await p.locator('#chartFullHost').boundingBox();
    assert.ok(still.x + still.width <= (await p.locator('#tabNotifs').boundingBox()).x, 'the prices are clear of the strip');
    await p.locator('#tabNotifs [data-dc-notifs]').click();
    assert.deepEqual(await p.locator('#chartFullHost').boundingBox(), still, 'the chart does not move');
    await p.locator('#tabNotifs [data-dc-notifs]').click();
    await p.locator('#chartFull [data-act="desktop-expand"]').click();
    assert.equal(await p.locator('#tabNotifs').isVisible(), false, 'gone while the chart is expanded');
    await p.locator('#chartFull [data-act="desktop-expand"]').click();
    // The phone's footer: timeframe left, Save / Draw, chart arrows right.
    const foot = await p.locator('#chartFull .reel-foot > :is(.cf-tf-steps, .reel-foot-actions, .cf-steps)').evaluateAll(a => a.map(x => [x.className, x.getBoundingClientRect().x]).sort((m, n) => m[1] - n[1]).map(m => m[0]));
    assert.deepEqual(foot, ['cf-tf-steps', 'reel-foot-actions', 'cf-steps']);
    await p.locator('#chartFull [data-act="tf-menu"]').click();
    const tm = await p.locator('#chartFull .reel-tf-menu').boundingBox(), tag = await p.locator('#chartFull [data-act="tf-menu"]').boundingBox();
    assert.ok(tm.x <= tag.x + tag.width && tm.x + tm.width >= tag.x && tm.y + tm.height <= tag.y + 2, 'the menu opens over its button');
    await p.locator('#chartFull .reel-tf-x').click();
    await p.locator('.nav-tab[data-tab="watchlist"]').click(); await p.waitForFunction(() => document.querySelector('body.dc-split #chartFullHost')?._reelCtx);
    assert.equal(await p.locator('#tabNotifs').isVisible(), false, 'the Watchlist has its own card');
    assert.deepEqual(errors, []); await context.close();
  }
  // ── iPad: two cards, notifications over the chart from the bell ──
  {
    const { context, p, errors } = await open({ viewport: { width: 820, height: 1180 }, hasTouch: true, userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
    await drawn(p, 'TEST');
    assert.equal(await p.locator('#dcNotifs').isVisible(), false);
    assert.equal((await p.locator('.dc-bell').innerText()).trim(), '2');
    // Upright iPad mini, the narrowest: the timeframe button and the buttons beside it whole.
    await p.setViewportSize({ width: 744, height: 1133 }); await p.waitForTimeout(400);
    const foot = await p.locator('#chartFull .reel-foot').evaluate(f => { const t = f.querySelector('.reel-tf-tag'), c = f.closest('#chartFull').getBoundingClientRect(); return [t.scrollWidth - t.clientWidth, t.offsetWidth, Math.max(...[...f.querySelectorAll('button')].filter(b => b.offsetWidth).map(b => b.getBoundingClientRect().right)) - c.right]; });
    assert.ok(foot[0] <= 1 && foot[1] >= 44 && foot[2] <= 0, 'timeframe button whole: ' + foot);
    await p.setViewportSize({ width: 820, height: 1180 }); await p.waitForTimeout(400);
    const w = (await p.locator('#chartFull').boundingBox()).width;
    await p.locator('.dc-bell').click();
    assert.equal(await p.locator('#dcNotifs').isVisible(), true);
    assert.equal((await p.locator('#chartFull').boundingBox()).width, w, 'they float: the chart keeps its width');
    await p.locator('#dcNotifs [data-dc-notif="TEST2"]').click(); await drawn(p, 'TEST2');
    await p.locator('.dc-bell').click();
    assert.equal(await p.locator('#dcNotifs').isVisible(), false);
    // On its side: their own card beside the chart, no bell; upright again, the bell.
    for (const [width, height] of [[1180, 820], [1024, 768]]) {
      await p.setViewportSize({ width, height }); await p.waitForTimeout(400);
      assert.equal(await p.locator('#dcNotifs').isVisible(), true, 'landscape shows them at ' + width);
      assert.equal(await p.locator('.dc-bell').isVisible(), false);
      const side = async () => { const c = await p.locator('#chartFull').boundingBox(), b = await p.locator('#dcNotifs').boundingBox(); return [c.width, b.x - c.x - c.width, width - b.x - b.width]; };
      let [cw, gap, edge] = await side(); assert.ok(cw >= 420 && gap >= 0 && edge >= 0, 'folded, beside the chart: ' + [cw, gap, edge]);
      await p.locator('#dcNotifs [data-dc-notifs]').click();
      [cw, gap, edge] = await side(); assert.ok(cw >= 330 && gap >= 0 && edge >= 0, 'open, beside the chart: ' + [cw, gap, edge]);
      await p.locator('#dcNotifs [data-dc-notifs]').click();
    }
    await p.setViewportSize({ width: 820, height: 1180 }); await p.waitForTimeout(400);
    assert.equal(await p.locator('#dcNotifs').isVisible(), false); assert.equal(await p.locator('.dc-bell').isVisible(), true);
    assert.deepEqual(errors, []); await context.close();
  }
  // ── Phone: as it was ──
  {
    const { context, p, errors } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await row(p, 'TEST2').waitFor();
    assert.equal(await p.locator('#desktopChartWorkspace, body.dc-split, #pane-watchlist .wl2-sigm, .wl2-more').count(), 0, 'nothing of it on a phone');
    assert.equal(await p.locator('#tabNotifs').isVisible(), false, 'no strip on a phone');
    const nav = await p.locator('#bottomNav').boundingBox();
    assert.ok(nav.y > 760 && nav.width > 340, 'the phone keeps its bar at the bottom');
    await p.setViewportSize({ width: 844, height: 390 });
    assert.equal(await p.evaluate(() => document.documentElement.classList.contains('sp-rail')), false, 'and on its side too');
    await p.setViewportSize({ width: 390, height: 844 });
    await row(p, 'TEST2').click();
    assert.equal(await p.locator('.wl2-sheet').isVisible(), true, 'a row opens its sheet');
    assert.deepEqual(errors, []); await context.close();
  }
  console.log('PASS: Watchlist cards on laptop and iPad (list, chart, notifications, divider, signal marks, arrows follow the list), phone unchanged');
};
