// The chart opened from Longest trend / Most trends goes to that trend (user,
// 2026-12-30: "jump to where the trend started ... show me where the trend
// started"). Daily, start and end marked, Today puts it back, every other way in
// opens as before, nothing is saved. Run from watchlist_cards_checks.cjs.
const assert = require('node:assert/strict');

module.exports = async open => {
  const seg = (direction, start, end, days) => ({ direction, start, end, days, pct_move: 1 });
  const trends = {
    TEST: [seg('UPTREND', '2026-08-03', '2026-12-29', 149), seg('DOWNTREND', '2025-12-01', '2026-08-02', 245)],
    TEST2: [seg('UPTREND', '2025-11-05', '2026-12-29', 420), seg('DOWNTREND', '2024-04-24', '2025-11-04', 560)],
    TEST3: [seg('UPTREND', '2025-01-06', '2026-12-29', 723)],
  };
  for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 900 }]) {
    const phone = viewport.width < 500, { context, p, errors } = await open({ viewport }, ['TEST', 'TEST2', 'TEST3', 'TEST4']);
    const asked = [];
    p.on('request', r => { const m = /\/ma500\/(.*)/.exec(r.url()); if (m) asked.push(m[1]); });
    await p.route('**/ma500/trends.json*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(trends) }));
    await p.evaluate(() => { localStorage.setItem('swingpulse-chart-tf', '3H'); });
    await p.reload({ waitUntil: 'networkidle' });
    if (await p.locator('.up-skip').isVisible().catch(() => false)) await p.locator('.up-skip').click();
    const sort = async k => {
      if (await p.locator('#wl2MenuFilter').isHidden()) await p.locator('#wl2DdFilter').click();
      await p.locator('#wl2MenuFilter [data-wl-mode="sort"]').click();
      await p.locator(`#wl2MenuFilter [data-wl-sort="${k}"]`).click();
      await p.locator('#wl2MenuFilter [data-wl-done]').click();
    };
    const pick = async n => {
      await p.locator(`#pane-watchlist [data-wl-row="${n}"]`).first().click();
      if (phone) await p.locator('.wl2-sheet [data-wl-act="chart"]').click();
      await up(n);
    };
    const up = n => p.waitForFunction(n => { const e = document.getElementById('chartFull'), x = e?.querySelector('.reel-chart')?._reelCtx; return e?.dataset.name === n && x?.name === n; }, n, { timeout: 15000 });
    const view = () => p.evaluate(() => {
      const e = document.getElementById('chartFull'), x = e.querySelector('.reel-chart')._reelCtx, r = e.querySelector('.cf-trend');
      return { from: x.b.t[0], to: x.b.t.at(-1), last: x.bundle.t.at(-1), marks: e.querySelectorAll('.reel-trend line').length,
        x: [...e.querySelectorAll('.reel-trend line')].map(l => (+l.getAttribute('x1') - x.L.x0) / (x.L.x1 - x.L.x0)), row: r && !r.hidden ? r.innerText.replace(/\s+/g, ' ') : '' };
    });
    await sort('tlong');
    await pick('TEST2');
    let v = await view();
    assert.ok(v.from < '2024-04-24' && v.from > '2024-01-15' && v.to > '2025-11-04' && v.to < '2026-02-15', 'the window is the trend with a little room: ' + JSON.stringify(v));
    assert.equal(v.marks, 2);
    assert.ok(v.x[0] > 0.02 && v.x[0] < 0.2 && v.x[1] > 0.75 && v.x[1] < 0.98, 'start at the left, end at the right: ' + v.x);
    assert.match(v.row, /▼ 560d 24 Apr 2024 – 4 Nov 2025 Today/);
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/jump-${viewport.width}.png` });
    // Today: the chart as it always opens, and it stays there.
    await p.locator('#chartFull [data-act="trend-today"]').click();
    v = await view();
    assert.ok(v.to === v.last && !v.marks && !v.row, 'Today is the normal chart: ' + JSON.stringify(v));
    const normal = v.from;
    // The next one along the list opens at its own trend; a running one has no end.
    await p.locator('#chartFull [data-act="chart-full-step"][data-dir="-1"]').click();
    await up('TEST3');
    v = await view();
    assert.ok(v.from < '2025-01-06' && v.from > '2024-10-01' && v.to === v.last && v.marks === 1, JSON.stringify(v));
    assert.match(v.row, /▲ 723d 6 Jan 2025 – still running/);
    // Another timeframe is that timeframe's normal chart.
    await p.evaluate(() => window.SP.setTimeframe('3H'));
    await p.waitForFunction(() => { const e = document.getElementById('chartFull'); return e?.querySelector('.reel-chart')?._reelCtx && (!e.querySelector('.cf-trend') || e.querySelector('.cf-trend').hidden) && !e.querySelector('.reel-trend'); }, null, { timeout: 15000 });
    // The chart timeframe of the reader is not changed by the jump.
    if (phone) await p.locator('#chartFull [data-act="chart-full-close"]').click();
    await sort('name');
    await pick('TEST2');
    v = await view();
    assert.ok(!v.marks && !v.row && v.to === v.last, 'any other sort opens as before: ' + JSON.stringify(v));
    await p.evaluate(() => window.SP.setTimeframe('D'));
    await p.waitForFunction(() => /^\d{4}-\d\d-\d\d$/.test(document.querySelector('#chartFull .reel-chart')?._reelCtx?.b.t[0] || ''), null, { timeout: 15000 });
    v = await view();
    assert.ok(v.from === normal && !v.marks, 'Daily opens on its usual window: ' + JSON.stringify([normal, v]));
    assert.ok(!(await p.evaluate(() => Object.keys(localStorage).some(k => /view/i.test(k) && /TEST/.test(localStorage.getItem(k))))), 'no view was saved');
    assert.equal(asked.filter(a => /^chart\/D\//.test(a)).length <= 2, true, 'the Daily file only: ' + asked.filter(a => /^chart\//.test(a)));
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('PASS: a chart opened from the trend sorts goes to its longest trend, marked, and Today puts it back');
};
