/* Per-user chart choices, independent by market group and timeframe. */
(function (root) {
  'use strict';
  // T = one part per four-year US administration term (2025, 2029, ...);
  // T2 = half a term, two years (2025, 2027, 2029, ...; user, 2026-10-28:
  // "add 1/2 a term under time grid"). Y10/Y20 = ten and twenty years (user,
  // 2026-10-28: "Add 5 and 10 time grids for months only", then "Replace the
  // monthy time grid 5y for Mothly with 20y", then "apply 10y time grid on
  // weekly"): 10Y and 20Y on Monthly, and the only grids on Yearly (app.js;
  // Weekly's chart was removed 2026-11-16). Y40/Y80/Y160 = forty, eighty and
  // a hundred and sixty years, Yearly only (user, 2026-11-29: "Add 20, 80 and
  // 160 ... For yearly"; 20 was there). A Yearly 50/100 choice saved on
  // 2026-11-23/24 is no longer valid and reads as the default, 10Y.
  // M9 = nine months (user, 2026-12-16: "add 9 months ... divided into 3",
  // asked: counted from January 2000, on 3H, Daily and Monthly; 6H since 2026-12-26): a line every
  // nine months from Jan 2000 (Jan 2000, Oct 2000, Jul 2001, Apr 2002, Jan
  // 2003, ...). Its thirds switch, like the quarter's, adds light lines at
  // months 3 and 6 of each block.
  // `label` is the button text.
  // DY / WK = a day and a week, 15m only (user, 2026-12-22: "one block is
  // daily ... divide it into four ... also have a weekly, where we divide by
  // five"). Each grid's split (15m's month too) is ON
  // unless switched off, on its own switch: the row's `splitsOff` lists the
  // grids whose parts are hidden.
  // T8 = two terms, eight years (2009, 2017, 2025, 2033; user, 2026-12-27, for
  // the 3-day chart: "a term, two terms, 10 years, 20 and 40").
  const choices = [{ code: 'DY', name: 'Day', parts: 365, label: 'Day', split: 4 }, { code: 'WK', name: 'Week', parts: 52, label: 'Week', split: 5 }, { code: 'M', name: 'Month', parts: 12 }, { code: 'Q', name: 'Quarter', parts: 4 }, { code: 'H', name: 'Half-year', parts: 2 }, { code: 'M9', name: 'Nine months', parts: 4 / 3, label: '9M' }, { code: 'Y', name: 'Year', parts: 1 }, { code: 'T2', name: 'Half term', parts: 0.5, label: '½T' }, { code: 'T', name: 'Term', parts: 0.25 }, { code: 'T8', name: 'Two terms', parts: 0.125, label: '2T' }, { code: 'Y10', name: 'Ten years', parts: 0.1, label: '10Y' }, { code: 'Y20', name: 'Twenty years', parts: 0.05, label: '20Y' }, { code: 'Y40', name: 'Forty years', parts: 0.025, label: '40Y' }, { code: 'Y80', name: 'Eighty years', parts: 0.0125, label: '80Y' }, { code: 'Y160', name: 'A hundred and sixty years', parts: 0.00625, label: '160Y' }];
  // Monthly is divided by administration term, every line equal (user,
  // 2026-10-19: "divided by administration and not by year. All must be
  // equal").
  // Yearly opens on ten-year lines (user, 2026-11-24: "10 and 20 only").
  const defaults = { '15m': 'DY', '10m': 'M', '30m': 'M', '1H': 'M', '2H': 'M', '3H': 'M', '6H': 'M', '3D': 'T', M: 'T', Y: 'Y10' };
  // Index groups (user, 2026-12-19: changing an EU index's grid or shading
  // must not touch the other indices): each reads the 'indices' choice until
  // it is set, so nothing moved on the split (fromIndices).
  const scopes = { other: 'grids', stocks: 'stockGrids', indices: 'indexGrids',
    energy: 'energyGrids', commodities: 'commodityGrids', crypto: 'cryptoGrids', currency: 'currencyGrids',
    usIndices: 'usIndexGrids', euIndices: 'euIndexGrids', asiaIndices: 'asiaIndexGrids', ccyIndices: 'ccyIndexGrids',
    sectorIndices: 'sectorIndexGrids', themeIndices: 'themeIndexGrids', caIndices: 'caIndexGrids', africaIndices: 'africaIndexGrids' };
  const fromIndices = new Set(['usIndices', 'euIndices', 'asiaIndices', 'ccyIndices', 'sectorIndices', 'themeIndices', 'caIndices', 'africaIndices']);
  // Split out of 'other' (user, 2026-10-21: "Fx, crypto, commodities, stocks
  // and brent as energy"); rates stay in 'other'. Until a market is set it
  // reads the 'other' choice, so nothing moved on the split.
  const fromOther = new Set(['energy', 'commodities', 'crypto', 'currency']);
  const valid = code => choices.some(c => c.code === code);
  // The long grids are split on 3D alone (app.js reelGridDivision).
  const SPLIT_GRIDS = ['DY', 'WK', 'M', 'T', 'T8', 'Y10', 'Y20', 'Y40'];
  // `split: false` was one switch for all, live for an hour on 2026-12-22: it
  // hides the parts of the grid it was saved with.
  const splitsOff = row => SPLIT_GRIDS.filter(code => (Array.isArray(row?.splitsOff) && row.splitsOff.includes(code))
    || (row?.split === false && row.division === code));
  function cleanRows(value) {
    const grids = {};
    for (const [tf, row] of Object.entries(value || {})) {
      if (!/^(?:\d+[mHDW]|D|W|M|Y)$/.test(tf) || !row || !valid(row.division)) continue;
      if (!Number.isFinite(row.modifiedAt) || row.modifiedAt < 0) continue;
      grids[tf] = { division: row.division, modifiedAt: row.modifiedAt };
      // Quarter thirds (user, 2026-11-02: "just a switch to turn on and off in
      // the quarter time grid"): two light lines splitting each quarter into
      // three equal parts. Kept on the row so it syncs and merges with it.
      // The same switch splits a nine-month block into its three-month parts
      // a half-year into its two-month parts and a year into its four-month
      // parts (2026-12-16).
      if (row.thirds === true) grids[tf].thirds = true;
      // Term fourths (user, 2026-11-04: "Just like we have a split for a
      // quarter by 3. Create one for daily by 4", then "Each term into 4"):
      // three light lines splitting each four-year term into its years.
      if (row.fourths === true) grids[tf].fourths = true;
      const off = splitsOff(row);
      if (off.length) grids[tf].splitsOff = off;
    }
    return grids;
  }
  function clean(value) {
    return { version: 2, ...Object.fromEntries(Object.values(scopes).map(field => [field, cleanRows(value?.[field])])) };
  }
  function migrate(value) {
    const result = clean(value);
    if (value?.version !== 2) {
      // Keep the old appearance on upgrade, then stop the groups following
      // one another. Untimed copies cannot replace a newer stock/index edit.
      for (const field of ['stockGrids', 'indexGrids']) for (const [tf, row] of Object.entries(result.grids)) {
        if (!result[field][tf]) result[field][tf] = { division: row.division, modifiedAt: 0 };
      }
    }
    return result;
  }
  function merge(left, right) {
    const result = clean(left), incoming = clean(right);
    for (const field of Object.values(scopes)) for (const [tf, row] of Object.entries(incoming[field])) {
      const local = result[field][tf];
      // Legacy device choices have no edit time. Prefer the synced copy on a
      // tie so old browser-only choices converge without replacing real edits.
      if (!local || row.modifiedAt > local.modifiedAt || row.modifiedAt === 0 && local.modifiedAt === 0) result[field][tf] = row;
    }
    return result;
  }
  function create({ storage, key, legacyKey = 'swingpulse-grid-divisions', now = Date.now, onChange = () => {} }) {
    let state;
    function reload() {
      try { state = migrate(JSON.parse(storage.getItem(key()) || 'null')); } catch (_) { state = clean(null); }
      if (!Object.keys(state.grids).length && storage.getItem(key()) == null) {
        let legacy = {}; try { legacy = JSON.parse(storage.getItem(legacyKey) || '{}') || {}; } catch (_) {}
        for (const [tf, division] of Object.entries(legacy)) if (valid(division)) state.grids[tf] = { division, modifiedAt: 0 };
        state = migrate({ version: 1, grids: state.grids });
      }
      save();
    }
    function save() { try { storage.setItem(key(), JSON.stringify(state)); } catch (_) {} }
    function snapshot() { return clean(state); }
    // The row a market reads: its own, else (split-out markets) the 'other' one.
    function effective(tf, scope) {
      return state[scopes[scope] || 'grids'][tf] || (fromOther.has(scope) && state.grids[tf])
        || (fromIndices.has(scope) && effective(tf, 'indices')) || null;
    }
    function division(tf, scope = 'other') {
      const code = effective(tf, scope)?.division || defaults[tf] || 'Y';
      return choices.find(c => c.code === code);
    }
    function thirds(tf, scope = 'other') { return effective(tf, scope)?.thirds === true; }
    function fourths(tf, scope = 'other') { return effective(tf, scope)?.fourths === true; }
    // Are the parts of `code` (the grid in use unless named) shown?
    function split(tf, scope = 'other', code = division(tf, scope).code) { return !splitsOff(effective(tf, scope)).includes(code); }
    function set(tf, code, scope = 'other') {
      if (!valid(code) || !Object.hasOwn(scopes, scope) || !/^(?:\d+[mHDW]|D|W|M|Y)$/.test(tf)) return false;
      const rows = state[scopes[scope]], old = rows[tf], keepThirds = thirds(tf, scope), keepFourths = fourths(tf, scope), keepOff = splitsOff(effective(tf, scope));
      if (old && old.division === code) return true;
      // The split switches survive a division change, so Q and T come back as they were left.
      rows[tf] = { division: code, modifiedAt: Math.max(now(), (old?.modifiedAt || 0) + 1) };
      if (keepThirds) rows[tf].thirds = true;
      if (keepFourths) rows[tf].fourths = true;
      if (keepOff.length) rows[tf].splitsOff = keepOff;
      save(); onChange(); return true;
    }
    // One switch flag on a grid row: 'thirds' (Q), 'fourths' (T) or 'split' (the parts of the DY, WK or M in use).
    function setSplit(key, tf, on, scope = 'other') {
      if (!Object.hasOwn(scopes, scope) || !/^(?:\d+[mHDW]|D|W|M|Y)$/.test(tf)) return false;
      on = !!on;
      const current = division(tf, scope).code, wasOff = splitsOff(effective(tf, scope));
      const now_ = { thirds: thirds(tf, scope), fourths: fourths(tf, scope), split: split(tf, scope) };
      if (now_[key] === on) return true;
      const rows = state[scopes[scope]], old = rows[tf];
      rows[tf] = { division: division(tf, scope).code, modifiedAt: Math.max(now(), (old?.modifiedAt || 0) + 1) };
      const next = { ...now_, [key]: on };
      if (next.thirds) rows[tf].thirds = true;
      if (next.fourths) rows[tf].fourths = true;
      const off = SPLIT_GRIDS.filter(code => code === current ? !next.split : wasOff.includes(code));
      if (off.length) rows[tf].splitsOff = off;
      save(); onChange(); return true;
    }
    // Start `to` as a copy of `from`: every market's grid and split switches,
    // except where `to` already has its own. The two are apart from then on.
    function copyTf(from, to) {
      let n = 0;
      for (const field of Object.values(scopes)) {
        const row = state[field][from];
        if (!row || state[field][to]) continue;
        state[field][to] = { ...cleanRows({ [to]: row })[to], modifiedAt: now() }; n++;
      }
      if (n) { save(); onChange(); }
      return n;
    }
    const setThirds = (tf, on, scope) => setSplit('thirds', tf, on, scope);
    const setFourths = (tf, on, scope) => setSplit('fourths', tf, on, scope);
    const setPartSplit = (tf, on, scope) => setSplit('split', tf, on, scope);
    function mergeRemote(remote) {
      const next = merge(state, remote), changed = JSON.stringify(next) !== JSON.stringify(state);
      if (changed) { state = next; save(); }
      return changed;
    }
    function pending(remote) {
      const other = clean(remote);
      return Object.values(scopes).some(field => Object.entries(state[field]).some(([tf, row]) => !other[field][tf] || row.modifiedAt > other[field][tf].modifiedAt));
    }
    function previewRestore(value) {
      const next = snapshot(), backup = migrate(value);
      for (const field of Object.values(scopes)) for (const [tf, row] of Object.entries(backup[field])) next[field][tf] = { ...row, modifiedAt: Math.max(now(), (next[field][tf]?.modifiedAt || 0) + 1) };
      return next;
    }
    function restore(value) { state = previewRestore(value); save(); onChange(); }
    reload();
    return { reload, snapshot, division, thirds, fourths, split, set, setThirds, setFourths, setPartSplit, copyTf, mergeRemote, pending, restore, previewRestore };
  }
  const api = Object.freeze({ choices, defaults, scopes, fromOther, fromIndices, clean, migrate, merge, create });
  (root.SwingPulseModules ||= {}).chartPreferences = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
