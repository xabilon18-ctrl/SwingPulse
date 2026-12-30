// page.clock.fastForward(ms), made sure of: Playwright 1.56.1 drops about one
// jump in fifty on a busy page (measured 2026-12-30: 16 of 756), and the check
// then waits for a minute that never passed. Jumps again when the page's clock
// has not moved; fails if it still has not.
module.exports = async function clockJump(page, ms) {
  const ahead = async () => await page.evaluate(() => Date.now()) - Date.now();
  const from = await ahead();
  for (let go = 0; go < 5; go++) {
    await page.clock.fastForward(ms);
    if (await ahead() - from > ms / 2) return;
  }
  throw new Error('the page clock did not move by ' + ms + ' ms');
};
