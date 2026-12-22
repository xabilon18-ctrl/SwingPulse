/* Portable saved-work backups and recovery UI. Authentication is never exported. */
(function (root) {
  'use strict';
  const FORMAT = 'SwingPulseBackup', MAX_BYTES = 5 * 1024 * 1024;
  // STORAGE USED (user, 2026-12-19: "I would need to see that", on how much
  // room saving a chart frame across every instrument takes). Browsers give a
  // site about 5 MB of local storage, counted in characters (Safari 5 MB,
  // Chrome 5 M characters); Cloudflare KV holds one value up to 25 MiB.
  const DEVICE_LIMIT = 5 * 1024 * 1024, CLOUD_LIMIT = 25 * 1024 * 1024, NEAR_FULL = 0.8;
  // A sanity bound on nesting, not the size limit (MAX_BYTES). It was 100,000,
  // which 2,600 drawings and 800 KB of saved views reach (2026-12-22).
  const MAX_ENTRIES = 1000000;
  // How long a recovery copy holding a since-deleted watchlist is kept.
  const KEEP_LIST_MS = 7 * 24 * 3600 * 1000;
  // Watchlists in `from` that `now` no longer has (both { lists: [...] }).
  function missingLists(from, now) {
    const have = new Set((now?.lists || []).map(l => l.id));
    return (from?.lists || []).filter(l => !have.has(l.id));
  }
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  function validate(value) {
    if (!object(value) || value.format !== FORMAT || value.version !== 1 || !object(value.data)) throw new Error('Choose a SwingPulse backup file.');
    let entries = 0;
    function visit(v, depth) {
      if (depth > 18 || ++entries > MAX_ENTRIES) throw new Error('This backup is too large or complex.');
      if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('Invalid number in backup.');
      if (v && typeof v === 'object') for (const key of Object.keys(v)) {
        if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('Invalid field in backup.');
        visit(v[key], depth + 1);
      }
    }
    visit(value, 0);
    // A watchlist file (user, 2026-12-22: "create this watch list for me"):
    // `listsOnly`, no drawings or notes. It can only ever add lists; an app
    // from before this refuses it, so it can never restore as an empty store.
    const listsOnly = value.listsOnly === true;
    const d = listsOnly ? { channels: {}, notes: {}, watchlists: value.data.watchlists } : value.data;
    if (!object(d.channels) || !object(d.notes) || !object(d.watchlists) || !Array.isArray(d.watchlists.lists)) throw new Error('This backup is missing saved work.');
    for (const [name, timeframes] of Object.entries(d.channels)) {
      if (name.length > 120 || !object(timeframes)) throw new Error('Invalid drawing list.');
      for (const [tf, drawings] of Object.entries(timeframes)) {
        if (!/^(?:\d+[mHDW]|D|W|M|Y)$/.test(tf) || !Array.isArray(drawings) || drawings.length > 1000) throw new Error('Invalid drawing timeframe.');
        for (const drawing of drawings) {
          if (!object(drawing) || !['channel', 'trend', 'hline', 'vline', 'ladder', 'entry', 'circle', 'triangle', 'pos'].includes(drawing.kind || 'channel')) throw new Error('Invalid drawing.');
          for (const field of ['p', 'p1', 'p2', 'p3', 'p4', 'up', 'dn']) if (drawing[field] != null && !Number.isFinite(drawing[field])) throw new Error('Invalid drawing price.');
        }
      }
    }
    if (Object.values(d.notes).some(note => typeof note !== 'string' || note.length > 10000)) throw new Error('Invalid notes.');
    for (const list of d.watchlists.lists) if (!object(list) || typeof list.id !== 'string' || typeof list.name !== 'string' || !Array.isArray(list.items) || list.items.some(n => typeof n !== 'string')) throw new Error('Invalid watchlist.');
    if (d.views != null && !object(d.views)) throw new Error('Invalid saved views.');
    if (d.overlay != null && !object(d.overlay)) throw new Error('Invalid chart settings.');
    return JSON.parse(JSON.stringify({ format: FORMAT, version: 1, ...(listsOnly ? { listsOnly } : {}), user: typeof value.user === 'string' ? value.user : '', savedAt: value.savedAt || '', data: {
      channels: d.channels, channelsMod: object(d.channelsMod) ? d.channelsMod : {}, notes: d.notes,
      watchlists: d.watchlists, views: d.views || {}, grids: root.SwingPulseModules.chartPreferences.migrate(d.grids), overlay: d.overlay || {},
    } }));
  }
  // Characters each key and its value take in `storage` (a Storage, or any
  // object with length/key/getItem). `groups` is { label: [keys] }; what no
  // group names is reported as everything else. Never throws.
  function measure(storage, groups = {}) {
    const sizeOf = k => { try { const v = storage.getItem(k); return v == null ? 0 : k.length + v.length; } catch (_) { return 0; } };
    let used = 0;
    try { for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k != null) used += sizeOf(k); } } catch (_) {}
    const parts = [];
    let named = 0;
    for (const [label, keys] of Object.entries(groups)) {
      const size = [...new Set(keys)].reduce((n, k) => n + sizeOf(k), 0);
      named += size; parts.push({ label, size });
    }
    parts.sort((a, b) => b.size - a.size);
    parts.push({ label: 'Everything else', size: Math.max(0, used - named) });
    used = Math.max(used, named);
    return { used, limit: DEVICE_LIMIT, share: used / DEVICE_LIMIT, parts };
  }
  function formatSize(n) {
    if (n < 1024) return Math.round(n) + ' bytes';
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
    return (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 2 : 1) + ' MB';
  }
  // The three lines the Saved work panel shows. `synced` is { size, at } of
  // the last copy sent to or read from the sync server, or null.
  function storageLines(report, synced, signedIn) {
    const pct = Math.round(report.share * 100);
    let device = `This device: ${formatSize(report.used)} of about 5 MB used (${pct}%)`;
    if (report.share >= NEAR_FULL) device += '. Getting full: download a backup, then delete saved views or drawings you no longer need.';
    const parts = report.parts.filter(p => p.size > 0).map(p => `${p.label} ${formatSize(p.size)}`).join(' · ');
    let cloud;
    if (!signedIn) cloud = 'Synced copy on Cloudflare: sign in to sync.';
    else if (!synced || !synced.size) cloud = 'Synced copy on Cloudflare: not checked yet. Tap Sync now.';
    else {
      const at = synced.at ? ' (checked ' + new Date(synced.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ')' : '';
      cloud = `Synced copy on Cloudflare: ${formatSize(synced.size)} of 25 MB${at}`;
    }
    return { device, parts, cloud, full: report.share >= NEAR_FULL };
  }
  function parse(text) {
    if (typeof text !== 'string' || new TextEncoder().encode(text).length > MAX_BYTES) throw new Error('Backup files must be smaller than 5 MB.');
    let value; try { value = JSON.parse(text); } catch (_) { throw new Error('This file is not valid JSON.'); }
    return validate(value);
  }
  function summary(backup) {
    let drawings = 0, charts = 0;
    for (const per of Object.values(backup.data.channels)) for (const list of Object.values(per)) { drawings += list.length; if (list.length) charts++; }
    const grids = Object.values(root.SwingPulseModules.chartPreferences.scopes).reduce((n, field) => n + Object.keys(backup.data.grids[field] || {}).length, 0);
    return { drawings, charts, watchlists: backup.data.watchlists.lists.length, notes: Object.keys(backup.data.notes).length, grids };
  }
  function create({ storage, key, user, capture, restore, syncNow, previousCloud, syncStatus, requestSync, storageGroups, syncedSize, restoreLists }) {
    let panel, selected = null, backupAt = 0, lastFingerprint = '', rememberError = '';
    function backup() { return validate({ format: FORMAT, version: 1, user: user(), savedAt: new Date().toISOString(), data: capture() }); }
    function history() { try { const v = JSON.parse(storage.getItem(key()) || '[]'); return Array.isArray(v) ? v : []; } catch (_) { return []; } }
    // The copies to keep, newest first. The newest one still holding a
    // watchlist deleted in the last week takes the last place rather than
    // being pushed out by later saves (user, 2026-12-22, a list deleted by
    // mistake).
    function keepCopies(copies, n) {
      const out = copies.slice(0, n), lost = c => missingLists(c?.data?.watchlists, copies[0].data.watchlists).length > 0;
      if (n > 1 && !out.some(lost)) {
        const keeper = copies.slice(n).find(c => lost(c) && Date.now() - Date.parse(c.savedAt) < KEEP_LIST_MS);
        if (keeper) out[n - 1] = keeper;
      }
      return out;
    }
    function remember(force = false) {
      rememberError = '';
      try {
        const b = backup(), fingerprint = JSON.stringify(b.data);
        if (fingerprint === lastFingerprint) return true;
        if (!force && Date.now() - backupAt < 5 * 60000) return false;
        const copies = history();
        // The newest copy is already this (a page reopened with no change).
        if (copies.length && JSON.stringify(copies[0].data) === fingerprint) { lastFingerprint = fingerprint; return true; }
        copies.unshift(b);
        // Storage full (2026-12-19): keep fewer copies rather than none, the
        // newest first. Never at the cost of the work itself (app.js storeWork
        // trims these copies when a save of the work is refused).
        for (let n = Math.min(5, copies.length); n > 0; n--) {
          try { storage.setItem(key(), JSON.stringify(keepCopies(copies, n))); }
          catch (_) { continue; }
          lastFingerprint = fingerprint; backupAt = Date.now(); return true;
        }
        return false;
      } catch (e) { rememberError = e.message; return false; }
    }
    function download() {
      const b = backup(), blob = new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' });
      const link = document.createElement('a'), url = URL.createObjectURL(blob);
      link.href = url; link.download = `SwingPulse-${user() || 'guest'}-${new Date().toISOString().slice(0, 10)}.json`;
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
      remember(true); message('Backup downloaded. Keep it somewhere safe.');
    }
    function message(text) { if (panel) panel.querySelector('[data-work-message]').textContent = text; }
    function choose(value) {
      selected = validate(value);
      const counts = summary(selected), preview = panel.querySelector('[data-work-preview]');
      preview.hidden = false;
      const count = (n, name) => n + ' ' + name + (n === 1 ? '' : 's');
      preview.querySelector('[data-work-counts]').textContent = `${count(counts.drawings, 'drawing')} on ${count(counts.charts, 'chart')} · ${count(counts.watchlists, 'watchlist')} · ${count(counts.notes, 'note')} · ${count(counts.grids, 'grid choice')}`;
      preview.querySelector('[data-work-date]').textContent = 'Saved ' + (selected.savedAt ? new Date(selected.savedAt).toLocaleString() : 'time unavailable') + (selected.user ? ' · ' + selected.user : '');
      preview.querySelector('[data-work-restore]').textContent = 'Restore to ' + (user() || 'this device');
      // Bring back only the lists this copy has and the app no longer does.
      const missing = restoreLists ? missingLists(selected.data.watchlists, capture().watchlists) : [];
      const add = preview.querySelector('[data-work-lists]');
      add.hidden = !missing.length;
      add.textContent = 'Add back only: ' + missing.map(l => l.name).join(', ');
      preview.querySelector('[data-work-restore]').hidden = !!selected.listsOnly;
      if (selected.listsOnly) {
        preview.querySelector('[data-work-counts]').textContent = selected.data.watchlists.lists.map(l => `${l.name}: ${count(l.items.filter(x => !x.startsWith('§')).length, 'instrument')}`).join(' · ');
        message(missing.length ? 'A watchlist file. Adding it changes nothing else.' : 'You already have this watchlist.');
        return;
      }
      message('Review the backup below. Your current work will be backed up before restoring.');
    }
    async function addLists() {
      if (!selected) return;
      const missing = missingLists(selected.data.watchlists, capture().watchlists);
      if (!missing.length) return;
      restoreLists(JSON.parse(JSON.stringify(missing)));
      selected = null; panel.querySelector('[data-work-preview]').hidden = true;
      const done = 'Added back: ' + missing.map(l => l.name).join(', ') + '. Nothing else was changed.';
      message(done);
      try { await requestSync(); } catch (e) { message(done + ' ' + e.message); }
      paintStatus();
    }
    async function apply() {
      if (!selected || selected.listsOnly) return;
      const b = selected;
      if (!remember(true)) { message(rememberError ? 'Nothing was restored: your current work could not be copied first. ' + rememberError : 'Could not save a recovery copy. Download a backup and free browser storage before restoring.'); return; }
      try {
        await restore(b.data);
        selected = null; panel.querySelector('[data-work-preview]').hidden = true;
        message('Restored on this device. ' + (user() ? 'Syncing your drawings, watchlists and grid choices…' : 'Sign in to sync across devices.'));
        try { await requestSync(); } catch (e) { message('Restored on this device. ' + e.message); }
        paintHistory(); paintStatus();
      } catch (e) { message('Restore could not finish: ' + e.message); }
    }
    function paintStatus() {
      if (!panel) return;
      panel.querySelector('[data-work-status]').textContent = (user() ? user() + ' · ' : '') + syncStatus();
      panel.querySelector('[data-work-sync]').disabled = !user();
      panel.querySelector('[data-work-cloud]').disabled = !user();
      if (panel.open) paintStorage();
    }
    function paintStorage() {
      const groups = { ...(storageGroups ? storageGroups() : {}) };
      groups[`Recovery copies (${history().length})`] = [key()];
      // syncedSize() is null when this device has no sync password.
      const synced = syncedSize ? syncedSize() : null;
      const lines = storageLines(measure(storage, groups), synced, !!synced);
      const device = panel.querySelector('[data-work-storage]');
      device.textContent = lines.device; device.classList.toggle('full', lines.full);
      panel.querySelector('[data-work-storage-parts]').textContent = lines.parts;
      panel.querySelector('[data-work-storage-cloud]').textContent = lines.cloud;
    }
    function paintHistory() {
      const list = panel.querySelector('[data-work-history]'); list.replaceChildren();
      const copies = history();
      if (!copies.length) { list.textContent = 'Local recovery copies appear here as you work.'; return; }
      copies.forEach(b => {
        const button = document.createElement('button'); button.type = 'button';
        button.textContent = 'Preview copy · ' + new Date(b.savedAt).toLocaleString();
        button.addEventListener('click', () => { try { choose(b); } catch (e) { message(e.message); } });
        list.append(button);
      });
    }
    function open() {
      if (!panel) {
        panel = document.createElement('dialog'); panel.className = 'saved-work-panel';
        panel.setAttribute('aria-labelledby', 'savedWorkTitle');
        panel.innerHTML = `<header><h2 id="savedWorkTitle">Saved work</h2><button type="button" data-work-close aria-label="Close saved work">×</button></header>
          <p data-work-status></p><p class="work-explain">Drawings, watchlists and time-grid choices sync when you sign in. Backups also include notes, saved chart views and chart settings.</p>
          <div class="work-actions"><button type="button" data-work-sync>Sync now</button><button type="button" data-work-download>Download backup</button><button type="button" data-work-upload>Choose backup file</button><input type="file" accept=".json,application/json" data-work-file hidden></div>
          <p data-work-message role="status"></p>
          <section><h3>Storage used</h3><p data-work-storage></p><p class="work-explain" data-work-storage-parts></p><p class="work-explain" data-work-storage-cloud></p></section>
          <section data-work-preview hidden><h3>Backup preview</h3><p data-work-date></p><p data-work-counts></p><button type="button" data-work-lists hidden></button><button type="button" data-work-restore>Restore backup</button></section>
          <section><h3>Recovery copies</h3><div data-work-history></div><button type="button" data-work-cloud>Preview previous synced copy</button></section>`;
        document.body.append(panel);
        panel.querySelector('[data-work-close]').onclick = () => panel.close();
        panel.addEventListener('click', e => { if (e.target === panel) { const r = panel.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) panel.close(); } });
        panel.querySelector('[data-work-download]').onclick = () => { try { download(); } catch (e) { message(e.message); } };
        panel.querySelector('[data-work-upload]').onclick = () => panel.querySelector('[data-work-file]').click();
        panel.querySelector('[data-work-file]').onchange = async e => {
          const file = e.target.files[0]; e.target.value = '';
          if (!file) return;
          try { if (file.size > MAX_BYTES) throw new Error('Backup files must be smaller than 5 MB.'); choose(parse(await file.text())); }
          catch (err) { selected = null; panel.querySelector('[data-work-preview]').hidden = true; message(err.message); }
        };
        panel.querySelector('[data-work-restore]').onclick = apply;
        panel.querySelector('[data-work-lists]').onclick = addLists;
        panel.querySelector('[data-work-sync]').onclick = async () => { message('Syncing…'); try { await syncNow(); paintStatus(); message(syncStatus()); } catch (e) { message(e.message); } };
        panel.querySelector('[data-work-cloud]').onclick = async () => {
          message('Loading the previous synced copy…');
          try {
            const remote = await previousCloud();
            if (!remote || !remote.channels && !remote.watchlists && !remote.notes) throw new Error('No previous synced copy is available yet.');
            choose({ format: FORMAT, version: 1, user: user(), savedAt: remote.lastModified ? new Date(remote.lastModified).toISOString() : '', data: { channels: remote.channels || {}, channelsMod: remote.channelsMod || {}, notes: remote.notes || {}, watchlists: remote.watchlists || { lists: [], mod: 0 }, views: remote.views || capture().views || {}, grids: remote.chartPrefs || {}, overlay: remote.overlay || capture().overlay || {} } });
          } catch (e) { message(e.message); }
        };
      }
      selected = null; panel.querySelector('[data-work-preview]').hidden = true;
      remember(); paintStatus(); paintStorage(); paintHistory(); message(''); panel.showModal();
    }
    function reset() { backupAt = 0; lastFingerprint = ''; if (panel?.open) { panel.close(); selected = null; } }
    return { open, remember, backup, reset, updateStatus: paintStatus };
  }
  const api = Object.freeze({ FORMAT, MAX_BYTES, DEVICE_LIMIT, CLOUD_LIMIT, missingLists, validate, parse, summary, measure, formatSize, storageLines, create });
  (root.SwingPulseModules ||= {}).savedWork = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
