/* Merge independent charts and grid choices without erasing another device. */
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const safeKey = k => !['__proto__', 'constructor', 'prototype'].includes(k);
const stamp = v => Number.isFinite(v) && v >= 0 ? v : 0;
function grids(value, field) {
  const out = {};
  for (const [tf, row] of Object.entries(object(value?.[field]) ? value[field] : {})) {
    if (!/^(?:\d+[mHDW]|D|W|M|Y)$/.test(tf) || !object(row) || !['DY', 'WK', 'M', 'Q', 'H', 'M9', 'Y', 'T2', 'T', 'Y10', 'Y20', 'Y40', 'Y50', 'Y80', 'Y100', 'Y160'].includes(row.division)) continue;
    if (!Number.isFinite(row.modifiedAt) || row.modifiedAt < 0) continue;
    out[tf] = { division: row.division, modifiedAt: row.modifiedAt };
    if (row.thirds === true) out[tf].thirds = true;  // Q (2026-11-02), H, Y or 9M (2026-12-16) grid split into thirds
    if (row.fourths === true) out[tf].fourths = true;  // T grid split into its four years (2026-11-04)
    // Day, Week and Month grids whose parts are switched off, each on its own
    // (2026-12-22). `split: false` was one switch for all, live for an hour.
    const off = ['DY', 'WK', 'M'].filter(code => (Array.isArray(row.splitsOff) && row.splitsOff.includes(code)) || (row.split === false && row.division === code));
    if (off.length) out[tf].splitsOff = off;
  }
  return out;
}
// Notes merge note by note on their own timestamps (notesMod), like drawings.
// A note whose stamp is set but whose text is absent is a deletion tombstone.
// A save from an app that predates notesMod (a phone still on cached app.js)
// keeps the old whole-list rule for unstamped notes only: when newer, its copy
// wins, absences included. It can never erase a stamped note. A current app
// changes only what it stamped: an unstamped note it does not carry is one it
// has not loaded yet, not one it deleted.
export function mergeNotes(previous, incoming) {
  const notes = { ...(object(previous.notes) ? previous.notes : {}) };
  const mods = { ...(object(previous.notesMod) ? previous.notesMod : {}) };
  if (!object(incoming.notes)) return { notes, notesMod: mods };
  const legacy = !object(incoming.notesMod);
  const nextMods = legacy ? {} : incoming.notesMod;
  const legacyWins = legacy && stamp(incoming.lastModified) > stamp(previous.lastModified);
  const names = new Set(Object.keys(nextMods));
  if (legacyWins) {
    for (const name of Object.keys(incoming.notes)) names.add(name);
    for (const name of Object.keys(notes)) names.add(name);
  }
  for (const name of names) {
    if (!name || !safeKey(name)) continue;
    const oldAt = stamp(mods[name]), nextAt = stamp(nextMods[name]);
    const take = nextAt > oldAt || (legacyWins && !oldAt);
    if (!take) continue;
    const text = incoming.notes[name];
    if (typeof text === 'string' && text) notes[name] = text;
    else delete notes[name];
    if (nextAt) mods[name] = nextAt;
  }
  return { notes, notesMod: mods };
}
// Saved chart views ("name|tf") merge view by view on viewsMod, like notes.
// A stamp with no view is a forget. A save without viewsMod (an app before
// v553 never sent views) leaves the stored views alone.
export function mergeViews(previous, incoming) {
  const views = { ...(object(previous.views) ? previous.views : {}) };
  const mods = { ...(object(previous.viewsMod) ? previous.viewsMod : {}) };
  if (!object(incoming.viewsMod)) return { views, viewsMod: mods };
  const nextViews = object(incoming.views) ? incoming.views : {};
  for (const [key, at] of Object.entries(incoming.viewsMod)) {
    if (!safeKey(key) || !/^.+\|(?:\d+[mHDW]|D|W|M|Y)$/.test(key)) continue;
    const nextAt = stamp(at);
    if (!(nextAt > stamp(mods[key]))) continue;
    const view = nextViews[key];
    if (object(view)) views[key] = view; else delete views[key];
    mods[key] = nextAt;
  }
  return { views, viewsMod: mods };
}
// Overlay MA settings (2026-11-16). `htf[tf] = {on, at}`: each chart
// timeframe's D/W/M switches, newest row wins on its own (unstamped on both
// sides: the stored row stays). The rest (set, maW, proj, ma) is one record
// that the newer `at` wins whole. A save without overlayPrefs (an app before
// v641) keeps what is stored. `shade` and `rib` (2026-12-29: the shade on every
// other gap and on the trend MAs) are rows like `htf`, `{v, at}`.
const shadeOf = {
  shade: v => ({ on: v.on === true, lvl: +v.lvl || 0, color: String(v.color || '').slice(0, 9), flip: v.flip === true,
    flipBy: Object.fromEntries(Object.entries(object(v.flipBy) ? v.flipBy : {}).filter(([k]) => safeKey(k) && /^\w{1,20}$/.test(k)).slice(0, 30).map(([k, on]) => [k, on === true])) }),
  rib: v => ({ on: v.on === true, lvl: +v.lvl || 0 }),
};
// Set before they synced (no stamp on either side): one that is on wins over one
// that is off, else the stored one stays; a market swapped on either is kept.
export function mergeShade(had, next) {
  if (!had || next.at !== had.at) return !had || next.at > had.at ? next : had;
  if (had.at) return had;
  const [win, lose] = next.v.on && !had.v.on ? [next, had] : [had, next];
  return win.v.flipBy ? { at: 0, v: { ...win.v, flipBy: { ...lose.v.flipBy, ...win.v.flipBy } } } : win;
}
export function mergeOverlay(previous, incoming) {
  const prev = object(previous) ? previous : {}, next = object(incoming) ? incoming : {};
  const out = {};
  const recordOf = o => { const { htf, shade, rib, ...rest } = o; return rest; };
  if (stamp(next.at) > 0 && stamp(next.at) >= stamp(prev.at)) Object.assign(out, recordOf(next));
  else if (stamp(prev.at) > 0) Object.assign(out, recordOf(prev));
  const rows = {};
  for (const src of [prev.htf, next.htf]) for (const [tf, row] of Object.entries(object(src) ? src : {})) {
    if (!safeKey(tf) || !/^(?:\d+[mHDW]|D|W|M|Y)$/.test(tf) || !object(row) || !object(row.on)) continue;
    const clean = { on: Object.fromEntries(['D', 'W', 'M'].map(t => [t, row.on[t] === true])), at: stamp(row.at) };
    if (!rows[tf] || clean.at > rows[tf].at) rows[tf] = clean;
  }
  if (Object.keys(rows).length) out.htf = rows;
  for (const [kind, clean] of Object.entries(shadeOf)) {
    const kept = {};
    for (const src of [prev[kind], next[kind]]) for (const [tf, row] of Object.entries(object(src) ? src : {})) {
      if (!/^(?:\d+[mHDW]|D|W|M|Y)$/.test(tf) || !object(row) || !object(row.v)) continue;
      kept[tf] = mergeShade(kept[tf], { v: clean(row.v), at: stamp(row.at) });
    }
    if (Object.keys(kept).length) out[kind] = kept;
  }
  return Object.keys(out).length ? out : null;
}
// Charts the user deleted with everything drawn on them (2026-12-27: "they must
// go"). Dropped from every save, so a device on an old copy cannot bring them back.
const DELETED_DRAW_TFS = ['6H', '3D', '1m'];
export function mergeSavedWork(previous, incoming) {
  const merged = { ...previous, ...incoming };
  merged.chartPrefs = { version: 2 };
  // The markets split out of 'grids' on 2026-10-21 read it until set, so they
  // need no copy from a version-1 store.
  // The index groups (2026-12-19) read 'indexGrids' until set, likewise.
  for (const field of ['grids', 'stockGrids', 'indexGrids', 'energyGrids', 'commodityGrids', 'cryptoGrids', 'currencyGrids',
    'usIndexGrids', 'euIndexGrids', 'asiaIndexGrids', 'ccyIndexGrids', 'sectorIndexGrids', 'themeIndexGrids', 'caIndexGrids', 'africaIndexGrids']) {
    const localGrids = grids(previous.chartPrefs, field), remoteGrids = grids(incoming.chartPrefs, field);
    if ((field === 'stockGrids' || field === 'indexGrids') && previous.chartPrefs?.version !== 2) {
      for (const [tf, row] of Object.entries(grids(previous.chartPrefs, 'grids'))) {
        if (!localGrids[tf]) localGrids[tf] = { division: row.division, modifiedAt: 0 };
      }
    }
    for (const [tf, row] of Object.entries(remoteGrids)) if (!localGrids[tf] || row.modifiedAt > localGrids[tf].modifiedAt) localGrids[tf] = row;
    merged.chartPrefs[field] = localGrids;
  }
  const channels = JSON.parse(JSON.stringify(object(previous.channels) ? previous.channels : {}));
  const mods = { ...(object(previous.channelsMod) ? previous.channelsMod : {}) };
  const nextMods = object(incoming.channelsMod) ? incoming.channelsMod : {};
  const nextChannels = object(incoming.channels) ? incoming.channels : {};
  const names = new Set([...Object.keys(nextChannels), ...Object.keys(nextMods).map(k => k.slice(0, k.lastIndexOf('|')))]);
  for (const name of names) {
    if (!name || !safeKey(name)) continue;
    const next = object(nextChannels[name]) ? nextChannels[name] : {};
    const timeframes = new Set([...Object.keys(next), ...Object.keys(nextMods).filter(k => k.startsWith(name + '|')).map(k => k.slice(name.length + 1))]);
    for (const tf of timeframes) {
      if (!/^(?:\d+[mHDW]|D|W|M|Y)$/.test(tf)) continue;
      const key = name + '|' + tf, oldAt = stamp(mods[key]), nextAt = stamp(nextMods[key]);
      const list = next[tf];
      if (list != null && !Array.isArray(list)) continue;
      const take = nextAt > oldAt || !oldAt && !nextAt && Array.isArray(list) && (!channels[name]?.[tf] || stamp(incoming.lastModified) > stamp(previous.lastModified));
      if (!take) continue;
      // Explicit timestamped deletion is a tombstone, never a missing chart.
      if (!object(channels[name]) || channels[name].kind || channels[name].p1 != null) channels[name] = {};
      channels[name][tf] = list || [];
      mods[key] = nextAt;
    }
  }
  for (const name of Object.keys(channels)) {
    if (!object(channels[name])) continue;
    let dropped = false;
    for (const tf of DELETED_DRAW_TFS) if (tf in channels[name]) { delete channels[name][tf]; dropped = true; }
    if (dropped && !Object.keys(channels[name]).length) delete channels[name];
  }
  for (const k of Object.keys(mods)) if (DELETED_DRAW_TFS.includes(k.slice(k.lastIndexOf('|') + 1))) delete mods[k];
  merged.channels = channels; merged.channelsMod = mods;
  if (!object(incoming.watchlists) || stamp(previous.watchlists?.mod) > stamp(incoming.watchlists.mod)) merged.watchlists = previous.watchlists;
  Object.assign(merged, mergeNotes(previous, incoming));
  Object.assign(merged, mergeViews(previous, incoming));
  merged.overlayPrefs = mergeOverlay(previous.overlayPrefs, incoming.overlayPrefs);
  if (!merged.overlayPrefs) delete merged.overlayPrefs;
  merged.lastModified = Math.max(stamp(previous.lastModified), stamp(incoming.lastModified));
  return merged;
}
