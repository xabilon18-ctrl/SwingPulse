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
  const open = async (options, list = ['TEST', '§Two', 'TEST2', 'TEST3']) => {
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
        if (rel === 'signals.json' && q) q.data = NAMES.map(n => ({ ...q.data[0], instrument_name: n }));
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
      await route.fulfill({ contentType: 'application/json', body });
    });
    await p.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
    if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
    return { context, p, errors };
  };
  const drawn = (p, name) => p.waitForFunction(n => { const e = document.getElementById('chartFull'), h = e && e.querySelector('.reel-chart'); return e && e.dataset.name === n && h && h._reelCtx && h._reelCtx.name === n; }, name, { timeout: 30000 });
  const row = (p, n) => p.locator(`#pane-watchlist [data-wl-row="${n}"]`);
  const counter = p => p.locator('#chartFull .cf-pos').innerText();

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
    // Notifications: the count, this list first, and a tap opens the chart.
    assert.equal(await p.locator('.dc-notif-strip b').innerText(), '1');
    await p.locator('[data-dc-notifs]').click();
    assert.deepEqual(await p.locator('.dc-notif-list h4').allInnerTexts().then(a => a.map(t => t.toLowerCase())), ['your list · 1', 'other markets · 1']);
    assert.deepEqual(await p.locator('[data-dc-notif]').evaluateAll(e => e.map(x => x.dataset.dcNotif)), ['TEST2', 'TEST4']);
    await p.locator('[data-dc-notif="TEST4"]').click(); await drawn(p, 'TEST4');
    assert.equal(await counter(p), '–/3', 'not on this list');
    await p.keyboard.press('ArrowRight'); await drawn(p, 'TEST');
    // Another list: the chart stays, the counter is the new list's.
    await p.locator('#wl2Lists [data-wl-list="all"]').click();
    await p.waitForFunction(() => document.querySelector('#chartFull .cf-pos').textContent === '1/4');
    assert.equal(await p.locator('#chartFull').getAttribute('data-name'), 'TEST');
    // A timeframe change keeps all of it.
    await p.evaluate(() => window.SP.setTimeframe('6H'));
    await p.waitForFunction(() => document.body.dataset.tf === '6H'); await drawn(p, 'TEST');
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
    // Other tabs, and back.
    await p.locator('.nav-tab[data-tab="scanner"]').click();
    assert.equal(await p.locator('#desktopChartWorkspace').count(), 0);
    for (const t of ['dashboard', 'scanner']) {
      await p.locator(`.nav-tab[data-tab="${t}"]`).click();
      const pane = await p.locator('.tab-pane.active').boundingBox();
      assert.ok(pane.x >= rail.x + rail.width, t + ' starts beside the tabs');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), t + ' fits the width');
    }
    await p.locator('.nav-tab[data-tab="watchlist"]').click(); await drawn(p, 'TEST');
    assert.deepEqual(errors, []); await context.close();
  }
  // ── iPad: two cards, notifications over the chart from the bell ──
  {
    const { context, p, errors } = await open({ viewport: { width: 820, height: 1180 }, hasTouch: true, userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
    await drawn(p, 'TEST');
    assert.equal(await p.locator('#dcNotifs').isVisible(), false);
    assert.equal((await p.locator('.dc-bell').innerText()).trim(), '1');
    // Upright iPad mini, the narrowest: the timeframe button and the buttons beside it whole.
    await p.setViewportSize({ width: 744, height: 1133 }); await p.waitForTimeout(400);
    const foot = await p.locator('#chartFull .reel-foot').evaluate(f => { const t = f.querySelector('.reel-tf-tag'), c = f.closest('#chartFull').getBoundingClientRect(); return [t.scrollWidth - t.clientWidth, t.offsetWidth, Math.max(...[...f.querySelectorAll('button')].filter(b => b.offsetWidth).map(b => b.getBoundingClientRect().right)) - c.right]; });
    assert.ok(foot[0] <= 1 && foot[1] >= 44 && foot[2] <= 0, 'timeframe button whole: ' + foot);
    await p.setViewportSize({ width: 820, height: 1180 }); await p.waitForTimeout(400);
    const w = (await p.locator('#chartFull').boundingBox()).width;
    await p.locator('.dc-bell').click();
    assert.equal(await p.locator('#dcNotifs').isVisible(), true);
    assert.equal((await p.locator('#chartFull').boundingBox()).width, w, 'they float: the chart keeps its width');
    await p.locator('[data-dc-notif="TEST2"]').click(); await drawn(p, 'TEST2');
    await p.locator('.dc-bell').click();
    assert.equal(await p.locator('#dcNotifs').isVisible(), false);
    assert.deepEqual(errors, []); await context.close();
  }
  // ── Phone: as it was ──
  {
    const { context, p, errors } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await row(p, 'TEST2').waitFor();
    assert.equal(await p.locator('#desktopChartWorkspace, body.dc-split, #pane-watchlist .wl2-sigm, .wl2-more').count(), 0, 'nothing of it on a phone');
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
