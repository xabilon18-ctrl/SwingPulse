const { chromium } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('node:assert/strict');
const clockJump = require('./clock_jump.cjs');

let debugPage;
(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage(); debugPage=page;
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // Chart range lives in the first chart's Grid menu, under Time grid
  // (2026-10-28). Each helper opens the menu and closes it again.
  const gridMenu = async fn => {
    const btn = page.locator('#chartFull [data-act="grid-menu"]').first();
    await btn.click();
    await page.locator('.reel-grid-menu').waitFor();
    try { return await fn(page.locator('.reel-grid-menu')); }
    finally { await btn.click(); }
  };
  const rangeOn = () => gridMenu(m => m.locator('[data-act="range-set"].on').getAttribute('data-range'));
  const setRange = bars => gridMenu(m => m.locator(`[data-act="range-set"][data-range="${bars}"]`).click());
  let summaries = 0, chunks = 0, revision = 0;
  // The Watchlist tab, closing the chart first when one is open (it covers
  // the tab bar; the app reopens on it after a reload since 2026-11-26).
  const toWatchlist = async () => {
    if (await page.locator('#chartFull.open').count()) await page.locator('#chartFull [data-act="chart-full-close"]').click();
    await page.locator('.nav-tab[data-tab="watchlist"]').click();
  };
  const live = process.env.SMOKE_LIVE === '1';
  if (!live) {
    // Install before navigation so the app's interval is registered on this
    // clock; installing after load leaves already-created real timers intact.
    await page.clock.install();
    const dataDir = path.resolve(__dirname, '../webapp/publish/browser-data');
    await page.route('**/ma500/**', async route => {
      const url = new URL(route.request().url());
      const relative = decodeURIComponent(url.pathname.split('/ma500/')[1]);
      const file = path.join(dataDir, relative);
      if (relative === 'summary.json') summaries++;
      if (relative.startsWith('chart/3H/') && relative.endsWith('.json')) chunks++;
      let body = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.from('null');
      if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
      if (relative === 'summary.json') {
        const summary = JSON.parse(body);
        summary.fetched_at = new Date(Date.parse(summary.fetched_at) + revision * 60000).toISOString();
        body = JSON.stringify(summary);
      }
      await route.fulfill({ contentType: 'application/json', body });
    });
  }
  // Live: not before the site serves this build's own files (live_release_wait.cjs).
  if (live) await require('./live_release_wait.cjs')(new URL(process.env.SMOKE_URL).origin);
  await page.addInitScript(() => {
    localStorage.setItem('swingpulse-chart-tf', '30m');
    localStorage.setItem('swingpulse-tf', '30m');
    localStorage.setItem('swingpulse-wl-ui', JSON.stringify({ ttf: '30m' }));
    localStorage.setItem('swingpulse-al-ui', JSON.stringify({ tf: '30m' }));
    localStorage.setItem('swingpulse-mk-ui', JSON.stringify({ ccyTf: '30m' }));
    // A Chart range stored by an older version must not survive the load: a set
    // range switches off every timeframe's opening frame (2026-10-27).
    localStorage.setItem('swingpulse-reel-range', '130');
  });
  await page.goto(process.env.SMOKE_URL || 'http://127.0.0.1:8000', { waitUntil: 'networkidle' });
  // Live: the browser itself must run this build's files, not just the site
  // as Node sees it (live_page_build.cjs, 2026-11-17).
  if (live) await require('./live_page_build.cjs')(page, process.env.SMOKE_URL);
  await page.locator('.up-skip').click();
  // The top bar is solid with no backdrop blur: on the iPhone its text and
  // badges came out soft and faded under one (user, 2026-12-06, "It's blurry").
  const bar = await page.evaluate(() => { const s = getComputedStyle(document.querySelector('.topbar-stack'));
    return { backdrop: s.backdropFilter || s.webkitBackdropFilter || 'none', bg: s.backgroundColor }; });
  assert.equal(bar.backdrop, 'none', 'top bar has no backdrop blur: ' + JSON.stringify(bar));
  assert.match(bar.bg, /^rgb\(/, 'top bar is solid, not see-through: ' + JSON.stringify(bar));
  // The rows pinned under the bar follow it when the iPhone reports its notch
  // after the page has opened (2026-12-25: they were hidden under the bar).
  {
    const was = page.viewportSize(), cdp = await page.context().newCDPSession(page);
    const inset = v => cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: v, topMax: v } });
    await page.setViewportSize({ width: 393, height: 852 });
    for (const tab of ['watchlist', 'scanner', 'dashboard']) {
      await page.evaluate(t => window.SP.navigateToTab(t), tab);
      const sel = tab === 'watchlist' ? '#wl2Head' : `#pane-${tab} .al-top`;
      await page.locator(sel).waitFor();
      for (const v of [0, 47]) {
        await inset(v);
        await page.waitForTimeout(100);
        // Both in one step: Alerts redraws its row when data lands, and a row
        // taken out of the page between two reads measures 0 (live, 2026-12-25).
        const at = await page.evaluate(q => ['.topbar-stack', q].map(k => {
          const b = document.querySelector(k).getBoundingClientRect();
          return { top: b.top, bottom: b.bottom };
        }), sel);
        assert.ok(at[0].bottom >= 57 + v - 1, `the bar clears the notch (${v}): ${at[0].bottom}`);
        assert.ok(Math.abs(at[1].top - at[0].bottom) <= 1, `${tab}: the row starts where the bar ends (notch ${v}): ${at[1].top} / ${at[0].bottom}`);
      }
    }
    await inset(0);
    await cdp.detach();
    await page.setViewportSize(was);
  }
  await page.evaluate(() => window.SP.navigateToTab('charts'));
  assert.equal(await page.locator('[data-tf="30m"]').count(), 0, 'Removed timeframe has no global or chart control');
  // A saved 30m opens on the signal timeframe: 3H since 2026-12-16 (2H from
  // 2026-12-12, when 1H was hidden). The chart checks below run on 3H (2H
  // hidden since 2026-12-16, its chart still built). 2H is not a choice.
  assert.equal(await page.evaluate(() => document.body.dataset.tf), '3H', 'Saved 30m chart selection opens on 3H');
  assert.equal(await page.evaluate(() => localStorage.getItem('swingpulse-chart-tf')), '3H');
  await page.evaluate(tf => window.SP.setTimeframe(tf), '3H');
  await page.waitForFunction(() => document.body.dataset.tf === '3H');
  await page.locator('.reel-chart svg').first().waitFor({ timeout: 60000 });
  assert.equal(errors.length, 0, errors.join('\n'));
  assert.equal(await page.evaluate(() => localStorage.getItem('swingpulse-reel-range')), null, 'stored Chart range is dropped');
  assert.equal(await rangeOn(), '0', 'charts open on their frames, not a stored range');
  if (!live) {
    assert.ok(chunks > 0, '3H chart chunk was fetched');
    const oldSummaries = summaries, oldChunks = chunks;
    const refreshedSummary = page.waitForResponse(r => r.url().includes('/ma500/summary.json'));
    const refreshedChart = page.waitForResponse(r => r.url().includes('/ma500/chart/3H/'));
    revision++;
    await clockJump(page, 30 * 60 * 1000 + 1000);
    await Promise.all([refreshedSummary, refreshedChart]);
    await page.waitForFunction(() => document.querySelector('.reel-chart svg'));
    await page.waitForTimeout(1000);
    assert.ok(summaries > oldSummaries, 'visible app reloads datasets after 30 minutes');
    assert.ok(chunks > oldChunks, 'new dataset invalidates and reloads chart chunks');
  }
  if (!live) {
    // Monthly (back 2026-10-19): chart only, read through its own chunk map,
    // with no 4H read under its name, divided by administration term with
    // every line equal (no bold, no year lines). The Weekly chart was removed
    // on 2026-11-16 (config `enabled: False`).
    assert.equal(await page.evaluate(() => window.SP_TIMEFRAMES.some(t => t.code === 'W')), false, 'removed Weekly has no Charts button');
    const shownBars = {};
    for (const [tf, word] of [['M', 'monthly']]) {
      const index = page.waitForResponse(r => r.url().includes(`/ma500/chart/${tf}/index.json`));
      const chunk = page.waitForResponse(r => r.url().includes(`/ma500/chart/${tf}/0.json`));
      await page.evaluate(tf => window.SP.setTimeframe(tf), tf);
      await Promise.all([index, chunk]);
      await page.waitForFunction(tf => document.body.dataset.tf === tf, tf);
      await page.locator('#chartFull .reel-chart svg').first().waitFor({ timeout: 60000 });
      const card = await page.locator('#chartFull').first().innerText();
      // Labels are thinned to fit, so which ones are named depends on width.
      // Labels are thinned to fit, so which terms are named depends on width.
      assert.ok(/20\d\d · (Obama|Trump|Biden)/.test(card), `${tf} is divided by term`);
      const grid = page.locator('#chartFull').first();
      assert.equal(await grid.locator('.reel-tgrid-admin, .reel-tgrid-year, .reel-tgrid-quarter, .reel-tgrid-month').count(), 0, `${tf} lines are all equal`);
      assert.ok(await grid.locator('line.reel-tgrid').count() >= 3, `${tf} draws its term lines`);
      assert.ok(!/\b[WM] (aligned|minor)/.test(card), `${tf} shows no borrowed 4H relation`);
      shownBars[tf] = await page.locator('#chartFull .reel-chart').first().evaluate(h => h._reelCtx.b.c.length);
    }
    // Chart range is PER TIMEFRAME (2026-10-28): Close up tapped on Monthly
    // zooms Monthly only; Daily keeps its opening frame, and Monthly keeps
    // the range when the reader comes back to it.
    const firstShown = () => page.locator('#chartFull .reel-chart').first().evaluate(h => h._reelCtx.b.c.length);
    const toTf = async tf => {
      await page.evaluate(tf => window.SP.setTimeframe(tf), tf);
      await page.waitForFunction(tf => document.body.dataset.tf === tf, tf);
      await page.locator('#chartFull .reel-chart svg').first().waitFor({ timeout: 60000 });
    };
    await toTf('D');
    shownBars.D = await firstShown();
    await toTf('M');
    assert.ok(shownBars.M > 65 && shownBars.D > 65, 'both charts open on more than 65 bars: ' + JSON.stringify(shownBars));
    assert.equal(await page.locator('#reelMenuSort [data-range]').count(), 0, 'Chart range is no longer in the Sort menu');
    await setRange(65);
    await page.waitForFunction(() => document.querySelector('#chartFull .reel-chart')._reelCtx.b.c.length === 65);
    await toTf('D');
    assert.equal(await rangeOn(), '0', 'Daily shows no range');
    assert.equal(await firstShown(), shownBars.D, 'Daily keeps its opening frame');
    await toTf('M');
    assert.equal(await rangeOn(), '65', 'Monthly keeps its own range');
    assert.equal(await firstShown(), 65, 'Monthly is still zoomed to 65 bars');
    const storedRanges = () => page.evaluate(() => JSON.parse(localStorage.getItem('swingpulse-reel-ranges')));
    assert.deepEqual(await storedRanges(), { M: 65 }, 'only the Monthly range is remembered');
    assert.ok(await page.locator('#chartFull .reel-grid-btn.on').count() > 0, 'the Grid button is lit while a range is set');
    await setRange(0);
    assert.deepEqual(await storedRanges(), {}, 'Full window forgets it');
    // "Same frame" and "Also over saved charts" were removed on 2026-11-25
    // (user: "Remove the same view feature").
    assert.equal(await gridMenu(m => m.locator('[data-act="frame-lock"], [data-act="frame-over"]').count()), 0,
      'no Same frame switch in the Grid menu');
    // Save keeps the chart's own view under its own key.
    {
      const mHost = page.locator('#chartFull .reel-chart').first();
      const win = () => mHost.evaluate(h => h._reelCtx.win);
      const opened = await win();
      let grip = null;
      for (let i = 0; i < 40 && !grip; i++) { grip = await mHost.locator('.reel-tgrip').boundingBox(); if (!grip) await page.waitForTimeout(50); }
      const gx = grip.x + grip.width / 2, gy = grip.y + grip.height / 2;
      await page.mouse.move(gx, gy); await page.mouse.down();
      await page.mouse.move(gx - 60, gy, { steps: 8 }); await page.mouse.up();
      await page.waitForFunction(w => document.querySelector('#chartFull .reel-chart')._reelCtx.win !== w, opened);
      const framed = await win();
      const save = page.locator('#chartFull [data-act="chart-view-save"]').first();
      await save.click();
      assert.equal(await save.getAttribute('aria-pressed'), 'true', 'Save lights up');
      await toTf('D');
      await toTf('M');
      assert.equal(await win(), framed, 'the saved chart reopens on its saved view');
      const keys = Object.keys(await page.evaluate(() => JSON.parse(localStorage.getItem('sp-views') || '{}')));
      assert.ok(keys.some(k => /\|M(\|L)?$/.test(k)) && !keys.some(k => k.endsWith('|F')), 'saved under its own key: ' + keys);
      await save.click();   // forget it again
      assert.equal(await save.getAttribute('aria-pressed'), 'false');
      // Scrolled back BEFORE the first bar (2026-11-16: FTSE China A50 Monthly
      // from 2000, data from 2012, jumped to 2012 on Save): the start holds,
      // straight after Save and when the chart comes back.
      const firstSlot = () => mHost.evaluate(h => h._reelCtx.b.t[0]);
      const box = await mHost.boundingBox();
      await page.mouse.move(box.x + box.width * .2, box.y + box.height * .3); await page.mouse.down();
      await page.mouse.move(box.x + box.width * .8, box.y + box.height * .3, { steps: 10 }); await page.mouse.up();
      await page.waitForFunction(() => document.querySelector('#chartFull .reel-chart')._reelCtx.back === true);
      // A drag carries on gliding after the finger lifts: read the start
      // only once the chart has stopped (five equal reads, 100 ms apart).
      let early = null;
      for (let i = 0, same = 0; same < 5; i++) {
        assert.ok(i < 100, 'the chart never stopped gliding');
        await page.waitForTimeout(100);
        const now = await firstSlot();
        same = now === early ? same + 1 : 0;
        early = now;
      }
      assert.ok(early < '2001', 'scrolled back before the first bar: ' + early);
      await save.click();
      assert.equal(await firstSlot(), early, 'Save keeps a start before the first bar');
      await toTf('D');
      await toTf('M');
      assert.equal(await firstSlot(), early, 'and the chart comes back on it');
      await save.click();
    }
    // The Monthly overlay on Daily rolls from the Monthly chart's whole history
    // (2026-10-28, "like on the monthly MAs"). The fixture's Daily bundle
    // carries no Monthly lines at all and its Monthly chart 25 years, so an
    // M250 on Daily can only come from there.
    await toTf('D');
    await page.locator('#chartFull [data-act="tf-menu"]').first().click();
    await page.locator('.reel-tf-menu [data-act="ov-htf"][data-tf="M"]').click();
    await page.waitForFunction(() => [...document.querySelectorAll('#chartFull .reel-chart .reel-ov text')].some(t => t.textContent.startsWith('M250')));
    assert.match(await page.locator('.reel-tf-menu').innerText(), /50 · 250 · 500/, 'the menu lists the Monthly 500');
    await page.locator('#chartFull [data-act="tf-menu"]').first().click();
    // Per timeframe, every instrument (2026-11-16: "daily must apply across
    // all charts but never affect other time frames"): on over Daily is on
    // for every Daily chart, off over 3H; switching it on over 3H and then
    // off over Daily leaves 3H on.
    const monthlyLines = () => page.evaluate(() => [...document.querySelectorAll('#chartFull .reel-chart .reel-ov text')].filter(t => /^M\d/.test(t.textContent)).length);
    const monthlySwitch = async tap => {
      await page.locator('#chartFull [data-act="tf-menu"]').first().click();
      const sw = page.locator('.reel-tf-menu [data-act="ov-htf"][data-tf="M"]');
      if (tap) await sw.click();
      const on = await sw.getAttribute('aria-checked');
      await page.locator('#chartFull [data-act="tf-menu"]').first().click();
      return on;
    };
    const paintedDaily = await page.evaluate(() => [...document.querySelectorAll('#chartFull .reel-chart')].filter(h => h._reelCtx).map(h => !!h.querySelector('.reel-ov polyline')));
    assert.ok(paintedDaily.length >= 1 && paintedDaily.every(Boolean), 'Monthly overlay on over Daily draws on every painted Daily chart: ' + JSON.stringify(paintedDaily));
    await toTf('3H');
    assert.equal(await monthlySwitch(false), 'false', 'Monthly on over Daily is not on over 3H');
    assert.equal(await monthlyLines(), 0, 'and 3H draws no Monthly lines');
    assert.equal(await monthlySwitch(true), 'true');
    await page.waitForFunction(() => [...document.querySelectorAll('#chartFull .reel-chart .reel-ov text')].some(t => /^M\d/.test(t.textContent)), null, { timeout: 60000 });
    await toTf('D');
    assert.equal(await monthlySwitch(true), 'false', 'Monthly switched off over Daily');
    await page.waitForFunction(() => ![...document.querySelectorAll('#chartFull .reel-chart .reel-ov text')].some(t => /^M\d/.test(t.textContent)));
    await toTf('3H');
    assert.equal(await monthlySwitch(false), 'true', 'switching Daily off leaves 3H on');
    assert.equal(await monthlySwitch(true), 'false');
    await toTf('D');
    assert.equal(errors.length, 0, errors.join('\n'));
  }
  // 4H removed 2026-11-04, its chart back 2026-11-05, removed permanently
  // 2026-11-07: no button, and the full-screen checks run on 3H.
  assert.equal(await page.evaluate(() => window.SP_TIMEFRAMES.some(t => t.code === '4H')), false, 'no 4H timeframe');
  assert.equal(await page.evaluate(() => window.SP_TIMEFRAMES.some(t => t.code === '2H')), false, '2H hidden (2026-12-16)');
  await page.evaluate(tf => window.SP.setTimeframe(tf), '3H');
  await page.waitForFunction(() => document.body.dataset.tf === '3H');
  await page.locator('#chartFull .reel-chart svg').waitFor({ timeout: 60000 });
  // The shared picture is 1:2 (9:16 until 2026-12-26) from the tall full-screen chart and from the
  // card alike (2026-11-12: it used to copy the screen's shape, 1 : 2.5 here),
  // and making it leaves the chart on screen exactly as it was.
  for (const scope of ['#chartFull']) {
    const live = () => page.evaluate(s => document.querySelector(`${s} .reel-chart svg`).outerHTML + document.querySelectorAll('.reel-chart').length, scope);
    const before = await live();
    await page.evaluate(s => document.querySelector(`${s} [data-act="chart-share"]`).click(), scope);
    await page.locator('.share-prev img').waitFor();
    const shape = await page.evaluate(async () => {
      const im = document.querySelector('.share-prev img');
      await im.decode();
      return im.naturalWidth + 'x' + im.naturalHeight;
    });
    assert.equal(shape, '2000x4000', `${scope} shares a 1:2 picture`);
    // Black with white writing, no yellow (user, 2026-12-26: "Kill that yellow thing").
    const ink = await page.evaluate(() => {
      const im = document.querySelector('.share-prev img'), c = document.createElement('canvas'), n = { yellow: 0, black: 0, white: 0, all: 0 };
      c.width = im.naturalWidth; c.height = im.naturalHeight;
      const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      for (const [y, h] of [[0, 410], [c.height - 200, 200]]) {   // the header, the footer
        const d = g.getImageData(0, y, c.width, h).data;
        for (let i = 0; i < d.length; i += 4) {
          const [r, gr, b] = [d[i], d[i + 1], d[i + 2]]; n.all++;
          if (r > 60 && r - b > 40 && gr - b > 30) n.yellow++;   // the soft edge of red has as little green as blue
          if (r + gr + b < 60) n.black++;
          if (r + gr + b > 750) n.white++;
        }
      }
      return n;
    });
    assert.ok(ink.yellow === 0 && ink.white > 3000 && ink.black > ink.all * .8, 'the shared picture is black and white: ' + JSON.stringify(ink));
    await page.locator('.share-prev [data-sp="cancel"]').click();
    assert.equal(await live(), before, `${scope} chart is unchanged by sharing it`);
  }
  // Turned sideways the picture turns with it (2026-11-14): 16:9 landscape,
  // 4000 x 2250. The screen reports landscape for this one tap instead of the
  // viewport being resized: a resize re-lays-out the open full-screen chart,
  // and the drawing checks that follow measure it to 0.6 units (#205's first
  // CI run went red on the ladder drag check after a resize here).
  await page.evaluate(() => {
    const real = window.matchMedia.bind(window);
    window.__realMatchMedia = real;
    window.matchMedia = q => (/orientation:\s*landscape/.test(q) ? { matches: true, media: q } : real(q));
    // The price on top is the one tagged on the chart, moved on since the data run.
    const b = document.querySelector('#chartFull .reel-chart')._reelCtx.bundle, moved = [], open = [];
    for (const x of new Set([b, b._base].filter(Boolean))) {
      moved.push([x.c, x.c.length - 1]);
      if (x.forming) moved.push([x.forming, 'c']);
      // With the market open a live price would replace the moved one (Accor on
      // 2026-12-29 stopped a release): without its hours the bar takes none.
      if (x.forming) { open.push([x.forming, { ...x.forming }]); delete x.forming.closes_at; delete x.forming.live; }
    }
    const was = moved.map(([o, k]) => o[k]); moved.forEach(([o, k]) => { o[k] *= 1.01; });
    const draw = CanvasRenderingContext2D.prototype.fillText, write = XMLSerializer.prototype.serializeToString;
    const said = window.__shared = { texts: [], run: was[0] };
    CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { said.texts.push(String(t)); return draw.call(this, t, ...a); };
    XMLSerializer.prototype.serializeToString = function (el) { said.tag = el.querySelector('.reel-axis-last')?.textContent; return write.call(this, el); };
    window.__sharedUndo = () => { moved.forEach(([o, k], n) => { o[k] = was[n]; }); open.reverse().forEach(([o, had]) => Object.assign(o, had)); CanvasRenderingContext2D.prototype.fillText = draw; XMLSerializer.prototype.serializeToString = write; };
    document.querySelector('#chartFull [data-act="chart-share"]').click();
  });
  await page.locator('.share-prev img').waitFor();
  const wide = await page.evaluate(async () => {
    const im = document.querySelector('.share-prev img');
    await im.decode();
    return im.naturalWidth + 'x' + im.naturalHeight;
  });
  assert.equal(wide, '4000x2250', 'landscape shares a 16:9 picture');
  const said = await page.evaluate(() => { window.__sharedUndo(); return window.__shared; });
  const num = t => parseFloat(String(t).replace(/,/g, ''));
  assert.ok(Math.abs(num(said.texts[0]) / num(said.tag) - 1) < .001 && num(said.texts[0]) > said.run * 1.005, 'one price in the picture: ' + JSON.stringify(said));
  assert.equal(await page.locator('.share-prev [data-sp="save"]').count(), 1, 'landscape preview offers Save');
  await page.locator('.share-prev [data-sp="cancel"]').click();
  await page.evaluate(() => { window.matchMedia = window.__realMatchMedia; delete window.__realMatchMedia; });
  // The full name under the symbol: the fixture's own name offline; live, the
  // first chart is any market (ABSA reads "Absa"), so only that it is not blank.
  const fullName = page.locator('#chartFull .cf-fullname');
  if (!live) assert.equal(await fullName.innerText(), 'Test instrument', 'full name under the symbol');
  else if (await fullName.count()) assert.ok((await fullName.innerText()).trim(), 'full name is not blank');
  // Sector · Industry, then the index tags, each on its own line under the
  // name (user, 2026-12-19). Live, the first chart can be a currency or an
  // index with no tags, so only offline is the exact text known.
  const sectorLine = page.locator('#chartFull .cf-sector');
  if (!live) {
    assert.equal(await sectorLine.innerText(), 'Technology · Software', 'sector and industry under the name');
    await page.waitForFunction(() => document.querySelectorAll('#chartFull .cf-index-tag').length === 2);
    assert.deepEqual(await page.locator('#chartFull .cf-index-tag').allInnerTexts(), ['S&P 500', 'Nasdaq 100'], 'index tags under the sector line');
  } else if (await sectorLine.count()) assert.ok((await sectorLine.innerText()).trim(), 'sector line is not blank');
  for (let i = 0; i < 2; i++) {
    // Repainting replaces the SVG node, so read visibility and coordinates
    // together instead of racing waitFor() against a separate boundingBox().
    const ready = await page.waitForFunction(() => {
      const el = document.querySelector('#chartFull .reel-tgrip');
      if (!el) return null;
      const { x, y, width, height } = el.getBoundingClientRect();
      return width > 0 && height > 0 ? { x, y, width, height } : null;
    });
    const grip = await ready.jsonValue();
    await ready.dispose();
    await page.mouse.move(grip.x + 12, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width - 8, grip.y + grip.height / 2, { steps: 12 });
    await page.mouse.up();
  }
  // The yearly-reference checks that stood here ran on 4H (removed
  // 2026-11-04). The fixture's 3H history is under a year, so no year line
  // can show; time_grid_test.cjs covers the hourly yearly lines.
  // The time grid in use sits after the timeframe in the header (2026-10-28)
  // and follows a new choice at once.
  const gridTag = () => page.locator('#chartFull [data-cf-grid]').innerText();
  assert.match(await gridTag(), /^· \S+$/, 'full screen names its time grid');
  await page.locator('#chartFull [data-act="grid-menu"]').click();
  await page.locator('.reel-grid-menu [data-division="M"]').click();
  await page.waitForFunction(() => /^· (M|2M)$/.test(document.querySelector('#chartFull [data-cf-grid]').textContent));
  // Swap shaded gaps is kept per market (2026-10-17; 'other' split into
  // energy, commodities, crypto, currency and rates 2026-10-21). The swap
  // lands on the open chart's market only (TEST offline is a stock; live, the
  // first chart can be any market), and the other markets keep their own.
  await page.locator('.reel-grid-menu [data-act="grid-set"][data-part="on"]').click();
  const bandXs = () => page.locator('#chartFull .reel-band-g rect').evaluateAll(rs => rs.map(r => r.getAttribute('x')).join(','));
  const unswapped = await bandXs();
  assert.ok(unswapped.length > 0, 'Shading draws bands on 3H');
  const market = await page.locator('.reel-grid-menu [data-division="M"]').getAttribute('data-grid-scope');
  assert.ok(await page.evaluate(m => Object.hasOwn(window.SwingPulseModules.chartPreferences.scopes, m), market), 'The menu names a known market');
  if (!live) assert.equal(market, 'stocks', 'TEST is a stock');
  await page.locator('.reel-grid-menu [data-part="flip"]').click();
  await page.waitForFunction(before => [...document.querySelectorAll('#chartFull .reel-band-g rect')].map(r => r.getAttribute('x')).join(',') !== before, unswapped);
  const shade4h = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('sp-overlay')))).shade['3H']);
  assert.deepEqual(Object.keys(shade4h.flipBy), [market], 'Only the open chart\'s market is swapped');
  assert.equal(shade4h.flipBy[market], true);
  await page.locator('.reel-grid-menu [data-part="flip"]').click();
  await page.waitForFunction(before => [...document.querySelectorAll('#chartFull .reel-band-g rect')].map(r => r.getAttribute('x')).join(',') === before, unswapped);
  await page.locator('.reel-grid-menu [data-act="grid-set"][data-part="on"]').click();
  // The menu shows everything at once and has its own close button (2026-12-25).
  assert.ok(await page.locator('.reel-grid-menu').evaluate(m => m.scrollHeight <= m.clientHeight + 1), 'the chart menu needs no scrolling');
  await page.locator('.reel-grid-x').click();
  assert.equal(await page.locator('.reel-grid-menu').count(), 0, 'its close button closes it');
  // The price scale sits against the right edge.
  const scaleGap = await page.locator('#chartFull .reel-price-tick').evaluateAll(ts => innerWidth - Math.max(...ts.map(t => t.getBoundingClientRect().right)));
  assert.ok(scaleGap >= 0 && scaleGap <= 6, 'prices are at the right edge: ' + scaleGap);
  // Header and footer over the chart (user, 2026-11-05): on the phone the
  // chart fills the screen under them, each is one floating panel of
  // see-through glass (2026-11-14; no band 2026-11-10 to 2026-11-14): a faint
  // tint, no blur, rounded, inset from the screen edges. The ticker is the
  // larger 19px, and the readable frame and the date row stay in the clear
  // part between them.
  {
    const o = await page.evaluate(() => {
      const f = document.getElementById('chartFull'), c = document.getElementById('chartFullHost');
      const h = f.querySelector(':scope > .cf-head'), ft = f.querySelector(':scope > .reel-foot');
      const L = c._reelCtx && c._reelCtx.L, cr = c.getBoundingClientRect(), u = cr.width / L.W;
      const alpha = e => { const m = getComputedStyle(e).backgroundColor.match(/rgba?\(([^)]+)\)/); const p = m ? m[1].split(',') : []; return p.length > 3 ? +p[3] : 1; };
      return { fh: f.getBoundingClientRect().height, ch: cr.height, top: cr.top, headBottom: h.getBoundingClientRect().bottom,
        footTop: ft.getBoundingClientRect().top, py0: cr.top + L.py0 * u, dateY: cr.top + L.dateY * u, stripY: cr.top + L.stripY * u,
        ha: alpha(h), fa: alpha(ft), overlaid: !!c.querySelector('svg.reel-svg.is-overlaid'),
        glass: [h, ft].map(e => { const s = getComputedStyle(e), r = e.getBoundingClientRect();
          return { backdrop: s.backdropFilter || s.webkitBackdropFilter || 'none', radius: parseFloat(s.borderTopLeftRadius), left: r.left, right: innerWidth - r.right }; }),
        nameSize: parseFloat(getComputedStyle(h.querySelector('.cf-title .reel-name')).fontSize) };
    });
    assert.ok(o.overlaid && o.ch >= o.fh - 2 && o.top <= 1, 'the full-screen chart runs under the header and footer: ' + JSON.stringify(o));
    assert.ok(o.ha > 0 && o.ha <= 0.25 && o.fa > 0 && o.fa <= 0.25, 'header and footer are a see-through tint: ' + JSON.stringify(o));
    assert.ok(o.glass.every(g => g.radius >= 16 && g.left >= 6 && g.right >= 6), 'header and footer are floating rounded glass: ' + JSON.stringify(o));
    // No backdrop-filter: on iPhone Safari the blurred copy lagged and sat off
    // the chart while panning (2026-11-14).
    assert.ok(o.glass.every(g => g.backdrop === 'none'), 'header and footer have no backdrop blur: ' + JSON.stringify(o));
    assert.equal(o.nameSize, 19, 'full-screen ticker is 19px');
    assert.ok(o.py0 >= o.headBottom && o.dateY <= o.footTop && o.stripY > o.py0, 'frame, dates and strip sit in the clear part: ' + JSON.stringify(o));
    require('fs').mkdirSync('readability-review-results', { recursive: true });
    await page.screenshot({ path: 'readability-review-results/full-chart-see-through.png', fullPage: false });
  }
  await require('./drawing_toolbar_checks.cjs')(page);
  await require('./horizontal_line_checks.cjs')(page);
  await require('./saved_work_checks.cjs')(page);
  await page.evaluate(tf => window.SP.setTimeframe(tf), '3H');
  await page.screenshot({ path: 'hourly-chart-mobile.png', fullPage: false });
  await page.locator('.nav-tab[data-tab="scanner"]').click();
  // Alerts: Daily and the signal timeframe since 4H went (2026-11-04): 3H
  // since 2026-12-16 (2H from 2026-12-12, now hidden).
  await page.locator('.al-chips [data-al-tf="3H"]').waitFor();
  await page.locator('.al-chips [data-al-tf="D"]').waitFor();
  assert.deepEqual(await page.locator('.al-chips [data-al-tf]').allInnerTexts(), ['2m', '15m', '3H', 'Daily']);
  assert.equal(await page.locator('[data-al-tf="4H"]').count(), 0, 'no 4H in Alerts');
  assert.equal(await page.locator('.al-chips [data-al-tf="2H"]').count(), 0, 'no 2H in Alerts: hidden since 2026-12-16');
  assert.ok(!/\b4H\b/.test(await page.locator('#alertsPane').innerText()), 'Alerts never names 4H');
  assert.equal(await page.locator('[data-al-tf="30m"]').count(), 0);
  // One line, as on the Watchlist (2026-12-25): 3H | Daily as tabs, the round
  // Filter button at the right. Every filter lives in the dropdown's sections.
  assert.equal(await page.locator('#alertsPane .al-chips').count(), 1, 'one filter line in Alerts');
  // Wait until both have a box: the Alerts pane can still be redrawing when
  // the chips above appear, and a node caught mid-redraw has none (the live
  // release check failed on a null box on 2026-12-21 and 2026-12-22).
  let fBox = null, swBox = null;
  for (let i = 0; i < 50 && !(fBox && swBox); i++) {
    if (i) await page.waitForTimeout(100);
    fBox = await page.locator('#alFilterBtn').boundingBox();
    swBox = await page.locator('#alertsPane .al-tfsw').boundingBox();
  }
  assert.ok(fBox && swBox, 'the Filter and the 3H | Daily switch are on screen');
  assert.ok(Math.abs((fBox.y + fBox.height / 2) - (swBox.y + swBox.height / 2)) < 4, 'Filter and switch on one line');
  assert.ok(swBox.x + swBox.width < fBox.x, 'the Filter is at the right');
  assert.equal(await page.evaluate(() => document.getElementById('wl2Head').nextElementSibling.classList.contains('wl-pull')), true, 'the pull strip opens under the lists, search and filters, which stay put');
  await page.locator('#alFilterBtn').click();
  await page.locator('#alMenuFilter:not([hidden])').waitFor();
  const alHeads = (await page.locator('#alMenuFilter .fdrop-hd').allInnerTexts()).map(x => x.toUpperCase());
  for (const hd of ['SHOW', 'DAILY MAIN TREND', '3H TREND', 'MA CLUSTERS', 'SIGNAL CLUSTERS']) {
    assert.ok(alHeads.some(x => x.startsWith(hd)), `Alerts menu has ${hd}`);
  }
  // Signal clusters follow the switch: B1-B4/S1-S4 on Daily, B1/S1 on 3H.
  const alTf = await page.locator('#alertsPane .al-tfsw .on').getAttribute('data-al-tf');
  assert.equal(await page.locator('#alMenuFilter [data-al-sigc]').count(), alTf === 'D' ? 9 : 3, 'Off + the codes of this timeframe');
  // A signal-cluster pick shows its list alone, and counts as a filter.
  // Any scroll closes an open menu (fdropWire), and the page scrolls smoothly,
  // so one still settling can shut it before this click (live release check,
  // 2026-12-22): open it again and retry; the last try must succeed.
  for (let i = 0; ; i++) {
    if (await page.locator('#alMenuFilter').isHidden()) await page.locator('#alFilterBtn').click();
    try { await page.locator('#alMenuFilter [data-al-sigc="B1"]').click({ timeout: i < 4 ? 1500 : 30000 }); break; }
    catch (err) { if (i >= 4) throw err; }
  }
  await page.locator('#alertsPane .sc-head').waitFor();
  assert.ok((await page.locator('#alertsPane .sc-head').innerText()).includes('B1 clusters'));
  assert.equal(await page.locator('#alFilterN').innerText(), '1');
  await page.locator('#alMenuFilter [data-al-sigc=""]').click();
  assert.equal(await page.locator('#alertsPane .sc-head').count(), 0, 'Off shows the alerts again');
  await page.locator('#alMenuFilter [data-al-main="UPTREND"]').click();
  assert.equal(await page.locator('#alFilterN').innerText(), '1', 'Filter shows how many are set');
  assert.ok(await page.locator('#alMenuFilter').isVisible(), 'the menu stays open after a pick');
  await page.locator('#alMenuFilter [data-al-reset]').click();
  assert.ok(await page.locator('#alFilterN').isHidden(), 'reset clears the count');
  await page.keyboard.press('Escape');
  // The charts follow the filter: an alert opens with the Alerts list behind it.
  const alNames = [...new Set(await page.locator('#alertsPane .al-row[data-al-open]').evaluateAll(xs => xs.map(x => x.dataset.alOpen)))];
  if (alNames.length) {
    await page.locator('#alertsPane .al-row[data-al-open]').first().click();
    await page.waitForFunction(() => (document.getElementById('reelSimName')?.textContent || '').startsWith('Alerts'));
    assert.equal(await page.locator('#reelSimN').innerText(), String(alNames.length), 'the reel holds the filtered Alerts list');
    if (await page.locator('#chartFull.open').count()) await page.locator('#chartFull [data-act="chart-full-close"]').click();
  }
  await page.locator('.nav-tab[data-tab="watchlist"]').click();
  assert.equal(await page.locator('[data-wl-ttf="30m"]').count(), 0);
  // The search row holds no timeframe buttons (2026-12-25).
  assert.equal(await page.locator('.wl2-head [data-wl-ttf]').count(), 0);
  assert.equal(errors.length, 0, errors.join('\n'));
  if (!live) await require('./chart_framing_checks.cjs')(page);
  if (!live) await require('./ladder_alert_labels_checks.cjs')(page);
  if (!live) await require('./ladder_moves_checks.cjs')(page);
  if (!live) await require('./ladder_dash_checks.cjs')(page);
  if (!live) await require('./ladder_scale_dot_checks.cjs')(page);
  if (!live) await require('./ladder_zero_scale_checks.cjs')(page);
  if (!live) await require('./dotted_lines_checks.cjs')(page);
  if (!live) await require('./channel_layers_checks.cjs')(page);
  if (!live) await require('./apply_channels_checks.cjs')(page);
  if (!live) await require('./saved_frame_moves_checks.cjs')(page);
  if (!live) await require('./chart_tf_step_checks.cjs')(page);
  await require('./chart_autoplay_checks.cjs')(page, live);
  await require('./chart_loupe_checks.cjs')(page, live);
  if (!live) await require('./price_delayed_checks.cjs')(browser);
  if (!live) await require('./chart_time_line_checks.cjs')(page);
  if (!live) await require('./chart_view_mark_checks.cjs')(page);
  if (!live) require('./signal_labels_test.cjs');
  if (!live) await require('./position_checks.cjs')(page);
  if (!live) await require('./search_all_checks.cjs')(page);
  if (!live) await require('./ladder_zoomed_in_checks.cjs')(page);
  if (!live) await require('./live_order_checks.cjs')(page);
  if (!live) await require('./ladder_yearly_checks.cjs')(page);
  if (!live) await require('./ladder_yearly_checks.cjs')(page, { ccy: true });
  if (!live) await require('./ladder_yearly_hourly_checks.cjs')(page);
  if (!live) await require('./retired_timeframes_checks.cjs')(page);
  if (!live) await require('./desktop_clear_checks.cjs')(page);
  if (!live) await require('./watchlist_cards_checks.cjs')(page);
  if (!live) await require('./chart_window_checks.cjs')(page);
  if (!live) await require('./load_failure_checks.cjs')(page);
  if (!live) await require('./line_match_checks.cjs')(browser);
  if (!live) await require('./draw_hidden_copy_checks.cjs')(page);
  if (!live) await require('./ladder_offset_checks.cjs')(page);
  if (!live) await require('./theme_checks.cjs')(page);
  if (!live) await require('./ladder_md_delete_checks.cjs')(page);
  assert.equal(errors.length, 0, errors.join('\n'));
  if (!live) {
    // A remembered range comes back after a reload on its own timeframe only;
    // values the buttons do not offer, and unknown timeframes, are dropped.
    await page.evaluate(() => localStorage.setItem('swingpulse-reel-ranges', JSON.stringify({ M: 65, W: 7, XX: 65 })));
    await page.reload({ waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await page.evaluate(() => window.SP.navigateToTab('charts'));
    for (const [tf, want] of [['M', '65'], ['D', '0']]) {
      await page.evaluate(tf => window.SP.setTimeframe(tf), tf);
      await page.waitForFunction(tf => document.body.dataset.tf === tf, tf);
      await page.locator('#chartFull .reel-chart svg').first().waitFor({ timeout: 60000 });
      assert.equal(await rangeOn(), want, `${tf} range after reload`);
    }
    assert.equal(await page.locator('#chartFull .reel-chart').first().evaluate(h => h._reelCtx.b.c.length) === 65, false, 'Daily is not zoomed by the Monthly range');
    assert.equal(errors.length, 0, errors.join('\n'));
    // A device that had "Same frame" on before it was removed (2026-11-25):
    // the old frame and the price saved under it (NAME|TF|F) are ignored, and
    // the chart opens on its own saved view. Save reads and forgets that view.
    await page.evaluate(() => {
      const k = Object.keys(localStorage).find(x => x.endsWith('sp-overlay')) || 'sp-overlay';
      const ov = JSON.parse(localStorage.getItem(k) || '{}');
      ov.frame = { M: { stocks: { y0: 2010, y1: 2030, scope: 'stocks', name: 'OTHER', over: true } } };
      localStorage.setItem(k, JSON.stringify(ov));
      const views = JSON.parse(localStorage.getItem('sp-views') || '{}');
      views['TEST|M'] = { v: 2, start: '2020-01-01', slots: 40, lo: 1, hi: 2 };
      views['TEST|M|F'] = { v: 2, start: '2015-01-01', slots: 40, lo: 7, hi: 900 };
      localStorage.setItem('sp-views', JSON.stringify(views));
      localStorage.setItem('swingpulse-reel-ranges', '{}');
    });
    await page.reload({ waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await page.evaluate(() => window.SP.navigateToTab('charts'));
    await page.evaluate(tf => window.SP.setTimeframe(tf), 'M');
    await page.waitForFunction(() => document.body.dataset.tf === 'M');
    await page.locator('#chartFull .reel-chart svg').first().waitFor({ timeout: 60000 });
    {
      const host = page.locator('#chartFull .reel-chart').first();
      const view = () => host.evaluate(h => ({ t0: h._reelCtx.b.t[0], lo: h._reelCtx.sc.lo, hi: h._reelCtx.sc.hi }));
      const v = await view();
      assert.ok(v.t0 >= '2019-12' && v.t0 < '2020-02', 'the chart\'s own saved view, not the old frame: ' + v.t0);
      assert.deepEqual([v.lo, v.hi], [1, 2], 'its own saved price, not the one saved under the switch');
      const save = page.locator('#chartFull [data-act="chart-view-save"]').first();
      assert.equal(await save.getAttribute('aria-pressed'), 'true', 'Save reads Saved for its own view');
      assert.doesNotMatch(await save.getAttribute('title'), /shared frame/);
      await save.click();   // forget its own view
      const views = await page.evaluate(() => JSON.parse(localStorage.getItem('sp-views') || '{}'));
      assert.ok(!views['TEST|M'], 'its own view is forgotten');
    }
    await page.evaluate(() => {
      const k = Object.keys(localStorage).find(x => x.endsWith('sp-overlay'));
      const ov = JSON.parse(localStorage.getItem(k) || '{}');
      ov.frame = {};
      localStorage.setItem(k, JSON.stringify(ov));
      const views = JSON.parse(localStorage.getItem('sp-views') || '{}');
      delete views['TEST|M']; delete views['TEST|M|F'];
      localStorage.setItem('sp-views', JSON.stringify(views));
    });
    await page.reload({ waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    assert.equal(errors.length, 0, errors.join('\n'));
    // Active at last close (2026-10-28): a row per timeframe with a busy
    // sector (the fixture: Technology on Day and Week, quiet on Month), and a
    // tap opens that sector's markets on Charts at that timeframe.
    await toWatchlist();
    const strip = page.locator('#wl2Active');
    await strip.locator('.wl2-act-s').first().waitFor();
    // One entry per sector, then the timeframes it is busy on (none for M).
    assert.deepEqual(await strip.locator('.wl2-act-s').allInnerTexts(), ['Tech']);
    assert.deepEqual(await strip.locator('.wl2-act-tf.up').allInnerTexts(), ['D▲', 'W▲']);
    // Tapping ACTIVE opens the numbers (a phone never shows the hover title).
    assert.equal(await strip.locator('.wl2-act-panel').count(), 0);
    await strip.locator('.wl2-act-hd').click();
    assert.deepEqual(await strip.locator('.wl2-act-p-tf').evaluateAll(es => es.map(e => e.firstChild.textContent)), ['Day', 'Week']);
    assert.match(await strip.locator('.wl2-act-panel').innerText(), /Tech ▲\s+4 big moves/);
    await strip.locator('.wl2-act-hd').click();
    assert.equal(await strip.locator('.wl2-act-panel').count(), 0, 'tapping ACTIVE again closes it');
    await strip.locator('[data-act-tf="W"][data-act-sector="Technology"]').click();
    // There is no Weekly chart (removed 2026-11-16): the week's busy sector
    // still opens its charts, on the chart timeframe already shown.
    await page.locator('#chartFull.open').waitFor();
    assert.equal(await page.evaluate(() => window.SP_TIMEFRAMES.some(t => t.code === 'W')), false, 'no Weekly button on Charts');
    assert.equal(await page.locator('#chartFull').getAttribute('data-name'), 'TEST', 'the sector opens on its first chart');
    assert.equal((await page.locator('#chartFull .cf-pos').innerText()).trim(), '1/1', 'stepping through that sector');
    await page.locator('#chartFull [data-act="chart-full-close"]').click();
    assert.equal(await page.locator('.nav-tab.active').getAttribute('data-tab'), 'watchlist', 'closing goes back to the Watchlist');
    assert.equal(errors.length, 0, errors.join('\n'));

    // Swipe between lists (2026-10-28): left = next tab, right = previous;
    // nothing past the ends, and a vertical drag never switches.
    await page.evaluate(() => localStorage.setItem('sp-watchlists', JSON.stringify({ mod: Date.now(),
      lists: [{ id: 'a', name: 'Mine', items: ['§Tech names', 'TEST'] }, { id: 'b', name: 'Other', items: [] }] })));
    await page.reload({ waitUntil: 'networkidle' });
    if (await page.locator('.up-skip').isVisible()) await page.locator('.up-skip').click();
    await toWatchlist();
    await page.locator('#wl2Lists [data-wl-list="all"]').click();
    const onList = () => page.locator('#wl2Lists .wl2-pill.on').getAttribute('data-wl-list');
    const swipe = (dx, dy = 0) => page.evaluate(([dx, dy]) => {
      const el = document.getElementById('wl2Body'), r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + 40;
      const fire = (type, cx, cy) => {
        const t = new Touch({ identifier: 1, target: el, clientX: cx, clientY: cy });
        el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
      };
      fire('touchstart', x, y);
      for (let k = 1; k <= 6; k++) fire('touchmove', x + dx * k / 6, y + dy * k / 6);
      fire('touchend', x + dx, y + dy);
    }, [dx, dy]);
    await swipe(-120);
    assert.equal(await onList(), 'a', 'swipe left opens the next list');
    await swipe(-120);
    assert.equal(await onList(), 'b');
    await swipe(-120);
    assert.equal(await onList(), 'b', 'nothing past the last list');
    await swipe(120);
    assert.equal(await onList(), 'a', 'swipe right goes back');
    await swipe(30, 160);
    assert.equal(await onList(), 'a', 'a vertical drag is a scroll, not a switch');
    await swipe(-40);
    assert.equal(await onList(), 'a', 'a short nudge does not switch');
    // Sorting keeps the sections (2026-10-28): a list's divisions and All
    // markets' groups stay as headings; only the rows inside are reordered.
    await page.evaluate(() => document.querySelector('[data-wl-smart="gain"]').click());
    assert.deepEqual(await page.locator('#wl2Body .wl2-udiv .wl2-gname').evaluateAll(es => es.map(e => e.textContent)), ['Tech names'], 'the division stays when sorted');
    await page.locator('#wl2Lists [data-wl-list="all"]').click();
    assert.ok(await page.locator('#wl2Body .wl2-group').count() >= 1, 'All markets keeps its group headings when sorted');
    await page.evaluate(() => document.querySelector('[data-wl-smart="gain"]').click());
    // One glass filter button beside the search (2026-12-25): its menu holds
    // the sort and every filter; the lists are tabs.
    // The search is a round button that opens into the row, and closes when cleared.
    assert.equal(await page.locator('#wl2Search').isVisible(), false);
    await page.locator('#wl2FindBtn').click();
    assert.ok(await page.locator('#wl2Search').evaluate(e => e === document.activeElement), 'the search opens ready to type');
    assert.ok(await page.locator('.wl2-head .fsearch').evaluate(e => e.offsetWidth > e.parentElement.offsetWidth * .7), 'the search has most of its row');
    await page.locator('#wl2SearchClear').click();
    assert.ok(await page.locator('#wl2Lists').isVisible(), 'the lists come back');
    // The instrument last picked floats over the tab bar, clear of it, and opens again from there.
    const mini = page.locator('#wl2Mini');
    assert.match(await mini.innerText(), /TEST/);
    assert.ok(await mini.evaluate(e => e.getBoundingClientRect().bottom <= document.getElementById('bottomNav').getBoundingClientRect().top), 'it does not cover the tab bar');
    await mini.locator('[data-wl-mini="chart"]').click();
    await page.locator('#chartFull.open[data-name="TEST"]').waitFor();
    await page.locator('#chartFull [data-act="chart-full-close"]').click();
    const wlRow = page.locator('#wl2Lists'), picks = page.locator('#wl2FilterBody'), badge = page.locator('#wl2FilterN');
    const wlMode = async m => {
      if (await page.locator('#wl2MenuFilter').isHidden()) await page.locator('#wl2DdFilter').click();
      await page.locator(`#wl2MenuFilter [data-wl-mode="${m}"]`).click();
    };
    const done = () => page.locator('#wl2MenuFilter [data-wl-done]').click();
    assert.equal(await page.locator('#wl2Drops, #wl2DdMode, #wl2DdSort').count(), 0, 'the old dropdowns are gone');
    assert.ok(await page.locator('.wl2-head #wl2DdFilter').isVisible(), 'the filter button sits beside the lists');
    await wlMode('cls');
    // Each chip carries its count (2026-11-04), and the Class groups that
    // came over from Charts follow the classes.
    assert.deepEqual((await picks.locator('[data-wl-cls]').allInnerTexts()).map(t => t.replace(/\s+/g, ' ')), ['All 1', 'Indices 0', 'Stocks 1', 'Forex 0', 'Ccy Index 0', 'Commodities 0', 'Crypto 0']);
    assert.deepEqual((await picks.locator('[data-wl-grp]').allInnerTexts()).map(t => t.replace(/\s+/g, ' ')), ['US100 0', 'US500 0', 'Banks 0', 'Energy 0', 'Power 0', 'Tech 1', 'Semis 0', 'AI 0']);
    await picks.locator('[data-wl-cls="Index"]').click();
    assert.ok(await page.locator('#wl2MenuFilter').isVisible(), 'a pick keeps the menu open');
    assert.equal(await page.locator('[data-wl-done]').innerText(), 'Show 0', 'the menu says how many are left');
    assert.equal(await badge.innerText(), '1', 'the button counts the filters set');
    await wlMode('sector');
    assert.match(await page.locator('#wl2MenuFilter [data-wl-mode="cls"]').getAttribute('class'), /\bset\b/, 'the menu marks a part that is set');
    await picks.locator('[data-wl-sector]:not([data-wl-sector=""])').first().click();
    assert.ok(await picks.locator('.wl2-sub[data-wl-industry]').count() >= 1, 'a picked sector opens its industries');
    await page.locator('#wl2Clear').click();
    assert.equal(await badge.isHidden(), true, 'Reset clears every filter');
    await done();
    assert.ok(await page.locator('#wl2MenuFilter').isHidden(), 'Show closes the menu');
    // Smart filters: one tap on, one tap off, and a filter set in the menu
    // shows as a chip of its own that a tap removes.
    const smart = page.locator('#wl2Smart');
    await smart.locator('[data-wl-smart="gain"]').click();
    assert.equal(await smart.locator('.lg-chip').first().getAttribute('data-wl-smart'), 'gain', 'the one that is on comes first');
    await smart.locator('[data-wl-smart="gain"]').click();
    assert.equal(await smart.locator('.on').count(), 0);
    await wlRow.locator('[data-wl-list="a"]').click();
    await wlMode('cls');
    await picks.locator('[data-wl-cls="Crypto"]').click();
    await done();
    assert.match(await smart.locator('[data-wl-unset="cls"]').innerText(), /Crypto/, 'the set filter is on screen');
    // An empty result offers all markets (2026-10-29).
    assert.match(await page.locator('#wl2Body .wl2-empty').innerText(), /Nothing in Mine matches/);
    await page.locator('#wl2Body .wl2-empty-btn').click();
    assert.equal(await onList(), 'all', 'Search all markets leaves the list');
    assert.equal(await smart.locator('[data-wl-unset="cls"]').count(), 1, 'Search all markets keeps the filter');
    // Filters belong to the list (2026-10-30): opening another list switches them off.
    await wlRow.locator('[data-wl-list="a"]').click();
    assert.equal(await badge.isHidden(), true, 'another list starts with no filter');
    await wlMode('cls');
    await picks.locator('[data-wl-cls="Crypto"]').click();
    await done();
    await smart.locator('[data-wl-unset="cls"]').click();
    assert.equal(await badge.isHidden(), true, 'a tap on its chip takes the filter off');
    await wlRow.locator('[data-wl-list="all"]').click();
    // The search floats over the list as it scrolls.
    // Fixed to the screen on a phone, like the tab bar: `sticky` shook on the iPhone (user, 2026-12-25).
    assert.equal(await page.locator('.wl2-head').evaluate(e => getComputedStyle(e).position), page.viewportSize().width < 720 ? 'fixed' : 'sticky');
    assert.notEqual(await page.locator('#pane-watchlist').evaluate(e => getComputedStyle(e).overflowX), 'hidden', 'nothing stops it sticking');
    assert.equal(await onList(), 'all', 'the list pick survives the other views');
    assert.equal(errors.length, 0, errors.join('\n'));
  }
  if (!live) await require('./charts_row_checks.cjs')(page);
  if (!live) {
    // TradingView removed (2026-10-30, user: "We no longer need tradingview"):
    // no button, link or text on the chart cards, the instrument sheet or the
    // details modal, and no tv-map.json request.
    const tvRequests = [];
    page.on('request', r => { if (/tradingview|tv-map/i.test(r.url())) tvRequests.push(r.url()); });
    await page.evaluate(() => window.SP.navigateToTab('charts'));
    await page.locator('#chartFull footer').first().waitFor();
    assert.equal(await page.locator('[data-act="tv"], a[href*="tradingview"]').count(), 0, 'no TradingView button on the chart');
    await page.locator('#chartFull [data-act="chart-full-close"]').click();
    const picked = await page.locator('#wl2Body .wl2-row').first().getAttribute('data-wl-row');
    await page.locator('#wl2Body .wl2-row').first().click();
    assert.ok((await page.locator('#wl2Mini').textContent()).includes(picked), 'the floating bar takes the row just tapped');
    assert.doesNotMatch(await page.locator('.wl2-sheet').innerText(), /tradingview/i, 'no TradingView in the instrument sheet');
    assert.equal(await page.locator('.wl2-sheet [data-wl-act="close"]').count(), 1, 'the menu has its close button');
    await page.locator('.wl2-sheet [data-wl-act="details"]').click();
    await page.waitForTimeout(300);
    assert.doesNotMatch(await page.content(), /tradingview/i, 'no TradingView anywhere on the page');
    await page.keyboard.press('Escape');
    assert.deepEqual(tvRequests, [], 'nothing asks TradingView or tv-map.json');
  }
  if (!live) await require('./chart_head_change_checks.cjs')(browser);
  if (!live) await require('./quotes_waking_checks.cjs')(browser);
  if (!live) await require('./footer_tap_checks.cjs')(browser);
  if (!live) await require('./yearly_chart_checks.cjs')(browser);
  if (!live) await require('./new_listing_checks.cjs')(browser);
  if (!live) await require('./grid_shade_checks.cjs')(browser);
  if (!live) await require('./live_last_bar_checks.cjs')(browser);
  if (!live) await require('./fifteen_minute_checks.cjs')(browser);
  if (!live) await require('./short_chart_checks.cjs')(browser);
  if (!live) await require('./overlay_stays_checks.cjs')(browser);
  if (!live) await require('./sector_paths_checks.cjs')(browser);
  if (!live) await require('./market_lists_checks.cjs')(browser);
  if (!live) await require('./minute_alerts_checks.cjs')(browser);
  await require('./crypto_short_chart_checks.cjs')(browser, live);
  if (!live) await require('./tf_minutes_menu_checks.cjs')(browser);
  if (!live) await require('./watchlist_recovery_checks.cjs')(browser);
  if (!live) await require('./dollar_index_checks.cjs')(browser);
  if (!live) await require('./back_scroll_checks.cjs')(browser);
  if (!live) await require('./resume_place_checks.cjs')(browser);
  if (!live) await require('./chart_early_open_checks.cjs')(browser);
  if (!live) await require('./grid_live_bar_checks.cjs')(browser);
  if (!live) await require('./monthly_forming_checks.cjs')(browser);
  console.log('PASS: mobile 3H/Daily/Monthly charts (2H hidden) (no 4H), removed 30m, 3H alerts, compact drawing toolbar, refresh and chart-cache invalidation');
  await browser.close();
})().catch(async e => { console.error(e); if(debugPage&&!debugPage.isClosed()){console.log('SMOKE_FAILURE='+(await debugPage.screenshot({type:'jpeg',quality:55})).toString('base64'));console.log('TOOLBAR_BOXES',await debugPage.locator('#chartFull .reel-toolbar, #chartFull .reel-props-main, #chartFull [data-act=draw-more]').evaluateAll(es=>es.map(e=>({class:e.className,rect:e.getBoundingClientRect().toJSON(),scroll:e.scrollWidth,width:e.clientWidth}))));} process.exit(1); });
