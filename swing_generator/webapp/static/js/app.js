/* ═══════════════════════════════════════════════════════════════════════════
   SwingPulse — Interactive Trading Dashboard
   ═══════════════════════════════════════════════════════════════════════════ */

(function () {
  'use strict';
  const modules = window.SwingPulseModules;
  const freshness = modules.freshness;
  const { daysBetween, fmtRvol, fmtPvo, fmtVol, wlFmtPrice, wlFmtPct,
          debounce, escText, formatPrice, formatGeneratedAt } = modules.format;

  // ── Failures are reported, never swallowed (2026-11-11) ────────────────
  // reportFailure logs with context; with `notice` it also tells the user,
  // once per kind per session. Failures to save the user's own work on this
  // device (storage full or blocked) always get a notice: silently losing a
  // drawing is worse than a message. Preference saves (tab, filter, panel
  // state) stay silent on purpose: losing one costs nothing.
  const _noticed = new Set();
  function spNotice(text) {
    let el = document.getElementById('spNotice');
    if (!el) {
      el = document.createElement('div');
      el.id = 'spNotice'; el.className = 'sp-notice'; el.setAttribute('role', 'status');
      el.addEventListener('click', () => el.classList.remove('show'));
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(spNotice._t);
    spNotice._t = setTimeout(() => el.classList.remove('show'), 7000);
  }
  function reportFailure(where, err, notice) {
    console.error(`[SwingPulse] ${where} failed:`, err);
    if (notice && !_noticed.has(where)) { _noticed.add(where); spNotice(notice); }
  }
  const SAVE_FAILED = 'This device could not save your last change (storage full or blocked).';
  // Save the user's own work to this device; tell them if it did not stick.
  // YOUR WORK SAVES FIRST (user, 2026-12-19: "build the fix so my work saves
  // first", after "could not save your last change" on every reopen). The
  // local recovery copies (sp-work-backups, up to five, each holding all the
  // saved views and drawings again) had filled the ~5 MB, so the work itself
  // was refused. A refused save now drops the oldest recovery copy and tries
  // again, until it fits or no copy is left. The synced copy and the server's
  // previous version stay as the other safety nets.
  function storeWork(key, value, what) {
    try { localStorage.setItem(key, value); return true; }
    catch (e) {
      if (storeWorkFreeRecovery(key, value)) return true;
      reportFailure('save ' + what, e, SAVE_FAILED); return false;
    }
  }
  function storeWorkFreeRecovery(key, value) {
    const bk = sk('sp-work-backups');
    if (key === bk) return false;
    let copies = [];
    try { copies = JSON.parse(localStorage.getItem(bk) || '[]'); } catch (_) { copies = []; }
    if (!Array.isArray(copies)) copies = [];
    while (copies.length) {
      copies.pop();   // newest first (saved-work.js remember), so this is the oldest
      try { if (copies.length) localStorage.setItem(bk, JSON.stringify(copies)); else localStorage.removeItem(bk); }
      catch (_) { continue; }
      try { localStorage.setItem(key, value); return true; } catch (_) { /* still full: drop another */ }
    }
    return false;
  }
  // Draw one section; on failure say so inside it instead of leaving it blank.
  function renderSection(what, fn, containerId) {
    try { return fn(); }
    catch (e) {
      reportFailure('draw ' + what, e);
      const el = containerId && document.getElementById(containerId);
      if (el) el.innerHTML = `<div class="sp-section-error">Couldn't draw ${escText(what)}. Pull down or tap refresh to try again.</div>`;
    }
  }

  // ── State ────────────────────────────────────────────────────────────
  let savedWork = null, workBackupTimer = 0;
  let syncPulled = false;   // this visit has taken in the other devices' work
  let syncLastSuccess = 0, syncPending = false, syncUnavailable = false;
  // Size of the synced copy, as last sent to or read from the sync Worker,
  // for the Saved work panel's Storage used line.
  let syncCopySize = { size: 0, at: 0 };
  let allData = [];
  // ONE DOLLAR INDEX (user, 2026-10-29: "Make the one with drawing the only
  // one"). USD_IDX, the app's equal-weight USD basket (currency_index.py), was
  // taken for USDX, ICE's dollar index, which holds the user's drawings. The
  // board leaves USD_IDX out, so the Watchlist, Charts, search and Alerts never
  // show it; it is still built and published, and still ranks USD in the
  // Market currency card (trend_channels.json `ccy`, built server side). USDX
  // ALSO shows in the Currency Index group, keeping its own (user: "should
  // appear in both"): All markets lists it under both headings, and the Ccy
  // Index class, the Charts class chip and search find it under either.
  // DELETED INSTRUMENTS (user, 2026-12-22: "delete these sector indices
  // completely ... also remove them from the list"). Gone from
  // Instruments.txt; hidden here until the next hourly run drops them from
  // the data, and taken out of every watchlist (wlPrune). Their drawings stay
  // in the saved work, unshown.
  const DELETED_INSTRUMENTS = ['ENERGY', 'MATERIALS', 'INDUSTRIALS', 'CONS_DISC', 'CONS_STAPLES', 'HEALTHCARE',
    'FINANCIALS', 'TECHNOLOGY', 'COMM_SERV', 'UTILITIES', 'REAL_ESTATE'];
  const HIDDEN_INSTRUMENTS = new Set(['USD_IDX', ...DELETED_INSTRUMENTS]);
  const ALSO_IN_GROUP = { USDX: ['Currency Index'] };
  const alsoInGroup = (d, g) => !!(d && (ALSO_IN_GROUP[d.instrument_name] || []).includes(g));
  let summaryData = {};
  let backtestData = null;   // { overall, by_signal, generated_at } from backtest.py
  // Radar payloads keyed by timeframe. Daily only since 2026-09-24, when the 3D
  // and Weekly radars went with those timeframes; the 10m chart has no radar
  // and the card says so rather than letting a daily reading pass for a 10m one.
  let sectorRadarByTf = { D: null };
  let activityByTf = { D: null, W: null, M: null };   // activity/<tf>.json (activity_feed.py)
  // Chart-shape lookalikes + families (shape_similarity.py). DESCRIPTIVE, not
  // predictive: it says which charts have moved alike, which is how the app can
  // warn that five "separate" buys are one bet. Never feeds confidence.
  let shapeSim = { neighbours: {}, families: [], family_of: {} };
  // Sector rotation wheel + market ranking + its paper record (rotation.py).
  let rotationData = null;
  let rotationPaper = null;
  // Watchlist tab: latest price + previous close per instrument (quotes.json).
  let quotesData = null;
  let leadersShowAll = false;
  const RADAR_TF_FOR = () => 'D';
  // Timeframes with no radar of their own — mirrors config.INTRADAY_PREFIXES.
  // The timeframe table (see TIMEFRAMES below). A page served without it was
  // not built by publish.build_ui or server.py: fail loudly, not on Daily only.
  const SP_TF_TABLE = window.SP_TIMEFRAMES;
  if (!Array.isArray(SP_TF_TABLE) || !SP_TF_TABLE.some(t => t.code === 'D')) {
    throw new Error('SwingPulse: timeframe table missing from index.html (window.SP_TIMEFRAMES)');
  }
  // 1m and 2m (5m and 10m are switched off in config.py): no published chart, their bars come from the cron Worker (reelLoadLive).
  const LIVE_ONLY_TFS = new Set(SP_TF_TABLE.filter(t => t.live).map(t => t.code));
  const INTRADAY_TFS = new Set(SP_TF_TABLE.filter(t => t.intraday).map(t => t.code));
  // The intraday signal timeframe: its B1/S1, setups, entries, alerts and
  // Watchlist reads (config.SIGNAL_TF_INTRADAY). 3H since 2026-12-16 (user:
  // "give the privileges of 2h to 3h signals and all"; 2H stays a chart);
  // 2H from 2026-12-12 (user: "hide 1h on the app ... And the signals move to
  // 2h"); 1H is still computed but not in the app's table.
  const SIGNAL_TF = SPTrendContext.SIGNAL_TF, SIGNAL_PREFIX = SPTrendContext.SIGNAL_PREFIX;
  // 30m added 2026-09-29; 1H back 09-27, 4H back 09-29
  let aiSet = new Set();     // instruments with AI exposure
  let aiFilterActive = false;
  // iPad always gets the laptop workspace (user, 2026-11-01: "make the iPad
  // always use the laptop view"), portrait included. iPadOS Safari reports
  // itself as a Mac, so multi-touch is what tells an iPad apart (Macs report
  // 0 touch points). The 700px floor keeps Slide Over and narrow Split View
  // (320-680px) on the phone layout, where the 260px+ list would leave the
  // chart almost no room; every full-screen iPad is 744px wide or more.
  // style.css's workspace block uses the same 700px floor.
  const isIPad = /iPad/.test(navigator.userAgent)
    || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  // A CHART IN ITS OWN WINDOW (user, 2026-12-26: "I should be able to open multiple
  // charts ... take it out and drag it to another screen ... just be like a chart, not
  // an app"): ?win=1&chart=GOLD&tf=D is the expanded chart with everything on it and
  // nothing else of the app. Its chart and timeframe live in its own address, never in
  // the saved settings, so no window moves another; the work itself is shared
  // (windowsMerge below).
  const CHART_WIN = new URLSearchParams(window.location.search).get('win') === '1';
  document.documentElement.classList.toggle('sp-chartwin', CHART_WIN);
  const desktopChartMedia = window.matchMedia(isIPad || CHART_WIN ? '(min-width: 700px)' : '(min-width: 1024px)');
  const desktopChart = { active: false, expanded: CHART_WIN, sideList: false, name: null, tf: null, frame: 0,
    split: '', hold: true, notifs: false };   // split: the tab whose list is the workspace's left card (desktopSplit...)
  // The tabs as a floating strip down the left side (user, 2026-12-26: "I like the
  // side idea"), wherever the screen is a laptop's or an iPad's. A phone turned
  // on its side is wide but short: it keeps what it had.
  const railMedia = window.matchMedia(isIPad ? '(min-width: 700px)' : '(min-width: 768px) and (min-height: 500px)');
  const railSync = () => document.documentElement.classList.toggle('sp-rail', railMedia.matches);
  railSync(); railMedia.addEventListener('change', railSync);
  // Tabs shown as list + chart + notifications on a laptop / iPad, and their pane.
  const DC_SPLIT = { watchlist: 'pane-watchlist', scanner: 'pane-scanner' };
  const wlOnScreen = () => currentTab === 'watchlist' || desktopChart.split === 'watchlist';
  const alOnScreen = () => currentTab === 'scanner' || desktopChart.split === 'scanner';
  // The list's own scroll: the page, or its card in the workspace.
  const wlScrollY = () => desktopChart.split ? document.getElementById(DC_SPLIT[desktopChart.split]).scrollTop : window.scrollY || 0;
  let chartFullName = null;      // the chart open full screen / in the workspace (declared early: doTabSwitch reads it at start-up)
  let currentTab = 'watchlist';   // first visit opens on the Watchlist; after that, where you left off (resumePlace)
  let activeHmLegendFilter = ''; // legend click hard-filter: 'buy','sell','neutral','watch'
  // Gainers / losers sort on Charts and Watchlist (2026-10-27, user: "an option
  // to sort by price percentage movement"), over one of the same periods (Quarter since 2026-12-30).
  // A market with no figure for the period sorts last either way.
  const MOVE_SORT_PERIODS = [['1d', '1D'], ['1w', '1W'], ['1m', '1M'], ['3m', 'Quarter'], ['1y', '1Y']];
  const moveLbl = p => (MOVE_SORT_PERIODS.find(([k]) => k === p) || [, '1D'])[1];
  function movePctOf(item, period) {
    const v = parseFloat(item && item['pct_' + (period || '1d')]);
    return isNaN(v) ? null : v;
  }
  // The LIVE move over a period: the latest price against the close 5/21/63/252
  // sessions before its session (quotes.json `r`, chart_feed._quote_one) — the
  // pipeline's bar counts, ending now instead of at the last closed bar. 1D is
  // the quote's own change on the previous close. Without a quote or reference,
  // the closed-bar figure.
  const MOVE_REF_IDX = { '1w': 0, '1m': 1, '1y': 2, '3m': 3 };
  function liveMovePct(item, period) {
    const x = item && wlQuote(item.instrument_name);
    if (!period || period === '1d') return x && x.pct != null ? x.pct : movePctOf(item, '1d');
    const ref = x && x.refs && x.refs[MOVE_REF_IDX[period]];
    return ref ? (x.p / ref - 1) * 100 : movePctOf(item, period);
  }
  function sortByMove(rows, dir, pctOf) {
    const sgn = dir === 'up' ? -1 : 1;
    rows.sort((a, b) => {
      const x = pctOf(a), y = pctOf(b);
      if (x == null || y == null) return (x == null) - (y == null);
      return sgn * (x - y);
    });
  }
  // ── Cross-device Sync ────────────────────────────────────────────────
  const SYNC_WORKER = 'https://swingpulse-sync.xabilon18.workers.dev';
  let syncUser = localStorage.getItem('sp-user') || '';

  // Sync auth. This file is PUBLIC — it used to carry a hard-coded
  // `SYNC_SECRET` literal, the one credential the Worker
  // accepted, so anyone who opened the site could overwrite a user's starred
  // list and notes or fan out push notifications to their phones. Reads
  // needed nothing at all. Now each user has a password they type once per
  // device; what leaves the browser is sha256("swingpulse:user:password"), and
  // the Worker stores only a hash OF THAT. Nothing reusable is in the bundle.
  // The CI push trigger keeps its own server-side secret (GitHub → Worker).
  async function syncTokenFor(user, password) {
    if (!crypto.subtle) return '';        // http:// LAN dev — no secure context
    const buf = await crypto.subtle.digest(
      'SHA-256', new TextEncoder().encode(`swingpulse:${user}:${password}`));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  function syncToken()   { return syncUser ? (localStorage.getItem(sk('sp-sync-token')) || '') : ''; }
  function syncHeaders(extra) {
    const t = syncToken();
    return t ? { ...(extra || {}), 'Authorization': `Bearer ${t}` } : (extra || {});
  }

  let syncPushTimer = null;

  // Storage key namespaced by active user so Zabs & Hemi never share local state
  function sk(base) { return syncUser ? `${base}__${syncUser}` : base; }

  // Migrate legacy (non-namespaced) data into the user's own bucket on first run
  function migrateUserData() {
    if (!syncUser) return;
    ['swingpulse-starred','sp-notes','sp-channels','sp-open-trades','sp-closed-trades','sp-last-modified','sp-overlay'].forEach(base => {
      const legacy = localStorage.getItem(base);
      if (legacy !== null && localStorage.getItem(sk(base)) === null) {
        localStorage.setItem(sk(base), legacy);
      }
    });
  }
  migrateUserData();
  const chartPreferences = modules.chartPreferences.create({
    storage: localStorage, key: () => sk('sp-chart-prefs'),
    onChange: () => { syncPush(); scheduleWorkBackup(); },
  });

  let userStarred = new Set(JSON.parse(localStorage.getItem(sk('swingpulse-starred')) || '[]'));
  // ── The timeframe table — ONE definition, ordered fast to slow ────────
  // Mirrors config.TIMEFRAMES on the Python side. Every per-timeframe fact
  // lives on the row: the column prefix f() applies, the button label, and
  // the word for one bar. Before Weekly these were
  // scattered as ~12 separate `timeframe === '4H' ? a : b` ternaries, which is
  // a shape that silently answers "Daily" for any third timeframe.
  // ONE table: config.TIMEFRAME_TABLE, injected into index.html as
  // window.SP_TIMEFRAMES by publish.build_ui (and server.py locally). Fast to
  // slow. To switch a timeframe off, set `enabled` in config.py. History of the
  // timeframes that came and went: CHANGE_NOTES.md.
  const TIMEFRAMES = SP_TF_TABLE;
  const TF_BY_CODE = Object.fromEntries(TIMEFRAMES.map(t => [t.code, t]));
  const isTf = c => Object.prototype.hasOwnProperty.call(TF_BY_CODE, c);
  const tfMeta = () => TF_BY_CODE[timeframe] || TF_BY_CODE.D;

  let timeframe = 'D';
  // Which timeframes each tab may show: Charts every timeframe, the other tabs
  // Daily. Charts and the signal tabs remember their timeframe separately.
  const SIGNAL_TFS = new Set(TIMEFRAMES.filter(t => t.signals).map(t => t.code));
  const TAB_TFS = { charts: TIMEFRAMES.map(t => t.code), trends: ['D'], dashboard: ['D'], watchlist: ['D'] };
  const tabTfs = tab => TAB_TFS[tab] || [...SIGNAL_TFS];
  const tfPrefs = { signals: 'D', charts: 'D' };
  // Run fn with the signal timeframe active when the current one is a chart
  // view. fn MUST be synchronous: the swap is undone before anything else can
  // render, so no other code ever sees the borrowed timeframe.
  function withSignalTf(fn) {
    const saved = timeframe;
    if (!SIGNAL_TFS.has(timeframe)) timeframe = tfPrefs.signals;
    try { return fn(); } finally { timeframe = saved; }
  }
  // Run fn with `tf` as the active timeframe (synchronous, like withSignalTf).
  function withTf(tf, fn) {
    const saved = timeframe;
    timeframe = tf;
    try { return fn(); } finally { timeframe = saved; }
  }
  let openModalName = null;   // instrument whose detail modal is currently open (for tf re-render)
  let trendsData = {};       // instrument_name → [{direction, start, end, days}]
  localStorage.removeItem('sp-signal-history');   // retired per-device tracker (2026-07-15)
  // The 1H drop-down's "last hourly chart" (2H / 4H, live for a day,
  // removed 2026-11-20). A saved 2H / 4H chart choice opens on Daily.
  try { localStorage.removeItem('sp-tf-group-last'); } catch (_) {}
  let explanationsData = {};                                                    // instrument_name → AI text
  let instrumentNotes  = JSON.parse(localStorage.getItem(sk('sp-notes')) || '{}'); // instrument_name → note text
  // instrument_name → ms of this device's last edit of that note. Notes sync
  // note by note on these stamps, like drawings on channelMod: a stamp with no
  // text is a deletion. Before 2026-10-17 the newest WHOLE notes map won, so a
  // device that had not pulled wiped another device's edit with its old copy.
  let notesMod = (() => { try { return JSON.parse(localStorage.getItem(sk('sp-notes-mod')) || '{}') || {}; } catch (_) { return {}; } })();
  let namesData        = {};   // ticker → full display name (e.g. 'NVDA' → 'NVIDIA')
  // instrument name → index labels ('JBL' → ['S&P 500']), from indices.json
  // (webapp/index_feed.py, rebuilt by the Monthly run). Loaded once, on the
  // first full-screen chart; {} when the file is missing.
  let indicesData      = null;
  let indicesLoading   = null;
  // Hand-drawn trend channels, ONE PER INSTRUMENT — deliberately not per
  // timeframe. A channel is anchored in (date, price), and a date and a price
  // mean the same thing on 1H as on Weekly, so the same channel is a trend
  // read on every tab. Draw it once on the timeframe where the structure is
  // clearest and it shows up on the rest.
  //   { [instrument]: { [timeframe]: [ { t1, p1, t2, p2, up, dn, locked }, ... ] } }
  // A LIST per chart, so more than one channel can sit on the same instrument
  // and timeframe.
  // Keyed by timeframe as well as instrument: a channel belongs to the chart it
  // was drawn on. Sharing one across every timeframe was the first design and
  // it was wrong in use — the same lines turned up on 1H where they meant
  // nothing, and there was no way to keep a Weekly channel without also
  // carrying it everywhere else.
  // t*/p* anchor a SPINE that is never drawn and never moves when an edge does.
  // `up` and `dn` are independent price offsets from it to the upper and lower
  // edge, which is what lets one side be dragged without disturbing the other.
  // Both edges share the spine's slope, so they stay parallel — that is what
  // makes it a channel rather than two loose lines. The midline is computed as
  // (up+dn)/2 from the spine, so it is exactly halfway between the edges
  // wherever they are, rather than assumed to be. `locked` means finished: it
  // still draws, but grows no handles and cannot be entered for editing until
  // unlocked, so no stray touch moves it.
  // Channels written before the midline model carried {p1,p2,w}: p* on the
  // LOWER line with w the signed offset to the other one. Converting on read
  // keeps every channel already drawn — the geometry is identical, the anchor
  // simply moves to the middle of it.
  // Three shapes have existed. Each converts to the current one with identical
  // geometry, so no drawn channel is ever lost or moved:
  //   {p1,p2,w}    — p* on the lower line, w the offset to the other
  //   {p1,p2,half} — p* on the midline, edges mirrored at +/- half
  //   {p1,p2,up,dn} — current: p* a spine, edges offset independently
  function migrateChannel(ch) {
    if (!ch || typeof ch !== 'object') return null;
    // Drawings other than channels carry their own kind and need no conversion.
    if (ch.kind && ch.kind !== 'channel') return ch;
    if (typeof ch.up === 'number' && typeof ch.dn === 'number') {
      if (!ch.kind) ch.kind = 'channel';
      return ch;
    }
    if (typeof ch.half === 'number') {
      return { t1: ch.t1, p1: ch.p1, t2: ch.t2, p2: ch.p2,
               up: Math.abs(ch.half), dn: -Math.abs(ch.half), locked: !!ch.locked };
    }
    if (typeof ch.w === 'number') {
      const h = Math.abs(ch.w) / 2;
      return { t1: ch.t1, p1: ch.p1 + ch.w / 2, t2: ch.t2, p2: ch.p2 + ch.w / 2,
               up: h, dn: -h, locked: !!ch.locked };
    }
    return null;
  }

  // Legacy stores were flat — one channel per instrument, shown on everything.
  // There is no record of which chart it was drawn on, so it is copied to every
  // timeframe: nothing a reader has drawn disappears, nothing moves, and from
  // the first edit onward each timeframe goes its own way. Clearing the ones
  // you do not want is a tap per chart.
  // Read from the timeframe table rather than restated — a hand-copied list is
  // exactly how 3D got added to one place and not another last week.
  const CHANNEL_TFS = TIMEFRAMES.map(t => t.code);

  // DRAWINGS OF THE DELETED CHARTS (user, 2026-12-27: "they must go"): whatever was
  // drawn on 6H or 3D goes, Buy / Sell markers included. expandChannelStore is the
  // one way saved drawings come in (this device, a sync, a restored backup), so it
  // drops them there; the sync Worker drops them from every save.
  const DELETED_DRAW_TFS = ['6H', '3D'];
  const hasDeletedDrawings = raw => Object.values(raw || {}).some(v => v && typeof v === 'object' && DELETED_DRAW_TFS.some(tf => tf in v));

  function expandChannelStore(raw) {
    const out = {};
    for (const name of Object.keys(raw || {})) {
      const v = raw[name];
      if (!v || typeof v !== 'object') continue;
      if (v.t1 || typeof v.p1 === 'number') {          // flat = pre-timeframe
        const m = migrateChannel(v);
        if (!m) continue;
        out[name] = {};
        for (const tf of CHANNEL_TFS) out[name][tf] = [{ ...m }];
      } else {
        const per = {};
        for (const tf of Object.keys(v)) {
          if (DELETED_DRAW_TFS.includes(tf)) continue;
          // A single object is the pre-list shape; a list is current.
          const src  = v[tf];
          const list = (Array.isArray(src) ? src : [src])
            .map(migrateChannel).filter(Boolean);
          // An EMPTY ARRAY is kept, where it used to be dropped. It is now
          // meaningful: "this chart's channels were deleted", as against "this
          // chart has none yet", which is what seeds an untouched chart with two.
          if (list.length || Array.isArray(src)) per[tf] = list;
        }
        if (Object.keys(per).length) out[name] = per;
      }
    }
    return out;
  }

  // This device's drawings. Any from a deleted chart are taken out of its storage
  // too, and 'sp-draw-dirty' has the next sync save without them.
  function loadChannelStore() {
    let raw;
    try { raw = JSON.parse(localStorage.getItem(sk('sp-channels')) || '{}'); } catch (_) { return {}; }
    const out = expandChannelStore(raw);
    if (hasDeletedDrawings(raw)) try {
      const mods = JSON.parse(localStorage.getItem(sk('sp-channels-mod')) || '{}') || {};
      for (const k of Object.keys(mods)) if (DELETED_DRAW_TFS.includes(k.slice(k.lastIndexOf('|') + 1))) delete mods[k];
      localStorage.setItem(sk('sp-channels'), JSON.stringify(out));
      localStorage.setItem(sk('sp-channels-mod'), JSON.stringify(mods));
      localStorage.setItem(sk('sp-draw-dirty'), '1');
    } catch (_) {}
    return out;
  }
  let instChannels = loadChannelStore();

  // ── Drawing sync: one edit time per chart ──────────────────────────
  // Drawings used to sync as ONE blob, last writer wins. So a device that had
  // not pulled yet — a laptop left open, a phone woken from the background —
  // pushed its old copy the moment you touched anything, and the drawing just
  // made on the other device was overwritten on the server and then pulled back
  // off the device that drew it. Now every (instrument, timeframe) carries the
  // time it was last edited, and two copies are merged chart by chart: the
  // newer edit wins, a deletion is a newer edit with nothing in it.
  const chKey = (name, tf) => name + '|' + tf;
  let channelMod = (() => {
    try { return JSON.parse(localStorage.getItem(sk('sp-channels-mod')) || '{}') || {}; }
    catch (_) { return {}; }
  })();
  // What each chart looked like when last saved or merged, so channelSave can
  // tell which charts THIS device changed without every caller saying so.
  let channelSnap = {};

  // Undo / redo (2026-09-15). Per CHART (instrument|timeframe), in memory for
  // this visit. Entries are the whole chart's drawing list as JSON, so any
  // change — add, drag, colour, lock, duplicate, delete — undoes as one step.
  const drawUndo = new Map(), drawRedo = new Map();
  const DRAW_HISTORY_MAX = 50;
  let drawHistoryMuted = false;
  function drawHistoryPush(map, k, json) {
    const st = map.get(k) || [];
    st.push(json);
    if (st.length > DRAW_HISTORY_MAX) st.shift();
    map.set(k, st);
  }

  function channelSnapAll() {
    channelSnap = {};
    for (const name of Object.keys(instChannels))
      for (const tf of Object.keys(instChannels[name] || {}))
        channelSnap[chKey(name, tf)] = JSON.stringify(instChannels[name][tf]);
  }
  channelSnapAll();

  // OTHER WINDOWS OF THIS APP (2026-12-26). Each holds the work in memory and writes
  // it whole, so what one saves is taken in by the others: drawings chart by chart
  // (the newer edit wins, as between devices), the rest as stored.
  let windowsSeen = null;
  function windowsRead() {
    try {
      const raw = localStorage.getItem(sk('sp-channels'));
      if (!raw || raw === windowsSeen) return null;
      windowsSeen = raw;
      return { channels: JSON.parse(raw), channelsMod: JSON.parse(localStorage.getItem(sk('sp-channels-mod')) || '{}') };
    } catch (_) { return null; }
  }
  function windowsMerge(key) {
    const stored = base => { try { return JSON.parse(localStorage.getItem(sk(base)) || 'null'); } catch (_) { return null; } };
    const is = (...bases) => !key || bases.some(b => key === sk(b));
    let lists = false, charts = false;
    if (is('sp-channels', 'sp-channels-mod')) {
      if (key) windowsSeen = null;   // the edit times are written apart from the drawings
      const other = windowsRead();
      if (other) charts = channelMergeRemote(other, false, true);
    }
    if (is('sp-notes', 'sp-notes-mod')) { instrumentNotes = stored('sp-notes') || {}; notesMod = stored('sp-notes-mod') || {}; }
    if (is(WL_KEY)) { const v = stored(WL_KEY); if (v && +v.mod > +wlStore.mod) { wlReloadForUser(); lists = true; } }
    if (is('swingpulse-starred')) { const v = stored('swingpulse-starred'); if (Array.isArray(v)) userStarred = new Set(v); }
    if (is(VIEW_STORE, VIEW_MOD_STORE)) { savedViews = stored(VIEW_STORE) || {}; viewsMod = stored(VIEW_MOD_STORE) || {}; }
    if (is('sp-chart-prefs')) charts = chartPreferences.mergeRemote(stored('sp-chart-prefs')) || charts;
    if (is('sp-overlay')) {
      const v = stored('sp-overlay');
      if (v && v.layers && JSON.stringify(v) !== JSON.stringify(tfOverlay)) {
        for (const k of Object.keys(tfOverlay)) delete tfOverlay[k];
        Object.assign(tfOverlay, v); ovApplyVars(); charts = true;
      }
    }
    if (lists && allData.length) { if (wlOnScreen()) renderWatchlist(); if (CHART_WIN) buildReel(); }
    if (charts && allData.length) chartFullRefresh().then(() => reelSyncChannelButtons()).catch(e => reportFailure('repaint charts', e));
  }
  let windowsTimer = 0, windowsKeys = new Set();
  window.addEventListener('storage', e => {
    if (e.key === 'sp-user') { if (CHART_WIN) location.reload(); return; }
    if (!e.key || e.newValue == null) return;
    windowsKeys.add(e.key);
    clearTimeout(windowsTimer);
    windowsTimer = setTimeout(() => {
      const keys = [...windowsKeys]; windowsKeys = new Set();
      for (const k of keys) try { windowsMerge(k); } catch (err) { reportFailure('take in another window\u2019s changes', err); }
    }, 60);
  });
  // A window put to sleep hears nothing meanwhile.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && allData.length) try { windowsMerge(); } catch (err) { reportFailure('take in another window\u2019s changes', err); } });

  function channelStampChanges() {
    const now = Date.now();
    const cur = {};
    for (const name of Object.keys(instChannels))
      for (const tf of Object.keys(instChannels[name] || {}))
        cur[chKey(name, tf)] = JSON.stringify(instChannels[name][tf]);
    for (const k of new Set([...Object.keys(cur), ...Object.keys(channelSnap)]))
      if (cur[k] !== channelSnap[k]) {
        channelMod[k] = now;
        // Every saved change is one undo step for that chart — the state it
        // replaced goes on the chart's undo stack and its redo stack is spent.
        if (!drawHistoryMuted) {
          drawHistoryPush(drawUndo, k, channelSnap[k] == null ? null : channelSnap[k]);
          drawRedo.delete(k);
        }
      }
    channelSnap = cur;
    storeWork(sk('sp-channels-mod'), JSON.stringify(channelMod), 'drawings');
  }

  // Merge a remote copy into this device's notes, note by note. Returns true
  // if any note changed. A remote stamp newer than this device's wins, text or
  // deletion. A remote copy with no notesMod at all comes from before stamps:
  // when `remoteNewer`, it still wins for this device's unstamped notes only —
  // the old whole-blob rule, applied to those alone.
  function notesMergeRemote(remote, remoteNewer) {
    if (!remote || !remote.notes || typeof remote.notes !== 'object') return false;
    const stamped = remote.notesMod && typeof remote.notesMod === 'object';
    const rMod = stamped ? remote.notesMod : {};
    const names = new Set(Object.keys(rMod));
    if (!stamped && remoteNewer) {
      for (const n of Object.keys(remote.notes)) names.add(n);
      for (const n of Object.keys(instrumentNotes)) names.add(n);
    }
    let changed = false;
    for (const name of names) {
      const at = +rMod[name] || 0, mine = +notesMod[name] || 0;
      if (!(at > mine || (!stamped && remoteNewer && !mine))) continue;
      const text = typeof remote.notes[name] === 'string' ? remote.notes[name] : '';
      if ((instrumentNotes[name] || '') !== text) changed = true;
      if (text) instrumentNotes[name] = text; else delete instrumentNotes[name];
      if (at) notesMod[name] = at;
    }
    if (changed || names.size) {
      localStorage.setItem(sk('sp-notes'), JSON.stringify(instrumentNotes));
      localStorage.setItem(sk('sp-notes-mod'), JSON.stringify(notesMod));
    }
    return changed;
  }

  // Merge a remote copy into this device's drawings. Returns true if anything
  // on screen changed. `remoteNewer` only breaks a tie between two copies that
  // were never timestamped (drawings made before this shipped) — it is the old
  // whole-blob rule, applied to those charts alone.
  // `local`: the copy is this device's own storage, written by another window.
  // Only the chart being drawn on is held back, and nothing is written.
  function channelMergeRemote(remote, remoteNewer, local) {
    if (!local) wlMergeRemote(remote);
    const prefsChanged = !local && chartPreferences.mergeRemote(remote && remote.chartPrefs);
    if (!remote || !remote.channels || typeof remote.channels !== 'object') return prefsChanged;
    const rCh  = expandChannelStore(remote.channels);
    if (!local && hasDeletedDrawings(remote.channels)) try { localStorage.setItem(sk(SYNC_DRAW_DIRTY), '1'); } catch (_) {}
    const rMod = (remote.channelsMod && typeof remote.channelsMod === 'object') ? remote.channelsMod : {};
    let editingName = null;
    try { editingName = reel.editing; } catch (_) {}
    const keys = new Set(Object.keys(rMod).concat(Object.keys(channelMod)));
    for (const obj of [instChannels, rCh])
      for (const name of Object.keys(obj))
        for (const tf of Object.keys(obj[name] || {})) keys.add(chKey(name, tf));
    let changed = prefsChanged;
    for (const k of keys) {
      const cut = k.lastIndexOf('|');
      const name = k.slice(0, cut), tf = k.slice(cut + 1);
      if (!name || !tf) continue;
      // Never swap a chart out from under a drawing that is open for editing
      // here — its handles hold the objects being dragged. It saves on release,
      // and that save is the newer edit.
      if (local ? JSON.stringify(instChannels[name]?.[tf]) !== channelSnap[k] : name === editingName) continue;
      const lm = +channelMod[k] || 0, rm = +rMod[k] || 0;
      const localList  = instChannels[name] && instChannels[name][tf];
      const remoteList = rCh[name] && rCh[name][tf];
      const takeRemote = rm > lm || (rm === 0 && lm === 0 && remoteNewer && remoteList);
      if (!takeRemote) continue;
      if (JSON.stringify(localList || null) !== JSON.stringify(remoteList || null)) {
        if (remoteList) {
          // Including an EMPTY one — that is another device saying these
          // channels were deleted, and dropping the key here would re-seed them.
          if (!instChannels[name]) instChannels[name] = {};
          instChannels[name][tf] = remoteList;
        } else if (instChannels[name]) {
          delete instChannels[name][tf];
          if (!Object.keys(instChannels[name]).length) delete instChannels[name];
        }
        changed = true;
        // Another device changed this chart; an undo here would put back a
        // state that no longer exists anywhere else.
        drawUndo.delete(k); drawRedo.delete(k);
      }
      if (rm > lm) channelMod[k] = rm;
      if (local) { const now = instChannels[name]?.[tf]; if (now) channelSnap[k] = JSON.stringify(now); else delete channelSnap[k]; }
    }
    if (local) return changed;
    channelSnapAll();
    storeWork(sk('sp-channels'), JSON.stringify(instChannels), 'drawings')
      && storeWork(sk('sp-channels-mod'), JSON.stringify(channelMod), 'drawings');
    return changed;
  }

  // Every channel on one instrument on the CHART CURRENTLY SHOWN.
  //
  // A chart with nothing stored answers with its SEEDS — the two channels every
  // chart opens with (see reelSeedChannels). A stored EMPTY list is not the same
  // thing and does not seed: that is a chart whose channels were deleted.
  function channelsFor(name) {
    const per = instChannels[name];
    const stored = per && per[timeframe];
    if (stored) return stored;
    return channelSeeds.get(name + '|' + timeframe) || [];
  }

  // ── The two channels every chart starts with (2026-09-18) ───────────────
  // Held HERE, in memory, and not in instChannels — a chart you merely scrolled
  // past must not write drawings into storage. That store syncs to every device
  // and every write to it is an undo step, so seeding on sight would fill the
  // sync blob with drawings nobody drew and make Undo step through charts the
  // reader never touched. The seeds are committed the moment a chart is edited,
  // through setActiveIdx — the one call every edit passes through — and from
  // then on they are ordinary drawings: draggable, lockable, deletable, undoable
  // and synced. Cleared per publish, since a new bundle is a new window to fit.
  const channelSeeds = new Map();

  function channelSeedsFor(name, b) {
    const k = name + '|' + timeframe;
    if (channelSeeds.has(k)) return channelSeeds.get(k);
    const per = instChannels[name];
    if (per && per[timeframe]) return per[timeframe];      // stored wins, seeds never built
    const seeds = reelSeedChannels(b);
    channelSeeds.set(k, seeds);
    return seeds;
  }

  // Every props-row action that edits the drawings on a chart. The dispatcher
  // commits the seeds before running any of them (see the note there).
  const DRAW_MUTATING_ACTS = new Set([
    'channel-add', 'channels-apply', 'view-mark', 'draw-ext', 'draw-lock', 'draw-dup', 'draw-bold', 'draw-labels', 'draw-alert', 'draw-glow', 'draw-glow-color', 'draw-stack',
    'draw-delete', 'draw-color', 'draw-undo', 'draw-redo', 'draw-link', 'draw-tfs',
    'draw-fill-toggle', 'draw-fill-color', 'draw-fill-a', 'draw-dash', 'draw-weight', 'draw-div', 'chart-weight',
    'pos-flip', 'pos-add', 'pos-rm', 'pos-size',
  ]);

  // Commit this chart's seeds into the store, by REFERENCE — a drag already
  // holding one of these objects keeps working on the copy that is now saved.
  function channelSeedCommit(name) {
    const k = name + '|' + timeframe;
    const seeds = channelSeeds.get(k);
    if (!seeds) return;
    channelSeeds.delete(k);
    if (!seeds.length) return;
    if (instChannels[name] && instChannels[name][timeframe]) return;
    if (!instChannels[name]) instChannels[name] = {};
    instChannels[name][timeframe] = seeds;
  }

  // Which one Lock and Clear act on, and which one draws its handles solid:
  // the last one added or dragged. Kept per (instrument, timeframe) so moving
  // between charts does not carry a selection that means nothing there.
  function activeIdx(name) {
    const list = channelsFor(name);
    if (!list.length) return -1;
    const k = name + '|' + timeframe;
    const i = reel.activeCh.get(k);
    // -1 = deliberately nothing selected: a tap on empty chart clears the
    // selection (user, 2026-11-01: "when I click away, I'd like for it not to
    // be selected"). Only an absent entry falls back to the newest drawing.
    if (i === -1) return -1;
    // ONLY A DRAWING SHOWN ON THIS CHART (user, 2026-11-26: "my Bitcoin
    // percentage lines ... have disappeared. I didn't delete them"). A linked
    // drawing keeps a copy in every timeframe's list, shown only where its
    // chips say, so this chart's list can hold copies it does not draw (a
    // Monthly ladder's copy sits in the Yearly list). After a delete the
    // selection fell back to the LAST entry, which could be such a copy: a
    // second tap on Delete removed a ladder the reader could not see, and the
    // link removed it from every timeframe. Lock, colour, weight and the rest
    // act on the same selection, so they could change one unseen too. So the
    // FALLBACK takes the newest drawing this chart shows. A drawing the reader
    // selected stays selected even when its own chip is switched off here, so
    // "Show on" can switch it straight back on.
    if (typeof i === 'number' && i >= 0 && i < list.length) return i;
    for (let j = list.length - 1; j >= 0; j--) if (drawShownOn(list[j], timeframe)) return j;
    return -1;
  }

  // Selecting a drawing is the first act of every edit — a handle grab and a tap
  // both land here — so this is where seeds stop being defaults and become this
  // chart's own drawings.
  function setActiveIdx(name, i) {
    channelSeedCommit(name);
    reel.activeCh.set(name + '|' + timeframe, i);
  }
  function clearActiveIdx(name) { reel.activeCh.set(name + '|' + timeframe, -1); }

  function activeChannel(name) {
    const i = activeIdx(name);
    return i < 0 ? null : channelsFor(name)[i];
  }

  function addChannelFor(name, ch) {
    // A drawing stays on the timeframe it was drawn on (user, 2026-09-26:
    // "make sure the drawing and grids are not seen on the daily chart" —
    // reverses the same day's auto-link of drawings made with the overlay on).
    if (!instChannels[name]) instChannels[name] = {};
    if (!Array.isArray(instChannels[name][timeframe])) instChannels[name][timeframe] = [];
    instChannels[name][timeframe].push(ch);
    setActiveIdx(name, instChannels[name][timeframe].length - 1);
  }

  // Remove only the ACTIVE channel — clearing the whole chart because you meant
  // to delete one of two would be the expensive mistake here.
  function clearChannelFor(name) {
    const per = instChannels[name];
    if (!per || !Array.isArray(per[timeframe])) return;
    const i = activeIdx(name);
    if (i < 0) return;
    per[timeframe].splice(i, 1);
    reel.activeCh.delete(name + '|' + timeframe);
    // The key STAYS, holding an empty list, where it used to be deleted: an
    // absent key now means "never touched" and seeds two channels, so deleting
    // the last one would have brought both straight back on the next repaint.
  }

  function syncApplyRemote(remote) {
    // Apply remote data, then re-render affected sections.
    // An EMPTY remote list never replaces a populated local one. remote.starred
    // used to be applied on the strength of its timestamp alone, so one device
    // pushing [] wiped every other device on its next pull. If the remote is
    // genuinely empty the local list is the better copy, and the next push
    // restores it; the cost of being wrong here is a stale star, against losing
    // the whole list the other way.
    if (Array.isArray(remote.starred) && (remote.starred.length || !userStarred.size)) {
      userStarred = new Set(remote.starred);
      localStorage.setItem(sk('swingpulse-starred'), JSON.stringify(remote.starred));
    }
    localStorage.setItem(sk('sp-last-modified'), String(remote.lastModified || Date.now()));
  }

  async function syncPull() {
    if (!syncUser || !syncToken()) return;
    const badge = document.getElementById('syncUserBadge'), user = syncUser;
    try {
      const remote = await modules.dataClient.request(`${SYNC_WORKER}/sync?user=${user}`,
                                                      { cache: 'no-store', headers: syncHeaders() });
      if (syncUser !== user) return false;
      if (remote) syncCopySize = { size: JSON.stringify(remote).length, at: Date.now() };
      if (!remote || !remote.lastModified) { syncPulled = true; return true; }
      const localMod = parseInt(localStorage.getItem(sk('sp-last-modified')) || '0');
      // Drawings merge chart by chart on EVERY pull, whatever the blob's own
      // timestamp says — see channelMergeRemote.
      const drawingsChanged = channelMergeRemote(remote, remote.lastModified > localMod);
      const notesChanged = notesMergeRemote(remote, remote.lastModified > localMod);
      viewsMergeRemote(remote);
      ovMergeRemote(remote);
      if (notesChanged && !(remote.lastModified > localMod) && allData.length) renderAll();
      if (drawingsChanged && !(remote.lastModified > localMod)) {
        try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); }
      }
      // This device holds a chart edited after the server's copy of it — a
      // flush that never landed. Send it now rather than waiting for the next
      // edit; this is what rescued the phone drawings stranded by the 64 KB
      // keepalive cap. Costs a save only when something is actually missing.
      const rMod = remote.channelsMod || {}, rNotes = remote.notesMod || {}, rViews = remote.viewsMod || {};
      if (!syncDrawTimer && (Object.keys(channelMod).some(k => (+channelMod[k] || 0) > (+rMod[k] || 0)) ||
                             Object.keys(notesMod).some(k => (+notesMod[k] || 0) > (+rNotes[k] || 0)) ||
                             Object.keys(viewsMod).some(k => (+viewsMod[k] || 0) > (+rViews[k] || 0)) ||
                             chartPreferences.pending(remote.chartPrefs) || ovSyncPending(remote)))
        syncPushNow();
      if (remote.lastModified > localMod) {
        syncApplyRemote(remote);
        // Full re-render so every tab (signals, scanner, watchlist) reflects synced data
        if (allData.length) renderAll();
        if (badge) { badge.title = `${syncUser} — synced just now`; }
        userMenuStatus('Synced just now');
      }
      syncPulled = true;
      return true;
    } catch (e) {
      if (syncUser !== user) return false;
      syncUnavailable = true; savedWork?.updateStatus();
      if (e.status === 401) syncPasswordRejected();
      if (badge) badge.title = `${syncUser} — offline, sync pending`;
      userMenuStatus('Offline · sync pending');
      return false;
    }
  }

  // `intentional` means the user just changed their stars by tapping a star.
  // Only such a push is allowed to send an empty list; anything else (a note
  // edit, a background flush) OMITS the key entirely and the Worker keeps what
  // it already has. Without this, editing a note on a device whose list had not
  // loaded yet uploaded [] over the real list — and the Worker had no history.
  async function syncPushNow(intentional, quick) {
    if (!syncUser) return;
    // A device with no sync password still works, it just keeps its stars to
    // itself. Signed in, the mark moves only once the Worker confirms the save:
    // moving it first let a failed (offline) save hide the server's newer copy.
    if (!syncToken()) { localStorage.setItem(sk('sp-last-modified'), String(Date.now())); return false; }
    const user = syncUser;

    // A pending drawing batch is covered by whatever this push sends — the
    // payload carries every drawing — so the timer is dropped rather than
    // firing a second identical write five minutes later.
    if (syncDrawTimer) { clearTimeout(syncDrawTimer); syncDrawTimer = 0; }

    // Read before writing, so drawings made on another device since this one
    // last pulled are merged in rather than overwritten by this device's copy.
    // Offline, nothing is sent — the next push after reconnecting does it.
    // SKIPPED on a quick flush (the page is closing): the browser kills a
    // pending request as the page goes away, and a read that never returns
    // would take the write with it. The merge is what the next pull does
    // anyway, and the Worker merges by key on its side.
    if (!quick) try {
      const remote = await modules.dataClient.request(`${SYNC_WORKER}/sync?user=${user}`,
                                                      { cache: 'no-store', headers: syncHeaders() });
      if (syncUser !== user) return false;
      if (channelMergeRemote(remote, false)) {
        try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); }
      }
      if (notesMergeRemote(remote, false) && allData.length) renderAll();
      viewsMergeRemote(remote);
      ovMergeRemote(remote);
    } catch (e) {
      if (syncUser === user) {
        syncUnavailable = true; savedWork?.updateStatus();
        if (e.status === 401) syncPasswordRejected();
      }
      return false;
    }

    const stars = [...userStarred];
    const payload = { notes: instrumentNotes, notesMod, channels: instChannels,
                      channelsMod: channelMod, watchlists: wlStore, chartPrefs: chartPreferences.snapshot(),
                      views: savedViews, viewsMod, lastModified: Date.now() };
    const overlayPrefs = ovSyncPayload();
    if (overlayPrefs) payload.overlayPrefs = overlayPrefs;
    if (stars.length || intentional) payload.starred = stars;
    const clearing = intentional && !stars.length ? '&allowEmpty=1' : '';
    const body = JSON.stringify(payload);
    const sentChanges = JSON.stringify(channelMod);
    return modules.dataClient.request(`${SYNC_WORKER}/sync?user=${user}${clearing}`, {
      method:  'PUT',
      headers: syncHeaders({ 'Content-Type': 'application/json' }),
      body,
      // keepalive lets the request outlive the page it was fired from, which
      // is the whole point of the flush on pagehide. But browsers REFUSE a
      // keepalive body over 64 KB outright, and the drawings passed that on
      // 2026-09-30 (~73 KB): every swipe-away flush failed silently and the
      // phone's drawings never reached the laptop. Over the cap, send it as a
      // normal request — iOS usually lets it finish, and if it doesn't the
      // dirty marker (kept until the Worker says OK) resends it next time.
      keepalive: !!quick && body.length < 60000,
    }).then(() => {
      if (syncUser !== user) return false;
      // Only a confirmed save spends the catch-up marker.
      syncLastSuccess = Date.now(); syncUnavailable = false;
      syncCopySize = { size: body.length, at: syncLastSuccess };
      localStorage.setItem(sk('sp-last-modified'), String(payload.lastModified));
      syncPending = sentChanges !== JSON.stringify(channelMod) || JSON.stringify(payload.chartPrefs) !== JSON.stringify(chartPreferences.snapshot());
      if (!syncPending) try { localStorage.removeItem(sk(SYNC_DRAW_DIRTY)); } catch (_) {}
      savedWork?.updateStatus();
      return true;
    }).catch(e => {
      if (syncUser === user) {
        syncUnavailable = true; savedWork?.updateStatus();
        if (e.status === 401) syncPasswordRejected();
        else if (e.status === 409) console.warn('[sync] refused an empty starred list — server copy kept');
      }
      return false;
    });
  }

  // Debounce pushes so rapid changes (e.g. starring several instruments) send one request
  function syncPush(intentional) {
    syncPending = true; savedWork?.updateStatus();
    clearTimeout(syncPushTimer);
    syncPushTimer = setTimeout(() => syncPushNow(intentional), 800);
  }

  // DRAWINGS BATCH (2026-09-22). A star or a note is a few edits a day; a chart
  // session is hundreds — every finished drag, colour tap, lock, bold, add and
  // delete used to send its own save, and each save is TWO KV writes (the blob
  // plus its one-generation backup). That is what exhausted the free tier's
  // 1,000 writes a day on 2026-09-19 and blocked sync until midnight UTC.
  //
  // So drawings are held: the first change starts a clock and every change
  // inside it rides along. The hold is a THROTTLE, not a debounce — a debounce
  // would keep pushing the deadline back while you were still drawing and could
  // go a whole session without saving anything.
  //
  // Five-minute batches keep another device reasonably current without a KV
  // write for every drag. Done, Sync now and leaving the app flush sooner.
  const SYNC_DRAW_HOLD_MS = 5 * 60 * 1000;
  const SYNC_DRAW_DIRTY   = 'sp-draw-dirty';
  let syncDrawTimer = 0;
  function syncPushDrawings() {
    syncPending = true; savedWork?.updateStatus();
    try { localStorage.setItem(sk(SYNC_DRAW_DIRTY), '1'); } catch (_) {}
    if (syncDrawTimer) return;
    syncDrawTimer = setTimeout(() => { syncDrawTimer = 0; syncPushNow(); }, SYNC_DRAW_HOLD_MS);
  }

  // Drawings changed in an earlier visit that never reached the Worker — the
  // page was reloaded or killed before any flush fired, and the timer died with
  // it. One catch-up push per start, and only when the marker is set.
  function syncCatchUpDrawings() {
    if (!syncUser || !syncToken()) return;
    let dirty = false;
    try { dirty = localStorage.getItem(sk(SYNC_DRAW_DIRTY)) === '1'; } catch (_) {}
    if (dirty) syncPushNow();
  }
  function syncFlushDrawings(quick) {
    if (!syncDrawTimer) return;
    clearTimeout(syncDrawTimer);
    syncDrawTimer = 0;
    syncPushNow(false, quick);
  }

  // ── Sync password step (shown after picking a user on a new device) ──────
  function upShowStep(step, msg) {
    const who  = document.getElementById('upStepWho');
    const pass = document.getElementById('upStepPass');
    if (!who || !pass) return;
    who.style.display  = step === 'pass' ? 'none'  : 'block';
    pass.style.display = step === 'pass' ? 'block' : 'none';
    const label = document.getElementById('upPassWho');
    if (label) label.textContent = syncUser ? syncUser.charAt(0).toUpperCase() + syncUser.slice(1) : '';
    upPassMsg(msg || '');
    if (step === 'pass') {
      const inp = document.getElementById('upPassInput');
      if (inp) { inp.value = ''; setTimeout(() => inp.focus(), 60); }
    }
  }
  function upPassMsg(text, ok) {
    const el = document.getElementById('upPassMsg');
    if (!el) return;
    el.textContent = text || '';
    el.style.color = ok ? 'var(--buy)' : 'var(--sell)';
  }

  // The stored password no longer works (changed on another device, or the
  // account was claimed by someone else). Drop it and ask again.
  function syncPasswordRejected() {
    if (!syncUser) return;
    localStorage.removeItem(sk('sp-sync-token'));
    showUserPicker();
    upShowStep('pass', 'Sync password needed again — please re-enter it.');
  }

  window.SP_submitSyncPassword = async function() {
    const inp = document.getElementById('upPassInput');
    const pw  = (inp && inp.value || '').trim();
    if (pw.length < 4) { upPassMsg('At least 4 characters.'); return; }
    const token = await syncTokenFor(syncUser, pw);
    if (!token) { upPassMsg('Sync needs a secure (https) connection.'); return; }
    upPassMsg('Checking…', true);
    let res;
    try {
      res = await fetch(`${SYNC_WORKER}/sync/auth?user=${syncUser}`, {
        method: 'POST', headers: { 'Authorization': `Bearer ${token}` },
      });
    } catch (_) { upPassMsg("Can't reach sync right now — try again later."); return; }
    if (res.status === 429) { upPassMsg('Too many tries. Wait an hour and retry.'); return; }
    if (res.status === 401) { upPassMsg(`That's not the sync password for ${syncUser}.`); return; }
    if (!res.ok)            { upPassMsg('Sync said no (' + res.status + '). Try again later.'); return; }
    let claimed = false;
    try { claimed = !!(await res.json()).claimed; } catch (_) {}
    localStorage.setItem(sk('sp-sync-token'), token);
    hideUserPicker();
    updateSyncBadge();
    if (claimed) console.info('[sync] password set for', syncUser);
    syncPull().then(() => { if (allData.length) renderAll(); });
  };

  function showUserPicker() {
    if (CHART_WIN) return;   // the app's own window asks
    const overlay = document.getElementById('userPickerOverlay');
    if (overlay) overlay.style.display = 'flex';
    upShowStep('who');
  }
  function hideUserPicker() {
    const overlay = document.getElementById('userPickerOverlay');
    if (overlay) overlay.style.display = 'none';
  }
  // Backdrop tap dismisses too (clicks on the sheet itself must not).
  (function wireUserPickerDismiss() {
    const overlay = document.getElementById('userPickerOverlay');
    if (!overlay) return;
    overlay.addEventListener('click', e => { if (e.target === overlay) hideUserPicker(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && overlay.style.display !== 'none') hideUserPicker();
    });
  })();


  window.SP_setUser = function(name) {
    syncUser = name.toLowerCase();
    localStorage.setItem('sp-user', syncUser);
    // Migrate any legacy (non-namespaced) data into this user's bucket
    migrateUserData();
    // Reload user-specific data from their own storage bucket
    userStarred    = new Set(JSON.parse(localStorage.getItem(sk('swingpulse-starred')) || '[]'));
    instrumentNotes = JSON.parse(localStorage.getItem(sk('sp-notes')) || '{}');
    try { notesMod = JSON.parse(localStorage.getItem(sk('sp-notes-mod')) || '{}') || {}; } catch (_) { notesMod = {}; }
    instChannels = loadChannelStore();
    try { channelMod = JSON.parse(localStorage.getItem(sk('sp-channels-mod')) || '{}') || {}; }
    catch (_) { channelMod = {}; }
    chartPreferences.reload();
    wlReloadForUser();
    savedWork?.reset(); syncCopySize = { size: 0, at: 0 };
    syncLastSuccess = 0; syncPulled = false; syncPending = false; syncUnavailable = false;
    // Saved chart views live in the user's own bucket too.
    try { savedViews = JSON.parse(localStorage.getItem(sk('sp-views')) || '{}') || {}; }
    catch (_) { savedViews = {}; }
    try { viewsMod = JSON.parse(localStorage.getItem(sk('sp-views-mod')) || '{}') || {}; }
    catch (_) { viewsMod = {}; }
    channelSnapAll();
    updateSyncBadge();
    // A device that has never synced this user needs the password once; after
    // that the token is stored and this step never shows again.
    if (!syncToken()) { upShowStep('pass'); return; }
    hideUserPicker();
    // Pull remote data and do a full re-render so all tabs update immediately
    syncPull().then(() => { if (allData.length) renderAll(); });
  };

  function updateSyncBadge() {
    const badge = document.getElementById('syncUserBadge');
    if (!badge) return;
    const name = syncUser ? syncUser.charAt(0).toUpperCase() + syncUser.slice(1) : '';
    badge.textContent = name || 'Sign in';
    badge.title = syncUser ? `Syncing as ${syncUser}` : 'No user set';
    badge.classList.toggle('sync-name-unset', !syncUser);
    // The account menu (#userMenu): the initial on the button and in the
    // menu's head, the full name beside it.
    for (const id of ['userMenuAvatar', 'userMenuAvatarLg']) {
      const a = document.getElementById(id);
      if (a) a.textContent = name ? name.charAt(0) : '?';
    }
    const mn = document.getElementById('userMenuName');
    if (mn) mn.textContent = name || 'No user set';
    userMenuStatus(syncUser ? 'Synced across your devices' : 'Set a user to sync your lists');
    const mb = document.getElementById('userMenuBtn');
    if (mb) mb.setAttribute('aria-label', name ? `${name}: menu` : 'Menu');
  }
  function userMenuStatus(text) {
    const el = document.getElementById('userMenuSub');
    if (el) el.textContent = text;
  }

  // ── Account menu (user, 2026-11-28: "Let Zabs have a small menu, like a
  // pop-up menu with all those things") ────────────────────────────────────
  // #userMenuBtn opens #userMenu. Theme and Refresh act in place and leave it
  // open (the switch flips, the arrows spin); Alerts, Saved work and Switch
  // user open their own panel, so the menu closes behind them.
  function userMenuOpen(open) {
    const menu = document.getElementById('userMenu'), btn = document.getElementById('userMenuBtn');
    if (!menu || !btn) return;
    if (open === menu.classList.contains('open')) return;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.classList.toggle('open', open);
    if (open) {
      menu.hidden = false;
      // Next frame, so the closed state paints first and the menu animates in.
      requestAnimationFrame(() => menu.classList.add('open'));
    } else {
      menu.classList.remove('open');
      setTimeout(() => { if (!menu.classList.contains('open')) menu.hidden = true; }, 180);
    }
  }
  document.getElementById('userMenuBtn')?.addEventListener('click', () => {
    const notif = document.getElementById('notifPopup');
    if (notif) notif.style.display = 'none';
    userMenuOpen(!document.getElementById('userMenu')?.classList.contains('open'));
  });
  document.getElementById('userMenu')?.addEventListener('click', e => {
    if (e.target.closest('#pushToggleBtn, #savedWorkBtn, #userSwitchBtn')) userMenuOpen(false);
  });
  document.addEventListener('click', e => {
    if (!e.target.isConnected) return;
    if (!e.target.closest('#userMenu, #userMenuBtn')) userMenuOpen(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.getElementById('userMenu')?.classList.contains('open')) {
      userMenuOpen(false);
      document.getElementById('userMenuBtn')?.focus();
    }
  });


  // ── Signal Performance ("since fired") ───────────────────────────────
  // Engine-computed: last_signal_price is the fire-bar close, last_signal_date
  // the fire date (up to 20 bars back within the same trend). Same on every device.
  // Age counts from the item's own latest BAR date, not the wall clock — a fire
  // on the newest bar is 0d old however long the calendar has since moved on.
  function signalPerf(item) {
    const sig   = item[f('last_signal_type')] || '';
    const fired = parseFloat(item[f('last_signal_price')]) || 0;
    const cur   = parseFloat(item[f('close')]) || 0;
    const date  = item[f('last_signal_date')] || '';
    if (!sig || !fired || !cur || !date) return null;
    const pct  = ((cur - fired) / fired) * 100;
    const days = daysBetween(date, item[f('date')]);
    return { pct: pct.toFixed(1), days: days === null ? 0 : days, date, signal: sig };
  }

  // ── Push Notifications ───────────────────────────────────────────────
  let swRegistration = null;

  async function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    // A tapped notification says what it was about. Nothing used to read that,
    // so every tap landed on the dashboard and left you to go find the thing.
    navigator.serviceWorker.addEventListener('message', ev => {
      const d = ev.data || {};
      // A ladder line alert opens its chart (2026-11-03).
      if (d.type === 'OPEN_CHART' && d.chart) { openChartAt(d.chart, d.tf || '', ''); return; }
      if (d.type !== 'OPEN_TARGET') return;
      openFromNotification(d.ticker);
    });
    try {
      swRegistration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    } catch(err) {
      console.warn('SW registration failed:', err);
    }
    renewPushSubscription();
  }

  // The Worker keeps a subscription for 90 days. It used to be sent only when
  // push was switched on, so every device silently stopped receiving pushes 90
  // days later while still showing them as on. Re-sending it on each start
  // renews it; a browser that dropped its subscription is shown as off.
  async function renewPushSubscription() {
    if (!swRegistration || !syncUser || !syncToken() || !isPushEnabled()) return;
    try {
      const sub = await swRegistration.pushManager.getSubscription();
      if (!sub) { localStorage.removeItem(sk('sp-push-enabled')); updatePushBadgeUI(); return; }
      await fetch(`${SYNC_WORKER}/push/subscribe?user=${syncUser}`, {
        method: 'POST', headers: syncHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(sub),
      });
    } catch (e) {
      console.warn('[push] renew failed:', e);
    }
  }

  async function requestNotificationPermission() {
    if (!('Notification' in window)) return false;
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') return false;
    const result = await Notification.requestPermission();
    return result === 'granted';
  }

  // Signal notifications for starred instruments were removed with the stars
  // (2026-09-24); sw.js now shows macro events and a plain update notice only.

  // ── Web Push subscribe (background notifications) ─────────────────────
  const VAPID_PUBLIC_KEY = 'BGTt0ibpBc0izJ1IsjGg9YD8SLYoQpf2jYtCpECqnWAIDDuKeiULpkJ-Ocf4Yf-oNtBJKhb1Dv4PGyuGPRmGEZc';

  function urlBase64ToUint8Array(base64) {
    const padding = '='.repeat((4 - base64.length % 4) % 4);
    const b = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(b);
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }

  async function subscribeToPush() {
    if (!swRegistration || !syncUser) return false;
    if (!('PushManager' in window)) return false;
    try {
      const granted = await requestNotificationPermission();
      if (!granted) return false;
      let sub = await swRegistration.pushManager.getSubscription();
      if (!sub) {
        sub = await swRegistration.pushManager.subscribe({
          userVisibleOnly:      true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
        });
      }
      // POST to Worker
      const res = await fetch(`${SYNC_WORKER}/push/subscribe?user=${syncUser}`, {
        method:  'POST',
        headers: syncHeaders({ 'Content-Type': 'application/json' }),
        body:    JSON.stringify(sub),
      });
      if (res.status === 401) { syncPasswordRejected(); return false; }
      if (res.ok) {
        localStorage.setItem(sk('sp-push-enabled'), '1');
        updatePushBadgeUI();
        return true;
      }
    } catch (e) {
      console.warn('[push] subscribe failed:', e);
    }
    return false;
  }

  async function unsubscribeFromPush() {
    if (!swRegistration || !syncUser) return;
    try {
      const sub = await swRegistration.pushManager.getSubscription();
      const endpoint = sub ? sub.endpoint : '';
      if (sub) await sub.unsubscribe();
      // Only THIS device's subscription: the Worker used to delete them all,
      // which turned push off on every other device too.
      if (endpoint) await fetch(`${SYNC_WORKER}/push/subscribe?user=${syncUser}&endpoint=${encodeURIComponent(endpoint)}`,
                                { method: 'DELETE', headers: syncHeaders() });
      localStorage.removeItem(sk('sp-push-enabled'));
      updatePushBadgeUI();
    } catch (e) {
      console.warn('[push] unsubscribe failed:', e);
    }
  }

  function isPushEnabled() {
    // Notification is undefined in iOS Safari outside an installed PWA
    return localStorage.getItem(sk('sp-push-enabled')) === '1'
      && typeof Notification !== 'undefined' && Notification.permission === 'granted';
  }

  function updatePushBadgeUI() {
    const btn = document.getElementById('pushToggleBtn');
    if (!btn) return;
    const on = isPushEnabled();
    btn.classList.toggle('push-on', on);
    btn.title = 'Alerts';
    // A bell again since the event calendar went (2026-10-21): everything
    // behind this button is today's alerts. The green live dot
    // (.push-on::after) still means push is on.
    // A row of the account menu since 2026-11-28: only its icon is drawn here.
    const ic = btn.querySelector('.um-ic');
    if (ic) ic.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
    const pt = document.getElementById('notifPushToggle');
    if (pt) {
      pt.textContent = on ? 'Push: on' : 'Push: off';
      pt.classList.toggle('push-on', on);
    }
  }

  // Default MA periods. Will be overwritten by auto-detection once data loads —
  // this makes the app work correctly across MA scheme changes without code edits.
  let detectedMaPeriods = [50, 250, 500];
  function activeMaPeriods() {
    return detectedMaPeriods;
  }
  function detectMaPeriodsFromData(data) {
    if (!data || !data.length) return;
    const row = data[0];
    const found = Object.keys(row)
      .filter(k => /^ma_\d+$/.test(k))
      .map(k => parseInt(k.slice(3), 10))
      .sort((a, b) => a - b);
    if (found.length) {
      detectedMaPeriods = found.filter(p => p <= 500);   // ribbon MAs (MA50–MA500)
    }
  }

  // ── Timeframe field accessor ────────────────────────────────────────
  // Returns the correct field name for the active timeframe.
  function f(field) {
    return tfMeta().prefix + field;
  }

  // A bar count as the reader's unit: days on Daily, TRADING time intraday
  // ("30m", "3h") — a 30m run of 4 bars is two hours, not four days.
  // A length in days, as the rows carry it (barsLabel counts candles).
  function agoLabel(days) {
    const d = parseFloat(days) || 0;
    return d > 0 && d < 1 ? `${Math.round(d * 24)}h` : `${Math.round(d)}d`;
  }
  function barsLabel(n) {
    const per = { '1m': 1, '2m': 2, '5m': 5, '10m': 10, '15m': 15, '1H': 60, '2H': 120, '3H': 180 }[timeframe];
    if (timeframe === 'M') return `${n}mo`;
    if (timeframe === 'Y') return `${n}y`;
    if (!per) return `${n}d`;
    const mins = n * per;
    return mins < 60 ? `${mins}m` : `${Math.round(mins / 60)}h`;
  }

  // Relative volume (RVOL): today's volume ÷ rolling-average volume, for the
  // active timeframe. Returns null when volume isn't reported (forex/CFDs) or
  // the average is zero, so callers can simply skip rendering.
  //
  // v233: a volume of ZERO is "not reported", not "nothing traded". Yahoo
  // serves a good price with 0 volume on cash indices routinely — ^IBEX did it
  // on 52 of 60 sessions — and returning 0 here rendered a confident "0.0×"
  // across whole groups (SPAIN35 all 19 names, UK100 median 0.00× on the
  // 07-31 payload). Treated as missing it falls through to the same "—" the
  // never-report instruments already show.
  function rvol(item) {
    const v  = parseFloat(item[f('volume')]);
    const av = parseFloat(item[f('volume_average')]);
    if (!isFinite(v) || !isFinite(av) || av <= 0 || v <= 0) return null;
    return v / av;
  }


  // Percentage Volume Oscillator (PVO), computed in the pipeline per timeframe:
  // (EMA12 − EMA26) of volume as a % of EMA26, with an EMA9 signal line.
  // > 0 = volume running above its longer baseline. Returns null when the
  // instrument reports no volume or the data predates the column.
  function pvo(item) {
    const v = parseFloat(item[f('pvo')]);
    if (!isFinite(v)) return null;
    const s = parseFloat(item[f('pvo_signal')]);
    return { v, s: isFinite(s) ? s : null };
  }


  // ── Volume history sparklines ────────────────────────────────────────
  // Daily volume bars vs their 25-bar rolling average, drawn from the
  // per-instrument history feed. Cached per instrument (null = fetch failed
  // or no volume, so we don't retry every render).
  const volHistCache = new Map();

  function rollingAvg(arr, n) {
    const out = new Array(arr.length).fill(NaN);
    let sum = 0;
    for (let i = 0; i < arr.length; i++) {
      sum += arr[i];
      if (i >= n) sum -= arr[i - n];
      out[i] = sum / Math.min(i + 1, n);
    }
    return out;
  }

  // Reads the DAILY chart bundle — always daily, whatever timeframe the app is
  // on, because these sparklines are defined as daily volume vs its 25-day
  // average. This used to fetch `history/<name>.json`, a feed whose builder had
  // been dead code since the Lightweight Charts view was removed: it served
  // whatever was last written to it, which by 2026-08 was two months stale.
  async function fetchVolHistory(item) {
    const key = item.instrument_name;
    if (volHistCache.has(key)) return volHistCache.get(key);
    let out = null;
    try {
      const data = await reelLoadChunk(key, 'D');
      const b = data && data[key];
      const vols = (b && b.v) ? b.v.map(v => +v || 0) : [];
      if (vols.some(v => v > 0)) out = {
        vols,
        avgs:   rollingAvg(vols, 25),
        closes: (b.c || []).map(v => +v || 0),
        dates:  b.t || [],
      };
    } catch (e) { /* leave null */ }
    volHistCache.set(key, out);
    return out;
  }

  // Render volume bars + average line as an SVG string (modal chart and
  // mover sparklines). Bars are colored by the day's close direction
  // (buy = up day, sell = down day), full strength above the 25-day average
  // and muted below it, with the average as a dashed line. Falls back to the
  // plain volume palette when closes aren't available.
  function volDetailSvg(vols, avgs, closes, w, h) {
    const max = Math.max(...vols, ...avgs.filter(isFinite)) || 1;
    const bw  = w / vols.length;
    const hasDir = Array.isArray(closes) && closes.some(c => c > 0);
    const bars = vols.map((v, i) => {
      const bh   = Math.max(1, v / max * (h - 4));
      const base = !hasDir ? 'var(--volume)'
                 : (i === 0 || closes[i] >= closes[i - 1]) ? 'var(--buy)' : 'var(--sell)';
      const hot  = isFinite(avgs[i]) && v > avgs[i];
      const fill = hot ? base : `color-mix(in srgb, ${base} 28%, var(--bg-elevated))`;
      return `<rect x="${(i * bw + bw * 0.15).toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${bh.toFixed(1)}" rx="1" fill="${fill}"/>`;
    }).join('');
    const pts = avgs.map((a, i) => isFinite(a)
      ? `${(i * bw + bw / 2).toFixed(1)},${Math.min(h - 1, h - a / max * (h - 4)).toFixed(1)}`
      : null).filter(Boolean).join(' ');
    const line = pts ? `<polyline points="${pts}" fill="none" style="stroke:rgba(var(--wash-rgb),.5)" stroke-width="1.4" stroke-linejoin="round" stroke-dasharray="4 3"/>` : '';
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">${bars}${line}</svg>`;
  }

  // Effective trend: extends the strict UPTREND/DOWNTREND/NEUTRAL classification
  // by using confirmation_status for instruments still in a transitioning state.
  // "Neutral — transitioning (rising ribbon)"  → UPTREND
  // "Neutral — transitioning (declining ribbon)" → DOWNTREND
  // Everything else stays as the raw trend_direction value.
  // ── AI filter helpers ────────────────────────────────────────────────────
  function isAI(name) { return aiSet.has(name); }

  // Returns allData filtered by the global AI toggle (and nothing else)
  function getActiveData() {
    return aiFilterActive ? allData.filter(d => isAI(d.instrument_name)) : allData;
  }


  // ── WATCHLIST TAB (2026-09-24, replaces Trends in the nav) ───────────────
  // A price list: every instrument's latest price and its
  // change on the previous close (quotes.json, rebuilt every run), grouped by
  // market, filterable by class, sortable by move — plus the reader's OWN
  // lists, which sync across devices with notes and drawings. A row opens an
  // action sheet: chart in the app, details, add to / remove
  // from a list.
  const WL_KEY = 'sp-watchlists';
  // DIVISIONS (2026-09-24): a list entry beginning with WL_DIV is a heading
  // inside the list ("European markets"), not an instrument — kept in the same
  // array so it moves, syncs and orders exactly like one.
  const WL_DIV = '§';
  const wlIsDiv = x => typeof x === 'string' && x.startsWith(WL_DIV);
  // Take deleted instruments out of every list, and a heading with them when
  // they were all it held. Does not stamp `mod`: every device does the same on
  // its own, so there is nothing to win.
  function wlPrune(store) {
    for (const l of store.lists) {
      if (!Array.isArray(l.items) || !l.items.some(x => DELETED_INSTRUMENTS.includes(x))) continue;
      const groups = [[]];
      l.items.forEach(x => { if (wlIsDiv(x)) groups.push([x]); else groups[groups.length - 1].push(x); });
      l.items = groups.flatMap(g => {
        const kept = g.filter(x => !DELETED_INSTRUMENTS.includes(x));
        return kept.length < g.length && kept.every(wlIsDiv) ? [] : kept;
      });
    }
    return store;
  }
  let wlStore = (() => {
    try { const v = JSON.parse(localStorage.getItem(sk(WL_KEY)) || 'null');
          if (v && Array.isArray(v.lists)) return wlPrune(v); } catch (_) {}
    return { lists: [], mod: 0 };
  })();
  function wlReloadForUser() {
    try { const v = JSON.parse(localStorage.getItem(sk(WL_KEY)) || 'null'); wlStore = v && Array.isArray(v.lists) ? wlPrune(v) : { lists: [], mod: 0 }; }
    catch (_) { wlStore = { lists: [], mod: 0 }; }
  }
  // grp/scope/stack/near/nearWithin came over from the Charts tab with its
  // filters (2026-11-04): Class groups, Signals, MA order and Near MA.
  const wlUi = { cluster: 'all', list: 'all', cls: 'all', grp: '', sector: '', industry: '', q: '', sort: 'group', trend: 'all', ttf: 'D', mode: 'scope',
                 scope: 'all', stack: 'all', near: 'all', nearWithin: 0.5, age: 'all', vol: 'all', range: 'all' };
  let wlEdit = false;   // list edit mode — never persisted
  // MOVE SEVERAL AT ONCE (user, 2026-11-30: "select multiple instruments and
  // move up and down ... that auto scrolls in the direction i am moving in").
  // In Edit list, a tap on a row ticks it; the bar at the bottom moves every
  // ticked row one place per tap, and keeps going while held. The page
  // scrolls with them, so the leading ticked row stays where it is on screen.
  // In memory only; cleared when Edit list closes.
  const wlSel = new Set();
  try { Object.assign(wlUi, JSON.parse(localStorage.getItem('swingpulse-wl-ui') || '{}')); } catch (_) {}
  // DAILY | SIGNAL_TF (user, 2026-12-14; 3H since 2026-12-16): which timeframe
  // the signal filters read. Its two chips start the row's Signals view; they
  // left the search row on 2026-12-25 (user: "messing up my search bar").
  // The intraday-only filters are offered in that mode only. A saved 2H (the
  // signal timeframe 2026-12-12 to 2026-12-16) opens on SIGNAL_TF.
  if (wlUi.ttf === '30m' || wlUi.ttf === '1H' || wlUi.ttf === '2H') wlUi.ttf = SIGNAL_TF;
  if (wlUi.ttf !== 'D' && wlUi.ttf !== SIGNAL_TF) wlUi.ttf = 'D';
  const WL_INTRADAY_SCOPES = new Set(['watch', 'm15sig', 'dxpre', 'dxafter']);
  const wlScopeOk = sc => wlUi.ttf !== 'D' || !WL_INTRADAY_SCOPES.has(sc);
  if (!wlScopeOk(wlUi.scope)) wlUi.scope = 'all';

  const wlCount = l => l.items.filter(x => !wlIsDiv(x) && !HIDDEN_INSTRUMENTS.has(x)).length;

  function wlSave() {
    scheduleWorkBackup();
    wlStore.mod = Date.now();
    storeWork(sk(WL_KEY), JSON.stringify(wlStore), 'watchlists');
    try { syncPush(); } catch (e) { reportFailure('sync push (watchlists)', e); }
  }
  function wlSaveUi() { if (CHART_WIN) return; try { localStorage.setItem('swingpulse-wl-ui', JSON.stringify(wlUi)); } catch (_) {} }
  // THE CHART YOU ARE WORKING ON (user, 2026-11-30: "the tint ... showing the
  // chart i am working on or last worked on"): the Watchlist tints the row of
  // the chart last open on the chart screen. Kept on this device, per user,
  // so it is still there after the app restarts. noteWorkingChart() is called
  // wherever reelLastSeen moves.
  const WL_WORKING_KEY = 'sp-working-chart';
  let wlWorking = (() => { try { return localStorage.getItem(sk(WL_WORKING_KEY)) || ''; } catch (_) { return ''; } })();
  function noteWorkingChart(name) {
    if (!name || name === wlWorking) return;
    wlWorking = name;
    if (CHART_WIN) return;
    try { localStorage.setItem(sk(WL_WORKING_KEY), name); } catch (_) {}
  }
  // MY TRADES (user, 2026-11-30: "if I have a trade in an instrument I also
  // need a way to locate them quickly"). A trade is a Buy or Sell marker on
  // the instrument's chart, any timeframe (the user's choice); the one placed
  // last gives the side. Same reading as the "My Buy / Sell markers" scope.
  // A Position is a trade too (2026-12-11: ▲ / ▼ place Positions), its side
  // read from its target.
  function drawTradeSide(d) {
    if (!d) return '';
    if (d.side === 'buy' || d.side === 'sell') return d.side;
    if (d.kind === 'pos' && Number.isFinite(d.tp) && Number.isFinite(d.p) && d.tp !== d.p) return d.tp > d.p ? 'buy' : 'sell';
    return '';
  }
  function wlTradeSide(name) {
    let best = '', side = '';
    for (const list of Object.values(instChannels[name] || {}))
      for (const d of Array.isArray(list) ? list : [])
        if (drawTradeSide(d)) {
          const k = String(d.made || d.t || '0');
          if (!side || k > best) { best = k; side = drawTradeSide(d); }
        }
    return side;
  }
  // Where an instrument's Buy / Sell markers are: one entry per timeframe.
  // A timeframe the app no longer charts (4H, 30m) still counts, and is named
  // as an old chart: a marker there cannot be reached from any chart.
  const WL_TF_NAME = { '1m': '1m', '2m': '2m', '5m': '5m', '10m': '10m', '15m': '15m', '1H': '1H', '2H': '2H', '3H': '3H', D: 'Daily', W: 'Weekly', M: 'Monthly', Y: 'Yearly' };
  function wlTradeMarks(name) {
    const live = new Set(tabTfs('charts'));
    const out = [];
    for (const [tf, list] of Object.entries(instChannels[name] || {})) {
      const n = (Array.isArray(list) ? list : []).filter(d => drawTradeSide(d)).length;
      if (n) out.push({ tf, n, label: live.has(tf) ? WL_TF_NAME[tf] || tf : `${tf} (old chart)` });
    }
    return out;
  }
  // DELETE FROM THE LIST (user, 2026-11-30: "Some i am finding it difficult to
  // find and delete. Can i have an option to delete them from the list?").
  // Every Buy / Sell marker on every timeframe, old charts included; other
  // drawings stay. channelSave stamps each changed chart, so the deletion
  // syncs to the other devices like a deletion made on the chart.
  function wlDeleteTradeMarks(name) {
    const per = instChannels[name];
    if (!per) return 0;
    let n = 0;
    for (const tf of Object.keys(per)) {
      const list = per[tf];
      if (!Array.isArray(list)) continue;
      const keep = list.filter(d => !drawTradeSide(d));
      if (keep.length !== list.length) { n += list.length - keep.length; per[tf] = keep; }
    }
    if (n) channelSave();
    return n;
  }
  function wlTradeCount() {
    const live = new Set(allData.map(d => d.instrument_name));
    return Object.keys(instChannels).filter(n => live.has(n) && !HIDDEN_INSTRUMENTS.has(n) && wlTradeSide(n)).length;
  }
  // The Trades button: every trade in All markets, nothing else filtered and
  // no search. A second tap puts back the view it replaced.
  let wlTradesBack = null;
  const wlTradesOn = () => wlUi.list === 'all' && wlUi.scope === 'views' && !wlUi.q;
  function wlToggleTrades() {
    if (wlTradesOn()) {
      const back = wlTradesBack; wlTradesBack = null;
      if (back) Object.assign(wlUi, back); else wlUi.scope = 'all';
    } else {
      wlTradesBack = { ...wlUi };
      Object.assign(wlUi, WL_LIST_FILTERS, { list: 'all', scope: 'views', q: '' });
      wlEdit = false;
    }
    wlSaveUi(); renderWatchlist();
    try { window.scrollTo({ top: 0, behavior: 'instant' }); } catch (_) { document.scrollingElement.scrollTop = 0; }
  }
  // FOLDED DIVISIONS (user, 2026-11-29: "an option to minimize these
  // divisions lists"): tapping a division (a list's own heading, or a group
  // in All markets) folds its rows away; tapping again opens it. Kept per
  // list and heading on this device ("<list id>|<heading>"). A search shows
  // every match, folded or not.
  const WL_DIV_FOLD_KEY = 'swingpulse-wl-folded';
  const wlDivFolded = new Set();
  try { const v = JSON.parse(localStorage.getItem(WL_DIV_FOLD_KEY) || '[]'); if (Array.isArray(v)) v.forEach(k => typeof k === 'string' && wlDivFolded.add(k)); } catch (_) {}
  function wlToggleDivFold(key) {
    if (wlDivFolded.has(key)) wlDivFolded.delete(key); else wlDivFolded.add(key);
    try { localStorage.setItem(WL_DIV_FOLD_KEY, JSON.stringify([...wlDivFolded])); } catch (_) {}
  }
  // FILTERS BELONG TO THE LIST (user, 2026-10-30: "when switching between
  // lists the filter must go off and only work within the selected group and
  // not from an old list"). Opening another list switches every filter off;
  // Sort and search stay. The one exception is "Search all markets" on an
  // empty result, which asks for the same filters in All markets (keep).
  const WL_LIST_FILTERS = { cls: 'all', grp: '', sector: '', industry: '', trend: 'all', relation: 'all', cluster: 'all',
                            scope: 'all', stack: 'all', near: 'all', age: 'all', vol: 'all', range: 'all' };
  function wlSetList(id, keep = false) {
    if (id !== wlUi.list && !keep) Object.assign(wlUi, WL_LIST_FILTERS);
    wlUi.list = id; wlEdit = false; wlSaveUi();
  }
  // Newest wins, whole store — lists are edited a few times a week, never
  // concurrently on two devices in any way worth a per-item merge.
  function wlMergeRemote(remote) {
    const r = remote && remote.watchlists;
    if (!r || !Array.isArray(r.lists) || !(r.mod > (wlStore.mod || 0))) return;
    wlStore = wlPrune(r);
    storeWork(sk(WL_KEY), JSON.stringify(wlStore), 'watchlists');
    if (wlOnScreen()) renderWatchlist();
  }

  const WL_CLASSES = [['all', 'All'], ['Index', 'Indices'], ['Equity', 'Stocks'],
                      ['Currency', 'Forex'], ['CcyIndex', 'Ccy Index'], ['Commodity', 'Commodities'], ['Crypto', 'Crypto']];
  const WL_CLASS_COL = { Index: '#3b6fd8', Equity: '#6b5bd6', Currency: '#1f9d8b',
                         Commodity: '#c98a12', Crypto: '#d4602c' };
  // Signals first / Newest signal were the Charts tab's own sorts until it
  // lost its filters (2026-11-04); the reel now follows this order.
  const WL_SORTS = [['group', 'By group'], ['signal', 'Signals first'], ['recent', 'Newest signal'],
                    ['up', 'Top gainers'], ['down', 'Top losers'], ['tlong', 'Longest trend'], ['tmost', 'Most trends'], ['name', 'A–Z']];
  const WL_TRENDS = [['all', 'Any'], ['UPTREND', '▲ Uptrend'], ['DOWNTREND', '▼ Downtrend'], ['NEUTRAL', 'Unavailable']];
  const WL_RELATIONS = [['all', 'Any'], ['aligned', 'Aligned with main trend'], ['minor', 'Minor trend against main']];
  const WL_FILTER_DEFAULTS = { ...WL_LIST_FILTERS, sort: 'group', move: '1d' };
  // FROM THE CHARTS TAB (2026-11-04, user: "move the ones that do not show on
  // the watch list"): the Class groups the Watchlist lacked, the Show scopes
  // (as Signals), and MA order + Near MA (beside Clusters, in MA). Same
  // meanings as on Charts: a group is a matchesSearch() word, as reel.cat was.
  const WL_GROUPS = [['us100', 'US100'], ['us500', 'US500'], ['banks', 'Banks'], ['energy', 'Energy'],
                     ['power', 'Power'], ['tech', 'Tech'], ['semi', 'Semis'], ['ai', 'AI']];
  // ENERGY AND POWER BY SECTOR, NOT BY THE WORD (user, 2026-11-15: "build
  // Power"). The word "energy" also matched the "AI Energy" group, so Energy
  // held power producers and equipment makers. Energy is now the Energy sector
  // plus the energy commodities; Power is every electricity utility by Yahoo's
  // industry label, so a newly added one lands here with no list to keep.
  // Gas, water and waste utilities are in neither. Other groups keep matchesSearch().
  const POWER_INDUSTRIES = new Set(['Utilities - Regulated Electric',
    'Utilities - Independent Power Producers', 'Utilities - Diversified']);
  // AI BY GROUP AND BY NAME, NOT BY THE LETTERS (user, 2026-12-06: "check my
  // watch list called AI, if it has all the AI instruments"). The word "ai"
  // matched 90 rows by spelling (SpAIn35, RetAIl, RAIlroads, AIrlines,
  // BlockchAIn) and missed NVDA, AMD, AVGO, MU, ASML and the other core names,
  // which sit in index groups. AI is now every row of the four AI groups in
  // Instruments.txt (a new one there lands here with no list to keep), plus
  // AI_ALSO: AI names whose group is an index or another theme.
  const AI_GROUPS = new Set(['AI Theme', 'AI Semi', 'AI Infra', 'AI Energy']);
  const AI_ALSO = new Set([
    // chips, chip equipment, AI servers and networking
    'NVDA', 'AMD', 'AVGO', 'MRVL', 'TSM', 'MU', 'ARM', 'INTC', 'MPWR', 'ASML', 'AMAT', 'LRCX',
    'KLAC', 'TER', 'ENTG', 'BESI', 'TOKYOELEC', 'SMCI', 'ANET', 'DELL',
    // AI platforms and hyperscalers
    'MSFT', 'GOOGL', 'AMZN', 'META', 'ORCL', 'PLTR', 'SOFTBANK',
    // neoclouds still grouped as bitcoin miners / crypto
    'IREN', 'WULF', 'HUT', 'GALAXY',
    // AI power and data centres
    'CEG', 'ETN', 'EQIX',
    // XM's AI index
    'AI_INDX',
  ]);
  const WL_GROUP_MATCH = {
    energy: d => d.sector === 'Energy' || (d.sector === 'Commodities' && d.industry === 'Energy'),
    power: d => POWER_INDUSTRIES.has(d.industry),
    ai: d => AI_GROUPS.has((d.group || '').trim()) || AI_ALSO.has(d.instrument_name),
  };
  const wlGroupMatches = (d, grp) => (WL_GROUP_MATCH[grp] ? WL_GROUP_MATCH[grp](d) : matchesSearch(d, grp));
  const WL_SCOPES = [['all', 'Everything'], ['views', 'My Buy / Sell markers'], ['views-buy', 'My Buy markers'],
    ['views-sell', 'My Sell markers'], ['today', 'Fired today'], ['signal', 'Any open signal'], ['buy', 'Buys only'],
    ['sell', 'Sells only'], ['watch', `Minor ${SIGNAL_TF} swings`], ['m15sig', `${SIGNAL_TF} B1 / S1 · 2 sessions`],
    ['dxpre', `${SIGNAL_TF} touched a Daily MA`], ['dxafter', `${SIGNAL_TF} crossed a Daily MA`]];
  const WL_SCOPE_SHORT = { views: 'My markers', 'views-buy': 'My buys', 'views-sell': 'My sells',
                           today: 'Today', signal: 'Signals', buy: 'Buys', sell: 'Sells',
                           watch: `Minor ${SIGNAL_TF}`, m15sig: `${SIGNAL_TF} B1/S1`, dxpre: `${SIGNAL_TF} touched`, dxafter: `${SIGNAL_TF} crossed` };
  const WL_STACKS = [['all', 'Any'], ['bull', 'Bull 50›250›500'], ['bear', 'Bear 500›250›50'], ['mixed', 'Mixed'],
    ['near', 'Near cross'], ['fresh', 'Just flipped']];
  const WL_STACK_SHORT = { bull: 'MA bull', bear: 'MA bear', mixed: 'MA mixed', near: 'MA near cross', fresh: 'MA flipped' };
  // TREND AGE, VOLUME, DAILY RANGE (user, 2026-12-30). Age: the trend running now
  // in trends.json, calendar days. Volume: the last daily bar against its 25-day
  // average (volume_spike_flag only means above it). Range: atr_pct, the usual
  // daily move. [id, label, from, below]
  const WL_AGES = [['all', 'Any'], ['new', 'Under 3 months', 0, 91], ['mid', '3–12 months', 91, 365], ['y1', '1–2 years', 365, 730], ['y2', 'Over 2 years', 730, Infinity]];
  const WL_VOLS = [['all', 'Any'], ['x1', 'Above average', 1, Infinity], ['x15', '1.5× average', 1.5, Infinity], ['x2', '2× average', 2, Infinity]];
  const WL_RANGES = [['all', 'Any'], ['calm', 'Under 1.5%', 0, 1.5], ['mid', '1.5–3%', 1.5, 3], ['big', '3–5%', 3, 5], ['wild', 'Over 5%', 5, Infinity]];
  const WL_BANDS = {
    age: [WL_AGES, d => (trendsData[d.instrument_name] || [])[0]?.days],
    vol: [WL_VOLS, d => +d.volume > 0 && +d.volume_average > 0 ? d.volume / d.volume_average : NaN],
    range: [WL_RANGES, d => +d.atr_pct > 0 ? +d.atr_pct : NaN],
  };
  const wlBand = (k, id) => WL_BANDS[k][0].find(([v]) => v === id && v !== 'all');
  const WL_NEARS = [['all', 'Any'], ['D', 'Daily MA'], ['W', 'Weekly MA'], ['M', 'Monthly MA'], ['any', 'D, W or M']];
  // Scopes and Near MA that read the chart index (built for the Charts reel).
  const WL_EV_KEY = { m15sig: 's', dxpre: 'p', dxafter: 'a' };

  // ONE ROW, FIVE VIEWS (user, 2026-10-29: "remove class, sector, trend,
  // clusters and put them in a dropdown menu with all markets"). The
  // dropdown at the start of the row picks what the row holds: the lists
  // (All markets and the reader's own) or one filter's choices, scrolling
  // sideways. A filter set in another view still applies, so the menu names
  // each one's value and the dropdown counts how many are set.
  const WL_MODES = [['sort', 'Sort'], ['scope', 'Signals'], ['trend', 'Trend'], ['cls', 'Class'], ['sector', 'Sector'], ['cluster', 'MA'], ['moves', 'Moves']];
  if (!WL_MODES.some(([k]) => k === wlUi.mode)) wlUi.mode = 'scope';
  // What clears each part, for the row's removable chips.
  const WL_UNSET = { sort: { sort: 'group', move: '1d' }, scope: { scope: 'all' }, trend: { trend: 'all', relation: 'all', age: 'all' }, cls: { cls: 'all', grp: '' },
                     sector: { sector: '', industry: '' }, cluster: { cluster: 'all', stack: 'all', near: 'all' }, moves: { vol: 'all', range: 'all' } };
  // SMART FILTERS (user, 2026-12-25): the questions asked most, one tap each.
  // [id, label, what it sets, the part of the menu it belongs to]
  const WL_SMART = [['today', 'New today', { scope: 'today', ttf: 'D' }, 'scope'],
    ['sig3', `${SIGNAL_TF} B1 / S1`, { scope: 'm15sig', ttf: SIGNAL_TF }, 'scope'],
    ['near', 'Near an MA', { near: 'any' }, 'cluster'], ['fresh', 'MAs just flipped', { stack: 'fresh' }, 'cluster'],
    ['up', '▲ Uptrend', { trend: 'UPTREND' }, 'trend'], ['down', '▼ Downtrend', { trend: 'DOWNTREND' }, 'trend'],
    ['gain', 'Top gainers', { sort: 'up' }, 'sort'], ['lose', 'Top losers', { sort: 'down' }, 'sort']];
  const wlSmartOn = p => Object.entries(p).every(([k, v]) => wlUi[k] === v);
  // The ones that are on come first. A chip that would show nothing is left
  // out. A filter set in the menu that no smart chip stands for gets its own
  // chip with an ✕, so nothing narrows the list out of sight.
  function wlSmartHtml() {
    const vals = { ...wlModeValues(), sort: wlSortValue().join('') };
    const on = [], off = [], covered = new Set();
    const nTrades = wlTradeCount(), tradesOn = wlTradesOn();
    if (tradesOn) covered.add('scope');
    if (nTrades || tradesOn) (tradesOn ? on : off).push(`<button type="button" class="lg-chip${tradesOn ? ' on' : ''}" id="wl2Trades" aria-pressed="${tradesOn}">My trades <b>${nTrades}</b></button>`);
    WL_SMART.forEach(([id, label, patch, part]) => {
      const is = wlSmartOn(patch), c = part === 'sort' ? null : wlCountWith(patch);
      if (!is && c === 0) return;
      const setInPart = Object.entries(WL_UNSET[part]).filter(([k, v]) => k !== 'move' && (wlUi[k] || v) !== v).length;
      if (is && setInPart === 1 && !(part === 'sort' && (wlUi.move || '1d') !== '1d')) covered.add(part);
      else if (is) return;   // the menu holds more than this chip says: its own chip below
      (is ? on : off).push(`<button type="button" class="lg-chip${is ? ' on' : ''}" data-wl-smart="${id}" aria-pressed="${is}">${label}${c == null ? '' : ` <b>${c}</b>`}</button>`);
    });
    WL_MODES.forEach(([k]) => { if (vals[k] && !covered.has(k)) on.push(`<button type="button" class="lg-chip on" data-wl-unset="${k}" aria-label="Remove ${escText(vals[k])}">${escText(vals[k])} <i aria-hidden="true">✕</i></button>`); });
    return on.concat(off).join('');
  }

  // What each view's filter is set to ('' when it is not), for the menu.
  function wlModeValues() {
    const pick = (list, k) => (list.find(([v]) => v === k) || [, k])[1];
    const trend = [];
    if (wlUi.trend && wlUi.trend !== 'all')
      trend.push({ UPTREND: '▲ Up', DOWNTREND: '▼ Down', NEUTRAL: 'Trend n/a' }[wlUi.trend] || wlUi.trend);
    if (wlUi.relation && wlUi.relation !== 'all') trend.push(wlUi.relation === 'aligned' ? `${SIGNAL_TF} aligned` : `${SIGNAL_TF} minor`);
    const cur = wlStore.lists.find(l => l.id === wlUi.list);
    const cls = [], ma = [], moves = [];
    if (wlBand('age', wlUi.age)) trend.push('Age ' + wlBand('age', wlUi.age)[1].toLowerCase());
    if (wlBand('vol', wlUi.vol)) moves.push('Volume ' + wlBand('vol', wlUi.vol)[1].toLowerCase());
    if (wlBand('range', wlUi.range)) moves.push('Range ' + wlBand('range', wlUi.range)[1].toLowerCase());
    if (wlUi.cls && wlUi.cls !== 'all') cls.push(pick(WL_CLASSES, wlUi.cls));
    if (wlUi.grp) cls.push(pick(WL_GROUPS, wlUi.grp));
    if (wlUi.cluster && wlUi.cluster !== 'all') ma.push(CLUSTER_SHORT[wlUi.cluster] || wlUi.cluster);
    if (wlUi.stack && wlUi.stack !== 'all') ma.push(WL_STACK_SHORT[wlUi.stack] || wlUi.stack);
    if (wlUi.near && wlUi.near !== 'all') ma.push('Near ' + ({ D: 'D', W: 'W', M: 'M', any: 'D/W/M' }[wlUi.near] || wlUi.near) + ' MA');
    return {
      lists: cur ? cur.name : 'All markets',
      cls: cls.join(' · '),
      sector: sectorDropValue(wlUi.sector, wlUi.industry).join(''),
      trend: trend.join(' · '),
      // The timeframe is named where the filter reads one and does not say so.
      scope: wlUi.scope && wlUi.scope !== 'all' ? (['today', 'signal', 'buy', 'sell'].includes(wlUi.scope) ? (wlUi.ttf === 'D' ? 'Daily ' : `${SIGNAL_TF} `) : '') + (WL_SCOPE_SHORT[wlUi.scope] || wlUi.scope) : '',
      cluster: ma.join(' · '),
      moves: moves.join(' · '),
    };
  }
  function wlSortValue() {
    const mv = { up: 'Gainers ', down: 'Losers ' }[wlUi.sort];
    return wlUi.sort && wlUi.sort !== 'group' ? [mv ? mv + moveLbl(wlUi.move) : { name: 'A–Z', signal: 'Signals', recent: 'Newest', tlong: 'Longest trend', tmost: 'Most trends' }[wlUi.sort] || wlUi.sort] : [];
  }

  // The row's chips for the current view. data-wl-step marks the ones a
  // sideways swipe on the list steps through.
  function wlRowHtml(lists) {
    const pill = (on, attrs, label, extra = '') => `<button class="wl2-pill${extra}${on ? ' on' : ''}" ${attrs}>${label}</button>`;
    const sep = t => `<span class="wl2-sep">${t}</span>`;
    return wlRowChips(pill, sep, lists);
  }
  function wlRowChips(pill, sep, lists) {
    // COUNTS ON EVERY CHIP (user, 2026-11-04: "a number next to it to show how
    // many instruments are in a list"): how many the list in view would show
    // with that chip picked and every other filter as it is.
    const n = patch => { const c = wlCountWith(patch); return c == null ? '' : ` <span class="wl2-n">${c}</span>`; };
    const bands = (key, title) => sep(title) + WL_BANDS[key][0].map(([k, l]) => pill((wlUi[key] || 'all') === k, `data-wl-band="${key}:${k}"`, l + n({ [key]: k }))).join('');
    if (lists) return wlListChips(lists);
    if (wlUi.mode === 'sort')
      return WL_SORTS.map(([k, l]) => pill(wlUi.sort === k, `data-wl-sort="${k}"`, l)).join('')
        + (wlUi.sort === 'up' || wlUi.sort === 'down' ? sep('Move over') + MOVE_SORT_PERIODS.map(([k, l]) => pill((wlUi.move || '1d') === k, `data-wl-move="${k}"`, l, ' wl2-sub')).join('') : '')
        + (wlUi.sort !== 'group' ? sep('Divisions') + [['', 'On'], ['1', 'Off']].map(([k, l]) => pill(!!wlUi.flat === !!k, `data-wl-flat="${k}" aria-pressed="${!!wlUi.flat === !!k}"`, l, ' wl2-sub')).join('') : '');
    if (wlUi.mode === 'cls')
      return WL_CLASSES.map(([k, l]) => pill(wlUi.cls === k && (k !== 'all' || !wlUi.grp), `data-wl-cls="${k}" data-wl-step`,
          l + n(k === 'all' ? { cls: 'all', grp: '' } : { cls: k }))).join('')
        + sep('Groups') + WL_GROUPS.map(([k, l]) => pill(wlUi.grp === k, `data-wl-grp="${k}"`, l + n({ grp: k }))).join('');
    if (wlUi.mode === 'sector') {
      // A picked sector opens its industries right after it, in the row.
      const { sectors, industries } = sectorLists(wlUi.sector);
      return pill(!wlUi.sector, 'data-wl-sector="" data-wl-step', 'All')
        + sectors.map(([s, n]) => pill(s === wlUi.sector, `data-wl-sector="${escText(s)}" data-wl-step`, `${escText(s)} <span class="wl2-n">${n}</span>`)
          + (s === wlUi.sector ? pill(!wlUi.industry, 'data-wl-industry=""', 'Any industry', ' wl2-sub')
            + industries.map(([v, m]) => pill(v === wlUi.industry, `data-wl-industry="${escText(v)}"`, `${escText(v)} <span class="wl2-n">${m}</span>`, ' wl2-sub')).join('') : '')).join('');
    }
    if (wlUi.mode === 'trend')
      return sep('Daily') + WL_TRENDS.map(([k, l]) => pill(wlUi.trend === k, `data-wl-trend="${k}" data-wl-step`, l + n({ trend: k }))).join('')
        + sep(SIGNAL_TF) + WL_RELATIONS.map(([k, l]) => pill((wlUi.relation || 'all') === k, `data-wl-relation="${k}"`, ({ all: 'Any', aligned: 'Aligned', minor: 'Minor against' }[k] || l) + n({ relation: k }))).join('')
        + bands('age', 'Daily trend age');
    if (wlUi.mode === 'moves') return bands('vol', 'Volume, last daily bar') + bands('range', 'Usual daily range');
    if (wlUi.mode === 'scope')
      return [['D', 'Daily'], [SIGNAL_TF, SIGNAL_TF]].map(([k, l]) => pill(wlUi.ttf === k, `data-wl-ttf="${k}" aria-pressed="${wlUi.ttf === k}"`, l, ' wl2-sub')).join('')
        + sep('Show') + WL_SCOPES.filter(([k]) => wlScopeOk(k)).map(([k, l]) => pill((wlUi.scope || 'all') === k, `data-wl-scope="${k}" data-wl-step`, l + n({ scope: k }))).join('');
    if (wlUi.mode === 'cluster')
      return sep('Clusters') + `<span class="wl2-cscope" data-cluster-scope="watchlist">`
        + CLUSTER_OPTIONS.map(([k, l]) => pill(wlUi.cluster === k, `data-cluster-mode="${k}" data-wl-step`, (k === 'all' ? 'Any' : l) + n({ cluster: k }))).join('')
        + sep('Width') + [[0.25, 'Tight ¼'], [0.5, 'Mid ½'], [1, 'Wide 1']].map(([v, l]) => pill(clusterWidth === v, `data-cluster-width="${v}"`, l)).join('')
        + '</span>'
        + sep('Order D') + WL_STACKS.map(([k, l]) => pill((wlUi.stack || 'all') === k, `data-wl-stack="${k}"`, l + n({ stack: k }))).join('')
        + sep('Near MA') + WL_NEARS.map(([k, l]) => pill((wlUi.near || 'all') === k, `data-wl-near="${k}"`, l + n({ near: k }))).join('')
        + sep('Within') + [[0.5, '½ day'], [1, '1 day']].map(([v, l]) => pill(+wlUi.nearWithin === v, `data-wl-within="${v}"`, l)).join('');
    return '';
  }
  function wlListChips(lists) {
    return [`<button class="wl2-pill${wlUi.list === 'all' ? ' on' : ''}" data-wl-list="all" data-wl-step>All markets <span class="wl2-n">${wlAllCount()}</span></button>`]
      .concat(lists.map(l => `<button class="wl2-pill${wlUi.list === l.id ? ' on' : ''}" data-wl-list="${escText(l.id)}" data-wl-step>${escText(l.name)} <span class="wl2-n">${wlCount(l)}</span></button>`))
      // Edit / Done are not in this row any more (user, 2026-12-03: "way
      // out ... I scroll up then sideways"): Edit sits beside the dropdown
      // (#wl2EditBtn) and at the end of the list, Done in the bottom bar.
      .concat([`<button class="wl2-pill wl2-new" data-wl-new>+ New list</button>`]).join('');
  }
  // The filter menu under the glass button: a tab per part, its choices, Reset
  // and a button that says how many instruments are left.
  function wlRenderFilterMenu() {
    const box = document.getElementById('wl2FilterBody');
    if (!box) return;
    const vals = { ...wlModeValues(), sort: wlSortValue().join('') };
    const c = wlStore.lists.find(l => l.id === wlUi.list);
    wlCountBase = { cur: c, rows: wlBaseRows(c) };
    box.innerHTML = wlRowHtml(null);
    const left = wlCountWith({});
    wlCountBase = null;
    document.getElementById('wl2ModeOpts').innerHTML = WL_MODES.map(([k, l]) =>
      `<button type="button" class="lg-tab${wlUi.mode === k ? ' on' : ''}${vals[k] ? ' set' : ''}" data-wl-mode="${k}" aria-pressed="${wlUi.mode === k}">${l}</button>`).join('');
    document.querySelector('#wl2MenuFilter [data-wl-done]').textContent = left == null ? 'Show' : `Show ${left}`;
    document.getElementById('wl2Clear').disabled = !WL_MODES.some(([k]) => vals[k]);
  }

  // ── FILTER DROPDOWNS (2026-10-18; user: "neat drop down designs that fit
  // and complement" — a bottom sheet tried first felt clumsy) ─────────────
  // Watchlist and Charts: ONE row of small dropdown buttons. A button shows
  // its value when set ("Trend ▲ Up", or a count when several are); its
  // menu (.fdrop-menu, body level so nothing clips it) opens under it.
  // Options apply as they are tapped.
  function fdropClose() {
    document.querySelectorAll('.fdrop-menu:not([hidden])').forEach(m => { m.hidden = true; });
    document.querySelectorAll('.fdrop-btn.open').forEach(b => { b.classList.remove('open'); b.setAttribute('aria-expanded', 'false'); });
  }
  function fdropPlace(btn, menu) {
    const r = btn.getBoundingClientRect(), vw = document.documentElement.clientWidth;
    const nav = document.getElementById('bottomNav');
    const nr = nav ? nav.getBoundingClientRect() : null;   // only a bar at the bottom takes room
    const floor = nr && nr.height && nr.top > innerHeight / 2 ? nr.top : window.innerHeight;
    // A button low on the screen (Alerts on a laptop): the menu opens above it.
    const up = floor - r.bottom < 340 && r.top > floor - r.bottom;
    menu.style.maxHeight = Math.max(160, up ? r.top - 76 : floor - r.bottom - 16) + 'px';
    menu.style.left = Math.max(10, Math.min(r.left, vw - menu.offsetWidth - 10)) + 'px';
    menu.style.top = up ? 'auto' : (r.bottom + 6) + 'px';
    menu.style.bottom = up ? (window.innerHeight - r.top + 6) + 'px' : '';
  }
  function fdropOpen(btn) {
    const menu = document.getElementById(btn.dataset.fdrop);
    if (!menu) return;
    fdropClose();
    menu.hidden = false;
    if (menu.id === 'wl2MenuFilter') wlRenderFilterMenu();
    btn.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
    fdropPlace(btn, menu);
    menu.scrollTop = 0;
  }
  (function fdropWire() {
    document.addEventListener('click', e => {
      // composedPath, not closest(): a pick re-renders its menu's options,
      // so by now e.target can be detached and would read as a tap outside.
      const path = e.composedPath();
      const btn = path.find(n => n.classList && n.classList.contains('fdrop-btn'));
      if (btn) return btn.classList.contains('open') ? fdropClose() : fdropOpen(btn);
      const menu = path.find(n => n.classList && n.classList.contains('fdrop-menu'));
      if (!menu) return fdropClose();
      // A pick in a single-choice menu closes it, as a native menu does.
      if (menu.hasAttribute('data-fdrop-autoclose') && path.some(n => n.tagName === 'BUTTON')) fdropClose();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') fdropClose(); });
    window.addEventListener('resize', fdropClose);
    // Anything scrolling under an open menu (the page, the reel, the button
    // row) would leave it floating in the wrong place — except the menu itself.
    // The button row itself scrolling sideways just carries the menu along.
    document.addEventListener('scroll', e => {
      const t = e.target;
      if (t.closest && t.closest('.fdrop-menu')) return;
      // The Watchlist's filter button stays put (sticky), and each pick redraws the list under it.
      if (document.querySelector('#wl2MenuFilter:not([hidden])')) return;
      if (t.id === 'wl2Smart' || t.id === 'wl2Lists') return;
      if (t.classList && t.classList.contains('al-feed')) return;   // its button is above it
      const btn = t.classList && t.classList.contains('fdrop-row') && t.querySelector('.fdrop-btn.open');
      const menu = btn && document.getElementById(btn.dataset.fdrop);
      if (menu) fdropPlace(btn, menu); else fdropClose();
    }, { capture: true, passive: true });
  })();

  // The main trend as an arrow after the name; the words and the MA cluster are in the sheet.
  const wlTrendMark = d => { const m = d && SPTrendContext.context(d, channelTrend).main;
    return m === 'UPTREND' ? '<i class="wl2-tr up" title="Main trend up">▲</i>' : m === 'DOWNTREND' ? '<i class="wl2-tr down" title="Main trend down">▼</i>' : ''; };
  function wlBadge(name, cls) {
    const digits = (String(name).match(/\d+/) || [''])[0];
    const txt = digits && digits.length <= 3 ? digits : String(name).replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase();
    return `<span class="wl2-badge" style="background:${WL_CLASS_COL[cls] || '#555'}">${escText(txt)}</span>`;
  }

  function wlQuote(name) {
    const q = quotesData && quotesData.q && quotesData.q[name];
    if (!q || q.p == null) return null;
    // A live print newer than the run's price wins (wlLive, polled below).
    const L = wlLive[name];
    const runMs = freshness.timestamp(q.t);
    const useLive = L && (runMs == null || L.t * 1000 >= runMs);
    const p = useLive ? L.p : q.p;
    const was = q.ps || q.pc;      // `ps`: a future that changed contract, on today's one
    const ch = was ? p - was : null;
    return { p, ch, pct: was ? (p / was - 1) * 100 : null, refs: q.r || null, t: useLive ? L.t : q.t,
             live: !!useLive, age: useLive ? (Date.now() / 1000 - L.t) / 60 : null };
  }

  // ── LIVE PRICES (2026-09-24) ─────────────────────────────────────────────
  // While the Watchlist is on screen and the page is visible, the rows in view
  // (plus a screen either side) are re-priced through the
  // cron Worker's /live relay (Yahoo spark; the browser cannot call Yahoo).
  // Crypto comes from its exchange, the relay only when that fails (2026-12-28).
  // quotes.json says what to poll: `y` (shifted by `b` to spot/cash) and the
  // unshifted reference `yc`; whichever printed more recently is used. A
  // print's age is shown honestly: futures run 10 min behind, European
  // exchanges 15; a market with no print for an hour reads "closed".
  const WL_LIVE_URL = 'https://swingpulse-cron.xabilon18.workers.dev/live';
  const WL_BARS_URL = 'https://swingpulse-cron.xabilon18.workers.dev/bars';   // 15m bars, reelFillLiveBars
  const WL_HIST_URL = 'https://swingpulse-cron.xabilon18.workers.dev/hist';   // 1m and 5m bars, reelLoadLive
  let wlLiveAt = 0, wlLiveUnavailable = false;
  // The Charts tab polls the same feed for the charts in view, so the price
  // beside each chart's name stays current (2026-11-23, chartPaintLive).
  // ARE LIVE PRICES COMING IN: one small dot after the time in the date box,
  // green while they are, amber when a check fails (user, 2026-12-25: "a small
  // detail in what we already have now"; a second line there was refused).
  // The hourly data's dot sits right above it. A tap on the box has both times.
  function livePriceDot(ok) {
    wlLiveUnavailable = !ok;
    document.getElementById('dateBadge').dataset.live = ok ? 'ok' : 'late';
  }
  const livePrices = modules.livePrices.create({
    url: WL_LIVE_URL, getQuotes: () => quotesData,
    getVisibleNames: () => currentTab === 'charts' ? [...new Set([...chartVisibleNames(), ...(desktopChart.split === 'watchlist' ? wlVisibleNames() : desktopChart.split === 'scanner' ? alVisibleNames() : [])])].slice(0, 90) : currentTab === 'scanner' ? alVisibleNames() : wlVisibleNames(),
    isActive: () => ['watchlist', 'charts', 'scanner'].includes(currentTab) && !document.hidden,
    onUpdate: (names, at) => { wlLiveAt = at; livePriceDot(true); reelSeenAdd(names); livePaint(names); quotesWake(false); },
    onUnavailable: names => { livePriceDot(false); livePaint(names); quotesWake(false); },
  });
  // NO OLD PRICE ON OPENING (user, 2026-12-03: "When app opens it shows old
  // price before it updates"). Opening the app showed the run's price (up to
  // an hour old) until the first /live answer; coming back to it after a
  // while showed the price from when it was last looked at. While prices are
  // "waking" the body carries `quotes-waking` and CSS covers the price and
  // change cells (Watchlist rows, chart header %, desktop list) with a
  // placeholder. It lifts when the first poll answers, or fails (the known
  // price then shows with its age tag, as before), or after
  // QUOTES_WAKE_MAX_MS if no poll runs at all. Waking: the first data load,
  // and the page coming back after being hidden for a poll interval or more.
  const QUOTES_WAKE_MAX_MS = 8000, QUOTES_WAKE_HIDDEN_MS = 30000;
  let quotesWakeT = 0, quotesHiddenAt = 0;
  function quotesWake(on) {
    clearTimeout(quotesWakeT);
    document.body.classList.toggle('quotes-waking', on);
    if (on) quotesWakeT = setTimeout(() => quotesWake(false), QUOTES_WAKE_MAX_MS);
  }
  function livePaint(names) { if (currentTab === 'charts') { chartPaintLive(names); if (desktopChart.split === 'watchlist') wlPaintLive(names); else if (desktopChart.split === 'scanner') alPaintLive(names); } else if (currentTab === 'scanner') alPaintLive(names); else wlPaintLive(names); }
  const wlLive = livePrices.quotes;
  function wlVisibleNames() {
    const h = window.innerHeight || 800;
    return [...document.querySelectorAll('#wl2Body .wl2-row')].filter(r => {
      const b = r.getBoundingClientRect();
      return b.bottom > -h && b.top < 2 * h;
    }).map(r => r.dataset.wlRow).filter((n, i, a) => a.indexOf(n) === i).slice(0, 90);
  }
  async function wlPollLive() { return livePrices.poll(); }
  function quoteInfo(name) {
    const d = allData.find(row => row.instrument_name === name) || {};
    const q = quotesData && quotesData.q && quotesData.q[name] || {};
    // `oh`: the broker's own hours when the price comes from Capital.com.
    return { assetClass: d.asset_class || '', symbol: q.yc || q.y || d.ticker || '', hours: q.oh || null };
  }
  // The count of what the list shows, then the quotes' age.
  function wlAsOfLine() {
    const n = wlShown.length;
    return (wlShownPending ? '' : `${n} instrument${n === 1 ? '' : 's'} · `) + wlAsOfText();
  }
  function wlAsOfText() {
    const data = freshness.dataset(summaryData.fetched_at, false);
    const checked = wlLiveAt ? 'Quotes checked ' + freshness.time(wlLiveAt) : 'Quotes load with published data';
    return (wlLiveUnavailable ? 'Quote feed unavailable · retrying every 30s' : checked) + ' · ' + data.label;
  }
  function wlAgeTag(x, name) {
    if (!x) return '<span class="wl2-tag">No quote</span>';
    const state = freshness.quote(x.t, quoteInfo(name));
    return `<span class="wl2-tag quote-${state.state}" title="${escText(state.detail)}">${escText(state.label)}</span>`;
  }

  // Sorted by a longer period, a row also shows that period's live move, or
  // the order would not match any number on screen. Repainted with the price.
  function wlMoveTag(d, p) {
    const v = liveMovePct(d, p);
    return `<span class="wl2-move${v == null ? '' : v > 0 ? ' up' : v < 0 ? ' down' : ''}">${moveLbl(p)} ${v == null ? '—' : wlFmtPct(v)}</span>`;
  }

  // LONGEST TREND / MOST TRENDS (user, 2026-12-30: the old Trends tab "would tell
  // me the number of trends, and then the longest"): Daily, from trends.json,
  // which the app already loads. Days are calendar days. Under either sort a
  // row shows the count, the longest and the date it started.
  function wlTrendStat(d) {
    const segs = trendsData[d.instrument_name] || [];
    return segs.length ? { n: segs.length, top: segs.reduce((a, b) => b.days > a.days ? b : a) } : null;
  }
  function wlTrendTag(d) {
    const s = wlTrendStat(d);
    if (!s) return '<span class="wl2-trend">No trend history</span>';
    const up = s.top.direction === 'UPTREND';
    return `<span class="wl2-trend">${s.n} trend${s.n === 1 ? '' : 's'} · longest <b class="${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${s.top.days.toLocaleString('en-US')}d</b> from ${trendDay(s.top.start)}</span>`;
  }
  function trendDay(day) {
    return new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  function sortByTrend(rows, mode) {
    const at = new Map(rows.map(d => [d, wlTrendStat(d)]));
    const val = s => mode === 'tmost' ? [s.n, s.top.days] : [s.top.days, s.n];
    rows.sort((a, b) => {
      const x = at.get(a), y = at.get(b);
      if (!x || !y) return !x - !y || a.instrument_name.localeCompare(b.instrument_name);
      const p = val(x), q = val(y);
      return q[0] - p[0] || q[1] - p[1] || a.instrument_name.localeCompare(b.instrument_name);
    });
  }

  // Re-price rows in place — no re-render, so scroll position and taps survive.
  function wlPaintLive(names) {
    // querySelectorAll: an instrument in two groups (USDX) has two rows.
    names.forEach(n => document.querySelectorAll(`#wl2Body .wl2-row[data-wl-row="${CSS.escape(n)}"]`).forEach(row => {
      const x = wlQuote(n);
      if (!x) return;
      row.title = freshness.quote(x.t, quoteInfo(n)).detail;
      const pe = row.querySelector('.wl2-price'), ce = row.querySelector('.wl2-chg'), te = row.querySelector('.wl2-tagslot');
      if (pe) pe.textContent = wlFmtPrice(x.p);
      if (ce) {
        ce.textContent = wlChgText(x);
        ce.className = 'wl2-chg' + (x.ch > 0 ? ' up' : x.ch < 0 ? ' down' : '');
      }
      if (te) te.innerHTML = wlAgeTag(x, n);
      const me = row.querySelector('.wl2-move');
      if (me) me.outerHTML = wlMoveTag(allData.find(d => d.instrument_name === n), wlUi.move);
    }));
    const a = document.getElementById('wl2AsOf');
    if (a) { a.textContent = wlAsOfLine(); wlHeadSync(); }
    refreshFreshnessLabels();
  }

  // TODAY'S CHANGE ON THE CHART HEADER (user, 2026-11-23: "price change in
  // percentage green up red negative or down and also on the right"): the
  // right end of the card's name line, and of the full-screen line under the
  // ticker, show wlQuote's % change on the previous close, the Watchlist
  // row's number (newest of /live and quotes.json), green up, red down. The
  // charts in view (a screen either side, and the one open full screen) are
  // re-priced every 30s while Charts is on screen. It replaced the price shown
  // there on 2026-11-23 (#250): the user wanted the change, not the price.
  function chartChgClass(x) { return 'reel-chg' + (x && x.pct > 0 ? ' up' : x && x.pct < 0 ? ' down' : ''); }
  function chartHeadChangeHtml(name) {
    const x = wlQuote(name), ok = x && x.pct != null;
    const title = ok ? 'Today on the previous close · ' + freshness.quote(x.t, quoteInfo(name)).detail : '';
    return `<span class="${chartChgClass(x)}" data-live-chg="${escText(name)}"${ok ? ` title="${escText(title)}"` : ' hidden'}>${ok ? escText(wlFmtPct(x.pct)) : ''}</span>`;
  }
  function chartVisibleNames() {
    const h = window.innerHeight || 800;
    const names = [...document.querySelectorAll('#chartReel .reel-card:not(.reel-shell)')].filter(c => {
      const b = c.getBoundingClientRect();
      return b.bottom > -h && b.top < 2 * h;
    }).map(c => c.dataset.name);
    if (chartFullName) names.unshift(chartFullName);
    return names.filter((n, i, a) => n && a.indexOf(n) === i).slice(0, 20);
  }
  function chartPaintLive(names) {
    reelRepaintLiveForming(names);
    names.forEach(n => document.querySelectorAll(`[data-live-chg="${CSS.escape(n)}"]`).forEach(el => {
      const x = wlQuote(n);
      if (!x || x.pct == null) return;
      el.hidden = false;
      el.title = 'Today on the previous close · ' + freshness.quote(x.t, quoteInfo(n)).detail;
      const txt = wlFmtPct(x.pct), cls = chartChgClass(x);
      if (el.textContent !== txt) {
        el.textContent = txt;
        el.className = cls;
        void el.offsetWidth; el.classList.add('flash');
      } else if (!el.className.startsWith(cls)) el.className = cls;
    }));
  }

  function wlLiveStart() { livePrices.start(); }
  function wlLiveStop() { livePrices.stop(); }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { quotesHiddenAt = Date.now(); wlLiveStop(); return; }
    if (quotesHiddenAt && Date.now() - quotesHiddenAt >= QUOTES_WAKE_HIDDEN_MS && quotesData) quotesWake(true);
    if (['watchlist', 'charts', 'scanner'].includes(currentTab)) wlLiveStart();
  });

  // PULL DOWN TO UPDATE (user, 2026-09-27: "by pulling down the screen instead
  // of waiting"). At the top of the Watchlist, drag down past WL_PULL_AT and
  // let go: the rows are re-priced now and the 30s clock restarts from here.
  // A strip opens above the list as you pull and holds "Updating…" until the
  // prices land. Not while reordering a list (that drag is the grip's).
  const WL_PULL_AT = 64, WL_PULL_MAX = 96;
  async function wlRefreshNow() {
    wlLiveStop();
    while (livePrices.busy) await new Promise(r => setTimeout(r, 100));
    const before = wlLiveAt;
    await wlPollLive();
    if (wlOnScreen() && !document.hidden) wlLiveStart();
    return wlLiveAt !== before;
  }
  (function wlPullWire() {
    const pane = document.getElementById('pane-watchlist');
    if (!pane) return;
    const strip = document.createElement('div');
    strip.className = 'wl-pull';
    strip.innerHTML = '<span class="wl-pull-ico">↓</span><span class="wl-pull-txt"></span>';
    // Under the lists, search and filters: they stay put while it opens (user, 2026-12-25).
    document.getElementById('wl2Head').after(strip);
    const ico = strip.firstChild, txt = strip.lastChild;
    let y0 = null, x0 = 0, dist = 0, busy = false;
    const show = (h, label, cls) => {
      strip.style.height = h + 'px';
      strip.className = 'wl-pull' + (cls ? ' ' + cls : '');
      txt.textContent = label;
    };
    pane.addEventListener('touchstart', ev => {
      if (busy || ev.touches.length !== 1 || wlScrollY() > 0) { y0 = null; return; }
      if (pane.querySelector('.wl2-editing') || ev.target.closest('input, select, textarea')) { y0 = null; return; }
      y0 = ev.touches[0].clientY; x0 = ev.touches[0].clientX; dist = 0;
      strip.style.transition = 'none';
    }, { passive: true });
    pane.addEventListener('touchmove', ev => {
      if (y0 == null) return;
      const dy = ev.touches[0].clientY - y0, dx = ev.touches[0].clientX - x0;
      if (wlScrollY() > 0 || (dist === 0 && Math.abs(dx) > Math.abs(dy))) { y0 = null; show(0, ''); return; }
      dist = Math.max(0, Math.min(WL_PULL_MAX, dy * 0.5));
      const ready = dist >= WL_PULL_AT;
      ico.style.transform = `rotate(${ready ? 180 : 0}deg)`;
      show(dist, ready ? 'Release to update prices' : 'Pull to update prices', ready ? 'is-ready' : '');
    }, { passive: true });
    const end = async () => {
      if (y0 == null) return;
      y0 = null;
      strip.style.transition = '';
      if (dist < WL_PULL_AT) { show(0, ''); return; }
      busy = true;
      ico.textContent = '↻'; ico.style.transform = '';
      show(44, 'Updating prices…', 'is-busy');
      let ok = false;
      try { ok = await wlRefreshNow(); } catch (e) { reportFailure('price refresh', e); }
      show(44, ok ? 'Prices updated' : 'No new prices — try again', ok ? 'is-done' : '');
      ico.textContent = ok ? '✓' : '↓';
      setTimeout(() => { show(0, ''); ico.textContent = '↓'; busy = false; }, 900);
    };
    pane.addEventListener('touchend', end);
    pane.addEventListener('touchcancel', end);
  })();

  // SWIPE BETWEEN LISTS (2026-10-28, user: "an option to scroll left and right
  // in between price lists"): a sideways swipe on the list itself moves to the
  // next (left) or previous (right) list tab, in tab order: All markets, then
  // the reader's lists. The list follows the finger and the new one slides in;
  // past the first or last tab it only gives a little. Vertical scrolling stays
  // the browser's (touch-action: pan-y on #wl2Body) and a downward pull is
  // still the price refresh above. Not while editing a list or on a drag grip.
  const WL_SWIPE_AT = 60;
  // Since 2026-10-29 the swipe steps through whatever the row holds (the
  // lists, the classes, the sectors...), so it never changes a hidden pick.
  const wlStepChips = () => [...document.querySelectorAll('#wl2Lists [data-wl-step]')];
  const wlStepAt = chips => chips.findIndex(c => c.classList.contains('on'));
  function wlStepList(dir) {
    const chips = wlStepChips(), i = wlStepAt(chips), j = i + dir;
    if (i < 0 || j < 0 || j >= chips.length) return false;
    chips[j].click();
    const pill = document.querySelector('#wl2Lists [data-wl-step].on');
    if (pill) pill.scrollIntoView({ inline: 'center', block: 'nearest' });
    return true;
  }
  (function wlSwipeWire() {
    const body = document.getElementById('wl2Body');
    if (!body) return;
    let x0 = null, y0 = 0, dx = 0, horiz = null;
    body.addEventListener('touchstart', ev => {
      if (ev.touches.length !== 1 || body.classList.contains('wl2-editing') || ev.target.closest('.wl2-grip')) { x0 = null; return; }
      x0 = ev.touches[0].clientX; y0 = ev.touches[0].clientY; dx = 0; horiz = null;
      body.style.transition = 'none';
    }, { passive: true });
    body.addEventListener('touchmove', ev => {
      if (x0 == null) return;
      const mx = ev.touches[0].clientX - x0, my = ev.touches[0].clientY - y0;
      if (horiz == null && Math.abs(mx) + Math.abs(my) > 10) horiz = Math.abs(mx) > 1.5 * Math.abs(my);
      if (!horiz) return;
      const chips = wlStepChips(), i = wlStepAt(chips);
      const edge = (mx > 0 && i <= 0) || (mx < 0 && i >= chips.length - 1);
      dx = mx;
      body.style.transform = `translateX(${(mx * (edge ? 0.15 : 0.5)).toFixed(1)}px)`;
    }, { passive: true });
    const end = () => {
      if (x0 == null) return;
      x0 = null;
      const moved = horiz && Math.abs(dx) >= WL_SWIPE_AT && wlStepList(dx < 0 ? 1 : -1);
      if (moved) {
        // The new list comes in from the side the finger moved away from.
        body.style.transition = 'none';
        body.style.transform = `translateX(${dx < 0 ? 40 : -40}px)`;
        void body.offsetWidth;
        if ((window.scrollY || 0) > 0) window.scrollTo({ top: 0 });
      }
      body.style.transition = 'transform .18s ease-out';
      body.style.transform = '';
    };
    body.addEventListener('touchend', end);
    body.addEventListener('touchcancel', end);
  })();

  let wlScrollT = 0;
  // BACK TO THE TOP (user, 2026-11-30: "the way to move to the top if i was
  // at the bottom of the list"): a button over the list once it is scrolled
  // more than a screen and a half down. Tapping the Watchlist tab again also
  // goes to the top (doTabSwitch).
  function wlTopSync() {
    const b = document.getElementById('wl2Top');
    if (b) b.classList.toggle('show', (window.scrollY || 0) > 1.5 * (window.innerHeight || 800));
  }
  window.addEventListener('scroll', () => {
    if (currentTab !== 'watchlist') return;
    wlTopSync();
    clearTimeout(wlScrollT); wlScrollT = setTimeout(wlPollLive, 700);
  }, { passive: true });
  Object.values(DC_SPLIT).forEach(id => document.getElementById(id)?.addEventListener('scroll', () => {
    if (!desktopChart.split) return;
    clearTimeout(wlScrollT); wlScrollT = setTimeout(wlPollLive, 700);
  }, { passive: true, capture: true }));   // capture: the two Alerts boxes scroll inside theirs


  // ── ACTIVE AT LAST CLOSE (2026-10-28) ─────────────────────────────────
  // User: "I spend most of my time looking at my ... watch list, and then I
  // miss the active markets", Forex above all. ONE LINE above the lists (user,
  // same day, off the first three-row version: "I hate clutter"): per
  // timeframe (D, W, M) the radar sectors busy at the last close, coloured by
  // direction, nothing else. Busy = big moves against each market's own
  // typical move (activity/<tf>.json, webapp/activity_feed.py), and on D also
  // the radar's signal/volume reading, at the radar card's own display gate
  // (z >= 2 or two days running) rather than its 1.5 alert line. Weekly and
  // Monthly carry no signals, so moves are all they have. A tap opens that
  // sector's markets on Charts at that timeframe, biggest movers first. Six or
  // more sectors at once is the market moving: one "Market-wide" word that
  // opens into the names. Nothing busy anywhere: no line.
  const ACT_TFS = [['D', 'Day'], ['W', 'Week'], ['M', 'Month']];
  const ACT_MARKET_WIDE = 6;
  const ACT_SHORT = { 'Communication Services': 'Comms', 'Consumer Cyclical': 'Cyclicals',
    'Consumer Defensive': 'Staples', 'Financial Services': 'Financials', 'Basic Materials': 'Materials',
    'Technology': 'Tech', 'Index': 'Indices' };
  const actWideOpen = new Set();
  let actPanelOpen = false;   // the numbers panel under the line (actPanelHtml)
  function activeSectorsOf(tf) {
    const a = activityByTf[tf];
    if (!a) return [];
    const out = new Map();
    a.sectors.forEach(s => { if (s.hot) out.set(s.sector, { sector: s.sector, mv: s }); });
    const r = tf === 'D' ? sectorRadarByTf.D : null;
    (r ? r.sectors : []).forEach(s => {
      if (!(s.hot && (s.z >= 2 || s.elevated_days >= 2))) return;
      const e = out.get(s.sector) || { sector: s.sector };
      e.sig = s;
      out.set(s.sector, e);
    });
    return [...out.values()].sort((x, y) => ((y.mv && y.mv.z) || 0) - ((x.mv && x.mv.z) || 0) || x.sector.localeCompare(y.sector));
  }
  function actDir(e) {
    const t = e.mv && e.mv.tilt;
    if (t === 'up' || t === 'down') return t;
    const s = e.sig && e.sig.tilt;
    return s === 'buy' ? 'up' : s === 'sell' ? 'down' : '';
  }
  function actPeriodLabel(tf, p) {
    if (!p) return '';
    const d = new Date(p.slice(0, 10) + 'T00:00:00Z');
    if (tf === 'M') return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    const dm = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return tf === 'W' ? 'week of ' + dm : dm;
  }
  // The why goes in the tooltip, not on the line.
  function actWhy(e) {
    const why = [];
    if (e.mv) why.push(`${e.mv.big} big move${e.mv.big === 1 ? '' : 's'} (${e.mv.up} up, ${e.mv.down} down)`);
    if (e.sig && e.sig.buys + e.sig.sells) why.push(`${e.sig.buys + e.sig.sells} signals`);
    if (e.sig && e.sig.vol_spikes) why.push(`${e.sig.vol_spikes} volume spikes`);
    return why.join(' · ');
  }
  // One entry per SECTOR, not per timeframe (user: "I hate clutter"): its
  // name, then the timeframes it is busy on, each coloured by its own
  // direction. The name opens the shortest of them; a letter opens that one.
  function renderActiveStrip() {
    const box = document.getElementById('wl2Active');
    if (!box) return;
    const bySector = new Map(), wide = [];
    ACT_TFS.forEach(([tf]) => {
      const list = activeSectorsOf(tf);
      if (list.length >= ACT_MARKET_WIDE && !actWideOpen.has(tf)) { wide.push([tf, list.length]); return; }
      list.forEach(e => {
        if (!bySector.has(e.sector)) bySector.set(e.sector, []);
        bySector.get(e.sector).push([tf, e]);
      });
    });
    const tfLbl = tf => (ACT_TFS.find(([k]) => k === tf) || [, tf])[1];
    const letter = (tf, e) => {
      const dir = actDir(e);
      return `<button class="wl2-act-tf${dir ? ' ' + dir : ''}" data-act-tf="${tf}" data-act-sector="${escText(e.sector)}" title="${escText(`${e.sector} · ${tfLbl(tf)} ${actPeriodLabel(tf, activityByTf[tf].period)}: ${actWhy(e)}`)}">${tf}${dir === 'up' ? '▲' : dir === 'down' ? '▼' : ''}</button>`;
    };
    const items = wide.map(([tf, n]) => `<span class="wl2-act-g"><button class="wl2-act-s" data-act-wide="${tf}" title="${n} sectors busy at once on the ${tfLbl(tf)}: the market moved. Tap to list them">Market-wide</button><span class="wl2-act-tf">${tf}</span></span>`)
      .concat([...bySector].map(([sec, tfs]) => `<span class="wl2-act-g"><button class="wl2-act-s" data-act-tf="${tfs[0][0]}" data-act-sector="${escText(sec)}">${escText(ACT_SHORT[sec] || sec)}</button>${tfs.map(([tf, e]) => letter(tf, e)).join('')}</span>`));
    box.hidden = !items.length;
    box.innerHTML = items.length
      ? `<div class="wl2-act-line"><button class="wl2-act-hd${actPanelOpen ? ' on' : ''}" data-act-panel aria-expanded="${actPanelOpen}" title="Show the numbers">Active<i>▾</i></button>${items.join('')}</div>`
        + (actPanelOpen ? actPanelHtml() : '')
      : '';
  }
  // The numbers behind the line (user, 2026-10-28: the details sat in a hover
  // title, which a phone never shows). Tapping ACTIVE opens it under the line,
  // per timeframe with its date, every busy sector (market-wide days listed in
  // full) and what made it busy; tap again to close. Not remembered: the line
  // stays as clean as it was on every visit (actPanelOpen, above).
  function actPanelHtml() {
    const rows = ACT_TFS.map(([tf, lbl]) => {
      const list = activeSectorsOf(tf);
      if (!list.length) return '';
      const short = e => {
        const out = [];
        if (e.mv) out.push(`${e.mv.big} big move${e.mv.big === 1 ? '' : 's'}`);
        if (e.sig && e.sig.buys + e.sig.sells) out.push(`${e.sig.buys + e.sig.sells} signal${e.sig.buys + e.sig.sells === 1 ? '' : 's'}`);
        if (e.sig && e.sig.vol_spikes) out.push(`${e.sig.vol_spikes} vol`);
        return out.join(' · ');
      };
      return `<div class="wl2-act-p-row"><span class="wl2-act-p-tf">${lbl}<em>${escText(actPeriodLabel(tf, activityByTf[tf].period))}</em></span><div class="wl2-act-p-list">`
        + (list.length >= ACT_MARKET_WIDE ? `<span class="wl2-act-p-wide">Market-wide · ${list.length} sectors</span>` : '')
        + list.map(e => {
          const dir = actDir(e);
          return `<button class="wl2-act-p-e" data-act-tf="${tf}" data-act-sector="${escText(e.sector)}"><b class="${dir}">${escText(ACT_SHORT[e.sector] || e.sector)}${dir === 'up' ? ' ▲' : dir === 'down' ? ' ▼' : ''}</b><span>${short(e)}</span></button>`;
        }).join('') + '</div></div>';
    }).join('');
    return `<div class="wl2-act-panel">${rows}</div>`;
  }
  function openActiveSector(tf, sector) {
    const a = activityByTf[tf];
    const s = a && a.sectors.find(x => x.sector === sector);
    const known = new Set(allData.map(d => d.instrument_name));
    const names = ((s && s.order) || []).filter(n => known.has(n));
    if (!names.length) return;
    reelHoldSet();
    navigateToTab('charts');
    setTimeframe(tf);
    openChartFor(names[0], { label: `${sector} · ${(ACT_TFS.find(([k]) => k === tf) || [, tf])[1]}`, names, kind: 'active' });
  }

  // ── WATCHLIST FILTERS, ONE PIPELINE (2026-11-04) ─────────────────────────
  // The rows a list would show under a filter state `st` (wlUi, or wlUi with
  // one chip changed, for the chip counts). Returns { rows, ranked } — ranked
  // when the filter put its matches in its own order — or { rows: null } while
  // the chart index those filters read is still loading.
  // SEARCH FINDS EVERY INSTRUMENT (user, 2026-11-26: "make the search work in
  // finding all instruments any list i may be"). Typed text looks through All
  // markets whatever list is open and whatever filter is set, with the same
  // matchesSearch() as the Charts search (name, full name, group, sector,
  // industry, aliases). Clearing it goes back to the list and its filters,
  // which stay set meanwhile. It used to narrow the open list.
  const wlQuery = () => (wlUi.q || '').trim();
  function wlSearchRows(q) { return wlBaseRows(null).filter(d => matchesSearch(d, q)); }
  function wlBaseRows(cur) {
    if (cur) { const set = new Set(cur.items); return allData.filter(d => set.has(d.instrument_name)); }
    // All markets lists an instrument under each extra group too (USDX under
    // Currency Index as well as US Index); a list holds it once.
    return allData.flatMap(d => [d, ...(ALSO_IN_GROUP[d.instrument_name] || []).map(g => ({ ...d, group: g }))]);
  }
  // `reel` is declared further down this file and the Watchlist renders once
  // before it exists (the opening tab switch): read it defensively.
  function wlChartIndex() { try { return reel.index; } catch (_) { return null; } }
  function wlLoadIndex() { try { return reelLoadIndex(); } catch (_) { return Promise.resolve(null); } }
  function wlApplyFilters(rows, st, cur) {
    // 'CcyIndex' is a browse group (the 8 currency indices), not an asset class —
    // they score as Index, so they also appear under Indices.
    if (st.cls === 'CcyIndex') rows = rows.filter(d => (d.group || '').trim() === 'Currency Index' || (cur && alsoInGroup(d, 'Currency Index')));
    else if (st.cls && st.cls !== 'all') rows = rows.filter(d => d.asset_class === st.cls);
    if (st.grp) rows = rows.filter(d => wlGroupMatches(d, st.grp));
    if (st.sector) rows = rows.filter(d => sectorMatches(d, st.sector, st.industry));
    if (st.trend && st.trend !== 'all')
      rows = rows.filter(d => mainTrendOf(d) === st.trend);
    if (st.relation && st.relation !== 'all')
      rows = rows.filter(d => SPTrendContext.matches(d, channelTrend, {relationship:st.relation}));
    for (const key in WL_BANDS) {
      const b = wlBand(key, st[key]);
      if (b) rows = rows.filter(d => { const v = WL_BANDS[key][1](d); return v >= b[2] && v < b[3]; });
    }
    rows = rows.filter(row => clusterMatches(row, st.cluster));
    // Same predicate the Signals sheet uses, so "near cross" cannot come to
    // mean two different things on two tabs.
    if (st.stack && st.stack !== 'all') rows = withSignalTf(() => rows.filter(d => matchesStackFilter(d, st.stack)));
    let ranked = false;
    const sigTf = st.ttf === SIGNAL_TF ? SIGNAL_TF : 'D';
    const scope = (sigTf === 'D' && WL_INTRADAY_SCOPES.has(st.scope)) ? 'all' : (st.scope || 'all'), near = st.near || 'all';
    if (near !== 'all' || WL_EV_KEY[scope]) {
      const idx = wlChartIndex();
      if (!idx) return { rows: null };
      if (near !== 'all') {
        // Nearest first, whatever the Sort says: the point of the filter is
        // the one sitting on the line.
        const hit = new Map();
        rows = rows.filter(d => { const h = reelNearHit(d.instrument_name, st); if (h) hit.set(d.instrument_name, Math.abs(h.atr)); return !!h; });
        rows.sort((a, b) => hit.get(a.instrument_name) - hit.get(b.instrument_name));
        ranked = true;
      }
      if (WL_EV_KEY[scope]) {
        // SIGNAL_TF B1/S1 (3H since 2026-12-16, 2H's until then, 1H's until 2026-12-12, 4H's until 2026-11-04) or its mark at a Daily MA on the last two trading dates,
        // from the chart index (`events_by_tf`, the marks the chart draws).
        const ev = idx.events_by_tf && idx.events_by_tf[SIGNAL_TF];
        const k = WL_EV_KEY[scope];
        rows = ev ? rows.filter(d => ev[d.instrument_name] && ev[d.instrument_name][k]) : [];
        if (!ranked) rows.sort((a, b) => String(ev[b.instrument_name][k].slice(-1)[0]).localeCompare(String(ev[a.instrument_name][k].slice(-1)[0])));
        ranked = true;
      }
    }
    // MY BUY / SELL MARKERS: every instrument carrying a Buy or Sell view
    // marker on any timeframe, the most recently placed first.
    if (scope === 'views' || scope === 'views-buy' || scope === 'views-sell') {
      const want = scope === 'views' ? null : scope.slice(6);
      const latest = name => {
        let best = '';
        for (const list of Object.values(instChannels[name] || {}))
          for (const d of Array.isArray(list) ? list : [])
            if (drawTradeSide(d) && (!want || drawTradeSide(d) === want)) {
              const k = String(d.made || d.t || '');
              if (k > best || !best) best = k || '0';
            }
        return best;
      };
      const keyed = rows.map(d => [d, latest(d.instrument_name)]).filter(([, k]) => k);
      if (!ranked) keyed.sort((a, b) => b[1].localeCompare(a[1]));
      rows = keyed.map(([d]) => d);
      ranked = true;
    }
    // Signal scopes read the timeframe picked in the Signals view (wlUi.ttf).
    if (['today', 'signal', 'buy', 'sell', 'watch'].includes(scope)) rows = withTf(sigTf, () => {
      switch (scope) {
        case 'today':  return rows.filter(firedOnLatestBar);
        case 'signal': return rows.filter(d => !!d[f('primary_signal')]);
        case 'buy':    return rows.filter(isBuy);
        case 'sell':   return rows.filter(isSell);
        default:       return rows.filter(d => SPTrendContext.context(d, channelTrend).h1Relation === 'minor');
      }
    });
    return { rows, ranked };
  }
  // Chip counts: the list in view under wlUi with `patch` applied. null when
  // that needs the chart index and it has not loaded (no number, not a 0).
  let wlCountBase = null;
  function wlCountWith(patch) {
    if (!wlCountBase) return null;
    const r = wlApplyFilters(wlCountBase.rows, { ...wlUi, ...patch }, wlCountBase.cur).rows;
    return r ? new Set(r.map(d => d.instrument_name)).size : null;
  }
  function wlAllCount() { return new Set(allData.map(d => d.instrument_name)).size; }

  // The feed line appears only when prices are not coming in.
  function wlHeadSync() {
    wlMiniSync();
    document.getElementById('wl2Head')?.classList.toggle('finding', wlFinding || !!wlUi.q);
    const warn = document.getElementById('wl2Warn');
    if (warn) { warn.hidden = !wlLiveUnavailable; warn.textContent = wlLiveUnavailable ? 'Live prices unavailable · retrying every 30s' : ''; }
  }
  // On a phone the search is a round button; it opens into the whole row and
  // closes again when it is left empty.
  let wlFinding = false;
  function wlFind(open) {
    wlFinding = open; wlHeadSync();
    const x = document.getElementById('wl2SearchClear'); if (x) x.hidden = !open && !wlUi.q;
    if (open) document.getElementById('wl2Search')?.focus();
  }
  // THE INSTRUMENT LAST PICKED (user, 2026-12-25: "should be for last selected
  // instrument"): a row tapped or a chart opened. Its name, live price, today's change and its
  // latest day of 15-minute closes. A tap opens the chart, the arrow the sheet.
  let wlMiniFor = '', wlMiniCloses = null;
  function wlMiniSync() {
    const box = document.getElementById('wl2Mini');
    if (!box) return;
    const d = wlWorking && allData.find(x => x.instrument_name === wlWorking), x = d && wlQuote(wlWorking);
    box.hidden = !d || wlEdit || wlFinding || !!wlUi.q;
    document.getElementById('pane-watchlist').classList.toggle('has-mini', !box.hidden);
    if (box.hidden) return;
    if (wlMiniFor !== wlWorking) {
      const name = wlMiniFor = wlWorking; wlMiniCloses = null;
      reelLoadChunk(name, '15m').then(c => {
        if (name !== wlMiniFor) return;
        const b = c && c[name];
        if (b && Array.isArray(b.c) && Array.isArray(b.t) && b.t.length) {
          const day = String(b.t[b.t.length - 1]).slice(0, 10);
          const from = Math.min(b.t.findIndex(t => String(t).slice(0, 10) === day), b.t.length - 12);
          wlMiniCloses = b.c.slice(Math.max(0, from)).filter(Number.isFinite);
        }
        wlMiniSync();
      }).catch(err => reportFailure('mini chart', err));
    }
    const dir = !x || !x.ch ? '' : x.ch > 0 ? 'up' : 'down';
    const html = `<button type="button" class="lg-mini-main" data-wl-mini="chart" aria-label="Open the ${escText(wlWorking)} chart">${wlBadge(wlWorking, d.asset_class)}
      <span class="lg-mini-t"><b>${escText(wlWorking)}</b> · ${x ? wlFmtPrice(x.p) : '—'}<span class="wl2-chg ${dir}">${x && x.ch != null ? wlFmtPct(x.pct) + ' today' : 'Last selected'}</span></span>${wlSpark(wlMiniCloses, dir)}</button>
      <button type="button" class="lg-mini-up" data-wl-mini="sheet" aria-label="${escText(wlWorking)} details"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg></button>`;
    if (box._html !== html) { box._html = html; box.innerHTML = html; }
  }
  function wlSpark(c, dir) {
    if (!c || c.length < 2) return '<span class="lg-spark"></span>';
    const lo = Math.min(...c), span = Math.max(...c) - lo || 1, W = 100, HT = 30;
    const pt = c.map((v, i) => `${(i / (c.length - 1) * W).toFixed(1)},${(HT - 2 - (v - lo) / span * (HT - 4)).toFixed(1)}`);
    return `<svg class="lg-spark ${dir}" viewBox="0 0 ${W} ${HT}" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,${HT} ${pt.join(' ')} ${W},${HT}"/><polyline points="${pt.join(' ')}"/></svg>`;
  }
  // Today's change in price and in percent, as on the rows.
  // The price's own number of decimals, so the two line up.
  const wlChgText = x => {
    if (!x || x.ch == null) return '';
    const dp = (String(wlFmtPrice(x.p)).split('.')[1] || '').length;
    return `${x.ch > 0 ? '+' : x.ch < 0 ? '−' : ''}${Math.abs(x.ch).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })}  ${wlFmtPct(x.pct)}`;
  };
  // Counting eight filters over every instrument is slow, and a search does
  // not change them: the chips are rebuilt only when something they read has.
  let wlSmartKey = null, wlSmartRows = null, wlSmartIdx = null;
  function wlSmartSync(cur) {
    const box = document.getElementById('wl2Smart');
    if (!box) return;
    const key = JSON.stringify([{ ...wlUi, q: '', mode: '' }, wlTradesOn(), wlTradeCount(), cur && cur.items, clusterWidth, summaryData.fetched_at]);
    if (key === wlSmartKey && wlSmartRows === allData && wlSmartIdx === wlChartIndex()) return;
    wlSmartKey = key; wlSmartRows = allData; wlSmartIdx = wlChartIndex();
    wlCountBase = { cur, rows: wlBaseRows(cur) };
    const was = box.querySelectorAll('.on').length;
    box.innerHTML = wlSmartHtml();
    if (box.querySelectorAll('.on').length > was) box.scrollLeft = 0;
    wlCountBase = null;
  }

  function renderWatchlist() {
    const body = document.getElementById('wl2Body');
    if (!body) return;
    renderActiveStrip();
    const asOf = document.getElementById('wl2AsOf');
    if (asOf) asOf.textContent = wlAsOfText();
    // The row: the dropdown picks the view, the chips scroll sideways.
    const lists = wlStore.lists;
    if (wlUi.list !== 'all' && !lists.some(l => l.id === wlUi.list)) wlSetList('all');
    const rowEl = document.getElementById('wl2Lists');
    const curList = lists.find(l => l.id === wlUi.list);
    rowEl.innerHTML = wlRowHtml(lists);
    wlSmartSync(curList);
    // Edit for the list that is open, at the start of the smart filters.
    const editBtn = document.getElementById('wl2EditBtn');
    if (editBtn) {
      editBtn.hidden = !curList || !!wlQuery();
      editBtn.classList.toggle('on', wlEdit);
      editBtn.textContent = wlEdit ? 'Done' : '✎';
      editBtn.setAttribute('aria-label', wlEdit ? 'Done editing' : `Edit ${curList ? curList.name : 'list'}`);
    }
    // The list in view is brought on screen when it is not; no page scroll.
    // Only when the list changed: a redraw must not pull the tabs back under the finger.
    const tab = rowEl.querySelector('[data-wl-step].on'), tabKey = tab ? tab.textContent.replace(/[\d,\s]+$/, '') : '';
    const newTab = rowEl.dataset.on !== tabKey; rowEl.dataset.on = tabKey;
    if (tab && newTab && (tab.offsetLeft < rowEl.scrollLeft || tab.offsetLeft + tab.offsetWidth > rowEl.scrollLeft + rowEl.clientWidth - 26))
      rowEl.scrollLeft = Math.max(0, tab.offsetLeft - 16);
    const vals = wlModeValues();
    const nSet = WL_MODES.filter(([k]) => k !== 'sort' && vals[k]).length + wlSortValue().length;
    const badge = document.getElementById('wl2FilterN');
    if (badge) { badge.hidden = !nSet; badge.textContent = nSet || ''; }
    document.getElementById('wl2DdFilter')?.classList.toggle('on', nSet > 0);
    if (document.querySelector('#wl2MenuFilter:not([hidden])')) wlRenderFilterMenu();
    const search = document.getElementById('wl2Search'); if (search && search.value !== wlUi.q) search.value = wlUi.q;
    const searchClear = document.getElementById('wl2SearchClear'); if (searchClear) searchClear.hidden = !wlUi.q && !wlFinding;
    wlHeadSync();

    // EDIT MODE (2026-09-24, "an option to rearrange my watchlists"): the
    // list in its own order, each row with move up / move down / remove, and
    // a bar to rename, delete or move the whole list among the others.
    const cur = lists.find(l => l.id === wlUi.list);
    if (!cur) wlEdit = false;
    if (!wlEdit || !cur) wlSel.clear();
    else for (const n of [...wlSel]) if (!cur.items.includes(n)) wlSel.delete(n);
    body.classList.toggle('wl2-editing', !!(wlEdit && cur));
    wlSelBarSync(cur);
    if (wlEdit && cur) {
      const li = lists.indexOf(cur);
      const byName = Object.fromEntries(allData.map(d => [d.instrument_name, d]));
      body.innerHTML = `<div class="wl2-editbar">
          <button class="wl2-ebtn" data-wl-lmove="-1" ${li === 0 ? 'disabled' : ''}>◀ Move list</button>
          <button class="wl2-ebtn" data-wl-lmove="1" ${li === lists.length - 1 ? 'disabled' : ''}>Move list ▶</button>
          <button class="wl2-ebtn" data-wl-adddiv>+ Division</button>
          <button class="wl2-ebtn" data-wl-rename>Rename</button>
          <button class="wl2-ebtn wl2-danger" data-wl-dellist>Delete list</button>
          <div class="wl2-ehint">Tap rows to tick them, then move them together with ▲ Up / ▼ Down (hold to keep moving).</div>
        </div>`
        + (cur.items.length ? cur.items.map((n, i) => {
          const sel = wlSel.has(n);
          const ck = `<span class="wl2-eck" aria-hidden="true">${sel ? '✓' : ''}</span>`;
          const selAttrs = `role="checkbox" aria-checked="${sel}" tabindex="0"`;
          if (wlIsDiv(n)) return `<div class="wl2-erow wl2-ediv${sel ? ' sel' : ''}" data-n="${escText(n)}" ${selAttrs}>
            ${ck}<span class="wl2-names"><span class="wl2-divname">${escText(n.slice(1))}</span></span>
            <button class="wl2-mv" data-wl-rendiv="${escText(n)}" aria-label="Rename division">✎</button>
            <button class="wl2-mv wl2-x" data-wl-rmx="${escText(n)}" aria-label="Remove division">✕</button>
            <span class="wl2-grip" aria-label="Drag to move">${WL_GRIP}</span>
          </div>`;
          const d = byName[n] || { asset_class: '' };
          return `<div class="wl2-erow${sel ? ' sel' : ''}" data-n="${escText(n)}" ${selAttrs}>
            ${ck}${wlBadge(n, d.asset_class)}
            <span class="wl2-names"><span class="wl2-sym">${escText(n)}</span><span class="wl2-full">${escText(namesData[n] || d.group || '')}</span></span>
            <button class="wl2-mv wl2-x" data-wl-rmx="${escText(n)}" aria-label="Remove">✕</button>
            <span class="wl2-grip" aria-label="Drag to move">${WL_GRIP}</span>
          </div>`; }).join('')
        : `<div class="wl2-empty">This list is empty.</div>`);
      return;
    }

    // Rows.
    const q = wlQuery();
    const filt = q ? { rows: wlSearchRows(q), ranked: false } : wlApplyFilters(wlBaseRows(cur), wlUi, cur);
    // A search is laid out as All markets is (by group), not as the list.
    const view = q ? null : cur;
    if (!filt.rows) {
      // Near MA and the intraday Signals read the chart index: load it once,
      // then draw. Nothing is shown meanwhile, so the reel cannot take a stale set.
      body.innerHTML = `<div class="wl2-empty">Loading…</div>`;
      wlShown = []; wlShownPending = true;
      wlLoadIndex().then(() => { if (wlOnScreen()) renderWatchlist(); });
      return;
    }
    wlShownPending = false;
    let rows = filt.rows;
    const move = wlUi.move || '1d';
    const pctOf = d => liveMovePct(d, move);
    const byMove = wlUi.sort === 'up' || wlUi.sort === 'down', byTrend = wlUi.sort === 'tlong' || wlUi.sort === 'tmost';
    // SORT KEEPS THE SECTIONS (user, 2026-10-28: "keep the grouping only
    // sorting the order in the group"): All markets keeps its groups and a
    // list its divisions, in their usual order; Sort only orders the rows
    // inside each. By group is each section's own order (A-Z in All markets,
    // the list's order in a list). Divisions Off (user, 2026-12-30: "an option to
    // switch them off and switch them on again") sorts it all as one run.
    const flat = !!wlUi.flat && wlUi.sort !== 'group';
    let sections;
    // A Signals scope or Near MA that ranks its own matches (newest marker,
    // newest intraday event, nearest MA) keeps that order under By group.
    if (flat || filt.ranked && wlUi.sort === 'group') {
      sections = [{ title: null, rows }];
    } else if (view) {
      const byName = Object.fromEntries(rows.map(d => [d.instrument_name, d]));
      sections = [{ title: null, rows: [] }];
      view.items.forEach(n => {
        if (wlIsDiv(n)) sections.push({ title: n.slice(1), rows: [] });
        else if (byName[n]) sections[sections.length - 1].rows.push(byName[n]);
      });
    } else {
      // Markets first, then stocks: indices, commodities, forex, crypto, then
      // every equity group — alphabetical inside each class.
      const CLS_ORDER = { Index: 0, Commodity: 1, Currency: 2, Crypto: 3, Equity: 4 };
      const co = d => CLS_ORDER[d.asset_class] ?? 5;
      rows.sort((a, b) => (co(a) - co(b)) || String(a.group).localeCompare(String(b.group))
                        || a.instrument_name.localeCompare(b.instrument_name));
      sections = [];
      rows.forEach(d => {
        const last = sections[sections.length - 1];
        if (last && last.group === d.group) last.rows.push(d);
        else sections.push({ title: d.group || 'Other', group: d.group, rows: [d] });
      });
    }
    sections = sections.filter(sec => sec.rows.length);
    if (!q && !flat && !(filt.ranked && wlUi.sort === 'group')) sections = wlCryptoFirst(sections, !!view);
    sections.forEach(sec => {
      if (byMove) sortByMove(sec.rows, wlUi.sort, pctOf);
      else if (byTrend) sortByTrend(sec.rows, wlUi.sort);
      else if (wlUi.sort === 'name') sec.rows.sort((a, b) => a.instrument_name.localeCompare(b.instrument_name));
      else if (wlUi.sort === 'signal' || wlUi.sort === 'recent') sortBySignal(sec.rows, wlUi.sort);
    });
    rows = sections.flatMap(sec => sec.rows);   // the screen's order, for the Charts reel

    const rowHtml = d => {
      const n = d.instrument_name, x = wlQuote(n);
      const dir = !x || x.ch == null ? '' : x.ch > 0 ? ' up' : x.ch < 0 ? ' down' : '';
      const side = wlTradeSide(n), working = n === wlWorking;
      return `<button class="wl2-row${working ? ' wl2-working' : ''}${side ? ' wl2-trade-' + side : ''}" data-wl-row="${escText(n)}"${working ? ' aria-current="true"' : ''}>
        ${wlBadge(n, d.asset_class)}
        <span class="wl2-names"><span class="wl2-sym">${escText(n)}${wlTrendMark(d)}${side ? `<span class="wl2-trade ${side}">${side === 'buy' ? 'Buy' : 'Sell'}</span>` : ''}${desktopChartMedia.matches ? dcSigMark(d) : ''}<span class="wl2-tagslot">${wlAgeTag(x, n)}</span></span><span class="wl2-full">${escText(namesData[n] || d.group || '')}</span>${byTrend ? wlTrendTag(d) : ''}</span>
        <span class="wl2-px"><span class="wl2-price">${x ? wlFmtPrice(x.p) : '—'}</span>
          <span class="wl2-chg${dir}">${wlChgText(x)}</span>${byMove && move !== '1d' ? wlMoveTag(d, move) : ''}</span>${desktopChartMedia.matches ? '<span class="wl2-more" data-wl-more title="Details, watchlists, trades">⋯</span>' : ''}
      </button>`;
    };
    let html = '';
    if (!rows.length) {
      html = q
        ? `<div class="wl2-empty">No instrument matches “${escText(q)}”.</div>`
        : cur && !wlCount(cur)
        ? `<div class="wl2-empty">This list is empty. Open <b>All markets</b>, tap an instrument and choose <b>Add to ${escText(cur.name)}</b>.</div>`
        : cur
          ? `<div class="wl2-empty">Nothing in <b>${escText(cur.name)}</b> matches.<br><button class="wl2-pill wl2-empty-btn" data-wl-list="all" data-wl-keep>Search all markets</button></div>`
          : `<div class="wl2-empty">Nothing matches.</div>`;
    } else {
      // A list's division whose instruments are all filtered out (class chip,
      // search) is hidden with them; rows before a list's first division have
      // no heading.
      // A heading folds its rows (wlDivFolded); rows before a list's first
      // division have none, so they always show.
      const panel = list => `<div class="wl2-panel">${list.map(rowHtml).join('')}</div>`;
      sections.forEach(sec => {
        if (sec.title === null) { html += panel(sec.rows); return; }
        const key = `${wlUi.list}|${sec.title}`;
        const folded = !q && wlDivFolded.has(key);
        html += `<button type="button" class="wl2-group${view ? ' wl2-udiv' : ''}${folded ? ' folded' : ''}" data-wl-divfold="${escText(key)}" aria-expanded="${!folded}">`
              + `<span class="wl2-gname">${escText(sec.title)}</span>`
              + `${folded ? `<span class="wl2-gn">${sec.rows.length}</span>` : ''}<span class="wl2-chev" aria-hidden="true">▾</span></button>`;
        if (!folded) html += panel(sec.rows);
      });
    }
    // At the end of a list, Edit is here too: no trip back to the top.
    if (view) html += `<button type="button" class="wl2-endedit" data-wl-edit>✎ Edit ${escText(view.name)}</button>`;
    body.innerHTML = html;
    wlShown = [...new Set(rows.map(d => d.instrument_name))];
    if (asOf) asOf.textContent = wlAsOfLine();
    wlHeadSync();
    desktopSplitSync();
    if (livePrices.running) { clearTimeout(wlScrollT); wlScrollT = setTimeout(wlPollLive, 300); }
  }

  // CRYPTO FIRST WHILE NOTHING ELSE TRADES (user, 2026-12-27: "I don't want the
  // other instruments hidden, but I would want to see ... the crypto instruments on
  // top. But only on weekends ... come Monday, everything goes back to normal").
  // Only what is shown: the saved list keeps its order. In a list its crypto comes
  // out of every division into one block; All markets moves its crypto groups up.
  // Crypto shares (COIN, MSTR) are shares: closed too.
  // Forex is the last market to shut and the first to open: 17:00 New York, Friday
  // to Sunday, and the days of 25 December and 1 January. Its day runs from 17:00
  // to 17:00, so seven hours on, the date says which day it is.
  function wlOnlyCryptoOpen(now = Date.now()) {
    const day = new Date(new Date(now).toLocaleString('en-US', { timeZone: 'America/New_York' }));
    day.setHours(day.getHours() + 7);
    return [0, 6].includes(day.getDay()) || ['11-25', '0-1'].includes(`${day.getMonth()}-${day.getDate()}`);
  }
  function wlCryptoFirst(sections, isList) {
    const crypto = d => d.asset_class === 'Crypto', all = sections.flatMap(sec => sec.rows), top = all.filter(crypto);
    if (!wlOnlyCryptoOpen() || !top.length || top.length === all.length) return sections;
    if (!isList) return [...sections.filter(sec => sec.rows.some(crypto)), ...sections.filter(sec => !sec.rows.some(crypto))];
    const rest = sections.map(sec => ({ ...sec, rows: sec.rows.filter(d => !crypto(d)) })).filter(sec => sec.rows.length);
    if (rest[0].title === null) rest[0].title = 'Rest of the list';
    return [{ title: 'Crypto · open now', rows: top }, ...rest];
  }

  // The rows the Watchlist is showing, in its order — what the Charts reel
  // steps through when a chart is opened from here.
  let wlShown = [], wlShownPending = false;
  // Details opened from the Watchlist: its Chart button keeps the list too.
  let wlModalFrom = null;
  // Its label names the list and every filter set, as the Watchlist does.
  function wlShownSet() {
    const v = wlModeValues();
    const q = wlQuery();
    // A search is every instrument matching it, whatever list and filters.
    const trend = wlUi.sort === 'tlong' || wlUi.sort === 'tmost';
    if (q) return { label: `“${q}”`, names: wlShown.slice(), kind: 'wl', full: false, trend, move: wlUi.sort === 'up' || wlUi.sort === 'down' ? wlUi.move || '1d' : '' };
    const parts = [v.cls, v.sector, v.trend, v.scope, v.cluster, v.moves].filter(Boolean);
    // "All markets" is only named when nothing narrows it.
    const label = (wlUi.list !== 'all' || !parts.length ? [v.lists, ...parts] : parts).join(' · ');
    // full: every instrument, nothing filtered (Show all would change nothing).
    const full = wlUi.list === 'all' && !parts.length;
    return { label, names: wlShown.slice(), kind: 'wl', full, trend, move: wlUi.sort === 'up' || wlUi.sort === 'down' ? wlUi.move || '1d' : '' };
  }
  // The Watchlist's view, for the Charts tab to tell when it has changed: the
  // list (and what it holds), every filter, search and sort.
  function wlViewSig() {
    const cur = wlStore.lists.find(l => l.id === wlUi.list);
    return JSON.stringify([wlUi.list, cur ? cur.items : null, wlUi.cls, wlUi.grp, wlUi.sector, wlUi.industry, wlUi.trend,
      wlUi.relation, wlUi.cluster, clusterWidth, wlUi.scope, wlUi.stack, wlUi.near, wlUi.nearWithin, (wlUi.q || '').trim(), wlUi.sort, wlUi.move, wlUi.flat, wlUi.age, wlUi.vol, wlUi.range]);
  }

  // Action sheet for one row.
  // WATCHLISTS FOLDED INTO ONE ITEM (user, 2026-11-30: "minimise the
  // watchlist and make a dropdown submenu for them"). The sheet used to list
  // "Add to / Remove from" once per list, which pushed everything else off a
  // phone with many lists. Now one "Watchlists" item names the lists this
  // instrument is in and opens them underneath; each one ticks on and off
  // without closing the sheet.
  function wlOpenSheet(name) {
    wlCloseSheet();
    // Picking an instrument puts it on the floating bar, chart opened or not.
    noteWorkingChart(name); wlMiniSync();
    const lists = wlStore.lists;
    const x = wlQuote(name), row = allData.find(d => d.instrument_name === name);
    const marks = wlTradeMarks(name), total = marks.reduce((a, m) => a + m.n, 0);
    let listsOpen = false;
    const el = document.createElement('div');
    el.className = 'wl2-sheet-wrap';
    const html = () => {
      const inLists = lists.filter(l => l.items.includes(name));
      const sum = inLists.length ? inLists.map(l => l.name).join(', ') : 'Not in a list';
      // This price's own time, in words; the rows only have the dot.
      const quoteAge = q => { const f = freshness.quote(q.t, quoteInfo(name));
        return `<span class="wl2-tag quote-${f.state}">${escText((f.state === 'closed' ? f.label + ' · ' : '') + f.detail.split(' · ').slice(0, 2).join(' · '))}</span>`; };
      const ico = d => `<svg class="wl2-ico" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
      return `<div class="wl2-sheet" role="dialog" aria-label="${escText(name)}">
      <div class="wl2-sheet-hd wl2-sheet-id">${wlBadge(name, row && row.asset_class)}
        <div class="wl2-sheet-nm"><span><b>${escText(name)}</b>${wlTrendMark(row)}</span><span class="wl2-sheet-full">${escText(namesData[name] || '')}</span></div>
        <button type="button" class="lg-round wl2-x" data-wl-act="close" aria-label="Close"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      ${x ? `<div class="wl2-sheet-px"><b>${wlFmtPrice(x.p)}</b><span class="wl2-chg${x.ch > 0 ? ' up' : x.ch < 0 ? ' down' : ''}">${wlChgText(x)}</span>${quoteAge(x)}</div>` : ''}
      ${row ? `<div class="wl2-sheet-ctx">${trendContextHtml(row, 'D', true)}${clusterBadgeHtml(row)}</div>` : ''}
      <button class="wl2-act wl2-go" data-wl-act="chart">Open chart</button>
      <div class="wl2-acts">
      <button class="wl2-act" data-wl-act="details">${ico('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>')}<span>Details &amp; signal</span><i aria-hidden="true">›</i></button>
      <button class="wl2-act wl2-act-lists${listsOpen ? ' open' : ''}" data-wl-act="lists" aria-expanded="${listsOpen}">${ico('<path d="M9 6h11M9 12h11M9 18h11M4 6v.01M4 12v.01M4 18v.01"/>')}<span>Watchlists</span><small>${escText(sum)}</small><i aria-hidden="true">›</i></button>
      ${listsOpen ? `<div class="wl2-sub">${lists.map(l => {
        const on = l.items.includes(name);
        return `<button class="wl2-sub-opt${on ? ' on' : ''}" data-wl-act="${on ? 'rm' : 'add'}" data-id="${escText(l.id)}" aria-pressed="${on}"><span class="wl2-sub-ck" aria-hidden="true">${on ? '✓' : '+'}</span>${escText(l.name)}</button>`;
      }).join('')}<button class="wl2-sub-opt wl2-sub-new" data-wl-act="addnew"><span class="wl2-sub-ck" aria-hidden="true">+</span>New list…</button></div>` : ''}
      ${marks.length ? `<button class="wl2-act wl2-act-del" data-wl-act="rmtrade">${ico('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>')}<span>Delete Buy / Sell trade${total === 1 ? '' : 's'}</span><small>${escText(marks.map(m => m.n > 1 ? `${m.label} ×${m.n}` : m.label).join(' · '))}</small></button>` : ''}
      </div>
    </div>`;
    };
    el.innerHTML = html();
    const redraw = () => { el.innerHTML = html(); renderWatchlist(); };
    el.addEventListener('click', e => {
      if (e.target === el) return wlCloseSheet();
      const b = e.target.closest('[data-wl-act]'); if (!b) return;
      const act = b.dataset.wlAct, list = lists.find(l => l.id === b.dataset.id);
      if (act === 'chart') { wlCloseSheet(); openChartFor(name, wlShownSet()); }
      else if (act === 'details') { wlCloseSheet(); wlModalFrom = { name, set: wlShownSet() }; openModal(name); }
      // Two taps: the first asks, the second deletes.
      else if (act === 'rmtrade' && !b.classList.contains('armed')) {
        b.classList.add('armed');
        b.innerHTML = `Tap again to delete ${total} marker${total === 1 ? '' : 's'}`;
      }
      else if (act === 'rmtrade') { wlDeleteTradeMarks(name); wlCloseSheet(); renderWatchlist(); }
      else if (act === 'lists') { listsOpen = !listsOpen; el.innerHTML = html(); }
      else if (act === 'add' && list) { list.items.push(name); wlSave(); redraw(); }
      else if (act === 'rm' && list) { list.items = list.items.filter(n => n !== name); wlSave(); redraw(); }
      else if (act === 'addnew') { const l = wlNewList(); if (l) { l.items.push(name); wlSave(); } redraw(); }
      else if (act === 'close') wlCloseSheet();
    });
    document.body.appendChild(el);
  }
  function wlCloseSheet() { document.querySelectorAll('.wl2-sheet-wrap').forEach(n => n.remove()); }
  // THE AI LIST BECOMES A COPY OF THE AI GROUP, ONCE (user, 2026-12-06: "the
  // AI in the class make a copy of it and replace one under list that will be
  // editable"). The user's own list named AI is replaced by every instrument
  // in the Class group AI (WL_GROUP_MATCH.ai), under one division per AI group
  // and one for the AI names in other groups; a list named AI is made if none
  // exists. A snapshot: the list is the user's to edit and does not follow the
  // group. For the sync user 'zabs' only, after a good pull. The done-mark is
  // kept IN the synced store (wlStore.aiCopy), so a second device, which pulls
  // the store with the mark, does not replace the list again over later edits.
  // THE SAME FOR FOREX (user, 2026-12-06: "now do one for forex"): the list
  // named Forex becomes every pair in the Class Forex (asset class Currency),
  // under Majors / EUR crosses / GBP crosses / Other crosses / Scandinavian /
  // Exotics, read from each pair's Instruments.txt industry ("EUR/USD Major").
  // Its own done-mark, wlStore.fxCopy, so each copy happens once.
  // wlCopyOnce(key, mark, listName, sections): sections is [[title, rows]];
  // an instrument is listed once, under the first section that has it.
  function wlCopyOnce(key, mark, listName, sections) {
    if (syncUser !== 'zabs' || wlStore[key] === mark || !allData.length) return 0;
    const seen = new Set(), items = [];
    for (const [title, rows] of sections()) {
      const names = rows.map(d => d.instrument_name).filter(n => !seen.has(n));
      if (!names.length) continue;
      names.forEach(n => seen.add(n));
      items.push(WL_DIV + title, ...names);
    }
    let l = wlStore.lists.find(x => (x.name || '').trim().toLowerCase() === listName.toLowerCase());
    if (!l) { l = { id: 'l' + Date.now().toString(36) + key, name: listName, items: [] }; wlStore.lists.push(l); }
    l.items = items;
    wlStore[key] = mark;
    wlSave();
    if (wlOnScreen()) renderWatchlist();
    return seen.size;
  }
  const wlAiCopyOnce = () => wlCopyOnce('aiCopy', 'ai-group-2026-12-06', 'AI', () => [
    ...['AI Semi', 'AI Infra', 'AI Energy', 'AI Theme'].map(g => [g, allData.filter(d => (d.group || '').trim() === g)]),
    ['AI in other groups', allData.filter(WL_GROUP_MATCH.ai)]]);
  const FX_KINDS = [['Majors', /\bMajor$/], ['EUR crosses', /\bEUR Cross$/], ['GBP crosses', /\bGBP Cross$/],
    ['Other crosses', /\bCross$/], ['Scandinavian', /\bScandi$/], ['Exotics', /\bExotic\b/], ['Other pairs', /./]];
  const wlForexCopyOnce = () => wlCopyOnce('fxCopy', 'forex-class-2026-12-06', 'Forex', () => {
    const fx = allData.filter(d => d.asset_class === 'Currency');
    return FX_KINDS.map(([title, re]) => [title, fx.filter(d => re.test((d.industry || '').trim()))]);
  });
  function wlNewList() {
    const name = (prompt('Name for the new list:') || '').trim();
    if (!name) return null;
    const l = { id: 'l' + Date.now().toString(36), name: name.slice(0, 30), items: [] };
    wlStore.lists.push(l); wlSave();
    return l;
  }

  // ADD FROM A CARD OR A CHART (2026-09-26, "an option to add from a card or
  // chart"): a bookmark button on signal cards and chart headers opens a
  // lists-only picker — tick a list to add, tick again to remove. The button is
  // filled while the instrument sits in any list. Same store, same sync as the
  // Watchlist tab's own sheet.
  const WL_MARK_ICON = on => `<svg width="14" height="14" viewBox="0 0 24 24" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;
  const wlInAny = name => wlStore.lists.some(l => l.items.includes(name));
  // cls/act differ per host: cards go through window.SP (data-act="wlPick"),
  // the chart reel through __reelBtnAct (data-act="wl-pick").
  function wlMarkBtn(name, cls, act) {
    const on = wlInAny(name);
    return `<button class="${cls} wl-mark${on ? ' on' : ''}" data-act="${act}" data-arg="${escText(name)}" data-name="${escText(name)}" data-stop="1"`
      + ` aria-label="${on ? 'In a watchlist — edit' : 'Add to watchlist'}" title="${on ? 'In a watchlist' : 'Add to watchlist'}">${WL_MARK_ICON(on)}</button>`;
  }
  function wlMarkRefresh(name) {
    const on = wlInAny(name);
    document.querySelectorAll('.wl-mark').forEach(b => {
      if (b.dataset.name !== name) return;
      b.classList.toggle('on', on);
      b.innerHTML = WL_MARK_ICON(on);
      b.setAttribute('aria-label', on ? 'In a watchlist — edit' : 'Add to watchlist');
      b.title = on ? 'In a watchlist' : 'Add to watchlist';
    });
  }
  function wlPick(name) {
    wlCloseSheet();
    const el = document.createElement('div');
    el.className = 'wl2-sheet-wrap wl2-pick';
    const paint = () => {
      const lists = wlStore.lists;
      el.innerHTML = `<div class="wl2-sheet" role="dialog" aria-label="Add ${escText(name)} to a watchlist">
        <div class="wl2-sheet-hd"><b>${escText(name)}</b> <span>${escText(namesData[name] || '')}</span></div>
        ${lists.length ? '' : '<div class="wl2-pick-empty">No lists yet — make one and it goes straight in.</div>'}
        ${lists.map(l => { const on = l.items.includes(name);
          return `<button class="wl2-act wl2-pick-row${on ? ' on' : ''}" data-wl-act="toggle" data-id="${escText(l.id)}" aria-pressed="${on}">
            <span class="wl2-pick-tick">${on ? '✓' : ''}</span><span class="wl2-pick-name">${escText(l.name)}</span><span class="wl2-pick-n">${wlCount(l)}</span></button>`; }).join('')}
        <button class="wl2-act" data-wl-act="addnew">＋ New list…</button>
        <button class="wl2-act wl2-cancel" data-wl-act="close">Done</button>
      </div>`;
    };
    paint();
    el.addEventListener('click', e => {
      e.stopPropagation();
      if (e.target === el) return wlCloseSheet();
      const b = e.target.closest('[data-wl-act]'); if (!b) return;
      const act = b.dataset.wlAct;
      if (act === 'toggle') {
        const l = wlStore.lists.find(x => x.id === b.dataset.id); if (!l) return;
        if (l.items.includes(name)) l.items = l.items.filter(n => n !== name); else l.items.push(name);
        wlSave(); paint(); wlMarkRefresh(name);
      } else if (act === 'addnew') {
        const l = wlNewList(); if (l) { l.items.push(name); wlSave(); }
        paint(); wlMarkRefresh(name);
      } else if (act === 'close') wlCloseSheet();
      if (wlOnScreen()) renderWatchlist();
    });
    document.body.appendChild(el);
  }

  // DRAG TO REORDER (2026-09-26, "grab and put where i need to" — the ▲▼
  // buttons moved a row one place per tap). Hold the grip on the right of an
  // edit row and drag: the row lifts and follows the finger, a gap opens where
  // it will land, and the screen scrolls when the finger nears the top or
  // bottom edge. On release the list takes the on-screen order and saves once.
  const WL_GRIP = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';
  function wlScrollParent(el) {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const oy = getComputedStyle(p).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
    }
    return document.scrollingElement;
  }
  // One step for every ticked row: up (-1) or down (1). A row stops at the
  // end of the list or against another ticked row, so a ticked block moves as
  // one. Returns whether anything moved.
  function wlSelStep(dir) {
    const l = wlStore.lists.find(x => x.id === wlUi.list);
    if (!l || !wlEdit || !wlSel.size) return false;
    const items = l.items;
    const idx = items.map((n, i) => (wlSel.has(n) ? i : -1)).filter(i => i >= 0);
    if (!idx.length) return false;
    const lead = items[dir < 0 ? idx[0] : idx[idx.length - 1]];
    const rowOf = n => document.querySelector(`#wl2Body .wl2-erow[data-n="${CSS.escape(n)}"]`);
    const r0 = rowOf(lead), before = r0 ? r0.getBoundingClientRect().top : null;
    let moved = false;
    const swap = (i, j) => { [items[i], items[j]] = [items[j], items[i]]; moved = true; };
    if (dir < 0) { for (const i of idx) if (i > 0 && !wlSel.has(items[i - 1])) swap(i, i - 1); }
    else { for (const i of idx.reverse()) if (i < items.length - 1 && !wlSel.has(items[i + 1])) swap(i, i + 1); }
    if (!moved) return false;
    renderWatchlist();
    // Follow the move: the leading ticked row stays put and the list scrolls.
    const r1 = rowOf(lead);
    if (r1 && before != null) {
      // 'instant': html{} has scroll-behavior: smooth, and an animated
      // scroll would still be under way at the next step and fall behind.
      const sc = wlScrollParent(document.getElementById('wl2Body'));
      const top = sc.scrollTop + r1.getBoundingClientRect().top - before;
      try { sc.scrollTo({ top, behavior: 'instant' }); } catch (_) { sc.scrollTop = top; }
    }
    return true;
  }
  // The bar: built once and kept outside the list body, so a held button is
  // not replaced under the finger when the rows redraw.
  function wlSelBarSync(cur) {
    let bar = document.getElementById('wl2SelBar');
    const pane = document.getElementById('pane-watchlist');
    if (!bar && pane) {
      bar = document.createElement('div');
      bar.id = 'wl2SelBar'; bar.className = 'wl2-selbar'; bar.hidden = true;
      bar.innerHTML = `<span class="wl2-sel-n"></span>
        <button type="button" class="wl2-sel-btn" data-sel-step="-1" aria-label="Move ticked rows up">▲ Up</button>
        <button type="button" class="wl2-sel-btn" data-sel-step="1" aria-label="Move ticked rows down">▼ Down</button>
        <button type="button" class="wl2-sel-btn wl2-sel-clear" data-sel-clear aria-label="Clear ticks" title="Clear ticks">✕</button>
        <button type="button" class="wl2-sel-btn wl2-sel-done" data-wl-edit>Done</button>`;
      pane.appendChild(bar);
      wlSelBarWire(bar);
    }
    if (!bar) return;
    // The bar shows for the whole edit (2026-12-03), so Done is always under
    // the thumb; Up / Down / Clear only once a row is ticked.
    const on = !!(wlEdit && cur);
    bar.hidden = !on;
    pane.classList.toggle('wl2-selecting', on);
    if (!on) return;
    const ticked = wlSel.size > 0;
    bar.querySelectorAll('[data-sel-step], [data-sel-clear]').forEach(b => { b.hidden = !ticked; });
    bar.querySelector('.wl2-sel-n').textContent = ticked ? `${wlSel.size} ✓` : `Editing ${cur.name}`;
    if (!ticked) return;
    const idx = cur.items.map((n, i) => (wlSel.has(n) ? i : -1)).filter(i => i >= 0);
    // Up is spent once the ticked rows fill the top of the list; Down likewise.
    const upDone = idx.every((i, k) => i === k);
    const downDone = idx.every((i, k) => i === cur.items.length - idx.length + k);
    bar.querySelector('[data-sel-step="-1"]').disabled = upDone;
    bar.querySelector('[data-sel-step="1"]').disabled = downDone;
  }
  function wlSelBarWire(bar) {
    let timer = 0, held = false;
    const stop = () => {
      if (!held) return;
      held = false; clearTimeout(timer); timer = 0;
      wlSave();
    };
    bar.addEventListener('pointerdown', e => {
      const b = e.target.closest('[data-sel-step]');
      if (!b || b.disabled) return;
      e.preventDefault();
      const dir = Number(b.dataset.selStep);
      held = true;
      // One step now; held, it repeats and speeds up.
      let wait = 380;
      const go = () => {
        if (!held) return;
        if (!wlSelStep(dir)) return stop();
        wait = Math.max(70, wait * 0.8);
        timer = setTimeout(go, wait);
      };
      if (!wlSelStep(dir)) return stop();
      timer = setTimeout(go, wait);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => bar.addEventListener(t, stop));
    window.addEventListener('pointerup', stop);
    window.addEventListener('blur', stop);
    bar.addEventListener('click', e => {
      if (e.target.closest('[data-sel-clear]')) { wlSel.clear(); return renderWatchlist(); }
      // A keyboard press has no pointer: one step, saved.
      const b = e.target.closest('[data-sel-step]');
      if (b && !b.disabled && e.detail === 0 && wlSelStep(Number(b.dataset.selStep))) wlSave();
    });
  }

  function wlDragStart(e, grip) {
    const row = grip.closest('.wl2-erow'), body = row && row.parentElement;
    if (!row || !body) return;
    e.preventDefault();
    const list = wlStore.lists.find(l => l.id === wlUi.list); if (!list) return;
    const r = row.getBoundingClientRect(), grabY = e.clientY - r.top;
    const ph = document.createElement('div');
    ph.className = 'wl2-ph'; ph.style.height = r.height + 'px';
    row.after(ph);
    Object.assign(row.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', zIndex: 900 });
    row.classList.add('wl2-lifted');
    const scroller = wlScrollParent(body);
    let y = e.clientY, raf = 0;
    const place = () => {
      row.style.top = (y - grabY) + 'px';
      // The gap goes before the first row whose middle is below the finger.
      const others = [...body.querySelectorAll('.wl2-erow')].filter(x => x !== row);
      const before = others.find(x => { const b = x.getBoundingClientRect(); return y < b.top + b.height / 2; });
      if (before) { if (before.previousElementSibling !== ph) before.before(ph); }
      else if (others.length && others[others.length - 1].nextElementSibling !== ph) others[others.length - 1].after(ph);
    };
    const tick = () => {
      const vh = window.innerHeight, edge = 70;
      const v = y < edge ? -Math.ceil((edge - y) / 6) : y > vh - edge ? Math.ceil((y - (vh - edge)) / 6) : 0;
      if (v) { scroller.scrollTop += v; place(); }
      raf = requestAnimationFrame(tick);
    };
    // On the WINDOW, not the grip (2026-11-30, a phone screenshot of three
    // rows left floating): the lifted row has pointer-events: none, and
    // iPhone Safari then sends the finger's move and lift past the grip even
    // with pointer capture, so the drag never ended and the row stayed up.
    const id = e.pointerId;
    const move = ev => { if (ev.pointerId !== id) return; y = ev.clientY; place(); };
    let ended = false;
    const end = ev => {
      if (ended || (ev && ev.pointerId != null && ev.pointerId !== id)) return;
      ended = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
      ph.replaceWith(row);
      row.removeAttribute('style'); row.classList.remove('wl2-lifted');
      const order = [...body.querySelectorAll('.wl2-erow')].map(x => x.dataset.n);
      if (order.length === list.items.length && order.some((n, i) => n !== list.items[i])) {
        list.items = order; wlSave();
      }
    };
    try { grip.setPointerCapture(e.pointerId); } catch (_) {}
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    raf = requestAnimationFrame(tick);
  }

  // Filter picks, from the row's chips and from the menu alike.
  function wlFilterTap(t) {
      const sm = t.closest('[data-wl-smart]');
      if (sm) {
        const [, , patch, part] = WL_SMART.find(([id]) => id === sm.dataset.wlSmart);
        const was = wlSmartOn(patch);
        Object.keys(patch).forEach(k => { wlUi[k] = was && k in WL_UNSET[part] ? WL_UNSET[part][k] : patch[k]; });
        wlSaveUi(); renderWatchlist(); return true;
      }
      const un = t.closest('[data-wl-unset]');
      if (un) { Object.assign(wlUi, WL_UNSET[un.dataset.wlUnset]); wlSaveUi(); renderWatchlist(); return true; }
      const cp = t.closest('[data-wl-cls]');
      if (cp) { wlUi.cls = cp.dataset.wlCls; if (wlUi.cls === 'all') wlUi.grp = ''; wlSaveUi(); renderWatchlist(); return true; }
      // A group narrows within the class; tapping the picked one clears it.
      const gp = t.closest('[data-wl-grp]');
      if (gp) { wlUi.grp = gp.dataset.wlGrp === wlUi.grp ? '' : gp.dataset.wlGrp; wlSaveUi(); renderWatchlist(); return true; }
      const scp = t.closest('[data-wl-scope]');
      if (scp) { wlUi.scope = scp.dataset.wlScope; wlSaveUi(); renderWatchlist(); return true; }
      const bnd = t.closest('[data-wl-band]');
      if (bnd) { const [k, v] = bnd.dataset.wlBand.split(':'); wlUi[k] = v; wlSaveUi(); renderWatchlist(); return true; }
      const stp = t.closest('[data-wl-stack]');
      if (stp) { wlUi.stack = stp.dataset.wlStack; wlSaveUi(); renderWatchlist(); return true; }
      const nrp = t.closest('[data-wl-near]');
      if (nrp) { wlUi.near = nrp.dataset.wlNear; wlSaveUi(); renderWatchlist(); return true; }
      const wip = t.closest('[data-wl-within]');
      if (wip) { wlUi.nearWithin = +wip.dataset.wlWithin; wlSaveUi(); renderWatchlist(); return true; }
      // Tapping the picked sector again closes it back to All.
      const sec = t.closest('[data-wl-sector]');
      if (sec) { const v = sec.dataset.wlSector; wlUi.sector = v === wlUi.sector ? '' : v; wlUi.industry = ''; wlSaveUi(); renderWatchlist(); return true; }
      const ind = t.closest('[data-wl-industry]');
      if (ind) { wlUi.industry = ind.dataset.wlIndustry; wlSaveUi(); renderWatchlist(); return true; }
      const tp = t.closest('[data-wl-trend]');
      if (tp) { wlUi.trend = tp.dataset.wlTrend; wlSaveUi(); renderWatchlist(); return true; }
      const rp = t.closest('[data-wl-relation]');
      if (rp) { wlUi.relation = rp.dataset.wlRelation; wlSaveUi(); renderWatchlist(); return true; }
      const ttp = t.closest('[data-wl-ttf]');
      if (ttp) { wlUi.ttf = ttp.dataset.wlTtf === SIGNAL_TF ? SIGNAL_TF : 'D'; if (!wlScopeOk(wlUi.scope)) wlUi.scope = 'all'; wlSaveUi(); renderWatchlist(); return true; }
      if (t.closest('#wl2Clear')) { Object.assign(wlUi, WL_FILTER_DEFAULTS); wlSaveUi(); renderWatchlist(); return true; }
      return false;
  }

  // Wiring (delegated, once).
  (function wlWire() {
    const pane = document.getElementById('pane-watchlist');
    if (!pane) return;
    // A ticked-row checkbox answers Space and Enter like a tap.
    pane.addEventListener('keydown', e => {
      if ((e.key === ' ' || e.key === 'Enter') && e.target.classList?.contains('wl2-erow')) { e.preventDefault(); e.target.click(); }
    });
    pane.addEventListener('contextmenu', e => {
      const row = desktopChart.split && e.target.closest('[data-wl-row]');
      if (row) { e.preventDefault(); wlOpenSheet(row.dataset.wlRow); }
    });
    pane.addEventListener('pointerdown', e => {
      const g = e.target.closest('.wl2-grip');
      if (g && (e.button === 0 || e.pointerType !== 'mouse')) wlDragStart(e, g);
    });
    pane.addEventListener('click', e => {
      const t = e.target;
      const row = t.closest('[data-wl-row]');
      // In the laptop / iPad layout a row shows its chart beside the list; its
      // ⋯ (or a right click) opens the sheet a tap opens on the phone.
      if (row && desktopChart.split && !t.closest('[data-wl-more]')) return desktopSplitPick(row.dataset.wlRow);
      if (row) return wlOpenSheet(row.dataset.wlRow);
      const fold = t.closest('[data-wl-divfold]');
      if (fold) { wlToggleDivFold(fold.dataset.wlDivfold); return renderWatchlist(); }
      const ac = t.closest('[data-act-sector]');
      if (ac) return openActiveSector(ac.dataset.actTf, ac.dataset.actSector);
      const aw = t.closest('[data-act-wide]');
      if (aw) { actWideOpen.add(aw.dataset.actWide); return renderActiveStrip(); }
      if (t.closest('[data-act-panel]')) { actPanelOpen = !actPanelOpen; return renderActiveStrip(); }
      const lp = t.closest('[data-wl-list]');
      if (lp) { wlSetList(lp.dataset.wlList, lp.hasAttribute('data-wl-keep')); return renderWatchlist(); }
      if (wlFilterTap(t)) return;
      if (t.closest('#wl2FindBtn')) return wlFind(true);
      if (t.closest('#wl2SearchClear')) { wlUi.q = ''; wlFinding = false; wlSaveUi(); return renderWatchlist(); }
      const mini = t.closest('[data-wl-mini]');
      if (mini) return mini.dataset.wlMini === 'sheet' ? wlOpenSheet(wlWorking) : openChartFor(wlWorking);
      if (t.closest('#wl2Trades')) return wlToggleTrades();
      if (t.closest('#wl2Top')) {
        try { window.scrollTo({ top: 0, behavior: 'instant' }); } catch (_) { document.scrollingElement.scrollTop = 0; }
        return wlTopSync();
      }
      if (t.closest('[data-wl-new]')) { const l = wlNewList(); if (l) wlSetList(l.id); return renderWatchlist(); }
      if (t.closest('[data-wl-edit]')) { wlEdit = !wlEdit; return renderWatchlist(); }
      const l = wlStore.lists.find(x => x.id === wlUi.list);
      if (l) {
        const mv = t.closest('[data-wl-mv]');
        if (mv) {
          const i = l.items.indexOf(mv.dataset.n), j = i + Number(mv.dataset.wlMv);
          if (i >= 0 && j >= 0 && j < l.items.length) { [l.items[i], l.items[j]] = [l.items[j], l.items[i]]; wlSave(); }
          return renderWatchlist();
        }
        const rx = t.closest('[data-wl-rmx]');
        if (rx) { l.items = l.items.filter(n => n !== rx.dataset.wlRmx); wlSave(); return renderWatchlist(); }
        // A tap on a row (not its buttons or grip) ticks it or unticks it.
        const er = wlEdit && t.closest('.wl2-erow');
        if (er && !t.closest('button, .wl2-grip')) {
          const n = er.dataset.n;
          if (wlSel.has(n)) wlSel.delete(n); else wlSel.add(n);
          return renderWatchlist();
        }
        const lm = t.closest('[data-wl-lmove]');
        if (lm) {
          const L = wlStore.lists, i = L.indexOf(l), j = i + Number(lm.dataset.wlLmove);
          if (j >= 0 && j < L.length) { [L[i], L[j]] = [L[j], L[i]]; wlSave(); }
          return renderWatchlist();
        }
        if (t.closest('[data-wl-adddiv]')) {
          const v = (prompt('Division name (e.g. European markets):') || '').trim().slice(0, 40);
          if (v) {
            let key = WL_DIV + v, k = 2;
            while (l.items.includes(key)) key = WL_DIV + v + ' ' + (k++);
            l.items.unshift(key); wlSave();
          }
          return renderWatchlist();
        }
        const rd = t.closest('[data-wl-rendiv]');
        if (rd) {
          const old = rd.dataset.wlRendiv, i = l.items.indexOf(old);
          const v = (prompt('Rename division:', old.slice(1)) || '').trim().slice(0, 40);
          if (v && i >= 0 && !l.items.includes(WL_DIV + v)) { l.items[i] = WL_DIV + v; wlSave(); }
          return renderWatchlist();
        }
        if (t.closest('[data-wl-rename]')) {
          const v = (prompt('New name for this list:', l.name) || '').trim();
          if (v) { l.name = v.slice(0, 30); wlSave(); }
          return renderWatchlist();
        }
        if (t.closest('[data-wl-dellist]')) {
          if (!confirm(`Delete the list "${l.name}"? The instruments stay in All markets.`)) return;
          wlStore.lists = wlStore.lists.filter(x => x.id !== l.id); wlSetList('all');
          wlSave(); return renderWatchlist();
        }
      }
    });
    const s = document.getElementById('wl2Search');
    if (s) s.addEventListener('blur', () => { if (!wlUi.q && wlFinding) setTimeout(() => wlFind(false), 150); });
    if (s) s.addEventListener('input', () => { wlUi.q = s.value; wlSaveUi(); renderWatchlist(); });
    // The dropdown menus sit outside the pane (body level), so they have their
    // own listener. MA cluster chips in the row go through the shared cluster handler.
    const menus = document.getElementById('wl2Menus');
    if (menus) menus.addEventListener('click', e => {
      const t = e.target;
      if (t.closest('[data-wl-done]')) return fdropClose();
      if (wlFilterTap(t)) return;
      const md = t.closest('[data-wl-mode]');
      if (md) { wlUi.mode = md.dataset.wlMode; wlEdit = false; wlSaveUi(); return renderWatchlist(); }
      const sp = t.closest('[data-wl-sort]');
      if (sp) { wlUi.sort = sp.dataset.wlSort; wlSaveUi(); return renderWatchlist(); }
      const fl = t.closest('[data-wl-flat]');
      if (fl) { wlUi.flat = !!fl.dataset.wlFlat; wlSaveUi(); return renderWatchlist(); }
      const mp = t.closest('[data-wl-move]');
      if (mp) { wlUi.move = mp.dataset.wlMove; wlSaveUi(); return renderWatchlist(); }
    });
  })();

  // ── DASHBOARD AS A HUB (2026-09-24, user: "make the dashboard
  // complementary" — both the new look and a summary of the other tabs).
  // (1) Watchlist movers card; (2) long cards folded to a preview with
  // "Show all", remembered per card; (3) the accent colours live in CSS.
  const DASH_FOLD = { rotationCard: 430, sectorRadarCard: 320, leadersCard: 360, techThemesCard: 260,
                      groupPulseCard: 280, volumePulseCard: 280, trackRecordCard: 280, compressionCard: 250,
                      dashSignalFeed: 260 };
  let dashOpen = {};
  try { dashOpen = JSON.parse(localStorage.getItem('swingpulse-dash-open') || '{}') || {}; } catch (_) {}

  function dashMovers() {
    const card = document.getElementById('dashMoversCard'), box = document.getElementById('dashMovers');
    if (!card || !box || !quotesData) { if (card) card.style.display = 'none'; return; }
    const mine = [...new Set(wlStore.lists.flatMap(l => l.items).filter(x => !wlIsDiv(x)))];
    const pool = mine.length ? mine : Object.keys(quotesData.q);
    const byName = Object.fromEntries(allData.map(d => [d.instrument_name, d]));
    const rows = pool.map(n => ({ n, x: wlQuote(n), d: byName[n] }))
      .filter(r => r.x && r.x.pct != null && r.d)
      .sort((a, b) => Math.abs(b.x.pct) - Math.abs(a.x.pct)).slice(0, 6);
    if (!rows.length) { card.style.display = 'none'; return; }
    card.style.display = '';
    card.querySelector('h3').textContent = mine.length ? 'Your watchlist movers' : 'Biggest movers';
    box.innerHTML = rows.map(({ n, x }) => alRowHtml({ name: n, attrs: `data-wl-row="${escText(n)}"`, text: escText(namesData[n] || ''),
      right: `<span class="${x.pct > 0 ? 'al-good' : x.pct < 0 ? 'al-bad' : ''}">${wlChgText(x)}</span>` })).join('');
  }

  function dashFold() {
    // The Signal Feed card has no id in the markup; name it, and give it a
    // route to the tab it previews.
    const feed = [...document.querySelectorAll('#pane-dashboard .card')]
      .find(c => !c.id && /Signal Feed/.test((c.querySelector('h3') || {}).textContent || ''));
    if (feed) {
      feed.id = 'dashSignalFeed';
      const hd = feed.querySelector('.card-header');
      if (hd && !hd.querySelector('.dash-link'))
        hd.insertAdjacentHTML('beforeend', '<button class="dash-link" data-dash-go="scanner">Open Signals ›</button>');
    }
    Object.entries(DASH_FOLD).forEach(([id, h]) => {
      const card = document.getElementById(id);
      if (!card || card.style.display === 'none') return;
      let btn = card.querySelector(':scope > .dash-more');
      card.classList.remove('dash-folded');
      const tall = card.scrollHeight > h + 80;
      if (!tall) { if (btn) btn.remove(); return; }
      card.style.setProperty('--fold-h', h + 'px');
      if (!btn) {
        btn = document.createElement('button');
        btn.className = 'dash-more';
        btn.addEventListener('click', e => {
          e.stopPropagation();
          dashOpen[id] = !dashOpen[id];
          try { localStorage.setItem('swingpulse-dash-open', JSON.stringify(dashOpen)); } catch (_) {}
          dashFold();
        });
        card.appendChild(btn);
      }
      const open = !!dashOpen[id];
      card.classList.toggle('dash-folded', !open);
      btn.textContent = open ? 'Show less ▴' : 'Show all ▾';
    });
  }

  function dashHub() {
    renderSection('Watchlist movers', dashMovers, 'dashMovers');
    requestAnimationFrame(() => { try { dashFold(); } catch (e) { reportFailure('fold Market cards', e); } });
  }

  (function dashWire() {
    const pane = document.getElementById('pane-dashboard');
    if (!pane) return;
    pane.addEventListener('click', e => {
      const t = e.target.closest('#dashMoversCard [data-wl-row]');
      if (t) { e.stopPropagation(); return wlOpenSheet(t.dataset.wlRow); }
      const g = e.target.closest('[data-dash-go]');
      if (g) { e.stopPropagation(); return navigateToTab(g.dataset.dashGo); }
    });
  })();

  // ── ALERTS TAB (2026-09-27, replaced Signals) ────────────────────────────
  // "What should I look at now" — every marker the Charts tab draws (30m / 1H / 4H /
  // Daily B1-S1, Daily-MA touches and crosses) as a timeline, newest first, the
  // reader's own lists first; plus price reaching a line the reader DREW. Built
  // from alerts.json (webapp/alerts_feed.py) and the synced drawings — nothing
  // is ever entered here. Each alert carries what price did after it, and the
  // footer says how often alerts of each kind went their way against how often
  // ANY bar did (the honest yardstick: these showed no edge in testing).
  let alertsData = null;
  let marketData = null;
  // The user's trend read (2026-10-04, "this is how i see trends ... not any
  // other way"): UPTREND / DOWNTREND / NEUTRAL per instrument per timeframe from
  // channel_rule.py — the rule that draws the auto channels. trend_channels.json,
  // built with the chart feed. effectiveTrend() reads it first.
  let channelTrend = null;
  // 30m and Daily only since 2026-09-30 (user: "only leave them if they are for
  // the 30 min ... and the daily as well, but for all others they go").
  // Daily and 1H since 4H was removed (2026-11-04).
  // 2H and Daily since 1H was hidden (2026-12-12); 3H and Daily since 3H took
  // 2H's signals (2026-12-16).
  const AL_TFS = [SIGNAL_TF, 'D'];
  const AL_LINE_TFS = [SIGNAL_TF, 'D'];
  const alUi = { cluster: 'all', scope: 'mine', tf: 'D', kind: 'all', more: 0, main: 'all', relation: 'all', sigc: '' };
  try { Object.assign(alUi, JSON.parse(localStorage.getItem('swingpulse-al-ui') || '{}')); } catch (_) {}
  if (['30m', '4H', '1H', '2H'].includes(alUi.tf)) alUi.tf = SIGNAL_TF;
  alUi.more = 0;
  // DAILY | SIGNAL_TF SWITCH (user, 2026-12-14): the whole tab is one timeframe;
  // the "All" view is gone, so a saved 'all' opens on Daily.
  const alTfOk = () => { if (!AL_TFS.includes(alUi.tf)) alUi.tf = 'D'; };
  alTfOk();   // a saved 15m/1H/4H chip would otherwise match nothing
  const alSaveUi = () => { try { localStorage.setItem('swingpulse-al-ui', JSON.stringify({ scope: alUi.scope, tf: alUi.tf, kind: alUi.kind, main: alUi.main, relation: alUi.relation, cluster: alUi.cluster, sigc: alUi.sigc })); } catch (_) {} };
  const AL_PAGE = 120;
  const AL_TF_LBL = { [SIGNAL_TF]: SIGNAL_TF + ' setup', 'D': 'Daily' };

  // name -> first list it is in (for the tag), and the set of every listed name.
  function alListIndex() {
    const of = {};
    (wlStore.lists || []).forEach(l => (l.items || []).forEach(x => {
      if (!wlIsDiv(x) && !(x in of)) of[x] = l.name;
    }));
    return of;
  }

  function alWhen(ts) {
    const ms = reelParseTs(ts);
    if (!isFinite(ms)) return '';
    const mins = (Date.now() - ms) / 60000;
    if (mins < 60) return `${Math.max(1, Math.round(mins))}m ago`;
    if (mins < 24 * 60) return `${Math.round(mins / 60)}h ago`;
    return new Date(ms).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  }
  function alDayKey(ts) {
    const ms = reelParseTs(ts);
    if (!isFinite(ms)) return '';
    const d = new Date(ms), today = new Date();
    const k = x => x.toLocaleDateString('en-GB', { year: 'numeric', month: 'numeric', day: 'numeric' });
    const y = new Date(today); y.setDate(y.getDate() - 1);
    if (k(d) === k(today)) return 'Today';
    if (k(d) === k(y)) return 'Yesterday';
    return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
  }

  // Plain-English line for one alert.
  // Move since the alert, in its direction, from the latest price we have.
  function alSince(name, px, dir) {
    const q = wlQuote(name);
    if (!q || !(px > 0)) return null;
    return dir * (q.p / px - 1) * 100;
  }

  // ── Your drawn lines ── price at or through a line the reader drew. The
  // level is the drawing's price at the LATEST bar of the timeframe it was drawn
  // on (trend lines and channels slope, so their bundle is loaded for that);
  // "crossed" = the previous close and the price now sit either side of it,
  // "near" = within a quarter of a normal day's range (Daily ATR).
  const AL_LINE_KINDS = new Set(['hline', 'entry', 'ladder', 'trend', 'channel']);
  let alLinesCache = { key: '', rows: null };

  function alLevelsOf(d, b, tf) {
    const out = [];
    if (d.kind === 'hline') out.push([d.p, 'level']);
    else if (d.kind === 'entry' && !d.side) out.push([d.p, 'entry mark']);
    else if (d.kind === 'ladder') {
      for (const ln of ladderLines(d, tf)) if (ln.p >= -1e-9) out.push([ln.p, `ladder ${ln.pct}%`]);
    } else if ((d.kind === 'trend' || d.kind === 'channel') && b && b.c && b.c.length) {
      const i1 = reelBarIndexForDate(b, d.t1), i2 = reelBarIndexForDate(b, d.t2);
      if (i1 == null || i2 == null || Math.abs(i2 - i1) < 1e-6) return out;
      const at = (b.c.length - 1 - i1) / (i2 - i1);
      const spine = d.p1 + (d.p2 - d.p1) * at;
      if (d.kind === 'trend') out.push([spine, 'trend line']);
      else {
        out.push([spine + d.up, 'channel top'], [spine + d.dn, 'channel bottom'],
                 [spine + (d.up + d.dn) / 2, 'channel middle']);
        // Divisions switched on are lines you drew, like a ladder's.
        if (d.div) for (let j = 1; j < CHANNEL_DIVS; j++) {
          if (2 * j !== CHANNEL_DIVS) out.push([spine + d.dn + (d.up - d.dn) * j / CHANNEL_DIVS, `channel ${j * 100 / CHANNEL_DIVS}%`]);
        }
      }
    }
    return out.filter(([v]) => isFinite(v));
  }

  async function alLineAlerts() {
    const key = JSON.stringify(Object.keys(instChannels).length) + ':' + (quotesData && quotesData.generated_at) + ':' + Object.keys(wlLive).length;
    if (alLinesCache.key === key && alLinesCache.rows) return alLinesCache.rows;
    const rows = [];
    for (const [name, per] of Object.entries(instChannels || {})) {
      const q = wlQuote(name);
      const qq = quotesData && quotesData.q && quotesData.q[name];
      if (!q || !qq) continue;
      const item = allData.find(r => r.instrument_name === name);
      const atr = item && +item.atr_pct > 0 ? q.p * +item.atr_pct / 100 : q.p * 0.003;
      const seen = new Set();
      for (const tf of AL_LINE_TFS) {
        // Auto-placed channels (seed, tools/place_channels.py) sit on ~every chart:
        // left out, or Alerts loads every chunk and lists thousands of rule lines.
        // A dragged one loses `seed` and alerts like any drawing of the user's.
        const list = ((per && per[tf]) || []).filter(d => d && !d.seed && drawShownOn(d, tf));
        if (!list.some(d => d && AL_LINE_KINDS.has(d.kind))) continue;
        let b = null;
        if (list.some(d => d && (d.kind === 'trend' || d.kind === 'channel'))) {
          try { const data = await reelLoadChunk(name, tf); b = data && data[name]; } catch (_) { b = null; }
        }
        list.forEach(d => {
          if (!d || !AL_LINE_KINDS.has(d.kind)) return;
          if (d.link) { if (seen.has(d.link)) return; seen.add(d.link); }
          let best = null;
          for (const [lvl, what] of alLevelsOf(d, b, tf)) {
            const crossed = qq.pc != null && (qq.pc - lvl) * (q.p - lvl) < 0;
            const dist = Math.abs(q.p - lvl);
            if (!crossed && dist > atr * 0.25) continue;
            const r = { name, tf, what, lvl, crossed, dist, up: q.p >= lvl };
            if (!best || (r.crossed && !best.crossed) || (r.crossed === best.crossed && r.dist < best.dist)) best = r;
          }
          if (best) rows.push(best);
        });
      }
    }
    rows.sort((a, b) => (b.crossed - a.crossed) || (a.dist / a.lvl - b.dist / b.lvl));
    alLinesCache = { key, rows };
    return rows;
  }

  // ALERTS FILTER DROPDOWN (user, 2026-12-18). Every Alerts filter in one
  // menu (#alMenuFilter, body level in #wl2Menus), one section per group;
  // the sections alternate grey and no colour ("group same filter by color
  // using gray and no color then grey repeat"). Options apply as tapped and
  // the menu stays open until a tap outside.
  const AL_DEFAULTS = { kind: 'all', scope: 'mine', main: 'all', relation: 'all', cluster: 'all', sigc: '' };
  // How many filters differ from the defaults; Instruments counts only when
  // the reader has lists (without them it is always "All").
  function alActiveCount(hasLists) {
    return Object.entries(AL_DEFAULTS).filter(([k, v]) => (k !== 'scope' || hasLists) && alUi[k] !== v).length;
  }
  // Signal clusters (user, 2026-12-18: "add the other signal clusters like
  // b2, b3 and b4 and their opposites"; "fill in the signal clusters with
  // real data"): SIGNAL_TF has B1/S1 only; Daily has B1-B4 and S1-S4. Data:
  // signal_clusters.json (webapp/signal_clusters.py), fetched the first time
  // the Alerts tab draws. A pick works alone: no other Alerts filter applies
  // (user's choice, 2026-12-18).
  function alSignalClusterCodes() {
    return alUi.tf === 'D' || alDuo() ? ['B1', 'B2', 'B3', 'B4', 'S1', 'S2', 'S3', 'S4'] : ['B1', 'S1'];
  }
  let scData = null, scLoading = null;
  function scLoad() {
    if (scData || scLoading) return scLoading;
    scLoading = fetchJson('/api/signal-clusters', null)
      .then(d => { scData = d && d.tf ? d : { min: {}, tf: {}, failed: !d }; })
      .catch(err => { scData = { min: {}, tf: {}, failed: true }; reportFailure('loading signal clusters', err); })
      .finally(() => { scLoading = null; if (alOnScreen()) renderAlerts(); });
    return scLoading;
  }
  // LAPTOP AND iPAD: 3-HOUR AND DAILY ALERTS IN A BOX EACH, under a wide chart
  // (user, 2026-12-26: "I don't want them looking the same" as the Watchlist;
  // picked from two pictures). The timeframe switch is the phone's only.
  const alDuo = () => !CHART_WIN && desktopChartMedia.matches;
  // The lists read alUi.tf: one box's timeframe while its part is made.
  function alAs(tf, make) { const was = alUi.tf; alUi.tf = tf; try { return make(); } finally { alUi.tf = was; } }
  const alEachTf = make => alDuo() ? AL_TFS.map(tf => alAs(tf, make)) : [make()];
  const scTfKey = () => (alUi.tf === 'D' ? 'D' : SIGNAL_TF);
  const scOpp = code => (code[0] === 'B' ? 'S1' : 'B1');
  function scList(code) { return ((scData && scData.tf && scData.tf[scTfKey()]) || []).filter(c => c[1] === code); }
  function scWhen(bar) {
    const ms = reelParseTs(bar);
    if (!isFinite(ms)) return escText(bar);
    // Daily is a date (no time zone to apply); 3H shows the bar's opening in local time.
    return String(bar).length > 10
      ? new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      : new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  function scListHtml() {
    const code = alUi.sigc, tf = scTfKey(), tfName = tf === 'D' ? 'Daily' : SIGNAL_TF;
    if (!scData) { scLoad(); return '<div class="al-empty">Loading signal clusters…</div>'; }
    if (scData.failed) return '<div class="al-empty">Signal clusters could not be loaded. They come back with the next data run.</div>';
    const list = scList(code), min = scData.min && scData.min[tf], opp = scOpp(code);
    const unit = tf === 'D' ? 'day' : `${tfName} bar`;
    let h = `<div class="sc-head"><b>${list.length} ${code} clusters</b> · ${tfName} · ${min || '?'}+ instruments with ${code} on the same ${unit}. Days: until each one's next ${opp}.</div>`;
    if (!list.length) return h + `<div class="al-empty">No ${code} clusters on ${tfName} in the charts' history.</div>`;
    const lim = 25 * (1 + alUi.more);
    list.slice(0, lim).forEach(([bar, , why, members]) => {
      h += `<div class="al-day sc-day">${scWhen(bar)} · ${code} × ${members.length}</div><div class="sc-why">${escText(why)}</div>`;
      h += members.map(([name, days, open]) => `<button class="al-row sc-row" data-al-open="${escText(name)}" data-al-tf="${tf}" data-al-at="${escText(bar)}">
          ${wlBadge(name, allData.find(d => d.instrument_name === name)?.asset_class)}<b class="al-name">${escText(name)}</b><span class="sc-days${open ? ' open' : ''}">${open ? `open · ${days} d so far` : `${opp} after ${days} d`}</span></button>`).join('');
    });
    if (list.length > lim) h += `<button class="al-more" data-al-more="1">Show more (${list.length - lim} clusters left)</button>`;
    return h;
  }
  function alMenuHtml(hasLists, nOn) {
    const opt = (group, v, l) => `<button type="button" role="menuitemradio" aria-checked="${alUi[group] === v}" class="${alUi[group] === v ? 'on' : ''}" data-al-${group}="${v}">${l}</button>`;
    const sec = (hd, body, attrs = '') => `<div class="fdrop-sec al-fsec"${attrs}><div class="fdrop-hd">${hd}</div><div class="fdrop-opts">${body}</div></div>`;
    const group = (name, opts) => opts.map(([v, l]) => opt(name, v, l)).join('');
    const widths = [[0.25, 'Tight ¼'], [0.5, 'Medium ½'], [1, 'Wide 1']].map(([v, l]) =>
      `<button type="button" class="tf-seg${clusterWidth === v ? ' on' : ''}" data-cluster-width="${v}" aria-pressed="${clusterWidth === v}">${l}</button>`).join('');
    const tfName = alDuo() ? `${SIGNAL_TF} and Daily` : alUi.tf === 'D' ? 'Daily' : SIGNAL_TF;
    return [
      sec('Show', group('kind', [['all', 'Everything'], ['sig', 'Signals & pullbacks'], ['ma', `${SIGNAL_TF} entry context`], ['lines', 'My lines']])),
      hasLists ? sec('Instruments', group('scope', [['mine', 'My lists'], ['all', 'All instruments']])) : '',
      sec('Daily main trend', group('main', [['all', 'All'], ['UPTREND', 'Main ▲'], ['DOWNTREND', 'Main ▼'], ['NEUTRAL', 'Unavailable']])),
      sec(`${SIGNAL_TF} trend`, group('relation', [['all', 'All'], ['aligned', 'Aligned'], ['minor', 'Minor trend']])),
      `<div class="fdrop-sec al-fsec" data-cluster-scope="alerts"><div class="fdrop-hd">MA clusters</div><div class="fdrop-opts">${
        CLUSTER_OPTIONS.map(([k, l]) => `<button type="button" role="menuitemradio" aria-checked="${alUi.cluster === k}" class="${alUi.cluster === k ? 'on' : ''}" data-cluster-mode="${k}">${l}</button>`).join('')
      }</div><div class="tf-switch al-fseg" role="group" aria-label="MA cluster width">${widths}</div></div>`,
      sec(`Signal clusters <small>${tfName}${!alDuo() && scData && scData.min && scData.min[scTfKey()] ? ` · ${scData.min[scTfKey()]}+ on one ${alUi.tf === 'D' ? 'day' : 'bar'}` : ''}</small>`,
        opt('sigc', '', 'Off') + alSignalClusterCodes().map(c => {
          const n = scData && !scData.failed ? alEachTf(() => scList(c).length).reduce((a, b) => a + b) : null;
          return `<button type="button" role="menuitemradio" aria-checked="${alUi.sigc === c}" class="${alUi.sigc === c ? 'on' : ''}" data-al-sigc="${c}">${c} clusters${n == null ? '' : `<i>${n}</i>`}</button>`;
        }).join('')),
      nOn ? `<div class="al-freset"><button type="button" data-al-reset="1">Reset filters</button></div>` : '',
    ].join('');
  }

  // Shared definition across all tabs, independent of chart zoom and price scale.
  let clusterWidth = 0.25;
  try { const saved=Number(localStorage.getItem('swingpulse-cluster-width')); if ([0.25,0.5,1].includes(saved)) clusterWidth=saved; } catch (_) {}
  // Button-sized names for the same modes (the dropdown shows the full ones).
  const CLUSTER_SHORT = { any: 'Has cluster', multi: 'Mixed TF', near: 'Near cluster', crossed: `${SIGNAL_TF} crossed`, rejected: `${SIGNAL_TF} rejected` };
  const CLUSTER_OPTIONS = [['all','All instruments'],['any','Has MA cluster'],['multi','Mixed timeframes'],['near','Price near cluster'],['crossed',`${SIGNAL_TF} crossed cluster`],['rejected',`${SIGNAL_TF} rejected cluster`]];
  function clusterMatches(row, mode) { return SPTrendContext.matchesCluster(row, channelTrend, mode, clusterWidth); }
  function clusterFilterHtml(scope, mode) {
    const label=CLUSTER_OPTIONS.find(([k])=>k===mode)?.[1] || 'All instruments';
    return `<details class="sp-cluster-filter filter-pill"><summary>MA clusters${mode==='all'?'':' · '+label}</summary><div class="sp-cluster-pop filter-pop" data-cluster-scope="${scope}">
      <div class="sp-cluster-options">${CLUSTER_OPTIONS.map(([k,l])=>`<button data-cluster-mode="${k}" class="${mode===k?'on':''}">${l}</button>`).join('')}</div>
      <small>Maximum gap between the outer averages, compared with the usual daily range.</small>
      <div class="sp-cluster-options">${[[0.25,'Tight · ¼ range'],[0.5,'Medium · ½ range'],[1,'Wide · 1 range']].map(([v,l])=>`<button data-cluster-width="${v}" class="${clusterWidth===v?'on':''}">${l}</button>`).join('')}</div>
      <small>Daily 50/250/500 · Weekly 50/250/500 · Monthly 50. Completed periods only. Missing history is excluded.</small>
    </div></details>`;
  }
  // The same choices as a dropdown-menu section (Watchlist and Charts).
  // SECTOR / INDUSTRY (user, 2026-10-25: "filter by sector and industry").
  // The old Scanner tab had a sector dropdown; it was hidden with that tab on
  // 2026-09-27 and never carried over. Stock sectors only: Crypto, Index,
  // Commodities and Currency are what the Class menu already picks. The
  // industry list appears once a sector is chosen and holds only that
  // sector's industries; counts are over every instrument, not the filtered
  // list.
  function sectorLists(sector) {
    const NON_STOCK_SECTORS = new Set(['Crypto', 'Index', 'Commodities', 'Currency']);
    const tally = keep => {
      const m = new Map();
      allData.forEach(d => { const k = keep(d); if (k) m.set(k, (m.get(k) || 0) + 1); });
      return [...m].sort((a, b) => a[0].localeCompare(b[0]));
    };
    return { sectors: tally(d => !NON_STOCK_SECTORS.has(d.sector) && d.sector),
             industries: sector ? tally(d => d.sector === sector && d.industry) : [] };
  }
  function sectorMatches(d, sector, industry) {
    return (!sector || d.sector === sector) && (!industry || d.industry === industry);
  }
  function sectorDropValue(sector, industry) { return industry ? [industry] : sector ? [sector] : []; }

  const clusterStatus = zone => ({crossed:`${SIGNAL_TF} crossed `+zone.side,rejected:`${SIGNAL_TF} rejected `+(zone.side==='up'?'upward':'downward'),touched:`${SIGNAL_TF} touched`,near:'Price nearby',away:'Away from price'}[zone.state]);
  function clusterBadgeHtml(row, detailed=false) {
    const found=SPTrendContext.clusters(row,channelTrend,clusterWidth), zone=found.zones[0];
    if (!zone) return '';
    const status=clusterStatus(zone);
    return `<span class="sp-cluster-badge" title="Confirmed higher-timeframe averages · ${escText(found.asOf)}">MA cluster · ${zone.members.map(m=>m.id).join(' + ')}${detailed?`<span>${wlFmtPrice(zone.lo)}–${wlFmtPrice(zone.hi)} · ${status}</span>`:''}</span>`;
  }
  function clusterMarketHtml() {
    const covered=allData.filter(row=>SPTrendContext.clusters(row,channelTrend,clusterWidth).available).length;
    const choices=[['any','With clusters'],['near','Near price'],['crossed',`${SIGNAL_TF} crossings`],['rejected',`${SIGNAL_TF} rejections`]];
    const counts=choices.map(([mode,label])=>`<button class="sp-main-count" data-cluster-open="${mode}"><span>${label}</span><b>${allData.filter(row=>clusterMatches(row,mode)).length}</b></button>`).join('');
    const rows=allData.filter(row=>clusterMatches(row,mkUi.cluster));
    return `<section class="card sp-cluster-market"><div class="card-header"><h3>Moving-average clusters</h3></div><div class="sp-cluster-counts">${counts}</div>
      ${clusterFilterHtml('market',mkUi.cluster)}<p class="mk-note">Available for ${covered} of ${allData.length} instruments. Daily main trend stays separate.</p>
      ${rows.slice(0,8).map(row=>{
        const zone=SPTrendContext.clusters(row,channelTrend,clusterWidth).zones[0], name=row.instrument_name;
        return alRowHtml({ name, attrs: `data-cluster-instrument="${escText(name)}"`,
          text: `${zone.members.map(m=>m.id).join(' + ')} · ${clusterStatus(zone).replace(' from price', '').replace('Price nearby', 'Nearby')}`, right: `${wlFmtPrice(zone.lo)}–${wlFmtPrice(zone.hi)}` });
      }).join('')}
    </section>`;
  }
  // ONE ALERT, ONE ROW, as on the Watchlist (user, 2026-12-25: "give the alert
  // tab the same look and feel"): badge, name with its main trend, what
  // happened; the price now and the move since on the right. A tap opens the
  // chart at the alert. `since` is {px, dir} or null; `right` replaces it.
  function alRowHtml({ name, tf, at, text, since, right, cls = '', attrs = '' }) {
    const d = allData.find(row => row.instrument_name === name), x = wlQuote(name);
    return `<button class="al-row${cls}" ${attrs || `data-al-open="${escText(name)}" data-al-tf="${tf}" data-al-at="${escText(at || '')}"`}>
      ${wlBadge(name, d && d.asset_class)}
      <span class="al-names"><span class="al-sym"><b class="al-name">${escText(name)}</b>${wlTrendMark(d)}</span><span class="al-what">${text}</span></span>
      <span class="al-end"><span class="al-now">${x ? wlFmtPrice(x.p) : '—'}</span>${right != null ? `<span class="al-since">${right}</span>`
        : since ? `<span class="al-since" data-px="${since.px}" data-dir="${since.dir}">${alSinceHtml(name, since.px, since.dir)}</span>` : ''}</span>
    </button>`;
  }
  function alSinceHtml(name, px, dir) {
    const v = alSince(name, px, dir);
    if (v == null) return '';
    const flat = Math.abs(v) < 0.005;
    return `<span class="${flat ? '' : v > 0 ? 'al-good' : 'al-bad'}">${flat ? '0.00%' : wlFmtPct(v)}</span> since`;
  }
  // The clock time of an alert; its day is the heading above it. Daily alerts have none.
  const alClock = t => /\d:\d\d/.test(String(t)) ? ' · ' + escText(alWhen(t).replace(/^[A-Za-z]{3},? /, '')) : '';
  const alLevels = row => `<details class="al-lv"><summary>Levels</summary>${setupContextHtml(row)}</details>`;
  function alVisibleNames() {
    const h = window.innerHeight || 800;
    return [...new Set([...document.querySelectorAll('#alertsPane .al-row[data-al-open]')].filter(r => {
      const b = r.getBoundingClientRect();
      return b.bottom > -h && b.top < 2 * h;
    }).map(r => r.dataset.alOpen))].slice(0, 90);
  }
  function alPaintLive(names) {
    names.forEach(n => document.querySelectorAll(`#alertsPane .al-row[data-al-open="${CSS.escape(n)}"]`).forEach(row => {
      const x = wlQuote(n), now = row.querySelector('.al-now'), since = row.querySelector('.al-since[data-px]');
      if (!x || !now) return;
      now.textContent = wlFmtPrice(x.p);
      if (since) since.innerHTML = alSinceHtml(n, +since.dataset.px, +since.dataset.dir);
    }));
  }

  function minorSwingCards(lists, scope) {
    if (alUi.tf==='D' || !['all','ma'].includes(alUi.kind)) return '';
    const rows = allData.filter(row=>SPTrendContext.snapshot(row,SIGNAL_TF,channelTrend)?.setup?.minorOpportunity &&
      (scope!=='mine'||row.instrument_name in lists) && clusterMatches(row,alUi.cluster) &&
      SPTrendContext.matches(row,channelTrend,{main:alUi.main,relationship:alUi.relation})).slice(0,30).map(row=>{
      const event=SPTrendContext.snapshot(row,SIGNAL_TF,channelTrend).setup.minorOpportunity;
      const up = event.direction === 'UPTREND';
      return alRowHtml({ name: row.instrument_name, tf: SIGNAL_TF, at: event.at,
        text: `<b class="${up ? 'al-up' : 'al-dn'}">Minor ${up ? 'buy' : 'sell'} setup</b> · D50 · ${alWhen(event.at)}` }) + alLevels(row);
    }).join('');
    return rows && `<div class="al-day">Minor ${SIGNAL_TF} setups</div>` + rows;
  }
  document.addEventListener('click', e=>{
    const mode=e.target.closest('[data-cluster-mode]'), width=e.target.closest('[data-cluster-width]');
    if (mode || width) {
      const scope=(mode||width).closest('[data-cluster-scope]')?.dataset.clusterScope;
      if (width) { clusterWidth=Number(width.dataset.clusterWidth); try { localStorage.setItem('swingpulse-cluster-width',String(clusterWidth)); } catch (_) {} }
      if (mode) {
        if (scope==='watchlist') { wlUi.cluster=mode.dataset.clusterMode; wlSaveUi(); }
        if (scope==='alerts') { alUi.cluster=mode.dataset.clusterMode; alSaveUi(); }
        if (scope==='market') { mkUi.cluster=mode.dataset.clusterMode; try { localStorage.setItem('swingpulse-mk-ui',JSON.stringify(mkUi)); } catch (_) {} }
      }
      renderWatchlist(); buildReel(); renderAlerts(); renderMarketToday();
      return;
    }
    const open=e.target.closest('[data-cluster-open]'), instrument=e.target.closest('[data-cluster-instrument]');
    if (open || instrument) {
      const names=allData.filter(row=>clusterMatches(row,open?.dataset.clusterOpen||mkUi.cluster)).map(row=>row.instrument_name);
      const name=instrument?.dataset.clusterInstrument||names[0];
      if (name) openChartFor(name,{label:'MA clusters',names});
    }
  });

  function mainTrendOf(item) { return SPTrendContext.daily(item, channelTrend); }
  function trendContextHtml(item, tf = SIGNAL_TF, compact = false, prefix = 'Main') {
    const c = SPTrendContext.context(item, channelTrend);
    const main = `${prefix} ${SPTrendContext.glyph(c.main)} ${SPTrendContext.label(c.main)}`;
    const dir = c.h1;
    // Weekly and Monthly have no setup read of their own; like Daily they
    // show the main trend alone, never the 1H relation under their name.
    const detail = tf !== SIGNAL_TF ? 'Daily · confirmed close' :
      (dir === 'NEUTRAL' ? `${tf} direction unclear` : SPTrendContext.relationText(c.main, dir, tf));
    const color = c.main === 'UPTREND' ? 'up' : c.main === 'DOWNTREND' ? 'down' : 'flat';
    return `<span class="sp-trend-context${compact ? ' compact' : ''}" data-main-trend="${c.main}" title="Daily main trend as of ${escText(c.asOf || 'unavailable')}"><b class="${color}">${main}</b><span>${detail}</span></span>`;
  }

  function mainTrendMarketHtml() {
    const options = [['UPTREND', 'Main uptrend'], ['DOWNTREND', 'Main downtrend'], ['NEUTRAL', 'Unavailable']];
    const counts = options.map(([direction, label]) => {
      const rows = allData.filter(row => mainTrendOf(row) === direction);
      const aligned = rows.filter(row => SPTrendContext.context(row, channelTrend).h1Relation === 'aligned').length;
      const minor = rows.filter(row => SPTrendContext.context(row, channelTrend).h1Relation === 'minor').length;
      return `<button class="sp-main-count" data-mk-main="${direction}"><span>${label}</span><b>${rows.length}</b><small>${direction === 'NEUTRAL' ? 'Daily history needed' : `${SIGNAL_TF} · ${aligned} aligned · ${minor} minor${rows.length - aligned - minor ? ' · ' + (rows.length - aligned - minor) + ' unavailable' : ''}`}</small></button>`;
    }).join('');
    return `<section class="card sp-main-summary"><div class="card-header"><h3>Daily main trends</h3></div><div class="sp-main-counts">${counts}</div><p class="mk-note">Daily sets the main trend. ${SIGNAL_TF} shows the setup direction and the entry detail.</p></section>`;
  }

  function workflowRowValues() {
    if (!channelTrend?.workflow_version) return;
    for (const row of allData) for (const tf of ['D', SIGNAL_TF]) {
      const snapshot = SPTrendContext.snapshot(row, tf, channelTrend);
      const prefix = tf === 'D' ? '' : SIGNAL_PREFIX;
      // Old full-ribbon B1/S1 must not be presented as Daily-500 reversals.
      row[prefix + 'primary_signal'] = '';
      row[prefix + 'signal_confidence'] = '';
      if (!snapshot) continue;
      // HOW_I_READ_THE_MARKET.md: B5/S5 are on the chart only, and B2/S2 are
      // never the active signal, so a row shows one only while it is new.
      const events = (snapshot.events || []).filter(e => !/^[BS]5$/.test(e.code)
        && (!/^[BS]2$/.test(e.code) || e.at === snapshot.asOf)), last = events[events.length - 1];
      if (tf === SIGNAL_TF) {
        row[prefix + 'close'] = snapshot.close;
        row[prefix + 'date'] = snapshot.asOf;
        for (const [p, value] of Object.entries(snapshot.mas || {})) row[prefix + 'ma_' + p] = value;
        // The published 3H words and run length still come from the old
        // all-three-MAs rule; these are the rules file's.
        row[prefix + 'confirmation_status'] = `${SIGNAL_TF} direction: ${(snapshot.direction || '').toLowerCase() || 'unavailable'}`
          + (snapshot.provisional ? ' (a cross of MA500 is waiting to be confirmed)' : '');
        row[prefix + 'established_trend'] = snapshot.direction;
        row[prefix + 'trend_run_days'] = '';
      }
      row[prefix + 'trend_direction'] = snapshot.direction;
      row[prefix + 'last_signal'] = last?.code || '';
      // Kept together: the details page read the code and price from one rule
      // run and the date from another.
      row[prefix + 'last_signal_type'] = last?.code || '';
      row[prefix + 'last_signal_price'] = Number.isFinite(last?.price) ? last.price : '';
      row[prefix + 'last_signal_date'] = last?.at || '';
      row[prefix + 'last_signal_days_ago'] = last ? Math.max(0, (reelParseTs(snapshot.asOf) - reelParseTs(last.at)) / 864e5) : '';
      if (last && last.at === snapshot.asOf) row[prefix + 'primary_signal'] = last.code;
    }
  }

  function setupContextHtml(item) {
    const h1 = SPTrendContext.snapshot(item, SIGNAL_TF, channelTrend);
    const price = h1?.close;
    const levels = h1?.setup?.levels || [50,250,500].map(p=>({id:'D'+p,value:item['ma_'+p]}));
    const positions = levels.map(level => {
      const value = Number(level.value);
      if (!Number.isFinite(price) || !Number.isFinite(value) || !value) return '';
      const distance = SPTrendContext.distance(price, value);
      return `<span>${price >= value ? 'Above' : 'Below'} ${escText(level.id)} · ${Math.abs(distance).toFixed(1)}%</span>`;
    }).filter(Boolean).join('');
    return `${trendContextHtml(item, SIGNAL_TF, true)}${clusterBadgeHtml(item, true)}<span class="sp-setup-levels">${positions}</span>`;
  }

  function levelContextCards(lists, scope) {
    if (alUi.tf==='D' || !['all','ma'].includes(alUi.kind)) return '';
    const cards=[];
    for (const row of allData) {
      if (scope==='mine' && !(row.instrument_name in lists)) continue;
      if (!clusterMatches(row,alUi.cluster) || !SPTrendContext.matches(row,channelTrend,{main:alUi.main,relationship:alUi.relation})) continue;
      const setup=SPTrendContext.snapshot(row,SIGNAL_TF,channelTrend)?.setup;
      if (!setup?.interactions?.length) continue;
      const last=setup.interactions[setup.interactions.length-1];
      const members=setup.interactions.filter(e=>e.at===last.at && e.kind===last.kind && e.direction===last.direction);
      const name=row.instrument_name;
      const up = last.direction === 'UPTREND';
      cards.push({ at: last.at, html: alRowHtml({ name, tf: SIGNAL_TF, at: last.at,
        text: `<b class="${up ? 'al-up' : 'al-dn'}">${last.kind === 'cross' ? 'Crossed' : 'Rejected'} ${members.map(e => escText(e.reference)).join(' + ')} ${up ? 'up' : 'down'}</b> · ${alWhen(last.at)}` }) + alLevels(row) });
    }
    cards.sort((a,b)=>b.at.localeCompare(a.at));
    return cards.length ? `<div class="al-day">${SIGNAL_TF} at Daily, Weekly and Monthly levels</div>`+cards.slice(0,24).map(c=>c.html).join('') : '';
  }

  function entryContextCards(lists, scope) {
    if (alUi.tf === 'D' || !['all', 'ma'].includes(alUi.kind)) return '';
    const entries = alertsData?.linked_entries || {};
    const rows = allData.filter(row => entries[row.instrument_name]?.length && clusterMatches(row, alUi.cluster) &&
      (scope !== 'mine' || row.instrument_name in lists) &&
      SPTrendContext.matches(row, channelTrend, {main:alUi.main, relationship:alUi.relation}));
    if (!rows.length) return '';
    return `<div class="al-day">${SIGNAL_TF} entry context · current ${SIGNAL_TF} direction</div>` + rows.slice(0, 40).map(row => {
      const name = row.instrument_name, entry = entries[name][0];
      return alRowHtml({ name, tf: SIGNAL_TF, at: entry.at, right: `level ${wlFmtPrice(entry.level)}`,
        text: `${entry.kind === 'cross' ? 'Crossed' : entry.kind === 'rejection' ? 'Rejected' : 'Touched'} ${escText(entry.reference || 'D' + entry.period)} · ${alWhen(entry.at)}` }) + alLevels(row);
    }).join('');
  }

  async function renderAlerts() {
    const host = document.getElementById('alertsPane');
    if (!host) return;
    const lists = alListIndex();
    const hasLists = Object.keys(lists).length > 0;
    const scope = hasLists ? alUi.scope : 'all';
    const ev = (alertsData && alertsData.workflow_ev) || [];
    const keep = e => !HIDDEN_INSTRUMENTS.has(e[0]) && (scope !== 'mine' || e[0] in lists)
      && clusterMatches(allData.find(row => row.instrument_name === e[0]), alUi.cluster)
      && SPTrendContext.matches(allData.find(row => row.instrument_name === e[0]), channelTrend, {main:alUi.main, relationship:alUi.relation})
      && AL_TFS.includes(e[1])
      && (alUi.tf === 'all' || e[1] === alUi.tf)
      && (alUi.kind === 'all' || (alUi.kind === 'sig' ? /^[BS][1-4]$/.test(e[2]) : false));
    if (!scData) scLoad();   // the Filter's Signal clusters (counts, and the list when picked)
    if (alUi.sigc && !alSignalClusterCodes().includes(alUi.sigc)) alUi.sigc = '';

    // One line, like the Watchlist's (2026-12-25): the timeframes as tabs, the
    // round Filter button (#alMenuFilter, alMenuHtml); one-tap filters under it.
    const nOn = alActiveCount(hasLists);
    const menu = document.getElementById('alMenuFilter');
    if (menu) menu.innerHTML = alMenuHtml(hasLists, nOn);
    const menuOpen = !!(menu && !menu.hidden);
    const chip = (group, v, l) => { const on = alUi[group] === v;
      return `<button type="button" class="lg-chip${on ? ' on' : ''}" data-al-${group}="${on && v !== 'all' ? 'all' : v}" aria-pressed="${on}">${l}</button>`; };
    const filterBtn = `<button type="button" class="fdrop-btn lg-round lg-filter${nOn ? ' on' : ''}${menuOpen ? ' open' : ''}" id="alFilterBtn" data-fdrop="alMenuFilter" aria-haspopup="menu" aria-expanded="${menuOpen}" aria-label="Filter${nOn ? ` · ${nOn} set` : ''}"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4"/></svg><b class="lg-badge" id="alFilterN"${nOn ? '' : ' hidden'}>${nOn}</b></button>`;
    const top = () => `<div class="al-top"><div class="al-chips al-bar">
        <span class="al-tfsw" role="group" aria-label="Alerts timeframe">${[[SIGNAL_TF, SIGNAL_TF], ['D', 'Daily']].map(([v, l]) =>
          `<button type="button" class="al-chip lg-cap${alUi.tf === v ? ' on' : ''}" data-al-tf="${v}" aria-pressed="${alUi.tf === v}">${l}</button>`).join('')}</span>
        ${filterBtn}
      </div></div>
      <div class="lg-smart al-smart" role="group" aria-label="Quick filters">${hasLists ? chip('scope', 'mine', 'My lists') : ''}${chip('main', 'UPTREND', '▲ Main up')}${chip('main', 'DOWNTREND', '▼ Main down')}${chip('kind', 'sig', 'Signals only')}${chip('kind', 'lines', 'My lines')}</div>`;
    // One timeframe's alerts.
    const list = () => {
      // A signal-cluster pick works alone (user, 2026-12-18): its list only.
      if (alUi.sigc) return scListHtml();
      let h = `<div class="al-lines" data-al-lines="${alUi.tf}"></div>`;
      // Newest first (user, 2026-12-26: "dates in proper order"): the feed puts Daily
      // B1 / S1 before everything else, which stays the order within one time.
      const shown = alUi.kind === 'lines' ? [] : ev.filter(keep).sort((a, b) => (a[5] < b[5]) - (a[5] > b[5]));
      const lim = AL_PAGE * (1 + alUi.more);
      if (!alertsData?.workflow_version) {
        h += `<div class="al-empty">Updated Daily and ${SIGNAL_TF} alerts arrive with the next data run.</div>`;
      } else if (alUi.kind !== 'lines' && alUi.kind !== 'ma') {
        if (!shown.length) {
          h += `<div class="al-empty">No alerts ${scope === 'mine' ? 'on your lists ' : ''}in the last few days${alUi.tf !== 'all' ? ' on ' + AL_TF_LBL[alUi.tf] : ''}.${scope === 'mine' ? ' <button class="al-link" data-al-scope="all">Show all instruments</button>' : ''}</div>`;
        }
        let day = '';
        shown.slice(0, lim).forEach(e => {
          const [name, tf, kind, , dir, t, px] = e;
          const dk = alDayKey(t);
          if (dk !== day) { day = dk; h += `<div class="al-day">${escText(dk)}</div>`; }
          const what = /^[BS][234]$/.test(kind) ? `<b class="${kind[0] === 'B' ? 'al-up' : 'al-dn'}">${kind} pullback</b>` : `<b class="${dir > 0 ? 'al-up' : 'al-dn'}">${kind} turns ${dir > 0 ? 'up' : 'down'}</b>`;
          h += alRowHtml({ name, tf, at: t, text: `${what} · ${wlFmtPrice(px)}${alClock(t)}`, since: { px, dir } });
        });
        if (shown.length > lim) h += `<button class="al-more" data-al-more="1">Show more (${shown.length - lim} left)</button>`;
      }
      h += minorSwingCards(lists, scope);
      h += levelContextCards(lists, scope);
      h += entryContextCards(lists, scope);
      if (alUi.kind === 'ma' && !entryContextCards(lists, scope) && !minorSwingCards(lists, scope) && !levelContextCards(lists, scope)) h += '<div class="al-empty">No recent setup or entry context matches these filters.</div>';
      return h;
    };
    const duo = alDuo(), at = [...host.querySelectorAll('.al-feed')].map(x => x.scrollTop);
    host.classList.toggle('al-duo', duo);
    host.innerHTML = !duo ? top() + list() + (alUi.sigc ? '' : alStatsHtml())
      : AL_TFS.map(tf => alAs(tf, () => `<section class="al-box" aria-label="${tf === 'D' ? 'Daily' : '3-hour'} alerts">
          <header><b>${tf === 'D' ? 'Daily' : '3-hour'} alerts</b><span>${alUi.sigc ? `${alUi.sigc} clusters` : (scope === 'mine' ? 'my lists' : 'all instruments') + ' · newest first'}</span>${tf === 'D' ? filterBtn : ''}</header>
          <div class="al-feed">${list()}</div></section>`))
        .join('<div id="alDivider" role="separator" aria-orientation="vertical" aria-label="Width of the two boxes" title="Drag to resize; double click to reset" tabindex="0"></div>');
    host.querySelectorAll('.al-feed').forEach((x, i) => { x.scrollTop = at[i] || 0; });
    desktopSplitSync();
    if (alUi.sigc) return;

    // Drawn lines: needs bundles for sloped lines, so filled in after.
    const boxes = [...host.querySelectorAll('[data-al-lines]')];
    if (alUi.kind !== 'all' && alUi.kind !== 'lines') return;
    let rows = [];
    try { rows = await alLineAlerts(); } catch (_) { rows = []; }
    if (!boxes.length || !document.body.contains(boxes[0])) return;
    rows = rows.filter(r => clusterMatches(allData.find(row => row.instrument_name === r.name), alUi.cluster) && (scope !== 'mine' || r.name in lists) && AL_LINE_TFS.includes(r.tf)
      && SPTrendContext.matches(allData.find(row => row.instrument_name === r.name), channelTrend, {main:alUi.main, relationship:alUi.relation}));
    boxes.forEach(box => {
      const mine = rows.filter(r => r.tf === box.dataset.alLines);
      if (!mine.length) {
        box.innerHTML = alUi.kind === 'lines'
          ? `<div class="al-empty">Price is not at any line you drew${scope === 'mine' ? ' on your lists' : ''}. Lines, entry marks, ladders, trend lines and channels count.</div>` : '';
        return;
      }
      box.innerHTML = `<div class="al-day">Your lines · current quote context</div>` + mine.map(r =>
        alRowHtml({ name: r.name, tf: r.tf, cls: ' al-line', right: `line ${wlFmtPrice(r.lvl)}`,
          text: r.crossed ? `<b class="${r.up ? 'al-up' : 'al-dn'}">Crossed ${r.up ? 'up through' : 'down through'} your ${escText(r.what)}</b> today`
            : `<b class="al-touch">At your ${escText(r.what)}</b> · ${wlFmtPct((r.dist / r.lvl) * 100).replace(/^[+−]/, '')} away` })).join('');
    });
  }

  // Follow-through record: how often alerts of each kind went their way, 1h /
  // 1d / 1w later, against how often ANY bar of that timeframe moved that way.
  function alStatsHtml() {
    // The old percentages were measured on different signal rules.
    if (alertsData?.workflow_version) return '';
    const st = alertsData && alertsData.stats;
    if (!st) return '';
    const rows = [[`${SIGNAL_TF}|B1`, `${SIGNAL_TF} B1`], [`${SIGNAL_TF}|S1`, `${SIGNAL_TF} S1`], ['D|B1', 'Daily B1'], ['D|S1', 'Daily S1'],
                  [`${SIGNAL_TF}|X`, 'Daily-MA cross'], [`${SIGNAL_TF}|T`, 'Daily-MA touch']];
    const cell = (s, h) => {
      const v = s && s.h && s.h[h];
      if (!v) return '<td>—</td>';
      const edge = v[2] != null ? v[0] - v[2] : null;
      return `<td><b class="${edge == null ? '' : edge >= 2 ? 'al-good' : edge <= -2 ? 'al-bad' : ''}">${Math.round(v[0])}%</b><i>${v[2] != null ? Math.round(v[2]) + '%' : ''}</i></td>`;
    };
    const body = rows.filter(([k]) => st[k]).map(([k, lbl]) =>
      `<tr><th>${lbl}<i>${st[k].n.toLocaleString()}</i></th>${cell(st[k], '1h')}${cell(st[k], '1d')}${cell(st[k], '1w')}</tr>`).join('');
    return `<details class="al-stats"><summary>How alerts followed through</summary>
      <p>How often price went the alert's way afterwards (big number) against how often <em>any</em> bar did anyway (small). Green or red only when the gap is 2 points or more. Counted over every alert in the charts' history, automatically.</p>
      <table><thead><tr><th></th><th>1 hour</th><th>1 day</th><th>1 week</th></tr></thead><tbody>${body}</tbody></table></details>`;
  }

  // The charts follow the filter (user, 2026-12-18): a swipe moves through the
  // instruments the Alerts tab shows now, in its order.
  function alShownSet() {
    const names = [...new Set([...document.querySelectorAll('#alertsPane .al-row[data-al-open]')].map(x => x.dataset.alOpen).filter(Boolean))];
    const tfName = alUi.tf === 'D' ? 'Daily' : SIGNAL_TF;
    const label = alUi.sigc ? `${alUi.sigc} clusters${alDuo() ? '' : ` · ${tfName}`}`
      : `Alerts${alDuo() ? '' : ` · ${tfName}`}${alActiveCount(Object.keys(alListIndex()).length > 0) ? ' · filtered' : ''}`;
    return { label, names, kind: 'al' };
  }
  // The alert whose chart is open beside the list: an instrument can have several.
  const alRowKey = r => [r.dataset.alOpen, r.dataset.alTf, r.dataset.alAt].join('|');
  let alPicked = '';

  (function alWire() {
    const pane = document.getElementById('pane-scanner');
    if (!pane) return;
    // The Filter menu lives at body level, outside the pane. MA-cluster
    // picks are handled by the shared [data-cluster-mode] listener.
    const menu = document.getElementById('alMenuFilter');
    if (menu) menu.addEventListener('click', e => {
      const c = e.target.closest('[data-al-scope],[data-al-kind],[data-al-main],[data-al-relation],[data-al-sigc],[data-al-reset]');
      if (!c) return;
      if (c.dataset.alReset) Object.assign(alUi, AL_DEFAULTS);
      if ('alSigc' in c.dataset) alUi.sigc = c.dataset.alSigc;
      if (c.dataset.alScope) alUi.scope = c.dataset.alScope;
      if (c.dataset.alKind) alUi.kind = c.dataset.alKind;
      if (c.dataset.alMain) alUi.main = c.dataset.alMain;
      if (c.dataset.alRelation) alUi.relation = c.dataset.alRelation;
      alUi.more = 0;
      alSaveUi();
      renderAlerts();
    });
    pane.addEventListener('click', e => {
      const c = e.target.closest('[data-al-scope],[data-al-tf]:not(.al-row),[data-al-kind],[data-al-more],[data-al-main],[data-al-relation]');
      if (c && !c.classList.contains('al-row')) {
        if (c.dataset.alScope) alUi.scope = c.dataset.alScope;
        if (c.dataset.alTf && c.classList.contains('al-chip')) {
          alUi.tf = c.dataset.alTf;
          if (alUi.sigc && !alSignalClusterCodes().includes(alUi.sigc)) alUi.sigc = '';
        }
        if (c.dataset.alKind) alUi.kind = c.dataset.alKind;
        if (c.dataset.alMain) alUi.main = c.dataset.alMain;
        if (c.dataset.alRelation) alUi.relation = c.dataset.alRelation;
        if (c.dataset.alMore) alUi.more++; else alUi.more = 0;
        alSaveUi();
        renderAlerts();
        return;
      }
      const r = e.target.closest('.al-row');
      if (r && r.dataset.alOpen) {
        const at = r.dataset.alAt ? r.dataset.alAt.replace(' ', 'T') : '';
        alPicked = alRowKey(r);
        openChartAt(r.dataset.alOpen, r.dataset.alTf, at, alShownSet());
      }
    });
  })();

  // ── MARKET TAB (2026-09-27, replaced Dashboard) ──────────────────────────
  // The conditions around the reader's lists, all automatic: how far each listed
  // instrument is likely to move over 10 trading days (market.json — tested,
  // right ~8 in 10 times), and whether it is quiet or wild right now. The
  // movers, sector and momentum-ranking cards below are the old Dashboard's.
  const mkUi = { list: '', ccyTf: 'D', cluster: 'any', sec: 'trends' };
  try { Object.assign(mkUi, JSON.parse(localStorage.getItem('swingpulse-mk-ui') || '{}')); } catch (_) {}
  if (mkUi.ccyTf === '30m') mkUi.ccyTf = '1H';

  function mkRanges(lists) {
    const m = marketData && marketData.i;
    if (!m) return `<div class="card mk-card" id="mkRanges"><div class="card-header mk-h"><h3>Likely 10-day range</h3></div><div class="al-empty">Arrives with the next data run.</div></div>`;
    const L = (wlStore.lists || []);
    const cur = L.find(l => l.id === mkUi.list || l.name === mkUi.list) || L[0] || null;
    const names = cur ? cur.items : Object.keys(m).slice(0, 0);
    const cov = marketData.model && marketData.model.coverage ? Math.round(marketData.model.coverage['80']) : 78;
    const chips = L.map(l => `<button class="al-chip${cur && l.id === cur.id ? ' on' : ''}" data-mk-list="${escText(l.id)}">${escText(l.name)}</button>`).join('');
    let rows = '';
    (names || []).forEach(x => {
      if (wlIsDiv(x)) { rows += `<div class="mk-div">${escText(x.slice(1).trim())}</div>`; return; }
      const r = m[x];
      if (!r) return;
      const [close, lo, hi, , p80, rank] = r;
      const q = wlQuote(x);
      const px = q ? q.p : close;
      const mood = rank < (marketData.model.quiet_below || 20) ? ['quiet', 'Quiet'] : rank > (marketData.model.wild_above || 80) ? ['wild', 'Wild'] : ['normal', 'Normal'];
      // Where the price sits inside the band (0 = its low, 1 = its high).
      const pos = hi > lo ? Math.min(1, Math.max(0, (px - lo) / (hi - lo))) : 0.5;
      rows += `<button class="mk-row" data-mk-open="${escText(x)}">
        ${wlBadge(x, allData.find(d => d.instrument_name === x)?.asset_class)}<span class="mk-n"><b>${escText(x)}</b><i class="mk-mood ${mood[0]}">${mood[1]}</i></span>
        <span class="mk-band"><span class="mk-bar"><i style="left:${(pos * 100).toFixed(1)}%"></i></span>
          <span class="mk-lohi"><span>${wlFmtPrice(lo)}</span><b>±${p80.toFixed(1)}%</b><span>${wlFmtPrice(hi)}</span></span></span>
      </button>`;
    });
    if (!cur) rows = `<div class="al-empty">Make a list on the Watchlist tab and its instruments show here.</div>`;
    else if (!rows) rows = `<div class="al-empty">No range for this list's instruments yet.</div>`;
    return `<div class="card mk-card" id="mkRanges"><div class="card-header mk-h"><h3>Likely 10-day range</h3></div>
      <p class="mk-note">Where price has stayed 8 times in 10 over the next 10 trading days (tested on 2022–2026: ${cov}% inside). Size, not direction. The dot is today's price. <b>Quiet</b> / <b>Wild</b> = moving less / more than its usual year; quiet does not mean a breakout is coming.</p>
      ${L.length > 1 ? `<div class="al-chips">${chips}</div>` : ''}${rows}</div>`;
  }

  // ── Currency focus (2026-10-05, user: "make me focus on two going in the opposite
  // direction, then group the currency pairs affected by their cross current") ──
  // From trend_channels.json `ccy` (currency_index.focus): the 8 major currency
  // indices ranked, the strongest UPTREND vs the weakest DOWNTREND by the user's
  // channel rule, and the pairs that cross current runs through.
  function ccyFocusList(f) {
    if (!f) return [];
    const names = [f.strong + '_IDX', f.weak + '_IDX', f.main.pair]
      .concat(f.strong_vs.map(p => p.pair), f.weak_vs.map(p => p.pair));
    return [...new Set(names)].filter(n => allData.some(d => d.instrument_name === n));
  }
  function mkCcyFocus() {
    const F = channelTrend && channelTrend.ccy;
    if (!F || !(F.D || F['1H'])) return '';
    const tf = isTf(mkUi.ccyTf) && F[mkUi.ccyTf] ? mkUi.ccyTf : (F.D ? 'D' : '1H');
    const f = F[tf];
    const g = t => t === 'UPTREND' ? '▲' : t === 'DOWNTREND' ? '▼' : '—';
    const cls = t => t === 'UPTREND' ? 'up' : t === 'DOWNTREND' ? 'dn' : 'neu';
    const rank = f.rank.map(r => `<span class="cf-ccy ${cls(r.trend)}${r.ccy === f.strong || r.ccy === f.weak ? ' pick' : ''}">`
      + `${g(r.trend)} ${r.ccy}<i>${r.chg > 0 ? '+' : ''}${r.chg.toFixed(2)}%</i></span>`).join('');
    const row = p => `<button class="cf-row" data-ccy-open="${escText(p.pair)}">
        ${wlBadge(p.pair, 'Currency')}<b>${escText(p.pair)}</b><span class="cf-dir ${p.dir}">${p.dir === 'buy' ? 'BUY' : 'SELL'}</span>
        <span class="cf-own ${p.agree ? 'ok' : 'no'}">${p.agree ? '✓' : '✗'} channel ${g(p.trend)} · Main ${SPTrendContext.label(mainTrendOf(allData.find(row => row.instrument_name === p.pair)))}</span>
      </button>`;
    const grp = (title, list) => list.length ? `<div class="cf-gh">${title}</div>${list.map(row).join('')}` : '';
    const span = tf === 'D' ? '20 days' : '5 days';
    const head = f.confirmed
      ? `<b class="up">${f.strong} ▲</b> vs <b class="dn">${f.weak} ▼</b>`
      : `No two currencies in opposite trends — strongest <b>${f.strong}</b> vs weakest <b>${f.weak}</b>`;
    return `<div class="card mk-card" id="mkCcyFocus"><div class="card-header mk-h"><h3>Currency strength &amp; channels</h3>
        <div class="al-chips cf-tf">${[['1H', '1H'], ['D', 'Daily']].filter(([k]) => F[k]).map(([k, l]) =>
          `<button class="al-chip${k === tf ? ' on' : ''}" data-ccy-tf="${k}">${l}</button>`).join('')}</div></div>
      <p class="mk-note">The 8 currency indices by your channel rule (▲ ▼ —), strongest first by their ${span} move. The two going opposite ways, and the pairs their cross current runs through.</p>
      <div class="cf-rank">${rank}</div>
      <div class="cf-head">${head}</div>
      ${row(f.main)}
      ${grp(`${f.strong} against the other weak currencies`, f.strong_vs)}
      ${grp(`The other strong currencies against ${f.weak}`, f.weak_vs)}
      <button class="al-link" data-ccy-all>Open all in Charts ›</button></div>`;
  }

  // ONE SECTION AT A TIME on a phone (user, 2026-12-25: "And the last tab as
  // well"): the page was seven cards, about 5½ screens long. From 720px wide
  // all of them show in columns, without tabs (style.css). A tab whose
  // section has no data is hidden there too.
  const MK_SECS = [['trends', 'Trends'], ['ccy', 'Currencies'], ['range', '10-day range'], ['movers', 'Movers'], ['sectors', 'Sectors'], ['ranking', 'Ranking']];
  function mkTabs() {
    const pane = document.getElementById('pane-dashboard'), box = document.getElementById('mkTabs');
    if (!box) return;
    const sec = MK_SECS.some(([k]) => k === mkUi.sec) ? mkUi.sec : 'trends';
    pane.dataset.sec = sec;
    box.innerHTML = MK_SECS.map(([k, l]) => `<button type="button" class="lg-cap${k === sec ? ' on' : ''}" data-mk-sec="${k}" aria-pressed="${k === sec}">${l}</button>`).join('');
    const on = box.querySelector('.on');
    box.scrollLeft = Math.max(0, on.offsetLeft - 16 - (box.clientWidth - on.offsetWidth) / 2);
  }

  function renderMarketToday() {
    mkTabs();
    const host = document.getElementById('marketToday');
    if (!host) return;
    const lists = alListIndex();
    host.innerHTML = mainTrendMarketHtml() + clusterMarketHtml() + mkCcyFocus() + mkRanges(lists);
    // Momentum 20 opens in Charts as a set, like a watchlist.
    const lc = document.getElementById('leadersCard');
    if (lc && rotationData && rotationData.leaders && !lc.querySelector('.mk-open20')) {
      const hd = lc.querySelector('.card-header, h3');
      const btn = document.createElement('button');
      btn.className = 'al-link mk-open20';
      btn.dataset.mkOpen20 = '1';
      btn.textContent = 'Open all in Charts ›';
      (hd && hd.parentNode === lc ? hd : lc.firstElementChild || lc).insertAdjacentElement('afterend', btn);
    }
  }

  (function mkWire() {
    const pane = document.getElementById('pane-dashboard');
    if (!pane) return;
    pane.addEventListener('click', e => {
      const sec = e.target.closest('[data-mk-sec]');
      if (sec) {
        mkUi.sec = sec.dataset.mkSec;
        try { localStorage.setItem('swingpulse-mk-ui', JSON.stringify(mkUi)); } catch (_) {}
        mkTabs();
        return window.scrollTo({ top: 0, behavior: 'instant' });
      }
      const main = e.target.closest('[data-mk-main]');
      if (main) {
        const names = allData.filter(row => mainTrendOf(row) === main.dataset.mkMain).map(row => row.instrument_name);
        if (names.length) openChartFor(names[0], {label: `Daily main trend: ${SPTrendContext.label(main.dataset.mkMain)}`, names});
        return;
      }
      const l = e.target.closest('[data-mk-list]');
      if (l) { mkUi.list = l.dataset.mkList; try { localStorage.setItem('swingpulse-mk-ui', JSON.stringify(mkUi)); } catch (_) {} return renderMarketToday(); }
      const o = e.target.closest('[data-mk-open]');
      if (o) {
        const cur = (wlStore.lists || []).find(x => x.id === mkUi.list) || (wlStore.lists || [])[0];
        const names = cur ? cur.items.filter(x => !wlIsDiv(x)) : [];
        return openChartFor(o.dataset.mkOpen, names.length ? { label: cur.name, names } : null);
      }
      const ct = e.target.closest('[data-ccy-tf]');
      if (ct) { mkUi.ccyTf = ct.dataset.ccyTf; try { localStorage.setItem('swingpulse-mk-ui', JSON.stringify(mkUi)); } catch (_) {} return renderMarketToday(); }
      const co = e.target.closest('[data-ccy-open]'), ca = e.target.closest('[data-ccy-all]');
      if (co || ca) {
        const F = channelTrend && channelTrend.ccy;
        const tf = F && F[mkUi.ccyTf] ? mkUi.ccyTf : 'D';
        const names = ccyFocusList(F && F[tf]);
        if (!names.length) return;
        // The charts open on the timeframe the focus was read on.
        const go = () => openChartFor(co ? co.dataset.ccyOpen : names[0], { label: 'Currency focus', names });
        if (timeframe !== tf && typeof setTimeframe === 'function') { setTimeframe(tf); setTimeout(go, 50); } else go();
      }
      if (e.target.closest('[data-mk-open20]')) {
        const names = ((rotationData && rotationData.leaders && rotationData.leaders.list) || []).map(r => r.name)
          .filter(n => allData.some(d => d.instrument_name === n));
        if (names.length) openChartFor(names[0], { label: 'Momentum 20', names });
      }
    });
  })();

  // ─────────────────────────────────────────────────────────────────────────

  function effectiveTrend(item) {
    // Shared main-trend classification. Native 4H/1H directions are read
    // separately by SPTrendContext and never replace the Daily main trend.
    return mainTrendOf(item);
  }


  // "Fired on the newest bar we hold for THIS instrument" — the single
  // definition of a fresh fire. Per-instrument on purpose: feeds run at
  // different times and some names lag (a stale instrument's newest bar is not
  // today's date), so comparing against a global run date would call a
  // three-day-old fire "today". This is also what the card badge reads as
  // "Today"/"Latest bar" via signalAge(fireDate, itemDate).
  function firedOnLatestBar(item) {
    const fired = item[f('last_signal_date')] || '';
    return !!fired && fired === (item[f('date')] || '');
  }


  // What fired, in plain words (2026-09-11). This used to GRADE the signal —
  // ★ HIGH-CONVICTION / STRONG / LOW-EDGE / AVOID, from the backtest confidence
  // tier plus the sector mood. Neither survived a fair test: entries did no
  // better than random ones taken the same day in other markets, and the tiers
  // were fitted on the same trades they claimed to predict. A sell reads as a
  // warning for longs, because shorts lost after costs under every exit tested.
  // The one table of what each signal means, in the words of
  // HOW_I_READ_THE_MARKET.md: `short` for a chip, `what` for a sentence.
  // publish.py's _SIG_WHAT is the Daily copy (tests/signal_labels_test.cjs).
  const SIG_WHAT = {
    B1: { ma: 'MA500', short: 'trend changed up at MA500',   what: 'trend change up: a close above MA500 that has stood for {n} candles' },
    S1: { ma: 'MA500', short: 'trend changed down at MA500', what: 'trend change down: a close below MA500 that has stood for {n} candles' },
    B2: { ma: 'MA50',  short: 'recovered MA50',    what: 'recovery through MA50: the uptrend is still healthy, not an entry' },
    S2: { ma: 'MA50',  short: 'lost MA50',         what: 'back below MA50: the downtrend is still healthy, not an entry' },
    B3: { ma: 'MA250', short: 'bounced at MA250',  what: 'bounce at MA250: the wick reached it and the candle closed above' },
    S3: { ma: 'MA250', short: 'rejected at MA250', what: 'rejection at MA250: the wick reached it and the candle closed below' },
    B4: { ma: 'MA500', short: 'uptrend held at MA500',   what: 'the uptrend held at MA500' },
    S4: { ma: 'MA500', short: 'downtrend held at MA500', what: 'the downtrend held at MA500' },
  };
  function sigWhat(code, tf = timeframe) {
    return SIG_WHAT[code] ? SIG_WHAT[code].what.replace('{n}', tf === SIGNAL_TF ? `16 ${SIGNAL_TF}` : '20 Daily') : '';
  }
  function verdictOf(item) {
    const code = item[f('primary_signal')] || item[f('last_signal_type')] || '';
    if (!code) return null;
    const buy = code[0] === 'B';
    return {
      label: `${code} · ${sigWhat(code) || (buy ? 'buy event' : 'sell event')}`,
      sub: buy ? '' : 'trend weakening · a warning for longs, not a short',
      note: '',
      tone: buy ? 'buy' : 'warn',
    };
  }

  // ── Shared card vocabulary ────────────────────────────────────────────────
  // The Signals card, the Analyzed row and the Trends card describe the SAME
  // instrument, and until now each said it differently: three spellings of the
  // identity block, two hand-copies of the action buttons, and the verdict —
  // the app's actual headline judgement — visible on exactly one of the three.
  //
  // These are deliberately NOT one identical card. The tabs answer different
  // questions (what should I look at / what have I studied / how long has this
  // run), so density SHOULD differ. What must not differ is the vocabulary: the
  // same fact renders as the same element everywhere, and each fact has one
  // implementation. Same reason `asset_class` moved into the pipeline and
  // `verdictOf` is shared — two implementations of one rule in two places is
  // how the buy/sell bug lived for a year.


  // "Looks like" — the charts that have moved most like this one. Tapping one
  // opens it, because the whole point is to go and compare them.
  function modalShapeHtml(item) {
    const name = item.instrument_name;
    const nb = shapeNeighbours(name);
    if (!nb.length) return '';
    const fam = shapeFamily(name);
    const rows = nb.slice(0, 6).map(n =>
      `<button class="ms-row" data-act="openModal" data-arg="${escText(n.name)}" data-stop="1">`
      + `<span class="ms-name">${escText(n.name)}</span>`
      + `<span class="ms-grp">${(allData.find(d => d.instrument_name === n.name) || {}).group || ''}</span>`
      + `<span class="ms-corr">${(n.corr * 100).toFixed(0)}%</span></button>`
    ).join('');
    return `<div class="mh-shape">
      <div class="mh-shape-head">Looks like${fam ? ` <span class="ms-fam">${fam.label}</span>` : ''}</div>
      <div class="ms-rows">${rows}</div>
      <button class="ms-compare" data-act="showSimilarCharts" data-arg="${escText(name)}">See these as charts →</button>
      <div class="ms-foot">Similarity over the last ${shapeSim.window_bars || 520} ${tfMeta().label} bars — the same bars this chart draws — with the market's common drift removed. Describes what has already happened, not a forecast.</div>
    </div>`;
  }

  // The verdict at chip density, for surfaces where the full bar would bury the
  // list it sits in. Same verdictOf() call, same tone classes, same words — a
  // second opinion computed a second way is the failure mode being avoided.
  function verdictChipHtml(item) {
    const v = verdictOf(item);
    if (!v) return '';
    return `<span class="sc-verdict-chip sc-v-${v.tone}" title="${v.sub}">${v.label}</span>`;
  }


  // ── Theme: White (default) or Dark, per device (2026-11-27) ─────────────
  // User: "Now give me a white theme for the app"; asked, chose a switch
  // starting on White. index.html's head script applies the saved choice
  // before the first paint; the sun / moon button (#themeBtn) flips it. The
  // chart's own plot looks the same in both (style.css
  // [data-theme="light"] .reel-chart).
  const THEME_KEY = 'swingpulse-theme';
  function themeApply(t) {
    const dark = t === 'dark';
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', dark ? '#000000' : '#f4f4f2');
    const sb = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (sb) sb.setAttribute('content', dark ? 'black' : 'default');
    const btn = document.getElementById('themeBtn');
    if (btn) {
      btn.setAttribute('aria-label', dark ? 'Switch to white' : 'Switch to dark');
      btn.setAttribute('aria-checked', dark ? 'true' : 'false');
    }
  }
  function themeSaved() {
    try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; } catch (_) { return 'light'; }
  }
  themeApply(themeSaved());
  document.getElementById('themeBtn')?.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
    themeApply(next);
  });

  // ── Timeframe Toggle ─────────────────────────────────────────────────
  // Switch the active timeframe and re-render everything. The only switch is
  // the chart's own timeframe pill: the header row of timeframe buttons was
  // removed 2026-11-29 (user: "this is no longer needed"). body[data-tf]
  // carries the active timeframe for the browser checks.
  function syncTfState() {
    document.body.dataset.tf = timeframe;
  }

  // Say on the radar card which period its payload covers.
  //
  // This label is not decoration. The radar is the ONE dashboard component that
  // does not follow the timeframe switch — 4H has no radar at all, and before
  // the weekly one existed the daily radar rendered unchanged on every tab. So
  // on the Weekly tab every number around it showed last Friday while the radar
  // showed today, with nothing on screen saying so. Now the radar either
  // matches the tab (D, W) or admits that it doesn't (4H).
  function syncRadarTf() {
    const want = RADAR_TF_FOR(timeframe);
    const el = document.getElementById('sectorRadarPeriod');
    if (!el) return;
    const actual = sectorRadarByTf[want] ? want : (sectorRadarByTf.D ? 'D' : null);
    if (!actual) { el.textContent = ''; el.title = ''; return; }
    // An intraday tab has no radar of its own, so the daily one showing there
    // is a MISMATCH however well the key lines up. Tested against the set,
    // not against '4H' by name — that literal silently answered "matches"
    // for 1H the moment a second intraday timeframe existed.
    const matches = actual === RADAR_TF_FOR(timeframe) && !INTRADAY_TFS.has(timeframe);
    el.textContent = 'Today';
    el.classList.toggle('is-mismatch', !matches);
    el.title = matches
      ? 'Daily sector activity, updated every run.'
      : `Daily sector activity. There is no ${timeframe} radar — the radar scores `
        + `each sector against its own 20-day baseline and only Daily has one — `
        + `so this is today\u2019s daily reading.`;
  }

  // A reader's choice: only timeframes this tab can show, remembered per side.
  function setTimeframe(tf, anchorName) {
    if (!isTf(tf) || !tabTfs(currentTab).includes(tf)) return;
    if (currentTab === 'charts') tfPrefs.charts = tf;
    else if (currentTab !== 'trends' && currentTab !== 'dashboard' && currentTab !== 'watchlist') tfPrefs.signals = tf;
    if (!CHART_WIN) try {
      localStorage.setItem('swingpulse-tf', tfPrefs.signals);
      localStorage.setItem('swingpulse-chart-tf', tfPrefs.charts);
    } catch (e) {}
    applyTimeframe(tf, anchorName);
  }

  // `anchorName` — the chart to stay on. Given when the switch came from the
  // chart's own timeframe pill, which knows exactly which instrument it is on.
  function applyTimeframe(tf, anchorName) {
    if (!isTf(tf)) return;
    if (tf === timeframe) return;
    // Which chart the reader is on, captured BEFORE anything re-renders:
    // renderAll() rebuilds the reel and resets its scroll, so asking afterwards
    // always answered "the first card".
    const reelAnchor = (currentTab === 'charts') ? (anchorName || reelVisibleName()) : null;

    timeframe = tf;
    // Bar offsets do not carry across timeframes — "40 bars back" is a fortnight
    // on 1H and most of a year on Weekly. The CHANNEL does carry across, which
    // is the whole point of anchoring it to dates rather than to bars.
    reelResetPan();
    reel.editing = null;
    syncTfState();
    syncRadarTf();   // radar payload is per-timeframe; re-point before renderAll
    renderAll();  // re-renders dashboard (recomputes summary), scanner, watchlist
    // The reel is per-timeframe all the way down — different bundles, different
    // ribbon periods, different signal row. Redraw it on the same instrument
    // rather than bouncing the reader to the top of 700 charts.
    if (currentTab === 'charts') { tabDirty.charts = false; reelRebuildKeepingPlace(reelAnchor); }
    // Full screen is a separate overlay the rebuild does not touch: redraw it
    // on the same instrument at the new timeframe (the workspace does its own).
    if (currentTab === 'charts' && chartFullName && !desktopChart.active) chartFullOpen(chartFullName);
    // If an instrument modal is open, rebuild it so its signal data matches
    // the newly selected timeframe.
    if (openModalName && typeof overlay !== 'undefined' && overlay.classList.contains('open')) {
      openModal(openModalName);
    }
  }

  // Restore the persisted timeframe before the first render
  try {
    // A saved 1H (hidden 2026-12-12), 2H (hidden 2026-12-16) or 30m opens on
    // the signal timeframe.
    // A minute chart that is switched off opens on the nearest one that is on
    // (5m and 10m since 2026-12-31).
    const MIN_NEAR = { '1m': '5m', '2m': '5m', '5m': '2m', '10m': '15m' };
    const migrateTf = tf => MIN_NEAR[tf] && !isTf(tf) ? MIN_NEAR[tf] : tf === '30m' || ((tf === '1H' || tf === '2H') && !isTf(tf)) ? SIGNAL_TF : tf;
    const _savedTf = migrateTf(localStorage.getItem('swingpulse-tf'));
    const _savedChartTf = migrateTf(localStorage.getItem('swingpulse-chart-tf'));
    // A saved timeframe that no longer exists (4H/6H/3D/W) opens on Daily.
    if (SIGNAL_TFS.has(_savedTf)) tfPrefs.signals = _savedTf;
    // A saved 2H signal choice (2H held the signals 2026-12-12 to 2026-12-16)
    // follows them to SIGNAL_TF; a saved 2H CHART stays on 2H, still a chart.
    else if (_savedTf === '2H' && !SIGNAL_TFS.has('2H')) tfPrefs.signals = SIGNAL_TF;
    const chartTfOk = tf => tabTfs('charts').includes(tf);
    tfPrefs.charts = chartTfOk(_savedChartTf) ? _savedChartTf : (chartTfOk(_savedTf) ? _savedTf : 'D');
    if (!CHART_WIN) {
      localStorage.setItem('swingpulse-tf', tfPrefs.signals);
      localStorage.setItem('swingpulse-chart-tf', tfPrefs.charts);
    }
  } catch (e) {}
  timeframe = 'D';   // the app opens on the Dashboard, which is Daily-only

  syncTfState();


  // Track which lazy tabs need a re-render (set dirty after every data refresh)
  const tabDirty = { trends: true, charts: true };

  function renderAll() {
    renderDashboard();
    dashHub();
    renderSection('the Market summary', renderMarketToday, 'marketToday');
    if (alOnScreen()) renderAlerts();
    updateNotifBell();
    // Mark lazy tabs dirty so they re-render on next visit
    tabDirty.trends = true;
    tabDirty.charts = true;
    // If the user is already on the trends tab (e.g. background refresh), render it now
    if (currentTab === 'trends') renderTrendsLazy();
    if (currentTab === 'charts') { renderChartsLazy(); chartScreenEnsure(); }
    if (wlOnScreen()) renderWatchlist();
    desktopSplitOpen();
  }

  function renderTrendsLazy() {
    if (!tabDirty.trends) return;
    tabDirty.trends = false;
    buildTrendsCards();
  }

  function renderChartsLazy() {
    if (!tabDirty.charts) return;
    tabDirty.charts = false;
    buildReel();
  }

  // ── Navigation ───────────────────────────────────────────────────────
  const navTabs = document.querySelectorAll('.nav-tab');
  const panes = document.querySelectorAll('.tab-pane');

  // `to` is a tab name or its nav button. Charts has no button since
  // 2026-11-27 (user: "get rid of the chart tab but not the charts"): it is
  // the chart screen, opened from a list (openChartFor and friends) and left
  // with its close button (chartExit), which goes back to where it came from.
  function doTabSwitch(to) {
    const tab = typeof to === 'string' ? to : to.dataset.tab;
    if (CHART_WIN && currentTab === 'charts' && tab !== 'charts') return;   // a chart window is only a chart
    const btn = typeof to === 'string' ? document.querySelector(`.nav-tab[data-tab="${CSS.escape(tab)}"]`) : to;
    // The tab already on screen as list + chart: its list, from the top.
    if (desktopChart.split && tab === desktopChart.split) { desktopSplitAgain(); return; }
    // Where the chart screen goes back to, and the page scroll there.
    if (tab === 'charts' && currentTab !== 'charts') {
      desktopChart.split = !CHART_WIN && desktopChartMedia.matches && DC_SPLIT[currentTab] ? currentTab : '';
      viewPlaceSync();
      desktopChart.hold = true;
      chartReturn = { tab: currentTab, y: Math.round(window.scrollY || 0), first: '' };
    }
    if (tab !== 'charts' && desktopChart.active) desktopChartExit();
    if (tab !== 'charts') desktopChart.split = '';
    // Leaving the chart screen any other way than chartExit (a notification,
    // a link) still takes full screen down with it.
    if (tab !== 'charts' && chartFullName) chartFullClose();
    // Leaving the charts: send any held drawing changes now (see
    // syncPushDrawings) instead of waiting out the batch clock.
    if (currentTab === 'charts' && tab !== 'charts') syncFlushDrawings();
    // Coming back to Charts: every saved chart goes back to its saved view.
    const backToCharts = tab === 'charts' && currentTab !== 'charts' && reelAllBackToSaved();
    navTabs.forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    if (tab === 'charts') desktopSplitNav();
    panes.forEach(p => p.classList.remove('active'));
    const paneEl = document.getElementById('pane-' + tab);
    if (!paneEl) { console.warn('No pane for tab:', tab); return; }
    paneEl.classList.add('active');
    const prevTab = currentTab;
    currentTab = tab;
    // Each tab shows its own timeframe (TAB_TFS): Charts restores the one last
    // used there, the signal tabs theirs, and Trends is always Daily — it used
    // to only relabel itself "Daily" while every badge and price on it stayed 4H.
    const _wantTf = tab === 'charts' ? tfPrefs.charts
                  : (tab === 'trends' || tab === 'dashboard' || tab === 'watchlist' || tab === 'scanner') ? 'D' : tfPrefs.signals;
    if (_wantTf !== timeframe) applyTimeframe(_wantTf);
    syncTfState();
    // Start every tab at the top. The panes share the document's scroll
    // offset, so tapping through from halfway down the Dashboard used to drop
    // you into the middle of the signal list — worst from a Sector Radar tap,
    // where the whole point is to look at what it filtered to.
    // 'instant', NOT 'auto': per spec 'auto' defers to the CSS scroll-behavior
    // property, and html{} sets `scroll-behavior: smooth` — so 'auto' silently
    // started an ANIMATED scroll. Any caller that re-rendered the pane right
    // after (srGoToSector rebuilds the whole card list) killed that animation
    // mid-flight and left you stranded halfway down. 'instant' forces the jump.
    try { window.scrollTo({ top: 0, behavior: 'instant' }); }
    catch (_) { document.scrollingElement.scrollTop = 0; }
    // Lazy-render heavy tabs on first visit (or after data refresh)
    if (tab === 'trends') renderTrendsLazy();
    if (tab === 'watchlist') {
      const fromCharts = prevTab === 'charts';
      // Restarted, so it polls now: coming from Charts the clock is running
      // for the charts in view, not these rows.
      renderWatchlist(); wlLiveStop(); wlLiveStart();
      // Back from Charts: the same list and filters (never touched from
      // there), scrolled to the chart you were last looking at when the list
      // holds it (user, 2026-11-04: "when I go back, it goes back to that
      // sector that I'm currently working on").
      // Closed on the chart it was opened on: exactly where the list was.
      const row = fromCharts && reelLastSeen && document.querySelector(`#wl2Body [data-wl-row="${CSS.escape(reelLastSeen)}"]`);
      const back = fromCharts && chartBack;
      if (back && back.y > 0 && back.first === reelLastSeen) chartScrollBack(back.y);
      else if (row) row.scrollIntoView({ block: 'center', behavior: 'instant' });
    } else wlLiveStop();
    tabNotifsRender();
    if (tab === 'scanner') wlLiveStart();   // the prices beside the alerts (alPaintLive)
    // Back from the chart screen on another tab (Market, Alerts): its scroll.
    if (prevTab === 'charts' && tab !== 'watchlist' && tab !== 'charts' && chartBack && chartBack.tab === tab) {
      chartScrollBack(chartBack.y);
    }
    if (prevTab === 'charts') chartBack = null;
    if (tab === 'charts') {
      // The reel takes the Watchlist's view when that has changed since it
      // last did (reelFollowWatchlist), starting from its first chart.
      if (reelFollowWatchlist()) {
        tabDirty.charts = true;
        renderChartsLazy();
        const el = document.getElementById('chartReel'); if (el) el.scrollTop = 0;
        reelSyncNav();
      } else renderChartsLazy();
      desktopChartSchedule(); if (backToCharts) reelRepaintVisible();
      wlLiveStart();   // the price beside each chart's name (chartPaintLive)
      // Whoever opened the chart screen opens the chart on it in the same
      // turn (openChartFor ...). If nothing did, show the one last looked
      // at rather than an empty screen.
      Promise.resolve().then(chartScreenEnsure);
    }
    if (tab === 'scanner') renderAlerts();
    if (tab === 'dashboard') renderMarketToday();
    desktopSplitOpen();
  }

  navTabs.forEach(btn => {
    btn.addEventListener('click', e => { if (e.isTrusted) resumeUserMoved = true; doTabSwitch(btn); });
  });

  // ── The chart screen (2026-11-27) ─────────────────────────────────────
  // chartReturn: the tab (and its page scroll) the chart screen was opened
  // from; `first` is the chart it opened on. chartBack holds it while the
  // tab switch back puts the scroll back.
  let chartReturn = null, chartBack = null;
  function chartScrollBack(y) {
    try { window.scrollTo({ top: y, behavior: 'instant' }); }
    catch (_) { document.scrollingElement.scrollTop = y; }
  }
  function chartScreenEnsure() {
    if (currentTab !== 'charts' || chartFullName || desktopChartEligible()) return;
    const list = reel.list || [];
    // Opened before the instruments have loaded (a link at start-up): wait
    // for them (renderAll calls this again) rather than close at once.
    if (!list.length && !allData.length) return;
    if (!list.length) { chartExit(); return; }
    const name = list.some(d => d.instrument_name === reelLastSeen) ? reelLastSeen : list[0].instrument_name;
    chartFullOpen(name);
  }
  // Close the chart screen: back to the tab it was opened from (the Watchlist
  // when that is not known), on the same list, scrolled to the chart last
  // looked at (user, 2026-11-27: "when i close the chart i should land back
  // in the watchlist i am working on").
  function chartExit() {
    if (CHART_WIN) { window.close(); return; }   // only the narrow layout has the ✕
    // Beside its list there is nothing to close: full screen goes back to it.
    if (desktopChart.split && desktopChart.active) { if (desktopChart.expanded) desktopChartToggleExpand(false); return; }
    const name = chartFullName || desktopChart.name;
    if (name) { reelLastSeen = name; noteWorkingChart(name); }
    chartBack = chartReturn || { tab: 'watchlist', y: 0, first: '' };
    chartReturn = null;
    let tab = chartBack.tab;
    if (!tab || tab === 'charts' || !document.getElementById('pane-' + tab)) tab = 'watchlist';
    doTabSwitch(tab);
  }

  // ── Where you left off (user, 2026-11-26) ─────────────────────────────
  // The installed app "opens fresh and resets": iOS closes a backgrounded
  // home-screen app to free memory, and checkForAppUpdate reloads it after
  // every deploy, and both dropped you on the Watchlist at the top. The user
  // chose "Always where I left off", replacing 2026-09-26's "opens on the
  // Watchlist": the tab, the chart on screen with the list it came from, its
  // timeframe, full screen, and the page scroll are saved when the app is
  // hidden or reloads (resumeSave) and put back on the next start
  // (resumePlace). A first visit still opens on the Watchlist, and a
  // notification or chart link in the URL wins over the saved place.
  // 2026-11-29: the chart is no longer put back (see resumeSave).
  const RESUME_KEY = 'swingpulse-resume';
  const resumeLinked = (() => { const q = new URLSearchParams(window.location.search); return q.has('chart') || q.has('open'); })();
  const resumeSaved = (() => {
    try { const v = JSON.parse(localStorage.getItem(RESUME_KEY) || 'null'); return v && typeof v === 'object' ? v : null; }
    catch (_) { return null; }
  })();
  // Nothing is saved over the old place until it has been put back, so an
  // update reload during start-up keeps it; a tap or scroll of your own
  // before the data arrives cancels putting it back.
  let resumeApplied = false;
  let resumeUserMoved = false;
  for (const ev of ['touchstart', 'wheel', 'keydown']) {
    window.addEventListener(ev, () => { resumeUserMoved = true; }, { once: true, passive: true });
  }
  // OPENS ON THE LIST, NOT THE CHART (user, 2026-11-29: "open app on the
  // last used list and not chart"): a chart left open is not saved; the
  // place is the tab it was opened from (the Watchlist when not known) and
  // that tab's scroll. The list itself is wlUi.list, saved with the
  // Watchlist's own settings.
  function resumeSave() {
    if (!resumeApplied || CHART_WIN) return;
    let s = { tab: currentTab, y: Math.round(window.scrollY || 0) };
    if (currentTab === 'charts') {
      const back = chartReturn && chartReturn.tab;
      s = { tab: back && back !== 'charts' ? back : 'watchlist', y: desktopChart.split ? Math.round(wlScrollY()) : (chartReturn && chartReturn.y) || 0 };
    }
    try { localStorage.setItem(RESUME_KEY, JSON.stringify(s)); } catch (_) {}
  }
  async function resumePlace() {
    const s = resumeSaved;
    if (!s || resumeLinked || resumeUserMoved || typeof s.tab !== 'string') return;
    // A place saved before 2026-11-29 can still name the chart screen: open
    // the tab it came from instead.
    let tab = s.tab;
    if (tab === 'charts') tab = typeof s.back === 'string' && s.back !== 'charts' ? s.back : 'watchlist';
    if (!document.getElementById('pane-' + tab)) return;
    if (tab !== currentTab) navigateToTab(tab);
    if (s.tab === 'charts') return;   // the old save's scroll was the chart's
    // The page scroll: wait (briefly) for the tab to be tall enough to hold it.
    const y = Math.max(0, Number(s.y) || 0);
    if (desktopChart.split && desktopChart.split === tab) { document.getElementById(DC_SPLIT[tab]).scrollTop = y; return; }
    for (let i = 0; y > 0 && i < 20 && !resumeUserMoved; i++) {
      if (document.documentElement.scrollHeight - window.innerHeight >= y) break;
      await new Promise(r => setTimeout(r, 150));
    }
    if (y > 0 && !resumeUserMoved) window.scrollTo({ top: y, behavior: 'instant' });
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) resumeSave(); });
  window.addEventListener('pagehide', resumeSave);

  // Tab order Watchlist · Charts · Alerts · Market. Run the switch once so its
  // side effects (timeframe, header, live prices) start from the opening tab,
  // not the markup. Always the Watchlist here: the saved tab is put back by
  // resumePlace once the data is in (and the rest of this file has run, which
  // the Charts tab's code needs).
  { const wb = document.querySelector('.nav-tab[data-tab="watchlist"]'); if (wb) doTabSwitch(wb); }


  // ── Refresh ──────────────────────────────────────────────────────────
  const _refreshBtn = document.getElementById('refreshBtn');
  if (_refreshBtn) _refreshBtn.addEventListener('click', async () => {
    _refreshBtn.classList.add('spinning');
    try {
      await loadAll();
    } finally {
      _refreshBtn.classList.remove('spinning');
    }
  });
  document.addEventListener('click', event => {
    const disclosure = document.getElementById('headerFreshness');
    if (disclosure?.open && !disclosure.contains(event.target)) disclosure.open = false;
    document.querySelectorAll('#chartFull .cf-info[open], #chartFull .cf-actions-more[open]').forEach(box => {
      if (!box.contains(event.target)) box.open = false;
    });
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      document.querySelectorAll('#chartFull .cf-info[open], #chartFull .cf-actions-more[open]').forEach(box => {
        box.open = false;
        box.querySelector('summary').focus();
      });
    }
    const disclosure = document.getElementById('headerFreshness');
    if (event.key === 'Escape' && disclosure?.open) {
      disclosure.open = false;
      document.getElementById('dateBadge').focus();
    }
  });

  function updateChartFreshness(host, bundle, name) {
    const box = host && host.parentElement && host.parentElement.querySelector('[data-freshness-name]');
    if (!box || !bundle || !bundle.t || !bundle.t.length) return;
    box._barTime = bundle.t[bundle.t.length - 1]; box._barTf = timeframe;
    box._forming = bundle.forming || null;
    paintChartFreshness(box, name);
  }
  function paintChartFreshness(box, name) {
    if (!box._barTime) return;
    const bar = freshness.chart(box._barTime, box._barTf, Date.now(), box._forming);
    const data = freshness.dataset(summaryData.fetched_at, box._updateFailed);
    const q = wlQuote(name), quote = q ? freshness.quote(q.t, quoteInfo(name)) : null;
    const fullLabel = (bar.state ? bar.state + ' · ' : '') + (bar.basis === 'local' ? 'Bar start ' + bar.time + ' local' : 'Bar ' + bar.time) + ' · ' + data.label;
    const compact = box.querySelector('[data-compact-freshness]');
    if (compact) {
      compact.textContent = data.state === 'stale' ? 'Update overdue' : data.state === 'failed' ? data.short || 'Update failed' : data.state === 'unknown' ? 'Time unavailable' : data.label.replace(/^Data updated /, 'Updated ');
      compact.dataset.state = data.state;
      compact.title = fullLabel;
      compact.setAttribute('aria-label', fullLabel);
      const item = allData.find(row => row.instrument_name === name);
      if (item) {
        box.querySelector('.cf-info-trend').innerHTML = trendContextHtml(item, box._barTf, true);
        box.querySelector('.cf-info-cluster').innerHTML = clusterBadgeHtml(item, true);
      }
    } else {
      box.querySelector('summary').textContent = fullLabel;
    }
    box.querySelector('.reel-freshness-detail').innerHTML =
      `<div><strong>${escText(bar.label)}</strong><span>${escText(bar.detailTime)} · ${escText(bar.age)}${bar.basis === 'local' ? ' (bar start, your local time)' : ' (market session date)'}</span></div>` +
      `<div><strong>Latest available quote${q ? ' · ' + escText(wlFmtPrice(q.p)) : ''}</strong><span>${quote ? escText(quote.label + ' · ' + quote.detail) : 'Quote unavailable'}</span></div>` +
      `<div><strong>Published chart and signal data</strong><span>${escText(data.detail)}</span></div>` +
      (bar.state ? '<p>Hourly snapshot. This candle can change; signals use completed candles.</p>' : '<p>Quotes can change before a new completed bar is published.</p>');
  }
  let dataUpdateFailed = false;   // true: the hourly update failed; 'load': this device could not load the data
  function refreshFreshnessLabels(failed) {
    if (failed !== undefined) dataUpdateFailed = failed;
    const data = freshness.dataset(summaryData.fetched_at, dataUpdateFailed);
    const line = document.getElementById('dataHealth');
    const stamp = freshness.timestamp(summaryData.fetched_at);
    const date = stamp == null ? null : new Date(stamp);
    const fullTime = date ? date.toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }) : '';
    const detail = data.label + (data.state === 'stale' ? ' · Update overdue' : '') + (fullTime ? '\nLast successful update: ' + fullTime : '')
      + (wlLiveUnavailable ? '\nLive prices unavailable · retrying every 30s' : wlLiveAt ? '\nLive prices checked: ' + freshness.time(wlLiveAt) : '');
    if (line) { line.textContent = detail; line.dataset.state = data.state; }
    const badge = document.getElementById('dateBadge');
    if (badge) {
      badge.textContent = data.state === 'failed' ? data.short || 'Update failed' : date
        ? date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' · ' + date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
        : 'No update';
      badge.title = detail;
      badge.setAttribute('aria-label', detail + '. Show update details');
    }
    const disclosure = document.getElementById('headerFreshness');
    if (disclosure) disclosure.dataset.state = data.state;
    document.querySelectorAll('[data-freshness-name]').forEach(box => { box._updateFailed = dataUpdateFailed; paintChartFreshness(box, box.dataset.freshnessName); });
  }
  setInterval(() => { if (!document.hidden) refreshFreshnessLabels(); }, 60000);

  function scheduleWorkBackup() {
    if (workBackupTimer) return;
    workBackupTimer = setTimeout(() => { workBackupTimer = 0; savedWork?.remember(); }, 2000);
  }
  function savedWorkStatus() {
    if (!syncUser || !syncToken()) return 'Saved on this device · sign in to sync';
    if (syncUnavailable) return 'Saved on this device · sync unavailable; retry with Sync now';
    if (syncPending || localStorage.getItem(sk(SYNC_DRAW_DIRTY)) === '1') return 'Saved on this device · sync pending';
    return syncLastSuccess ? 'Synced ' + freshness.time(syncLastSuccess) : 'Signed in · use Sync now to check saved work';
  }
  function captureSavedWork() {
    return { channels: instChannels, channelsMod: channelMod, notes: instrumentNotes,
      watchlists: wlStore, views: savedViews, grids: chartPreferences.snapshot(), overlay: tfOverlay };
  }
  async function restoreSavedWork(data) {
    const now = Date.now(), previous = instChannels;
    const nextChannels = expandChannelStore(data.channels), nextMods = { ...channelMod };
    for (const name of Object.keys(previous)) for (const tf of Object.keys(previous[name] || {})) {
      if (!nextChannels[name]) nextChannels[name] = {};
      if (!Object.prototype.hasOwnProperty.call(nextChannels[name], tf)) nextChannels[name][tf] = [];
    }
    for (const name of Object.keys(nextChannels)) for (const tf of Object.keys(nextChannels[name])) {
      const k = chKey(name, tf); nextMods[k] = Math.max(now, (+nextMods[k] || 0) + 1);
    }
    const nextLists = { ...data.watchlists, mod: now };
    // Every note the restore sets or removes is stamped, so it reaches the
    // other devices — deletions included — exactly as the drawings do.
    const nextNotesMod = { ...notesMod };
    for (const n of new Set([...Object.keys(instrumentNotes), ...Object.keys(data.notes || {})]))
      nextNotesMod[n] = Math.max(now, (+nextNotesMod[n] || 0) + 1);
    const nextViewsMod = { ...viewsMod };
    // A copied frame moves on from when it was made (viewCopyNow), which the
    // new stamps below would lose.
    for (const [k, v] of Object.entries(data.views || {}))
      if (v && v.v === VIEW_COPY_V && !v.at && viewsMod[k]) v.at = +viewsMod[k];
    for (const k of new Set([...Object.keys(savedViews), ...Object.keys(data.views || {})]))
      nextViewsMod[k] = Math.max(now, (+nextViewsMod[k] || 0) + 1);
    const writes = {
      [sk('sp-channels')]: nextChannels, [sk('sp-channels-mod')]: nextMods,
      [sk('sp-notes')]: data.notes, [sk('sp-notes-mod')]: nextNotesMod, [sk(WL_KEY)]: nextLists,
      [sk(VIEW_STORE)]: data.views, [sk(VIEW_MOD_STORE)]: nextViewsMod, [sk('sp-overlay')]: data.overlay,
      [sk('sp-chart-prefs')]: chartPreferences.previewRestore(data.grids),
    };
    const prior = Object.fromEntries(Object.keys(writes).map(k => [k, localStorage.getItem(k)]));
    try { for (const [k, v] of Object.entries(writes)) localStorage.setItem(k, JSON.stringify(v)); }
    catch (e) {
      for (const [k, v] of Object.entries(prior)) try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) {}
      throw new Error('Browser storage is full. Your current work was kept; download a backup before freeing space.');
    }
    instChannels = nextChannels; channelMod = nextMods;
    instrumentNotes = data.notes; notesMod = nextNotesMod; wlStore = wlPrune(nextLists); savedViews = data.views; viewsMod = nextViewsMod;
    for (const k of Object.keys(tfOverlay)) delete tfOverlay[k];
    Object.assign(tfOverlay, data.overlay); tfOverlay.syncSnap = '';
    // Put back means newest, on the other devices too.
    for (const kind of Object.keys(OV_SHADES)) for (const tf of Object.keys(ovShadeRows(kind))) ovShadeStamp(kind, tf);
    ovSave(); ovApplyVars(); chartPreferences.reload();
    drawUndo.clear(); drawRedo.clear(); reel.editing = null; channelSnapAll();
    try { localStorage.setItem(sk(SYNC_DRAW_DIRTY), '1'); } catch (_) {}
    syncPending = true;
    renderAll(); reelRepaintVisible(); await chartFullRefresh(); reelSyncChannelButtons();
    savedWork?.remember(true);
  }
  async function syncSavedWorkNow() {
    if (!syncUser || !syncToken()) throw new Error('Sign in with your sync password first.');
    if (syncPushTimer) { clearTimeout(syncPushTimer); syncPushTimer = null; }
    const pushed = await syncPushNow();
    if (!pushed || syncUnavailable) throw new Error('Your work is saved on this device. Sync is unavailable; please retry.');
    if (!await syncPull()) throw new Error('Your save reached the server, but checking other devices failed. Please retry.');
  }
  savedWork = modules.savedWork.create({
    storage: localStorage, key: () => sk('sp-work-backups'), user: () => syncUser,
    capture: captureSavedWork, restore: restoreSavedWork,
    restoreLists: lists => { wlStore.lists.push(...lists); wlPrune(wlStore); wlSave(); renderWatchlist(); }, syncStatus: savedWorkStatus,
    storageGroups: () => ({
      'Saved chart views': [sk(VIEW_STORE), sk(VIEW_MOD_STORE)],
      'Drawings': [sk('sp-channels'), sk('sp-channels-mod')],
      'Watchlists and notes': [sk(WL_KEY), sk('sp-notes'), sk('sp-notes-mod')],
    }),
    syncedSize: () => (syncUser && syncToken() ? syncCopySize : null),
    syncNow: syncSavedWorkNow,
    requestSync: async () => { if (syncUser && syncToken()) await syncSavedWorkNow(); },
    previousCloud: async () => {
      if (!syncUser || !syncToken()) throw new Error('Sign in with your sync password first.');
      return modules.dataClient.request(`${SYNC_WORKER}/sync/backup?user=${syncUser}`, { headers: syncHeaders() });
    },
  });
  document.getElementById('savedWorkBtn')?.addEventListener('click', () => savedWork.open());
  document.addEventListener('visibilitychange', () => { if (document.hidden) savedWork?.remember(true); });
  setInterval(() => { if (!document.hidden && syncUser && syncToken() && !reel.editing) syncPull(); }, 60000);

  // ── Data Loading ─────────────────────────────────────────────────────
  // Fetch JSON with a hard timeout so one hung endpoint (flaky network,
  // stalled proxy) can't block the whole Promise.all and blank the app.
  function fetchJson(url, fallback) { return modules.dataClient.fetchJson(url, fallback); }

  // Retry loop that runs only while the stale/failed banner is showing, so the
  // warning resolves itself instead of lingering until the next 4-hourly
  // refresh. Cleared the moment a load comes back fresh.
  let _staleRetryTimer = null;
  function scheduleStaleRetry(isStale) {
    if (!isStale) {
      if (_staleRetryTimer) { clearInterval(_staleRetryTimer); _staleRetryTimer = null; }
      return;
    }
    if (_staleRetryTimer) return;              // already retrying
    _staleRetryTimer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      loadAll();                                // clears the timer when fresh
    }, 10 * 60 * 1000);                         // every 10 minutes
  }

  let _dataLoadInFlight = false, _loadRetryTimer = 0;
  window.addEventListener('online', () => { if (dataUpdateFailed === 'load') loadAll(); });
  let _lastDataRefreshAt = 0;
  async function loadAll() {
    if (_dataLoadInFlight) return;
    _dataLoadInFlight = true;
    // Monthly data, fetched once: early, so a full-screen chart opens with its
    // index tags already in the header.
    indicesLoad();
    try {
      const [sigRes, sumRes, statusRes, aiRes, trendsRes, explRes, namesRes, btRes, srRes, shRes, rotRes, rotPaperRes, quotesRes, alertsRes, marketRes, trendChRes, ...actRes] = await Promise.all([
        fetchJson('/api/signals', { data: [] }),
        fetchJson('/api/summary', {}),
        fetchJson('/api/status', {}),
        fetchJson('/api/ai-instruments', []),
        fetchJson('/api/trends', {}),
        fetchJson('/api/explanations', {}),
        fetchJson('/api/names', {}),
        fetchJson('/api/backtest', null),
        fetchJson('/api/sector-radar', null),
        fetchJson('/api/shape-similarity', null),
        fetchJson('/api/rotation', null),
        fetchJson('/api/rotation-paper', null),
        fetchJson('/api/quotes', null),
        fetchJson('/api/alerts', null),
        fetchJson('/api/market', null),
        fetchJson('/api/trend-channels', null),
        ...ACT_TFS.map(([tf]) => fetchJson('/api/activity/' + tf, null)),
      ]);
      // Preserve the previous board during a transient failure instead of
      // replacing it with an empty market that looks like a valid result.
      if (!Array.isArray(sigRes.data) || !sigRes.data.length || !sumRes.fetched_at) {
        throw new Error('Signal data unavailable');
      }
      allData = sigRes.data.filter(d => !HIDDEN_INSTRUMENTS.has(d.instrument_name));
      detectMaPeriodsFromData(allData);   // auto-detect from actual data columns
      summaryData = sumRes;
      // Before renderAll() below rebuilds the reel out of them. The chart
      // bundles are the one feed loadAll does not re-fetch here — they are
      // pulled per chunk as cards scroll into view — so this is where a new
      // publish has to reach them. See reelInvalidateCache.
      reelInvalidateCache(sumRes.fetched_at || '');
      aiSet = new Set(aiRes || []);
      trendsData = trendsRes || {};
      explanationsData = explRes || {};
      namesData = namesRes || {};
      // Only a test of the rules in use: a row carries their version.
      backtestData = btRes?.overall && btRes.params?.engine === sigRes.data[0].signal_rule_version ? btRes : null;
      const _okRadar = r => (r && Array.isArray(r.sectors) && r.sectors.length) ? r : null;
      sectorRadarByTf = { D: _okRadar(srRes) };
      ACT_TFS.forEach(([tf], i) => { activityByTf[tf] = _okRadar(actRes[i]); });
      syncRadarTf();
      shapeSim = (shRes && (shRes.by_tf || shRes.neighbours)) ? shRes
                 : { neighbours: {}, families: [], family_of: {} };
      resetInstrumentIndex();   // derived from allData, replaced above
      rotationData = (rotRes && rotRes.wheel && rotRes.leaders) ? rotRes : null;
      rotationPaper = (rotPaperRes && Array.isArray(rotPaperRes.nav)) ? rotPaperRes : null;
      quotesData = (quotesRes && quotesRes.q) ? quotesRes : null;
      alertsData = (alertsRes && Array.isArray(alertsRes.ev)) ? alertsRes : null;
      marketData = (marketRes && marketRes.i) ? marketRes : null;
      channelTrend = (trendChRes && trendChRes.tf && trendChRes.tf.D) ? trendChRes : null;

      workflowRowValues();

      // Staleness warning: compare data AGE against the CI schedule, not the
      // calendar date — data from yesterday 22:00 is fine at 05:00 today.
      // Freshness. This used to reconstruct the CI schedule in the browser —
      // RUN_HOURS_WEEKDAY = [11,15] as the expected LANDING hours (cron + an
      // assumed queue delay) plus 2.5h grace — and warn whenever the data
      // predated the run that "should" have finished. Two problems: it had to
      // be hand-kept in sync with publish.yml, and the assumed delay was
      // fiction. GitHub queues these crons 1.5–3h; on 2026-07-27 the 10:35 run
      // did not start until 13:26 and landed ~13:32, two minutes past the
      // banner's 13:30 cutoff, so a perfectly healthy pipeline was reported
      // late. The weekend margin was worse: cron 08:00, observed start 10:00,
      // cutoff 10:30.
      //
      // Now the pipeline speaks for itself. summary.json's `fetched_at` is
      // stamped on every SUCCESSFUL publish (same value as status.json's `at`),
      // so freshness is just "how long since the last success" — no schedule
      // knowledge, nothing to keep in sync.
      //
      // The threshold is set from MEASURED gaps between successful runs, not
      // from the cron times. Over 30 runs (07-15..07-30) the largest legitimate
      // gap was 27.4h — Sun 07-26 10:00 to Mon 07-27 13:26, i.e. the weekend
      // 08:00 cron landing early and Monday's 10:35 landing three hours late.
      // Weeknights are only ~20h. 32h clears that ceiling with room for a bad
      // queue on both sides, so a healthy pipeline never trips it. (A first
      // attempt at 26h would have false-alarmed every Monday morning.)
      //
      // This is deliberately a BACKSTOP for "CI never fired at all" — a run
      // that fails is caught immediately and separately by status.json, which
      // the CI failure step flips to state:'failed'. Previously only the
      // service worker ever read that.
      const dataFreshness = freshness.dataset(sumRes.fetched_at, statusRes.state === 'failed');
      const staleBanner = document.getElementById('staleBanner');
      const staleText   = document.getElementById('staleBannerText');
      let fetchedTime = null;
      if (sumRes.fetched_at && sumRes.fetched_at.includes('T')) {
        const fd = new Date(sumRes.fetched_at);
        if (!isNaN(fd.getTime())) fetchedTime = fd.getTime();
      }
      if (staleBanner && staleText) {
        const nowMs = Date.now();
        // The run's calendar date, for the fallback below (was an undefined
        // name: this path threw whenever summary.json lacked fetched_at).
        const dateStr = sumRes.date || '--';
        let msg = '';
        if (statusRes && statusRes.state === 'failed') {
          // The CI failure step flips status.json — this is a REAL problem and
          // is the only case worth interrupting for.
          msg = 'The last data update failed — signals may be out of date';
        } else if (fetchedTime !== null) {
          const ageH = (nowMs - fetchedTime) / 3600e3;
          if (dataFreshness.state === 'stale') {
            const n = Math.round(ageH);
            const ageStr = n < 48 ? `${n}h` : `${Math.round(n / 24)} days`;
            msg = `Data is ${ageStr} old — the scheduled update is overdue`;
          }
        } else if (dateStr !== '--') {
          // Fallback when fetched_at is missing: old calendar-date check
          const _now  = new Date();
          const today = [_now.getFullYear(), String(_now.getMonth()+1).padStart(2,'0'), String(_now.getDate()).padStart(2,'0')].join('-');
          if (dateStr !== today) {
            msg = `Data is from ${dateStr} — an update may be overdue`;
          }
        }
        // Coverage — instruments in the list that produced no data at all.
        // main.py has always named these in its run log, but nobody reads a
        // 700-line CI log: 16 (incl. AXA, Roche, Marsh) had been fetching
        // nothing for months while the app quietly published 725 of 741.
        const missN = parseInt(sumRes.missing_count) || 0;
        if (!msg && missN > 0) {
          const names = Array.isArray(sumRes.missing) ? sumRes.missing.slice(0, 6).join(', ') : '';
          msg = `${missN} instrument${missN > 1 ? 's' : ''} have no data`
              + (names ? ` — ${names}${missN > 6 ? '…' : ''}` : '');
        }

        staleText.textContent = msg;
        staleBanner.style.display = msg ? '' : 'none';
        // The banner must not sit there once the data arrives. loadAll only
        // re-runs every 4h (or on visibilitychange), so a tab left open would
        // keep showing a warning long after the pipeline recovered. While it is
        // up, retry on a short timer and let a successful reload clear it.
        scheduleStaleRetry(!!msg);
      }

      // First data in: the run's prices are not shown until /live answers.
      if (!_lastDataRefreshAt && quotesData) quotesWake(true);
      renderAll();
      await chartFullRefresh();
      refreshFreshnessLabels(statusRes.state === 'failed');
      scheduleWorkBackup();
      _lastDataRefreshAt = Date.now();
    } catch (e) {
      console.error('Failed to load data:', e);
      // Not "Update failed" (user, 2026-12-26: the hourly update was fine, the
      // connection was not). Tried again each minute and when the network is back.
      const again = dataUpdateFailed === 'load';
      refreshFreshnessLabels('load');
      if (!again) reportFailure('load data', e, "Couldn't load the latest data. Check your connection; the app shows what it last loaded.");
      clearTimeout(_loadRetryTimer);
      _loadRetryTimer = setTimeout(loadAll, 60000);
    } finally {
      _dataLoadInFlight = false;
    }
  }

  // ── Helpers ──────────────────────────────────────────────────────────


  /** Return full display name for a ticker (e.g. 'NVDA' → 'NVIDIA').
   *  Returns '' if no name is available or name equals the ticker itself. */
  function instName(ticker) {
    const n = namesData[ticker] || '';
    // Don't show if it's identical to the ticker (no value added)
    if (!n || n.toUpperCase() === (ticker || '').toUpperCase()) return '';
    return n;
  }

  // Universal search matcher — checks ticker, full name, group, sector, industry
  // Common name aliases so users can search natural terms (e.g. "crude oil" → WTI)
  const SEARCH_ALIASES = {
    'WTI':      ['crude oil', 'crude', 'wti oil', 'oil futures'],
    'BRENT':    ['crude oil', 'crude', 'brent oil', 'oil futures'],
    'GOLD':     ['xau', 'gold futures'],
    'SILVER':   ['xag', 'silver futures'],
    'NATGAS':   ['natural gas', 'nat gas', 'ngas'],
    'COPPER':   ['copper futures'],
    'WHEAT':    ['wheat futures'],
    'CORN':     ['corn futures'],
    'BTCUSD':   ['btc', 'bitcoin'],
    'ETHUSD':   ['eth', 'ethereum'],
  };

  // Category keyword → group/sector match used by the chip row and free-text search
  const CATEGORY_ALIASES = {
    'crypto':       ['crypto'],
    'commodities':  ['commodity'],
    // Registry entry for the Currency Class chip. Strictly redundant — the
    // group, sector AND asset class are all literally 'Currency', so the
    // generic group/sector tail below already returns the same 57 rows — but
    // every other data-cat has an entry here and a chip whose term is absent
    // from this map reads as unsupported.
    'currency':     ['currency'],
    // The 8 major currency indices (2026-10-05, currency_index.py): group 'Currency Index'.
    'ccyindex':     ['currency index'],
    'us100':        ['us100'],
    'us30':         ['us30'],
    'us500':        ['us500'],
    'ger40':        ['ger40'],
    'uk100':        ['uk100'],
    'fra40':        ['fra40'],
    'it40':         ['it40'],
    'spain35':      ['spain35'],
    'can60':        ['can60'],
    'aex':          ['aex'],
    'smi20':        ['smi20'],
    'asx200':       ['asx200'],
    'japan':        ['japan'],
    'jse':          ['jse'],
    'indices':      ['index'],
    'semi':         ['semiconductor', 'ai chip', 'chip packaging', 'chip testing', 'fpga', 'analog', 'rf semiconductor', 'silicon carbide', 'ai connectivity', 'ai vision chip', 'audio semiconductor', 'semiconductor material'],
    'ai':           ['ai theme', 'ai semi', 'ai infra', 'ai energy', 'us100 us100', 'nyse nyse'],
    'blockchain':   ['blockchain'],
    'space':        ['space'],
    'quantum':      ['quantum'],
    'robotics':     ['robotics'],
    'banks':        ['banks'],
    'energy':       ['energy'],
    'power':        ['utilities - regulated electric', 'utilities - independent power producers', 'utilities - diversified'],
    'healthcare':   ['healthcare'],
    'tech':         [
      'technology',                                 // sector=Technology across all index groups
      'ai theme', 'ai semi', 'ai infra', 'ai energy',  // AI sub-groups (non-tech-sector instruments)
      'blockchain', 'space', 'quantum', 'robotics', // themed groups (blockchain=fin services, space/robotics=industrials)
      'xm index',                                   // XM tech indices
      'nyse nyse',                                  // NYSE group AI/tech stocks (sector=NYSE not Technology)
      'us100 us100',                                // US100 AI-themed additions (sector=US100 not Technology)
    ],
    'luxury':       ['luxury'],
    'auto':         ['auto manufacturers'],
    // Yahoo's industry labels (2026-10-25) name the metal, not the mining:
    // 'Gold', 'Copper', 'Silver', 'Other Precious Metals & Mining', 'Uranium'.
    'miners':       ['mining', 'gold', 'copper', 'silver', 'uranium'],
  };

  // TOPIC SEARCHES BY WHAT A ROW IS, NOT BY THE LETTERS (user, 2026-12-30:
  // "if I type South African shares or South Africa, everything that's South
  // African linked, it must pop up ... if I search gold, anything that's linked
  // to gold in the app must pop up"). "gold" used to find Goldman Sachs and the
  // NewGold platinum and palladium ETFs, and miss Fresnillo and African Rainbow.
  // A new JSE row, rand pair or 'Gold' miner lands here with no list to keep.
  // GOLD_ALSO: gold-linked rows whose industry is not 'Gold' (the metal, the two
  // gold ETFs, Fresnillo's gold mines, African Rainbow's stake in Harmony).
  const GOLD_ALSO = new Set(['GOLD', 'GLD_ZA', 'ETFGLD', 'FRES', 'ARI']);
  const SEARCH_TOPICS = [
    { asks: q => /^gold([ -]linked)?( (shares?|stocks?|miners?|etfs?))?$/.test(q),
      has: d => d.industry === 'Gold' || GOLD_ALSO.has(d.instrument_name) },
    // "JSE" lists the same rows (user, 2026-12-30: "JSE or South Africa,
    // everything that's South African"). From "south a" on, so the list is there
    // while the word is still being typed.
    { asks: q => /^(south african?|sa|jse)([ -]linked)? (shares?|stocks?)$/.test(q) || q === 'jse'
        || /^south african?([ -]linked)?$/.test(q)
        || (q.length >= 7 && ['south african shares', 'south african stocks'].some(w => w.startsWith(q))),
      has: d => ['JSE', 'Africa Index'].includes((d.group || '').trim())
        || ((d.sector || '') === 'Currency' && /ZAR/.test(d.instrument_name || '')) },
  ];

  function matchesSearch(item, query) {
    if (!query) return true;
    const q = query.toLowerCase().trim();
    const topic = SEARCH_TOPICS.find(t => t.asks(q.replace(/\s+/g, ' ')));
    if (topic) return topic.has(item);
    const name = (item.instrument_name || '').toUpperCase();
    // Category alias check — "crypto", "indices", "banks", etc.
    for (const [cat, targets] of Object.entries(CATEGORY_ALIASES)) {
      if (q === cat || cat.startsWith(q) && q.length >= 3) {
        const haystack = ([item.group || '', ...(ALSO_IN_GROUP[item.instrument_name] || [])].join(' ') + ' ' + (item.sector || '') + ' ' + (item.industry || '')).toLowerCase();
        if (targets.some(t => haystack.includes(t))) return true;
      }
    }
    // Instrument-level aliases
    const aliases = SEARCH_ALIASES[name] || [];
    if (aliases.some(a => a.includes(q) || q.includes(a))) return true;
    // NOTE: sector-mood terms are deliberately NOT searchable. They used to be,
    // via prefix matching, but mood words describe most of the universe at once —
    // "cal" (→ calm) returned 661 of 741 instruments, "act" (→ active) 102. Search
    // must narrow. The Mood pill is the way to filter by mood.
    return (
      (item.instrument_name || '').toLowerCase().includes(q) ||
      (namesData[item.instrument_name] || '').toLowerCase().includes(q) ||
      (item.group    || '').toLowerCase().includes(q) ||
      (item.sector   || '').toLowerCase().includes(q) ||
      (item.industry || '').toLowerCase().includes(q)
    );
  }

  // ── Signal code helpers (B/S system) ───────────────────────────────
  function sigClass(code) {
    if (!code) return '';
    if (code === 'B1' || code === 'S1') return 'p1';
    if (code === 'B2' || code === 'S2') return 'p2';
    if (code === 'B3' || code === 'S3') return 'p3';
    if (code === 'B4' || code === 'S4') return 'p4';
    return '';
  }
  function sigPriority(code) {
    if (code === 'B1' || code === 'S1') return 1;
    if (code === 'B2' || code === 'S2') return 2;
    if (code === 'B3' || code === 'S3') return 3;
    if (code === 'B4' || code === 'S4') return 4;
    return 5;
  }

  // The MA each code fires at, shown next to the code (user, 2026-12-14:
  // "Yes, add the MA labels"): B1/S1 MA500 (the rule since 20 Dec 2026; it
  // read "all MAs" until the 26th), B2/S2 MA50, B3/S3 MA250, B4/S4 MA500.
  const SIG_MA = Object.fromEntries(Object.entries(SIG_WHAT).map(([code, s]) => [code, s.ma]));
  function sigName(code) { return SIG_MA[code] ? `${code} · ${SIG_MA[code]}` : (code || ''); }
  function sigStack(code) { return SIG_MA[code] ? `${code}<span class="sig-ma">${SIG_MA[code]}</span>` : escText(code || ''); }

  function isBuy(item) {
    const sig = item[f('primary_signal')];
    if (sig) return sig.startsWith('B');
    return (item[f('confirmation_status')] || '').toLowerCase().includes('uptrend');
  }
  function isSell(item) {
    const sig = item[f('primary_signal')];
    if (sig) return sig.startsWith('S');
    return (item[f('confirmation_status')] || '').toLowerCase().includes('downtrend');
  }


  // Setup panel — shared by the scanner cards and the instrument modal:
  // line 1 = market state (trend + ribbon phase), line 2 = signal event +
  // since-fire performance. Trend and signal never share an element, so
  // counter-trend signals stay visible.
  // No confidence tier on the chip since 2026-09-11 (see verdictOf); a sell is a WARNING.
  // ── One trend sentence (2026-09-11) ─────────────────────────────────────
  // The same words on every card that describes a trend: the REGIME (the
  // established trend and how long it has run) and where price is RIGHT NOW
  // against the ribbon. Those two disagree on ~9% of uptrend days, and exactly
  // then the odds the trend is still intact 3 months later fall from ~72% to
  // 34–41% — so the "now" half is the half worth reading. On Daily the regime
  // comes from the Trends tab's own segments, so card and tab always agree.
  function trendSentence(item) {
    const c = SPTrendContext.context(item, channelTrend);
    const dir = c.main, head = 'Main trend ' + SPTrendContext.label(dir).toLowerCase();
    const native = timeframe === SIGNAL_TF;   // as trendContextHtml
    const now = !native ? 'Daily close vs Daily MA500' :
      SPTrendContext.relationText(dir, c.h1, timeframe);
    return {dir, head, now, against: native && c.h1Relation === 'minor',
      glyph: SPTrendContext.glyph(dir), text: head + ' · ' + now};
  }

  // ── "Worth the cost?" (2026-09-11) ──────────────────────────────────────
  // The stop the backtest and ledger grade with is 2×ATR(14). When that is a
  // small share of price, financing and spread are a big share of the risk:
  // stops under ~3.0% on Daily lost money after costs in testing — on random
  // entries as much as on signals, so it is a cost fact, not a signal claim.
  // Shown only where something fired.
  const COST_TIGHT = { D: { pct: 3.0, r: '−0.22R' } };
  function stopPctOf(item) {
    const a = parseFloat(item[f('atr_pct')]);
    return isFinite(a) && a > 0 ? a * 2 : null;
  }
  function costLineHtml(item) {
    const rule = COST_TIGHT[timeframe], s = stopPctOf(item);
    if (!rule || s == null || !item[f('primary_signal')]) return '';
    const stop = s.toFixed(s < 10 ? 1 : 0);
    return s < rule.pct
      ? `<div class="sc-cost sc-cost-tight" title="In testing (2013–26) stops this tight lost money after financing and spread, on random entries as much as on signals.">Stop 2×ATR ≈ ${stop}% of price · tight: after financing and spread, trades like this averaged ${rule.r}</div>`
      : `<div class="sc-cost">Stop 2×ATR ≈ ${stop}% of price · wide enough that costs stay a small share of the risk</div>`;
  }

  function setupPanelHtml(item, opts = {}) {
    const t = effectiveTrend(item);
    const sig = item[f('primary_signal')] || '';
    const buySig = isBuy(item);
    const lastSigType = item[f('last_signal_type')] || '';
    const lastIsBuy = lastSigType.startsWith('B');
    const lastSigAge = signalAge(item[f('last_signal_date')] || '', item[f('date')]).label;
    // One trend sentence (trendSentence): the regime and where price is now.
    // It replaced "▲ UPTREND · REACTION in MAs — watch B2 / B3 / B4", which
    // nudged toward entries that test no better than random (2026-09-11).
    const ts = trendSentence(item);
    const stCls = !ts ? 'sc-state-neu' : ts.against ? 'sc-state-pull'
                : ts.dir === 'UPTREND' ? 'sc-state-up' : ts.dir === 'DOWNTREND' ? 'sc-state-dn' : 'sc-state-neu';
    const stateLine = ts
      ? `<div class="sc-setup-state ${stCls}">${ts.glyph} ${ts.head}${ts.now ? ` <span class="sc-hint">· ${ts.now}</span>` : ''}</div>`
      : `<div class="sc-setup-state sc-state-neu">— ${t}</div>`;

    let sigChip;
    if (sig) {
      sigChip = `<span class="sc-sig-chip ${buySig ? 'sc-sig-buy' : 'sc-sig-warn'}">${sigName(sig)} ${buySig ? 'BUY' : 'WARNING'}${lastSigAge ? ' · ' + lastSigAge.replace(' ago', '') : ''}</span>`;
    } else if (lastSigType) {
      sigChip = `<span class="sc-sig-chip sc-sig-aged"><b class="${lastIsBuy ? 'sc-code-buy' : 'sc-code-sell'}">${lastSigType}</b>${lastSigAge ? ' · ' + lastSigAge : ''}${SIG_WHAT[lastSigType] ? ` · <span class="sc-ctx">${SIG_WHAT[lastSigType].short}</span>` : ''}</span>`;
    } else {
      sigChip = '<span class="sc-sig-chip sc-sig-aged">no recent signal</span>';
    }
    // Suppressed at 0 days: the fire is on the newest bar we hold, so "since" is
    // structurally +0.0% and says nothing. It appears once a bar has closed on it.
    const sp = signalPerf(item);
    const sinceHtml = (sp && sp.days > 0) ? `<span class="sc-since ${parseFloat(sp.pct) >= 0 ? 'perf-pos' : 'perf-neg'}" title="Since ${sp.signal} on ${sp.date} (${sp.days}d)">${parseFloat(sp.pct) >= 0 ? '+' : ''}${sp.pct}% since</span>` : '';

    return `<div class="sc-setup ${t === 'UPTREND' ? 'sc-setup-up' : t === 'DOWNTREND' ? 'sc-setup-dn' : 'sc-setup-neu'}">
      ${stateLine}
      <div class="sc-setup-event">${sigChip}${sinceHtml}</div>
      ${costLineHtml(item)}
    </div>${maStackHtml(item)}`;
  }

  // ── MA stack strip ────────────────────────────────────────────────────────
  // Where the fast / mid / anchor ribbon lines sit relative to each other, on
  // the active timeframe. CONTEXT, NOT A CALL: measured 2026-09-03 over 40,476
  // cross events, the 50x250 cross wins 47-53% of the time and trails
  // buy-and-hold on every timeframe as an entry; as an exit a control that
  // simply held longer, with no cross in it, matched it. So this renders in the
  // muted greys the card uses for facts, never in --buy/--sell, which mean "act".
  const STACK_GAP_TIGHT  = 0.5;   // % — below this the pair is about to cross
  const STACK_FRESH_BARS = 10;    // bars — below this the flip is still news

  function stackRead(item) {
    const measured = SPTrendContext.snapshot(item, timeframe, channelTrend)?.stack;
    if (measured) return {...measured, tight: Number.isFinite(measured.gap) && measured.gap <= STACK_GAP_TIGHT, fresh: Number.isFinite(measured.flip) && measured.flip <= STACK_FRESH_BARS};
    const state = item[f('stack_state')] || '';
    if (!state) return null;
    const gapRaw  = item[f('stack_gap_pct')];
    const flipRaw = item[f('stack_flip_bars')];
    const gap  = (gapRaw  === '' || gapRaw  == null) ? null : parseFloat(gapRaw);
    const flip = (flipRaw === '' || flipRaw == null) ? null : parseInt(flipRaw, 10);
    return {
      state,
      pair:  item[f('stack_pair')] || '',
      gap:   Number.isFinite(gap)  ? gap  : null,
      flip:  Number.isFinite(flip) ? flip : null,
      tight: Number.isFinite(gap)  && gap  <= STACK_GAP_TIGHT,
      fresh: Number.isFinite(flip) && flip <= STACK_FRESH_BARS,
    };
  }

  // The three rungs, placed at the real heights of the three lines so the glyph
  // shows ORDER and TIGHTNESS at once — rungs that bunch are about to cross.
  // Heights come from the ma_* values already on the row; the pair label names
  // the instrument's own periods, which on a session-normalised ribbon are not
  // 50/250/500 (SOX reads 15x73 on 1H), so the periods are parsed from it.
  function stackGlyph(item, read) {
    const per = (read.pair || '').split('x').map(n => parseInt(n, 10));
    let lines = [];
    if (per.length === 2 && per.every(Number.isFinite)) {
      // pair names two of the three; the third is whichever ribbon line is the
      // fast/mid/anchor position not already named. Fall back to the ordered
      // ma_* keys present on the row.
      // NB the ribbon prefix is taken from tfMeta(), not from f(): f() maps a
      // payload COLUMN name onto the active timeframe, and 'ma_' is a name
      // fragment rather than a column. Passing one through f() reads as a
      // ghost column to tools/shape_audit.py, correctly.
      const maPre = tfMeta().prefix + 'ma_';
      const keys = Object.keys(item)
        .filter(k => k.startsWith(maPre) && item[k] !== '' && item[k] != null)
        .map(k => [parseInt(k.slice(maPre.length), 10), parseFloat(item[k])])
        .filter(([p, v]) => Number.isFinite(p) && Number.isFinite(v))
        .sort((a, b) => a[0] - b[0]);
      if (keys.length >= 3) {
        const fast = keys[1], mid = keys.length > 9 ? keys[9] : keys[Math.floor(keys.length / 2)], anch = keys[keys.length - 1];
        lines = [['fast', fast[1]], ['mid', mid[1]], ['anchor', anch[1]]];
      }
    }
    if (lines.length !== 3) return '';
    const vals = lines.map(l => l[1]);
    const hi = Math.max(...vals), lo = Math.min(...vals);
    const span = hi - lo;
    const y = v => span > 0 ? (3 + 14 * (hi - v) / span) : 10;
    const COLOR = { fast: 'var(--accent)', mid: 'var(--text-secondary)', anchor: 'var(--neutral)' };
    const rungs = lines.map(([role, v]) =>
      `<rect x="4" y="${y(v).toFixed(1)}" width="14" height="2" rx="1" fill="${COLOR[role]}"></rect>`
    ).join('');
    return `<svg class="sc-stack-glyph" width="22" height="20" viewBox="0 0 22 20" aria-hidden="true">${rungs}</svg>`;
  }

  function maStackHtml(item) {
    const read = stackRead(item);
    if (!read) return '';
    const cls = read.state === 'BULL' ? 'is-bull' : read.state === 'BEAR' ? 'is-bear' : 'is-mixed';
    const gapHtml = read.gap == null ? '' :
      `<span class="sc-stack-gap${read.tight ? ' is-tight' : ''}">${read.pair} <em>${read.gap.toFixed(2)}%</em></span>`;
    const ageHtml = read.flip == null ? '' :
      `<span class="sc-stack-age">${read.flip}b</span>`;
    const title = `MA stack on ${tfMeta().label}: ${read.state}`
      + (read.gap != null ? ` · closest pair ${read.pair} ${read.gap.toFixed(2)}% apart` : '')
      + (read.flip != null ? ` · last swapped ${read.flip} bars ago` : '');
    return `<div class="sc-stack${read.fresh ? ' is-fresh' : ''}" title="${title}">`
      + stackGlyph(item, read)
      + `<span class="sc-stack-state ${cls}">${read.state}</span>${gapHtml}${ageHtml}</div>`;
  }

  // ── Chart shape: lookalikes and concentration ─────────────────────────────
  // shape_similarity.py measures which charts have MOVED ALIKE over the last
  // 520 daily bars, after the market's common drift is removed. Two uses, and
  // the second is the one that matters:
  //
  //   1. "Looks like" — the charts most similar to this one.
  //   2. Concentration — when several names on screen are the same shape, they
  //      are one bet wearing different tickers. Measured example: SA40 and GOLD
  //      run at +0.94 after de-drifting, because the JSE Top 40 is mining-heavy.
  //
  // It is descriptive only. It says nothing about what happens next and must
  // never be read as an edge.
  // The grouping for the CHART CURRENTLY SHOWN. Lookalikes are computed per
  // timeframe because 520 bars is a different amount of calendar on each: two
  // years of Daily, ten of Weekly. Serving the daily grouping on every tab was
  // the original fault — measured 2026-09-08, families correlating 0.91 on
  // Daily fell to 0.68 on 3D and 0.69 on Weekly, worst pairs -0.71 and -0.69,
  // i.e. charts moving OPPOSITE ways while labelled lookalikes.
  //
  // Falls back to the top-level (daily) block, which the file still carries, so
  // an older payload keeps working rather than emptying the feature out.
  function shapeSet() {
    return (shapeSim.by_tf && shapeSim.by_tf[timeframe]) || shapeSim;
  }

  function shapeNeighbours(name) {
    const set = shapeSet();
    return (set.neighbours && set.neighbours[name]) || [];
  }

  function shapeFamily(name) {
    const set = shapeSet();
    const id = set.family_of ? set.family_of[name] : undefined;
    return (id === undefined || !set.families) ? null : set.families[id] || null;
  }


  // One line, only when it would change what you do: several of the things in
  // front of you are the same trade. Silent otherwise — a warning that fires on
  // every screen is one nobody reads.
  // Threshold is a SHARE of what is on screen, not a headcount. Tested against
  // real screens on 2026-09-03: a headcount rule (>=6) fired on the full
  // 798-instrument list, where the biggest family is 26 names — 3.3%, which is
  // not a concentrated screen by any reading. Share-only gets it right:
  //   everything (798)      top family 3.3%  -> silent
  //   today's daily fires   3 of 42,  7.1%   -> silent
  //   Crypto only           21 of 64, 32.8%  -> fires
  //   Commodity only        4 of 18,  22.2%  -> fires


  // Filter predicate, shared by the Signals sheet and the Charts tab so the two
  // cannot drift into different definitions of "near cross".
  function matchesStackFilter(item, mode) {
    if (!mode || mode === 'all') return true;
    const read = stackRead(item);
    if (!read) return false;
    if (mode === 'bull' || mode === 'bear' || mode === 'mixed') return read.state === mode.toUpperCase();
    if (mode === 'near')  return read.tight;
    if (mode === 'fresh') return read.fresh;
    return true;
  }


  // ── Dashboard ────────────────────────────────────────────────────────
  // ── Layer 3: per-instrument track record snippet (used inside modal) ──
  function renderInstrumentTrackRecord(name) {
    if (!backtestData || !backtestData.by_instrument) return '';
    const data = backtestData.by_instrument[name];
    if (!data || !data.overall || !data.overall.total_trades) return '';
    const o = data.overall;
    if (timeframe === SIGNAL_TF || o.total_trades < 3) return ''; // Daily signals only; hide if barely any sample
    const sigs = data.by_signal || {};
    const cls = o.avg_r >= 0 ? 'tr-pos' : 'tr-neg';
    const sigsHtml = Object.entries(sigs).map(([sig, s]) => `
      <div class="ir-sig-pill">
        <span class="ir-sig-name">${sigName(sig)}</span>
        <span class="ir-sig-stats">${s.total_trades} · ${s.win_rate}% · <strong class="${s.avg_r >= 0 ? 'tr-pos' : 'tr-neg'}">${s.avg_r > 0 ? '+' : ''}${s.avg_r}R</strong></span>
      </div>
    `).join('');
    return `
      <div class="mh-section">
        <div class="mh-section-title">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>
          How these signals tested on ${escText(name)}
        </div>
        <div class="ir-overall">
          <span><strong>${o.total_trades}</strong> trades</span>
          <span><strong>${o.win_rate}%</strong> win rate</span>
          <span class="${cls}"><strong>${o.avg_r > 0 ? '+' : ''}${o.avg_r}R</strong> avg</span>
        </div>
        <div class="ir-sigs">${sigsHtml}</div>
        <p class="ir-note">Daily signals under today's rules, tested on past prices: buy or sell at the next open, stop 2×ATR, target twice the stop, out after 30 days. R is the amount risked. ${o.total_trades < 30 ? `${o.total_trades} trades is too few to rely on.` : 'A past test, not a forecast.'}</p>
        <button class="mh-link ir-all" data-act="openTrackRecord">All instruments</button>
      </div>
    `;
  }


  // Market tab: only these two of the old Dashboard cards are still shown.
  // Everything else the Dashboard drew was hidden by CSS and is deleted.
  function renderDashboard() {
    renderRotation();
    renderLeaders();
  }


  // ── Tech Themes Dashboard Card ─────────────────────────────────────────
  // `extra` lists theme members whose Instruments.txt group is an index
  // (US100/NYSE/US500/AEX/Japan…) rather than the theme group itself.
  const TECH_THEMES = [
    { label:'Artificial Intelligence', group:'AI Theme',
      extra:['PLTR','APP','NOW','SNOW','DDOG','NET'] },
    { label:'Blockchain',              group:'Blockchain' },
    { label:'Space Exploration',       group:'Space'      },
    { label:'Quantum Computing',       group:'Quantum'    },
    { label:'Robotics',                group:'Robotics',
      extra:['ISRG','FANUC','KEYENCE','ABBN'] },
    { label:'AI Energy',               group:'AI Energy',
      extra:['CEG'] },
    { label:'AI Semiconductors',       group:'AI Semi',
      extra:['NVDA','AMD','AVGO','ARM','MRVL','INTC','MU','QCOM','NXPI','ON',
             'TSM','STM','MPWR','AMBA','IFX','ASML','AMAT','LRCX','KLAC',
             'ENTG','TER','TOKYOELEC','BESI','CDNS','SNPS'] },
    { label:'AI Infrastructure',       group:'AI Infra',
      extra:['SMCI','DELL','ANET','CSCO','EQIX'] },
    { label:'XM Indices',              group:'XM Index'   },
  ];
  TECH_THEMES.forEach(t => { t.extraSet = new Set(t.extra || []); });



  // ── Group Market Pulse ─────────────────────────────────────────────────
  const GP_REGION_MAP = {
    'CA Index':'Americas','CAN60':'Americas','NYSE':'Americas',
    'US Index':'Americas','US100':'Americas','US30':'Americas',
    'US30/US100':'Americas','US500':'Americas',
    'AEX':'Europe','EU Index':'Europe','FRA40':'Europe','GER40':'Europe',
    'IT40':'Europe','OBX':'Europe','OMX30':'Europe','OMXC25':'Europe',
    'SMI20':'Europe','SPAIN35':'Europe','UK100':'Europe',
    'Asia Index':'Asia-Pacific','ASX200':'Asia-Pacific','Japan':'Asia-Pacific',
    'JSE':'Africa',
    'Commodity':'Commodities','Crypto':'Crypto','Currency':'Currencies',
    'AI Theme':'Themes','Blockchain':'Themes','Space':'Themes',
    'Quantum':'Themes','Robotics':'Themes','AI Energy':'Themes',
    'AI Semi':'Themes','AI Infra':'Themes','XM Index':'Themes',
  };


  // ── Volume Pulse card — RVOL + PVO rolled up by market / industry ──────
  // Market = broad asset class (assetClassOf), Industry = Instruments.txt
  // industry column, Movers = top instruments by RVOL on the active TF.


  // ── Sector Activity Radar — anomaly monitor, quiet on normal days ──
  // Axis value = z of today's activity rate vs the sector's OWN trailing
  // baseline (daily TF fires + RVOL>=2 spikes, per member). Display gate is
  // stricter than the data's hot flag: z>=2 OR hot for 2+ days, so a single
  // borderline 1.5σ day stays quiet.
  // Quiet days collapse to the header row alone; on alert days every spoke
  // carries its z value (hot = tilt color, 1σ..alert = dim "warming" tier).

  // ── Sector rotation wheel (rotation.json) ─────────────────────────────────
  // DESCRIBES where money has been moving between sectors. It never names a
  // "next" sector: tested 2013-26, sectors in Improving reached Leading within
  // 4 weeks 57-62% of the time but did not beat the average sector afterwards,
  // and the order of leaders did not repeat (1 of 19 later changes called).
  const ROT_COL = { Leading: 'var(--accent)', Improving: 'var(--volume)',
                    Weakening: 'var(--text-secondary)', Lagging: 'var(--neutral)' };
  const ROT_ABBR = { 'Basic Materials': 'Materials', 'Communication Services': 'Comms',
    'Consumer Cyclical': 'Cons. cyclical', 'Consumer Defensive': 'Cons. defensive',
    'Financial Services': 'Financials', 'Real Estate': 'Real estate' };
  const rotShort = s => ROT_ABBR[s] || s;
  function rotDate(iso) {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00Z');
    return isNaN(d) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }

  function rotationWheelSvg(sectors) {
    const W = 340, H = 270, CX = W / 2, CY = H / 2, HX = CX - 22, HY = CY - 20;
    const pts = sectors.flatMap(s => s.trail || []);
    // Scale to the 90th percentile, not the maximum: one sector running hot
    // (crypto) would otherwise squash every other dot into the middle.
    const q90 = arr => { const a = arr.slice().sort((x, y) => x - y); return a.length ? a[Math.floor(0.9 * (a.length - 1))] : 1; };
    const sMax = Math.max(0.5, q90(pts.map(p => Math.abs(p[0]))));
    const dMax = Math.max(0.5, q90(pts.map(p => Math.abs(p[1]))));
    const X = v => CX + Math.max(-1, Math.min(1, v / sMax)) * HX;
    const Y = v => CY - Math.max(-1, Math.min(1, v / dMax)) * HY;
    let out = `<svg class="rot-wheel" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sector rotation wheel: each sector plotted by strength against the average sector (right is stronger) and direction (up is strengthening), with an 8-week tail.">`
      + `<rect x="${CX}" y="0" width="${CX}" height="${CY}" fill="var(--accent)" opacity=".07"/>`
      + `<rect x="0" y="0" width="${CX}" height="${CY}" fill="var(--volume)" opacity=".08"/>`
      + `<rect x="${CX}" y="${CY}" width="${CX}" height="${CY}" fill="var(--text-secondary)" opacity=".03"/>`
      + `<line x1="${CX}" y1="0" x2="${CX}" y2="${H}" stroke="var(--border)"/><line x1="0" y1="${CY}" x2="${W}" y2="${CY}" stroke="var(--border)"/>`
      + `<text x="8" y="15" class="rot-q" fill="var(--volume)">IMPROVING</text>`
      + `<text x="${W - 8}" y="15" class="rot-q" text-anchor="end" fill="var(--accent)">LEADING</text>`
      + `<text x="8" y="${H - 7}" class="rot-q" fill="var(--text-muted)">LAGGING</text>`
      + `<text x="${W - 8}" y="${H - 7}" class="rot-q" text-anchor="end" fill="var(--text-secondary)">WEAKENING</text>`;
    // Labels place in priority order: Leading, Improving and Weakening first
    // and always shown; a Lagging label that would still collide is dropped —
    // nine lagging sectors bunch together, and the zone list under the wheel
    // names every sector anyway. Widths are estimated at 6px a character, rows 13px
    // apart (a 10px label's box is ~12px tall, so 11px still touched).
    const important = s => s.zone === 'Leading' || s.zone === 'Improving' || s.zone === 'Weakening';
    const drawn = sectors.filter(s => s.trail && s.trail.length && s.zone)
      .map(s => ({ s, x: X(s.strength), y: Y(s.direction) }))
      .sort((a, b) => (important(b.s) - important(a.s)) || (a.y - b.y));
    drawn.forEach(({ s }) => {
      out += `<polyline points="${s.trail.map(p => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join(' ')}" fill="none" stroke="${ROT_COL[s.zone]}" stroke-width="1.4" opacity=".45" stroke-linejoin="round"/>`;
    });
    drawn.forEach(({ s, x, y }) => {
      out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" fill="${ROT_COL[s.zone]}" stroke="var(--bg-card)" stroke-width="1.5"><title>${escText(s.name)}: ${s.zone} · strength ${s.strength} · direction ${s.direction}</title></circle>`;
    });
    const placed = [];
    const clash = (x, y, w) => placed.some(p => x < p.x + p.w + 3 && p.x < x + w + 3 && Math.abs(p.y - y) < 13);
    drawn.forEach(({ s, x, y }) => {
      const label = rotShort(s.name);
      const lw = label.length * 6;
      const lx = x + 7 + lw > W - 4 ? x - 7 - lw : x + 7;
      let ly = y + 3.5;
      for (let n = 0; n < 6 && clash(lx, ly, lw); n++) ly += 13;
      ly = Math.max(12, Math.min(H - 16, ly));
      if (clash(lx, ly, lw) && !important(s)) return;
      placed.push({ x: lx, y: ly, w: lw });
      const strong = s.zone === 'Leading' || s.zone === 'Improving';
      out += `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" class="rot-lbl${strong ? ' rot-lbl-strong' : ''}">${escText(label)}</text>`;
    });
    return out + '</svg>';
  }

  // ── Rotation BOARD (2026-09-24, replaces the wheel as the default view) ──
  // The wheel's tails and labels piled on top of each other on a phone. The
  // board keeps the wheel's geometry — Improving | Leading over Lagging |
  // Weakening — as four tiles of plain sector names, strongest first, each with
  // an arrow for the way it moved over the last week, and a "This week" line
  // naming every sector that changed tile. Zones come from the same strength/
  // direction signs rotation.py uses; the wheel stays behind "Show paths".
  const rotZoneOf = p => p[0] >= 0 ? (p[1] >= 0 ? 'Leading' : 'Weakening')
                                   : (p[1] >= 0 ? 'Improving' : 'Lagging');
  let rotShowPaths = false;
  try { rotShowPaths = localStorage.getItem('swingpulse-rot-paths') === '1'; } catch (_) {}

  function rotArrow(s) {
    const t = s.trail || [];
    if (t.length < 2) return '';
    const [a, b] = [t[t.length - 2], t[t.length - 1]];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    if (!dx && !dy) return '';
    // Screen y points down, so the map's "up" is a negative rotation.
    const deg = -Math.atan2(dy, dx) * 180 / Math.PI;
    return `<span class="rot-arrow" style="transform:rotate(${deg.toFixed(0)}deg)" aria-hidden="true">➜</span>`;
  }

  function rotationBoardHtml(sectors) {
    const tile = z => {
      const list = sectors.filter(s => s.zone === z)
        .sort((a, b) => (b.strength ?? 0) - (a.strength ?? 0));
      return `<div class="rot-tile rot-tile-${z.toLowerCase()}">
        <div class="rot-tile-hd"><span>${z}</span><span class="rot-tile-n">${list.length}</span></div>
        ${list.length ? list.map(s => {
          const t = s.trail || [];
          const was = t.length >= 2 ? rotZoneOf(t[t.length - 2]) : s.zone;
          const fresh = was !== s.zone;
          return `<button class="rot-row${fresh ? ' is-new' : ''}" data-rot-sector="${escText(s.name)}" title="${escText(s.name)} · strength ${s.strength} · direction ${s.direction}${fresh ? ' · was ' + was : ''}">
            <span class="rot-row-name">${escText(rotShort(s.name))}</span>${rotArrow(s)}</button>`;
        }).join('') : '<div class="rot-tile-empty">—</div>'}
      </div>`;
    };
    const moves = sectors.map(s => {
      const t = s.trail || [];
      const was = t.length >= 2 ? rotZoneOf(t[t.length - 2]) : s.zone;
      return was !== s.zone ? `<b>${escText(rotShort(s.name))}</b> → ${s.zone}` : '';
    }).filter(Boolean);
    return `<div class="rot-board">${['Improving', 'Leading', 'Lagging', 'Weakening'].map(tile).join('')}</div>
      <div class="rot-moves">${moves.length ? '<span class="rot-moves-lbl">This week</span> ' + moves.join(' · ') : '<span class="rot-moves-lbl">This week</span> no sector changed zone'}</div>
      <div class="rot-axes">← weaker than average · stronger → &nbsp;|&nbsp; ↑ gaining · losing ↓ &nbsp;|&nbsp; ➜ last week's move</div>`;
  }

  function renderRotation() {
    const card = document.getElementById('rotationCard');
    const body = document.getElementById('rotationBody');
    if (!card || !body) return;
    const d = rotationData;
    const w = d && d.wheel;
    if (!w || !Array.isArray(w.sectors) || !w.sectors.length) { card.style.display = 'none'; return; }
    card.style.display = '';
    const t = d.thermometer || {};
    const wk = document.getElementById('rotationWeek');
    if (wk) wk.textContent = 'week to ' + rotDate(w.week);
    const before = (w.previous || []).map(p => `${escText(rotShort(p.name))} <span class="rot-dim">${rotDate(p.from)}–${rotDate(p.to)}</span>`).join(' · ');
    const thermoWord = t.zone === 'Washout' ? 'Washout, a broad sell-off' : t.zone === 'Stretched' ? 'Stretched, most markets already up' : 'Normal';
    body.innerHTML = `
      <div class="rot-top">
        ${w.active ? `<div class="rot-active"><span class="rot-active-lbl">Active now</span><span class="rot-active-name">${escText(w.active.name)}</span><span class="rot-active-since">since ${rotDate(w.active.since)} · ${w.active.weeks} wk${w.active.weeks === 1 ? '' : 's'}</span></div>` : ''}
        ${before ? `<div class="rot-before">Before: ${before}</div>` : ''}
        ${t.pct_above_200d != null ? `<div class="rot-thermo">${t.pct_above_200d}% of markets above their 200-day average · ${thermoWord} (${t.pct_4w_ago}% four weeks ago)</div>` : ''}
      </div>
      ${rotationBoardHtml(w.sectors)}
      <button class="rot-paths-toggle" data-rot-paths aria-expanded="${rotShowPaths}">${rotShowPaths ? 'Hide paths' : 'Show paths (8 weeks)'}</button>
      ${rotShowPaths ? rotationWheelSvg(w.sectors) : ''}
      <p class="rot-note">Where money has been moving, not where it goes next. Each sector is measured against the average sector. In testing (2013–26), sectors in Improving reached Leading within 4 weeks 57–62% of the time but did not beat the average sector afterwards, and the order of leaders did not repeat. Tap a sector to see its markets.</p>`;
    const tg = body.querySelector('[data-rot-paths]');
    if (tg) tg.addEventListener('click', () => {
      rotShowPaths = !rotShowPaths;
      try { localStorage.setItem('swingpulse-rot-paths', rotShowPaths ? '1' : '0'); } catch (_) {}
      renderRotation();
    });
    body.querySelectorAll('[data-rot-sector]').forEach(el =>
      el.addEventListener('click', () => srGoToSector(el.dataset.rotSector)));
  }

  // ── Market ranking + paper record (rotation.json, rotation_paper.json) ────
  // The one ranking that beat an equal-weight basket both before and after
  // 2022 in testing. The paper record is marked forward from its first run and
  // never backfilled, so it shows the ranking on data it has not seen.
  function leadersSparkSvg(nav) {
    const W = 300, H = 36;
    const vals = nav.flatMap(p => [p.port, p.basket]);
    const lo = Math.min(...vals), hi = Math.max(...vals), span = (hi - lo) || 1;
    const x = i => 2 + (i / Math.max(1, nav.length - 1)) * (W - 4);
    const y = v => H - 3 - ((v - lo) / span) * (H - 6);
    const line = key => nav.map((p, i) => `${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
    return `<svg class="lead-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">`
      + `<polyline points="${line('basket')}" fill="none" stroke="var(--text-muted)" stroke-width="1.5"/>`
      + `<polyline points="${line('port')}" fill="none" stroke="var(--accent)" stroke-width="2"/></svg>`;
  }

  function renderLeaders() {
    const card = document.getElementById('leadersCard');
    const body = document.getElementById('leadersBody');
    if (!card || !body) return;
    const d = rotationData && rotationData.leaders;
    if (!d || !Array.isArray(d.list) || !d.list.length) { card.style.display = 'none'; return; }
    card.style.display = '';
    const asOf = document.getElementById('leadersAsOf');
    if (asOf) asOf.textContent = 'as of ' + rotDate(rotationData.as_of);
    const byName = new Map(allData.map(it => [it.instrument_name, it]));
    const pct = v => v == null ? '—' : (v >= 0 ? '+' : '') + (Math.abs(v) >= 100 ? Math.round(v) : v.toFixed(1)) + '%';
    const rows = (leadersShowAll ? d.list : d.list.slice(0, 10)).map(r => {
      const code = (byName.get(r.name) || {}).primary_signal || '';
      const sigTag = code ? `<span class="lead-tag ${code[0] === 'B' ? 'sig-b' : 'sig-s'}" title="Fired on the latest Daily bar">${sigName(code)}</span>` : '';
      const newTag = r.new ? '<span class="lead-tag new" title="Entered the ranking since the last re-rank">NEW</span>' : '';
      const high = r.below_high == null ? '' : r.below_high < 0.5 ? 'at its high' : `${r.below_high.toFixed(0)}% below high`;
      const bits = [escText(rotShort(r.sector)), r.cls === 'Crypto' ? 'very volatile' : '', high, r.mom_3m != null ? '3m ' + pct(r.mom_3m) : '']
        .filter(Boolean).join(' · ');
      return `<div class="lead-row" data-act="openModal" data-arg="${escText(r.name)}" role="button" tabindex="0">`
        + `<span class="lead-rank">${r.rank}</span>${wlBadge(r.name, (byName.get(r.name) || {}).asset_class)}`
        + `<div class="lead-main"><div class="lead-l1"><span class="lead-name">${escText(r.name)}</span>${newTag}${sigTag}</div><div class="lead-l2">${bits}</div></div>`
        + `<span class="lead-move" title="Move from 12 months ago to 1 month ago">${pct(r.mom_12_1)}</span></div>`;
    }).join('');
    const hiddenList = d.hidden || [];
    const hidden = hiddenList.slice(0, 6).map(h => escText(h.name)).join(', ');
    const P = rotationPaper;
    let paper = '';
    if (P && Array.isArray(P.nav) && P.nav.length) {
      const last = P.nav[P.nav.length - 1];
      const pr = last.port - 100, br = last.basket - 100;
      const sign = v => (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
      paper = `<div class="lead-paper">
        <div class="lead-paper-lbl">Paper record · since ${rotDate(P.started)}</div>
        <div class="lead-paper-row"><span>Ranking <b class="${pr >= 0 ? 'perf-pos' : 'perf-neg'}">${sign(pr)}</b></span><span>Average basket <b>${sign(br)}</b></span></div>
        ${P.nav.length >= 2 ? leadersSparkSvg(P.nav) : ''}
        <div class="lead-paper-sub">Not real trades. The top ${(P.holdings || d.list).length} held at equal weight from ${rotDate(P.started)}, after financing and spread, re-ranked every 20 sessions${P.next_rerank_in != null ? ` (next in ${P.next_rerank_in})` : ''}. Never backfilled.</div>
      </div>`;
    }
    body.innerHTML = `
      <p class="lead-intro">Markets with the strongest steady climb over the past year, not counting the last month. At most two per sector.</p>
      <div class="lead-list">${rows}</div>
      ${d.list.length > 10 ? `<button class="lead-more" id="leadersMore">${leadersShowAll ? 'Show top 10' : `Show all ${d.list.length}`}</button>` : ''}
      ${hidden ? `<p class="lead-hidden">Left out by the two-per-sector cap: ${hidden}${hiddenList.length > 6 ? '…' : ''}. They move with names already listed.</p>` : ''}
      ${paper}
      <p class="rot-note">In testing (2013–26) this ranking beat an average basket both before and after 2022, but in lumps: 2021 and 2022 lost. It is not a buy signal. Use it to choose which markets to study, and keep it to two per sector.</p>`;
    const more = document.getElementById('leadersMore');
    if (more) more.addEventListener('click', () => { leadersShowAll = !leadersShowAll; renderLeaders(); });
  }

  // Open Charts searched to a sector. Shared by the Sector Radar and the
  // rotation wheel.
  function srGoToSector(sector) {
    openChartsFiltered({ search: sector });
  }


  // The Market card's group / region of an instrument — one definition for the
  // card's rows and the Charts filter a row tap opens.
  function gpKeyOf(item, mode) {
    const raw = item.group || 'Other';
    return mode === 'region' ? (GP_REGION_MAP[raw] || 'Other') : (INDEX_GROUPS.has(raw) ? 'Indices' : raw);
  }
  // Market taps open CHARTS filtered (2026-09-30). They used to open the old
  // scanner list inside the Alerts tab, which has not been shown since
  // 2026-09-27 — every tap landed on unfiltered alerts. What was tapped shows
  // in the Charts search box; typing there or Reset clears it.
  function openChartsFiltered({ gp = null, cls = '', search = '', trend = 'all', label = '' } = {}) {
    reel.similarTo = ''; reel.listSet = null;
    reelFiltersOff();
    reel.gp = gp; reel.cls = cls; reel.trend = trend;
    reel.search = (search || '').toLowerCase();
    const inp = document.getElementById('reelSearch'), clr = document.getElementById('reelSearchClear');
    if (inp) inp.value = label || search || cls || '';
    if (clr) clr.style.display = inp && inp.value ? '' : 'none';
    reelResetPan?.();
    reelHoldSet();
    navigateToTab('charts');
    desktopChart.hold = false;
    buildReel();
    // The first chart of what was tapped (the workspace picks its own).
    if (!desktopChartEligible() && reel.list.length) chartFullGoOpen(reel.list[0].instrument_name);
  }

  // ── Tab navigation helper ─────────────────────────────────────────────
  function navigateToTab(tabName) {
    // 'radar' and 'flow' tabs are now gone — redirect to their new homes
    if (tabName === 'radar') tabName = 'scanner';
    if (tabName === 'flow')  tabName = 'dashboard';
    const btn = document.querySelector(`.nav-tab[data-tab="${tabName}"]`);
    if (btn) btn.click();
    else if (document.getElementById('pane-' + tabName)) doTabSwitch(tabName);
  }


  // ── Sector Info Modal ────────────────────────────────────────────────
  // Breakdown of how one radar spoke was computed. Everything here already
  // ships in sector_radar.json / sector_activity.json — no new pipeline work.
  const sectorOverlay = document.getElementById('sectorOverlay');

  function closeSectorInfo() { if (sectorOverlay) sectorOverlay.classList.remove('open'); }
  if (sectorOverlay) {
    document.getElementById('sectorClose').addEventListener('click', closeSectorInfo);
    sectorOverlay.addEventListener('click', e => { if (e.target === sectorOverlay) closeSectorInfo(); });
  }

  // 572K file — fetched ONCE PER TIMEFRAME, on first info tap, never during boot.
  // Cached per tf rather than in one slot: the sparkline in this modal has to
  // match the radar above it, and flipping timeframe with a single cached blob
  // would have drawn daily bars under a weekly z-score.


  // ── Signals Tab ──────────────────────────────────────────────────────
  // ── Signal age helper (Feature 6: visual decay) ─────────────────────
  // Age is measured against the DATA's own latest bar (asOfStr), not the wall
  // clock — a signal that fired on the newest bar we hold must read "Today" even
  // if the calendar has since rolled over. Otherwise every fresh fire showed
  // "1d ago" alongside a structurally-0.0% "since fired" (no new bar had closed).
  // Both dates are parsed as UTC midnight so the diff can't slip a day in a
  // negative-offset timezone.
  function signalAge(dateStr, asOfStr) {
    if (!dateStr) return { label: '', isToday: false, decayClass: '' };
    const diffDays = daysBetween(dateStr, asOfStr);
    if (diffDays === null) return { label: '', isToday: false, decayClass: '' };
    // A fire on the newest bar is "Today" only if that bar IS today's date;
    // when the feed is behind, say "Latest bar" rather than claim it's today.
    if (diffDays === 0) {
      const fresh = !asOfStr || daysBetween(asOfStr) === 0;
      return { label: fresh ? 'Today' : 'Latest bar', isToday: true, decayClass: 'age-fresh' };
    }
    if (diffDays === 1) return { label: '1d ago',          isToday: false, decayClass: 'age-1d'     };
    if (diffDays <= 3)  return { label: diffDays + 'd ago', isToday: false, decayClass: 'age-aging'  };
    if (diffDays <= 7)  return { label: diffDays + 'd ago', isToday: false, decayClass: 'age-old'    };
    return                     { label: diffDays + 'd ago', isToday: false, decayClass: 'age-stale'  };
  }


  // ── Feature 9: Similar Setups ────────────────────────────────────────
  function similarityScore(a, b) {
    let s = 0;
    if (a[f('primary_signal')] && a[f('primary_signal')] === b[f('primary_signal')]) s += 4;
    if (a[f('trend_direction')] && a[f('trend_direction')] === b[f('trend_direction')]) s += 2;
    if (isBuy(a) && isBuy(b)) s += 1;
    if (isSell(a) && isSell(b)) s += 1;
    if (a[f('volume_spike_flag')] === 'yes' && b[f('volume_spike_flag')] === 'yes') s += 1;
    if (a.group && a.group === b.group) s += 1;
    return s;
  }
  function findSimilarSetups(item) {
    const sig       = item[f('primary_signal')] || '';
    const buyItem   = isBuy(item);
    const sellItem  = isSell(item);
    if (!sig) return [];
    return allData
      .filter(d => {
        if (d.instrument_name === item.instrument_name) return false;
        if (buyItem  && !isBuy(d))  return false;
        if (sellItem && !isSell(d)) return false;
        return !!(d[f('primary_signal')]);
      })
      .map(d => ({ ...d, _sim: similarityScore(item, d) }))
      .sort((a, b) => b._sim - a._sim)
      .slice(0, 3);
  }

  function buildSignalDesc(item) {
    const sig = item[f('primary_signal')] || '';
    if (!sig) return '';
    const trend = item[f('established_trend')] || item[f('trend_direction')] || '';
    const volSpike = item[f('volume_spike_flag')] === 'yes';
    const compression = item[f('ribbon_compression')] === 'yes';
    const trendRun = parseInt(item[f('trend_run_days')]);
    // Direction from the signal code itself — established_trend lags one bar
    // on B1/S1 reversals, which used to label a fresh B1 "bearish".
    const dirWord = sig.startsWith('B') ? 'buy' : sig.startsWith('S') ? 'warning' : '';
    const parts = [`${sig}${dirWord ? ' ' + dirWord : ''}: ${sigWhat(sig) || 'signal'}`];
    if (!isNaN(trendRun) && trendRun > 0) parts.push(`${trendRun}d ${trend.toLowerCase()}`);
    if (volSpike) parts.push('volume spike');
    // No "breakout watch" and no confidence tier (2026-09-11): a quiet market
    // measured no lean up or down, and the tiers were fitted in-sample.
    if (compression) parts.push('moving averages bunched together');
    return parts.join(' · ') + '.';
  }

  // ── Scanner Tab (merged Signals + Scanner) ────────────────────────────

  // Merge all "*Index" groups into a single "Indices" option
  const INDEX_GROUPS = new Set(['Asia Index', 'CA Index', 'EU Index', 'US Index']);


  // Asset class comes from the pipeline (`asset_class`, added 2026-07-29) —
  // instruments.py asset_class_of() is the one implementation. The fallback
  // below is the old hand-copy, kept ONLY so a payload published before that
  // column existed still filters; delete it once no such payload can be served.
  // Do not "improve" the fallback: if the rule changes, change it in Python.
  // What the Class chip filters on. Deliberately NOT assetClassOf: the pipeline
  // maps Rates -> Index on purpose, because the confidence map and backtest
  // buckets are keyed by class and a brand-new class would look up nothing and
  // silently drop every rate signal to the untiered fallback (instruments.py).
  // But Instruments.txt has promised since the group was added that Rates gets
  // its own chip, and it never did — the five treasury/vol instruments filtered
  // as "Index" and could only be found under Group. One rule for scoring, one
  // for browsing, and they are allowed to differ as long as each says so.
  function browseClassOf(d) {
    if ((d.group || '').trim() === 'Rates') return 'Rates';
    return assetClassOf(d);
  }

  function assetClassOf(d) {
    if (d.asset_class) return d.asset_class;
    const g = (d.group || '').trim();
    if (g === 'Crypto' || g === 'Blockchain') return 'Crypto';
    if (g === 'Currency') return 'Currency';
    if (g === 'Commodity') return 'Commodity';
    if (g.endsWith('Index')) return 'Index';
    return 'Equity';
  }


  // ── Grouped filter pills (dropdown behavior + Mood filter) ──


  // Click outside closes any open filter pill (the MA-cluster pills on the
  // Watchlist and Charts are .filter-pill too).
  document.addEventListener('click', e => {
    if (!e.target.closest('.filter-pill')) {
      document.querySelectorAll('.filter-pill[open]').forEach(d => d.removeAttribute('open'));
    }
  });


  // (The #scannerSummary strip no longer renders pills — its only content was a
  // second copy of the header count, and "clear filters" is the All button in
  // the pill row right above it. Its delegated click handler went with it.)


  // The Analyzed (watchlist) tab was removed 2026-09-24 at the user's request.
  // Stars (analyzed marks) went the same day. userStarred is still loaded and
  // synced so the saved list survives on the server, but nothing reads it.

  // ── Instrument Modal ─────────────────────────────────────────────────
  const overlay = document.getElementById('modalOverlay');
  const modalBody = document.getElementById('modalBody');

  document.getElementById('modalClose').addEventListener('click', closeModal);
  overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(); });

  // ── Track Record Detail Sheet (Layer 2) ──────────────────────────────
  const trackOverlay = document.getElementById('trackOverlay');
  const trackBody    = document.getElementById('trackModalBody');
  function closeTrackSheet() {
    if (trackOverlay) trackOverlay.classList.remove('open');
  }
  function openTrackRecord() {
    if (!backtestData || !trackOverlay || !trackBody) return;
    renderTrackRecordSheet();
    trackOverlay.classList.add('open');
  }
  if (trackOverlay) {
    document.getElementById('trackClose').addEventListener('click', closeTrackSheet);
    trackOverlay.addEventListener('click', e => { if (e.target === trackOverlay) closeTrackSheet(); });
  }

  function renderTrackRecordSheet() {
    if (!backtestData || !trackBody) return;
    const o = backtestData.overall;
    const sigs = backtestData.by_signal || {};
    const insts = backtestData.by_instrument || {};
    const curve = backtestData.equity_curve || [];

    // Top performing instruments (by avg_r, min 5 trades)
    const ranked = Object.entries(insts)
      .map(([name, d]) => ({ name, ...d.overall }))
      .filter(s => s.total_trades >= 5)
      .sort((a, b) => b.avg_r - a.avg_r);
    const top5    = ranked.slice(0, 5);
    const bottom5 = ranked.slice(-5).reverse();

    // Equity curve as inline SVG (compact, no library needed)
    const curveSvg = renderEquitySvg(curve);

    trackBody.innerHTML = `
      <div class="trs-header">
        <div class="trs-title">How the Daily signals tested</div>
        <div class="trs-subtitle">${o.total_trades} trades · ${o.win_rate}% win rate · ${o.avg_r > 0 ? '+' : ''}${o.avg_r}R avg · PF ${o.profit_factor}</div>
        <div class="trs-rules">Today's rules on past prices · buy or sell at the next open · stop 2×ATR · target twice the stop · out after 30 days · 0.05% slippage, no financing costs. A past test, not a forecast: in the December 2026 tests B2, B3 and B4 did not beat a random day in similar conditions.</div>
      </div>

      <div class="trs-section">
        <div class="trs-section-title">Equity curve (R-multiples)</div>
        ${curveSvg}
      </div>

      <div class="trs-section">
        <div class="trs-section-title">Per-signal stats</div>
        <div class="trs-sig-table">
          <div class="trs-sig-row trs-sig-head">
            <span>Signal</span><span>N</span><span>Win%</span><span>Avg R</span><span>PF</span>
          </div>
          ${Object.entries(sigs).map(([sig, s]) => `
            <div class="trs-sig-row">
              <span class="trs-sig-badge sig-${sig.toLowerCase()}">${sigStack(sig)}</span>
              <span>${s.total_trades}</span>
              <span>${s.win_rate}%</span>
              <span class="${s.avg_r >= 0 ? 'tr-pos' : 'tr-neg'}">${s.avg_r > 0 ? '+' : ''}${s.avg_r}</span>
              <span class="${s.profit_factor >= 1 ? 'tr-pos' : 'tr-neg'}">${s.profit_factor}</span>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="trs-section">
        <div class="trs-section-title">🏆 Top 5 instruments (avg R)</div>
        <div class="trs-inst-list">
          ${top5.map(s => `<div class="trs-inst-row" data-act="closeTrackAndOpen" data-arg="${escText(s.label)}">
            <span class="trs-inst-name">${escText(s.label)}</span>
            <span class="trs-inst-trades">${s.total_trades} trades</span>
            <span class="trs-inst-wr">${s.win_rate}%</span>
            <span class="trs-inst-r tr-pos">+${s.avg_r}R</span>
          </div>`).join('') || '<div class="trs-empty">Not enough data yet</div>'}
        </div>
      </div>

      <div class="trs-section">
        <div class="trs-section-title">📉 Bottom 5 instruments (avg R)</div>
        <div class="trs-inst-list">
          ${bottom5.map(s => `<div class="trs-inst-row" data-act="closeTrackAndOpen" data-arg="${escText(s.label)}">
            <span class="trs-inst-name">${escText(s.label)}</span>
            <span class="trs-inst-trades">${s.total_trades} trades</span>
            <span class="trs-inst-wr">${s.win_rate}%</span>
            <span class="trs-inst-r ${s.avg_r >= 0 ? 'tr-pos' : 'tr-neg'}">${s.avg_r > 0 ? '+' : ''}${s.avg_r}R</span>
          </div>`).join('') || '<div class="trs-empty">Not enough data yet</div>'}
        </div>
      </div>

      <div class="trs-footer">Generated ${formatGeneratedAt(backtestData.generated_at)}</div>
    `;

  }

  function renderEquitySvg(curve) {
    if (!curve || !curve.length) return '<div class="trs-empty">No equity data</div>';
    const W = 320, H = 100, PAD = 8;
    const rs = curve.map(c => c.r);
    const min = Math.min(0, ...rs);
    const max = Math.max(0, ...rs);
    const span = Math.max(max - min, 1);
    const dx = (W - PAD*2) / Math.max(curve.length - 1, 1);
    const yOf = r => H - PAD - ((r - min) / span) * (H - PAD*2);
    const points = curve.map((c, i) => `${PAD + i * dx},${yOf(c.r)}`).join(' ');
    const zeroY = yOf(0);
    const finalR = curve[curve.length - 1].r;
    const finalCls = finalR >= 0 ? 'var(--buy)' : 'var(--sell)';
    return `
      <svg viewBox="0 0 ${W} ${H}" class="trs-equity-svg" preserveAspectRatio="none">
        <line x1="${PAD}" y1="${zeroY}" x2="${W - PAD}" y2="${zeroY}" stroke="var(--border)" stroke-dasharray="2,3"/>
        <polyline points="${points}" fill="none" stroke="${finalCls}" stroke-width="2" stroke-linejoin="round"/>
      </svg>
      <div class="trs-equity-meta">
        <span>Start: 0R</span>
        <span>End: <strong style="color:${finalCls}">${finalR > 0 ? '+' : ''}${finalR}R</strong></span>
        <span>${backtestData.overall.total_trades} trades</span>
      </div>
    `;
  }

  function closeTrackAndOpen(name) {
    closeTrackSheet();
    setTimeout(() => openModal(name), 300);
  }

  // Swipe-down to close modal
  (function wireModalSwipe() {
    const modal = document.getElementById('instrumentModal');
    if (!modal) return;
    let swipeStartY = 0;
    let swipeStartScrollTop = 0;
    const modalBody = document.getElementById('modalBody');
    modal.addEventListener('touchstart', e => {
      swipeStartY = e.touches[0].clientY;
      swipeStartScrollTop = modalBody ? modalBody.scrollTop : 0;
    }, { passive: true });
    modal.addEventListener('touchend', e => {
      const dy = e.changedTouches[0].clientY - swipeStartY;
      // Only close if: swiping down ≥120px AND the body was at the top when gesture started
      if (dy > 120 && swipeStartScrollTop < 10) closeModal();
    }, { passive: true });
  })();

  function closeModal() {
    openModalName = null;
    overlay.classList.remove('open');
  }

  // Signals live on Daily only. A sheet opened from the 10m chart view shows
  // the Daily signal, never a 10m one (10m has no signal columns). openModalAt has no await in it, so withSignalTf is safe here.
  function openModal(name) {
    return withSignalTf(() => openModalAt(name));
  }

  function openModalAt(name) {
    const item = allData.find(d => d.instrument_name === name);
    if (!item) return;
    openModalName = name;

    const similar     = findSimilarSetups(item);
    const explanation = explanationsData[name] || '';
    const existingNote= (instrumentNotes[name] || '').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const buy = isBuy(item);
    const sell = isSell(item);
    const sig = item[f('primary_signal')] || '';
    const close = parseFloat(item[f('close')]);
    const maPrefix = tfMeta().prefix + 'ma_';
    const periods = activeMaPeriods();
    const maPills = periods.map(p => {
      const val = parseFloat(item[maPrefix + p]);
      if (isNaN(val)) return '';
      const above = close > val;
      return `<span class="ma-pill ${above ? 'above' : 'below'}">${p}: ${formatPrice(val)}</span>`;
    }).join('');

    // Count MAs above/below for ribbon gauge
    let masAbove = 0, masBelow = 0;
    periods.forEach(p => {
      const v = parseFloat(item[maPrefix + p]);
      if (!isNaN(v)) { if (close > v) masAbove++; else masBelow++; }
    });
    const ribbonPct = Math.round((masAbove / (masAbove + masBelow || 1)) * 100);
    const ribbonColor = ribbonPct > 70 ? 'var(--buy)' : ribbonPct < 30 ? 'var(--sell)' : 'var(--watch)';

    // Price change (today's candle)
    const priceChange = (!isNaN(close) && !isNaN(parseFloat(item[f('open')])) && parseFloat(item[f('open')]) > 0)
      ? ((close - parseFloat(item[f('open')])) / parseFloat(item[f('open')]) * 100) : null;
    const changeStr = priceChange !== null ? (priceChange >= 0 ? '+' : '') + priceChange.toFixed(2) + '%' : '';
    const changeClass = priceChange !== null ? (priceChange >= 0 ? 'pos' : 'neg') : '';

    // Analysis text
    const autoAnalysis = buildSignalDesc(item);
    // The published sentence is Daily's; the signal chart's rows describe their own.
    const analysisText = (timeframe === SIGNAL_TF ? '' : explanation) || autoAnalysis;

    modalBody.innerHTML = `
      <!-- ===== HERO ===== -->
      <div class="mh-hero${buy ? ' mh-hero-buy' : sell ? ' mh-hero-sell' : ''}">
        <div class="mh-top">
          <div class="mh-name-group">
            <div class="mh-name-row">
              <div class="mh-name">${escText(item.instrument_name)}</div>
            </div>
            ${instName(item.instrument_name) ? `<div class="inst-fullname">${escText(instName(item.instrument_name))}</div>` : ''}
            <div class="mh-group-lbl">${escText(item.group || '')}${item.sector ? ' · ' + escText(item.sector) : ''}</div>
            ${modalShapeHtml(item)}
          </div>
          <div class="mh-sig-wrap">
            ${item[f('volume_spike_flag')] === 'yes' && sig ? '<span class="vol-plus-chip">VOL+</span>' : ''}
          </div>
        </div>
        <div class="mh-price-row">
          <div class="mh-price">${formatPrice(item[f('close')])}</div>
          <div class="mh-price-meta">
            ${changeStr ? `<span class="mh-change ${changeClass}">${priceChange >= 0 ? '▲' : '▼'} ${changeStr}</span>` : ''}
            <button class="mh-link mh-chart-link" data-act="openChartFor" data-arg="${escText(item.instrument_name)}" data-stop="1">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
              Chart
            </button>
          </div>
        </div>
      </div>

      <!-- ===== TABS ===== -->
      <div class="mh-tabs" id="mhTabs">
        <button class="mh-tab active" data-panel="overview">Overview</button>
        <button class="mh-tab" data-panel="analysis">Analysis</button>
        <button class="mh-tab" data-panel="notes">Notes</button>
      </div>

      <!-- ===== OVERVIEW PANEL ===== -->
      <div class="mh-panel" id="mhPanel-overview">
        ${setupPanelHtml(item)}


        ${renderInstrumentTrackRecord(item.instrument_name)}

        <div class="mh-section">
          <div class="mh-section-title">MA Ribbon${item[f('ribbon_compression')]==='yes'?' <span class="compression-alert">SQUEEZE</span>':''}</div>
          <div class="ribbon-gauge">
            <div class="ribbon-gauge-track">
              <div class="ribbon-gauge-fill" style="width:${ribbonPct}%;background:${ribbonColor}"></div>
            </div>
            <div class="ribbon-gauge-labels">
              <span style="color:var(--sell)">Below all</span>
              <span style="color:${ribbonColor};font-weight:700">${ribbonPct}% · ${item[f('ribbon_spread')]||'--'}% spread <span style="font-weight:400;font-size:.7rem;color:var(--text-muted)">(${masAbove+masBelow}/${periods.length} MAs)</span></span>
              <span style="color:var(--buy)">Above all</span>
            </div>
          </div>
        </div>

        ${analysisText ? `<div class="mh-section">
          <div class="mh-section-title">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4l2 2"/></svg>
            Analysis
            <span class="ai-model-badge">Auto</span>
          </div>
          <div class="ai-strip" style="margin:0;border-radius:10px;border-top:1px solid rgba(79,158,255,.14)">
            <div class="ai-strip-text">${analysisText}</div>
          </div>
        </div>` : ''}

        <div class="mh-section">
          <div class="mh-section-title">MA Values</div>
          <div class="modal-ma-ribbon">${maPills}</div>
        </div>

        ${similar.length ? `<div class="mh-section">
          <div class="mh-section-title">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            Similar Setups Now
          </div>
          <div class="sim-setups-grid">
            ${similar.map(s => {
              const sSig  = s[f('primary_signal')] || '';
              const sAge  = signalAge(s[f('last_signal_date')] || s[f('date')] || '', s[f('date')]);
              const sPerf = signalPerf(s);
              return `<div class="sim-card" data-act="openModal" data-arg="${escText(s.instrument_name)}" data-stop="1">
                <div class="sim-card-top"><span class="sim-card-name">${escText(s.instrument_name)}</span>${sSig?`<span class="feed-badge badge-${sigClass(sSig) || 'p4'}">${sigName(sSig)}</span>`:''}</div>
                <div class="sim-card-group">${escText(s.group||'')}</div>
                <div class="sim-card-badges">
                  ${sAge.label?`<span class="sig-age ${sAge.decayClass}" style="font-size:.58rem">${sAge.label}</span>`:''}
                </div>
                <div class="sim-card-bottom"><span class="sim-card-price">${formatPrice(s[f('close')])}</span>${(sPerf && sPerf.days > 0)?`<span class="wl-signal-perf ${parseFloat(sPerf.pct)>=0?'perf-pos':'perf-neg'}" style="font-size:.58rem">${parseFloat(sPerf.pct)>=0?'+':''}${sPerf.pct}%</span>`:''}</div>
              </div>`;
            }).join('')}
          </div>
        </div>` : ''}
      </div>

      <!-- ===== ANALYSIS PANEL ===== -->
      <div class="mh-panel mh-panel-hidden" id="mhPanel-analysis">
        <div class="mh-section">
          <div class="mh-section-title">Signal Status</div>
          <div class="modal-status-card ${buy?'status-buy':sell?'status-sell':'status-neutral'}">
            <div class="status-main">${item[f('confirmation_status')]||'No confirmed signal'}</div>
            ${item[f('last_signal_type')]?`<div class="status-sub">Last: <strong>${item[f('last_signal_type')]}</strong> on ${item[f('last_signal_date')]} (${agoLabel(item[f('last_signal_days_ago')])} ago)</div>`:''}
            ${item[f('volume_spike_flag')]==='yes'&&sig?`<div class="status-sub" style="color:var(--volume)">Volume spike on signal bar</div>`:''}
          </div>
        </div>

        <div class="mg-grid">
          <div class="mg-tile"><div class="mg-label">Open</div><div class="mg-val">${formatPrice(item[f('open')])}</div></div>
          <div class="mg-tile"><div class="mg-label">High</div><div class="mg-val buy">${formatPrice(item[f('high')])}</div></div>
          <div class="mg-tile"><div class="mg-label">Low</div><div class="mg-val sell">${formatPrice(item[f('low')])}</div></div>
        </div>

        ${item[f('volume')]?(() => {
          const v  = parseFloat(item[f('volume')]);
          const av = parseFloat(item[f('volume_average')] || 0);
          const rv = rvol(item);
          const pv = pvo(item);
          const rvCls = rv === null ? '' : rv >= 1.5 ? ' vol' : rv >= 1 ? ' buy' : '';
          const pvoLine = pv ? `<div class="status-sub">Oscillator (PVO): <strong>${fmtPvo(pv.v)}</strong>${pv.s !== null
            ? ` &nbsp;·&nbsp; signal ${fmtPvo(pv.s)} &nbsp;·&nbsp; <span style="color:${pv.v >= pv.s ? 'var(--buy)' : 'var(--sell)'};font-weight:700">${pv.v >= pv.s ? 'volume expanding' : 'volume contracting'}</span>`
            : ''}</div>` : '';
          return `<div class="mh-section">
          <div class="mh-section-title">Volume${item[f('volume_spike_flag')]==='yes' ? ' <span class="vol-plus-chip">SPIKE</span>' : ''}</div>
          <div class="mh-vol-grid">
            <div class="mg-tile"><div class="mg-label">Today</div><div class="mg-val" title="${isFinite(v) ? Math.round(v).toLocaleString() : ''}">${fmtVol(v)}</div></div>
            <div class="mg-tile" title="Average over the last 25 ${tfMeta().bar}"><div class="mg-label">Avg (25)</div><div class="mg-val" title="${av ? Math.round(av).toLocaleString() : ''}">${fmtVol(av)}</div></div>
            <div class="mg-tile"><div class="mg-label">RVOL</div><div class="mg-val${rvCls}">${rv !== null ? fmtRvol(rv) : '—'}</div></div>
            <div class="mg-tile"><div class="mg-label">PVO</div><div class="mg-val ${pv ? (pv.v >= 0 ? 'buy' : 'sell') : ''}">${pv ? fmtPvo(pv.v) : '—'}</div></div>
          </div>
          <div class="modal-status-card status-neutral">
            ${pvoLine}
            <div class="mh-vol-chart" id="mhVolChart"></div>
            <div class="mh-vol-extra" id="mhVolExtra"></div>
          </div>
        </div>`;})():''}

      </div>

      <!-- ===== NOTES PANEL ===== -->
      <div class="mh-panel mh-panel-hidden" id="mhPanel-notes">
        <div class="mh-section">
          <div class="mh-section-title">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            My Notes
          </div>
          <div class="notes-section">
            <textarea id="noteInput" class="notes-textarea" placeholder="Add trade notes, entry ideas, levels to watch…" maxlength="500">${existingNote}</textarea>
            <div class="notes-footer">
              <span class="notes-save-hint" id="noteSaveHint"></span>
              <span class="notes-char-count" id="noteCharCount">${existingNote.length} / 500</span>
            </div>
          </div>
        </div>
      </div>
    `;
    overlay.classList.add('open');

    // Wire modal tabs
    const mhTabBar = document.getElementById('mhTabs');
    if (mhTabBar) {
      mhTabBar.addEventListener('click', e => {
        const tab = e.target.closest('.mh-tab');
        if (!tab) return;
        const panel = tab.dataset.panel;
        mhTabBar.querySelectorAll('.mh-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        document.querySelectorAll('#instrumentModal .mh-panel').forEach(p => {
          p.classList.toggle('mh-panel-hidden', p.id !== 'mhPanel-' + panel);
        });
      });
    }


    // Wire note textarea auto-save
    const noteInput = document.getElementById('noteInput');
    if (noteInput) {
      noteInput.addEventListener('input', (() => {
        let timer;
        return () => {
          clearTimeout(timer);
          const hint = document.getElementById('noteSaveHint');
          const cc   = document.getElementById('noteCharCount');
          const len  = noteInput.value.length;
          if (cc) cc.textContent = len + ' / 500';
          if (hint) { hint.textContent = 'Saving…'; hint.className = 'notes-save-hint'; }
          timer = setTimeout(() => {
            const text = noteInput.value.trim();
            if (text) instrumentNotes[name] = text;
            else       delete instrumentNotes[name];
            notesMod[name] = Date.now();
            localStorage.setItem(sk('sp-notes'), JSON.stringify(instrumentNotes));
            localStorage.setItem(sk('sp-notes-mod'), JSON.stringify(notesMod));
            // Same unsent-work marker as drawings: an edit made offline is
            // resent on the next start or reconnect until the Worker confirms it.
            try { localStorage.setItem(sk(SYNC_DRAW_DIRTY), '1'); } catch (_) {}
            syncPush();
            scheduleWorkBackup();
            if (hint) { hint.textContent = 'Saved ✓'; hint.className = 'notes-save-hint saved'; }
            setTimeout(() => { if (hint) hint.textContent = ''; }, 1800);
          }, 500);
        };
      })());
    }

    renderModalVolChart(item);
  }

  // Async: fill the modal's Volume section with a daily volume-vs-average
  // chart, an up/down-day volume pressure bar and peak-day stats once
  // history arrives. The modal may close or re-render (TF switch) while
  // fetching, so re-grab the target before injecting.
  async function renderModalVolChart(item) {
    if (!document.getElementById('mhVolChart')) return;
    const hist = await fetchVolHistory(item);
    const target = document.getElementById('mhVolChart');
    if (!target || !hist || openModalName !== item.instrument_name) return;
    const N      = Math.min(60, hist.vols.length);
    const vols   = hist.vols.slice(-N);
    const avgs   = hist.avgs.slice(-N);
    const closes = (hist.closes || []).slice(-N);
    const dates  = (hist.dates  || []).slice(-N);
    const hasDir = closes.some(c => c > 0);
    target.innerHTML = volDetailSvg(vols, avgs, closes, 640, 150) +
      `<div class="mh-vol-legend">${hasDir
        ? '<span style="color:var(--buy)">■</span> up day &nbsp;<span style="color:var(--sell)">■</span> down day &nbsp;·&nbsp; bright = above avg'
        : '<span style="color:var(--volume)">■</span> above avg'} &nbsp;·&nbsp; dashed line = 25-day avg &nbsp;·&nbsp; last ${N} daily bars</div>`;

    const extra = document.getElementById('mhVolExtra');
    if (!extra) return;
    // Where the volume went: share of window volume on up-close vs down-close days
    let upV = 0, dnV = 0;
    if (hasDir) {
      for (let i = 1; i < N; i++) {
        if      (closes[i] > closes[i - 1]) upV += vols[i];
        else if (closes[i] < closes[i - 1]) dnV += vols[i];
      }
    }
    const tot   = upV + dnV;
    const upPct = tot ? Math.round(upV / tot * 100) : null;
    const peakI = vols.indexOf(Math.max(...vols));
    let peakDate = '';
    if (dates[peakI]) {
      const d = new Date(dates[peakI]);
      if (!isNaN(d)) peakDate = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    }
    const aboveN = vols.filter((v, i) => isFinite(avgs[i]) && v > avgs[i]).length;
    extra.innerHTML = (upPct !== null ? `
      <div class="mh-vol-pressure" title="Share of the last ${N} days' total volume traded on up-close vs down-close days">
        <div class="mh-vp-track"><div class="mh-vp-up" style="width:${upPct}%"></div></div>
        <div class="mh-vp-lbls">
          <span style="color:var(--buy)">▲ ${upPct}% of volume on up days</span>
          <span style="color:var(--sell)">${100 - upPct}% on down days ▼</span>
        </div>
      </div>` : '') +
      `<div class="status-sub">Peak: <strong>${fmtVol(vols[peakI])}</strong>${peakDate ? ' on ' + peakDate : ''} &nbsp;·&nbsp; ${aboveN}/${N} days above the 25-day average</div>`;
  }

  // ── Trends Tab — Instrument Card Grid ────────────────────────────────
  function buildTrendsCards() {
    const allData = getActiveData(); // respect AI filter
    const grid = document.getElementById('trendsCardGrid');
    if (!grid) return;
    const search   = (document.getElementById('trendsSearch')?.value || '').toLowerCase();
    const groupSel = document.getElementById('trendsGroupFilter');
    const groupVal = groupSel?.value || 'all';
    const sortVal  = document.getElementById('trendsListSort')?.value || 'run_desc';

    // Populate group filter on first call
    if (groupSel && groupSel.options.length <= 1) {
      [...new Set(allData.map(d => d.group).filter(Boolean))].sort().forEach(g => {
        const opt = document.createElement('option');
        opt.value = g; opt.textContent = g;
        groupSel.appendChild(opt);
      });
    }

    // Build items with pre-computed trend stats
    let items = allData.map(d => {
      const segs       = trendsData[d.instrument_name] || [];
      const currentSeg = segs[0] || null;
      const upSegs     = segs.filter(s => s.direction === 'UPTREND');
      const dnSegs     = segs.filter(s => s.direction === 'DOWNTREND');
      const avgUp      = upSegs.length ? Math.round(upSegs.reduce((a,s) => a+s.days,0) / upSegs.length) : 0;
      const avgDown    = dnSegs.length ? Math.round(dnSegs.reduce((a,s) => a+s.days,0) / dnSegs.length) : 0;
      const totalDays  = segs.reduce((a,s) => a+s.days, 0);
      const upDays     = upSegs.reduce((a,s) => a+s.days, 0);
      const upPct      = totalDays ? Math.round(upDays/totalDays*100) : 50;
      // Trend history is DAILY-only data — the card's direction must come from
      // the same daily segment its run/since/% are read from, NOT the active-TF
      // established_trend (a 4H downtick was painting a red badge on a
      // multi-year daily up-run, and Extended compared the run against the
      // wrong side's average).
      const established = currentSeg ? currentSeg.direction
                        : (d['established_trend'] || d['trend_direction'] || '');
      const runDays    = currentSeg ? currentSeg.days : (parseInt(d['trend_run_days']) || 0);
      const isUp       = established === 'UPTREND';
      const isDown     = established === 'DOWNTREND';
      const avgCurrent = isUp ? avgUp : isDown ? avgDown : 0;
      const pctOfAvg   = avgCurrent ? Math.round(runDays / avgCurrent * 100) : 0;
      const maturity   = pctOfAvg >= 150 ? 'Long-running' : pctOfAvg >= 80 ? 'Mature' : pctOfAvg >= 40 ? 'Developing' : 'Young';
      const move       = currentSeg?.pct_move ?? null;
      // `signal_type` and `signal` are NOT columns — never have been. The
      // payload carries `primary_signal` (today's fire) and `last_signal_type`
      // (the most recent one). Both reads returned undefined on every row, so
      // every Trends card's badge read a muted "No signal" for all 736
      // instruments regardless of what fired. Third instance of the same family
      // as the Market Pulse gauge (v225) and shareCard (v235).
      const signal     = d[f('primary_signal')] || '';
      const close      = parseFloat(d[f('close')]) || null;
      const volSpike   = d[f('volume_spike_flag')] === 'yes';
      // Last 8 segments for the history strip (segs is newest-first; reverse for L→R display)
      const histSegs   = segs.slice(0, 8).reverse();
      return { name: d.instrument_name, group: d.group||'', established, runDays,
               avgCurrent, pctOfAvg, maturity, upPct, currentSeg, move, hasData: segs.length > 0,
               signal, close, volSpike, histSegs,
               // The raw row, so the card can call the SHARED helpers
               // (verdictChipHtml et al) instead of growing its own second
               // spelling of facts the other two cards already render.
               raw: d };
    });

    // Filter
    if (search) {
      const matched = new Set(allData.filter(d => matchesSearch(d, search)).map(d => d.instrument_name));
      items = items.filter(d => matched.has(d.name));
    }
    if (groupVal !== 'all') items = items.filter(d => d.group === groupVal);

    // Sort
    if      (sortVal === 'run_desc')   items.sort((a,b) => b.runDays - a.runDays);
    else if (sortVal === 'run_asc')    items.sort((a,b) => a.runDays - b.runDays);
    else if (sortVal === 'up_age_desc') items.sort((a,b) => {
      const aD = a.established==='UPTREND' ? a.runDays : -1;
      const bD = b.established==='UPTREND' ? b.runDays : -1;
      return bD - aD;
    });
    else if (sortVal === 'up_age_asc') items.sort((a,b) => {
      const aD = a.established==='UPTREND' ? a.runDays : Infinity;
      const bD = b.established==='UPTREND' ? b.runDays : Infinity;
      return aD - bD;
    });
    else if (sortVal === 'dn_age_desc') items.sort((a,b) => {
      const aD = a.established==='DOWNTREND' ? a.runDays : -1;
      const bD = b.established==='DOWNTREND' ? b.runDays : -1;
      return bD - aD;
    });
    else if (sortVal === 'dn_age_asc') items.sort((a,b) => {
      const aD = a.established==='DOWNTREND' ? a.runDays : Infinity;
      const bD = b.established==='DOWNTREND' ? b.runDays : Infinity;
      return aD - bD;
    });
    else if (sortVal === 'up_first')   items.sort((a,b) => (b.established==='UPTREND')-(a.established==='UPTREND'));
    else if (sortVal === 'down_first') items.sort((a,b) => (b.established==='DOWNTREND')-(a.established==='DOWNTREND'));
    else if (sortVal === 'alpha')      items.sort((a,b) => a.name.localeCompare(b.name));

    grid.innerHTML = items.map((d, idx) => {
      const isUp   = d.established === 'UPTREND';
      const isDown = d.established === 'DOWNTREND';
      const color       = isUp ? 'var(--buy)' : isDown ? 'var(--sell)' : 'var(--neutral)';
      const badgeCls    = isUp ? 'tc-badge-up' : isDown ? 'tc-badge-down' : 'tc-badge-neutral';
      const badgeTxt    = isUp ? '↑ Uptrend' : isDown ? '↓ Downtrend' : 'Neutral';
      const matColor    = d.pctOfAvg >= 150 ? 'var(--sell)' : d.pctOfAvg >= 80 ? 'var(--watch)' : 'var(--buy)';
      const matIcon     = d.pctOfAvg >= 150 ? '◆' : d.pctOfAvg >= 80 ? '◑' : '●';
      const since       = d.currentSeg ? `since ${d.currentSeg.start}` : '';
      const moveStr     = d.move !== null ? `<span class="tc-move" style="color:${d.move>=0?'var(--buy)':'var(--sell)'}">${d.move>=0?'+':''}${d.move}%</span>` : '';
      // No red pulse: trends this long ended within 60 bars 16-17.5% of the time,
      // young ones 36-39% (measured 2026-09-11). Length is not exhaustion.
      const extAttr     = '';
      const delay       = `animation-delay:${(idx * 0.022).toFixed(3)}s`;
      const matFill     = d.avgCurrent ? Math.min(d.pctOfAvg, 150) / 1.5 : 0; // 0–100% of bar

      // Signal badge
      // Direction from the CODE (B1..B4 / S1..S4), matching publish.py and
      // server.py's buy_mask — not from prose. The old test looked for the
      // words 'buy'/'sell'/'watch' inside a value that is a code, so it could
      // never have matched even once d.signal was populated. There is no
      // 'watch' code (watch_flag is a dead column), so that branch is gone.
      const sig = d.signal || '';
      const isBuy  = sig.startsWith('B');
      const isSell = sig.startsWith('S');
      const sigColor = isBuy ? 'var(--buy)' : isSell ? 'var(--sell)' : 'var(--text-muted)';
      const sigLabel = isBuy ? `▲ Buy · ${sigName(sig)}` : isSell ? `▼ Sell · ${sigName(sig)}` : 'No signal';
      const priceStr = d.close ? `<span class="tc-price">${d.close < 10 ? d.close.toFixed(3) : d.close < 1000 ? d.close.toFixed(2) : d.close.toFixed(0)}</span>` : '';
      const volDot   = d.volSpike ? `<span class="tc-vol-dot" title="Volume spike">VOL</span>` : '';

      // Mini history strip + year axis + caption (strip spans today − histTotal → today)
      const histTotal = d.histSegs.reduce((a,s) => a+s.days, 0);
      let histHtml = '';
      if (d.histSegs.length >= 2 && histTotal > 0) {
        const segsHtml = d.histSegs.map(s => {
          const hc = s.direction === 'UPTREND' ? 'var(--buy)' : 'var(--sell)';
          return `<div class="tc-hist-seg" style="flex:${s.days};background:${hc}" title="${s.direction === 'UPTREND' ? '↑' : '↓'} ${s.days}d"></div>`;
        }).join('');
        const MS_D = 86400000;
        const hEnd = Date.now();
        const hStart = hEnd - histTotal * MS_D;
        let ticks = '';
        for (let y = new Date(hStart).getFullYear() + 1; y <= new Date(hEnd).getFullYear(); y++) {
          const p = (new Date(y, 0, 1).getTime() - hStart) / (histTotal * MS_D) * 100;
          if (p < 4 || p > 96) continue;
          ticks += `<span class="tc-hist-year" style="left:${p.toFixed(1)}%">${histTotal > 2200 ? '’' + String(y).slice(2) : y}</span>`;
        }
        const axis = ticks
          ? `<div class="tc-hist-axis">${ticks}</div>`
          : `<div class="tc-hist-axis"><span class="tc-hist-year" style="left:0;transform:none">${new Date(hStart).toISOString().slice(0, 7)}</span><span class="tc-hist-year" style="left:auto;right:0;transform:none">now</span></div>`;
        const spanStr = histTotal >= 330
          ? (histTotal / 365.25).toFixed(1).replace(/\.0$/, '') + 'y'
          : Math.max(1, Math.round(histTotal / 30.4)) + 'mo';
        const capTxt = d.hasData
          ? `<span style="color:${d.upPct >= 50 ? 'var(--buy)' : 'var(--sell)'};font-weight:600">${d.upPct}%</span> of the last ${spanStr} in uptrend`
          : '';
        const matChip = d.avgCurrent
          ? `<span class="tc-mat-chip" style="color:${matColor};border-color:${matColor}">${matIcon} ${d.maturity} — ${(d.pctOfAvg / 100).toFixed(1)}× the ${d.avgCurrent}d avg</span>`
          : '';
        histHtml = `<div class="tc-hist-strip">${segsHtml}</div>${axis}${(capTxt || matChip) ? `<div class="tc-hist-cap">${capTxt}${capTxt && matChip ? ' · ' : ''}${matChip}</div>` : ''}`;
      }

      const _aiTrend = isAI(d.name);

      return `<div class="trend-card${_aiTrend ? ' ai-card' : ''}" data-name="${escText(d.name)}"${extAttr} style="--tc:${color};${delay}">
        <div class="tc-header">
          <div class="tc-name-wrap">
            <span class="tc-name">${escText(d.name)}</span>
            ${_aiTrend ? '<span class="ai-chip-mini">AI</span>' : ''}
            <span class="tc-group">${escText(d.group)}</span>
          </div>
          <span class="tc-badge ${badgeCls}">${badgeTxt}</span>
        </div>
        <div class="tc-body">
          <div class="tc-days" style="color:${color}">${d.runDays || '—'}<span class="tc-days-unit">d</span></div>
          <div class="tc-since">${since}</div>
          ${moveStr}
        </div>
        ${(() => { const ts = d.raw ? trendSentence(d.raw) : null; return ts && ts.now ? `<div class="tc-now${ts.against ? ' tc-now-against' : ''}">Now: ${ts.now}</div>` : ''; })()}
        <div class="tc-signal-row">
          <span class="tc-sig-label" style="color:${sigColor}">${sigLabel}</span>
          <div style="display:flex;align-items:center;gap:5px">${volDot}${priceStr}</div>
        </div>
        ${d.raw ? `<div class="tc-verdict-row">${verdictChipHtml(d.raw)}</div>` : ''}
        ${!histHtml && d.avgCurrent ? `<div class="tc-meta-row">
          <span class="tc-mat" style="color:${matColor}">${matIcon} ${d.maturity}</span>
          <span class="tc-avg">avg ${d.avgCurrent}d &middot; <span style="color:${matColor}">${d.pctOfAvg}%</span></span>
        </div>
        <div class="tc-mat-bar"><div class="tc-mat-fill" style="width:${matFill.toFixed(1)}%"></div></div>` : ''}
        ${histHtml}
      </div>`;
    }).join('');

    // Click → show detail
    grid.querySelectorAll('.trend-card').forEach(card => {
      card.addEventListener('click', () => {
        grid.style.display = 'none';
        const panel = document.getElementById('trendsDetailPanel');
        panel.style.display = 'block';
        panel.scrollTop = 0;
        renderTrendDetail(card.dataset.name);
      });
    });
  }

  function renderTrendDetail(name) {
    const main = document.getElementById('trendsDetailPanel');
    const segments = trendsData[name] || [];
    const item = allData.find(d => d.instrument_name === name);

    const backBtn = `<button class="trends-back-btn" id="trendsBackBtn">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
      All instruments
    </button>`;

    const goBack = () => {
      document.getElementById('trendsDetailPanel').style.display = 'none';
      document.getElementById('trendsCardGrid').style.display = 'grid';
    };

    if (!segments.length) {
      main.innerHTML = backBtn + `<div class="trends-empty-state"><p>No trend history available for ${escText(name)}</p></div>`;
      document.getElementById('trendsBackBtn').addEventListener('click', () => {
        goBack();
      });
      return;
    }

    const established = item ? (item[f('established_trend')] || item[f('trend_direction')] || 'NEUTRAL') : 'NEUTRAL';
    const estCls = established === 'UPTREND' ? 'up' : established === 'DOWNTREND' ? 'down' : 'neutral';
    const estColor = established === 'UPTREND' ? 'var(--buy)' : established === 'DOWNTREND' ? 'var(--sell)' : 'var(--neutral)';

    // Core stats
    const upTrends   = segments.filter(s => s.direction === 'UPTREND');
    const downTrends = segments.filter(s => s.direction === 'DOWNTREND');
    const longestUp   = upTrends.length   ? Math.max(...upTrends.map(s => s.days))   : 0;
    const longestDown = downTrends.length ? Math.max(...downTrends.map(s => s.days)) : 0;
    const avgUp   = upTrends.length   ? Math.round(upTrends.reduce((a, s)   => a + s.days, 0) / upTrends.length)   : 0;
    const avgDown = downTrends.length ? Math.round(downTrends.reduce((a, s) => a + s.days, 0) / downTrends.length) : 0;
    const maxDays = Math.max(...segments.map(s => s.days), 1);

    // Trend ratio (% of total days in uptrend)
    const totalDays = segments.reduce((a, s) => a + s.days, 0);
    const upDays    = upTrends.reduce((a, s) => a + s.days, 0);
    const upPct     = totalDays ? Math.round(upDays / totalDays * 100) : 0;
    const downPct   = 100 - upPct;

    // Current trend context
    const currentSeg = segments[0];
    const isCurrentUp = currentSeg.direction === 'UPTREND';
    const avgCurrent  = isCurrentUp ? avgUp : avgDown;
    const longestCurrent = isCurrentUp ? longestUp : longestDown;
    const pctOfAvg = avgCurrent ? Math.round(currentSeg.days / avgCurrent * 100) : 0;
    const maturity = pctOfAvg >= 150 ? 'Long-running' : pctOfAvg >= 80 ? 'Mature' : pctOfAvg >= 40 ? 'Developing' : 'Young';
    const maturityColor = pctOfAvg >= 150 ? 'var(--text-secondary)' : pctOfAvg >= 80 ? 'var(--watch)' : 'var(--buy)';
    const maturityIcon = pctOfAvg >= 150 ? '◆' : pctOfAvg >= 80 ? '◑' : '●';
    const currentPct = currentSeg.pct_move != null ? currentSeg.pct_move : null;

    main.innerHTML = `
      ${backBtn}

      <div class="trend-detail-header">
        <div class="trend-detail-name">${escText(name)}</div>
        <div class="trend-detail-meta">
          <span class="est-trend ${estCls}">${established === 'UPTREND' ? 'Uptrend' : established === 'DOWNTREND' ? 'Downtrend' : 'Neutral'}</span>
          <span>${escText(item ? [item.group, item.sector].filter(Boolean).join(' · ') : '')}</span>
        </div>
      </div>

      <!-- Current Trend Context -->
      <div class="trend-context-card" style="border-color:${estColor}20;background:${estColor}08">
        <div class="ctx-main">
          <div class="ctx-label">Current Trend</div>
          <div class="ctx-days" style="color:${estColor}">${currentSeg.days} days</div>
          <div class="ctx-since">${currentSeg.direction === 'UPTREND' ? '↑ Uptrend' : '↓ Downtrend'} since ${currentSeg.start}</div>
          ${currentPct !== null ? `<div class="ctx-move" style="color:${currentPct >= 0 ? 'var(--buy)' : 'var(--sell)'}">${currentPct >= 0 ? '+' : ''}${currentPct}% move</div>` : ''}
        </div>
        <div class="ctx-compare">
          <div class="ctx-compare-row"><span class="ctx-cmp-label">Historical avg</span><span class="ctx-cmp-val">${avgCurrent}d</span></div>
          <div class="ctx-compare-row"><span class="ctx-cmp-label">Longest ever</span><span class="ctx-cmp-val">${longestCurrent}d</span></div>
          <div class="ctx-compare-row"><span class="ctx-cmp-label">vs average</span><span class="ctx-cmp-val">${pctOfAvg}%</span></div>
          <div class="ctx-maturity" style="color:${maturityColor}">${maturityIcon} ${maturity}</div>
        </div>
      </div>

      <!-- Trend Ratio Bar -->
      <div class="trend-ratio-wrap">
        <div class="trend-ratio-labels">
          <span style="color:var(--buy)">↑ Uptrend ${upPct}%</span>
          <span style="color:var(--text-muted);font-size:.7rem">${totalDays} total days tracked</span>
          <span style="color:var(--sell)">↓ Downtrend ${downPct}%</span>
        </div>
        <div class="trend-ratio-bar">
          <div class="trb-up" style="width:${upPct}%"></div>
          <div class="trb-down" style="width:${downPct}%"></div>
        </div>
      </div>

      <!-- Stats Grid -->
      <div class="trend-stats">
        <div class="trend-stat-card">
          <div class="stat-value" style="color:var(--buy)">${longestUp}d</div>
          <div class="stat-label">Longest Up</div>
        </div>
        <div class="trend-stat-card">
          <div class="stat-value" style="color:var(--sell)">${longestDown}d</div>
          <div class="stat-label">Longest Down</div>
        </div>
        <div class="trend-stat-card">
          <div class="stat-value" style="color:var(--buy)">${avgUp}d</div>
          <div class="stat-label">Avg Up</div>
        </div>
        <div class="trend-stat-card">
          <div class="stat-value" style="color:var(--sell)">${avgDown}d</div>
          <div class="stat-label">Avg Down</div>
        </div>
        <div class="trend-stat-card">
          <div class="stat-value">${upTrends.length}</div>
          <div class="stat-label">Up Count</div>
        </div>
        <div class="trend-stat-card">
          <div class="stat-value">${downTrends.length}</div>
          <div class="stat-label">Down Count</div>
        </div>
      </div>

      <!-- Timeline -->
      <h4 class="trend-section-title">Trend Timeline</h4>
      <div class="trend-timeline">
        ${segments.map((seg, i) => {
          const isUp = seg.direction === 'UPTREND';
          const cls = isUp ? 'seg-up' : 'seg-down';
          const isCurrent = i === 0;
          const barPct = Math.round((seg.days / maxDays) * 100);
          const pct = seg.pct_move != null ? seg.pct_move : null;
          const pctColor = isUp ? 'var(--buy)' : 'var(--sell)';
          return `<div class="trend-segment ${cls}${isCurrent ? ' seg-current' : ''}">
            <div class="trend-seg-top">
              <div class="trend-seg-left">
                <span class="trend-seg-dir">${isUp ? '↑ Uptrend' : '↓ Downtrend'}${isCurrent ? '<span class="seg-current-badge">current</span>' : ''}</span>
                <span class="trend-seg-dates">${seg.start} → ${seg.end}</span>
              </div>
              <div class="trend-seg-right">
                ${pct !== null ? `<span class="trend-seg-pct" style="color:${pctColor}">${pct >= 0 ? '+' : ''}${pct}%</span>` : ''}
                <span class="trend-seg-days-val">${seg.days}d</span>
              </div>
            </div>
            <div class="trend-seg-bar"><div class="trend-seg-bar-fill" style="width:${barPct}%;background:${isUp ? 'var(--buy)' : 'var(--sell)'}"></div></div>
          </div>`;
        }).join('')}
      </div>
    `;

    // Wire back button (rendered fresh in innerHTML)
    document.getElementById('trendsBackBtn').addEventListener('click', goBack);
  }

  document.getElementById('trendsSearch').addEventListener('input', debounce(() => buildTrendsCards(), 150));
  document.getElementById('trendsGroupFilter').addEventListener('change', () => buildTrendsCards());
  document.getElementById('trendsListSort').addEventListener('change', () => buildTrendsCards());

  // ── Public API ───────────────────────────────────────────────────────
  // ── Share card ────────────────────────────────────────────────────────
  const { ICON_BACK } = window.SwingPulseModules.drawingIcons;

  // Colours a drawing can take (2026-09-15). All chosen to read on the WHITE
  // plot ground; the first is the default ink every drawing had before colour
  // existed. A stored colour not on this list is ignored rather than injected
  // into markup — the value arrives through sync.
  //
  // TOY COLOURS (2026-09-24, user: "the actual tools to look like toys — the
  // channel, the percentage line etc"). A drawing with no colour of its own
  // takes its TOOL's toy colour — the same as its button in the Draw bar —
  // instead of black ink. The palette leads with those six; the older colours
  // stay valid so drawings coloured before today keep theirs.
  //
  // DEFAULT IS BLACK again (user, same day: "the default colour is black not
  // pink"). The toy colours stay in the palette, after black.
  const DRAW_COLORS = ['#14140f', '#3b82f6', '#22c55e', '#f97316', '#a855f7', '#ec4899', '#f59e0b', '#ef4444'];
  // ANY colour since 2026-09-27 (user: "an option to add and adjust color and
  // the intensity of the drawing tools"): the palette stays as quick picks and a
  // colour wheel sets any #rrggbb. Checked by shape, since it lands in markup.
  const DRAW_HEX = /^#[0-9a-f]{6}$/i;
  // LINES ARE ALWAYS BLACK (user, 2026-09-27). Colour lives in a shape's
  // BACKGROUND now (DRAW_FILLABLE below); a colour stored on an older drawing is
  // kept in the data but no longer drawn.
  const drawColor = d => DRAW_COLORS[0];
  // Intensity: the drawing's opacity, 10–100%. Missing = full strength.
  // BACKGROUND of a shape (user, 2026-09-27: "for the tools it's not the lines
  // but the background of the channel"): channels, circles, triangles and the
  // 10-line ladder can be filled — on/off, a colour, an intensity. The lines
  // keep their own colour.
  const DRAW_FILLABLE = new Set(['channel', 'circle', 'triangle', 'ladder']);
  const DRAW_FILL_STEPS = [[10, 'Faint'], [20, 'Light'], [35, 'Medium'], [50, 'Strong']];   // capped at 50%: the price must still show through
  const drawFillColor = d => (d && DRAW_HEX.test(d.fill || '')) ? d.fill : drawColor(d);
  // A SLIDER since 2026-09-30 (user: "this must be adjustable instead of
  // these buttons"): any whole % from FILL_MIN to FILL_MAX. The old steps are
  // all inside the range, so saved backgrounds keep their strength.
  const FILL_MIN = 5, FILL_MAX = 50;
  const drawFillA = d => (d && Number.isFinite(d.fillA) && d.fillA >= FILL_MIN && d.fillA <= FILL_MAX) ? Math.round(d.fillA) : 20;
  // The fill's inline style, or '' when the shape has no background.
  const drawFillStyle = d => (d && d.fillOn && DRAW_FILLABLE.has(d.kind))
    ? `style="fill:${drawFillColor(d)};fill-opacity:${drawFillA(d) / 100}"` : '';
  // Line intensity is retired with line colour: lines draw full-strength black.
  const drawAlpha = d => 100;

  const DRAW_BOLDABLE = new Set(['entry', 'hline', 'vline', 'circle', 'triangle']);
  const drawingToolbar = window.SwingPulseModules.drawingToolbar.create({
    activeChannel, channelsFor, chKey, drawCanStep, DRAW_FILLABLE, drawFillColor, drawFillA, DRAW_COLORS, FILL_MIN, FILL_MAX, DRAW_BOLDABLE, ladderStack: (d, dir) => ladderStack(d, dir),
    getTimeframe: () => timeframe, getEditing: () => reel.editing, zeroShown: name => reelZeroShown(name),
    chartTfs: () => tabTfs('charts'), drawShownTfs, posPropsHtml: (d, name) => posPropsHtml(d, name),
    ladderToolOn: () => timeframe === LADDER_DRAW_TF,
    canApplyChannels: () => canApplyChannels(),
  });
  const drawToolsCollapsed = drawingToolbar.collapsed, drawAddOpen = drawingToolbar.addOpen;
  function reelZeroShown(name) { const lk = reel.lockY.get(name); return !!(lk && lk._zero); }
  function reelToolbarHtml(name, edit) { return drawingToolbar.html(name, edit); }
  function reelSyncToolbar(root, name) { drawingToolbar.sync(root, name); }
  function reelPropsHtml(name) { return drawingToolbar.propsHtml(name); }
  function drawCanStep(name, dir) {
    const st = (dir < 0 ? drawUndo : drawRedo).get(chKey(name, timeframe));
    return !!(st && st.length);
  }



  // Bookmark — "save this view". Filled (CSS .on) when the chart has one.
  const VIEW_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;
  const SHARE_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>`;


  function shareCard(name) {
    const item = allData.find(d => d.instrument_name === name);
    if (!item) return;

    const fn      = instName(name);
    const title   = fn ? `${name} · ${fn}` : name;
    const price   = formatPrice(item[f('close')]);
    const roc     = parseFloat(item[f('roc')]);
    const rocStr  = !isNaN(roc) ? (roc >= 0 ? '+' : '') + roc.toFixed(1) + '%' : '';
    const trend   = effectiveTrend(item);
    const run     = parseInt(item[f('trend_run_days')]);
    const sig     = item[f('primary_signal')] || '';
    const volSpk  = item[f('volume_spike_flag')] === 'yes';

    const trendEmoji = trend === 'UPTREND' ? '📈' : trend === 'DOWNTREND' ? '📉' : '➡️';
    // Direction comes from the SIGNAL CODE, not from prose. This used to test
    // conf.toLowerCase().includes('buy'), but confirmation_status reads
    // "Uptrend — above all MAs" / "Trend breakout — B1: ..." and contains
    // neither 'buy' nor 'sell' in any of its 18 phrasings — so dirLabel was
    // always '', the `if (sig && dirLabel)` line below could never fire, and a
    // shared card silently lost its direction + code line AND printed the
    // trend line twice (once from the else-branch, once from `if (sig &&
    // trend)`). Same bug v225 fixed in computeSummary(); this was its second
    // call site and it was missed. Prefix test matches publish.py/server.py's
    // buy_mask = primary_signal.startswith('B') exactly — one definition.
    const dirLabel   = sig.startsWith('B') ? '🟢 Buy' : sig.startsWith('S') ? '🟠 Warning' : '';

    let lines = [];
    lines.push(`⚡ *${title}*`);
    lines.push('───────────────');

    if (sig && dirLabel) lines.push(`${dirLabel} · ${sigName(sig)}`);
    else if (trend) lines.push(`${trendEmoji} ${trend.charAt(0) + trend.slice(1).toLowerCase()}${!isNaN(run) && run > 0 ? ` · ${barsLabel(run)} run` : ''}`);

    lines.push(`💰 ${price}${rocStr ? '  ' + rocStr + ' (5d)' : ''}`);

    if (sig && trend) lines.push(`${trendEmoji} ${trend.charAt(0) + trend.slice(1).toLowerCase()}${!isNaN(run) && run > 0 ? ` · ${barsLabel(run)} run` : ''}`);
    if (volSpk) lines.push(`📊 Volume Spike`);

    lines.push('───────────────');
    lines.push(`\nvia SwingPulse`);

    if (navigator.share) {
      navigator.share({
        title: `SwingPulse · ${title}`,
        text: lines.join('\n'),
      }).catch(() => {});
    }
  }

  // ── Delegated event handling (replaces inline onclick=) ────────────────
  // Elements use data-act="methodName" [data-arg="value"] [data-stop="1"]
  function runAct(el, e) {
    const act = el.dataset.act;
    const fn  = window.SP && window.SP[act];
    if (typeof fn !== 'function') return;
    if (el.dataset.stop === '1') e.stopPropagation();
    if ('arg' in el.dataset) fn(el.dataset.arg, el);
    else fn(el);
  }

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (el) runAct(el, e);
  });

  // Anything given role="button" and a tabindex takes keyboard focus and is
  // announced as a button, so it has to behave like one — Enter and Space. The
  // event banner and the calendar's day rows were focusable and dead: an
  // affordance nobody can use is the same problem as one nobody can find.
  // Real <button> elements are skipped; the browser already synthesises a click.
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    const el = e.target.closest && e.target.closest('[data-act]');
    if (!el || el.tagName === 'BUTTON' || el.tagName === 'A') return;
    if (el.getAttribute('role') !== 'button') return;
    e.preventDefault();
    runAct(el, e);
  });

  async function togglePush() {
    if (isPushEnabled()) {
      await unsubscribeFromPush();
    } else {
      const ok = await subscribeToPush();
      if (!ok) alert('Could not enable notifications. Make sure you allowed permission.');
    }
  }

  // Name -> its row in allData. Built once per data load; the alternative is a
  // scan of allData (798 rows) per lookup.
  let _instrumentsByName = null;
  function instrumentByName(name) {
    if (!_instrumentsByName) {
      _instrumentsByName = {};
      allData.forEach(d => { _instrumentsByName[d.instrument_name] = d; });
    }
    return _instrumentsByName[name] || null;
  }
  // Derived from allData, so any load that replaces it has to drop the index.
  function resetInstrumentIndex() { _instrumentsByName = null; }

  // ── Notifications popup (bell) ───────────────────────────────────────
  // Today's notifications = every instrument with an active daily signal.
  function notifItems() {
    return allData
      .filter(d => d.primary_signal)
      .sort((a, b) => sigPriority(a.primary_signal) - sigPriority(b.primary_signal));
  }

  function updateNotifBell() {
    const btn = document.getElementById('pushToggleBtn');
    if (!btn) return;
    // Gold badge = signals fired today.
    const sigs = notifItems().length;
    tabNotifsRender();
    btn.classList.toggle('has-signals', sigs > 0);
    btn.setAttribute('aria-label', `Alerts — ${sigs} fired today`);
    // The count shows on the menu row and, so it is seen with the menu
    // closed, on the account button's initial.
    const row = document.getElementById('userMenuAlerts');
    if (row) { row.hidden = !sigs; row.textContent = sigs || ''; }
    const chip = document.getElementById('userMenuBtn');
    if (chip) { if (sigs > 0) chip.dataset.count = sigs > 99 ? '99+' : sigs; else delete chip.dataset.count; }
  }

  function renderNotifPanel() {
    const list = document.getElementById('notifPopupList');
    if (!list) return;
    const items = notifItems();
    // This panel is daily whichever timeframe the app is on — push works off
    // the daily fire, so the two match on purpose (CLAUDE.md Important Rule 1).
    // It said so nowhere, though: flipping to 4H changed every count on screen
    // except this one, silently. The Trends tab already handles the same
    // situation by naming it, so this does too.
    const tfNote = timeframe === 'D'
      ? ''
      : '<div class="notif-tf-note">Daily · signal alerts are daily-only</div>';
    if (!items.length) {
      list.innerHTML = tfNote + '<div class="notif-empty">No signals fired today</div>';
      return;
    }
    list.innerHTML = tfNote + items.map(item => {
      const sig  = item.primary_signal;
      const buy  = sig.startsWith('B');
      const vol  = item.volume_spike_flag === 'yes';
      return `<div class="notif-item" data-act="openModal" data-arg="${escText(item.instrument_name)}">
        <span class="notif-sig ${buy ? 'notif-buy' : 'notif-sell'}">${sigStack(sig)}</span>
        <div class="notif-body">
          <span class="notif-name">${escText(item.instrument_name)}${vol ? ' <span class="notif-vol">VOL</span>' : ''}</span>
          <span class="notif-detail">${escText(item.confirmation_status || '')}</span>
        </div>
        <span class="notif-group">${escText(item.group || '')}</span>
      </div>`;
    }).join('');
  }

  function toggleNotifPanel() {
    const popup = document.getElementById('notifPopup');
    if (!popup) return;
    const open = popup.style.display !== 'none';
    if (open) { popup.style.display = 'none'; return; }
    renderNotifPanel();
    // Refresh the push row only — rewriting the bell's innerHTML here would
    // detach the clicked SVG and break the outside-click guard below.
    const pt = document.getElementById('notifPushToggle');
    if (pt) {
      const on = isPushEnabled();
      pt.textContent = on ? 'Push: on' : 'Push: off';
      pt.classList.toggle('push-on', on);
    }
    popup.style.display = '';
  }

  // Close popup on outside click or when a notification opens its modal
  document.addEventListener('click', e => {
    const popup = document.getElementById('notifPopup');
    if (!popup || popup.style.display === 'none') return;
    // A handler that ran first may have re-rendered (detached) the clicked
    // node; closest('#notifPopup') is then null and would read as an outside
    // click. If the target is gone from the document, the click was ours.
    if (!e.target.isConnected) return;
    if (e.target.closest('.notif-item')) { popup.style.display = 'none'; return; }
    if (!e.target.closest('#notifPopup') && !e.target.closest('#pushToggleBtn')) {
      popup.style.display = 'none';
    }
  });

  // Initial UI state for push button (after SW registers)
  setTimeout(updatePushBadgeUI, 500);

  // Where a tapped notification lands: the instrument's card. Retried once
  // because a cold start reaches this before allData exists.
  function openFromNotification(ticker) {
    const go = () => {
      if (ticker && allData.some(d => d.instrument_name === ticker)) { openModal(ticker); return true; }
      return false;
    };
    if (!go()) setTimeout(go, 2500);
  }

  // Cold start from a notification tap: the SW could not post to a client that
  // did not exist yet, so it put the target in the URL instead. Consumed once
  // and stripped, so a reload does not reopen it.
  (function landFromQuery() {
    const q = new URLSearchParams(window.location.search);
    const open = q.get('open');
    // Chart deep link (2026-09-26): ?chart=US100&tf=15m&at=2026-09-16T14:45
    // opens that chart on its normal view (see openChartAt).
    const chart = q.get('chart');
    if (CHART_WIN) { chartWinLand(chart, q.get('tf') || ''); return; }
    if (chart) {
      history.replaceState({}, '', window.location.pathname);
      openChartAt(chart, q.get('tf') || '', q.get('at') || '');
      return;
    }
    if (!open) return;
    history.replaceState({}, '', window.location.pathname);
    setTimeout(() => openFromNotification(open), 1200);
  })();

  // Open `name` on the Charts tab at timeframe `tf`, on the chart's NORMAL
  // view: its opening frame, time divisions and drawings, as the Charts tab
  // shows it. `at` (a UTC time, "YYYY-MM-DDTHH:MM" or a date) only picks the
  // timeframe: when the intraday chart does not reach back that far, Daily.
  // Until 2026-10-27 the window was centred on `at` with an amber line on it;
  // user: "remove it and bring up the actual chart" — centring a recent alert
  // pushed the window past the opening frame, where no divisions are drawn.
  // listSet ({label, names}): the charts a swipe moves through. Alerts passes
  // its filtered list (user, 2026-12-18: "the chart flows according to the
  // filter always"); without one it is a lone chart.
  async function openChartAt(name, tf, at, listSet) {
    for (let i = 0; i < 40 && !allData.length; i++) await new Promise(r => setTimeout(r, 250));
    if (!allData.some(d => d.instrument_name === name)) return;
    const t = String(at || '').replace('T', ' ');
    // Decided before the chart screen opens, so it opens once, on this chart.
    let want = isTf(tf) && tabTfs('charts').includes(tf) ? tf : tfPrefs.charts;
    const ts = reelParseTs(t);
    if (want !== 'D' && isFinite(ts)) {
      const data = await reelLoadChunk(name, want);
      const b = data && data[name];
      const t0 = b && b.t.length ? reelParseTs(b.t[0]) : NaN;
      if (!b || !(ts >= t0)) want = 'D';
    }
    if (currentTab !== 'charts') {
      tfPrefs.charts = want;
      if (!CHART_WIN) try { localStorage.setItem('swingpulse-chart-tf', want); } catch (_) {}
      navigateToTab('charts');
    }
    if (want !== timeframe) setTimeframe(want, name);
    reel.pan.delete(name); reel.back.delete(name);
    reel.lockY.delete(name);
    reel.tzoom.delete(name);
    openChartFor(name, listSet);
  }

  window.SP = { openModal, wlPick, navigateToTab, shareCard, showUserPicker, hideUserPicker, openTrackRecord, closeTrackAndOpen, togglePush, toggleNotifPanel,
                showSimilarCharts, clearSimilarCharts, openChartFor, openChartAt, setTimeframe };

  // ── Init ─────────────────────────────────────────────────────────────
  // Wire legend filters once (static HTML elements — no re-registration on timeframe change)
  document.querySelectorAll('.legend-item[data-legend-filter]').forEach(el => {
    el.addEventListener('click', () => {
      const val = el.dataset.legendFilter;
      activeHmLegendFilter = activeHmLegendFilter === val ? '' : val;
    });
  });


  registerSW();
  updateSyncBadge();
  if (!syncUser) showUserPicker();
  // Initial load — pull watchlist sync after data is ready
  loadAll().then(async () => {
    // Back to where you were before anything else re-renders (see resumePlace).
    try { await resumePlace(); } catch (e) { reportFailure('reopening where you left off', e); }
    finally { resumeApplied = true; }
    let pulled = true;
    if (syncUser) { const pull = syncPull(); syncCatchUpDrawings(); pulled = (await pull) !== false; }
    // After the pull, never on a copy that may be out of date (see the function).
    if (pulled) for (const [what, fn] of [['ladder cleanup', ladderCleanupOnce], ['ladder 4H cleanup', ladderNo4hOnce], ['ladder thickness', ladderThickOnce], ['ladder dashes', ladderDashOnce], ['Monthly ladders on 1H', ladderMonthly1hOnce], ['old Monthly ladders', ladderOldMonthlyDeleteOnce], ['Monthly ladders on every timeframe', ladderMonthlyAllOnce], ['Yearly ladders linked', ladderYearlyLinkOnce], ['Yearly ladders on every timeframe', ladderYearlyAllOnce], ['Yearly ladders on 3H', ladderYearly3hOnce], ['Yearly ladders on 15m', ladderYearly15mOnce], ['Yearly ladders on 1m and 2m', ladderYearlyShortOnce], ['overlay on 2m', ovTwoMinuteOnce], ['Monthly and Daily ladders deleted', ladderMonthlyDailyDeleteOnce], ['ladders below zero', ladderBelowZeroOnce], ['AI list from the AI group', wlAiCopyOnce], ['Forex list from the Forex class', wlForexCopyOnce]]) {
      try { fn(); } catch (e) { reportFailure(what, e); }
    }
  });

  // ── Auto-refresh every 30 minutes (matches weekday publication) ────────
  // Silently re-fetches all data in the background; if the page is hidden
  // we skip and let the next visibilitychange trigger a reload instead.
  const AUTO_REFRESH_MS = 30 * 60 * 1000;
  setInterval(async () => {
    if (document.visibilityState === 'hidden') return; // skip while backgrounded
    await loadAll(); if (syncUser) await syncPull();
  }, AUTO_REFRESH_MS);

  // ── Self-update: reload when a newer build has been deployed ───────────
  // An installed PWA keeps the page in memory and never refetches the HTML on
  // reopen, so it runs stale code until force-killed. We poll a tiny
  // version.json (stamped fresh on every UI deploy) and hard-reload when the
  // deployed build id differs from the one baked into the running page.
  const RUNNING_BUILD = (window.__BUILD_ID__ || '').trim();
  let _updateChecking = false;
  let _lastUpdateCheck = 0;
  async function checkForAppUpdate() {
    // Skip in local dev (placeholder never replaced) or if build is unknown
    if (!RUNNING_BUILD || RUNNING_BUILD.indexOf('__BUILDSTAMP__') !== -1) return;
    if (_updateChecking) return;
    if (Date.now() - _lastUpdateCheck < 30000) return; // throttle to 30s
    _updateChecking = true;
    _lastUpdateCheck = Date.now();
    try {
      const res = await fetch('/version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) return;
      const { build } = await res.json();
      if (build && String(build) !== RUNNING_BUILD) {
        // Loop guard: if we already reloaded for this build and still run old
        // code (CDN lag), don't reload again — wait for the next deploy.
        if (sessionStorage.getItem('sp-reload-build') === String(build)) return;
        sessionStorage.setItem('sp-reload-build', String(build));
        resumeSave();   // the new build opens where this one was
        // Query-string navigation instead of reload(): iOS PWAs can serve the
        // cached shell on reload(), but a new URL forces a fresh HTML fetch.
        window.location.replace(CHART_WIN ? chartWinUrl(chartFullName, timeframe) + '&b=' + build : '/?b=' + build);
      }
    } catch (_) { /* offline or missing — ignore */ }
    finally { _updateChecking = false; }
  }
  checkForAppUpdate(); // check once on launch

  // Show this build's deploy time in the bell popup — lets any device prove
  // which UI build it is actually running (build id = deploy unix seconds).
  (() => {
    const el = document.getElementById('notifUiBuild');
    if (!el) return;
    const b = parseInt(RUNNING_BUILD, 10);
    el.textContent = (isFinite(b) && b > 1e9)
      ? 'UI ' + new Date(b * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })
      : 'UI dev';
  })();

  // Re-sync when user returns to the tab (catches changes made on another device)
  // Away an hour or more, a chart with a saved frame is back on it, moved on to
  // now: an installed app stays open for days (user, 2026-12-29).
  const VIEW_AWAY_MS = 60 * 60 * 1000;
  let _hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { _hiddenAt = Date.now(); return; }
    const away = _hiddenAt && Date.now() - _hiddenAt >= VIEW_AWAY_MS;
    _hiddenAt = 0;
    if (!away || reel.editing || !reelAllBackToSaved()) return;
    reelRepaintVisible();
    const full = document.querySelector('#chartFull.open .reel-chart');
    if (full && full._reelCtx && full._reelItem) reelRepaint(full);
  });
  document.addEventListener('visibilitychange', () => {
    // Going away: send whatever drawing changes are being held. On iOS this is
    // the only event a swipe-away reliably fires.
    if (document.visibilityState === 'hidden') { syncFlushDrawings(true); return; }
    if (document.visibilityState !== 'visible') return;
    checkForAppUpdate();          // reload if a newer build shipped while backgrounded
    if (Date.now() - _lastDataRefreshAt >= AUTO_REFRESH_MS) loadAll();
    if (syncUser) syncPull();
  });
  window.addEventListener('pagehide', () => syncFlushDrawings(true));
  // Back online: resend anything saved here while the network was gone.
  window.addEventListener('online', () => { if (syncUser) syncCatchUpDrawings(); });

  // A desktop browser left open behind another window never goes "hidden", so
  // visibilitychange alone meant a laptop could sit on stale drawings all day.
  let _lastFocusPull = 0;
  window.addEventListener('focus', () => {
    if (!syncUser || Date.now() - _lastFocusPull < 15000) return;
    _lastFocusPull = Date.now();
    syncPull();
  });


  // renderRadar() removed — Radar is now the "Ranked" view inside Signals.
  // Scoring functions (radarConfluenceScore, radarScoreFactors) are still used by scanner cards.


  // ══════════════════════════════════════════════════════════════════════
  // Charts reel — full-screen scrollable candle charts
  // ══════════════════════════════════════════════════════════════════════
  // One instrument per screen, snap-scrolled. Data comes from the compact
  // chart feed (webapp/chart_feed.py): columnar OHLC + the MA ribbon, bundled
  // ~10 instruments per file so scrolling costs one fetch per 10 cards.
  //
  // The timeframe is the app-wide one; the chart's own timeframe pill
  // redraws the reel.

  const REEL_BARS_FALLBACK = 140;

  const reel = {
    // The Charts filters moved to the Watchlist (2026-11-04). Left: what a
    // Market tap sets (gp, cls, trend), the search, and the set in view.
    gp:     null,
    cls:    '',
    trend:  'all',
    similarTo: '',          // instrument whose lookalikes the reel is showing
    listSet: null,          // {label, names, kind, move} — the watchlist view (or Active / Market set) in the reel
    search: '',
    // Chart range, PER TIMEFRAME (2026-10-28, user: "the tab must apply only
    // in monthly if i tab it or weekly if i do weekly"): timeframe → trailing
    // bars to draw. Unset = that timeframe's opening frame. Remembered
    // (REEL_RANGE_STORE, restored in wireReel).
    ranges: {},
    pan:    new Map(),       // name → bars scrolled BACK from the newest bar (0 = at the right edge)
    back:   new Set(),       // names scrolled back PAST their oldest bar (see reelSetPan)
    tzoom:  new Map(),       // name → bars visible; the time-scale drag's override of the Range pill
    lockY:  new Map(),       // name → {lo,hi} price bounds held still while panning
    editing: null,           // instrument whose channels are being edited, or null
    activeCh: new Map(),     // "name|tf" → index of the channel Lock/Clear act on
    index:  null,            // { chunk_size, bars, chunks: {name: chunkId} }
    tfIndex: new Map(),      // 'M' → its own { chunks } (OWN_INDEX_TFS)
    chunks: new Map(),       // "D:3" → { name: bundle }
    inflight: new Map(),     // "D:3" → Promise
    list:   [],              // filtered+sorted rows, in reel order
    drawn:  new Set(),       // names whose SVG is currently in the DOM
    io:     null,
  };

  // ── Timeframe overlay (2026-09-26) ─────────────────────────────────────
  // The OTHER chart timeframe drawn on the same axes as the one shown: Daily
  // bars, ribbon and drawings over a 15m chart, or 15m over a Daily one. The
  // chart shown stays the one you edit; the overlay is read-only. Mapped by
  // TIME, not by bar count, so both zoom and pan together with no second axis.
  //
  // Contrast is per TIMEFRAME, not per role (user: "each with their MAs and
  // drawings controlled per time frame"): bars, ribbon and drawings each get an
  // opacity, applied through CSS custom properties so a slider moves without a
  // repaint. Device-only, like saved views.
  const OV_TF_MS = { '1m': 6e4, '2m': 12e4, '5m': 3e5, '10m': 6e5, '15m': 9e5, '1H': 36e5, '2H': 2 * 36e5, '3H': 3 * 36e5, 'D': 864e5,
                     'M': 31 * 864e5, 'Y': 366 * 864e5 };
  const OV_PARTS = [['bars', 'Bars'], ['ma', 'MAs'], ['draw', 'Drawings']];
  // Grid contrast (user, 2026-09-26: "remember i need to be able to contrast the
  // grids") — the shown chart's calendar lines. Kept per timeframe with the
  // others, but offered with or without the overlay, so it is not an OV_PART.
  // Bands (user, 2026-09-27): every other gap between two grid lines shaded —
  // line to line, skip one, line to line — with its own intensity. Off (0) by
  // default; one colour for all timeframes.
  const OV_ALL_PARTS = [...OV_PARTS, ['grid', 'Grid']];
  const OV_BAND_COLORS = ['#3b82f6', '#f59e0b', '#22c55e', '#a855f7', '#9ca3af'];
  const OV_BAND_MAX = 0.4;   // 100% intensity = 40% fill: bars still read through
  // PER TIMEFRAME (user, 2026-09-27: "remember it's per time frame") — each
  // timeframe has its own grid, so each keeps its own shading on/off, strength
  // and colour. The menu names the timeframe it is setting.
  const GRID_BAND_STEPS = [[35, 'Light'], [65, 'Medium'], [100, 'Strong']];
  const tfOverlay = (() => {
    const def = { v: 2, layers: {}, htf: {} };
    try {
      const j = JSON.parse(localStorage.getItem(sk('sp-overlay')) || 'null');
      if (j && typeof j === 'object') {
        const o = { v: j.v, set: j.set, layers: (j.layers && typeof j.layers === 'object') ? j.layers : {}, nativeW: j.nativeW || {}, gridW: j.gridW || {}, maW: (j.maW && typeof j.maW === 'object') ? j.maW : {}, shade: (j.shade && typeof j.shade === 'object') ? j.shade : {}, rib: (j.rib && typeof j.rib === 'object') ? j.rib : {}, htf: (j.htf && typeof j.htf === 'object') ? j.htf : {}, htfMod: (j.htfMod && typeof j.htfMod === 'object') ? j.htfMod : {}, proj: (j.proj && typeof j.proj === 'object') ? j.proj : {}, volBlue: j.volBlue, volBlueLast: j.volBlueLast, smart: j.smart, sigLbl: j.sigLbl, swLbl: j.swLbl, syncAt: +j.syncAt || 0, syncSnap: typeof j.syncSnap === 'string' ? j.syncSnap : '' };
        // v2 (2026-09-28, user: "make sure on the daily the candlesticks do not
        // vanish when i turn on the weekly and monthly overlays"). Until now a
        // timeframe's layer served BOTH roles: layers.D.bars faded the Daily
        // chart's own candles AND, from 15m/1H, the old Daily range boxes —
        // so hiding those boxes left the Daily candles at 0 the moment any
        // overlay drew on Daily. Overlay lines now have their own layers
        // (oD/oW/oM); the old bar fades belonged to the boxes, so they reset.
        if (o.v !== 2) {
          const keep = {};
          ['W', 'M'].forEach(tf => { const l = o.layers[tf]; if (l && l.ma >= 0) keep['o' + tf] = { ma: l.ma }; });
          Object.values(o.layers).forEach(l => { if (l && typeof l === 'object') { l.bars = 100; l.draw = 100; l.ma = 100; } });
          Object.assign(o.layers, keep);
          o.v = 2;
          try { localStorage.setItem(sk('sp-overlay'), JSON.stringify(o)); } catch (_) {}
        }
        return o;
      }
    } catch (_) {}
    return def;
  })();
  function ovLayer(tf) {
    const l = tfOverlay.layers[tf] || (tfOverlay.layers[tf] = {});
    OV_ALL_PARTS.forEach(([k]) => { if (!(l[k] >= 0 && l[k] <= 100)) l[k] = k === 'band' ? 0 : 100; });
    return l;
  }
  // Shading: on/off plus a strength that is kept while it is off, so switching
  // it back on returns to where it was. gridBand() = the strength in use (0 off).
  function gridShade(tf) {
    const all = tfOverlay.shade || (tfOverlay.shade = {});
    const g = all[tf] || (all[tf] = {});
    if (!GRID_BAND_STEPS.some(([v]) => v === g.lvl)) g.lvl = 65;
    if (!OV_BAND_COLORS.includes(g.color)) g.color = OV_BAND_COLORS[0];
    g.on = !!g.on;
    g.flip = !!g.flip;
    // Swap per market (user, 2026-10-17: "make the swap shaded gaps work
    // market to market"): stocks, indices and other markets each keep their own
    // time grid per timeframe, so each keeps its own swap too. `flip` is the
    // pre-split choice, which every market inherits until it is swapped.
    // 2026-10-21 (user: "Why does the swap for oil affect crypto?"): 'other'
    // is split into energy, commodities, crypto and currency (rates stay in
    // 'other'), which read the 'other' swap until swapped themselves.
    if (!g.flipBy || typeof g.flipBy !== 'object') g.flipBy = {};
    for (const k of Object.keys(g.flipBy)) if (!Object.hasOwn(modules.chartPreferences.scopes, k)) delete g.flipBy[k]; else g.flipBy[k] = !!g.flipBy[k];
    return g;
  }
  function gridFlip(tf, scope) {
    const g = gridShade(tf), own = k => Object.prototype.hasOwnProperty.call(g.flipBy, k);
    if (own(scope)) return g.flipBy[scope];
    // An index group reads the indices' swap until set (2026-12-19).
    if (modules.chartPreferences.fromIndices.has(scope)) return gridFlip(tf, 'indices');
    return modules.chartPreferences.fromOther.has(scope) && own('other') ? g.flipBy.other : g.flip;
  }
  function gridBand(tf) { const g = gridShade(tf || timeframe); return g.on ? g.lvl : 0; }
  // Ribbon shade (user, 2026-09-28: "a shade within the trend MAs, the 3 MAs
  // that move with price, with an option to change colour and intensity ...
  // on 15, 1h and daily"): the band from the highest to the lowest of the
  // chart's own three MAs, per timeframe like the grid shading. Off by default.
  // 0.35 until 2026-12-14; 0.6 (user: "make the shade stronger"), reverted,
  // then back to 0.6 the same evening (user: "bring back the colors. I like
  // that strong color"). Light / Medium / Strong ~21 / 39 / 60% fill. The
  // bars are drawn on top.
  const RIB_MAX = 0.6;        // Strong = 60% fill
  function ribShade(tf) {
    const all = tfOverlay.rib || (tfOverlay.rib = {});
    const g = all[tf] || (all[tf] = {});
    if (!GRID_BAND_STEPS.some(([v]) => v === g.lvl)) g.lvl = 35;
    g.on = !!g.on;
    return g;
  }
  // Overlay MA thickness (user, 2026-09-27: "make the daily MAs in the overlay
  // thicker"), per overlay timeframe. A width multiplier on its ribbon.
  // 2026-09-30 (user: "remove thicker and replace with lighter"): Light /
  // Normal / Thick. 2026-12-25 (user: "Let the current thin be the thickest,
  // and then you need to create a new thin and new medium"): the old Thin (0.6)
  // is Thick. A saved wider one (1, 1.7) reads as Thick too, the default.
  const OV_MA_WIDTHS = [[0.32, 'Thin'], [0.45, 'Medium'], [0.6, 'Thick']];
  function ovMaW(tf) {
    const w = (tfOverlay.maW || {})[tf];
    return OV_MA_WIDTHS.some(([v]) => v === w) ? w : 0.6;
  }
  // PROJECTED MAs (user, 2026-09-30: "a button that can add predicted MAs that
  // can continue into the next time division depending on the time frame ...
  // adjustable in terms of lightness and same size as light, normal and thick").
  // Each overlay MA that is switched on is run forward ASSUMING PRICE HOLDS AT
  // THE LAST CLOSE: every future period drops its oldest close and adds the
  // last one, so this is where the line goes if nothing moves — arithmetic,
  // not a forecast. It runs to the end of the NEXT grid division of the chart
  // shown (15m: next week · 30m/1H: next month · 4H: next quarter · Daily:
  // next year). Lightness is layer 'oP'; width has its own Light/Normal/Thick.
  function ovProj() {
    const g = tfOverlay.proj || (tfOverlay.proj = {});
    g.on = !!g.on;
    if (g.w > 1.7) g.w = 1.7;
    if (!OV_MA_WIDTHS.some(([v]) => v === g.w)) g.w = 0.6;
    return g;
  }
  const OV_PROJ_DIV = { '1m': 'week', '2m': 'week', '5m': 'week', '10m': 'week', '15m': 'week', '1H': 'month', '2H': 'month', '3H': 'month', 'D': 'year' };
  // The instant the NEXT division after the one holding `t` ends (UTC).
  function ovProjEnd(t) {
    const d = new Date(t), Y = d.getUTCFullYear(), M = d.getUTCMonth();
    switch (OV_PROJ_DIV[timeframe]) {
      case 'week': {
        const day0 = Date.UTC(Y, M, d.getUTCDate());
        return day0 + ((((8 - d.getUTCDay()) % 7) || 7) + 7) * 864e5;
      }
      case 'month':   return Date.UTC(Y, M + 2, 1);
      case 'quarter': return Date.UTC(Y, (Math.floor(M / 3) + 2) * 3, 1);
      default:        return Date.UTC(Y + 2, 0, 1);
    }
  }
  // The MA of the last `p` closes of `c`, then one value per future period
  // with price held at the last close, until `stop(k)` says the period is past
  // the horizon. A close older than the data ends the line.
  function ovProjVals(c, p, stop) {
    const L = c ? c.length : 0;
    if (L < p) return null;
    const cl = c[L - 1];
    let m = 0;
    for (let i = L - p; i < L; i++) { if (c[i] == null) return null; m += c[i]; }
    m /= p;
    const out = [m];
    for (let k = 1; k < 2000 && !stop(k); k++) {
      const i = L - p + k - 1;
      const drop = i < L ? c[i] : cl;
      if (drop == null) break;
      m += (cl - drop) / p;
      out.push(m);
    }
    return out;
  }
  // BLUE BARS ON HIGH VOLUME (user, 2026-11-09: "turning the daily, weekly and
  // monthly ... bars blue whenever volume is above average? But this must have
  // switch for on and off"). One setting for Daily and Monthly (Weekly too
  // until its chart was removed, 2026-11-16), kept
  // with the other chart settings (tfOverlay, synced): 0 = off, 2 = over twice
  // the average (default), 1.5 = over 1.5x it. The average is each bar's own last
  // VOLUME_LOOKBACK (25) bars, the same one behind VOL SPIKE
  // (indicators.add_volume_analysis), never a flat line: a flat one marked
  // most of BTC's last 5 years and all of GOLD's last month. Measured on every
  // instrument's last 520 bars: above average is ~39% of Daily bars (41%
  // Weekly/Monthly); 1.5x is ~12% Daily, 10% Weekly, 7.5% Monthly; 2x is ~5%
  // Daily (about one bar a month), 3% Weekly, 2% Monthly.
  // 2x is the default since 2026-11-09 (user picked it: "Above average" made
  // almost every bar blue). Above average is gone as a choice; a stored 1
  // reads as 2.
  const VOL_BLUE_STEPS = [[2, '2× average'], [1.5, '1.5× average']];
  const VOL_BLUE_TFS = new Set(['D', 'M']);
  const VOL_AVG_BARS = 25;
  function volBlue() {
    const v = tfOverlay.volBlue;
    return v === 0 ? 0 : (VOL_BLUE_STEPS.some(([a]) => a === v) ? v : 2);
  }
  // Which bars of the slice `b` traded above k x their own 25-bar average.
  // Reads the whole bundle (b._src) so the first bars on screen still have
  // their 25 bars of history. Zero volume is "not reported" and never counts.
  // ── Signal markers on the chart (user, 2026-12-14: "Add labels but with
  // option to turn off as I like my charts clearly most of the times") ─────
  // OFF until switched on, per device (tfOverlay.sigLbl === 1).
  // LOOK (user, 2026-12-18, with a picture: "This is how I want my signal
  // labels to be. Not obstructing my view and since the b2 s2 fires a lot
  // that can only show the current fired and its age days or hours"). Asked:
  //   · which signals: on SIGNAL_TF every signal of the setup engine the Alerts
  //     tab lists (bundle.context.events, B1-B4 and S1-S4), not only the B1/S1
  //     markers (`sg`); Daily's `sg` is that engine's already;
  //   · B2/S2: bunched ones are one label with a count ("B2 ×4", user,
  //     2026-12-23; only the most recent one was drawn until then); no age
  //     on the chart since 2026-12-23: a tap on the active signal says it;
  //   · the code alone in BLACK (bold until 2026-12-23, user: "kill the bold for
  //     all labels"; the size stays), just under the candle's low (buy) or over its high (sell): no
  //     triangle, no MA name;
  //   · 3H and Daily alike.
  const SG_TFS = new Set(['D', SIGNAL_TF]);
  const SG_GROUPED = new Set(['B2', 'S2']);
  function sgOn() { return tfOverlay.sigLbl === 1; }
  // Swings (user, 2026-12-20: "two switches ... Signals and Swings"): the
  // trend's tops and bottoms, "Top (1st)", "Bottom (2nd)", from the engine's
  // context.swings. OFF until switched on, per device (tfOverlay.swLbl === 1).
  function swOn() { return tfOverlay.swLbl === 1; }
  // B5/S5 (20 Dec 2026 rules): a close past the trend's last top / bottom.
  const SG_EXTRA = new Set(['B5', 'S5']);
  const SG_ORD = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  // [[bar time, code]] for the open timeframe.
  function sgMarks(bundle) {
    const ev = timeframe !== 'D' && bundle.context && bundle.context.events;
    // A B1/S1 is known when its window has passed (`at`); its label sits on
    // the candle that crossed MA500 (`from`, 20 Dec 2026 rules).
    if (Array.isArray(ev) && ev.length) return ev.map(e => [String(e.from || e.at), e.code]);
    return (bundle.sg || []).map(([k, code]) => [bundle.t[k] == null ? '' : String(bundle.t[k]), code]);
  }
  // How long ago a bar opened: hours under a day, then whole days.
  function sgAge(at) {
    const hours = (Date.now() - reelParseTs(at)) / 36e5;
    if (!isFinite(hours)) return '';
    if (hours < 24) return `${Math.max(1, Math.round(hours))}h`;
    const days = Math.floor(hours / 24);
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  function sgSvg(b, bundle, sc, xOf, unit, maxX = Infinity, hits = []) {
    if (!SG_TFS.has(timeframe) || !bundle) return '';
    // One list of taken places for every label (user, 2026-12-23: "the
    // congestion of these labels"), filled in this order: the active signal,
    // the coming ones, the other signals newest first, then the swings.
    const boxes = [];
    const swings = () => swOn() ? swSvg(b, bundle, sc, xOf, unit, boxes) : '';
    if (!sgOn()) return swings();
    const marks = sgMarks(bundle).filter(([t, code]) => t && (SIG_MA[code] || SG_EXTRA.has(code)));
    // The active signal (user, 2026-12-20: "the active signal ... circle it
    // green"): the most recent label of any code, ringed green with no fill.
    let active = null;
    // B2/S2 never take it: they say the trend is healthy, and fire often (user,
    // 2026-12-23, a B2 three days after a B3: "The active signal right now is B3").
    for (const m of marks) if (!SG_GROUPED.has(m[1]) && (!active || m[0] > active[0])) active = m;
    const at = new Map();
    for (let i = 0; i < b.t.length; i++) if (b.t[i] != null) at.set(String(b.t[i]), i);
    // Size (user, 2026-12-18: 27px, measured on their picture, was "Too big",
    // 18px "Smaller"; then "The current size seems to be okay. But now it
    // needs to be black"): the 12px the app already had.
    const gap = 4 / unit, fs = 12 / unit, lineH = fs * 1.15, charW = fs * 0.62;
    // Not in the way (same request): a run of one code on neighbouring bars is
    // ONE label, at its first bar. The run that ends in the active signal is
    // the exception: its one label is the ringed one, and the earlier ones
    // beside it are left out (user, 2026-12-23: "I need just one to be circled").
    const pad = fs * 0.35, lastX = {}, shown = [];
    const ringI = active ? at.get(active[0]) : null;
    const ringX = ringI == null || b.c[ringI] == null ? null : xOf(ringI);
    for (const m of marks) {
      const [t, code] = m;
      if (SG_GROUPED.has(code)) continue;
      const i = at.get(t), ring = m === active, text = code, w = text.length * charW;
      if (i == null || b.c[i] == null) {
        // Fired before the first candle on screen: the ring is still beside the last one.
        if (ring) shown.push({ t, code, i: null, ring, text, w, xc: 0 });
        continue;
      }
      const xc = xOf(i);
      if (!ring) {
        if (ringX != null && code === active[1] && Math.abs(xc - ringX) < w * 1.2 + pad) continue;
        if (lastX[code] != null && Math.abs(xc - lastX[code]) < w * 1.2) continue;
      }
      lastX[code] = xc;
      shown.push({ t, code, i, ring, text, w, xc });
    }
    // B2/S2 fire often: the ones bunched together on screen are one label, at the
    // newest, with how many it stands for ("B2 ×4"; user, 2026-12-23). Any other
    // signal in between starts a new bunch: "B2 ×8" on US100 had joined one B2 of
    // 21 Dec to seven from before the autumn fall. Zooming in splits one up.
    const others = marks.filter(m => !SG_GROUPED.has(m[1])).map(m => m[0]);
    const near = charW * 5;   // the width of "B2 ×4": closer than this, two would overlap
    for (const code of SG_GROUPED) {
      let g = null;
      const mine = marks.filter(m => m[1] === code).sort((p, q) => (p[0] < q[0] ? 1 : -1));
      for (const m of mine) {
        const i = at.get(m[0]);
        if (i == null || b.c[i] == null) continue;
        const xc = xOf(i);
        if (g && g.xc - xc < near && !others.some(f => f > m[0] && f <= g.from)) { g.n++; g.from = m[0]; continue; }
        g = { t: m[0], from: m[0], code, i, xc, n: 1, group: true };
        // One just after the active signal waits until the chart is zoomed in
        // (user, 2026-12-23: "there shouldn't be B2 there").
        if (ringX != null && m[0] > active[0] && xc - ringX < near) g.skip = true;
        shown.push(g);
      }
    }
    for (const m of shown) if (m.group) {
      m.text = m.code + (m.n > 1 ? ` ×${m.n}` : '');
      m.w = m.code.length * charW + (m.text.length - m.code.length) * fs * 0.52;
    }
    // The active signal, then the other codes, then the B2/S2 bunches; newest first.
    shown.sort((p, q) => q.ring - p.ring || !!p.group - !!q.group || (p.t < q.t ? 1 : p.t > q.t ? -1 : 0));
    // The active signal sits in the open space just right of the last candle, a
    // little above the price (user, 2026-12-23, a dot on US100 Daily: "Not close
    // to where price is actively moving right now, but ... a little bit closer to
    // it. So I know where B3 is"). A tap on it says how old it is (sgOpen). With
    // that candle off screen, or no room beside it, it is at its own candle.
    const asOf = bundle.context && at.get(String(bundle.context.asOf));
    let last = -1;
    if (asOf != null) for (let i = asOf; i < b.c.length; i++) if (b.c[i] != null) last = i;
    const beside = m => {
      if (last < 0) return null;
      const x0 = xOf(last) + 10 / unit + pad, base = sc.y(b.c[last]) - 16 / unit + fs * 0.3;
      if (x0 + m.w + pad > maxX) return null;
      const box = { x0: x0 - pad, x1: x0 + m.w + pad, y0: base - fs * 0.8 - pad, y1: base + fs * 0.2 + pad };
      boxes.push(box);
      return { x0, base };
    };
    const draw = m => {
      const buy = m.code[0] === 'B', cls = buy ? 'buy' : 'sell', p = m.ring ? pad : 0;
      // A label that would run past the right edge moves left to fit.
      const at0 = [m.xc - m.w / 2, m.xc - m.w - p - 1 / unit, m.xc + p + 1 / unit].map(x => Math.min(x, maxX - m.w - p));
      const spot = (m.ring && beside(m)) || (m.i == null ? null : sgPlace(b, sc, xOf, boxes, { up: !buy, i: m.i, at0, w: m.w, fs, gap, pad: p, line: lineH, max: lineH * 2.5, over: m.ring || !m.group }));
      if (!spot) return '';
      const { x0, base } = spot, rh = fs + 2 * p;
      if (m.ring) hits.push({ code: m.code, at: m.t, x0: x0 - p, x1: x0 + m.w + p, y0: base - fs * 0.8 - p, y1: base + fs * 0.2 + p });
      return (m.ring ? `<rect class="sg-ring" x="${(x0 - p).toFixed(1)}" y="${(base - fs * 0.8 - p).toFixed(1)}" width="${(m.w + 2 * p).toFixed(1)}" height="${rh.toFixed(1)}" rx="${(rh / 2).toFixed(1)}" style="stroke-width:${(1.8 / unit).toFixed(2)}px"/>` : '')
        + `<text class="sg-lbl ${cls}" x="${(x0 + m.w / 2).toFixed(1)}" y="${base.toFixed(1)}" text-anchor="middle" style="font-size:${fs.toFixed(1)}px">${escText(m.text)}</text>`;
    };
    let out = shown.length && shown[0].ring ? draw(shown.shift()) : '';
    const coming = sgComingSvg(b, bundle, sc, xOf, unit, boxes);
    for (const m of shown) if (!m.skip) out += draw(m);
    return swings() + (out ? `<g class="sg-g">${out}</g>` : '') + coming;
  }
  // Does the box `r` touch a label already placed?
  function sgHit(boxes, r) {
    return boxes.some(q => r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0);
  }
  // Where a label goes: at its own candle's low (or high), clear of the other
  // candles over its width and of the labels already placed. `at0` lists the
  // starts to try, centred first; the one that ends nearest its candle wins,
  // centred when it is about as near. Never further than `max`: a B3 pushed
  // below an older, deeper low sat at MA500, where a B4 belongs (user,
  // 2026-12-23). With nothing free that near, `over` puts it at its own candle
  // on top of the others (its halo keeps it readable); without, it is left out
  // until the chart is zoomed in. A swing label never stacks on another swing's:
  // that put "Top (10th)" above "Top (12th)", over the wrong peak.
  function sgPlace(b, sc, xOf, boxes, { up, i, at0, w, fs, gap, pad = 0, line, max, over = false, swing = false }) {
    const step = xOf(1) - xOf(0), n = b.c.length, edge = k => sc.y((up ? b.h[k] : b.l[k]) ?? b.c[k]);
    const own = edge(i), start = y => (up ? y - gap - pad : y + gap + pad + fs * 0.8), home = start(own);
    const pick = (clear, limit) => {
      let best = null;
      at0.forEach((x0, rank) => {
        let y = own;
        if (clear) {
          const from = Math.max(0, Math.ceil((x0 - pad - xOf(0)) / step)), to = Math.min(n - 1, Math.floor((x0 + w + pad - xOf(0)) / step));
          for (let k = from; k <= to; k++) if (b.c[k] != null) y = up ? Math.min(y, edge(k)) : Math.max(y, edge(k));
        }
        let base = start(y);
        const box = () => ({ x0: x0 - pad, x1: x0 + w + pad, y0: base - fs * 0.8 - pad, y1: base + fs * 0.2 + pad, swing });
        for (let k = 0; k < 8 && sgHit(boxes, box()); k++) {
          if (swing && sgHit(boxes.filter(q => q.swing), box())) return;
          base += up ? -line : line;
        }
        if (sgHit(boxes, box())) return;
        const away = Math.abs(base - home), cost = away + (rank ? line * 0.5 : 0);
        if (away <= limit && (!best || cost < best.cost)) best = { x0, base, cost, box: box() };
      });
      return best;
    };
    const best = pick(true, max) || (over ? pick(false, line * 4) : null);
    if (best) boxes.push(best.box);
    return best;
  }
  // Coming signals (user, 2026-12-20: "the one that's coming up, circle it
  // orange", grey letters): from context.coming, at their trigger level just
  // right of the last candle, only when that candle is on screen.
  function sgComingSvg(b, bundle, sc, xOf, unit, boxes) {
    const ctx = bundle.context || {}, coming = Array.isArray(ctx.coming) ? ctx.coming : [];
    if (!coming.length || !ctx.asOf) return '';
    let last = -1;
    for (let i = 0; i < b.t.length; i++) if (String(b.t[i]) === String(ctx.asOf)) last = i;
    if (last < 0) return '';
    const fs = 11 / unit, charW = fs * 0.62, pad = fs * 0.35, rh = fs + 2 * pad;
    let out = '';
    for (const c of coming) {
      if (!c || !c.code || !isFinite(+c.level)) continue;
      const y = sc.y(+c.level), w = c.code.length * charW;
      // Beside, never on, a ring already there (a provisional cross puts two at one level).
      let x0 = xOf(last) + 8 / unit;
      const box = () => ({ x0: x0 - pad, x1: x0 + w + pad, y0: y - rh / 2, y1: y + rh / 2 });
      for (let k = 0; k < 50 && sgHit(boxes, box()); k++) x0 += 4 / unit;
      boxes.push(box());
      const tip = c.pending ? `${c.code}: provisional, ${c.candles != null ? c.candles + ' candles to confirm' : 'to confirm'}` : `${c.code} at ${formatPrice(+c.level)}`;
      out += `<g class="sg-coming"><title>${escText(tip)}</title><rect class="sg-coming-ring" x="${(x0 - pad).toFixed(1)}" y="${(y - rh / 2).toFixed(1)}" width="${(w + 2 * pad).toFixed(1)}" height="${rh.toFixed(1)}" rx="${(rh / 2).toFixed(1)}" style="stroke-width:${(1.8 / unit).toFixed(2)}px"/>`
        + `<text class="sg-coming-lbl" x="${x0.toFixed(1)}" y="${(y + fs * 0.36).toFixed(1)}" style="font-size:${fs.toFixed(1)}px">${escText(c.code)}</text></g>`;
    }
    return out;
  }
  function swSvg(b, bundle, sc, xOf, unit, boxes) {
    const swings = bundle.context && Array.isArray(bundle.context.swings) ? bundle.context.swings : [];
    if (!swings.length) return '';
    const at = new Map();
    for (let i = 0; i < b.t.length; i++) if (b.t[i] != null) at.set(String(b.t[i]), i);
    const fs = 10 / unit, gap = 4 / unit;
    let out = '';
    // The counted turns before the retests, the highest top (lowest bottom)
    // first. One with no free place by its own candle shows once zoomed in.
    const order = swings.slice().sort((p, q) => !!p.retest - !!q.retest || (p.kind === 'top' ? q.price - p.price : p.price - q.price)
      || (String(p.at) < String(q.at) ? 1 : -1));
    for (const s of order) {
      const i = at.get(String(s.at));
      if (i == null || b.c[i] == null) continue;
      const top = s.kind === 'top';
      const text = s.retest ? 'retest' : `${top ? 'Top' : 'Bottom'} (${SG_ORD(s.n)})`;
      const w = text.length * fs * 0.6, xc = xOf(i);
      const spot = sgPlace(b, sc, xOf, boxes, { up: top, i, at0: [xc - w / 2, xc - w, xc], w, fs, gap, line: fs * 1.2, max: fs * 2.5, swing: true });
      if (!spot) continue;
      out += `<text class="sw-lbl" x="${(spot.x0 + w / 2).toFixed(1)}" y="${spot.base.toFixed(1)}" text-anchor="middle" style="font-size:${fs.toFixed(1)}px">${escText(text)}</text>`;
    }
    return out ? `<g class="sw-g">${out}</g>` : '';
  }
  // Every chart on screen, the full-screen one included.
  function reelRepaintShown() {
    reelRepaintVisible();
    const full = chartFullEl();
    const fh = full && full.classList.contains('open') && full.querySelector('.reel-chart');
    if (fh && fh._reelCtx) reelRepaint(fh);
  }
  // How old the active signal is: a tap on its ring opens this, any other touch
  // closes it (user, 2026-12-23: "It shouldn't obstruct my charts ... when I tap
  // on it, it pops up like this is how old the signal is").
  function sgHitAt(host, ctx, ev) {
    const pt = reelSvgPoint(host, ev);
    if (!pt || !ctx.sg) return null;
    const m = 10 / pt.pxPerUnit;
    return ctx.sg.find(h => pt.x >= h.x0 - m && pt.x <= h.x1 + m && pt.y >= h.y0 - m && pt.y <= h.y1 + m) || null;
  }
  function sgClose() { document.querySelectorAll('.sg-pop').forEach(p => p.remove()); }
  function sgOpen(host, hit) {
    const svg = host.querySelector('svg.reel-svg'), box = host.parentElement, ctx = host._reelCtx;
    if (!svg || !box || !ctx) return;
    sgClose();
    if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
    const age = sgAge(hit.at), day = new Date(reelParseTs(hit.at)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    const crossed = hit.code === 'B1' || hit.code === 'S1';   // its label is on the candle that crossed MA500
    const pop = document.createElement('div');
    pop.className = 'sg-pop';
    pop.setAttribute('role', 'status');
    pop.innerHTML = `<b>${escText(hit.code)}</b> · ${escText(age.replace(/h$/, ' hours').replace(/^1 hours$/, '1 hour'))} old<em>${crossed ? 'Crossed MA500' : 'Fired'} ${escText(day)}</em>`;
    box.appendChild(pop);
    const r = svg.getBoundingClientRect(), q = box.getBoundingClientRect(), k = r.width / ctx.L.W;
    // From the ring to the right: over the empty side, not the candles.
    const left = r.left - q.left + hit.x0 * k, top = r.top - q.top + hit.y0 * k - pop.offsetHeight - 6;
    pop.style.left = Math.max(6, Math.min(left, q.width - pop.offsetWidth - 6)) + 'px';
    pop.style.top = Math.max(6, top) + 'px';
  }
  document.addEventListener('pointerdown', sgClose, { capture: true, passive: true });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') sgClose(); });
  function volBlueMask(b, name) {
    const k = volBlue();
    if (!k || !VOL_BLUE_TFS.has(timeframe) || reelVolumeHidden(name)) return null;
    const src = b._src || b, v = src.v, from = b._from || 0, n = b.c.length;
    if (!v || !v.length) return null;
    const mask = new Array(n).fill(false);
    let any = false;
    for (let i = 0; i < n; i++) {
      const j = from + i, x = +v[j];
      if (!(x > 0)) continue;
      let sum = 0, cnt = 0;
      for (let t = Math.max(0, j - VOL_AVG_BARS + 1); t <= j; t++) { const y = +v[t]; if (y > 0) { sum += y; cnt++; } }
      if (cnt >= 10 && x > k * sum / cnt) { mask[i] = true; any = true; }
    }
    return any ? mask : null;
  }
  function ovSave() {
    ovSyncStamp();
    scheduleWorkBackup();
    storeWork(sk('sp-overlay'), JSON.stringify(tfOverlay), 'chart layers');
  }
  // OVERLAY MAs SYNC ACROSS DEVICES (user, 2026-11-16: "sync them across
  // devices too"). `overlayPrefs` on the sync blob holds two kinds of thing:
  // - the D/W/M switches, one row PER CHART TIMEFRAME, `htf[tf] = {on, at}`,
  //   newest row wins on its own (a Daily edit never touches 1H or Monthly);
  // - the MA set, width, Projected MAs and overlay lightness sliders, one
  //   record that wins whole on `at` (ms).
  // - the two shades (user, 2026-12-29: "can the app the phone and the laptop
  //   sync in terms of the shades"): every other gap (`shade`) and the trend MAs
  //   (`rib`), one row per chart timeframe, `{v, at}`, newest wins on its own.
  // Every other chart layer setting (fades, line weights) stays on the device.
  // `syncSnap` is what `syncAt` stamped; a save that changes none of
  // the record's fields leaves the stamp alone.
  const OV_SYNC_LAYERS = ['oD', 'oW', 'oM', 'oP'];
  function ovSyncSnapshot() {
    const pj = ovProj();
    return { set: ovSet(), maW: ovMaW('D'), proj: { on: pj.on, w: pj.w },
      ma: Object.fromEntries(OV_SYNC_LAYERS.map(k => [k, ovLayer(k).ma])) };
  }
  function ovSyncStamp(at) {
    const snap = JSON.stringify(ovSyncSnapshot());
    if (at == null && snap === tfOverlay.syncSnap) return false;
    tfOverlay.syncSnap = snap;
    tfOverlay.syncAt = at == null ? Date.now() : at;
    if (at == null) syncPush();
    return true;
  }
  const ovTfOk = tf => /^(?:\d+[mHDW]|D|W|M|Y)$/.test(tf);
  function ovHtfRow(tf) {
    const sel = (tfOverlay.htf || {})[tf];
    return Object.fromEntries(OV_HTF_ALL.map(([t]) => [t, !!(sel && typeof sel === 'object' && sel[t])]));
  }
  // The timeframes this device has switches for: stamped ones, and any with a
  // switch on (made before the sync, stamp 0).
  function ovHtfRowTfs() {
    const tfs = new Set(Object.keys(tfOverlay.htfMod || {}));
    Object.keys(tfOverlay.htf || {}).forEach(tf => { if (Object.values(ovHtfRow(tf)).some(Boolean)) tfs.add(tf); });
    return [...tfs].filter(ovTfOk);
  }
  function ovHtfStamp(tf) {
    (tfOverlay.htfMod || (tfOverlay.htfMod = {}))[tf] = Date.now();
    syncPush();
  }
  // 2m STARTS WITH 1m's OVERLAY SWITCHES, ONCE (user, 2026-12-30: "Turn the
  // overlays on for the 2 min too"), unless 2m has its own already. Stamped 1,
  // so any real choice on any device wins.
  function ovTwoMinuteOnce() {
    const key = sk('sp-2m-overlay-2026-12-30');
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, String(Date.now())); } catch (_) { return; }
    const row = ovHtfRow('1m');
    if (ovHtfRowTfs().includes('2m') || !Object.values(row).some(Boolean)) return;
    tfOverlay.htf['2m'] = row;
    (tfOverlay.htfMod || (tfOverlay.htfMod = {}))['2m'] = 1;
    ovSave(); syncPush(); reelRepaintVisible();
  }
  const OV_SHADES = { shade: gridShade, rib: ribShade };
  const ovShadeAt = (kind, tf) => +((tfOverlay.shadeMod || {})[kind + '|' + tf]) || 0;
  function ovShadeStamp(kind, tf, at) {
    (tfOverlay.shadeMod || (tfOverlay.shadeMod = {}))[kind + '|' + tf] = at || Date.now();
    if (!at) syncPush();
  }
  // The rows worth sending: changed since they sync, or made before and not blank.
  function ovShadeRows(kind) {
    const out = {};
    for (const tf of Object.keys(tfOverlay[kind] || {})) {
      if (!ovTfOk(tf)) continue;
      const v = OV_SHADES[kind](tf), at = ovShadeAt(kind, tf);
      if (at || v.on || v.flip || Object.keys(v.flipBy || {}).length) out[tf] = { v: JSON.parse(JSON.stringify(v)), at };
    }
    return out;
  }
  function ovShadePending(kind, rows) {
    return Object.entries(ovShadeRows(kind)).some(([tf, r]) => { const s = rows && rows[tf];
      return !s || !s.v || r.at > (+s.at || 0) || !r.at && !+s.at && (r.v.on && !s.v.on || Object.keys(r.v.flipBy || {}).some(k => !Object.hasOwn(s.v.flipBy || {}, k))); });
  }
  // Newer rows from the server; unstamped on both sides, one that is on here and
  // off there waits for the push (saved-work-store.js mergeShade), else theirs.
  function ovShadeTake(kind, rows) {
    let changed = false;
    for (const [tf, row] of Object.entries(rows && typeof rows === 'object' ? rows : {})) {
      if (!ovTfOk(tf) || !row || !row.v || typeof row.v !== 'object') continue;
      const at = +row.at || 0, mine = ovShadeAt(kind, tf), g = OV_SHADES[kind](tf), v = row.v, was = JSON.stringify(g);
      if (at < mine || !at && g.on && v.on !== true) continue;
      g.on = v.on === true;
      if (GRID_BAND_STEPS.some(([x]) => x === v.lvl)) g.lvl = v.lvl;
      if (kind === 'shade') {
        if (OV_BAND_COLORS.includes(v.color)) g.color = v.color;
        g.flip = v.flip === true;
        const theirs = Object.fromEntries(Object.entries(v.flipBy && typeof v.flipBy === 'object' ? v.flipBy : {}).filter(([k]) => Object.hasOwn(modules.chartPreferences.scopes, k)).map(([k, on]) => [k, on === true]));
        g.flipBy = at ? theirs : { ...g.flipBy, ...theirs };
      }
      if (at) ovShadeStamp(kind, tf, at);
      if (JSON.stringify(g) !== was) changed = true;
    }
    return changed;
  }
  function ovSyncPayload() {
    const out = {};
    if (tfOverlay.syncAt > 0 && tfOverlay.syncSnap) try { Object.assign(out, { at: tfOverlay.syncAt }, JSON.parse(tfOverlay.syncSnap)); } catch (_) {}
    const tfs = ovHtfRowTfs();
    if (tfs.length) out.htf = Object.fromEntries(tfs.map(tf => [tf, { on: ovHtfRow(tf), at: +(tfOverlay.htfMod || {})[tf] || 0 }]));
    for (const kind of Object.keys(OV_SHADES)) { const rows = ovShadeRows(kind); if (Object.keys(rows).length) out[kind] = rows; }
    return Object.keys(out).length ? out : null;
  }
  // Settings made before the sync carry no stamp. A device with its own (not
  // the defaults) stamps the record 1, so a server copy that has none gets
  // them, and any real edit on another device (a clock time) still wins.
  function ovSyncLegacy(remote) {
    if (tfOverlay.syncAt > 0 || (remote && remote.overlayPrefs && +remote.overlayPrefs.at > 0)) return;
    const snap = JSON.stringify(ovSyncSnapshot());
    const blank = JSON.stringify({ set: 'std', maW: 0.6, proj: { on: false, w: 0.6 }, ma: Object.fromEntries(OV_SYNC_LAYERS.map(k => [k, 100])) });
    if (snap !== blank) { ovSyncStamp(1); storeWork(sk('sp-overlay'), JSON.stringify(tfOverlay), 'chart layers'); }
  }
  function ovSyncPending(remote) {
    const r = (remote && remote.overlayPrefs) || {}, rows = (r.htf && typeof r.htf === 'object') ? r.htf : {};
    if ((tfOverlay.syncAt || 0) > (+r.at || 0)) return true;
    if (Object.keys(OV_SHADES).some(kind => ovShadePending(kind, r[kind]))) return true;
    // A row the server lacks, or holds older. Unstamped on both sides: the
    // server's copy is taken (ovMergeRemote), as chart grid choices do.
    return ovHtfRowTfs().some(tf => !rows[tf] || (+(tfOverlay.htfMod || {})[tf] || 0) > (+rows[tf].at || 0));
  }
  // Take what the server holds newer: each timeframe's switches on their own
  // stamp (a tie is taken when it differs, so unstamped copies converge), the
  // record whole on its own. A bad field keeps this device's value. Returns
  // true when anything on screen changed.
  function ovMergeRemote(remote) {
    ovSyncLegacy(remote);
    const r = remote && remote.overlayPrefs;
    if (!r || typeof r !== 'object') return false;
    const beforeRec = JSON.stringify(ovSyncSnapshot());
    let rowsChanged = false, shadesChanged = false;
    for (const kind of Object.keys(OV_SHADES)) shadesChanged = ovShadeTake(kind, r[kind]) || shadesChanged;
    if (r.htf && typeof r.htf === 'object') for (const [tf, row] of Object.entries(r.htf)) {
      if (!ovTfOk(tf) || !row || typeof row !== 'object' || !row.on || typeof row.on !== 'object') continue;
      const at = +row.at || 0, mine = +(tfOverlay.htfMod || {})[tf] || 0;
      if (at < mine) continue;
      const next = Object.fromEntries(OV_HTF_ALL.map(([t]) => [t, row.on[t] === true]));
      if (JSON.stringify(next) === JSON.stringify(ovHtfRow(tf)) && at === mine) continue;
      if (JSON.stringify(next) !== JSON.stringify(ovHtfRow(tf))) rowsChanged = true;
      (tfOverlay.htf || (tfOverlay.htf = {}))[tf] = Object.fromEntries(Object.entries(next).filter(([, v]) => v));
      if (at) (tfOverlay.htfMod || (tfOverlay.htfMod = {}))[tf] = at;
    }
    const mine = tfOverlay.syncAt || 0;
    if (+r.at > 0 && +r.at >= mine && !(+r.at === mine && tfOverlay.syncSnap === beforeRec)) {
      if (OV_SETS[r.set]) tfOverlay.set = r.set;
      if (OV_MA_WIDTHS.some(([v]) => v === r.maW)) (tfOverlay.maW || (tfOverlay.maW = {})).D = r.maW;
      if (r.proj && typeof r.proj === 'object') {
        const pj = ovProj();
        pj.on = r.proj.on === true;
        if (OV_MA_WIDTHS.some(([v]) => v === r.proj.w)) pj.w = r.proj.w;
      }
      if (r.ma && typeof r.ma === 'object') OV_SYNC_LAYERS.forEach(k => { const v = r.ma[k]; if (Number.isFinite(v) && v >= 0 && v <= 100) ovLayer(k).ma = v; });
      ovSyncStamp(+r.at);
    }
    storeWork(sk('sp-overlay'), JSON.stringify(tfOverlay), 'chart layers');
    if (!rowsChanged && !shadesChanged && tfOverlay.syncSnap === beforeRec) return false;
    scheduleWorkBackup();
    ovApplyVars();
    document.querySelectorAll('.reel-ov-panel').forEach(p => { p.innerHTML = reelOvMenuHtml(); });
    if (shadesChanged) {
      reelRepaintVisible();
      document.querySelectorAll('.reel-grid-menu').forEach(m => { m.innerHTML = reelGridMenuHtml(m._name); reelGridMenuPlace(m); });
      document.querySelectorAll('.reel-grid-btn').forEach(b => b.classList.toggle('on', gridBtnOn(b.dataset.name)));
    }
    ovRefresh().catch(e => reportFailure('repaint overlay', e));
    return true;
  }
  // What the overlay draws (user, 2026-09-28): MOVING AVERAGES ONLY, from the
  // higher timeframes, each one its own switch — "if i only want daily alone
  // or weekly alone or them all i can switch on". The 15m and 1H offer Daily,
  // Weekly and Monthly; the Daily chart offers Weekly and Monthly. The lines
  // get thicker the further back the timeframe goes (Daily < Weekly <
  // Monthly). Switches are kept PER SHOWN TIMEFRAME, so 1H can carry Daily
  // while 15m carries Weekly. Weekly and Monthly ride inside the Daily bundle
  // (chart_feed._htf_mas), so every switch costs at most the Daily chunk.
  const OV_HTF_ALL = [['D', 'Daily', '', 'thin'], ['W', 'Weekly', '', 'thicker'], ['M', 'Monthly', '', 'thickest']];
  // Overlay MA SETS (user, 2026-09-28: "another profile for the overlay ...
  // 50, 100, 200, 300 and 500 ... only for the overlay"). One choice for every
  // chart timeframe; the chart's own ribbon stays 50/250/500 regardless.
  // Monthly draws only what its history can warm (250/500 = 21/42 years), from
  // the whole history since 2026-10-28 (ovHtfView), so where it is listed and
  // not drawn, that instrument's history is too short.
  // Third set (user, 2026-09-28: "one that goes up by 50 all the way to 500").
  // Buttons are named by how many lines they draw ("find a shorter name").
  const OV_SETS = { std: [50, 250, 500], wide: [50, 100, 200, 300, 500],
                    step: [100, 150, 200, 250, 300, 350, 400, 450, 500] };
  // 2026-09-30 (user: "remove the 50MA from the third overlay MAs"): the step
  // set starts at 100, nine lines. Then "100 and 150 ... on daily only": the
  // DAILY overlay starts at 200 (seven lines); Weekly/Monthly keep all nine.
  const OV_SET_NAMES = { std: '3 MA', wide: '5 MA', step: '9 MA' };
  const OV_STEP_SKIP_D = [100, 150];
  function ovSet() { return OV_SETS[tfOverlay.set] ? tfOverlay.set : 'std'; }
  // 2026-10-03 (user: "add a monthly 50ma ... in the overlay"): the MONTHLY
  // overlay keeps its 50 in the 9 MA set too — 50 · 100 · 150 · 200.
  function ovPeriods(tf) {
    const ps = OV_SETS[ovSet()];
    if (ovSet() !== 'step') return ps;
    if (tf === 'D') return ps.filter(p => !OV_STEP_SKIP_D.includes(p));
    if (tf === 'M') return [50, ...ps];
    return ps;
  }
  function ovPeriodsTxt(tf) {
    const ps = ovPeriods(tf);
    if (ovSet() !== 'step' || ps.length <= 4) return ps.join(' · ');
    return `every 50, ${ps[0]} to ${ps[ps.length - 1]}`;
  }
  function ovHtfChoices() { return OV_HTF_ALL.filter(([tf]) => tf !== timeframe && (tf !== 'D' || tabTfs('charts').includes('D'))); }
  // PER TIMEFRAME, EVERY INSTRUMENT (user, 2026-11-16: "daily must apply
  // across all charts but never affect other time frames. Same to monthly and
  // hourly"). Each chart timeframe keeps its own switches in
  // `tfOverlay.htf[tf]`, shared by every instrument on that timeframe; turning
  // one on over Daily changes nothing on 1H or Monthly. (v640/v641 briefly
  // shared one set across timeframes in `htfOn`; that key is dropped and the
  // per-timeframe choices it left untouched are read again.)
  function ovSel() {
    const all = tfOverlay.htf || (tfOverlay.htf = {});
    // v432 stored one flat {W: true, M: true} for every chart — not a
    // per-timeframe object, so it is dropped here rather than misread.
    if (!all[timeframe] || typeof all[timeframe] !== 'object') all[timeframe] = {};
    return all[timeframe];
  }
  function ovHtfOn(tf) { return !!ovSel()[tf] && ovHtfChoices().some(([t]) => t === tf); }
  function ovAny() { return ovHtfChoices().some(([tf]) => ovHtfOn(tf)); }
  // The bundle to load for the overlay: the Daily one on an intraday chart
  // whenever any line is switched on (it carries Weekly and Monthly too); none
  // on Daily, which carries its own.
  // Overlay lines a chart's OWN bundle carries: Daily carries W and M.
  // MONTHLY OVERLAY FROM THE WHOLE HISTORY (user, 2026-10-28: "Add the 500ma
  // and where it shows it show and where it does not it doesn't really
  // matter", "like on the monthly MAs"). The Daily bundle's `mo` is rolled
  // over the 13-year Daily cache, so a Monthly 250 or 500 never warms there.
  // The Monthly chart's own bundle (publish_htf, whole Yahoo history) holds
  // every closed month, so on every chart the overlay rolls its Monthly lines
  // from those closes, then appends the months the Daily feed has that the Monthly job
  // has not published yet, the one in progress included. Labels follow
  // chart_feed._htf_mas: a month by its last day, the one in progress by its
  // newest day. A period the history cannot warm is simply not drawn.
  const OV_ALL_PERIODS = [50, 100, 150, 200, 250, 300, 350, 400, 450, 500];
  function ovWantsDeepMonthly() { return ovHtfOn('M') && timeframe !== 'M'; }
  async function ovLoadHtf(name) {
    const o = ovOtherTf();
    await Promise.all([o && reelLoadChunk(name, o), ovWantsDeepMonthly() && reelLoadChunk(name, 'M')]);
  }
  function ovDeepMonthly(mb, shallow, since) {
    const monthEnd = s => { const d = new Date(Date.parse(s)); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10); };
    const t = mb.t.map(monthEnd), c = mb.c.slice();
    if (shallow && shallow.c && shallow.t) {
      const off = shallow.t.length - shallow.c.length;
      shallow.c.forEach((v, i) => { const ti = shallow.t[off + i]; if (ti > t[t.length - 1]) { t.push(ti); c.push(v); } });
    }
    const periods = OV_ALL_PERIODS.filter(p => p <= c.length);
    if (!periods.length) return null;
    let first = t.findIndex(x => x >= since);
    if (first < 0) return null;
    if (first > 0) first--;
    const roll = p => {
      const out = new Array(c.length).fill(null);
      let sum = 0, run = 0;
      c.forEach((v, j) => {
        if (v == null) { sum = 0; run = 0; return; }
        sum += v; run++;
        if (run > p) { sum -= c[j - p]; run = p; }
        if (run === p) out[j] = sum / p;
      });
      return out.slice(first);
    };
    return { t: t.slice(first), p: periods, m: periods.map(roll), c: c.slice(-periods[periods.length - 1]) };
  }
  // `hb` (the bundle carrying the overlay's W/M lines) with its Monthly lines
  // swapped for the whole-history ones once the Monthly chart is loaded.
  function ovHtfView(name, hb, b) {
    const mb = ovWantsDeepMonthly() && reelCachedBundle(name, 'M');
    if (!hb || !mb || !mb.c || !mb.c.length) return hb;
    const since = (hb.mo && hb.mo.t && hb.mo.t[0]) || String((b._src || b).t[0]).slice(0, 10);
    const memo = mb._ovDeep;
    let mo = memo && memo.shallow === hb.mo && memo.since === since ? memo.mo : undefined;
    if (mo === undefined) { mo = ovDeepMonthly(mb, hb.mo, since); mb._ovDeep = { shallow: hb.mo, since, mo }; }
    return mo ? Object.assign(Object.create(hb), { mo }) : hb;
  }
  // Every other chart takes its overlay lines from the Daily bundle.
  function ovOtherTf() {
    if (timeframe === 'D') return null;
    return ovHtfChoices().some(([tf]) => ovHtfOn(tf)) ? 'D' : null;
  }
  function ovApplyVars() {
    const st = document.documentElement.style;
    OV_HTF_ALL.forEach(([tf]) => st.setProperty(`--ov-o${tf}-ma`, String(ovLayer('o' + tf).ma / 100)));
    st.setProperty('--ov-oP-ma', String(ovLayer('oP').ma / 100));
    tabTfs('charts').forEach(tf => {
      const l = ovLayer(tf);
      OV_PARTS.forEach(([k]) => st.setProperty(`--ov-${tf}-${k}`, String(l[k] / 100)));
      st.setProperty(`--ov-${tf}-grid`, String(l.grid / 100));
      st.setProperty(`--ov-${tf}-band`, String(gridBand(tf) / 100 * OV_BAND_MAX));
      st.setProperty(`--ov-${tf}-band-color`, gridShade(tf).color);
      st.setProperty(`--ov-${tf}-rib`, String(ribShade(tf).lvl / 100 * RIB_MAX));
    });
  }
  ovApplyVars();
  // A bundle already in the cache, or null — the synchronous read the renderer
  // needs; reelPaint and chartFullOpen load it before painting.
  // Monthly is published by its own job (tools/publish_htf.py), with its own
  // name -> chunk map in chart/M/index.json. It never falls back to the shared
  // map: chunks grouped differently must not draw as current.
  const OWN_INDEX_TFS = new Set(['M', 'Y']);   // Yearly too (2026-11-23), same job
  function reelChunkId(name, tf) {
    if (LIVE_ONLY_TFS.has(tf)) return name;   // one instrument each
    const idx = OWN_INDEX_TFS.has(tf) ? reel.tfIndex.get(tf) : reel.index;
    return idx && idx.chunks ? idx.chunks[name] : undefined;
  }
  // The last one had stands in while a new publish is fetched, or cannot be: the
  // overlay lines vanished on any repaint in between (user, 2026-12-29: "They
  // should permanently be there"). The overlay only; kept for the last few charts.
  const ovKept = new Map(), OV_KEEP = 12;
  function reelCachedBundle(name, tf) {
    const cid = reelChunkId(name, tf), key = tf + '|' + name;
    const data = cid !== undefined && reel.chunks.get(tf + ':' + cid), got = data && data[name];
    if (!got) return ovKept.get(key) || null;
    if (ovKept.get(key) !== got) {
      ovKept.delete(key); ovKept.set(key, got);
      if (ovKept.size > OV_KEEP) ovKept.delete(ovKept.keys().next().value);
    }
    return got;
  }
  function ovLayerStyle(tf, part) {
    return `style="opacity:var(--ov-${tf}-${part},1)"`;
  }

  // The overlay: MOVING AVERAGES ONLY (user, 2026-09-28: "make the overlay to
  // only have MAs from the daily") — no Daily range boxes, no Daily drawings.
  // The Daily ribbon on the intraday charts and, each switched on separately,
  // the Weekly and Monthly 50/250/500 (where warm) on every chart — Weekly thicker
  // than Daily, Monthly thickest of all ("make the weekly MAs thicker", "the
  // monthly with a 50MA thicker than them all"). Weekly and Monthly ride in
  // the Daily bundle (`w`, `mo`, chart_feed._htf_mas) because the ~5 years of
  // Daily bars shipped cannot warm a Weekly MA500 or a Monthly MA50.
  // `htf` = the Daily bundle that carries them (the chart itself on Daily).
  // Returns { under, draw }: `under` sits beneath the base price.
  function reelOverlaySvg(ob, htf, b, L, sc, bw) {
    const src  = b._src || b;
    const from = b._from || 0;
    const bt   = reelBarTimes(src);
    const n    = bt.length;
    const baseDur = OV_TF_MS[timeframe] || OV_TF_MS.D;
    if (!n) return { under: '', draw: '' };

    // x of an instant: the base bar it falls in, plus how far through that bar.
    // A gap between base bars (a night, a weekend) is not stretched across — the
    // fraction is capped at one bar, so an instant in the gap sits on the edge.
    const xT = t => {
      if (!isFinite(t) || t < bt[0]) return null;
      let lo = 0, hi = n - 1;
      if (t >= bt[hi]) lo = hi;
      else while (hi - lo > 1) { const m = (lo + hi) >> 1; if (bt[m] <= t) lo = m; else hi = m; }
      const step = lo < n - 1 ? Math.min(bt[lo + 1] - bt[lo], baseDur) : baseDur;
      let frac = (t - bt[lo]) / (step || baseDur);
      if (lo < n - 1) frac = Math.min(1, frac);
      return L.x0 + (lo - from + frac) * bw;
    };
    const inView = x => x != null && x >= L.x0 - bw * 2 && x <= L.x1 + bw * 2;
    const lblYs = [], edges = [];

    // One ribbon: each MA point at the CLOSE of the day it belongs to (a
    // Daily bar's own day; a Weekly MA on its week's Friday), slope-coloured
    // like the base ribbon but long-dashed, its period tagged at the right end
    // so a D50 is never read as this chart's own 50.
    // `hold`: a Weekly/Monthly value stands until its period closes (the one
    // in progress is not shipped), so the last closed value is carried flat to
    // the newest bar instead of the line stopping at last Friday / month end.
    const lastX = L.x0 + (n - from) * bw;
    // `colour`: one fixed stroke for the whole family (Daily blue, Weekly
    // orange, Monthly black (style.css --reel-ov-*) — user, 2026-10-20: the
    // Daily lines and this chart's own three were both black/red by slope and
    // only the dash told them apart). Left out, the line keeps the slope colours.
    const ribbonSvg = (times, mi, periods, series, tag, width, dash, hold, colour) => {
      let ribbon = '', labels = '';
      for (let k = series.length - 1; k >= 0; k--) {
        const P = series[k].map((v, j) => {
          if (v == null) return null;
          const t = times[mi ? mi[j] : j] + OV_TF_MS.D;
          // Closed before this chart's first bar: placed to its left (1m holds a
          // week of bars, a day on crypto), unless the reader is back there.
          const x = xT(t) ?? (t < bt[0] && from >= 0 ? L.x0 - (from + (bt[0] - t) / baseDur) * bw : null);
          return x == null ? null : { x, v };
        });
        const tail = P[P.length - 1];
        if (hold && tail && lastX > tail.x + 1) P.push({ x: lastX, v: tail.v });
        // Keep the visible stretch plus one point either side, so the line
        // runs to the edge instead of stopping short of it.
        let a = -1, z = -1;
        P.forEach((p, j) => { if (p && inView(p.x)) { if (a < 0) a = j; z = j; } });
        // Or it crosses the whole window between two closes: a 1m window is hours
        // wide, and the Daily MAs were missing there (user, 2026-12-29).
        if (a < 0) a = z = P.findIndex((p, j) => p && P[j + 1] && p.x < L.x0 && P[j + 1].x > L.x1);
        if (a < 0) continue;
        a = Math.max(0, a - 1); z = Math.min(P.length - 1, z + 1);
        // The line's prices across the window; all past one edge, it is named
        // there (ovEdgeSvg).
        const xr = Math.min(L.x1, lastX), vs = [];
        for (let j = a; j <= z; j++) {
          const p = P[j], q = P[j + 1];
          if (p && p.x >= L.x0 && p.x <= xr) vs.push(p.v);
          if (p && q && j < z) for (const x of [L.x0, xr]) if (p.x < x && q.x >= x) vs.push(p.v + (q.v - p.v) * (x - p.x) / (q.x - p.x));
        }
        const up = vs.every(v => v > sc.hi);
        if (vs.length && (up || vs.every(v => v < sc.lo))) edges.push({ tag, p: periods[k], v: vs[vs.length - 1], up, colour });
        let run = [], down = null, prev = null, before = null, firstVis = null;
        // Slope colour over 10 of the overlay's own bars, as the base ribbon
        // (only Monthly is slope-coloured; Daily/Weekly have fixed colours).
        const falling = colour ? [] : modules.chartReadability.maFalling(series[k], mi, MA_SLOPE_BARS);
        const flush = () => {
          if (run.length >= 2) ribbon += `<polyline class="reel-overlay-ma" points="${run.join(' ')}" fill="none" stroke="${colour || (down ? 'var(--sell)' : 'var(--reel-ma-up)')}" stroke-width="${width.toFixed(1)}" stroke-dasharray="${dash}" stroke-linecap="round" stroke-opacity=".95"/>`;
          run = [];
        };
        for (let j = a; j <= z; j++) {
          const p = P[j];
          if (!p) { flush(); prev = null; down = null; continue; }
          const pt = p.x.toFixed(1) + ',' + sc.y(p.v).toFixed(1);
          if (p.x < L.x0) before = p;
          else if (!firstVis && (before || p.x <= L.x1)) firstVis = p;
          if (prev == null) { run = [pt]; prev = p.v; continue; }
          const d = falling[j] ?? p.v < prev;
          if (down === null) down = d;
          else if (d !== down) { run.push(pt); flush(); run = [pt]; down = d; prev = p.v; continue; }
          run.push(pt); prev = p.v;
        }
        flush();
        // Label at the FAR LEFT (user, 2026-09-28: "keep the MA labels to the
        // far left like how price is on the right"): where the line crosses
        // the left edge, or where it starts if it starts inside the chart.
        if (firstVis) {
          let v = firstVis.v, x = firstVis.x;
          if (before && firstVis.x > before.x) {
            v = before.v + (firstVis.v - before.v) * (L.x0 - before.x) / (firstVis.x - before.x);
            x = L.x0;
          }
          const y = sc.y(v);
          // Plain text, no background (user, 2026-09-27), lifted clear of the
          // line by its own thickness.
          const lift = 12 + width / 2;
          if (y > L.py0 + 26 && y < L.py1 - 4 && !lblYs.some(u => Math.abs(u - y) < 30) && lblYs.push(y)) labels +=
            `<text x="${(x + 6).toFixed(1)}" y="${(y - lift).toFixed(1)}" class="reel-ov-lbl" text-anchor="start">${tag}${periods[k]}</text>`;
        }
      }
      return ribbon + labels;
    };

    const dW = 4.2 * ovMaW('D');
    // The width scales the Weekly and Monthly down from the 10px floor too.
    const wW = Math.max(10, dW * 1.8) * Math.min(1, ovMaW('D'));

    // Projected lines (see ovProj). Future instants are placed at the chart's
    // own average time per bar, nights and weekends included — the same rule
    // the grid uses for its future lines, so a projection ends on its line.
    const pj = ovProj();
    const horizon = pj.on ? ovProjEnd(bt[n - 1]) : 0;
    const avgMs = n > 1 ? Math.max(1, (bt[n - 1] - bt[0]) / (n - 1)) : baseDur;
    const xF = t => t <= bt[n - 1] ? xT(t) : L.x0 + (n - 1 - from) * bw + (t - bt[n - 1]) / avgMs * bw;
    // One projected line: from (x0, v0) through each future period's close.
    const projSvg = (x0, vals, timeOf, width, colour) => {
      const pts = [[x0, vals[0]]];
      for (let k = 1; k < vals.length; k++) {
        const x = xF(timeOf(k));
        if (x > pts[pts.length - 1][0]) pts.push([x, vals[k]]);
      }
      if (pts.length < 2 || pts[0][0] > L.x1 + bw) return '';
      // Dots, round caps — clearly not the line it continues.
      const dash = `${(width * 0.15).toFixed(1)} ${(width * 2).toFixed(1)}`;
      let out = '', run = [], down = null;
      const flush = () => {
        if (run.length >= 2) out += `<polyline points="${run.join(' ')}" fill="none" stroke="${colour || (down ? 'var(--sell)' : 'var(--reel-ma-up)')}" stroke-width="${width.toFixed(1)}" stroke-dasharray="${dash}" stroke-linecap="round"/>`;
        run = [];
      };
      pts.forEach(([x, v], j) => {
        const pt = x.toFixed(1) + ',' + sc.y(v).toFixed(1);
        if (!j) { run = [pt]; return; }
        const d = v < pts[j - 1][1] - 1e-12;
        if (down === null) down = d;
        else if (d !== down) { run.push(pt); flush(); run = [pt]; down = d; return; }
        run.push(pt);
      });
      flush();
      return out;
    };
    const projG = inner => inner ? `<g class="reel-ov-proj" ${ovLayerStyle('oP', 'ma')}>${inner}</g>` : '';
    const lastXp = L.x0 + (n - from) * bw;
    let under = '';
    // Monthly all black, rising or falling (user, 2026-12-26: "just make monthly
    // black"); orange from 2026-11-04, the colour Weekly has now.
    const OV_COLOUR = { D: 'var(--reel-ov-d)', W: 'var(--reel-ov-w)', M: 'var(--reel-ov-m)' };
    // Weekly as thick as Monthly (user, 2026-11-29: "Make the week overlay ma
    // same size as monthly"); Monthly drawn first, so Weekly sits on top.
    [['M', 'mo', wW * 1.6], ['W', 'w', wW * 1.6]].forEach(([tf, key, width]) => {
      const h = htf && ovHtfOn(tf) && htf[key];
      if (!h || !h.m || !h.m.length) return;
      const ht = reelBarTimes(h);
      const want = ovPeriods(tf);
      const ks = h.p.map((p, k) => want.includes(p) ? k : -1).filter(k => k >= 0);
      if (!ks.length) return;
      // Period k after the last one closes: a week on its Friday, a month
      // on its last day — placed at that day's close, like the line itself.
      const tl = ht[ht.length - 1], dl = new Date(tl);
      const end = tf === 'W'
        ? (k => tl + (((5 - dl.getUTCDay() + 7) % 7) + 7 * k) * 864e5 + 864e5)
        : (k => Date.UTC(dl.getUTCFullYear(), dl.getUTCMonth() + 1 + k, 1));
      // THE PERIOD IN PROGRESS, PRO RATA (user, 2026-11-04, BTCUSD 1H: "The
      // monthly 250ma has this funny bend on the one day overlap all chart
      // have it"). The feed's last point is the week / month still open,
      // valued as if it closed at today's price and dated today (_htf_mas).
      // Drawn at today, the whole period's MA step appeared within the few
      // days since the last close: a kink up or down at the right edge. Every
      // other point sits at its period's CLOSE, so this one belongs at the
      // period's end too; at today the line shows the elapsed share of that
      // step (4 Nov: 4/30 of November's), a straight continuation. A closed
      // last point (today is the period end) is left as it is.
      const n2 = ht.length;
      const frac = n2 > 1 ? Math.max(0, Math.min(1, (tl - ht[n2 - 2]) / (end(0) - OV_TF_MS.D - ht[n2 - 2]))) : 1;
      const series = ks.map(k => {
        const m = h.m[k], a = m[m.length - 2], z = m[m.length - 1];
        if (frac >= 1 || m.length < 2 || a == null || z == null) return m;
        const out = m.slice(); out[out.length - 1] = a + (z - a) * frac;
        return out;
      });
      let proj = '';
      if (pj.on && h.c && h.c.length) {
        const pw = (tf === 'W' ? 10 : 16) * pj.w;
        ks.forEach((k, j) => {
          // vals[k] = the MA at the close of period k (0 = the one in
          // progress). The projection starts where the line ends (the pro
          // rata value) and reaches vals[0] at the period's close.
          const vals = ovProjVals(h.c, h.p[k], j => end(j) > horizon);
          const from = series[j][series[j].length - 1];
          if (vals) proj += projSvg(lastXp, [from == null ? vals[0] : from, ...vals], j => end(j - 1), pw, OV_COLOUR[tf]);
        });
      }
      under += `<g class="reel-ov" ${ovLayerStyle('o' + tf, 'ma')}>${ribbonSvg(ht, null, ks.map(k => h.p[k]), series, tf, width, `${Math.round(width * 2.4)} ${Math.round(width * 1.1)}`, true, OV_COLOUR[tf])}${projG(proj)}</g>`;
    });
    if (ob && ob.m && ob.m.length) {
      const { ot, mi, ps, ms } = ovDailyLines(ob);
      let proj = '';
      if (pj.on && ob.c && ot.length > 1) {
        // A trading day's calendar length, from the last ~60 days (1.4 for a
        // stock that skips weekends, 1 for crypto).
        const tD = ot[ot.length - 1], a = Math.max(0, ot.length - 61);
        const step = (tD - ot[a]) / Math.max(1, ot.length - 1 - a);
        const at = k => tD + OV_TF_MS.D + k * step;
        const x0 = xT(at(0));
        ps.forEach(p => {
          const vals = ovProjVals(ob.c, p, k => at(k) > horizon);
          if (vals && x0 != null) proj += projSvg(x0, vals, k => at(k), 10 * pj.w, OV_COLOUR.D);
        });
      }
      // DRAWN LIKE THE WEEKLY (user, 2026-11-04: "Make the daily over lay the
      // same as the weekly but still blue"): the Weekly's width, its long
      // dash in proportion to that width, the last closed value carried flat
      // to the newest bar, and the Weekly's projection width. Colour stays
      // blue (--reel-ov-d). It was thinner (dW), dashed 14/9 or 18/10, and
      // stopped at the last daily close. Since 2026-12-12 (user: "Make the
      // daily overlay same size as monthly and weekly") at their width,
      // wW * 1.6 (was wW); the dash follows the width.
      const dWide = wW * 1.6;
      under += `<g class="reel-ov" ${ovLayerStyle('oD', 'ma')}>${ribbonSvg(ot, mi, ps, ms, 'D', dWide, `${Math.round(dWide * 2.4)} ${Math.round(dWide * 1.1)}`, true, OV_COLOUR.D)}${projG(proj)}</g>`;
    }
    return { under, draw: '', edges, lblYs: lblYs.map(y => y - 12 - wW * 0.8) };
  }

  // OVERLAY LINES OFF THE SCREEN, 1m / 5m / 15m (user, 2026-12-29: "you can add
  // them"): these charts are zoomed in so close that most overlay MAs lie above
  // or below. The nearest Daily, Weekly and Monthly one each way is named at that
  // edge, nearest to price first, in its line's colour and contrast.
  const OV_EDGE_TFS = ['1m', '2m', '5m', '10m', '15m'];
  function ovEdgeSvg({ edges, lblYs }, L, drawn) {
    if (!OV_EDGE_TFS.includes(timeframe)) return '';
    // Text the drawings put at the left edge (ladder %, channel widths).
    const taken = [...lblYs, ...[...drawn.matchAll(/<text x="([\d.]+)" y="(-?[\d.]+)"(?![^>]*text-anchor="end")/g)]
      .filter(m => +m[1] < L.x0 + 260).map(m => +m[2])];
    return [true, false].map(up => {
      const near = {};
      edges.filter(e => e.up === up).forEach(e => { const m = near[e.tag]; if (!m || (up ? e.v < m.v : e.v > m.v)) near[e.tag] = e; });
      // From the edge inwards, furthest first, stepping past text already there
      // (where text fills the side, over it: at the edge beats off the chart).
      let y = up ? L.py0 - 4 : L.py1 + 24;
      return Object.values(near).sort((a, b) => up ? b.v - a.v : a.v - b.v).map(e => {
        const step = up ? 32 : -32;
        let k = 1;
        while (k <= 8 && taken.some(u => Math.abs(u - y - k * step) < 30)) k++;
        y += (k <= 8 ? k : 1) * step;
        return `<text x="${L.x0 + 6}" y="${y.toFixed(1)}" class="reel-ov-edge" fill="${e.colour}" ${ovLayerStyle('o' + e.tag, 'ma')}>${e.tag}${e.p} ${reelFmtPrice(e.v)} ${up ? '↑' : '↓'}</text>`;
      }).join('');
    }).join('');
  }

  // The switched-on Daily MA lines of a Daily bundle: times, sample indices,
  // periods and series. A period the bundle does not ship (100/200/300) is
  // rolled here from its own closes, sampled at the same points as the
  // shipped lines.
  function ovDailyLines(ob) {
    const ot = reelBarTimes(ob);
    const mi = ob.mi || ob.m[0].map((_, j) => Math.min(j * (ob.ms || 1), ot.length - 1));
    const ps = [], ms = [];
    ovPeriods('D').forEach(p => {
      const k = ob.p.indexOf(p);
      if (k >= 0) { ps.push(p); ms.push(ob.m[k]); return; }
      const cm = ob._cma || (ob._cma = {});
      if (!cm[p]) cm[p] = reelRollingAt(ob.c, p, mi);
      if (cm[p].some(v => v != null)) { ps.push(p); ms.push(cm[p]); }
    });
    return { ot, mi, ps, ms };
  }

  // Simple moving average of `c` over `p` bars, read at the bar indices `at`.
  function reelRollingAt(c, p, at) {
    const pre = [0];
    let bad = [0];
    for (let i = 0; i < c.length; i++) {
      pre.push(pre[i] + (c[i] == null ? 0 : c[i]));
      bad.push(bad[i] + (c[i] == null ? 1 : 0));
    }
    return at.map(i => {
      if (i + 1 < p) return null;
      if (bad[i + 1] - bad[i + 1 - p]) return null;
      return (pre[i + 1] - pre[i + 1 - p]) / p;
    });
  }


  // The timeframe pill's text: "1H +D·W" while the overlay draws anything.
  function reelTfTagHtml() {
    // The timeframe's full name and nothing else (user, 2026-11-13: "write
    // full name and remove the blue letters"): "Hourly", not "1H +D·W·M".
    // Which overlays are on is shown in the menu the button opens.
    const t = tfMeta();
    return `${escText(t.name || t.label)}<i class="reel-tf-caret">▾</i>`;
  }

  // The overlay part of the timeframe menu: the switch, then the shown chart's
  // sliders, the Daily MAs (intraday charts), and a Weekly and a Monthly switch.
  function reelWeightMenu(key, label) {
    const selected = modules.chartReadability.level((tfOverlay[key] || {})[timeframe]);
    return `<div class="reel-ov-block"><div class="reel-ov-row reel-ov-maw"><span>${label}</span><div class="reel-ov-maw-btns" role="group" aria-label="${label} thickness">${modules.chartReadability.levels.map(([v, text]) =>
      `<button class="reel-tf-opt reel-ov-maw-btn${selected === v ? ' on' : ''}" data-act="chart-weight" data-part="${key}" data-v="${v}" aria-pressed="${selected === v}">${text}</button>`).join('')}</div></div></div>`;
  }
  function reelOvMenuHtml() {
    const g = ovLayer(timeframe).grid;
    const slider = (tf, k, lbl, name) => {
      const v = ovLayer(tf)[k];
      return `<label class="reel-ov-row"><span>${lbl}</span><input type="range" min="0" max="100" step="5" value="${v}" data-ov-tf="${tf}" data-ov-part="${k}" aria-label="${name} ${lbl} contrast"><b>${v}%</b></label>`;
    };
    let h = reelWeightMenu('nativeW', 'Chart MAs') + reelWeightMenu('gridW', 'Grid lines') + `<div class="reel-ov-sep"></div>
      <div class="reel-ov-block"><label class="reel-ov-row"><span>Grid</span><input type="range" min="0" max="100" step="5" value="${g}" data-ov-tf="${timeframe}" data-ov-part="grid" aria-label="${TF_BY_CODE[timeframe].label} grid line contrast"><b>${g}%</b></label></div>
      <div class="reel-ov-block"><div class="reel-ov-title">Overlay MAs<span>on every ${TF_BY_CODE[timeframe].label} chart</span></div>
        <div class="reel-ov-row reel-ov-maw"><span>MA set</span><div class="reel-ov-sets">${Object.entries(OV_SETS).map(([k, ps]) =>
          `<button class="reel-ov-set${ovSet() === k ? ' on' : ''}" data-act="ov-set" data-v="${k}" title="${ps.join(' · ')}">${OV_SET_NAMES[k]}</button>`).join('')}</div></div></div>`;
    // One switch per higher timeframe, thinnest first.
    ovHtfChoices().forEach(([tf, name, periods, weight]) => {
      const on = ovHtfOn(tf);
      h += `<div class="reel-ov-block"><button class="reel-tf-opt reel-ov-switch reel-ov-htf${on ? ' on' : ''}" role="menuitemcheckbox" aria-checked="${on}" data-act="ov-htf" data-tf="${tf}">
          <span>${name}<i>${ovPeriodsTxt(tf)}</i></span><i class="reel-ov-knob" aria-hidden="true"></i></button>` +
        (on ? slider('o' + tf, 'ma', 'MAs', name) : '') + '</div>';
    });
    if (!ovAny()) return h;
    // One width for the whole overlay: it scales all three together, so the
    // Daily < Weekly < Monthly order always holds.
    h += `<div class="reel-ov-block"><div class="reel-ov-row reel-ov-maw"><span>Width</span><div class="reel-ov-maw-btns">${OV_MA_WIDTHS.map(([v, lbl]) =>
      `<button class="reel-tf-opt reel-ov-maw-btn${ovMaW('D') === v ? ' on' : ''}" data-act="ov-maw" data-tf="D" data-v="${v}">${lbl}</button>`).join('')}</div></div></div>`;
    // Projected MAs: switch, then its own lightness and width.
    const pj = ovProj();
    h += `<div class="reel-ov-block"><button class="reel-tf-opt reel-ov-switch reel-ov-htf reel-ov-proj-sw${pj.on ? ' on' : ''}" role="menuitemcheckbox" aria-checked="${pj.on}" data-act="ov-proj">
        <span>Projected MAs<i>price held · to end of next ${OV_PROJ_DIV[timeframe] || 'year'}</i></span><i class="reel-ov-knob" aria-hidden="true"></i></button>` +
      (pj.on ? slider('oP', 'ma', 'Lightness', 'Projected MAs') +
        `<div class="reel-ov-row reel-ov-maw"><span>Width</span><div class="reel-ov-maw-btns">${OV_MA_WIDTHS.map(([v, lbl]) =>
          `<button class="reel-tf-opt reel-ov-maw-btn${pj.w === v ? ' on' : ''}" data-act="ov-pjw" data-v="${v}">${lbl}</button>`).join('')}</div></div>` : '') + '</div>';
    const shown = TF_BY_CODE[timeframe].label;
    h += `<div class="reel-ov-block"><div class="reel-ov-title">${shown}<span>shown · editable</span></div>` +
      OV_PARTS.map(([k, lbl]) => slider(timeframe, k, lbl, shown)).join('') + '</div>';
    return h;
  }

  // Overlay switched on or off: every drawn chart repaints (loading the other
  // timeframe first), and the pills say what they show.
  async function ovRefresh() {
    document.querySelectorAll('.reel-tf-tag').forEach(t => { t.innerHTML = reelTfTagHtml(); });
    const full = chartFullEl();
    const host = full && full.classList.contains('open') && full.querySelector('.reel-chart');
    if (host && host._reelCtx) {
      await ovLoadHtf(chartFullName);
      reelRepaint(host);
    }
  }

  // ── Data access ──────────────────────────────────────────────────────

  // The publish whose bundles this page is holding — summary.fetched_at, set by
  // reelInvalidateCache below. It goes on the URL as well as in the cache key:
  // chunks are served `public, max-age=900`, and the `?v=` the publisher bakes
  // into these URLs only moves on a UI DEPLOY, which the data pipeline never
  // does. Between deploys the URL was a constant, so a fetch issued minutes
  // after a publish could still be answered from the browser's own 15-minute
  // copy. Stamping the publish on index and chunks alike keeps them the matched
  // pair they have to be, and makes a new publish a new URL.
  let reelDataVersion = '';

  function reelStamp(url) {
    return url + (url.indexOf('?') < 0 ? '?' : '&') + 'd=' + encodeURIComponent(reelDataVersion);
  }

  // Drop every cached chart bundle when a new publish lands.
  //
  // reel.chunks and reel.index are memoised for the life of the PAGE, and
  // nothing ever dropped them. That is right between publishes and wrong across
  // one: loadAll() re-fetches every other feed — on its 4-hourly timer, on the
  // stale-banner retry, on a tab becoming visible — and then calls renderAll(),
  // which rebuilds the reel from these same cached bundles. So the charts
  // redrew the data the page had at LAUNCH for as long as it stayed open, and
  // an installed PWA stays open for days.
  //
  // Daily, 3-Day and Weekly hid this: their newest bar only moves once a
  // session, so a launch snapshot was usually right by accident. 10m is rebuilt
  // by every run, roughly an hour apart, so it was always the launch snapshot
  // and never moved — which is exactly how it was reported.
  function reelInvalidateCache(stamp) {
    stamp = String(stamp || '');
    if (!stamp || stamp === reelDataVersion) return;
    reelDataVersion = stamp;
    reel.chunks.clear();
    reel.inflight.clear();
    reel.index = null;
    reelIndexPromise = null;
    reel.tfIndex.clear();
    reelTfIndexPromises.clear();
    reelFormingPromises.clear();
  }

  // The month / year in progress (chart_feed.forming_feed, written by every
  // hourly run; user, 2026-11-26: "Yes monthly can also show progress").
  // Monthly and Yearly chunks are published only by publish_htf (3rd-5th of
  // the month), so their own copy of the period in progress is days old or
  // missing. Missing reads as empty: the chart shows its closed bars alone.
  const FORMING_FEED_TFS = new Set(['M', 'Y']);
  const reelFormingPromises = new Map();
  function reelLoadFormingFeed(tf) {
    if (!reelFormingPromises.has(tf)) {
      reelFormingPromises.set(tf, fetchJson(reelChunkUrl(tf, 'forming'), null)
        .then(j => (j && j.data) || {}).catch(() => ({})));
    }
    return reelFormingPromises.get(tf);
  }
  // One feed entry onto a closed-bars bundle: `prev` as a closed bar while the
  // bundle has not got it yet (from the 1st until publish_htf runs), then the
  // period in progress as `forming`, the shape yearly_bundle gives it, with its
  // MA points from the closes before it. reelDisplayBundle draws it and moves
  // it with the live price, as on Yearly.
  function reelWithFeedForming(bundle, f) {
    if (!bundle || !f || !Array.isArray(bundle.t) || !bundle.t.length || !Array.isArray(bundle.c)) return bundle;
    const maAt = (closes, c) => (bundle.p || []).map(per => closes.length >= per - 1
      ? (closes.slice(closes.length - (per - 1)).reduce((a, v) => a + v, 0) + c) / per : null);
    const ohlc = x => x && ['o', 'h', 'l', 'c'].every(k => Number.isFinite(x[k]));
    let b = bundle;
    const p = f.prev;
    if (ohlc(p) && p.t > b.t[b.t.length - 1] && p.t < f.t) {
      const n = b.t.length, m = maAt(b.c, p.c);
      const mi = b.mi || (b.m || [[]])[0].map((_, j) => Math.min(j * (b.ms || 1), n - 1));
      b = reelCopyForAppend(b, { t: [...b.t, p.t], o: [...b.o, p.o], h: [...b.h, p.h], l: [...b.l, p.l], c: [...b.c, p.c],
            mi: [...mi, n], m: (b.m || []).map((s, i) => [...s, m[i] ?? s[s.length - 1]]) });
      if (Array.isArray(bundle.v)) b.v = [...bundle.v, Number.isFinite(p.v) ? p.v : 0];
    }
    if (!ohlc(f) || !(f.t > b.t[b.t.length - 1])) return b;
    const own = b.forming;
    if (own && own.t === f.t && String(own.asof || '') >= String(f.asof || '')) return b;
    const rest = { ...f };
    delete rest.prev;
    return { ...b, forming: { ...rest, m: maAt(b.c, f.c) } };
  }

  // Crypto straight from its exchange, whose bars the Worker failed to get
  // (2026-12-28). null: not crypto, or it failed; then the Worker is asked.
  async function exchangeBars(sym, tf, from) {
    const urls = modules.livePrices.exchangeUrls(sym, tf, from);
    if (!urls || !urls.length) return null;
    try {
      const signal = AbortSignal.timeout(10000);
      const pages = await Promise.all(urls.map(async u => {
        const r = await fetch(u, { cache: 'no-store', signal });
        if (!r.ok) throw new Error('Exchange answered ' + r.status);
        return r.json();
      }));
      const rows = modules.livePrices.parseHist(sym, pages, LIVE_BARS_TFS[tf] / 1000);
      return rows.length ? rows : null;
    } catch (err) { console.warn('[bars] exchange, trying the relay:', sym, err); return null; }
  }

  // 1m AND 5m (user, 2026-12-28): the hourly run does not build them. The
  // open chart's bars come from the cron Worker's /hist (crypto: its exchange), on quotes.json's level
  // (`b`), and reelFillLiveBars then adds the new ones. A failure is not kept,
  // so opening the chart again asks again. Charts only: nothing else reads them.
  async function reelHistRows(name, tf, from) {
    const q = quotesData && quotesData.q && quotesData.q[name];
    if (!q || !q.y) return null;
    // A currency index: its seven or eight pairs' own 1m or 2m bars (5m bars for
    // 5m and 10m), as many as the chart keeps. All of them or none, each asked twice.
    const parts = modules.livePrices.currencyParts(q.y);
    if (parts) {
      if (!q.k) return null;
      const [ask, step, days] = { '1m': ['1m', 60, 4], '2m': ['2m', 120, 8], '5m': ['10m', 300, 18], '10m': ['10m', 300, 35] }[tf];
      const since = from || Math.floor(Date.now() / 1000) - days * 86400;
      const get = sym => histAsk(sym, ask, since, step);
      const lists = await Promise.all(parts.map(([sym]) => get(sym).catch(() => get(sym))));
      return modules.livePrices.currencyRows(parts, lists, q.k, LIVE_BARS_TFS[tf] / 1000, 1800 / step);
    }
    const direct = await exchangeBars(q.y, tf, from);
    if (direct) return direct;
    return histAsk(q.y, tf, from, LIVE_BARS_TFS[tf] / 1000);
  }
  async function histAsk(sym, tf, from, len) {
    const res = await fetch(WL_HIST_URL + '?s=' + encodeURIComponent(sym) + '&i=' + tf + (from ? '&from=' + from : ''),
      { cache: 'no-store', signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error('Bars unavailable');
    return modules.livePrices.parseHist(sym, await res.json(), len);
  }
  async function reelLoadLive(name, tf, key, ver) {
    try {
      // A chart can open before quotes.json has landed.
      for (let i = 0; i < 80 && !quotesData; i++) await new Promise(r => setTimeout(r, 100));
      const rows = await reelHistRows(name, tf), q = quotesData && quotesData.q[name];
      const b = rows && modules.livePrices.histBundle(rows, LIVE_BARS_TFS[tf] / 1000, q.b || 0);
      if (!b || q.p > 0 && Math.abs(b.forming.c / q.p - 1) > LIVE_FORMING_BAND) return {};
      liveOwnClock(b, name, tf);
      const data = { [name]: b };
      if (ver === reelDataVersion) {
        reel.chunks.set(key, data);
        liveBars.set(liveBarsKey(name, tf), { at: Date.now(), bars: rows.slice(-30) });
        liveBarsAsked.set(liveBarsKey(name, tf), Date.now());
      }
      return data;
    } catch (_) { return {}; }
    finally { reel.inflight.delete(key); }
  }

  function reelChunkUrl(tf, cid) {
    return reelStamp('/api/chart/' + tf + '/' + cid);
  }

  let reelIndexPromise = null;
  function reelLoadIndex() {
    // Memoise the PROMISE, not just the result: the first two cards paint
    // concurrently and both would sail past an `if (reel.index)` check while
    // the first fetch was still in flight.
    if (reel.index) return Promise.resolve(reel.index);
    if (!reelIndexPromise) {
      // Captured, not re-read in the callback: a publish can land while this is
      // in flight, and an index that describes the previous one must not be
      // seeded into a cache that has already been cleared for the new one.
      const ver = reelDataVersion;
      reelIndexPromise = fetchJson(reelStamp('/api/chart-index'),
        { chunk_size: 10, bars: REEL_BARS_FALLBACK, chunks: {} })
        .then(idx => { if (ver === reelDataVersion) reel.index = idx; return idx; });
    }
    return reelIndexPromise;
  }

  // Monthly's index, memoised like reelLoadIndex. Missing (before their
  // first publish) reads as empty: "no chart data", never another map.
  const reelTfIndexPromises = new Map();
  function reelLoadTfIndex(tf) {
    if (reel.tfIndex.has(tf)) return Promise.resolve(reel.tfIndex.get(tf));
    if (!reelTfIndexPromises.has(tf)) {
      const ver = reelDataVersion;
      reelTfIndexPromises.set(tf, fetchJson(reelChunkUrl(tf, 'index'), { chunks: {} })
        .then(idx => { idx = idx || { chunks: {} }; if (ver === reelDataVersion) reel.tfIndex.set(tf, idx); return idx; }));
    }
    return reelTfIndexPromises.get(tf);
  }

  // Fetch the bundle file holding `name`, memoised per (timeframe, chunk).
  // `tf` defaults to the active timeframe; the volume sparklines pass 'D'
  // explicitly because they are daily by definition.
  async function reelLoadChunk(name, tf) {
    tf = tf || timeframe;
    // Monthly also waits for the main index: its `novol` list (Daily
    // decides) hides the volume strip on both timeframes.
    await (OWN_INDEX_TFS.has(tf) ? Promise.all([reelLoadTfIndex(tf), reelLoadIndex()]) : reelLoadIndex());
    const cid = reelChunkId(name, tf);
    if (cid === undefined) return null;

    const key = tf + ':' + cid;
    if (reel.chunks.has(key)) return reel.chunks.get(key);
    if (reel.inflight.has(key)) return reel.inflight.get(key);

    // Same capture as reelLoadIndex: if a publish lands mid-fetch, this response
    // belongs to the previous one. Hand it to the caller that asked, but do not
    // re-seed the cache reelInvalidateCache has just emptied.
    const ver = reelDataVersion;
    const p = LIVE_ONLY_TFS.has(tf) ? reelLoadLive(name, tf, key, ver) : Promise.all([fetchJson(reelChunkUrl(tf, cid), null),
                           FORMING_FEED_TFS.has(tf) ? reelLoadFormingFeed(tf) : null])
      .then(([j, feed]) => {
        const data = (j && j.data) || {};
        if (feed) for (const n of Object.keys(data)) data[n] = reelWithFeedForming(data[n], feed[n]);
        if (ver === reelDataVersion) reel.chunks.set(key, data);
        reel.inflight.delete(key);
        return data;
      })
      .catch(() => {
        // Cache the failure as empty so a dead chunk doesn't refetch on every
        // scroll tick. A refresh clears it.
        if (ver === reelDataVersion) reel.chunks.set(key, {});
        reel.inflight.delete(key);
        return {};
      });

    reel.inflight.set(key, p);
    return p;
  }

  // ── Chart rendering ──────────────────────────────────────────────────

  // Geometry, derived from the card's real aspect ratio.
  // A fixed viewBox would letterbox hard: the card is roughly 0.8 wide-to-tall
  // on a phone, so a 1.6 viewBox would waste half the card on empty bands.
  // preserveAspectRatio="none" would fill it but stretch the text and strokes,
  // so instead the viewBox height follows the box we were given.
  // The viewBox is 1000 units across a PHONE card and every size in it —
  // fonts, gutters, line weights, hit targets — was tuned there. Past the
  // widest phone card the viewBox WIDENS instead of scaling up (user,
  // 2026-09-24: "it is perfect on the phone but funny on iPad and laptop" —
  // the fixed 1000 blew every label and stroke up 2-3x). Every phone (card up
  // to 520 CSS px) renders exactly as before; an iPad or laptop gets a bigger
  // chart with text ~1.5x a phone's (it is read from further away), not 2-3x.
  const REEL_PHONE_CARD_PX = 520;
  // CLOSE-SET DOTS (user, 2026-11-07, TradingView and SwingPulse
  // screenshots side by side: "The dots look properly close together and
  // tiny ... the spaces in between them is big"; then, after a first version
  // also made the dots thicker and darker: "I only just asked for the spaces
  // to be closed in ... the size is way too big on ours"). Measured on the
  // iPad screenshots: TradingView 1.5 CSS px dots with a 2.5 gap; ours were
  // 2 with a 5-5.5 gap, set in viewBox units, so they changed with the
  // screen. Only the dot length and gap are set here, in CSS PIXELS
  // converted to this chart's viewBox units (L.u units per px), as
  // --dd-<t>: s 1.2 / 2, m 1.6 / 2, l 2.4 / 2 (lines drawn thick) — option C,
  // picked by the user from four side by side (a little smaller than
  // TradingView's 1.5 / 2.5). Line thickness and colour are untouched.
  // See style.css "Close-set dots".
  const REEL_DOT_TIERS = { s: [1.2, 2], m: [1.6, 2], l: [2.4, 2] };
  function reelDotVars(L) {
    const u = L && L.u > 0 ? L.u : 1, f = v => +(v * u).toFixed(2);
    return Object.entries(REEL_DOT_TIERS).map(([t, [dot, gap]]) => `--dd-${t}:${f(dot)} ${f(gap)}`).join(';');
  }
  // SAME LINE THICKNESS AS THE PHONE (user, 2026-11-07: "this on the laptop
  // and the tablet is not the same size line on the phone"). Line widths are
  // in viewBox units, and a unit is 0.36 CSS px on the user's iPhone 13 card
  // (360 px wide) but 0.52 on every card wider than REEL_PHONE_CARD_PX, so
  // every MA, bar, grid line and drawing drew ~1.45x thicker on the iPad and
  // laptop (measured live: MA 0.85 px on a phone, 1.27 on a laptop). After
  // each paint every visible line on a chart wider than a phone is scaled back
  // onto the phone's CSS pixels. Text and its halo keep the bigger laptop size
  // (read from further away), invisible hit targets keep theirs, and the dot
  // spacing is already in CSS pixels (reelDotVars). Phones (the card and full
  // screen alike) draw exactly as before.
  const REEL_STROKE_REF_CARD_PX = 360;
  const REEL_WIDE_STROKE_SCALE = REEL_STROKE_REF_CARD_PX / REEL_PHONE_CARD_PX;
  function reelMatchPhoneStrokes(host) {
    const ctx = host && host._reelCtx, svg = host && host.querySelector('svg.reel-svg');
    if (!svg || !ctx || !ctx.L || ctx.L.W <= 1000) return;   // a phone-sized chart
    const k = REEL_WIDE_STROKE_SCALE;
    // Read every width first, then write: interleaving would restyle per line.
    const todo = [];
    for (const el of svg.querySelectorAll('line, polyline, path, circle, rect, polygon, ellipse')) {
      const cs = getComputedStyle(el);
      if (cs.stroke === 'none' || cs.stroke === 'transparent' || /^rgba\(.*,\s*0\)$/.test(cs.stroke)) continue;
      if (cs.vectorEffect === 'non-scaling-stroke' || +cs.strokeOpacity === 0) continue;
      const w = parseFloat(cs.strokeWidth);
      if (w > 0) todo.push([el, w]);
    }
    for (const [el, w] of todo) el.style.setProperty('stroke-width', (w * k).toFixed(3), 'important');
    reelCrispLadder(svg);
  }
  // A ladder's lines on whole screen dots (user, 2026-12-26, laptop: "it doesn't
  // really look like it's black ... a little bit grayish"; the phone was fine). At
  // the wide chart's scale a line is about one dot thick and fell between two, so
  // black came out as two greys. Each is now a whole number of dots, crisp, with a
  // 10% line at least one dot over a division line and the ends one over that.
  // Medium is at least a dot over Thin, and Thick over Medium: on a screen of one dot
  // a pixel Thin and Medium both rounded to one (release 2026-12-26).
  function reelCrispLadder(svg) {
    const vb = svg.viewBox.baseVal.width, dot = vb && svg.getBoundingClientRect().width / vb * (window.devicePixelRatio || 1);
    if (!(dot > 0)) return;
    for (const g of svg.querySelectorAll('.reel-draw')) {
      const level = +g.dataset.stroke || 1;
      let least = 1;
      for (const q of ['.reel-ladder-sub', '.reel-ladder:not(.reel-ladder-key):not(.reel-ch-div)', '.reel-ladder-key']) {
        const lines = [...g.querySelectorAll(q)];
        if (!lines.length) continue;
        let top = least;
        for (const [el, w] of lines.map(el => [el, parseFloat(getComputedStyle(el).strokeWidth)])) {
          const n = Math.max(least + (q === '.reel-ladder-sub' ? 0 : level - 1), Math.round(w * dot));
          top = Math.max(top, n);
          el.style.setProperty('stroke-width', (n / dot).toFixed(3), 'important');
          el.style.setProperty('shape-rendering', 'crispEdges');
        }
        least = top + 1;
      }
    }
  }
  // Volume strip geometry (reelVolumeStripSvg). Band height: a share of the
  // chart's viewBox height, never under the floor (viewBox units; the card is
  // 1000 wide, so 130 is ~50 CSS px on a 390px phone). The band's top is
  // REEL_VOL_CAP x the average, always, so the average line sits at the same
  // height on every chart (1/3.2 = ~31% up) with room above it for the
  // above-average bars (user, 2026-11-08: "give the volume room to breathe").
  // OFF since 2026-11-08 (user: "Let's turn it off till I figure out a way to
  // read it"). Everything below stays; true brings the strip and its band back.
  const REEL_VOLUME_ON = false;
  const REEL_VOL_BAND_H = 130;
  const REEL_VOL_BAND_SHARE = 0.14;
  // 3.2 (was 2.5) for a little more room above the average on every
  // timeframe (user, 2026-11-08): the line sits ~31% up, not 40%.
  const REEL_VOL_CAP = 3.2;
  // How far a big bar may rise ABOVE the band, in band heights. Unlimited
  // (v606) sent GOLD's bars through the whole chart (user: "way to over"):
  // its feed changed scale (~360 contracts/day typical, 120k-240k since), so
  // against the window's average every recent bar was ~20x. One band height
  // still shows a bar has gone over without covering the price.
  const REEL_VOL_OVER = 1;
  // Bars a lighter black than the price bars: there, not shouting, and NOT
  // grey (user, 2026-11-08: "not gray and not too black"; 0.55 read grey).
  const REEL_VOL_BAR_OPACITY = 0.8;
  const REEL_VOL_TFS = new Set(['D', 'M']);
  function reelLayout(host) {
    const cw = host.clientWidth  || 360;
    const ch = host.clientHeight || 440;
    const W  = Math.max(1000, Math.round(1000 * cw / REEL_PHONE_CARD_PX));
    // Floor only guards against a degenerate box mid-layout — set it near the
    // real card aspect and a wide desktop card letterboxes instead of filling.
    const H  = Math.max(200, Math.min(8000, Math.round(W * ch / Math.max(1, cw))));
    const gutW  = 128;                       // price labels live here (24-unit text since 2026-09-15)
    const axisH = 34;                        // date row
    // Volume band (reelVolumeStripSvg, 2026-11-08). It took the trend
    // strip's place and is taller: bars need room to read above and below
    // their average line. Reserved on every timeframe, so flicking 1H → Daily
    // never moves the plot; 1H carries no volume and leaves it empty.
    // A share of the height, so full screen gets a taller band than a card.
    // Off: no band is reserved, so the price plot takes the space back.
    const volH = REEL_VOLUME_ON ? Math.round(Math.max(REEL_VOL_BAND_H, H * REEL_VOL_BAND_SHARE)) : 0;
    const stripH = volH + 8;
    // SEE-THROUGH HEADER AND FOOTER, full screen (user, 2026-11-05: "make
    // these a little see through over the charts ... Just to give chart extra
    // space"). There the chart fills the screen and the header / footer float
    // over it, so `top` / `bot` are how far they overlap the chart, in viewBox
    // units. The readable frame (py0..py1: price fit, saved views, handles) and
    // the date row + trend strip stay in the clear part between them, exactly
    // where they were; only candles, MAs, grid and drawings carry on behind
    // the two bars (gTop..gBot, clipTop..clipBot). A card, or a header/footer
    // in the flow (desktop), overlaps nothing, so it lays out as before.
    let top = 0, bot = 0;
    const box = host.id === 'chartFullHost' && host.parentElement;
    if (box && host.getBoundingClientRect) {
      const r = host.getBoundingClientRect(), u = W / Math.max(1, cw);
      const head = box.querySelector(':scope > .cf-head'), foot = box.querySelector(':scope > .reel-foot');
      if (head) top = Math.max(0, head.getBoundingClientRect().bottom - r.top) * u;
      if (foot) bot = Math.max(0, r.bottom - foot.getBoundingClientRect().top) * u;
      if (top + bot > H * 0.6) top = bot = 0;   // degenerate box mid-layout
    }
    const py0 = top + 14, py1 = H - bot - axisH - 14 - stripH;
    const over = top > 0 || bot > 0;
    return {
      W, H,
      x0: 4, x1: W - gutW,
      py0, py1,
      gut: W - gutW + 10,
      stripY: H - bot - axisH - stripH + 4,
      stripH: volH,
      dateY: H - bot - 8,
      gTop: over ? 0 : py0, gBot: over ? H : py1,
      clipTop: 0, clipBot: over ? H : py1 + 6,
      overlaid: over,
      u: W / Math.max(1, cw),            // viewBox units per CSS pixel
    };
  }

  // Opening frames follow the user's saved-view reference: current price in
  // the middle, enough room for the visible swing, and a little breathing
  // room at its furthest edge. Distant averages may be off-screen; including
  // every level would flatten the price action. Saved/manual bounds win.
  const REEL_OPENING_PRICE_FILL = 0.85;
  const REEL_OV_FIT_CAP = 2;   // see reelOpeningPriceWindow
  const REEL_CENTRE_PRICE_FILL = 0.6;  // 1H: the close in the middle, the bars ~1/3 of the height (GOLD/ETHUSD)
  const REEL_ALL_FIT_REACH = 2.5;      // 4H/Daily/W/M: lines count up to 2.5 bar-ranges out
  const REEL_ALL_FIT_PAD = 0.05;       // and 5% margin top and bottom


  // ...but as a SHARE of the window once the window gets small. The pad is
  // counted in bars, so a flat 10 is a tenth of a 100-bar view and HALF of a
  // 20-bar one — zoom the time scale in and the chart would hand more and more
  // of the panel to blank space, which is the opposite of zooming in. Windows
  // of 100 bars and up are unaffected.
  // ONE FRAME FOR EVERY CHART (user, 2026-09-30, from their AAL 30m screenshot:
  // "make all charts this standard flip through frame, not each time frame"):
  // bars fill the plot, a thin 5% strip of future on the right, price fitted
  // to the bars — the same on 15m, 30m, 1H, 4H and Daily. It was up to 10 bars
  // (~1-2% on a long window) and the intraday charts opened with 24% of future
  // and the price centred on the last close.
  function reelRightPadBars(winBars) {
    return Math.max(2, Math.round(winBars * 0.05));
  }

  function reelScale(b, L, locked, extra, fit) {
    // A locked scale is the price window the reader was already looking at when
    // they grabbed the chart. Panning must not re-fit the axis underneath them —
    // that is a vertical zoom, and it is what "the view should remain" rules out.
    if (locked) {
      const span = (locked.hi - locked.lo) || 1;
      return {
        lo: locked.lo, hi: locked.hi, span,
        // Only the share picture's one-draw lock carries these (shareStage).
        clipped: !!locked.clipped, maLo: locked.maLo ?? NaN, maHi: locked.maHi ?? NaN,
        y:   v => L.py1 - ((v - locked.lo) / span) * (L.py1 - L.py0),
        inv: y => locked.lo + ((L.py1 - y) / (L.py1 - L.py0)) * span,
      };
    }
    const lows  = b.l.filter(v => v != null);
    const highs = b.h.filter(v => v != null);
    if (!lows.length || !highs.length) return null;

    const pLo = Math.min(...lows), pHi = Math.max(...highs);
    const pRange = (pHi - pLo) || (pHi * 0.02) || 1;

    let mLo = Infinity, mHi = -Infinity;
    for (const series of b.m) {
      for (const v of series) {
        if (v == null) continue;
        if (v < mLo) mLo = v;
        if (v > mHi) mHi = v;
      }
    }
    const hasMa = isFinite(mLo);

    const opening = reelOpeningPriceWindow(b, extra, fit);
    const lo = opening ? opening.lo : pLo - pRange * 0.04;
    const hi = opening ? opening.hi : pHi + pRange * 0.04;

    const span = (hi - lo) || 1;
    return {
      lo, hi, span,
      clipped: hasMa && (mLo < lo || mHi > hi),
      maLo: mLo, maHi: mHi,
      y:   v => L.py1 - ((v - lo) / span) * (L.py1 - L.py0),
      // Inverse of y — a drag hands us a pixel and needs the price back.
      inv: y => lo + ((L.py1 - y) / (L.py1 - L.py0)) * span,
    };
  }

  function reelFmtPrice(v) {
    if (v == null || !isFinite(v)) return '—';
    const a = Math.abs(v);
    if (a >= 10000) return Math.round(v).toLocaleString('en-US');
    if (a >= 1000) return v.toFixed(0);
    if (a >= 10)   return v.toFixed(2);
    if (a >= 0.1)  return v.toFixed(4);
    return v.toPrecision(4);
  }

  // Chart levels always use price, including after restoring older settings.
  function reelFmtLevel(v) { return reelFmtPrice(v); }


  // Trim a bundle to its last `bars` bars. The ribbon is stored decimated with
  // its own bar indices (b.mi), so those are filtered and rebased rather than
  // sliced by the same count — slicing them naively would slide the ribbon
  // sideways against the price.
  //
  // `lead` (2026-11-11) is blank space BEFORE the oldest bar: that many empty
  // slots are put in front of the bars, so the chart can be scrolled back past
  // its start the way it scrolls forward past its newest bar. The empty slots
  // carry no price (null, which every reader of a slice already skips as a
  // gap) and a projected date, and `_from` goes negative by the same count, so
  // a slot's position in the slice is still its x and still maps to a date.
  // `_bars` is the same slice without the empty slots, for code that needs
  // real bars to stand a new drawing on.
  function reelSlice(b, bars, offset, lead) {
    const n    = b.c.length;
    const want = (!bars || bars >= n) ? n : bars;
    // `offset` scrolls the window BACK through history. It is clamped here
    // rather than at the drag site so every caller gets the same window and
    // the drag cannot walk the chart off the end of the data.
    const off  = Math.min(Math.max(0, Math.round(offset || 0)), Math.max(0, n - want));
    const pad  = Math.max(0, Math.round(lead || 0));
    if (want >= n && !off && !pad) return b;
    const to   = n - off;
    const from = Math.max(0, to - want);
    const keep = [];
    const mi   = b.mi || b.m[0].map((_, j) => Math.min(j * (b.ms || 1), n - 1));
    for (let j = 0; j < mi.length; j++) if (mi[j] >= from && mi[j] < to) keep.push(j);
    const cut = (blank, dates) => ({
      t: dates.concat(b.t.slice(from, to)), o: blank.concat(b.o.slice(from, to)), h: blank.concat(b.h.slice(from, to)),
      l: blank.concat(b.l.slice(from, to)), c: blank.concat(b.c.slice(from, to)),
      ...(b.v ? { v: blank.concat(b.v.slice(from, to)) } : {}),
      p: b.p, ms: b.ms,
      mi: keep.map(j => mi[j] - from + blank.length),
      m:  b.m.map(series => keep.map(j => series[j])),
      _from: from - blank.length, _n: n,
      // The whole bundle, so dates map to x against ALL of history rather than
      // against whatever happens to be on screen (see reelBarIndexForDate).
      _src: b,
    });
    if (!pad) return cut([], []);
    const dates = [];
    for (let k = pad; k > 0; k--) dates.push(reelDateForBarIndex(b, from - k));
    const out = cut(new Array(pad).fill(null), dates);
    out._bars = cut([], []);
    return out;
  }

  // How many bars the visible window holds, for a given bundle. A per-card
  // override set by the time-scale drag wins over the Range pill.

  // What a card OPENS on, when nothing else says otherwise. The bundle now
  // carries far more than this (chart_feed.BARS_BY_TF) so the time scale has
  // somewhere to zoom out to and history to pan back through — but the first
  // view has to stay the two-year read these charts are built around, or every
  // card would open compressed to fit five years it was not asked for.
  const REEL_DEFAULT_WINDOW_BARS = 520;
  // Bars an MA's slope colour is read over (config.SLOPE_LOOKBACK).
  const MA_SLOPE_BARS = 10;

  // Floor on the time window. Lowered 20 -> 10 on 2026-09-09: 20 bars still
  // stopped short of the "what did the last fortnight actually do" read the
  // zoom is for. Ten is where a daily chart is two trading weeks and the bars
  // are about as wide as they are tall.
  const REEL_MIN_WINDOW_BARS = 10;

  // How far OUT a card may zoom: PAST the history it carries, on every
  // timeframe (user, 2026-11-07: "compress ... all the way to the point you
  // cannot compress no more for all time frames" and "allow me to compress
  // further than what i am able to"). Zooming out used to stop the moment
  // every bar was on screen (13 years of SA40 Daily); it now carries on to
  // three times that many slots, the bars squeezing into the left of the
  // panel with blank space after them, the same blank the chart already
  // scrolls into past the newest bar. The 10m cap that used to live here went
  // with the 10m chart.
  const REEL_ZOOM_OUT_PAST_DATA = 3;
  // ...and never fewer than this many slots, so a chart with a SHORT history
  // compresses as far as the others (user, 2026-11-29: "the others can be
  // pinched nicely, but when it gets to the yearly chart ... there's a limit.
  // Apply the same pinch across all time frames"). Three times the bars was
  // 87 slots on a 26-year Yearly chart, candles still 9.5px wide; Monthly
  // (~300 bars) reaches ~990 slots, under 1px. 1000 matches that on every
  // timeframe and only changes charts with fewer than ~330 bars (Yearly).
  const REEL_ZOOM_OUT_MIN_SLOTS = 1000;
  // How many of the bundle's newest bars fall inside a calendar span ending at
  // its last bar. Timestamps, not a bar count, so the span is the same amount
  // of CALENDAR on an equity and on a 24h instrument.
  function reelBarsInSpan(bundle, months, days) {
    const n = bundle.c.length;
    if (n < 2) return n;
    const bt   = reelBarTimes(bundle);
    const last = new Date(bt[n - 1]);
    const cut  = Date.UTC(last.getUTCFullYear(), last.getUTCMonth() - months,
                          last.getUTCDate() - days, last.getUTCHours(), last.getUTCMinutes());
    let k = n - 1;
    while (k > 0 && bt[k - 1] >= cut) k--;
    return Math.max(REEL_MIN_WINDOW_BARS, n - k);
  }

  // An opening view (reelStockView) can hold more slots than the bundle has
  // bars — its blank future — and a zoom or a restored saved view must reach
  // at least that far: a stock's 1H quarter frame is ~896 slots against ~880
  // bars carried, so capping at the bar count shrank every saved 1H view and
  // made zooming out zoom in (2026-10-17).
  function reelMaxBars(bundle, name) {
    const n = bundle.c.length;
    const sv = name && reelStockView(bundle, name);
    return Math.max(REEL_ZOOM_OUT_MIN_SLOTS, Math.round(Math.max(n, sv ? sv.bars : 0) * REEL_ZOOM_OUT_PAST_DATA));
  }

  // The window a card opens on — what a zoom override is cleared back to.
  //
  // 5m opens on ONE CALENDAR WEEK (2026-09-24): its grid is DAY lines, and a
  // week is five of them on an equity, seven on crypto — the view the day grid
  // is for. Zoom out (drag the time axis) reaches the whole month carried.
  //
  // 10m opened on ONE CALENDAR MONTH every time the timeframe is switched to
  // (user, 2026-09-19: "the 10 min chart has to show me a full month on every
  // switch"): ~800 bars on an equity and ~4,300 on BTC, so candles there are
  // sub-pixel and read as a line — zoom in (drag the time axis) to see them.
  function reelDefaultBars(bundle, name) {
    const n = bundle.c.length;
    const qv = name && reelStockView(bundle, name);
    if (qv) return qv.bars;
    if (timeframe === '1H') {
      // 1H (2026-09-27) opens on TWO calendar months on EVERY instrument (user,
      // 2026-09-30: "let's do 1h like this" — FRA40/IT40/NETH25/SPAIN35/SW20
      // screenshots, ~29 Jul to 29 Sep). No future padding — see reelRightPadBars.
      // The 15m/30m/2H views that shared this branch went with those timeframes.
      if (!bundle._defBars) bundle._defBars = reelBarsInSpan(bundle, 2, 0);
      return bundle._defBars;
    }
    // 1m opens on the last four hours, 2m on eight, 5m on the last day, 10m on forty hours: a pullback and its
    // turn have to be readable without zooming.
    if (LIVE_ONLY_TFS.has(timeframe)) return Math.min(n, timeframe === '5m' ? 288 : 240);
    if (timeframe === '15m') {
      // The last ten days on a market with sessions, 520 bars (5 to 6 days) on
      // a round-the-clock one, so the day grid's quarters have room.
      const { starts } = window.SwingPulseModules.gridGeometry.dayBlocks(reelBarTimes(bundle), false);
      return Math.min(n, REEL_DEFAULT_WINDOW_BARS, n - (starts.length > 10 ? starts[starts.length - 10].i : 0));
    }
    return Math.min(n, REEL_DEFAULT_WINDOW_BARS);
  }

  // OPENING VIEWS: ONE FRAME PER TIMEFRAME ON EVERY INSTRUMENT. Each runs
  // between the grid's own permanent lines (gridGeometry.yearFrame), so it
  // lands on them exactly and moves on by itself: the previous grid part
  // (shaded), the current one, and blank future up to the next line. The left
  // edge is the first line, the right edge just past the closing line; the
  // blank future is a default pan (reelPanOf), so zooming and panning work
  // from it as from any other view. `fit` names the price rule for
  // reelOpeningPriceWindow. Off with a Range pill; a saved view wins.
  //   1H — MONTHS (user, 2026-10-22, ETHUSD: "do the same to all 1h charts
  //        like this"): 1 Sep to 1 Nov on 22 Oct. Priced 'centre', not 'all'
  //        (user, same day, off TXN/ANET/AMKR against their saved GOLD:
  //        "yours not right"): 'all' pulled W500/M50/D500 in and squashed the
  //        candles into a quarter of the height, pinned to an edge.
  //   D  — THE WHOLE TERM with room either side (user, 2026-11-16, off their
  //        saved GOLD: "Make all daily chart to frame like this showing a full
  //        term and the gray on the left and right"): a year and a half
  //        before the current term's opening line to a year past its closing
  //        line, mid-2023 to 2030 in the 2025 term. Priced 'all'. It was last
  //        year's line to two year lines ahead (2025 to 2028) from 2026-10-22.
  //   2H — the 1H month frame (back 2026-12-11, chart only): candles twice
  //        as wide.
  //   3H — the same month frame (2026-12-16, chart only): candles three
  //        times as wide as 1H's.
  // They replace per-market frames: 1H was a quarter on stocks, ~3 weeks before the quarter line on indices and
  // 30 days back / 35 ahead on crypto, forex and commodities; Daily the
  // 2025-2029 term on stocks (0 at the bottom) and indices, with 0 forced onto
  // crypto's scale.
  const REEL_FRAME_VIEW = {
    '1H': { unit: 1 / 12,  fit: 'centre' },
    '2H': { unit: 1 / 12,  fit: 'centre' },
    '3H': { unit: 1 / 12,  fit: 'centre' },
    'D':  { term: 4, before: 1.5, after: 1, fit: 'all' },
  };
  // MONTHLY (back 2026-10-19), the same on every market, ending on the
  // current term's closing line, on ALL its history (user: "M all"). Price 'all'.
  const REEL_SLOW_VIEW = {
    'M': { term: 4, all: true, fit: 'all' },
    // YEARLY (2026-11-23): candles only, no MA lines; the same frame as Monthly.
    'Y': { term: 4, all: true, fit: 'all' },
  };
  function reelOpenSpec() {
    return REEL_SLOW_VIEW[timeframe] || REEL_FRAME_VIEW[timeframe] || null;
  }
  // The Chart range set on the timeframe on screen; 0 = its opening frame.
  function reelRange() { return reel.ranges[timeframe] || 0; }
  const REEL_RANGE_STORE = 'swingpulse-reel-ranges';
  // The Chart range choices, in the Grid menu under Time grid since
  // 2026-10-28 (user: "move these buttons to the time grid window and put
  // below time grid"); they were in the Charts Sort menu. Bars, not months:
  // 130 bars is three weeks of 4H on crypto and ten years of Monthly.
  const REEL_RANGE_STEPS = [[0, 'Full', 'the opening frame'], [260, '260', 'last 260 bars'],
                            [130, '130', 'last 130 bars'], [65, '65', 'last 65 bars']];
  function reelRangesSave() {
    try { localStorage.setItem(REEL_RANGE_STORE, JSON.stringify(reel.ranges)); } catch (_) {}
  }
  function reelStockView(bundle, name) {
    if (reelRange()) return null;
    const spec = reelOpenSpec();
    if (!spec) return null;
    // A candle-only chart (chart_feed.CANDLES_ONLY: a new listing too young
    // for its MAs; user, 2026-12-21: "Show new listings with candles and no
    // MAs") opens fitted to its own bars. The frames above span months to
    // years: Daily's put ANTHROPIC's 21 bars in ~2% of the width.
    if (bundle.candles_only) return null;
    if (bundle._sv !== undefined) return bundle._sv;
    const fr = window.SwingPulseModules.gridGeometry.yearFrame(bundle, reelBarTimes);
    if (!fr) return (bundle._sv = null);
    const last = fr.n - 1;
    let start, endAt;
    if (spec.years) {
      const [yb, ya] = spec.years;
      start = fr.anchor - yb * fr.yearBars;
      endAt = fr.anchor + ya * fr.yearBars;
    } else if (spec.term) {
      // Terms start in 2025, 2029, ... — the Daily administration lines.
      const year = new Date(reelBarTimes(bundle)[last]).getUTCFullYear();
      const first = 2025 + spec.term * Math.floor((year - 2025) / spec.term);
      // `before` / `after`: years of room outside the terms (Daily).
      start = spec.all ? 0 : fr.anchor + (first - ((spec.terms || 1) - 1) * spec.term - (spec.before || 0) - year) * fr.yearBars;
      endAt = fr.anchor + (first + spec.term + (spec.after || 0) - year) * fr.yearBars;
    } else {
      const u = fr.yearBars * spec.unit;
      const k = Math.floor((last - fr.anchor) / u + 1e-9);
      start = fr.anchor + (k - 1) * u;
      endAt = fr.anchor + (k + 1) * u;
    }
    // An opening frame starts on the data.
    const from = Math.max(0, Math.floor(start));
    const end = Math.ceil(endAt);
    const future = Math.max(0, end - last);
    const bars = Math.max(REEL_MIN_WINDOW_BARS, end - from + 1);
    // `back`: a frame that ends before the newest bar opens scrolled back to it.
    return (bundle._sv = { bars, fit: spec.fit, back: Math.max(0, last - end),
      future: Math.min(future, Math.round(bars * REEL_FUTURE_FRAC)) });
  }

  // The highest and lowest switched-on Daily/Weekly/Monthly overlay MA inside
  // [t0, t1] (ms), as drawn: each point at its period's close, a Weekly or
  // Monthly value held flat to the newest bar, plus each line's latest value
  // (`lines`, for the off-screen note). Null when none is on or loaded.
  function reelOverlayRange(name, t0, t1, b) {
    const ovTf = ovOtherTf();
    const ob = ovTf && reelCachedBundle(name, ovTf);
    // Daily's own W/M lines have never been part of its fit, and still are not.
    const hb = ovHtfView(name, ob, b);
    if (!hb || !ovAny()) return null;
    let lo = Infinity, hi = -Infinity;
    const lines = [];
    const take = v => { if (v != null && isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } };
    [['M', 'mo'], ['W', 'w']].forEach(([tf, key]) => {
      const h = ovHtfOn(tf) && hb[key];
      if (!h || !h.m || !h.m.length) return;
      const ht = reelBarTimes(h);
      const want = ovPeriods(tf);
      h.p.forEach((p, k) => {
        if (!want.includes(p)) return;
        const series = h.m[k];
        let held = null;
        series.forEach((v, j) => {
          const t = ht[j] + OV_TF_MS.D;
          if (t <= t1 && v != null) held = v;
          if (t >= t0 && t <= t1) take(v);
        });
        take(held);
        if (held != null) lines.push({ tag: tf + p, v: held });
      });
    });
    if (ovHtfOn('D') && ob && ob.m && ob.m.length) {
      const { ot, mi, ps, ms } = ovDailyLines(ob);
      ms.forEach((series, k) => {
        let latest = null;
        series.forEach((v, j) => {
          const t = ot[mi[j]] + OV_TF_MS.D;
          if (t >= t0 && t <= t1) { take(v); if (v != null) latest = v; }
        });
        if (latest != null) lines.push({ tag: 'D' + ps[k], v: latest });
      });
    }
    return isFinite(lo) ? { lo, hi, lines } : null;
  }

  // The price range the drawings cover between bar positions fiL and fiR of
  // `src` (the window's left and right edges, future included). A line's
  // price is linear in bar position, so its ends bound it. Null when none.
  function reelDrawingRange(list, src, fiL, fiR) {
    let lo = Infinity, hi = -Infinity;
    const take = v => { if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } };
    for (const d of list || []) {
      if (!d || d.hidden || !drawShownOn(d, timeframe)) continue;
      if ((d.kind === 'channel' || !d.kind || d.kind === 'trend') && d.t1 != null) {
        const i1 = reelBarIndexForDate(src, d.t1), i2 = reelBarIndexForDate(src, d.t2);
        if (i1 == null || i2 == null || i1 === i2) { take(d.p1); take(d.p2); continue; }
        const at = fi => d.p1 + (d.p2 - d.p1) * (fi - i1) / (i2 - i1);
        const a = d.clipL ? Math.max(fiL, Math.min(i1, i2)) : fiL;
        const z = d.clipR ? Math.min(fiR, Math.max(i1, i2)) : fiR;
        const offs = d.kind === 'trend' ? [0] : [d.up || 0, d.dn || 0];
        for (const f of [a, z]) for (const o of offs) take(at(f) + o);
      } else if (d.kind === 'ladder') {
        const step = (d.p4 - d.p1) / 3;
        if (!Number.isFinite(step) || !step) continue;
        const [kMin, kMax] = ladderKRange(d);
        take(Math.max(0, d.p1 + kMin * step));
        take(Math.max(0, d.p1 + kMax * step));
      } else if (d.kind === 'hline' || d.kind === 'entry') {
        take(d.p);
      } else if (d.kind === 'pos') {
        // Hidden, only the Buy / Sell line on the entry is still drawn.
        if (posHidden) { if (d.vt0) take(d.p); continue; }
        take(d.p); take(d.tp); take(d.sl);
        if (Array.isArray(d.adds)) d.adds.forEach(a => { take(a.p); take(a.sl); });
      } else if (d.kind === 'circle' || d.kind === 'triangle') {
        take(d.p1); take(d.p2); take(d.p3);
      }
    }
    return Number.isFinite(lo) ? { lo, hi } : null;
  }

  function reelWindowBars(bundle, name) {
    const n = bundle.c.length;
    // The time-scale drag is per-card and beats the Range pill, which is a
    // filter-bar default for every card at once. Clamped here rather than only
    // where it is set, so a stale entry from a wider bundle can never ask for
    // more bars than this one has.
    const z = reel.tzoom.get(name);
    if (z) return Math.max(REEL_MIN_WINDOW_BARS, Math.min(Math.round(z), reelMaxBars(bundle, name)));
    const w = reelRange();
    if (w && w < n) return w;
    return reelDefaultBars(bundle, name);
  }

  // PRICE fits the chart's OWN bars (a fixed 21% of price was "only right for
  // crypto" — a stock's week is a flat line in it): centred on the latest
  // close ("placed somewhat in the middle") and tall enough that the furthest
  // bar in view reaches `fill` of the way to the edge — ETH's screenshot had
  // its bars across ~85% of the plot. Card and full screen each fit their own
  // plot. Only the view a chart OPENS on: any drag or zoom takes over, and
  // double-tap comes back to it.
  // Same relative frame on 1H and Daily, using each visible swing's actual
  // range rather than a fixed percentage that flattens quieter instruments.
  // `extra` ({lo, hi}) widens the fit to more than the bars — the overlay
  // MAs on an opening view (reelOverlayRange) — but only so far
  // (user, 2026-10-17, "add the cap"): the frame may grow to twice what the
  // bars alone need, so the candles always keep at least half the height
  // they would have. A line further away is left off-screen and named in a
  // note (reelChartSvg).
  // `fit` is an opening view's price rule (reelStockView): 'centre' puts the
  // close in the middle with the bars' furthest edge at
  // REEL_CENTRE_PRICE_FILL of the way out (1H — overlay MAs and drawings
  // further away are left off-screen); 'all' fits everything on screen
  // (below).
  function reelOpeningPriceWindow(b, extra, fit) {
    let c = null, lo = Infinity, hi = -Infinity;
    for (let i = b.c.length - 1; i >= 0 && c == null; i--) c = b.c[i];
    if (!(c > 0)) return null;
    for (const v of b.l) if (v != null && v < lo) lo = v;
    for (const v of b.h) if (v != null && v > hi) hi = v;
    if (fit === 'all') {
      // Everything on screen (4H, Daily, W, M; user's choice): the candles,
      // the overlay MAs and the drawings in `extra`, each side held to
      // REEL_ALL_FIT_REACH bar-ranges beyond the candles so one runaway
      // projection cannot flatten them.
      const bs = (hi - lo) || c * 0.01, reach = REEL_ALL_FIT_REACH * bs;
      const chi = extra ? Math.max(hi, Math.min(extra.hi, hi + reach)) : hi;
      const clo = extra ? Math.min(lo, Math.max(extra.lo, lo - reach)) : lo;
      const pad = (chi - clo) * REEL_ALL_FIT_PAD;
      return { lo: clo - pad, hi: chi + pad };
    }
    let dev = Math.max(hi - c, c - lo, c * 0.002);
    if (extra) dev = Math.min(Math.max(dev, extra.hi - c, c - extra.lo), dev * REEL_OV_FIT_CAP);
    const half = dev / (fit === 'centre' ? REEL_CENTRE_PRICE_FILL : REEL_OPENING_PRICE_FILL);
    // A large fall (for example ETH Daily) can put the symmetric frame below
    // zero. Trim that empty space when all visible prices are nonnegative.
    // Keep genuine negative-price history and saved/manual bounds intact.
    return { lo: lo >= 0 ? Math.max(0, c - half) : c - half, hi: c + half };
  }

  // ── SAVED VIEWS (user, 2026-09-25: "can the view that i save be the one
  // used for that chart when i open it again") ──────────────────────────
  // One per instrument AND timeframe. Since app.js v553 (user, 2026-10-29:
  // "After I click save, it must capture the frame, the way it is, where I put
  // it, and it should open right there") a view is the EXACT FRAME on screen:
  // `start` (the first candle in view), `slots` (window width, blank future
  // included) and the price window `lo`/`hi`, on the card and in full screen
  // alike.
  // IT MOVES WITH THE CHART (user, 2026-12-29: "I need the frame to move with
  // the time ... If it moves a day, it should move a day", and on 1m to 15m
  // "the next day when I go in, I don't want to see it saved on that frame that
  // I was looking at yesterday"): each new candle drops one on the left, so the
  // newest stays where it was saved (`pan`). Prices hold until the newest nears
  // the edge (viewPriceNow). A frame saved on the past, its newest candle out
  // of view, keeps its dates. Version 1 views (bars/pan/pctPerPx/mid, relative to
  // the newest bar and the plot's height) still open the old way until saved
  // again. The rest of each record (last, where, plotPx...) is not read
  // back: it is the context research/read_views.py needs to learn how the
  // reader frames a chart. Views sync per key on `viewsMod`, like notes.
  // Tap Save to save (again); hold it to forget the view.
  const VIEW_STORE = 'sp-views', VIEW_MOD_STORE = 'sp-views-mod';
  let savedViews = (() => {
    try { return JSON.parse(localStorage.getItem(sk(VIEW_STORE)) || '{}') || {}; }
    catch (_) { return {}; }
  })();
  let viewsMod = (() => {
    try { return JSON.parse(localStorage.getItem(sk(VIEW_MOD_STORE)) || '{}') || {}; }
    catch (_) { return {}; }
  })();
  // PHONE AND COMPUTER KEEP THEIR OWN VIEWS (user, 2026-11-08: "make sure the
  // computer zooms do not affect the phone zooms and the other way round").
  // One key per chart used to be shared by every device through sync, so a
  // save on the laptop replaced the phone's frame and the other way round.
  // The laptop / iPad workspace (desktopChartMedia, the same switch that picks
  // that layout) now saves under its own key, NAME|TF|L; the phone layout
  // keeps the original NAME|TF, so every view saved before this stays the
  // phone's. Both still sync, each to the devices of its own kind.
  //
  // WHICH DEVICE, NOT WHICH WINDOW (2026-11-08, user: "the saved zoom for
  // phone and laptop are independent... it currently not working"). The key
  // used to follow desktopChartMedia, i.e. the WINDOW width: a laptop browser
  // narrower than 1024 px (half screen, not maximised) read and wrote the
  // PHONE's views, and resizing the window across 1024 swapped the two sets
  // mid-session. The device is now decided once, by the SCREEN's short side,
  // which no window resize or rotation changes: under 600 px is a phone
  // (iPhone 390, Android 360-412), anything larger, and every iPad, is a
  // computer. Layout still follows the window; only the saved views follow
  // the device.
  const VIEW_COMPUTER_SUFFIX = '|L';
  const viewOnComputer = (() => {
    try { return isIPad || Math.min(screen.width, screen.height) >= 600; }
    catch (_) { return desktopChartMedia.matches; }
  })();
  // NAME|TF[|L]|F keys left in saved views by the "Same frame" switch
  // (2026-11-16 to 2026-11-25, removed) are no longer read.
  //
  // ALERTS KEEPS ITS OWN TOO (user, 2026-12-27: "each and every time I have to
  // adjust ... price gets pinched ... it might affect how it looks on the other").
  // Its chart is wide and short, so the Watchlist's price window is squeezed in it,
  // and Save / Saved there replaced or removed the Watchlist's view. Under |A now,
  // with its own zoom and pan. A chart not saved in Alerts opens there on the dates
  // saved for the Watchlist, its prices fitted to the space (reelViewSeedTime).
  let viewPlace = '', viewElsewhere = null;
  const viewKeyMain = (name, tf) => name + '|' + (tf || timeframe) + (viewOnComputer ? VIEW_COMPUTER_SUFFIX : '');
  const viewKey = (name, tf) => viewKeyMain(name, tf) + viewPlace;
  // The chart screen opens beside another tab's list: that place's zoom and pan.
  function viewPlaceSync() {
    const place = desktopChart.split === 'scanner' ? '|A' : '';
    if (place === viewPlace) return;
    viewPlace = place;
    const back = viewElsewhere || { pan: new Map(), back: new Set(), tzoom: new Map(), lockY: new Map() };
    viewElsewhere = {};
    for (const k of Object.keys(back)) { viewElsewhere[k] = reel[k]; reel[k] = back[k]; }
    viewPricePending.clear();
  }
  function viewStoreSave() {
    scheduleWorkBackup();
    storeWork(sk(VIEW_STORE), JSON.stringify(savedViews), 'saved views')
      && storeWork(sk(VIEW_MOD_STORE), JSON.stringify(viewsMod), 'saved views');
  }
  // Merge a remote copy view by view: a newer stamp wins, a stamp with no
  // view is a forget. Returns true if anything changed.
  function viewsMergeRemote(remote) {
    const rMod = remote && remote.viewsMod && typeof remote.viewsMod === 'object' ? remote.viewsMod : {};
    const rViews = remote && remote.views && typeof remote.views === 'object' ? remote.views : {};
    let changed = false;
    for (const [k, at] of Object.entries(rMod)) {
      if (!((+at || 0) > (+viewsMod[k] || 0))) continue;
      const v = rViews[k];
      if (v && typeof v === 'object') savedViews[k] = v; else delete savedViews[k];
      viewsMod[k] = +at;
      changed = true;
    }
    if (changed) {
      viewStoreSave();
      try { document.querySelectorAll('.reel-view-btn[data-act="chart-view-save"]').forEach(b => reelViewBtnSync(b.dataset.name)); } catch (e) { reportFailure('sync view buttons', e); }
    }
    return changed;
  }
  function bundleLastClose(bundle) {
    for (let i = bundle.c.length - 1; i >= 0; i--) if (bundle.c[i] > 0) return bundle.c[i];
    return null;
  }
  function reelViewCapture(host) {
    const ctx = host && host._reelCtx;
    if (!ctx || !ctx.b || !ctx.b.t.length) return null;
    const lo = ctx.sc.lo, hi = ctx.sc.hi;
    if (!(isFinite(lo) && isFinite(hi) && hi > lo)) return null;
    const slots = reelWindowBars(ctx.bundle, ctx.name), pan = reelPanOf(ctx.name, ctx.bundle);
    const src = ctx.bundle, n = src.c.length;
    return {
      v: 2, start: ctx.b.t[0], slots, lo, hi,
      // Context for learning, not read back.
      tf: timeframe, end: ctx.b.t[ctx.b.t.length - 1], last: src.t[n - 1],
      close: bundleLastClose(src), pan, future: Math.max(0, -pan),
      where: host.closest('#chartFull') ? 'full' : 'card',
      device: viewOnComputer ? 'computer' : 'phone',
      plotPx: Math.round(ctx.plotPx || plotPixelHeight(host, ctx.L)) || null,
      savedAt: Date.now(),
    };
  }
  // Time half: before the slice is cut. Only when the chart has no view of the
  // reader's own this session — the saved view is where it OPENS.
  function reelViewSeedTime(name, bundle) {
    if (reel.pan.has(name) || reel.tzoom.has(name) || reel.lockY.has(name)) return false;
    const v = savedViews[viewKey(name)] || savedViews[viewKeyMain(name)];
    if (!v) return false;
    if (v.v === VIEW_COPY_V) {
      // A copied frame (viewCopyApply) is DATES, first to last slot, so the
      // same calendar span shows on a 7-day crypto chart and a 5-day stock.
      const n = bundle.c.length, span = viewCopyNow(name, bundle, v);
      if (!span) return false;
      reel.tzoom.set(name, Math.max(REEL_MIN_WINDOW_BARS, Math.min(span.slots, reelMaxBars(bundle, name))));
      const W = reelWindowBars(bundle, name);
      reel.pan.set(name, 0);
      reelSetPan(name, n - W - span.from, bundle, true);
      return true;
    }
    if (v.v === 2) {
      const n = bundle.c.length;
      reel.tzoom.set(name, Math.max(REEL_MIN_WINDOW_BARS, Math.min(v.slots, reelMaxBars(bundle, name))));
      if (Number.isFinite(v.pan) && v.pan <= 0) {
        reel.pan.set(name, 0);
        reelSetPan(name, v.pan, bundle, true);
        return true;
      }
      const W = reelWindowBars(bundle, name), ts = reelParseTs(v.start), times = reelBarTimes(bundle);
      let from = times.findIndex(t => t >= ts);
      if (from < 0) from = n - 1;
      // A view saved scrolled back past the oldest bar starts on a projected
      // date before it: a negative slot (reelSlice `lead`).
      if (ts < times[0]) from = Math.min(0, Math.round(reelBarIndexForDate(bundle, v.start) ?? 0));
      reel.pan.set(name, 0);
      // first bar in view = n - W - pan (reelSlice), so pan = n - W - from.
      reelSetPan(name, n - W - from, bundle, true);
      return true;
    }
    reel.tzoom.set(name, Math.max(REEL_MIN_WINDOW_BARS, Math.min(v.bars, reelMaxBars(bundle, name))));
    reel.pan.set(name, 0);
    reelSetPan(name, v.pan, bundle, true);
    return true;
  }
  // A saved price window as it opens now. Held while the newest close is inside
  // it, a tenth clear of both edges. Past that both ends scale by the move
  // since the save: the newest close is back at the height it was saved at, a
  // zero line stays put, and a stock split cannot leave the chart empty.
  const VIEW_PRICE_EDGE = 0.1;
  function viewPriceNow(v, c) {
    const held = { lo: v.lo, hi: v.hi }, edge = (v.hi - v.lo) * VIEW_PRICE_EDGE;
    if (!(v.pan <= 0) || !(v.close > 0) || !(c > 0) || c >= v.lo + edge && c <= v.hi - edge) return held;
    return { lo: v.lo * c / v.close, hi: v.hi * c / v.close };
  }
  // Price half: needs the plot's height, so after the layout. Returns true once
  // applied. A chart painted before it has a size on screen — the reel builds
  // while its tab is still hidden behind the Dashboard — measures 0 here, so
  // the price half WAITS (viewPricePending) and is applied on the next paint.
  // It used to be dropped, while the time half had already been applied and
  // blocked any retry: "the save only saves the time scale but not the price".
  // A version 2 view is absolute prices and needs no height.
  const viewPricePending = new Set();
  function reelViewSeedPrice(name, bundle, host, L, b) {
    const v = savedViews[viewKey(name)];
    if (!v) {
      // The Watchlist's dates in Alerts (reelViewSeedTime): the candles in view
      // fill the height, with the 'all' fit's margin.
      const ok = a => a.filter(x => x != null), lows = ok(b.l), highs = ok(b.h);
      if (lows.length) {
        const lo = Math.min(...lows), hi = Math.max(...highs), pad = (hi - lo) * REEL_ALL_FIT_PAD;
        if (hi > lo) reel.lockY.set(name, { lo: lo - pad, hi: hi + pad, _saved: true });
      }
      return true;
    }
    if (v.v === VIEW_COPY_V) {
      // No prices travel with a copied frame. Its SPACING does (user,
      // 2026-12-19, BTC Yearly "the way I want to see it", ETH "way too
      // stretched"): the room above and below the source's candles, in
      // candle-heights (`top`, `bot`), put around THIS chart's candles in
      // those dates, so its candles take the same share of the height. A copy
      // made before that (no `top`) keeps the 'all' fit's margin. A frame
      // wholly outside the data keeps the ordinary fit.
      const c = viewCopyCandles(bundle, viewCopyNow(name, bundle, v));
      if (c && Number.isFinite(v.zlo) && Number.isFinite(v.zhi) && c.hi > 0) {
        // Zero kept (2026-12-19): the source's zero and high at the same heights.
        const lo = v.zlo * c.hi, hi = v.zhi * c.hi;
        if (hi > lo) reel.lockY.set(name, { lo, hi, _saved: true });
      } else if (c) {
        const r = c.hi - c.lo, spaced = Number.isFinite(v.top) && Number.isFinite(v.bot);
        const lo = c.lo - (spaced ? v.bot : REEL_ALL_FIT_PAD) * r, hi = c.hi + (spaced ? v.top : REEL_ALL_FIT_PAD) * r;
        if (hi > lo) reel.lockY.set(name, { lo, hi, _saved: true });
      }
      return true;
    }
    if (v.v === 2) {
      if (isFinite(v.lo) && isFinite(v.hi) && v.hi > v.lo) reel.lockY.set(name, { ...viewPriceNow(v, bundleLastClose(bundle)), _saved: true });
      return true;
    }
    const c = bundleLastClose(bundle), px = plotPixelHeight(host, L);
    if (!(c > 0) || !(px > 0)) return false;
    const span = v.pctPerPx * c * px, mid = c * (1 + v.mid);
    if (isFinite(span) && span > 0) reel.lockY.set(name, { lo: mid - span / 2, hi: mid + span / 2 });
    return true;
  }
  // The footer CAPSULE (user, 2026-09-25: "like a capsule half save half edit
  // and done"): one pill, Save on the left, Draw on the right, two EQUAL
  // halves (2026-11-01). Both are press / unpress switches: Save reads
  // "Saved" on light green while this chart has a saved view, Draw sits on
  // light orange while Draw mode is open.
  // The hidden second label reserves "Saved"'s width, so the pill does not
  // grow and shift the footer when Save turns into Saved.
  const viewBtnInner = on => VIEW_ICON + `<span class="reel-vb-lbl"><span>${on ? 'Saved' : 'Save'}</span><span aria-hidden="true">Saved</span></span>`;
  const viewBtnTitle = on => on ? 'View saved — tap to forget it' : 'Save this view';
  function reelViewBtnSync(name) {
    const on = !!savedViews[viewKey(name)];
    // Only the Save-view button: the drawing bar's ▲ Buy / ▼ Sell share the
    // .reel-view-btn class, and matching on it relabelled them "Saved" (2026-09-30).
    document.querySelectorAll(`.reel-view-btn[data-act="chart-view-save"][data-name="${CSS.escape(name)}"]`).forEach(b => {
      b.classList.toggle('on', on);
      b.innerHTML = viewBtnInner(on);
      b.setAttribute('aria-pressed', String(on));
      b.title = viewBtnTitle(on);
    });
  }
  function reelCapsuleHtml(name) {
    const on = !!savedViews[viewKey(name)];
    return `<span class="reel-capsule">`
      + `<button class="reel-act reel-act-ch reel-view-btn${on ? ' on' : ''}" data-act="chart-view-save" data-name="${escText(name)}" aria-pressed="${on}" aria-label="Save this view" title="${viewBtnTitle(on)}">${viewBtnInner(on)}</button>`
      + `<button class="reel-act reel-act-ch reel-draw-btn${reel.editing === name ? ' on' : ''}" data-act="channel" data-name="${escText(name)}" aria-pressed="${reel.editing === name}" title="Draw">${channelBtnHtml(name)}</button>`
      + `</span>`;
  }
  // Press saves, press again forgets (user, 2026-11-01: "press, unpress,
  // press and unpress ... I don't want the long press"). From 2026-09 a tap
  // always saved and a 700ms HOLD forgot; that hold is gone.
  function reelViewToggle(name, host) {
    const k = viewKey(name);
    viewCopyHide();
    if (savedViews[k]) { reelViewForget(name, k); return; }
    const cur = reelViewCapture(host);
    if (!cur) return;
    savedViews[k] = cur;
    viewsMod[k] = Math.max(Date.now(), (+viewsMod[k] || 0) + 1);
    // Hold the chart on exactly what was saved, so closing or opening full
    // screen shows the same frame instead of rescaling it to the other plot.
    reel.lockY.set(name, { lo: cur.lo, hi: cur.hi, _saved: true });
    viewStoreSave();
    syncPush();
    reelViewBtnSync(name);
    viewCopyOffer(name, host);
  }
  function reelViewForget(name, k = viewKey(name)) {
    if (!savedViews[k]) return;
    delete savedViews[k];
    viewsMod[k] = Math.max(Date.now(), (+viewsMod[k] || 0) + 1);
    viewStoreSave();
    syncPush();
    reelViewBtnSync(name);
  }

  // ── COPY A SAVED FRAME TO THE MARKET (user, 2026-12-18: "an option under
  // the save button" to save across the instruments of a group, either only
  // the ones not adjusted yet or overriding the saved ones; strip after Save,
  // Energy kept apart from Commodities, current timeframe only). ─────────────
  // A ONE-TIME COPY, not the "Same frame" switch removed on 2026-11-25: that
  // stayed live over every chart and its resets reached other charts. Here
  // each chart in the market gets an ordinary saved view of its own and
  // nothing stays linked; Save or forget on any of them is that chart's alone.
  // The view is v3: the source's first and last slot as DATES, no prices
  // (a price on Gold means nothing on the S&P), and the SPACING around the
  // candles in candle-heights (`top`, `bot`; 2026-12-19). Each chart puts that
  // spacing around its own candles in those dates when it opens
  // (reelViewSeedPrice), so a $50 and a $5,000 chart look alike.
  const VIEW_COPY_V = 3;
  let viewCopy = null;    // { name, tf, scope, start, end, undo }
  function viewCopySpan(bundle, v) {
    const a = reelBarIndexForDate(bundle, v.start), z = reelBarIndexForDate(bundle, v.end);
    if (!Number.isFinite(a) || !Number.isFinite(z) || !(z > a)) return null;
    const from = Math.round(a);
    return { from, slots: Math.max(2, Math.round(z) - from + 1) };
  }
  // That span moved on by the candles since the copy was made: since the newest
  // candle of the chart it came from, while that frame is still saved (a DAX 1m
  // frame saved on 28 December over a chart that stopped on the 23rd, before
  // Christmas). Otherwise since the time of the copy: viewsMod, or `at` where
  // that stamp was renewed without a new copy (undo, a restored backup). Measured on the chart as it ended then: candles that have
  // since filled the blank future skip weekends, and would change the zoom.
  // One that ends well before its save is a frame of the past and stays.
  function viewCopyNow(name, bundle, v) {
    const span = viewCopySpan(bundle, v), k = savedViews[viewKey(name)] === v ? viewKey(name) : viewKeyMain(name);
    const src = savedViews[v.from + k.slice(name.length)], n = bundle.t.length;
    const at = src && src.last && src.start === v.start ? reelParseTs(src.last) : +v.at || +viewsMod[k];
    if (!span || !(at > 0)) return span;
    const was = Math.min(n - 1, Math.floor(reelBarIndexForDate(bundle, new Date(at).toISOString())));
    if (!Number.isFinite(was)) return span;
    const then = was > 0 && viewCopySpan({ t: bundle.t.slice(0, was + 1) }, v) || span;
    if (then.from + then.slots - 1 < was - then.slots * 0.1) return span;
    return { ...then, from: then.from + n - 1 - was };
  }
  // Lowest low and highest high of the bars inside a copied span.
  function viewCopyCandles(bundle, span) {
    if (!span) return null;
    const a = Math.max(0, span.from), z = Math.min(bundle.c.length - 1, span.from + span.slots - 1);
    let lo = Infinity, hi = -Infinity;
    for (let i = a; i <= z; i++) {
      if (bundle.l[i] != null && bundle.l[i] < lo) lo = bundle.l[i];
      if (bundle.h[i] != null && bundle.h[i] > hi) hi = bundle.h[i];
    }
    return isFinite(lo) && isFinite(hi) && hi > lo ? { lo, hi } : null;
  }
  // Who a copy reaches: the chart's market, with INDICES per their own
  // group (user, 2026-12-19: a copy from US100 reached all 54 indices, the EU
  // ones and the hand-framed currency indices included). The same groups as
  // the time grid and shading (reelGridScope).
  // Not on 1m, 5m and 15m (user, 2026-12-29: "the US and the EU on small time
  // frames, they're not the same"; 3H and longer stay as they are): there each
  // region is its own. The Nikkei stays with the US (user, 2026-12-19).
  const VIEW_COPY_REGIONS = { 'US Index': 'usIndices', 'EU Index': 'euIndices', 'Asia Index': 'asiaIndices',
    'CA Index': 'caIndices', 'Africa Index': 'africaIndices' };
  function viewCopyScope(item) {
    const scope = reelGridScope(item);
    return ROLL_MS[timeframe] && (scope === 'usIndices' || scope === 'euIndices') && item.instrument_name !== 'NI225'
      ? VIEW_COPY_REGIONS[(item.group || '').trim()] || scope : scope;
  }
  const viewCopyLabel = scope => GRID_SCOPE_LABELS[scope] || scope;
  function viewCopyTargets(name, scope) {
    return allData.filter(d => d.instrument_name !== name && viewCopyScope(d) === scope).map(d => d.instrument_name);
  }
  // The frame on screen as dates: first slot to last (blank future and
  // scrolled-back slots included), the window reelChartSvg draws.
  function viewCopyFrame(host, name) {
    const ctx = host && host._reelCtx, src = ctx && ctx.bundle;
    if (!src || !src.c.length) return null;
    const W = reelWindowBars(src, name), from = src.c.length - W - reelPanOf(name, src);
    const start = reelDateForBarIndex(src, from), end = reelDateForBarIndex(src, from + W - 1);
    if (!(start && end && reelParseTs(end) > reelParseTs(start))) return null;
    // The price on screen as spacing around this chart's own candles, measured
    // the way the copies read it back (viewCopyCandles over the same dates).
    const c = viewCopyCandles(src, viewCopySpan(src, { start, end })), sc = ctx.sc;
    if (!c || !sc || !(sc.hi > sc.lo)) return { start, end };
    // A frame that shows the zero line (user, 2026-12-19, US100 Yearly from
    // 0): zero and the highest high keep their heights on every copy, as
    // multiples of the high (`zlo`, `zhi`), so an index that never fell near
    // zero (EU50 from 1,765) shows its true size, not its range stretched to
    // US100's whole climb.
    if (sc.lo <= 0 && c.lo >= 0 && c.hi > 0) return { start, end, zlo: sc.lo / c.hi, zhi: sc.hi / c.hi };
    const r = c.hi - c.lo;
    return { start, end, top: (sc.hi - c.hi) / r, bot: (c.lo - sc.lo) / r };
  }
  function viewCopyHide() {
    clearTimeout(viewCopyHide._t);
    const el = document.getElementById('viewCopyStrip');
    if (el) el.remove();
    viewCopy = null;
  }
  function viewCopyOffer(name, host) {
    viewCopyHide();
    const item = instrumentByName(name), foot = host && host.closest('.reel-card')?.querySelector('.reel-foot');
    const frame = item && foot && viewCopyFrame(host, name);
    if (!frame) return;
    const scope = viewCopyScope(item);
    if (!viewCopyTargets(name, scope).length) return;
    viewCopy = { name, tf: timeframe, scope, ...frame, undo: null };
    const el = document.createElement('div');
    el.id = 'viewCopyStrip'; el.className = 'reel-copy-strip'; el.setAttribute('role', 'status');
    // Its own listener: the strip's buttons are not chart acts.
    el.addEventListener('click', e => {
      const b = e.target.closest('button[data-copy]');
      if (!b) return;
      e.stopPropagation();
      try { viewCopyAct(b.dataset.copy); } catch (err) { reportFailure('copy saved view', err, 'Could not copy this view.'); }
    });
    foot.appendChild(el);
    viewCopyRender('offer');
  }
  function viewCopyRender(stage) {
    const el = document.getElementById('viewCopyStrip');
    if (!el || !viewCopy) return;
    const { name, tf, scope } = viewCopy;
    const group = `${viewCopyLabel(scope)} · ${(TF_BY_CODE[tf] || tfMeta()).label}`;
    const close = '<button type="button" class="reel-copy-x" data-copy="close" aria-label="Close">✕</button>';
    const btn = (act, label, aria) => `<button type="button" class="reel-copy-btn" data-copy="${act}"${aria ? ` aria-label="${escText(aria)}"` : ''}>${label}</button>`;
    if (stage === 'offer') {
      el.innerHTML = `<span class="reel-copy-msg">View saved</span>${btn('choose', `Copy to other ${escText(group)} charts ›`)}${close}`;
    } else if (stage === 'choose') {
      const targets = viewCopyTargets(name, scope);
      const fresh = targets.filter(nm => !savedViews[viewKey(nm, tf)]).length;
      el.innerHTML = `<span class="reel-copy-msg">Copy to ${escText(group)}:</span>`
        + btn('new', `Only unsaved (${fresh})`, `Only the ${fresh} charts with no saved view`)
        + btn('all', `Replace all (${targets.length})`, `All ${targets.length} charts, replacing their saved views`) + close;
    } else {
      const n = viewCopy.undo ? viewCopy.undo.names.length : 0;
      el.innerHTML = `<span class="reel-copy-msg">Copied to ${n} chart${n === 1 ? '' : 's'}</span>${n ? btn('undo', 'Undo') : ''}${close}`;
    }
    el.dataset.stage = stage;
    clearTimeout(viewCopyHide._t);
    viewCopyHide._t = setTimeout(viewCopyHide, stage === 'offer' ? 8000 : stage === 'choose' ? 20000 : 15000);
  }
  function viewCopyAct(act) {
    if (!viewCopy) return;
    // Keys are per timeframe (viewKey): a strip left over from another one
    // must not write this timeframe's views.
    if (act === 'close' || viewCopy.tf !== timeframe) { viewCopyHide(); return; }
    if (act === 'choose') { viewCopyRender('choose'); return; }
    if (act === 'new' || act === 'all') { viewCopyApply(act === 'all'); viewCopyRender('done'); return; }
    if (act === 'undo') { viewCopyUndo(); viewCopyHide(); }
  }
  function viewCopyApply(replace) {
    const { name, tf, scope, start, end, top, bot, zlo, zhi } = viewCopy, prev = {}, names = [], now = Date.now();
    const r4 = x => +x.toFixed(4);
    const price = Number.isFinite(zlo) && Number.isFinite(zhi) ? { zlo: r4(zlo), zhi: r4(zhi) }
      : Number.isFinite(top) && Number.isFinite(bot) ? { top: r4(top), bot: r4(bot) } : {};
    for (const nm of viewCopyTargets(name, scope)) {
      const k = viewKey(nm, tf);
      if (savedViews[k] && !replace) continue;
      const old = savedViews[k];
      prev[k] = old ? (old.v === VIEW_COPY_V && !old.at && viewsMod[k] ? { ...old, at: viewsMod[k] } : old) : null;
      // Slim (2026-12-19): a copy writes one of these per chart, held again in
      // every local recovery copy. The key already names the timeframe and
      // viewsMod holds the time; spacing to 4 decimals is far below a pixel.
      savedViews[k] = { v: VIEW_COPY_V, start, end, from: name, ...price };
      viewsMod[k] = Math.max(now, (+viewsMod[k] || 0) + 1);
      names.push(nm);
    }
    viewCopy.undo = { prev, names };
    viewCopyDone(names);
  }
  // Puts back exactly what each chart had: its own view, or none.
  function viewCopyUndo() {
    const { prev, names } = viewCopy.undo || { prev: {}, names: [] };
    for (const [k, v] of Object.entries(prev)) {
      if (v) savedViews[k] = v; else delete savedViews[k];
      viewsMod[k] = Math.max(Date.now(), (+viewsMod[k] || 0) + 1);
    }
    viewCopy.undo = null;
    viewCopyDone(names);
  }
  // One save and one sync for the whole batch (a sync is a KV write). The
  // charts drop what the reader moved on them so the next paint opens the view.
  function viewCopyDone(names) {
    if (!names.length) return;
    for (const nm of names) {
      reel.pan.delete(nm); reel.back.delete(nm); reel.tzoom.delete(nm); reel.lockY.delete(nm);
      viewPricePending.delete(nm);
      reelViewBtnSync(nm);
    }
    viewStoreSave();
    syncPush();
    reelRepaintVisible();
  }
  // Back to the saved view (user, 2026-11-03: "the chart never stay on the
  // saved view", then "Yes fix it" to "whenever you come back to a chart, it
  // goes back to your saved view"). The saved view used to be applied only
  // the FIRST time a chart opened in a session: one drag or zoom and the
  // reader's in-memory position won until the app restarted, which on an
  // installed phone app is days. Now every return drops those moves, so the
  // next paint seeds the saved view again (reelViewSeedTime / SeedPrice).
  // Called on: coming back to the Charts tab, a card scrolled fully out of
  // view, full screen opening and closing. A chart with no saved view keeps
  // the reader's moves exactly as before. Returns true if anything was reset.
  function reelBackToSaved(name) {
    if (!name || !savedViews[viewKey(name)]) return false;
    if (!reel.pan.has(name) && !reel.tzoom.has(name) && !reel.lockY.has(name)) return false;
    reel.pan.delete(name); reel.back.delete(name);
    reel.tzoom.delete(name);
    reel.lockY.delete(name);
    viewPricePending.delete(name);
    return true;
  }
  // A gesture starts from the frame ON SCREEN (user, 2026-11-03: a saved GOLD
  // 1H/Daily view "opened up" to the default window the moment it was moved).
  // The time window and offset live in reel.tzoom / reel.pan, and a reset that
  // ran after the last paint (reelBackToSaved, which waits for the next paint
  // to seed the saved view again) left them empty under a chart still drawn
  // on its saved frame. The touch-down then wrote a price lock, which blocks
  // that seed, and the drag continued from the DEFAULT window: the opening
  // frame with the saved prices, as in the user's screenshots. Restoring the
  // drawn window and offset first makes any such reset harmless here.
  function reelSyncGestureState(ctx) {
    const name = ctx.name;
    if (!reel.tzoom.has(name) && Number.isFinite(ctx.win) && ctx.win !== reelWindowBars(ctx.bundle, name))
      reel.tzoom.set(name, ctx.win);
    if (!reel.pan.has(name) && Number.isFinite(ctx.pan) && ctx.pan !== reelPanOf(name, ctx.bundle)) {
      reel.pan.set(name, ctx.pan);
      if (ctx.back) reel.back.add(name);
    }
  }
  function reelAllBackToSaved() {
    let any = false;
    for (const name of new Set([...reel.pan.keys(), ...reel.tzoom.keys(), ...reel.lockY.keys()]))
      if (reelBackToSaved(name)) any = true;
    return any;
  }
  // Unset = the timeframe's opening position: 0 (newest bar at the right
  // edge), except where an opening view applies (1H, Daily, Monthly),
  // which opens with the rest of its frame as blank space (reelStockView).
  function reelPanOf(name, bundle) {
    if (reel.pan.has(name)) return reel.pan.get(name);
    const qv = bundle && reelStockView(bundle, name);
    return qv ? (qv.back || -qv.future) : 0;
  }

  // How far PAST the newest bar you may scroll, as a share of the window. The
  // empty space is the point: a channel is a projection, and you cannot read a
  // projection that stops at today's bar.
  // Raised 0.5 -> 0.9 on 2026-09-09 so the daily chart can actually be scrolled
  // to the 2027 and 2028 year lines. Half a window is about a year of trading
  // days, which stops short of 2028 — and a year line you cannot reach is not
  // on the chart in any useful sense.
  const REEL_FUTURE_FRAC = 0.9;

  // BACK past the oldest bar is allowed by the same share (user, 2026-11-11:
  // "just as i am able to go forward in time ... i want to be able to move
  // back even if it mean going back beyond a start of a chart equally so").
  // `edge` is the pan that puts the oldest bar on the left edge, where a
  // scroll used to stop; a scroll (`free`) may now carry on to `far`, the
  // blank filling in from the left. At least two bars always stay on screen.
  // A zoom re-clamps WITHOUT `free`, so zooming out still squeezes the bars
  // into the left of the panel (REEL_ZOOM_OUT_PAST_DATA) instead of opening
  // blank before them; only a chart already scrolled past its start
  // (reel.back) keeps that blank through a zoom.
  function reelPanLimits(name, bundle) {
    const n    = bundle.c.length;
    const want = reelWindowBars(bundle, name);
    // A window wider than the data (zoomed out past it) already shows every
    // bar from the left edge.
    const edge = n - want;
    const far  = Math.max(edge, Math.min(n - 2, edge + Math.round(want * REEL_FUTURE_FRAC)));
    const min  = Math.min(edge, -Math.round(want * REEL_FUTURE_FRAC));   // forward into blank space
    return { edge, far, min };
  }
  function reelSetPan(name, v, bundle, free) {
    const { edge, far, min } = reelPanLimits(name, bundle);
    const wide = free || (reel.back.has(name) && reel.pan.has(name));
    const next = Math.min(Math.max(min, Math.round(v)), wide ? far : edge);
    if (next > edge) reel.back.add(name); else reel.back.delete(name);
    if (next === reelPanOf(name, bundle)) return false;
    // Stored even when 0: on 15m, unset means the opening offset, not 0.
    reel.pan.set(name, next);
    return true;
  }

  // A range change or a timeframe switch invalidates every pan offset — the
  // window is a different width, so "12 bars back" means something else.
  function reelResetPan() { reel.pan.clear(); reel.back.clear(); reel.lockY.clear(); reel.tzoom.clear(); viewElsewhere = null; }

  // A drag MOVES THE WINDOW. It never resizes it: the amount of chart on screen
  // is the Range pill's business, and a drag that silently re-zoomed made
  // panning feel like the chart was jumping around under the finger. At "Full
  // window" the whole bundle is already drawn, so there is nothing to pan to
  // and a drag correctly does nothing — pick a Range to make room.

  // ── Trend channel ────────────────────────────────────────────────────
  // Anchored in (date, price), never in pixels or bar indices: that is what
  // lets ONE channel be a trend read on every timeframe. A bar index means
  // something different on 1H than on Weekly; a date does not.

  // Bar labels are '2026-09-08' on D/3D/W and '2026-09-08 14:00' on 1H/4H
  // (chart_feed's date_fmt). Parsing only the date collapsed every intraday bar
  // on a day to one timestamp, which flattened the whole x mapping on 1H and
  // 4H — a channel drawn on Daily landed in the wrong place there, or nowhere.
  function reelParseTs(v) {
    const m = String(v).trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/);
    return m ? Date.parse(m[1] + 'T' + (m[2] || '00:00') + ':00Z') : NaN;
  }

  // Cached per TIMES ARRAY, not per bundle (2026-11-27): the display copies
  // ({ ...src } in reelLiveNextBar, reelDisplayBundle, reelWithFeedForming)
  // carry the source's cache along with a longer `t`. A cache made for the
  // published Daily bundle (ovDailyLines, the Daily MA overlay on 1H/Monthly)
  // then came with today's live bar one date short, the grid read no newest
  // date and drew no time lines at all until the app restarted.
  function reelBarTimes(b) {
    if (b._bt && b._btT === b.t) return b._bt;
    b._bt = b.t.map(reelParseTs);
    b._btT = b.t;
    return b._bt;
  }

  // Fractional bar index for a date, EXTRAPOLATING outside the window so a
  // channel drawn on Weekly still has a slope when you look at it on 1H, where
  // both its anchors may sit years off the left edge.
  // How many bars the extrapolation's bar spacing is averaged over. It was the
  // last TEN, which on a daily chart is two weeks and so swings with where the
  // weekends fall — enough to tilt a projected channel from one day to the next.
  const REEL_EXTRAP_BARS = 250;

  // WINDOW-RELATIVE, but measured against the whole bundle. Until 2026-09-15 it
  // measured against the visible slice only, so an anchor that had scrolled
  // off-screen was EXTRAPOLATED from the ten bars at the window's edge — and
  // those ten bars change on every pan step. That is why a channel slid in and
  // out of place as the chart moved. Against the full bundle an anchor inside
  // history is interpolated exactly, and only a future anchor is projected,
  // from a spacing that no pan can change.
  function reelBarIndexForDate(b, dateStr) {
    if (b._src) {
      const fi = reelBarIndexForDate(b._src, dateStr);
      return fi == null ? null : fi - b._from;
    }
    const bt = reelBarTimes(b);
    const n  = bt.length;
    const t  = reelParseTs(dateStr);
    if (!isFinite(t) || !n) return null;
    if (n === 1) return 0;
    if (t <= bt[0]) {
      const k = Math.min(n - 1, REEL_EXTRAP_BARS);
      const per = (bt[k] - bt[0]) / k;
      return per > 0 ? (t - bt[0]) / per : 0;
    }
    if (t >= bt[n - 1]) {
      const k = Math.max(0, n - 1 - REEL_EXTRAP_BARS);
      const per = (bt[n - 1] - bt[k]) / Math.max(1, n - 1 - k);
      return per > 0 ? (n - 1) + (t - bt[n - 1]) / per : n - 1;
    }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (bt[mid] <= t) lo = mid; else hi = mid; }
    const span = bt[hi] - bt[lo];
    return span > 0 ? lo + (t - bt[lo]) / span : lo;
  }

  function reelDateForBarIndex(b, fi) {
    if (b._src) return reelDateForBarIndex(b._src, fi + b._from);
    const n = b.t.length;
    if (!n) return null;
    // Past the newest bar there is no label to snap to. This used to clamp to
    // the last bar, so a handle dropped out in the blank space ahead of price
    // was saved at TODAY's date with the pointer's price — the line re-tilted
    // the moment it was released. Project a timestamp instead, with exactly the
    // spacing reelBarIndexForDate projects with, so the round trip is exact.
    if (fi > n - 1 + 0.5) {
      const bt = reelBarTimes(b);
      const k = Math.max(0, n - 1 - REEL_EXTRAP_BARS);
      const per = (bt[n - 1] - bt[k]) / Math.max(1, n - 1 - k);
      if (per > 0 && isFinite(bt[n - 1])) {
        const d = new Date(bt[n - 1] + (fi - (n - 1)) * per);
        if (!isNaN(d)) return d.toISOString().slice(0, 16).replace('T', ' ');
      }
    }
    // Before the OLDEST bar, the same in reverse (2026-11-01): it clamped to
    // bar 0, so a channel end dragged left of the data stuck at the first bar.
    // Same spacing as reelBarIndexForDate projects backwards with.
    if (fi < -0.5 && n > 1) {
      const bt = reelBarTimes(b);
      const k = Math.min(n - 1, REEL_EXTRAP_BARS);
      const per = (bt[k] - bt[0]) / k;
      if (per > 0 && isFinite(bt[0])) {
        const d = new Date(bt[0] + fi * per);
        if (!isNaN(d)) return d.toISOString().slice(0, 16).replace('T', ' ');
      }
    }
    const i = Math.round(Math.min(Math.max(0, fi), n - 1));
    return String(b.t[i]);          // full label — hour-precise when drawn on 1H/4H
  }

  // A starting channel that already sits on the chart, so the first drag is an
  // adjustment rather than a construction. Anchored a fifth in from each edge
  // of the visible window, on the closes there, and opened to the deepest
  // excursion between them — which is the channel you were going to draw.
  function reelDefaultChannel(b) {
    const n = b.c.length;
    if (n < 8) return null;
    const i1 = Math.floor(n * 0.2), i2 = Math.floor(n * 0.8);
    const p1 = b.c[i1], p2 = b.c[i2];
    if (p1 == null || p2 == null) return null;
    const m = (p2 - p1) / (i2 - i1);
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const lo = b.l[i], hi = b.h[i];
      if (lo == null || hi == null) continue;
      const base = p1 + m * (i - i1);
      if (hi - base >  worst) worst = hi - base;
      if (lo - base < -worst) worst = -(lo - base);
    }
    const half = (worst || Math.abs(p1) * 0.04) / 2;
    // The spine sits on the run between the two closes, with the edges opened
    // out either side of it, so a new channel starts centred on the move.
    return {
      kind: 'channel',
      t1: String(b.t[i1]), p1: p1 + half,
      t2: String(b.t[i2]), p2: p2 + half,
      up: half, dn: -half,
    };
  }

  // TWO channels on every chart and every timeframe (user request, 2026-09-18).
  //
  // Fitted to the VISIBLE window at first paint, exactly as a hand-added channel
  // is (channelAdd passes the same slice), so a seeded channel and a drawn one
  // start life identically. Panning afterwards does not refit either of them.
  //
  // Each channel belongs to a SWING LEG, not to a slice of the window. Read off
  // the user's own ALL_AX 4H chart (2026-09-18): one channel on the fall from the
  // January high to the April low, the other on the rally off that low which is
  // still running. So: the developing leg, and the completed one before it.
  //
  // Where the legs come from, read off the user's own ALL_AX / GOLD / US100
  // charts rather than invented: the window's HIGHEST HIGH and LOWEST LOW are
  // the boundary, and the big move between them is a leg. What decides whether
  // the move SINCE that last extreme is a leg of its own or just a pullback
  // inside the one before it is how much of that leg it has given back.
  //
  // Measured on the 4H bundles the user drew on (2026-09-18), move since the
  // last extreme as a share of the leg before it:
  //     ALL_AX 30%   GOLD 44%   BTCUSD 21%   ->  pullback, the leg still stands
  //     US100  60%                           ->  a new leg, and it is the one running
  // The user's ALL_AX channels are the 30% case: one channel on the rise from
  // the March low to the August high, with that -10% pullback held INSIDE it,
  // and the other on the fall that came before. A zigzag was tried first and got
  // this wrong — it broke the rise into two at the August high, which is exactly
  // what the user had not done.
  //
  // RETRACE_NEW_LEG is therefore the whole rule, and 0.5 is the classic place to
  // put it: give back half of a move and it is no longer a pullback in it.
  const RETRACE_NEW_LEG = 0.5;
  const MIN_LEG_BARS    = 8;        // shorter than this is a wick, not a leg

  // [developing, previous] as [i1, i2] index pairs, or fewer when the window
  // does not hold them.
  function reelSwingLegs(b) {
    const n = b.c.length;
    const hi = b.h || b.c, lo = b.l || b.c;
    let iHi = -1, iLo = -1;
    for (let i = 0; i < n; i++) {
      if (hi[i] != null && (iHi < 0 || hi[i] > hi[iHi])) iHi = i;
      if (lo[i] != null && (iLo < 0 || lo[i] < lo[iLo])) iLo = i;
    }
    if (iHi < 0 || iLo < 0 || iHi === iLo) return [];
    const A = Math.min(iHi, iLo), B = Math.max(iHi, iLo);
    const pA = A === iLo ? lo[A] : hi[A];
    const pB = B === iHi ? hi[B] : lo[B];
    const span = Math.abs(pB - pA);
    const last = b.c[n - 1];
    const frac = span && last != null ? Math.abs(last - pB) / span : 0;

    // Given back half the leg: the tail IS the leg now running, and the move
    // between the two extremes is the one before it.
    if (frac >= RETRACE_NEW_LEG && (n - 1 - B) >= MIN_LEG_BARS) return [[B, n - 1], [A, B]];

    // Otherwise the move between the extremes is still the developing leg, and
    // the previous one runs from the opposite extreme before it.
    let j = A;
    for (let i = 0; i <= A; i++) {
      if (A === iLo) { if (hi[i] != null && hi[i] > hi[j]) j = i; }
      else           { if (lo[i] != null && lo[i] < lo[j]) j = i; }
    }
    const legs = [[A, B]];
    if (A - j >= MIN_LEG_BARS) legs.push([j, A]);
    // Nothing before it — the leg starts at the left edge, as it does on a chart
    // that has run one way the whole window. The pullback since the last extreme
    // is then the second channel: it is the only other structure on the chart,
    // and two channels is what was asked for.
    else if ((n - 1 - B) >= MIN_LEG_BARS) legs.push([B, n - 1]);
    return legs;
  }

  // A channel fitted to bars [i1, i2], built the way the user draws one
  // (2026-09-18: "the trend line is parallel to the 500ma and it also include
  // price and the first top or bottom is the midway of the trend"):
  //   - SLOPE is the MA500's slope over the leg (least squares through the
  //     slowest ribbon series), so the channel runs parallel to the anchor;
  //   - the MIDLINE passes through the leg's first extreme — the low an up leg
  //     starts from, the high a down leg starts from;
  //   - the rails sit the SAME distance either side, far enough out to hold
  //     every high and low of the leg.
  // Price is what the rails contain; the ribbon is no longer forced inside.
  // Falls back to the slope of the closes when the leg holds too few MA500
  // samples (short history, or a leg shorter than the ribbon's sampling).
  function reelChannelForLeg(b, i1, i2) {
    if (i2 - i1 < MIN_LEG_BARS) return null;
    const n = b.c.length;
    const hi = b.h || b.c, lo = b.l || b.c;
    const lsSlope = pts => {
      if (pts.length < 2) return null;
      let sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (const [x, y] of pts) { sx += x; sy += y; sxx += x * x; sxy += x * y; }
      const k = pts.length, den = k * sxx - sx * sx;
      return den ? (k * sxy - sx * sy) / den : null;
    };
    const slow = (b.m && b.m.length) ? b.m[b.m.length - 1] : null;
    const mi = b.mi || ((b.m && b.m[0]) ? b.m[0].map((_, j) => Math.min(j * (b.ms || 1), n - 1)) : []);
    const maPts = [];
    if (slow) for (let j = 0; j < slow.length; j++) {
      const i = mi[j];
      if (i != null && i >= i1 && i <= i2 && slow[j] != null) maPts.push([i, slow[j]]);
    }
    let m = maPts.length >= 3 ? lsSlope(maPts) : null;
    if (m == null) {
      const cPts = [];
      for (let i = i1; i <= i2; i++) if (b.c[i] != null) cPts.push([i, b.c[i]]);
      m = lsSlope(cPts);
    }
    if (m == null) return null;
    const upLeg = (b.c[i2] != null && b.c[i1] != null) ? b.c[i2] >= b.c[i1] : m >= 0;
    const pivot = upLeg ? lo[i1] : hi[i1];
    if (pivot == null) return null;
    const at = i => pivot + m * (i - i1);
    let w = 0;
    for (let i = i1; i <= i2; i++) {
      const base = at(i);
      if (hi[i] != null) w = Math.max(w, Math.abs(hi[i] - base));
      if (lo[i] != null) w = Math.max(w, Math.abs(lo[i] - base));
    }
    if (!(w > 0)) return null;
    // EXTENDED across the whole panel, both ways, like a hand-drawn channel
    // (user, 2026-09-18: "make sure the channels are extended") — no clip flags.
    return { kind: 'channel', t1: String(b.t[i1]), p1: at(i1),
                              t2: String(b.t[i2]), p2: at(i2), up: w, dn: -w };
  }

  // TWO channels on every chart and every timeframe (user request, 2026-09-18):
  // the developing leg and the one before it. Falls back to the old
  // window/last-third pair when the window holds fewer than two legs — a chart
  // that has run one way the whole time still gets two channels rather than one
  // or none, and dragging one is how the reader tells it what they see.
  // OFF since 2026-09-24 (user: "remove the channels on all charts, I will add
  // manually"). Charts open with NO channels; the Drawing tools still add one
  // fitted to the window. The fitting code below is kept, unreached.
  const REEL_SEED_CHANNELS = false;
  // PROVENANCE (2026-09-30, user: "read the way i place the channel ... you
  // might get the logic and place for me"). Claude learns from the user's own
  // channels only, so each one says where it came from: `seed: 1` = placed by
  // this function and never moved; `made` = drawn by the user (ISO time);
  // `ed` = the last time the user dragged it (a moved seed loses `seed`).
  function reelSeedChannels(b) {
    const out = reelSeedChannelsRaw(b);
    out.forEach(c => { if (c) c.seed = 1; });
    return out;
  }
  function reelSeedChannelsRaw(b) {
    if (!REEL_SEED_CHANNELS) return [];
    const n = b && b.c ? b.c.length : 0;
    if (n < 24) return [];
    const out = [];
    for (const [i1, i2] of reelSwingLegs(b)) {
      // The FIRST leg back is the developing one: it runs to the last bar, so
      // the pullback since its extreme sits inside it — but never past today.
      const ch = reelChannelForLeg(b, i1, out.length === 0 ? n - 1 : i2);
      if (ch) out.push(ch);
      if (out.length === 2) break;
    }
    if (out.length === 2) return out;                   // [developing, previous]
    // A window with no legs to find (flat, or too short) still gets its pair,
    // fitted the old way — whole window and last third.
    const cut  = Math.floor(n * 2 / 3);
    const tail = { c: b.c.slice(cut), l: b.l.slice(cut),
                   h: b.h.slice(cut), t: b.t.slice(cut) };
    const pair = [reelDefaultChannel(b), reelDefaultChannel(tail)];
    return pair.every(Boolean) ? pair : out;
  }

  // ── The other two tools ──────────────────────────────────────────────
  // Both start fitted to what is on screen, for the same reason the channel
  // does: the first drag should be an adjustment, not a construction.

  // Circle (user, 2026-09-26: "there is no circling tool") — to ring an area of
  // the chart the way the user marks setups on screenshots. Stored as the two
  // opposite corners of its box, (t1,p1) and (t2,p2), exactly like a trend
  // line, so drag, move, duplicate, undo, sync and the timeframe link all work
  // unchanged. Anchored in (date, price), so it rings the same bars on every
  // timeframe. Starts around the last fifth of the window.
  function reelDefaultCircle(b) {
    const n = b.c.length;
    if (n < 8) return null;
    // Small: a few bars near the right, not a quarter of the chart — on a
    // two-year Daily view a wide default ringed most of the price history.
    const i1 = Math.floor(n * 0.74), i2 = Math.max(i1 + 2, Math.floor(n * 0.82));
    let lo = Infinity, hi = -Infinity;
    for (let i = i1; i <= i2; i++) {
      if (b.l[i] != null && b.l[i] < lo) lo = b.l[i];
      if (b.h[i] != null && b.h[i] > hi) hi = b.h[i];
    }
    if (!isFinite(lo) || !isFinite(hi)) return null;
    const pad = (hi - lo) * 0.15 || hi * 0.01;
    return { kind: 'circle', t1: String(b.t[i1]), p1: hi + pad,
                             t2: String(b.t[i2]), p2: lo - pad };
  }

  // Triangle (user, 2026-09-27: "add a triangle to the drawing tools"). Three
  // free corners, (t1,p1) (t2,p2) (t3,p3), each dragged on its own — so it can
  // mark a converging pattern or any three swing points. Anchored in (date,
  // price) like the circle. Starts as a right-pointing wedge around the same
  // few bars the circle uses: top-left on the highs, bottom-left on the lows,
  // apex to the right at the middle.
  function reelDefaultTriangle(b) {
    const c = reelDefaultCircle(b);
    if (!c) return null;
    const i1 = reelBarIndexForDate(b, c.t1), i2 = reelBarIndexForDate(b, c.t2);
    const t3 = i1 == null || i2 == null ? null : reelDateForBarIndex(b, i2 + (i2 - i1));
    return { kind: 'triangle', t1: c.t1, p1: c.p1, t2: c.t1, p2: c.p2,
                               t3: t3 || c.t2, p3: (c.p1 + c.p2) / 2 };
  }

  function reelDefaultTrend(b) {
    const n = b.c.length;
    if (n < 8) return null;
    const i1 = Math.floor(n * 0.2), i2 = Math.floor(n * 0.8);
    if (b.c[i1] == null || b.c[i2] == null) return null;
    return { kind: 'trend', t1: String(b.t[i1]), p1: b.c[i1],
                            t2: String(b.t[i2]), p2: b.c[i2] };
  }

  // Eleven price lines, 0% to 100% — TEN even divisions (user, 2026-10-21:
  // "10 divisions and not 9"; it was ten lines, 10%..100%, from 2026-09-11).
  // Stored as two anchors — the 0% and 30% lines, p1 and p4 — because those
  // are the two the reader drags: every line sits at p1 + k × (p4 − p1) / 3,
  // so the set stays even whichever handle moves. It STARTS FROM 0 (user,
  // 2026-10-21: "make sure they start from 0 and not 10%"): p1, the first
  // line, is 0%, so a ladder saved when p1 read 10% now reads 0% there and
  // gains a 100% line on top. Starts spanning the visible range, 0% on the
  // lowest low and 100% on the highest high.
  const LADDER_LINES = 11;
  function reelDefaultLadder(b) {
    const lows = b.l.filter(v => v != null), highs = b.h.filter(v => v != null);
    if (!lows.length || !highs.length) return null;
    const lo = Math.min(...lows), hi = Math.max(...highs);
    if (!(hi > lo)) return null;
    const step = (hi - lo) / (LADDER_LINES - 1);
    // A new ladder starts WITH its % labels (user, 2026-11-13: "as a default
    // include the % labels in"; from 2026-11-01 they started hidden). The %
    // button still hides them. Ladders already drawn keep their setting.
    // And on Thick (user, 2026-11-05: "when I place a new one it must always
    // be on thick"); Thin / Medium still change it.
    return { kind: 'ladder', p1: lo, p4: lo + 3 * step, strokeWeight: 3 };
  }

  function reelDefaultHLine(b) {
    const n = b.c.length;
    for (let i = n - 1; i >= 0; i--) if (b.c[i] != null) return { kind: 'hline', p: b.c[i] };
    return null;
  }

  // Vertical line: three quarters of the way across the window, on a bar.
  function reelDefaultVLine(b) {
    const n = b.c.length;
    if (!n) return null;
    return { kind: 'vline', t: String(b.t[Math.floor((n - 1) * 0.75)]) };
  }

  // Entry marker: starts ON a candle — three quarters of the way across the
  // window, at that bar's close — and runs a short way to the right.
  function reelDefaultEntry(b) {
    const n = b.c.length;
    if (n < 4) return null;
    let i = Math.floor(n * 0.75);
    while (i > 0 && b.c[i] == null) i--;
    if (b.c[i] == null) return null;
    const len = Math.max(4, Math.round(n * 0.1));
    const t2 = reelDateForBarIndex(b, i + len);
    return t2 ? { kind: 'entry', t: String(b.t[i]), p: b.c[i], t2 } : null;
  }

  // BUY / SELL VIEW MARKERS (user, 2026-09-30: "give me the markers i can place
  // for you to read so you can [check] my view ... green for buy and red for
  // sell"). An entry mark with a `side`, dropped ON THE LATEST BAR at its close
  // and stamped with when it was placed (`made`) and on which chart (`tf`), so
  // a call made live can be told apart from one drawn back in history. Read
  // from the synced drawings and graded by research/grade_views.py.
  function reelDefaultView(vb, side, chans) {
    // Always the NEWEST bar of the whole bundle, even when the chart is panned
    // back — a view is a call about now.
    const b = vb._src || vb;
    const n = b.c.length;
    let i = n - 1;
    while (i > 0 && b.c[i] == null) i--;
    if (b.c[i] == null) return null;
    const made = new Date().toISOString().slice(0, 16);
    // Inside a channel the line fills the HALF of it the price is in, from
    // the middle line to the edge (user, 2026-12-11: "fit perfectly inside
    // the channel in the half side where price is").
    const fit = reelViewChannelFit(b, i, b.c[i], chans);
    if (fit) return { kind: 'entry', side, t0: fit[0], t: String(b.t[i]), p: b.c[i], t2: fit[1], made, tf: timeframe };
    // Centred on the EXACT price and bar it was pressed at (user, 2026-09-30:
    // "a mid point in exact point price is when i press it"), a short line
    // either side; ← / → in the props row run it to the chart's edge.
    const len = Math.max(4, Math.round(vb.c.length * 0.06));
    const t0 = reelDateForBarIndex(b, i - len), t2 = reelDateForBarIndex(b, i + len);
    return t2 ? { kind: 'entry', side, t0, t: String(b.t[i]), p: b.c[i], t2, made, tf: timeframe } : null;
  }
  // The two dates where price `p` meets the middle line and the edge of the
  // half of a channel it sits in at bar `i`, or null when no channel shown on
  // this chart holds the price there (or the channel is too flat to meet it
  // within a bundle's length). The narrowest channel wins when they overlap.
  // Dates are exact, not snapped to a bar, so the ends sit ON the lines.
  function reelViewChannelFit(b, i, p, chans) {
    let best = null;
    for (const d of chans || []) {
      if (!d || d.kind !== 'channel' || !drawShownOn(d, timeframe)) continue;
      const i1 = reelBarIndexForDate(b, d.t1), i2 = reelBarIndexForDate(b, d.t2);
      if (i1 == null || i2 == null || Math.abs(i2 - i1) < 1e-6) continue;
      const m = (d.p2 - d.p1) / (i2 - i1);                 // price per bar
      const spine = d.p1 + m * (i - i1);
      const top = spine + Math.max(d.up, d.dn), bot = spine + Math.min(d.up, d.dn), mid = spine + (d.up + d.dn) / 2;
      if (!(p <= top && p >= bot) || !(Math.abs(m) > 0)) continue;
      const edge = p >= mid ? top : bot;
      const ja = i + (p - mid) / m, jb = i + (p - edge) / m;
      const lo = Math.min(ja, jb), hi = Math.max(ja, jb);
      if (!isFinite(lo) || !isFinite(hi) || hi - lo > b.c.length) continue;
      if (!best || top - bot < best.w) best = { w: top - bot, lo, hi };
    }
    if (!best) return null;
    const t0 = reelDateAtIndex(b, best.lo), t2 = reelDateAtIndex(b, best.hi);
    return t0 && t2 ? [t0, t2] : null;
  }
  // The exact date at a fractional bar index of a FULL bundle: between two
  // bars it is interpolated, the inverse of reelBarIndexForDate; outside the
  // bundle reelDateForBarIndex projects it with the same spacing.
  function reelDateAtIndex(b, fi) {
    const bt = reelBarTimes(b), n = bt.length;
    if (!(fi >= 0 && fi <= n - 1)) return reelDateForBarIndex(b, fi);
    const k = Math.min(Math.floor(fi), n - 2), f = fi - k;
    if (n < 2 || !isFinite(bt[k]) || !isFinite(bt[k + 1])) return reelDateForBarIndex(b, fi);
    const d = new Date(bt[k] + (bt[k + 1] - bt[k]) * f);
    return isNaN(d) ? null : d.toISOString().slice(0, 16).replace('T', ' ');
  }

  // ▲ / ▼ place ONE tool with one tap (user, 2026-12-11: "this should be
  // embedded with the buy and sell buttons"): a Position whose entry carries
  // the Buy / Sell line, fitted to the channel half the price is in
  // (reelDefaultView), with its target and stop. channelAdd places it and
  // opens its Position tab, as the Draw tile did.
  function viewMarkBtns(name) {
    const n = escText(name);
    return `<button class="reel-share-btn reel-vm is-buy" data-act="view-mark" data-side="buy" data-name="${n}" aria-label="Place a buy: line with TP / SL" title="Buy">▲</button>`
         + `<button class="reel-share-btn reel-vm is-sell" data-act="view-mark" data-side="sell" data-name="${n}" aria-label="Place a sell: line with TP / SL" title="Sell">▼</button>`;
  }

  function reelDefaultDrawing(kind, b, dir, name) {
    if (kind === 'buy' || kind === 'sell') return reelDefaultView(b, kind, name ? channelsFor(name) : []);
    if (kind === 'entry') return reelDefaultEntry(b);
    if (kind === 'pos') return reelDefaultPos(b._src || b, dir);
    if (kind === 'trend') return reelDefaultTrend(b);
    if (kind === 'circle') return reelDefaultCircle(b);
    if (kind === 'triangle') return reelDefaultTriangle(b);
    if (kind === 'hline') return reelDefaultHLine(b);
    if (kind === 'vline') return reelDefaultVLine(b);
    if (kind === 'ladder') return reelDefaultLadder(b);
    return reelDefaultChannel(b);
  }

  // ── Linked drawings (2026-09-26) ─────────────────────────────────────
  // Drawings are kept per (instrument, timeframe) — the user's 2026-09-08 call —
  // but one carrying a `link` id lives on EVERY chart timeframe of its
  // instrument as a copy with the same id. It is anchored in (date, price), so
  // the copy sits in the same place. Any saved change to a linked drawing — a
  // move, colour, lock, bold, delete, undo — is mirrored onto its copies here,
  // at the one save every edit passes through. Each chart keeps its own edit
  // time, so sync merges the copies like any other drawing.
  function drawLinkId() {
    return 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  // Which timeframes a drawing shows on (user, 2026-10-19: "choose where my
  // drawing tools show on which time frames"). An unlinked drawing lives only
  // on its own chart. A linked one is copied onto every chart timeframe and
  // shown on those in `tfs`; a link made before `tfs` existed keeps its old
  // rule — everywhere but Daily (the 2026-09-26 call, see reelChannelsSvg).
  function drawShownOn(d, tf) {
    if (!d || !d.link) return true;
    return Array.isArray(d.tfs) ? d.tfs.includes(tf) : tf !== 'D';
  }
  function drawShownTfs(d, own) {
    const tfs = tabTfs('charts');
    return d && d.link ? tfs.filter(tf => drawShownOn(d, tf)) : [own];
  }
  // Turn one timeframe on or off for a drawing. Only its own chart → an
  // ordinary unlinked drawing again (channelLinkSync removes the copies);
  // anything else → linked, shown where chosen. At least one stays on.
  function drawToggleTf(d, tf, own) {
    const all = tabTfs('charts');
    if (!d || !all.includes(tf)) return false;
    const on = new Set(drawShownTfs(d, own));
    if (on.has(tf)) on.delete(tf); else on.add(tf);
    if (!on.size) return false;
    if (on.size === 1 && on.has(own)) { delete d.link; delete d.tfs; return true; }
    if (!d.link) d.link = drawLinkId();
    d.tfs = all.filter(t => on.has(t));
    return true;
  }
  function channelLinkSync() {
    const tfs = tabTfs('charts');
    // The charts THIS save changed, found against the last snapshot — fixed
    // before anything is mirrored, so a copy just written is never read back as
    // a source and fed the other way.
    const changed = [];
    for (const name of Object.keys(instChannels))
      for (const tf of tfs) {
        const cur = instChannels[name][tf];
        const k = chKey(name, tf);
        if ((cur ? JSON.stringify(cur) : undefined) !== channelSnap[k]) changed.push([name, tf, k]);
      }
    for (const [name, tf, k] of changed) {
      const per  = instChannels[name];
      const list = per[tf] || [];
      // A duplicate carries its original's id; it is a new drawing, so it gets
      // its own (and is copied across as one).
      const now = new Set();
      for (const d of list) if (d.link) {
        if (now.has(d.link)) d.link = drawLinkId();
        now.add(d.link);
      }
      const before = new Set();
      try { (JSON.parse(channelSnap[k] || '[]') || []).forEach(d => d && d.link && before.add(d.link)); } catch (_) {}
      for (const o of tfs) {
        if (o === tf) continue;
        let ol = per[o];
        if (Array.isArray(ol)) {
          // Deleted here (or unlinked here) → gone there too.
          for (let i = ol.length - 1; i >= 0; i--)
            if (ol[i] && ol[i].link && before.has(ol[i].link) && !now.has(ol[i].link)) ol.splice(i, 1);
        }
        for (const d of list) {
          if (!d.link) continue;
          const copy = JSON.parse(JSON.stringify(d));
          if (!Array.isArray(ol)) ol = per[o] = [];
          const j = ol.findIndex(x => x && x.link === d.link);
          if (j < 0) { ol.push(copy); continue; }
          // In place: a drag on that chart may be holding this object.
          for (const key of Object.keys(ol[j])) delete ol[j][key];
          Object.assign(ol[j], copy);
        }
      }
    }
  }

  // ONE-TIME LADDER CLEANUP (user, 2026-11-03: "I need the old percentage
  // that stood alone and not the 1h and the 4h divisions that go together
  // with the daily chart to be removed. The new ones remain", and "Daily
  // percentage lines must have 4 and 1 active, obviously with an option to
  // deactivate"). Once per device, after its first sync pull:
  //  - a ladder on 1H or 4H that is not a Daily ladder (drawn there on its
  //    own, before Daily ladders showed on 1H/4H) is deleted;
  //  - a Daily ladder that was never linked (drawn before linking) is linked
  //    and shown on 1H and 4H; its chips can still turn them off. A linked
  //    Daily ladder keeps whatever its chips say.
  // It saves like any edit, so the deletions reach the other devices as the
  // newer edit of those charts. Run only after a pull, so it never stamps an
  // out-of-date chart as new.
  const LADDER_CLEANUP_KEY = 'sp-ladder-cleanup-2026-11-03';
  function ladderCleanupOnce() {
    try { if (localStorage.getItem(sk(LADDER_CLEANUP_KEY))) return 0; } catch (_) { return 0; }
    const all = tabTfs('charts');
    const showOn = all.filter(t => t === 'D' || LADDER_SUB_TFS.has(t));
    let n = 0;
    for (const name of Object.keys(instChannels)) {
      const per = instChannels[name] || {};
      for (const tf of ['1H', '4H']) {
        const list = per[tf];
        if (!Array.isArray(list)) continue;
        const keep = list.filter(d => !(d && d.kind === 'ladder' && !ladderIsDaily(d) && !ladderHome(d)));
        if (keep.length !== list.length) { n += list.length - keep.length; per[tf] = keep; }
      }
      for (const d of per.D || []) {
        if (!d || d.kind !== 'ladder' || d.link) continue;
        d.link = drawLinkId(); d.tfs = showOn.slice(); n++;
      }
    }
    if (n) channelSave();
    try { localStorage.setItem(sk(LADDER_CLEANUP_KEY), String(Date.now())); } catch (_) {}
    if (n) { try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); } }
    return n;
  }

  // DAILY LADDERS OFF 4H, ONCE PER DEVICE (user, 2026-11-04: "remove 4h").
  // Every Daily ladder (linked, shown on Daily) stops showing on 4H: '4H' is
  // taken out of its `tfs` on every copy, after the first sync pull of the
  // visit like ladderCleanupOnce, and saved through channelSave so the other
  // devices get it. Ladders drawn on 4H itself are left alone, and the 4H
  // chip on a Daily ladder still turns it back on there.
  // Re-keyed 2026-11-07 (4H removed permanently) so it runs once more on
  // every device, after ladderOn4hOnce (2026-11-05, now deleted) had put
  // Daily ladders back on 4H.
  // MONTHLY LADDERS ON 1H, ONCE PER DEVICE (2026-11-13): ladders drawn on
  // Monthly between the first build (Monthly + Daily) and the chain down to
  // 1H the same day get '1H' added, like a new one. Their chips still turn
  // it off.
  const LADDER_M1H_KEY = 'sp-ladder-m1h-2026-11-13';
  function ladderMonthly1hOnce() {
    try { if (localStorage.getItem(sk(LADDER_M1H_KEY))) return 0; } catch (_) { return 0; }
    if (!tabTfs('charts').includes('1H')) return 0;
    let n = 0;
    for (const name of Object.keys(instChannels)) {
      for (const list of Object.values(instChannels[name] || {})) {
        if (!Array.isArray(list)) continue;
        for (const d of list) {
          if (!d || d.kind !== 'ladder' || ladderHome(d) !== 'M' || !Array.isArray(d.tfs) || d.tfs.includes('1H')) continue;
          d.tfs = tabTfs('charts').filter(t => t === '1H' || d.tfs.includes(t)); n++;
        }
      }
    }
    if (n) channelSave();
    try { localStorage.setItem(sk(LADDER_M1H_KEY), String(Date.now())); } catch (_) {}
    if (n) { try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); } }
    return n;
  }
  // OLD MONTHLY LADDERS DELETED, ONCE PER DEVICE (user, 2026-11-13, a BTC
  // ladder not split on 1H like GOLD's: "Has to be the same across", then
  // "that why i asked for all the old ladders to go"). Every ladder on the
  // Monthly chart without `home` (drawn there before Monthly ladders, or a
  // linked ladder with its Monthly chip on) is deleted with all its linked
  // copies, so a ladder drawn on Monthly from now on is the only kind. Daily
  // ladders that never showed on Monthly, and drawings that are not
  // ladders, are not touched.
  const LADDER_OLDM_KEY = 'sp-ladder-oldm-2026-11-13';
  function ladderOldMonthlyDeleteOnce() {
    try { if (localStorage.getItem(sk(LADDER_OLDM_KEY))) return 0; } catch (_) { return 0; }
    let n = 0;
    for (const name of Object.keys(instChannels)) {
      const per = instChannels[name] || {};
      if (!Array.isArray(per.M)) continue;
      // SHOWN on Monthly, not merely stored there: every linked drawing has
      // a copy in every timeframe's list (channelLinkSync), so a Daily
      // ladder sits in the M list too while showing on Daily and 1H only.
      const old = per.M.filter(d => d && d.kind === 'ladder' && !d.home && drawShownOn(d, 'M'));
      if (!old.length) continue;
      const links = new Set(old.map(d => d.link).filter(Boolean));
      n += old.length;
      for (const tf of Object.keys(per)) {
        if (!Array.isArray(per[tf])) continue;
        per[tf] = per[tf].filter(d => !(d && d.kind === 'ladder' && (old.includes(d) || (d.link && links.has(d.link)))));
      }
    }
    if (n) channelSave();
    try { localStorage.setItem(sk(LADDER_OLDM_KEY), String(Date.now())); } catch (_) {}
    if (n) { try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); } }
    return n;
  }
  // MONTHLY LADDERS ON EVERY TIMEFRAME, ONCE PER DEVICE (2026-11-13, "make
  // all active as a default"): Monthly ladders drawn before get every
  // timeframe a new one shows on (now Daily and 1H; Weekly until its chart was
  // removed, 2026-11-16). Their chips still turn any off.
  const LADDER_MW_KEY = 'sp-ladder-mw-2026-11-13';
  function ladderMonthlyAllOnce() {
    try { if (localStorage.getItem(sk(LADDER_MW_KEY))) return 0; } catch (_) { return 0; }
    const all = tabTfs('charts');
    const want = t => t === 'M' || (LADDER_HOME_SUB.M[t] || []).length;
    let n = 0;
    for (const name of Object.keys(instChannels)) {
      for (const list of Object.values(instChannels[name] || {})) {
        if (!Array.isArray(list)) continue;
        for (const d of list) {
          if (!d || d.kind !== 'ladder' || ladderHome(d) !== 'M' || !Array.isArray(d.tfs) || all.filter(want).every(t => d.tfs.includes(t))) continue;
          d.tfs = all.filter(t => want(t) || d.tfs.includes(t)); n++;
        }
      }
    }
    if (n) channelSave();
    try { localStorage.setItem(sk(LADDER_MW_KEY), String(Date.now())); } catch (_) {}
    if (n) { try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); } }
    return n;
  }
  // ONLY YEARLY LADDERS (user, 2026-12-12: "The only ladder should be the
  // yearly", then of the Daily and Monthly ladders: "Remove last two",
  // "Delete"). New ladders are drawn on Yearly only (the tool is offered
  // there alone, channelAdd refuses elsewhere); the sync worker alerts on no
  // other kind.
  const LADDER_DRAW_TF = 'Y';
  // ONCE PER DEVICE, after a sync pull like the other ladder updates: every
  // Monthly ladder (`home: 'M'`) and Daily ladder (linked, shown on Daily, no
  // home; or any other non-Yearly ladder shown on the Daily or Monthly
  // chart) is deleted with all its linked copies. It saves like any edit, so the
  // deletions reach the other devices as the newer edit of those charts.
  // Yearly ladders, and a ladder drawn on its own on 1H / 2H, are not touched.
  const LADDER_MD_DEL_KEY = 'sp-ladder-md-delete-2026-12-12';
  // A ladder SHOWN on the Daily or Monthly chart that is not Yearly is one of
  // them (its whole link goes). Every linked drawing keeps a hidden copy in
  // every timeframe's list (channelLinkSync): a ladder drawn on 1H and
  // linked to 2H has one on Daily too, and is not deleted for it.
  const ladderIsMonthlyOrDaily = (d, tf) => !!(d && d.kind === 'ladder' && ladderHome(d) !== 'Y'
    && (ladderHome(d) === 'M' || ladderIsDaily(d) || ((tf === 'M' || tf === 'D') && drawShownOn(d, tf))));
  function ladderMonthlyDailyDeleteOnce() {
    try { if (localStorage.getItem(sk(LADDER_MD_DEL_KEY))) return 0; } catch (_) { return 0; }
    let n = 0;
    for (const name of Object.keys(instChannels)) {
      const per = instChannels[name] || {};
      const links = new Set();
      for (const tf of Object.keys(per)) for (const d of Array.isArray(per[tf]) ? per[tf] : []) if (ladderIsMonthlyOrDaily(d, tf) && d.link) links.add(d.link);
      for (const tf of Object.keys(per)) {
        if (!Array.isArray(per[tf])) continue;
        const keep = per[tf].filter(d => !(ladderIsMonthlyOrDaily(d, tf) || (d && d.kind === 'ladder' && d.link && links.has(d.link))));
        if (keep.length !== per[tf].length) { n += per[tf].length - keep.length; per[tf] = keep; }
      }
    }
    if (n) channelSave();
    try { localStorage.setItem(sk(LADDER_MD_DEL_KEY), String(Date.now())); } catch (_) {}
    if (n) { try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); } }
    return n;
  }
  // YEARLY LADDERS ON EVERY TIMEFRAME, ONCE PER DEVICE (user, 2026-12-12: "as
  // a standard yearly ladder should show on all timeframes with its splits"):
  // every Yearly ladder is switched on for every timeframe the app shows
  // (Yearly, Monthly, Daily and 2H; 1H too until it was hidden on 2026-12-12),
  // split there as LADDER_HOME_SUB.Y says, including ones with a timeframe
  // switched off before. Its chips still turn any off afterwards.
  const LADDER_Y_ALL_KEY = 'sp-ladder-yearly-all-2026-12-12';
  function ladderYearlyAllOnce() {
    try { if (localStorage.getItem(sk(LADDER_Y_ALL_KEY))) return 0; } catch (_) { return 0; }
    const want = tabTfs('charts').filter(t => t === 'Y' || (LADDER_HOME_SUB.Y[t] || []).length);
    let n = 0;
    for (const name of Object.keys(instChannels)) {
      for (const list of Object.values(instChannels[name] || {})) {
        if (!Array.isArray(list)) continue;
        for (const d of list) {
          if (!d || d.kind !== 'ladder' || ladderHome(d) !== 'Y' || !d.link || (Array.isArray(d.tfs) && d.tfs.join() === want.join())) continue;
          d.tfs = want.slice(); n++;
        }
      }
    }
    if (n) channelSave();
    try { localStorage.setItem(sk(LADDER_Y_ALL_KEY), String(Date.now())); } catch (_) {}
    if (n) { try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); } }
    return n;
  }
  // YEARLY LADDERS ON 3H, ONCE PER DEVICE (2026-12-16): the pass above ran
  // before 3H existed, so a Yearly ladder saved then is not on 3H. Each one is
  // switched on there too, in the order the app lists the timeframes, keeping
  // whatever its chips switched off elsewhere. Waits (no key) while 3H is not
  // shown or takes no Yearly split.
  const LADDER_Y_3H_KEY = 'sp-ladder-yearly-3h-2026-12-16';
  function ladderYearlyAddTfOnce(tf, key) {
    try { if (localStorage.getItem(sk(key))) return 0; } catch (_) { return 0; }
    const order = tabTfs('charts');
    if (!order.includes(tf) || !(LADDER_HOME_SUB.Y[tf] || []).length) return 0;
    let n = 0;
    for (const name of Object.keys(instChannels)) {
      for (const list of Object.values(instChannels[name] || {})) {
        if (!Array.isArray(list)) continue;
        for (const d of list) {
          if (!d || d.kind !== 'ladder' || ladderHome(d) !== 'Y' || !d.link || !Array.isArray(d.tfs) || d.tfs.includes(tf)) continue;
          d.tfs = order.filter(t => t === tf || d.tfs.includes(t)); n++;
        }
      }
    }
    if (n) channelSave();
    try { localStorage.setItem(sk(key), String(Date.now())); } catch (_) {}
    if (n) { try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); } }
    return n;
  }
  const ladderYearly3hOnce = () => ladderYearlyAddTfOnce('3H', LADDER_Y_3H_KEY);
  // The same for 15m (added 2026-12-22).
  const ladderYearly15mOnce = () => ladderYearlyAddTfOnce('15m', 'sp-ladder-yearly-15m-2026-12-22');
  // And for 1m and 2m, back on 2026-12-31. New keys: adding 10m on 2026-12-30
  // took them off every saved ladder, as they were switched off then.
  const ladderYearlyShortOnce = () => ladderYearlyAddTfOnce('1m', 'sp-ladder-yearly-1m-2026-12-31') + ladderYearlyAddTfOnce('2m', 'sp-ladder-yearly-2m-2026-12-31');
  // YEARLY LADDERS LINKED, ONCE PER DEVICE (2026-11-26): a ladder drawn on
  // Yearly before Yearly ladders chained down (unlinked, no `home`) becomes
  // one, shown on Yearly, Monthly, Daily and 1H like a new one; channelSave
  // copies it onto those charts. Linked ladders keep what their chips say.
  const LADDER_Y_KEY = 'sp-ladder-yearly-2026-11-26';
  function ladderYearlyLinkOnce() {
    try { if (localStorage.getItem(sk(LADDER_Y_KEY))) return 0; } catch (_) { return 0; }
    const tfs = tabTfs('charts').filter(t => t === 'Y' || (LADDER_HOME_SUB.Y[t] || []).length);
    let n = 0;
    for (const name of Object.keys(instChannels)) {
      for (const d of (instChannels[name] || {}).Y || []) {
        if (!d || d.kind !== 'ladder' || d.link || d.home) continue;
        d.link = drawLinkId(); d.home = 'Y'; d.tfs = tfs.slice(); n++;
      }
    }
    if (n) channelSave();
    try { localStorage.setItem(sk(LADDER_Y_KEY), String(Date.now())); } catch (_) {}
    if (n) { try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); } }
    return n;
  }
  // LADDERS WHOLLY BELOW ZERO DELETED, ONCE PER DEVICE (2026-11-26): a ladder
  // whose every line, stacks included, is below price 0 draws nothing on any
  // chart. channelAdd's offset made them (see there): each tap on Ladder on a
  // chart with many linked drawings saved one more, unseen, on every
  // timeframe it is linked to. Deleted with all their linked copies. A ladder
  // with any line at or above zero is not touched.
  const LADDER_SUBZERO_KEY = 'sp-ladder-subzero-2026-11-26';
  function ladderBelowZeroOnce() {
    try { if (localStorage.getItem(sk(LADDER_SUBZERO_KEY))) return 0; } catch (_) { return 0; }
    const unseen = d => {
      if (!d || d.kind !== 'ladder') return false;
      const ls = ladderLines(d, timeframe);
      return ls.length > 0 && ls.every(ln => ln.p < -1e-9);
    };
    let n = 0;
    for (const name of Object.keys(instChannels)) {
      const per = instChannels[name] || {};
      const lists = Object.keys(per).filter(tf => Array.isArray(per[tf]));
      const dead = lists.flatMap(tf => per[tf].filter(unseen));
      if (!dead.length) continue;
      const links = new Set(dead.map(d => d.link).filter(Boolean));
      for (const tf of lists) {
        const keep = per[tf].filter(d => !(d && d.kind === 'ladder' && (dead.includes(d) || (d.link && links.has(d.link)))));
        n += per[tf].length - keep.length;
        per[tf] = keep;
      }
    }
    if (n) channelSave();
    try { localStorage.setItem(sk(LADDER_SUBZERO_KEY), String(Date.now())); } catch (_) {}
    if (n) { try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); } }
    return n;
  }
  const LADDER_NO4H_KEY = 'sp-ladder-no4h-2026-11-07';
  function ladderNo4hOnce() {
    try { if (localStorage.getItem(sk(LADDER_NO4H_KEY))) return 0; } catch (_) { return 0; }
    let n = 0;
    for (const name of Object.keys(instChannels)) {
      const per = instChannels[name] || {};
      for (const list of Object.values(per)) {
        if (!Array.isArray(list)) continue;
        for (const d of list) {
          if (!d || d.kind !== 'ladder' || !ladderIsDaily(d) || !d.tfs.includes('4H')) continue;
          d.tfs = d.tfs.filter(t => t !== '4H'); n++;
        }
      }
    }
    if (n) channelSave();
    try { localStorage.setItem(sk(LADDER_NO4H_KEY), String(Date.now())); } catch (_) {}
    if (n) { try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); } }
    return n;
  }

  // DAILY LADDERS ON THICK, ONCE PER DEVICE (user, 2026-11-05: "As a
  // standard the daily percentage lines must always be on thick. Apply it
  // across all charts where it's placed"). Every Daily ladder — on Daily and
  // its linked copies on other timeframes — is set to Thick (strokeWeight 3),
  // after the first sync pull like the two cleanups above, saved through
  // channelSave so the other devices get it. Ladders drawn on their own on
  // another timeframe are left alone; Thin / Medium still work afterwards.
  const LADDER_THICK_KEY = 'sp-ladder-thick-2026-11-05';
  // DAILY LADDERS DASHED AND THIN, ONCE PER DEVICE (user, 2026-11-07:
  // "Replace all daily chart percentages lines with dash lines", on Thin).
  // Every Daily ladder — on Daily and its linked 1H / 4H copies — that is
  // not dashed yet turns dashed and Thin, saved through channelSave so the
  // other devices get it. Runs after ladderThickOnce on the first sync pull.
  // A ladder the user has since set back to dotted carries `dashOff` and is
  // left alone, so a device that runs this later cannot undo that choice.
  // Ladders drawn on their own on another timeframe are left alone.
  const LADDER_DASH_KEY = 'sp-ladder-dash-2026-11-07';
  function ladderDashOnce() {
    try { if (localStorage.getItem(sk(LADDER_DASH_KEY))) return 0; } catch (_) { return 0; }
    let n = 0;
    for (const name of Object.keys(instChannels)) {
      const per = instChannels[name] || {};
      for (const [tf, list] of Object.entries(per)) {
        if (!Array.isArray(list)) continue;
        for (const d of list) {
          if (!d || d.kind !== 'ladder' || ladderHome(d) || !(tf === 'D' || ladderIsDaily(d)) || d.dash || d.dashOff) continue;
          d.dash = true; d.strokeWeight = 1; n++;
        }
      }
    }
    if (n) channelSave();
    try { localStorage.setItem(sk(LADDER_DASH_KEY), String(Date.now())); } catch (_) {}
    if (n) { try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); } }
    return n;
  }
  function ladderThickOnce() {
    try { if (localStorage.getItem(sk(LADDER_THICK_KEY))) return 0; } catch (_) { return 0; }
    let n = 0;
    for (const name of Object.keys(instChannels)) {
      const per = instChannels[name] || {};
      for (const [tf, list] of Object.entries(per)) {
        if (!Array.isArray(list)) continue;
        for (const d of list) {
          if (!d || d.kind !== 'ladder' || ladderHome(d) || !(tf === 'D' || ladderIsDaily(d)) || d.strokeWeight === 3 || d.dash) continue;
          d.strokeWeight = 3; n++;
        }
      }
    }
    if (n) channelSave();
    try { localStorage.setItem(sk(LADDER_THICK_KEY), String(Date.now())); } catch (_) {}
    if (n) { try { reelRepaintVisible(); } catch (e) { reportFailure('repaint charts', e); } }
    return n;
  }

  function channelSave() {
    scheduleWorkBackup();
    channelLinkSync();
    // Another window may have saved since: its newer charts are taken in first,
    // so this save never puts back an older copy of them.
    const other = windowsRead();
    channelStampChanges();
    if (other) { channelMergeRemote(other, false, true); storeWork(sk('sp-channels-mod'), JSON.stringify(channelMod), 'drawings'); }
    windowsSeen = JSON.stringify(instChannels);
    storeWork(sk('sp-channels'), windowsSeen, 'drawings');
    syncPushDrawings();
  }

  // Open (or close) the drawing tools on one card.
  //
  // It does NOT place anything. Until 2026-09-12 a first tap dropped a default
  // CHANNEL on the chart before you had chosen a tool — so asking to see the
  // tools left you with a channel to delete, and the button named one of the
  // four tools by picking it for you. Now the tap only opens the tool row
  // (`[data-tools]`, shown by reelSyncChannelButtons while reel.editing is this
  // card); a drawing appears when you tap the tool you actually want, which is
  // channelAdd's job.
  function channelToggleEdit(name, host) {
    // Locked is a real gate, not a label. Unlocking goes STRAIGHT into editing:
    // you only unlock in order to change something, and making that two taps
    // read as "I cannot adjust the channel any more".
    // (The old "tap Unlock to edit" shortcut is gone: each drawing now carries
    // its own lock in the properties row, so this button only opens and closes
    // Draw mode and never changes a drawing.)
    if (reel.editing === name) { reel.editing = null; channelSave(); syncFlushDrawings(); }
    else {
      reel.editing = name;
      drawToolsCollapsed.delete(chKey(name, timeframe));
      drawingToolbar.startAdding(name);
    }
    if (host) reelRepaint(host);
    reelSyncChannelButtons();
  }

  // Lock finishes the channel: it stays drawn and stays put, and no touch can
  // move it until it is unlocked. This is the "I am happy with it" step, which
  // is a different statement from "I have stopped editing for now".
  // Add a SECOND (or third) channel to the same chart. Offset from the default
  // so it does not land exactly on top of the one already there — two channels
  // drawn on the same pixels look like one and cannot be told apart to drag.
  // `dir` ('buy' or 'sell') is the side a new Position starts on.
  function channelAdd(name, host, kind, dir) {
    const ctx = host && host._reelCtx;
    if (!ctx) return;
    // Ladders are drawn on Yearly only (LADDER_DRAW_TF).
    if (kind === 'ladder' && timeframe !== LADDER_DRAW_TF) return;
    const def = reelDefaultDrawing(kind || 'channel', ctx.b._bars || ctx.b, dir, name);
    if (!def) return;
    if (!def.made) def.made = new Date().toISOString();   // drawn by the user (see reelSeedChannels)
    // Ladders and channels start DASHED (user, 2026-11-17: "Just do the
    // default on ladder and channel only"). Set here, not in reelDefault*, so
    // the auto-fitted channels (reelSeedChannels) keep their look. Dotted is
    // one tap away in the properties row.
    if (def.kind === 'ladder' || def.kind === 'channel') def.dash = true;
    // A Position belongs to this instrument and starts with the account's
    // last balance and risk limit; placing one shows hidden positions again.
    if (def.kind === 'pos') {
      // The Buy / Sell line on its entry, from the newest bar: `vt0`..`vt2`,
      // with when (`made`) and on which chart (`tf`) it was placed, as a view
      // marker carries them (research/grade_views.py reads both).
      const v = reelDefaultView(ctx.b._bars || ctx.b, dir === 'sell' ? 'sell' : 'buy', channelsFor(name));
      if (v) Object.assign(def, { vt0: v.t0, vt2: v.t2, made: v.made, tf: v.tf });
      const acc = posAccount();
      Object.assign(def, { name, bal: acc.bal, risk: acc.risk, hold: 0, opened: new Date().toISOString().slice(0, 10) });
      def.amt = posSpec(def).min;
      if (posHidden) posSetHidden(false);
    }
    // Dashed ladders start on MEDIUM (user, 2026-11-20: "the standard dash
    // lines should be on medium and not strong"): Daily ladders started Thin
    // and Monthly ones Thick. Thin / Thick are still a tap away.
    if (def.kind === 'ladder') def.strokeWeight = 2;
    // A ladder (Yearly only since 2026-12-12) also shows on every timeframe
    // below, each 10% gap split there as LADDER_HOME_SUB.Y says.
    if (def.kind === 'ladder' && LADDER_HOME_SUB[timeframe]) {
      def.link = drawLinkId();
      def.home = timeframe;
      def.tfs = tabTfs('charts').filter(t => t === timeframe || (LADDER_HOME_SUB[timeframe][t] || []).length);
    }
    // A new circle starts ROUND on screen, about a quarter of the plot tall,
    // centred where the default put it — its price box alone came out as a
    // thin oval on a two-year view.
    if (def.kind === 'circle') {
      const { sc, L, b: vb, bw } = ctx;
      const i1 = reelBarIndexForDate(vb, def.t1), i2 = reelBarIndexForDate(vb, def.t2);
      const mid = (def.p1 + def.p2) / 2, ci = (i1 + i2) / 2;
      const hPx = (L.py1 - L.py0) * 0.25;
      const dp = Math.abs(sc.inv(sc.y(mid) - hPx / 2) - mid);
      const halfBars = Math.max(1.5, (hPx / 2) / bw);
      const ta = reelDateForBarIndex(vb, ci - halfBars), tb = reelDateForBarIndex(vb, ci + halfBars);
      if (isFinite(dp) && ta && tb) { def.p1 = mid + dp; def.p2 = mid - dp; def.t1 = ta; def.t2 = tb; }
    }
    // Counted from the drawings this chart SHOWS, and wrapping after four
    // steps (12 to 48% of the scale), so a new drawing always lands on screen
    // (user, 2026-11-26: "Ladder not able to be placed on us500 monthly
    // chart"). Every linked drawing keeps a copy in every timeframe's list
    // (channelLinkSync), and the whole list was counted: each unseen Daily or
    // Yearly copy pushed a new ladder 12% of the scale lower, and from about
    // eight of them it sat below zero, where no ladder line is drawn.
    const n = channelsFor(name).filter(d => drawShownOn(d, timeframe)).length;
    if (n && !def.side && def.kind !== 'pos') {
      // Offset from whatever is already there — two drawings on the same pixels
      // look like one and cannot be told apart to drag.
      const steps = (n - 1) % 4 + 1;
      const shift = (ctx.sc.hi - ctx.sc.lo) * 0.12 * steps;
      if (def.kind === 'hline' || def.kind === 'entry') def.p -= shift;
      else if (def.kind === 'vline') {
        const fi = reelBarIndexForDate(ctx.b, def.t);
        const dt = fi == null ? null : reelDateForBarIndex(ctx.b, Math.round(fi - ctx.b.c.length * 0.08 * steps));
        if (dt) def.t = dt;
      }
      else if (def.kind === 'ladder') { def.p1 -= shift; def.p4 -= shift; }
      else { def.p1 -= shift; def.p2 -= shift; if (typeof def.p3 === 'number') def.p3 -= shift; }
    }
    addChannelFor(name, def);
    reel.editing = name;
    // A new Position opens with its numbers showing (user, 2026-12-02: "I
    // can't see info"); every other drawing starts with the panel folded.
    if (def.kind === 'pos') drawToolsCollapsed.delete(chKey(name, timeframe));
    else drawToolsCollapsed.add(chKey(name, timeframe));
    drawAddOpen.delete(chKey(name, timeframe));
    channelSave();
    if (host) reelRepaint(host);
    reelSyncChannelButtons();
  }

  // ── Apply channels (user, 2026-12-29: "just click apply channel, and then it
  // places them ... it has to have both") ──────────────────────────────────
  // The current trend's channel (Medium) and the previous one's (Thin) on Daily,
  // 3H, 15m, 5m and 1m, fitted by modules/trend-channels.js. They carry `seed`, so applying
  // again replaces them and Alerts leaves them out; a dragged one loses it and
  // is the user's own. A direction the user has drawn is never drawn over.
  const trendCh = modules.trendChannels;
  const canApplyChannels = () => !!trendCh.HOLD[timeframe];
  const trendFits = new WeakMap();        // whole bundle -> { tf, dir, current, previous }
  function trendFit(b) {
    const src = b._src || b, had = trendFits.get(src);
    if (had && had.tf === timeframe) return had;
    const list = trendCh.trends(src.c, trendCh.average(src.c, 500), trendCh.HOLD[timeframe]);
    const fit = { tf: timeframe, list, dir: list.length ? list[list.length - 1].d : 0, ...trendCh.place(src, timeframe) };
    trendFits.set(src, fit);
    return fit;
  }
  // Thick channels are the user's long-term ones, not one of the pair. Nor is a
  // linked channel shown here from another chart: a Daily trend on the 3H chart
  // must not stop the 3H one being placed (user, 2026-12-29: "they have to
  // apply"). Daily anchors are bare dates; 3H ones carry a time.
  const drawnOnDaily = d => [d.t1, d.t2].some(t => String(t || '').length === 10);
  const isTrendChannel = d => d && d.kind === 'channel' && d.strokeWeight !== 3 && drawShownOn(d, timeframe) &&
    (!d.link || drawnOnDaily(d) === (timeframe === 'D'));
  function channelsApply(name, host) {
    const ctx = host && host._reelCtx;
    if (!ctx || !canApplyChannels()) return;
    const fit = trendFit(ctx.b), list = channelsFor(name);
    const keep = list.filter(d => !(d && d.kind === 'channel' && d.seed && !d.link));
    const own = keep.filter(isTrendChannel), made = new Date().toISOString();
    const add = [fit.previous, fit.current].filter(c => c && !own.some(d => trendCh.rising(d) === trendCh.rising(c)));
    if (!add.length) {
      const note = host.closest('.reel-card')?.querySelector('[data-apply-note]');
      if (note) note.textContent = own.length ? 'Your own channels are already here. Nothing was changed.' : 'No B1 or S1 trend to fit on this chart yet.';
      return;
    }
    if (!instChannels[name]) instChannels[name] = {};
    instChannels[name][timeframe] = keep.concat(add.map(c => ({ ...c, made })));
    channelsSeen(instChannels[name][timeframe], ctx.b);
    clearActiveIdx(name);
    drawToolsCollapsed.add(chKey(name, timeframe));
    channelSave();
    reelRepaint(host);
    reelSyncChannelButtons();
  }

  // THE PAIR ROLLS FORWARD ON 1m, 5m AND 15m (user, 2026-12-29: "these have many
  // waves and many trends ... one trend that happened, it should take out the last
  // trend, and leave the one that was current as the last one and the new one as
  // current ... two trends have happened, it must delete those two ... Whether
  // touched or not touched"). When a chart that has channels opens, or a new trend
  // is confirmed on it. Locked ones too. Never a channel shown here from another
  // timeframe, a Thick one, any other drawing, or a chart without channels.
  const ROLL_MS = { '1m': 60e3, '2m': 120e3, '5m': 300e3, '10m': 600e3, '15m': 900e3 };
  const rollable = d => isTrendChannel(d) && !d.link;
  // `seen`: the newest candle when the pair was last right for the chart.
  function channelsSeen(list, b) {
    const src = b._src || b, seen = String(src.t[src.t.length - 1]);
    if (ROLL_MS[timeframe]) for (const d of list) if (rollable(d)) d.seen = seen;
  }
  function channelsRoll(name, b) {
    const len = ROLL_MS[timeframe], per = instChannels[name], list = per && per[timeframe];
    // Signed in, only once this visit has the other devices' drawings.
    if (!len || !Array.isArray(list) || reel.editing || (syncUser && syncToken() && !syncPulled)) return false;
    const old = list.filter(rollable);
    if (!old.length) return false;
    const fit = trendFit(b), src = b._src || b, times = reelBarTimes(src), n = times.length;
    const newest = fit.list[fit.list.length - 1];
    // The first entry is where MA500 begins; a confirming candle must be closed.
    if (!fit.current || newest.at >= n - 1) return false;
    const since = Math.max(...old.map(d => d.seen ? reelParseTs(d.seen) : Date.parse(d.made) || +channelMod[chKey(name, timeframe)] || 0));
    const fresh = since > 0 ? fit.list.slice(1).filter(t => times[t.at] + len > since).length : 0;
    if (!fresh) return false;
    // Undo gives the old ones back for good, not to be replaced again.
    channelsSeen(old, src);
    channelSnap[chKey(name, timeframe)] = JSON.stringify(list);
    let prev = fresh === 1 && old.filter(d => trendCh.rising(d) === (newest.d < 0)).pop();
    // One the user drew or moved stays exactly there, Thin; an untouched one is
    // fitted to the trend now it has ended.
    if (prev && !prev.seed) prev = { ...prev, strokeWeight: 1 }; else prev = fit.previous;
    const made = new Date().toISOString(), stamp = c => c === fit.previous || c === fit.current ? { ...c, made } : c;
    per[timeframe] = list.filter(d => !rollable(d)).concat([prev, fit.current].filter(Boolean).map(stamp));
    channelsSeen(per[timeframe], src);
    clearActiveIdx(name);
    channelSave();
    setTimeout(reelSyncChannelButtons, 0);
    return true;
  }

  // Channel widths, edge to edge straight up and down in price (user,
  // 2026-12-29: "a way in which I can know that the channels are the same").
  // A placed current channel may be drawn at the previous one's width before
  // price has got that far; its number is then the width so far, never the
  // borrowed one, or the two would always look equal.
  function channelWidthNow(d, b) {
    const w = trendCh.width(d);
    if (!d.seed || !d.role) return { w, soFar: false };
    const live = trendFit(b)[d.role], own = live && live.t1 === d.t1 ? live.own : d.own;
    return own && own < w * 0.995 ? { w: own, soFar: true } : { w, soFar: false };
  }
  function channelWidthsSvg(name, b, L) {
    if (!canApplyChannels()) return '';
    const list = channelsFor(name).filter(isTrendChannel), dir = trendFit(b).dir;
    if (!list.length || !dir) return '';
    const newest = up => list.filter(d => trendCh.rising(d) === up).pop();
    const cur = newest(dir > 0), prev = newest(dir < 0), part = [];
    const c = cur && channelWidthNow(cur, b), p = prev && channelWidthNow(prev, b);
    if (c) part.push(`Current ${formatPrice(c.w)}${c.soFar ? ' so far' : ''}`);
    if (p) part.push(`Previous ${formatPrice(p.w)}`);
    if (c && p && p.w) part.push(`${Math.round(c.w / p.w * 100)}%`);
    return `<text x="${L.x0 + 14}" y="${L.py1 - 16}" class="reel-ch-widths">Width: ${escText(part.join(' · '))}</text>`;
  }

  function channelSetLocked(name, locked, host) {
    const ch = activeChannel(name);
    if (!ch) return;
    ch.locked = !!locked;
    // Draw mode stays open: locking ONE drawing says nothing about the others.
    channelSave();
    if (host) reelRepaint(host);
    reelSyncChannelButtons();
  }

  function channelClear(name, host) {
    clearChannelFor(name);
    // Stay in Draw mode while other drawings remain — deleting one is not
    // "I am finished with the chart".
    // Draw mode stays open even when the last one goes, so Undo is still there
    // to bring it back.
    channelSave();
    if (host) reelRepaint(host);
    reelSyncChannelButtons();
  }

  // ONE place decides what the channel controls say — the card HTML and the
  // live update both read it, so the two cannot drift apart. Every label is what
  // the button will DO, not what state it is in.
  // The Draw button leads with a pencil (user, 2026-09-15). Built in one place
  // because the label is rewritten live — setting textContent would strip it.
  const ICON_PENCIL = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3l4 4L8 20l-5 1 1-5z"/><path d="M14 6l4 4"/></svg>`;
  function channelBtnHtml(name) {
    return ICON_PENCIL + `<span>${channelBtnLabel(name)}</span>`;
  }

  // Always "Draw" (user, 2026-11-01: "change the word edit to draw"). It used
  // to read Drawing / Edit / Done; now it is a press / unpress switch whose
  // pressed state is its colour (light orange), like Save's light green.
  function channelBtnLabel() { return 'Draw'; }

  function reelSyncChannelButtons() {
    chartFullSyncButtons();
    document.querySelectorAll('#chartReel .reel-card').forEach(card => {
      const name = card.dataset.name;
      const tools = card.querySelector('[data-tools]');
      if (tools) tools.hidden = reel.editing !== name;
      const btn  = card.querySelector('[data-act="channel"]');
      if (btn) {
        // Written only when it CHANGES (2026-09-25, "it responds slow to my
        // pressing"): this runs over every card in the reel (~800) on each
        // tap, and rewriting 800 buttons' HTML was most of a tap's cost.
        const html = channelBtnHtml(name);
        if (btn._html !== html) { btn.innerHTML = html; btn._html = html; }
        btn.classList.toggle('on', reel.editing === name);
        btn.setAttribute('aria-pressed', String(reel.editing === name));
      }
      reelSyncProps(card, name);
      // Edit mode is modal, so the card shows only the controls that belong to
      // it. Details is the wrong thing to hit mid-drag.
      card.classList.toggle('ch-editing', reel.editing === name);
    });
  }

  // Rebuild the properties row for whichever drawing is selected now.
  function reelSyncProps(root, name) {
    reelSyncToolbar(root, name);
    const u = root && root.querySelector('[data-act="draw-undo"]');
    const r = root && root.querySelector('[data-act="draw-redo"]');
    if (u) u.disabled = !drawCanStep(name, -1);
    if (r) r.disabled = !drawCanStep(name, 1);
    const props = root && root.querySelector('[data-props]');
    if (!props) return;
    const html = reel.editing === name && channelsFor(name).length > 0 ? reelPropsHtml(name) : '';
    props.hidden = !html;
    if (html) props.innerHTML = html;
  }

  // The narrowest a channel may be, in viewBox units. Dragging the width handle
  // onto the base line would otherwise put both edges AND the midline on the
  // same pixels — three lines drawn on top of each other, which reads as one
  // line and cannot be grabbed apart again.
  const CH_MIN_SPAN = 20;

  // The instrument whose drawings are being drawn, for what depends on it
  // (a currency's ladder splits, ladderSubTiers). Set around reelChannelsSvg.
  let reelDrawName = '';
  // Where a drawing puts what is painted UNDER the price (a channel's coloured
  // band). Set per drawing by reelChannelsSvgAll; null means draw it in place.
  let reelUnderSink = null;
  // Returns { svg, under }: `under` goes below the ribbon and candles, `svg`
  // (lines, arrows, handles) above them.
  function reelChannelsSvg(list, b, L, sc, bw, editing, activeI, name) {
    reelDrawName = name || '';
    try { return reelChannelsSvgAll(list, b, L, sc, bw, editing, activeI); }
    finally { reelDrawName = ''; reelUnderSink = null; }
  }
  function reelChannelsSvgAll(list, b, L, sc, bw, editing, activeI) {
    if (!list || !list.length) return { svg: '', under: '' };
    // Each drawing is its own group: its colour is a custom property on the
    // group (every drawing class already reads --reel-ch-color), and the
    // selected one is marked so you can see what the properties row acts on.
    //
    // ONLY the selected drawing is editable (user, 2026-09-15): it alone grows
    // handles. The rest draw as plain lines that a tap selects, so dragging
    // near one drawing can never move another that happens to sit close by.
    // The SELECTED drawing is painted last (user, 2026-11-01: channel ends
    // "sometimes ... doesn't move"). In list order a drawing added later — a
    // ladder's eleven fat tap lines, say — sat on top of the selected one's
    // handles and took the touch, so the drag became a pan. Every element
    // carries its own index (data-di / data-ci), so the order is free.
    let selSvg = '', under = '', selUnder = '';
    const rest = list.map((d, i) => {
      // A linked copy shows only on the timeframes chosen for it (drawShownOn;
      // old links stay off Daily). It is kept but not drawn elsewhere, skipped
      // in place so every other drawing keeps its index for taps and edits.
      if (d && !drawShownOn(d, timeframe)) return '';
      // Hidden Positions keep their Buy / Sell line in the channel (user,
      // 2026-12-11: "the option to hide like i did before but still keep the
      // green and red line in the channel"): the line alone, nothing to grab.
      if (d && d.kind === 'pos' && posHidden) {
        const line = posViewLineSvg(d, b, L, sc.y(d.p), bw, drawTradeSide(d));
        return line ? `<g class="reel-draw reel-pos-hidden-line" pointer-events="none">${line}</g>` : '';
      }
      const sel = editing && i === activeI;
      const a = drawAlpha(d);
      // A ladder's glow stays on while it is switched on, selected or not
      // (user, 2026-11-03: "must stay if turned on"); it used to show only
      // while the ladder was selected in Draw mode.
      const glow = d && d.kind === 'ladder' && d.glow ? ' has-glow' : '';
      const glowC = glow && DRAW_HEX.test(d.glowColor || '') ? `;--reel-glow:${d.glowColor}` : '';
      // Lines are the time grid's own black (user, 2026-12-26).
      const gStyle = `style="--reel-ch-color:#000${glowC}${a < 100 ? `;opacity:${a / 100}` : ''}"`;
      reelUnderSink = [];
      const body = reelDrawingSvg(d, b, L, sc, bw, sel, i, sel);
      const low = reelUnderSink.join('');
      reelUnderSink = null;
      if (low) { if (sel) selUnder = `<g class="reel-draw-under" ${gStyle}>${low}</g>`; else under += `<g class="reel-draw-under" ${gStyle}>${low}</g>`; }
      const g = `<g class="reel-draw${sel ? ' is-sel' : ''}${glow}"${modules.chartReadability.drawingAttrs(d)} ${gStyle}>` + body + '</g>';
      if (sel) { selSvg = g; return ''; }
      return g;
    }).join('');
    return { svg: rest + selSvg, under: under + selUnder };
  }

  // One entry point for every tool. Each kind renders its own geometry but they
  // share the handle shape, the active/idle styling and the min-size rules, so
  // a new tool is a case here rather than a parallel implementation.
  // A LOCKED drawing that is selected still shows its dots, in the selection
  // colour but hollow and with nothing to grab (user, 2026-11-01: selection
  // shows on the adjustment points, and a locked one gave no sign at all).
  // Set around each drawing's render; the handle helpers read it.
  let reelDrawLocked = false;
  // The ladder line whose scale dot is being dragged ({ idx, k }), so the dot
  // stays on that line for the whole drag instead of hopping to whichever
  // line is nearest the price as the spacing changes.
  let ladderScaleDrag = null;
  function reelDrawingSvg(d, b, L, sc, bw, editing, idx, isActive) {
    if (!d) return '';
    reelDrawLocked = !!d.locked;
    try { return reelDrawingSvgKind(d, b, L, sc, bw, editing, idx, isActive); }
    finally { reelDrawLocked = false; }
  }
  function reelDrawingSvgKind(d, b, L, sc, bw, editing, idx, isActive) {
    if (d.kind === 'trend') return reelTrendSvg(d, b, L, sc, bw, editing, idx, isActive);
    if (d.kind === 'circle') return reelCircleSvg(d, b, L, sc, bw, editing, idx, isActive);
    if (d.kind === 'triangle') return reelTriangleSvg(d, b, L, sc, bw, editing, idx, isActive);
    if (d.kind === 'hline') return reelHLineSvg(d, b, L, sc, bw, editing, idx, isActive);
    if (d.kind === 'vline') return reelVLineSvg(d, b, L, sc, bw, editing, idx, isActive);
    if (d.kind === 'ladder') return reelLadderSvg(d, b, L, sc, bw, editing, idx, isActive);
    if (d.kind === 'entry')  return reelEntrySvg(d, b, L, sc, bw, editing, idx, isActive);
    if (d.kind === 'pos')    return reelPosSvg(d, b, L, sc, bw, editing, idx, isActive);
    return reelChannelSvg(d, b, L, sc, bw, editing, idx, isActive);
  }

  // Shared handle markup: a visible dot plus an invisible ~30px grab target.
  function reelHandle(L, x, y, id, idx, isActive) {
    if (!(x >= L.x0 - 2 && x <= L.x1 + 2)) return '';
    if (reelDrawLocked) return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="13" class="reel-ch-h is-locked"/>`;
    const cls = isActive ? 'reel-ch-h' : 'reel-ch-h is-idle';
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="13" class="${cls}" data-h="${id}" data-ci="${idx}"/>` +
           `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="42" class="reel-ch-grab" data-h="${id}" data-ci="${idx}"/>`;
  }

  // MOVE handle (2026-09-15): a square, so it cannot be mistaken for the round
  // shape handles. Dragging it carries the WHOLE drawing — every date shifts by
  // the same number of bars and every price by the same amount — so nothing
  // about its shape changes.
  function reelMoveHandle(L, x, y, idx, isActive, r = 42) {
    if (!(x >= L.x0 - 2 && x <= L.x1 + 2)) return '';
    if (reelDrawLocked) return `<rect x="${(x - 12).toFixed(1)}" y="${(y - 12).toFixed(1)}" width="24" height="24" rx="4" class="reel-ch-h reel-ch-move is-locked"/>`;
    const cls = isActive ? 'reel-ch-h reel-ch-move' : 'reel-ch-h reel-ch-move is-idle';
    return `<rect x="${(x - 12).toFixed(1)}" y="${(y - 12).toFixed(1)}" width="24" height="24" rx="4" class="${cls}" data-h="m" data-ci="${idx}"/>` +
           `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${+r.toFixed(1)}" class="reel-ch-grab" data-h="m" data-ci="${idx}"/>`;
  }

  // Where a move handle sits along a line from (xa,ya) to (xb,yb): its middle,
  // pulled into the panel so a drawing you can see is always one you can move.
  function reelMoveSpot(L, xa, ya, xb, yb, bias) {
    const pad = 60;
    let mx = (xa + xb) / 2 + (bias || 0);
    mx = Math.min(Math.max(mx, L.x0 + pad), L.x1 - pad);
    const t = Math.abs(xb - xa) > 0.5 ? (mx - xa) / (xb - xa) : 0;
    return { x: mx, y: ya + (yb - ya) * t };
  }

  const DRAW_DATE_KEYS  = ['t0', 't', 't1', 't2', 't3'];
  const DRAW_PRICE_KEYS = ['p', 'p1', 'p2', 'p3', 'p4'];

  // Write `orig` shifted by dBars and dP into `target`. Offsets that are not
  // positions (a channel's up/dn) are left alone, which is what keeps the shape.
  function reelShiftDrawing(target, orig, dBars, dP, b) {
    if (dBars) {
      for (const k of DRAW_DATE_KEYS) {
        if (typeof orig[k] !== 'string') continue;
        const fi = reelBarIndexForDate(b, orig[k]);
        const dt = fi == null ? null : reelDateForBarIndex(b, fi + dBars);
        if (dt) target[k] = dt;
      }
    } else {
      for (const k of DRAW_DATE_KEYS) if (typeof orig[k] === 'string') target[k] = orig[k];
    }
    for (const k of DRAW_PRICE_KEYS) if (typeof orig[k] === 'number') target[k] = orig[k] + dP;
    if (orig.kind === 'pos') {
      for (const k of ['tp', 'sl']) if (typeof orig[k] === 'number') target[k] = orig[k] + dP;
      if (Array.isArray(orig.adds)) target.adds = orig.adds.map(a => ({ ...a, p: a.p + dP, sl: a.sl + dP }));
    }
  }

  // Undo (dir -1) or redo (dir +1) the last change on THIS chart.
  function drawHistoryStep(name, host, dir) {
    const k = chKey(name, timeframe);
    const from = dir < 0 ? drawUndo : drawRedo;
    const to   = dir < 0 ? drawRedo : drawUndo;
    const st = from.get(k);
    if (!st || !st.length) return;
    const target = st.pop();
    drawHistoryPush(to, k, channelSnap[k] == null ? null : channelSnap[k]);
    const list = target ? JSON.parse(target) : null;
    if (list && list.length) {
      if (!instChannels[name]) instChannels[name] = {};
      instChannels[name][timeframe] = list;
    } else if (instChannels[name]) {
      delete instChannels[name][timeframe];
      if (!Object.keys(instChannels[name]).length) delete instChannels[name];
    }
    reel.activeCh.delete(k);
    drawHistoryMuted = true;
    try { channelSave(); } finally { drawHistoryMuted = false; }
    if (host) reelRepaint(host);
    reelSyncChannelButtons();
  }

  // Duplicate the selected drawing with every measurement intact, dropped a
  // little below the original so the two can be told apart, and select the copy.
  function channelDuplicate(name, host) {
    const d = activeChannel(name);
    const ctx = host && host._reelCtx;
    if (!d || !ctx) return;
    const copy = JSON.parse(JSON.stringify(d));
    delete copy.locked;                      // a fresh copy is there to be moved
    reelShiftDrawing(copy, d, 0, -(ctx.sc.hi - ctx.sc.lo) * 0.08, ctx.b);
    addChannelFor(name, copy);
    reel.editing = name;
    channelSave();
    reelRepaint(host);
    reelSyncChannelButtons();
  }

  // An invisible fat line laid over a drawing's own geometry, so the DRAWING is
  // a tap target. Its visible stroke is 2.6 viewBox units of dotted line — about
  // a millimetre on a phone — which you cannot reliably hit, so before this the
  // only way to choose which drawing Lock/Unlock/Clear acted on was to grab one
  // of its handles. 40 units is ~14px on a phone card.
  function reelHitLine(x1, y1, x2, y2, idx) {
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="reel-ch-hit" data-di="${idx}"/>`;
  }

  // NO lock badge on the chart (user, 2026-09-15). A locked drawing shows it
  // only in the properties row, where its lock button reads as on.

  // Trend line — two anchors, extended across the panel the way the channel's
  // edges are, so it reads as a line you can project rather than a segment.
  function reelTrendSvg(d, b, L, sc, bw, editing, idx, isActive) {
    const i1 = reelBarIndexForDate(b, d.t1), i2 = reelBarIndexForDate(b, d.t2);
    if (i1 == null || i2 == null) return '';
    const xAt = fi => L.x0 + fi * bw + bw / 2;
    let x1 = xAt(i1), x2 = xAt(i2);
    const y1 = sc.y(d.p1), y2 = sc.y(d.p2);
    if (Math.abs(x2 - x1) < 0.5) x2 = x1 + 0.5;
    const slope = (y2 - y1) / (x2 - x1);
    const yAtX = x => y1 + slope * (x - x1);
    const yA = yAtX(L.x0), yB = yAtX(L.x1);
    const panelH = L.py1 - L.py0;
    if (Math.min(yA, yB) > L.py1 + panelH * 0.15 || Math.max(yA, yB) < L.py0 - panelH * 0.15) {
      const above = Math.max(yA, yB) < L.py0;
      return `<text x="${L.x1 - 6}" y="${above ? L.py0 + 34 : L.py1 - 24}" class="reel-clip-tag" text-anchor="end">line ${above ? '↑' : '↓'} off-scale</text>`;
    }
    const line = `<line x1="${L.x0}" y1="${yA.toFixed(1)}" x2="${L.x1}" y2="${yB.toFixed(1)}" class="reel-ch reel-ch-edge"/>`
               + reelHitLine(L.x0, yA, L.x1, yB, idx);
    let handles = '';
    if (editing) {
      handles = reelHandle(L, x1, y1, 'a', idx, isActive) + reelHandle(L, x2, y2, 'b', idx, isActive);
      const mv = reelMoveSpot(L, x1, y1, x2, y2);
      handles += reelMoveHandle(L, mv.x, mv.y, idx, isActive);
      if (!handles) handles = `<text x="${((L.x0 + L.x1) / 2).toFixed(1)}" y="${(L.py0 + 22).toFixed(1)}" class="reel-ch-note" text-anchor="middle">Handles are outside this range — zoom out to adjust</text>`;
    }
    return line + handles;
  }

  // The ellipse that fits the box between the two corners. Handles sit on the
  // corners (drag one to reshape, the other stays put), the move handle in the
  // middle. Tapping the ring selects it.
  function reelCircleSvg(d, b, L, sc, bw, editing, idx, isActive) {
    const i1 = reelBarIndexForDate(b, d.t1), i2 = reelBarIndexForDate(b, d.t2);
    if (i1 == null || i2 == null) return '';
    const xAt = fi => L.x0 + fi * bw + bw / 2;
    const x1 = xAt(i1), x2 = xAt(i2), y1 = sc.y(d.p1), y2 = sc.y(d.p2);
    const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
    const rx = Math.max(6, Math.abs(x2 - x1) / 2), ry = Math.max(6, Math.abs(y2 - y1) / 2);
    const e = `cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}"`;
    const fs = drawFillStyle(d);
    let out = (fs ? `<ellipse ${e} class="reel-fill" ${fs}/>` : '') +
              `<ellipse ${e} fill="none" class="reel-ch reel-circle${d.bold ? ' is-bold' : ''}"/>` +
              `<ellipse ${e} class="reel-ch-hit" data-di="${idx}"/>`;
    if (editing) {
      out += reelHandle(L, x1, y1, 'a', idx, isActive) + reelHandle(L, x2, y2, 'b', idx, isActive)
           + reelMoveHandle(L, cx, cy, idx, isActive);
    }
    return out;
  }

  // Three corners joined by the dotted drawing line, no fill (user,
  // 2026-09-27: "no background for the triangle... line must be dotted"). A handle on each corner, the move handle at
  // the centre. Tapping an edge selects it.
  function reelTriangleSvg(d, b, L, sc, bw, editing, idx, isActive) {
    const is = [d.t1, d.t2, d.t3].map(t => reelBarIndexForDate(b, t));
    if (is.some(i => i == null)) return '';
    const xs = is.map(i => L.x0 + i * bw + bw / 2), ys = [d.p1, d.p2, d.p3].map(p => sc.y(p));
    if (ys.some(y => !isFinite(y))) return '';
    const pts = xs.map((x, k) => `${x.toFixed(1)},${ys[k].toFixed(1)}`).join(' ');
    const fs = drawFillStyle(d);
    let out = (fs ? `<polygon points="${pts}" class="reel-fill" ${fs}/>` : '') +
              `<polygon points="${pts}" class="reel-ch reel-ch-edge reel-tri${d.bold ? ' is-bold' : ''}"/>` +
              `<polygon points="${pts}" class="reel-ch-hit" data-di="${idx}"/>`;
    if (editing) {
      out += reelHandle(L, xs[0], ys[0], 'a', idx, isActive) + reelHandle(L, xs[1], ys[1], 'b', idx, isActive)
           + reelHandle(L, xs[2], ys[2], 'c', idx, isActive)
           + reelMoveHandle(L, (xs[0] + xs[1] + xs[2]) / 3, (ys[0] + ys[1] + ys[2]) / 3, idx, isActive);
    }
    return out;
  }

  // Horizontal price line — one price, spanning the panel. Its price is on the
  // price scale (hlineAxisTagsSvg).
  function reelHLineSvg(d, b, L, sc, bw, editing, idx, isActive) {
    const y = sc.y(d.p);
    const panelH = L.py1 - L.py0;
    if (y > L.py1 + panelH * 0.15 || y < L.py0 - panelH * 0.15) {
      const above = y < L.py0;
      return `<text x="${L.x1 - 6}" y="${above ? L.py0 + 34 : L.py1 - 24}" class="reel-clip-tag" text-anchor="end">level ${above ? '↑' : '↓'} off-scale</text>`;
    }
    const line = `<line x1="${L.x0}" y1="${y.toFixed(1)}" x2="${L.x1}" y2="${y.toFixed(1)}" class="reel-ch reel-ch-edge${d.bold ? ' is-bold' : ''}${d.dash ? ' is-dash' : ''}"/>`
               + reelHitLine(L.x0, y, L.x1, y, idx);
    const handles = (editing)
      ? reelHandle(L, L.x0 + (L.x1 - L.x0) * 0.5, y, 'p', idx, isActive) : '';
    return line + handles;
  }

  // Each Horizontal line's price, on the price scale in a box edged in the
  // line's colour; it follows the line as it is dragged (user, 2026-12-23: "put
  // price on it on the side ... when I move it around"). Drawn outside the plot's
  // clip, which hid the price it had. Beside the live price tag, not under it.
  function hlineAxisTagsSvg(name, L, sc, last) {
    const lastY = last == null ? NaN : sc.y(last), sel = activeChannel(name);
    const tag = d => {
      const y = sc.y(d.p);
      if (!Number.isFinite(y) || y < L.py0 || y > L.py1) return '';
      const ty = Math.abs(y - lastY) < 33 ? lastY + (y > lastY ? 33 : -33) : y;
      return `<g class="reel-lvl-tag" style="--reel-ch-color:${drawColor(d)}" pointer-events="none"><rect x="${L.x1 + 3}" y="${(ty - 15).toFixed(1)}" width="${L.W - L.x1 - 6}" height="30" rx="4"/>`
        + `<text x="${L.W - 8}" y="${(ty + 8).toFixed(1)}" class="reel-axis reel-axis-last">${reelFmtLevel(d.p)}</text></g>`;
    };
    // The selected line's last, on top of one close by.
    return channelsFor(name).filter(d => d && d.kind === 'hline' && drawShownOn(d, timeframe))
      .sort((p, q) => (p === sel) - (q === sel)).map(tag).join('');
  }

  // A vertical line on one bar (user, 2026-09-19). Stored as a DATE, so it
  // lands on the same moment on every timeframe; the date is printed at the
  // top of the line. One handle, halfway down, drags it sideways bar by bar.
  function reelVLineSvg(d, b, L, sc, bw, editing, idx, isActive) {
    const fi = reelBarIndexForDate(b, d.t);
    if (fi == null) return '';
    const x = L.x0 + fi * bw + bw / 2;
    if (x < L.x0 || x > L.x1) {
      const left = x < L.x0;
      return `<text x="${left ? L.x0 + 6 : L.x1 - 6}" y="${L.py0 + 58}" class="reel-clip-tag" text-anchor="${left ? 'start' : 'end'}">line ${left ? '←' : '→'} off-screen</text>`;
    }
    const line = `<line x1="${x.toFixed(1)}" y1="${L.gTop}" x2="${x.toFixed(1)}" y2="${L.gBot}" class="reel-ch reel-ch-edge${d.bold ? ' is-bold' : ''}"/>`
               + reelHitLine(x, L.py0, x, L.py1, idx);
    const nearRight = x > L.x1 - (L.x1 - L.x0) * 0.2;
    const tag = `<text x="${(x + (nearRight ? -8 : 8)).toFixed(1)}" y="${(L.py0 + 20).toFixed(1)}" class="reel-axis reel-ch-lvl" text-anchor="${nearRight ? 'end' : 'start'}">${reelEndStopLabel(d.t)}</text>`;
    const handles = (editing)
      ? reelHandle(L, x, L.py0 + (L.py1 - L.py0) * 0.5, 't', idx, isActive) : '';
    return line + tag + handles;
  }

  // Eleven price lines — dotted like the calendar lines, always evenly spaced,
  // adjusted from the 0% and 30% lines. Each line is numbered and priced at the
  // right-hand end of the plot, clear of the axis ticks in the gutter.
  // STACKS (2026-09-24, user: "build above it or below it divided by the bold
  // line"): extra copies of the ladder above (d.up) and below (d.down), each
  // built EDGE TO EDGE on its neighbour — a block's bold end line IS the next
  // block's bold start line — and each carrying the same ten divisions at the
  // same spacing. Derived from the two handles on every draw, so adjusting the
  // original readjusts every block. Unlimited; removed one at a time. A block
  // spans LADDER_LINES-1 steps (0% to 100% is ten gaps).
  const ladderStack = (d, dir) => Math.max(0, Math.floor(Number(d[dir]) || 0));
  // The steps k (from p1, the 0% line) that a ladder and its stacks cover:
  // the original block runs k = 0 (0%) to k = 10 (100%).
  function ladderKRange(d) {
    const SPAN = LADDER_LINES - 1;
    return [-SPAN * ladderStack(d, 'down'), SPAN * (1 + ladderStack(d, 'up'))];
  }
  // CONTINUOUS numbering (user, 2026-09-25: "when i stack it's a continuation
  // of % and not a repeat even to negative numbers"): 10% per line all the way
  // through — 110%, 120%... above the original, -10%, -20%... below it.
  // REVERSED (d.reverse) counts from the top instead: the original's top line
  // is 0% and its bottom 100%, and the stacks carry on the same way.
  // DIVISIONS PER BLOCK: 10 on every timeframe, lines at 0, 10 ... 100%.
  // (2026-11-03: tried 8 on 1H/4H, then on all timeframes, then back to 10 —
  // user: "now i feel like the 10 divisions was better than the 8. Take
  // everything back to 10".) The block keeps its 0% and 100% prices (p1 and
  // p1 + 10 x the stored step), so changing this never moves a saved ladder.
  // Storage, stacks and the zero hold work in block edges and do not depend
  // on it. A function of the timeframe so a per-timeframe count is one edit.
  const LADDER_DIVISIONS = 10;
  const ladderDivs = () => LADDER_DIVISIONS;
  // Every line a ladder draws on timeframe tf, low to high: its price, its %
  // label (continuous through the stacks, reversed with d.reverse) and whether
  // it is a bold block edge.
  function ladderLines(d, tf) {
    const u = (d.p4 - d.p1) / 3;
    if (!isFinite(u) || !u) return [];
    const SPAN = LADDER_LINES - 1, div = ladderDivs(tf);
    const [kMin, kMax] = ladderKRange(d);
    const out = [];
    for (let i = kMin / SPAN * div; i <= kMax / SPAN * div; i++) {
      const pct = (d.reverse ? div - i : i) * 100 / div;
      out.push({ i, p: d.p1 + i * SPAN / div * u, pct: Math.round(pct * 10) / 10, key: ((i % div) + div) % div === 0 });
    }
    return out;
  }
  // The resize dot's line, in stored steps above 0%: the 40% line on ten
  // divisions (2026-11-01), the 37.5% line if a timeframe ever uses eight.
  const ladderDotSteps = tf => ladderDivs(tf) === 8 ? 3.75 : 4;
  // DAILY LADDERS ON 1H / 4H (user, 2026-11-03, shown how they had drawn it on
  // PALLADIUM: a Daily ladder, then on 1H a second ladder splitting each Daily
  // gap into five, with the Daily % labels still on top; "build it and add the
  // small labels for the small division but when i am on the 1h i should be
  // able to tell which are the daily one and which are the 1h from the
  // labels"). A ladder that shows on Daily is a Daily ladder. On 1H and 4H
  // (4H off 2026-11-04, back 2026-11-05) it
  // keeps its Daily lines and their big black labels ("20%"; a "D " prefix
  // was tried and dropped the same day) and splits every Daily gap into
  // LADDER_SUB_BY_TF parts: lighter lines with small grey labels ("22%"). Daily
  // itself never draws them. The sub-lines are drawing only: no tap target,
  // no glow, no price alert.
  // Parts per Daily gap: 1H in FIVE, every 2% (user, 2026-11-04: "Bring back
  // the old division of dividing daily ladder by 5 and not 4"; four, every
  // 2.5%, was live for part of the day). 4H in TWO, every 5% (user,
  // 2026-11-05, with the 4H chart back: "2?" after weighing two against
  // three; a 4H bar moves about twice a 1H bar, so ~4% steps, rounded to 5%).
  // The 4H 5/15/25% steps fall between the 1H 2% ones: with five on 1H only
  // 1 or 5 parts on 4H could line up. Each timeframe shows only its own
  // steps. Keep sync-worker LADDER_SUB equal to 1H's (alerts are 1H steps).
  // 4H's two parts went with the 4H chart (removed permanently 2026-11-07).
  const LADDER_SUB_BY_TF = { '1H': 5 };
  const LADDER_SUB_TFS = new Set(Object.keys(LADDER_SUB_BY_TF));
  // MONTHLY LADDERS ON DAILY (user, 2026-11-13: "Daily goes into monthly 10%
  // 3 times. Build it"). A ladder drawn on Monthly carries `home: 'M'` and
  // also shows on Daily, where every Monthly 10% gap is split into THREE
  // (small grey labels 3.3%, 6.7%, 13.3% ...), the way a Daily ladder is split
  // into five on 1H. `home` is stored because "shows on Daily" alone would
  // make it a Daily ladder (split by five on 1H, swept up by the Daily
  // once-per-device passes). Ladders drawn on Monthly before this have no
  // `home` and stay as they were.
  // ONE CHAIN DOWN TO 1H (user, 2026-11-13: "You need to build on top of the
  // original"): on 1H a Monthly ladder's 10% gap is split into TEN equal
  // parts, every 1% (user, same day: "Let's do 1h by 10"; before that
  // eight, "Make 1h 8 instead of 6", six, the thirds halved, and for an
  // hour fifteen, the thirds in five). Ten does not line up with the Daily
  // thirds, so 1H does not show them. A new Monthly ladder shows on Monthly,
  // Daily and 1H (user, same day: "make all active as a default"; Weekly,
  // split in two, until its chart was removed on 2026-11-16).
  // LADDER_HOME_SUB[home][tf] = the tiers, coarse to fine: [3] is thirds;
  // two tiers ([3, 2]) draw the coarse one darker (.reel-ladder-mid). Keep
  // sync-worker ladder-alerts.js HOME_SUB equal to the 1H tiers (alerts are
  // 1H steps, as for Daily).
  // YEARLY LADDERS CHAIN DOWN THE SAME WAY (user, 2026-11-26: "I've just
  // placed a yearly chart, which should show daily and hourly. I can't see
  // the divisions on the daily"; asked, they chose "Same as Monthly" and
  // Monthly "split in 3"). A ladder drawn on Yearly carries `home: 'Y'` and
  // shows on Monthly, Daily and 1H with each Yearly 10% gap split: in TWO on
  // Monthly (5%), FOUR on Daily (2.5%) and TEN on 1H (1%) (user, same day:
  // "10% yearly is divided by 2 on monthly and 4 on daily", "8 on hour", then
  // "Make 1h by 10"; it started as 3 / 3 / 10). Yearly (2026-11-24) had no
  // entry before, so its ladders stayed on Yearly alone. 1H is TWELVE since
  // 2026-11-29 (user: "the same 10% from the yearly is divided into 10 ...
  // instead of being 10, it must be 12"; standard set only).
  // TWO LADDER SETS (user, 2026-11-27: "I need a different ladder for
  // anything currency related. Fx and their indices"): the STANDARD set here,
  // and the CURRENCY set below, which replaces it on currency pairs, the
  // currency indices and USDX (ladderIsCurrency). When the user asks to
  // change "the ladder", ask which set they mean (user, same message: "when i
  // ask you to adjust the ladder you must ask which one").
  const LADDER_HOME_SUB = { M: { D: [3], '1H': [10] }, Y: { M: [2], D: [4], '1H': [12] } };
  // CURRENCY: a Yearly ladder's 10% gap in THREE on Monthly (3.3%), SIX on
  // Daily (1.67%) and EIGHTEEN on 1H (0.56%) (user, 2026-11-27: "10% yearly -
  // M/3, D/6, H/12", then "Divide currency ladder by 18 for the 1h chart";
  // 1H was twelve, 0.83%, for a day). A home missing here takes the standard set (Monthly
  // ladders on currency are unchanged). Keep sync-worker ladder-alerts.js
  // HOME_SUB_CCY equal to the 1H tiers.
  const LADDER_HOME_SUB_CCY = { Y: { M: [3], D: [6], '1H': [18] } };
  // Every hourly timeframe takes 1H's Yearly split, in each set (user,
  // 2026-12-12: "The 1h split for 10% yearly should apply across all hourly
  // time frames"): 2H in twelve, on a currency in eighteen. Daily and Monthly
  // ladders stay off them. Alerts are unchanged (they read the 1H tiers).
  for (const tf of INTRADAY_TFS) if (tf !== '1H') for (const set of [LADDER_HOME_SUB, LADDER_HOME_SUB_CCY]) set.Y[tf] = set.Y['1H'];
  // 15m halves each of those (user, 2026-12-22: "everything that's a 12 from
  // the 3 hour, on the 15, make it a 24. And then for 18 ... times 2"): 24, on
  // a currency 36. As two tiers, so a crowded chart drops only the halves and
  // keeps the 3H lines. Alerts are unchanged.
  for (const set of [LADDER_HOME_SUB, LADDER_HOME_SUB_CCY]) set.Y['15m'] = [...set.Y['1H'], 2];
  // 5m in 36 on both sets (user, 2026-12-28: "for the 24 on a 5 minute and a 1
  // minute, let's make it 36", then for forex 40, then "also make it a 36"): on
  // a currency the same lines as 15m. 1m was 36 too, then the same day 48, on
  // a currency 54 (user: "48 54"; first asked as 42 and 52, which do not line
  // up): multiples of 12 and 18, so 1m keeps every 3H line. Doubled to 96 and
  // 108 on 2026-12-29 (user: "for the currencies, you must also double it").
  // 5m took 1m's split on 2026-12-30 (user: "Let's do 96 here as well"; 108 on a currency).
  LADDER_HOME_SUB.Y['5m'] = [12, 8]; LADDER_HOME_SUB_CCY.Y['5m'] = [18, 6];
  LADDER_HOME_SUB.Y['1m'] = [12, 8]; LADDER_HOME_SUB_CCY.Y['1m'] = [18, 6];
  // 2m the same (user, 2026-12-30: "Same ladder as 1min").
  LADDER_HOME_SUB.Y['2m'] = [12, 8]; LADDER_HOME_SUB_CCY.Y['2m'] = [18, 6];
  // 10m as 15m, 24 and on a currency 36 (user, 2026-12-30: "make the 10 minute
  // ladder divisions the same as 15"; it was 48 and 54 for a few hours).
  for (const set of [LADDER_HOME_SUB, LADDER_HOME_SUB_CCY]) set.Y['10m'] = set.Y['15m'];
  const ladderHome = d => (d && typeof d.home === 'string' && LADDER_HOME_SUB[d.home] ? d.home : null);
  const ladderIsDaily = d => !!(d && d.link && Array.isArray(d.tfs) && d.tfs.includes('D') && !ladderHome(d));
  // Currency pairs (group Currency), the currency indices (group Currency
  // Index) and USDX, which the app also files under Currency Index
  // (ALSO_IN_GROUP). Keep sync-worker ladder-alerts.js isCurrencyQuote equal.
  let ladderCcyRows = null, ladderCcySet = new Set();
  function ladderIsCurrency(name) {
    if (ladderCcyRows !== allData) {
      ladderCcyRows = allData;
      ladderCcySet = new Set(allData.filter(r => {
        const g = (r.group || '').trim();
        return g === 'Currency' || g === 'Currency Index' || alsoInGroup(r, 'Currency Index');
      }).map(r => r.instrument_name));
    }
    return ladderCcySet.has(name);
  }
  // The tiers each 10% gap of ladder d on instrument `name` is split into on
  // timeframe tf, coarse to fine ([] for none): a Daily ladder on 1H [5], a
  // Monthly ladder on Daily [3] and on 1H [10], a Yearly ladder on 1H [12]
  // (on a currency's 1H [18]).
  const ladderSubTiers = (d, tf, name) => {
    const h = ladderHome(d);
    if (h) {
      const ccy = ladderIsCurrency(name) && LADDER_HOME_SUB_CCY[h];
      return (ccy || LADDER_HOME_SUB[h])[tf] || [];
    }
    return ladderIsDaily(d) && LADDER_SUB_BY_TF[tf] ? [LADDER_SUB_BY_TF[tf]] : [];
  };
  // Hide the small labels / lines once the sub-lines are this close (viewBox
  // units): zoomed far out they would only be a grey smear.
  // Not the lines on 1m, 5m and 15m: all of them stay, however far out (user,
  // 2026-12-29: "No lines should be dropped out here"). Their small labels still give way, or they
  // would print over each other.
  const LADDER_SUB_LBL_MIN = 30, LADDER_SUB_LINE_MIN = 14;
  const ladderLineMin = () => ['1m', '2m', '5m', '10m', '15m'].includes(timeframe) ? 0 : LADDER_SUB_LINE_MIN;
  // A step's % label: exact to two decimals when it is (1.25, 3.75 on the
  // Monthly 1H eighths), else one (3.3 for a third). Keep sync-worker
  // ladder-alerts.js pctRound equal.
  // `step`: the % between two lines. Under 0.25 (1m's 96 and 108) always two
  // decimals: 3.75, 3.96, 4.17 read "3.75, 4, 4.2" (2026-12-28).
  function ladderPctRound(v, step = 1) {
    const two = Math.round(v * 100) / 100;
    return step < 0.25 || Math.abs(v - two) < 1e-6 ? two : Math.round(v * 10) / 10;
  }

  // ZERO HOLDS THE LADDER (user, 2026-11-01: "the percentage line not to go
  // below it ... like that's a magnet ... it gets there and stops"). Whatever
  // the drag — move, 0% dot or 40% dot — the lowest line (stacks below
  // included) stops at price 0, and snaps onto it from LADDER_ZERO_SNAP units
  // above. Lines below zero used to be dropped silently, so a ladder dragged
  // down lost its bottom lines.
  const LADDER_ZERO_SNAP = 18;     // viewBox units, ~6px on a phone
  function ladderHoldZero(ch, sc, handle, snapOn = true) {
    const step = (ch.p4 - ch.p1) / 3;
    if (!(step > 0)) return;
    const snap = snapOn ? Math.abs(sc.inv(sc.y(0) - LADDER_ZERO_SNAP) - sc.inv(sc.y(0))) : 0;
    const k = -Math.min(0, ladderKRange(ch)[0]);      // blocks' steps below 0%
    const low = ch.p1 - k * step;
    if (!(low < snap)) return;
    if (handle === 'l4') {                 // the 0% line stays; only the stacks below can reach 0
      if (k > 0 && ch.p1 > 0) ch.p4 = ch.p1 + 3 * (ch.p1 / k);
      return;
    }
    if (handle === 'l1') { ch.p1 = (k * ch.p4 / 3) / (1 + k / 3); return; }
    ch.p1 -= low; ch.p4 -= low;            // move: the whole ladder sits on zero
  }

  // ACTUAL % MOVES (user, 2026-11-06: "a switch on the percentage lines that
  // measures the equal ladders in actual percentage moves ... written in the
  // middle of each point 0-10 on daily all the way to over 100 and this must
  // apply to the small time frames"). The ladder's lines are EQUAL PRICE
  // steps, so the price move each gap stands for shrinks as price climbs:
  // 100 -> 110 is +10%, 200 -> 210 only +5%. With `d.moves` on, every gap
  // between two Daily 10% lines, stacks included, carries that move in its
  // middle, at the right end of the plot (clear of the % labels on the left).
  // Measured the way the ladder is numbered: up from the lower line ("+5.26%"),
  // or, on a reversed ladder (0% at the top), down from the upper one
  // ("-5.00%"). A linked Daily ladder carries the switch to 1H and 4H, where
  // the same Daily gaps are labelled (their finer steps are not). A gap that
  // starts at price 0 has no % move and stays blank; a gap too thin for the
  // text (zoomed far out) too.
  const LADDER_MOVE_MIN = 34;     // viewBox units between two lines
  function ladderMovePct(lo, hi, down) {
    const from = down ? hi : lo, to = down ? lo : hi;
    return from > 1e-9 ? (to - from) / from * 100 : null;
  }
  function ladderMoveText(v) {
    const a = Math.abs(v);
    return (v < 0 ? '-' : '+') + (a >= 100 ? a.toFixed(0) : a >= 10 ? a.toFixed(1) : a.toFixed(2)) + '%';
  }
  function ladderMovesSvg(d, lines, L, sc) {
    let svg = '';
    for (let j = 1; j < lines.length; j++) {
      const a = lines[j - 1], z = lines[j];
      if (a.p < -1e-9) continue;
      const ya = sc.y(a.p), yz = sc.y(z.p), ym = (ya + yz) / 2;
      if (!(Math.abs(ya - yz) >= LADDER_MOVE_MIN) || ym < L.gTop || ym > L.gBot) continue;
      const v = ladderMovePct(a.p, z.p, !!d.reverse);
      if (v == null || !isFinite(v)) continue;
      svg += `<text x="${(L.x1 - 8).toFixed(1)}" y="${ym.toFixed(1)}" dy="0.35em" text-anchor="end" class="reel-ladder-move" data-from="${a.pct}" data-to="${z.pct}">${ladderMoveText(v)}</text>`;
    }
    return svg;
  }

  function reelLadderSvg(d, b, L, sc, bw, editing, idx, isActive) {
    const step = (d.p4 - d.p1) / 3;
    if (!isFinite(step) || step === 0) return '';
    let out = '', drawn = 0, subDrawn = 0;
    const lines = ladderLines(d, timeframe);
    const [kMin, kMax] = ladderKRange(d);
    // Two tiers (none today) draw the coarse one darker (.reel-ladder-mid);
    // one tier otherwise. Each tier
    // shows only while its own gaps are wide enough.
    const tiers = ladderSubTiers(d, timeframe, reelDrawName);
    const LADDER_SUB = tiers.reduce((x, y) => x * y, 1);
    const midEvery = tiers.length > 1 ? LADDER_SUB / tiers[0] : 0;
    const sub = LADDER_SUB > 1;
    let subSvg = '';
    if (sub) {
      for (let j = 1; j < lines.length; j++) {
        const a = lines[j - 1], z = lines[j];
        const gapPx = Math.abs(sc.y(a.p) - sc.y(z.p)) / LADDER_SUB;
        const midPx = gapPx * (midEvery || 1);
        if (!(midPx >= ladderLineMin())) break;
        for (let s = 1; s < LADDER_SUB; s++) {
          const mid = midEvery && s % midEvery === 0;
          const px = mid ? midPx : gapPx;
          if (!(px >= ladderLineMin())) continue;
          const p = a.p + (z.p - a.p) * s / LADDER_SUB, y = sc.y(p);
          if (p < -1e-9 || y < L.gTop || y > L.gBot) continue;
          const pct = ladderPctRound(a.pct + (z.pct - a.pct) * s / LADDER_SUB, Math.abs(z.pct - a.pct) / LADDER_SUB);
          subDrawn++;
          subSvg += `<line x1="${L.x0}" y1="${y.toFixed(1)}" x2="${L.x1}" y2="${y.toFixed(1)}" class="reel-ladder-sub${mid ? ' reel-ladder-mid' : ''}${d.dash ? ' is-dash' : ''}"/>`
            + (d.hideLabels || px < LADDER_SUB_LBL_MIN ? '' : `<text x="${(L.x0 + 8).toFixed(1)}" y="${(y - 5).toFixed(1)}" class="reel-ladder-sublbl${mid ? ' reel-ladder-midlbl' : ''}">${pct}%</text>`);
        }
      }
    }
    out += subSvg;
    for (const ln of lines) {
      const p = ln.p, y = sc.y(p);
      // Never below price 0 (user, 2026-09-30: "make sure the % lines do not
      // go below it ever") — a stack reaching past zero simply stops there.
      if (p < -1e-9) continue;
      if (y < L.gTop || y > L.gBot) continue;
      // Block boundaries are the bold lines — the original's 0% and 100%, and
      // every divider between stacked blocks (user, 2026-09-15 / 09-24).
      const key = ln.key;
      const pctLbl = ln.pct;
      // On 1H, a Daily ladder's 20 / 40 / 60 / 80% lines are bold (user,
      // 2026-11-03: "that is a nice touch"); 0% and 100% keep their own style.
      // A Monthly ladder's own 10% LABELS are bold wherever it is split, not
      // its lines (user, 2026-11-13: "make 10 20 40 bolder", then "Not the
      // lines bolder only labels"); see homeLbl below.
      const bold20 = sub && !key && !ladderHome(d) && timeframe === '1H' && Math.abs(ln.pct / 20 - Math.round(ln.pct / 20)) < 1e-9;
      const homeLbl = sub && !key && ladderHome(d);
      // Glow: its own band under the line, HALF the tap line's width (user,
      // 2026-11-03: "reduce the thickness by 1/2"). It used to be the 40-wide
      // tap line itself turned visible; the tap target stays 40.
      if (d.glow) out += `<line x1="${L.x0}" y1="${y.toFixed(1)}" x2="${L.x1}" y2="${y.toFixed(1)}" class="reel-ladder-glow"/>`;
      out += `<line x1="${L.x0}" y1="${y.toFixed(1)}" x2="${L.x1}" y2="${y.toFixed(1)}" class="reel-ladder${key ? ' reel-ladder-key' : ''}${bold20 ? ' reel-ladder-bold' : ''}${sub ? ' reel-ladder-daily' : ''}${d.dash && !key ? ' is-dash' : ''}" data-pct="${ln.pct}"/>`
           + reelHitLine(L.x0, y, L.x1, y, idx)
           // LEFT end, as a percentage of the ladder — 0% on the bottom line up
           // to 100% on the top one (user, 2026-09-15). The price used to sit at the right
           // end, where it crowded the axis it duplicated.
           + (d.hideLabels ? '' : `<text x="${(L.x0 + 8).toFixed(1)}" y="${(y - 7).toFixed(1)}" class="reel-ladder-lbl${key ? ' reel-ladder-lbl-end' : ''}${homeLbl ? ' reel-ladder-lbl-home' : ''}">${pctLbl}%</text>`);
      drawn++;
    }
    if (d.moves) out += ladderMovesSvg(d, lines, L, sc);
    // Off-scale only when NO line is on screen. Split lines alone count
    // (user, 2026-11-20: "sometimes on the 1h they do not show then on
    // pinching the price ... they show"): zoomed in between two 10% lines on
    // 1H, only the finer split lines are in view, and the whole ladder used
    // to give way to the off-scale tag until a 10% line came back in.
    if (!drawn && !subDrawn) {
      const above = Math.max(sc.y(d.p1 + kMin * step), sc.y(d.p1 + kMax * step)) < L.py0;
      return `<text x="${L.x1 - 6}" y="${above ? L.py0 + 34 : L.py1 - 24}" class="reel-clip-tag" text-anchor="end">ladder ${above ? '↑' : '↓'} off-scale</text>`;
    }
    // Background: the whole span of the ladder, stacks included.
    const lfs = drawFillStyle(d);
    if (lfs) {
      const ya = sc.y(d.p1 + kMin * step), yb = sc.y(d.p1 + kMax * step);
      const top = Math.max(L.py0, Math.min(ya, yb)), bot = Math.min(L.py1, Math.max(ya, yb), sc.y(0));
      if (bot > top) out = `<rect x="${L.x0}" y="${top.toFixed(1)}" width="${L.x1 - L.x0}" height="${(bot - top).toFixed(1)}" class="reel-fill" ${lfs}/>` + out;
    }
    let handles = '';
    if (editing) {
      const hx = L.x0 + (L.x1 - L.x0) * 0.35;
      // The resize dot sits on the 40% line (user, 2026-11-01: "it's the
      // third one ... put that on the fourth one", counting 10/20/30/40 up
      // from the 0% line). It was on 30% (p4). p4 stays the stored anchor.
      const y1 = sc.y(d.p1), y4 = sc.y(d.p1 + ladderDotSteps(timeframe) * step);
      if (y1 >= L.py0 && y1 <= L.py1) handles += reelHandle(L, hx, y1, 'l1', idx, isActive);
      if (y4 >= L.py0 && y4 <= L.py1) handles += reelHandle(L, hx, y4, 'l4', idx, isActive);
      // SCALE DOT near the price (user, 2026-11-03, USDX trading near the
      // 200% line: "how can we move the adjustable points ... only affecting
      // the rest and not zero"; zoomed out to reach the 0% and 40% dots, the
      // candles were tiny). A third round dot on the line nearest the last
      // close, shown when that line is below 0% or at 60% and up (the 40%
      // dot already serves the lines near it). Dragging it re-spaces every
      // line with 0% held, so that line follows the finger. Far from 0% it
      // is also the fine control: moving the 200% line by one point moves
      // the 40% line by a fifth of that.
      let sk = ladderScaleDrag && ladderScaleDrag.idx === idx ? ladderScaleDrag.k : null;
      if (sk == null) {
        let last = null;
        for (let i = (b && b.c ? b.c.length : 0) - 1; i >= 0 && last == null; i--) last = b.c[i];
        const per = (LADDER_LINES - 1) / ladderDivs(timeframe), dot = ladderDotSteps(timeframe);
        let best = null;
        if (last != null) for (const ln of lines) {
          if (ln.p < -1e-9) continue;
          if (!best || Math.abs(ln.p - last) < Math.abs(best.p - last)) best = ln;
        }
        const k = best ? Math.round(best.i * per * 1000) / 1000 : null;
        if (k != null && (k < 0 || k >= dot + 2)) sk = k;
      }
      if (sk != null) {
        const ys = sc.y(d.p1 + sk * step);
        if (ys >= L.py0 && ys <= L.py1) handles += reelHandle(L, hx, ys, 'ls:' + sk, idx, isActive);
      }
      const ym = sc.y(d.p1 + 5 * step);     // the 50% line
      if (ym >= L.py0 && ym <= L.py1) handles += reelMoveHandle(L, L.x0 + (L.x1 - L.x0) * 0.65, ym, idx, isActive);
      if (!handles) handles = `<text x="${((L.x0 + L.x1) / 2).toFixed(1)}" y="${(L.py0 + 22).toFixed(1)}" class="reel-ch-note" text-anchor="middle">The 0% and 40% lines are outside this range — zoom out to adjust</text>`;
    }
    return out + handles;
  }

  // Entry marker (2026-09-15). A SHORT solid line from the entry candle to a
  // chosen end, with a see-through × on the candle itself. Two handles: the
  // × moves the whole marker (it snaps to a bar, the price follows the finger),
  // and the far end makes the line longer or shorter. Colour and bold come
  // from the properties row like every other drawing.
  // Buy / Sell marker line widths, Thin / Medium / Thick, in chart units
  // (about 0.38 CSS px each on a phone). Kept equal to style.css.
  const REEL_VIEW_W = [5, 9, 16];
  function reelEntrySvg(d, b, L, sc, bw, editing, idx, isActive) {
    const i1 = reelBarIndexForDate(b, d.t), i2 = reelBarIndexForDate(b, d.t2);
    if (i1 == null || i2 == null) return '';
    const xAt = fi => L.x0 + fi * bw + bw / 2;
    const x1 = xAt(i1), x2 = Math.max(xAt(i2), x1 + 2);
    const y = sc.y(d.p);
    if (y < L.py0 - 20 || y > L.py1 + 20 || x2 < L.x0 || x1 > L.x1) return '';
    const side = d.side === 'buy' || d.side === 'sell' ? d.side : '';
    const cls = 'reel-entry' + (d.bold ? ' is-bold' : '') + (side ? ' is-' + side : '');
    const r = d.bold ? 13 : 10;   // half-size of the ×
    const line = `<line x1="${x1.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y.toFixed(1)}" class="${cls}"/>`;
    if (side) {
      // The line runs t0 → t2 through the anchor, or to the chart's edge on a
      // side switched to extend; ▲ under the price for a buy, ▼ over it for a
      // sell, its tip ON the anchor dot, with the word.
      const i0 = d.t0 ? reelBarIndexForDate(b, d.t0) : i1;
      const xl = d.extL ? L.x0 : Math.min(xAt(i0 == null ? i1 : i0), x1);
      const xr = d.extR ? L.x1 : x2;
      // Thicker at every weight (user, 2026-11-25: "Make the thick of buy and
      // sell line thicker"): Thin/Medium/Thick are REEL_VIEW_W, the same as
      // the [data-stroke-kind="buy"/"sell"] rules in style.css; a marker with
      // an old bold setting and no weight level draws with `lw`.
      const lw = d.bold ? REEL_VIEW_W[2] : REEL_VIEW_W[1];
      const cr = modules.chartReadability;
      const w = cr.drawingAttrs(d) ? REEL_VIEW_W[cr.drawingLevel(d) - 1] : lw;
      const vline = `<line x1="${xl.toFixed(1)}" y1="${y.toFixed(1)}" x2="${xr.toFixed(1)}" y2="${y.toFixed(1)}" class="${cls}" style="stroke-width:${lw}"/>`;
      // The anchor dot stays wider than the line it sits on.
      const dot = `<circle cx="${x1.toFixed(1)}" cy="${y.toFixed(1)}" r="${Math.max(d.bold ? 7 : 5, w * 0.8).toFixed(1)}" class="reel-view-tri is-${side}"/>`;
      // No ▲ / ▼ (user, 2026-09-30: "remove the buy and sell arrows from
      // chart") and no BUY / SELL word (user, 2026-11-25: "remove any text on
      // it"): the colour of the line and dot carries the side.
      const hitV = reelHitLine(xl, y, xr, y, idx);
      const hv = (editing)
        ? reelHandle(L, x1, y, 'e', idx, isActive)
          + (d.extR ? '' : reelHandle(L, x2, y, 'r', idx, isActive))
          + (d.extL || !d.t0 ? '' : reelHandle(L, xl, y, 'l', idx, isActive)) : '';
      return vline + dot + hitV + hv;
    }
    const cross = `<path d="M${(x1 - r).toFixed(1)} ${(y - r).toFixed(1)}L${(x1 + r).toFixed(1)} ${(y + r).toFixed(1)}M${(x1 + r).toFixed(1)} ${(y - r).toFixed(1)}L${(x1 - r).toFixed(1)} ${(y + r).toFixed(1)}" class="${cls} reel-entry-x"/>`;
    const hit = reelHitLine(x1 - r, y, x2, y, idx);
    let handles = '';
    if (editing) {
      handles = reelHandle(L, x1, y, 'e', idx, isActive) + reelHandle(L, x2, y, 'r', idx, isActive);
    }
    return line + cross + hit + handles;
  }

  // ── POSITION (user, 2026-12-02: "apply to chart ... how do i place and
  // removed ... can i hide and unhide to view this on my open trades") ──────
  // Entry, target and stop lines for one trade, with the result in rand at
  // each line, the amount that keeps a loss inside the risk limit, swaps from
  // the user's XM statements and pyramid add-ons. The maths lives in
  // modules/position-tool.js. This tool asks for typed numbers: the user
  // overrode "nothing asks the user to type anything in" for it (2026-12-02).
  // Stored as { kind:'pos', name, t, p, tp, sl, amt, bal, risk, hold, opened,
  // adds:[{p, amt, sl}] }. "Hide positions" is a per-device switch.
  const posTool = modules.positionTool;
  const POS_HIDE_KEY = 'sp-pos-hidden', POS_ACCOUNT_KEY = 'sp-pos-account';
  let posHidden = false;
  try { posHidden = localStorage.getItem(POS_HIDE_KEY) === '1'; } catch (_) { /* preference */ }
  function posAccount() {
    try {
      const a = JSON.parse(localStorage.getItem(POS_ACCOUNT_KEY) || 'null');
      if (a && a.bal > 0 && a.risk > 0) return a;
    } catch (_) { /* preference */ }
    return { bal: 278.40, risk: 2 };   // the XM balance on 2 Dec 2026
  }
  function posSetHidden(on) {
    posHidden = !!on;
    try { localStorage.setItem(POS_HIDE_KEY, posHidden ? '1' : '0'); } catch (_) { /* preference */ }
  }
  // While positions are hidden, a chart that has any says so at the top of its
  // plot, and a tap shows them again (user, 2026-12-08: "when this tool is
  // hidden how will i known on the chart and how can i unhide ?"). Its own act,
  // `pos-show`: posRepaintAll relabels every `pos-toggle` button.
  function posHiddenTagHtml(name, L) {
    if (!posHidden) return '';
    const n = channelsFor(name).filter(d => d && d.kind === 'pos' && drawShownOn(d, timeframe)).length;
    if (!n) return '';
    const top = (L.py0 / L.H * 100).toFixed(2);
    return `<button type="button" class="reel-act reel-pos-hidden" data-act="pos-show" data-name="${escText(name)}" style="top:calc(${top}% + 6px)">${n} position${n > 1 ? 's' : ''} hidden · Show</button>`;
  }
  function posSpec(d) {
    const row = allData.find(r => r.instrument_name === d.name) || {};
    return posTool.spec(d.name, row.asset_class);
  }
  function posPriceOf(n) { const x = wlQuote(n); return x ? x.p : null; }
  function posEval(d, b) {
    const sp = posSpec(d);
    const rate = posTool.zarRate(sp.q, posPriceOf);
    let now = posPriceOf(d.name);
    if (!Number.isFinite(now) && b && b.c) {
      for (let i = b.c.length - 1; i >= 0; i--) if (b.c[i] != null) { now = b.c[i]; break; }
    }
    const r = posTool.evaluate(d, sp, rate ? rate.v : null, now, new Date());
    r.sp = sp; r.rateInfo = rate; r.now = now;
    return r;
  }
  const posR = v => (v < 0 ? '−' : '+') + 'R' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function posDp(sp, v) {
    if (sp.pip) return sp.pip === 0.01 ? 3 : 5;
    const a = Math.abs(v);
    return a >= 1000 ? 2 : a >= 1 ? 4 : 6;
  }
  const posFmtP = (sp, v) => Number.isFinite(v) ? v.toFixed(posDp(sp, v)) : '—';
  const posAmt = (sp, a) => (+a).toLocaleString('en-US', { maximumFractionDigits: 4 }) + ' ' + sp.unit;
  function posDist(sp, a, b) {
    const d = Math.abs(a - b);
    return sp.pip ? (d / sp.pip).toFixed(1) + ' pips' : d.toFixed(posDp(sp, d || 1));
  }

  // A new Position sits on the latest bar at its close. A buy has its stop just
  // below the last 20 bars' low and its target twice as far above; a sell
  // (user, 2026-12-08: "Add a Buy/Sell choice when placing a Position") its
  // stop just above their high and its target twice as far below. Drag the
  // lines, or Flip to change side later.
  function reelDefaultPos(b, dir) {
    const n = b.c.length;
    let i = n - 1;
    while (i > 0 && b.c[i] == null) i--;
    const p = b.c[i];
    if (p == null) return null;
    const sell = dir === 'sell', ext = sell ? b.h : b.l;
    let far = sell ? -Infinity : Infinity;
    for (let k = Math.max(0, i - 20); k <= i; k++) {
      const v = ext && ext[k] != null ? ext[k] : b.c[k];
      if (v != null && (sell ? v > far : v < far)) far = v;
    }
    let risk = Math.abs(p - far);
    if (!(risk > p * 0.001)) risk = p * 0.01;
    const sg = sell ? -1 : 1;
    return { kind: 'pos', t: String(b.t[i]), p, sl: p - sg * risk, tp: p + sg * 2 * risk };
  }

  function reelPosSvg(d, b, L, sc, bw, editing, idx, isActive) {
    const r = posEval(d, b), sp = r.sp;
    // Entry, target and stop run across the whole plot, left edge to right
    // (user, 2026-12-08: "The lines for the tool can run across" → "Full
    // width"); they used to start at the bar the Position was placed on. The
    // drag handles sit at fixed fractions along them, on the left, clear of
    // the labels at the right.
    const xa = L.x0;
    // No shading between entry, target and stop (user, 2026-12-08: "remove the
    // highlights in between the entry tp and sl and use small dotted lines").
    const yE = sc.y(d.p), yT = sc.y(d.tp), yS = sc.y(d.sl);
    let out = '';
    const money = (z, q) => r.rate ? ' · ' + posR(z) : (q != null ? ' · ' + (q < 0 ? '−' : '+') + Math.abs(q).toFixed(2) + ' ' + (sp.q || '') : '');
    // Big enough to read on a phone (user, 2026-12-03: "Make letters bigger").
    const fs = window.matchMedia('(min-width: 768px)').matches ? 24 : 40;
    const pills = [];
    const line = (y, cls, label, hx, h, dash) => {
      if (y < L.py0 - 2 || y > L.py1 + 2) {
        const above = y < L.py0;
        return `<text x="${L.x1 - 6}" y="${above ? L.py0 + 34 : L.py1 - 24}" class="reel-clip-tag" text-anchor="end">${escText(label.split(' ')[0])} ${above ? '↑' : '↓'} off-scale</text>`;
      }
      pills.push({ y, cls, label });
      return `<line x1="${xa.toFixed(1)}" y1="${y.toFixed(1)}" x2="${L.x1}" y2="${y.toFixed(1)}" class="reel-pos-line ${cls}${dash ? ' is-dash' : ''}"/>`
        + reelHitLine(xa, y, L.x1, y, idx)
        + (editing ? reelHandle(L, xa + (L.x1 - xa) * hx, y, h, idx, isActive) : '');
    };
    // Text in the line's colour with no pill behind it (user, 2026-12-08:
    // "removed the background and keep the text size but change text colours"),
    // just above its line; the size is the one set on 2026-12-03. Labels that would overlap are
    // pushed apart, top to bottom, then back up from the bottom edge (user,
    // 2026-12-03: "fix the overlapping letters"); one too wide for the plot
    // gets a smaller font.
    const pillsSvg = () => {
      const gap = 6, maxW = L.x1 - L.x0 - 12;
      pills.forEach(p => {
        p.fs = Math.min(fs, maxW / (p.label.length * 0.6 + 1));
        p.h = p.fs * 1.45; p.w = p.label.length * p.fs * 0.6 + p.fs;
        p.top = p.y - p.h - 5;
      });
      pills.sort((a, b) => a.top - b.top);
      let floor = L.py0 + 2;
      pills.forEach(p => { p.top = Math.max(p.top, floor); floor = p.top + p.h + gap; });
      let ceil = L.py1 - 2;
      for (let i = pills.length - 1; i >= 0; i--) { const p = pills[i]; p.top = Math.min(p.top, ceil - p.h); ceil = p.top - gap; }
      return pills.map(p => {
        const px = Math.max(L.x0 + 2, L.x1 - 6 - p.w);
        // A soft see-through white box behind the text (user, 2026-12-08, on a
        // GOLD chart where MA lines and candles crossed the labels: "Maybe we
        // need a shaded background" → "Behind the text").
        return `<rect x="${px.toFixed(1)}" y="${p.top.toFixed(1)}" width="${p.w.toFixed(1)}" height="${p.h.toFixed(1)}" rx="${(p.h / 3).toFixed(1)}" class="reel-pos-bg"/>`
          + `<text x="${(px + p.w / 2).toFixed(1)}" y="${(p.top + p.h * 0.7).toFixed(1)}" class="reel-pos-lbl ${p.cls}" style="font-size:${p.fs.toFixed(1)}px" text-anchor="middle">${escText(p.label)}</text>`
          // Tapping a pill selects the Position like tapping its line; once it
          // is selected the pills step aside, so they never block a drag.
          + (editing ? '' : `<rect x="${px.toFixed(1)}" y="${p.top.toFixed(1)}" width="${p.w.toFixed(1)}" height="${p.h.toFixed(1)}" class="reel-pos-tap" data-di="${idx}"/>`);
      }).join('');
    };
    const first = r.stages[0], last = r.stages[r.stages.length - 1];
    // No % of the balance on the SL label (user, 2026-12-08: "remove the
    // percentage on the text"); the Position tab still shows it.
    const nowTxt = r.nowZ != null ? ' · now ' + posR(r.nowZ) : (r.nowQ != null && !r.rate ? money(null, r.nowQ).replace(' · ', ' · now ') : '');
    // The SL and TP prices are on the price scale (posAxisTagsSvg; user,
    // 2026-12-08: "Can the sl and tp price be on the price line itself?" →
    // "On the right scale"), so their labels carry only the money.
    out += line(yT, 'is-tp', `TP${money(r.profitZ, last.tq)}`, 0.3, 'pt');
    out += line(yS, 'is-sl', `SL${r.stopOk ? money(first.z, first.q) : ' · wrong side'}`, 0.3, 'ps');
    (Array.isArray(d.adds) ? d.adds : []).forEach((a, i) => {
      const st = r.stages[i + 1];
      out += line(sc.y(a.sl), 'is-sl', `SL ${i + 1} ${posFmtP(sp, a.sl)}${st ? money(st.z, st.q) : ''}`, 0.62, 'pz' + i, true);
      out += line(sc.y(a.p), 'is-entry', `ADD ${i + 1} · ${posAmt(sp, a.amt > 0 ? a.amt : sp.min)} @ ${posFmtP(sp, a.p)}`, 0.62, 'pa' + i, true);
    });
    out += line(yE, 'is-entry', `${(r.dir || 'trade').toUpperCase()} ${posAmt(sp, r.amt).replace(/ \S+$/, '')} @ ${posFmtP(sp, d.p)}`, 0.15, 'pe');
    out += posViewLineSvg(d, b, L, yE, bw, r.dir);
    // TOTAL: the whole trade added up, first trade and every add-on, with its
    // result now; the TP pill is the whole trade at the target. Pinned to the
    // top of the plot, it takes part in the stacking, so no pill covers it.
    pills.push({ y: L.py0 - 1e6, cls: 'is-total', label: `TOTAL ${posAmt(sp, r.totalAmt)}${nowTxt}` });
    return out + pillsSvg();
  }

  // The Buy / Sell line embedded in a Position placed from ▲ / ▼ (2026-12-11):
  // solid, green for a buy and red for a sell (from the direction, so Flip
  // recolours it), with its dot on the bar it was placed at. It rides the
  // entry price; its ends keep the dates they were fitted to.
  function posViewLineSvg(d, b, L, y, bw, dir) {
    if (!d.vt0 || !d.vt2 || (dir !== 'buy' && dir !== 'sell') || y < L.py0 - 2 || y > L.py1 + 2) return '';
    const i0 = reelBarIndexForDate(b, d.vt0), i2 = reelBarIndexForDate(b, d.vt2), i1 = reelBarIndexForDate(b, d.t);
    if (i0 == null || i2 == null) return '';
    const xAt = fi => L.x0 + fi * bw + bw / 2;
    const xl = Math.max(L.x0, xAt(Math.min(i0, i2))), xr = Math.min(L.x1, xAt(Math.max(i0, i2)));
    if (!(xr > xl)) return '';
    const x1 = i1 == null ? null : xAt(i1);
    // Thin / Medium / Thick from the Position tab (user, 2026-12-12: "needs
    // an option it had before to make medium and bolder"), the plain marker's
    // REEL_VIEW_W; Thin until one is picked. The dot stays wider than the line.
    const w = REEL_VIEW_W[modules.chartReadability.drawingLevel(d) - 1];
    return `<line x1="${xl.toFixed(1)}" y1="${y.toFixed(1)}" x2="${xr.toFixed(1)}" y2="${y.toFixed(1)}" class="reel-entry reel-pos-view is-${dir}" style="stroke-width:${w}"/>`
      + (x1 != null && x1 >= L.x0 && x1 <= L.x1 ? `<circle cx="${x1.toFixed(1)}" cy="${y.toFixed(1)}" r="${Math.max(5, w * 0.8).toFixed(1)}" class="reel-view-tri is-${dir}"/>` : '');
  }

  // SL and TP price tags on the right-hand price scale, red and green, shaped
  // like the live-price tag, for every Position this chart shows. Drawn
  // outside the plot clip, under the live-price tag.
  function posAxisTagsSvg(name, L, sc) {
    if (posHidden) return '';
    let out = '';
    channelsFor(name).forEach(d => {
      if (!d || d.kind !== 'pos' || !drawShownOn(d, timeframe)) return;
      const sp = posSpec(d);
      [[d.sl, 'is-sl'], [d.tp, 'is-tp']].forEach(([v, cls]) => {
        const y = sc.y(v);
        if (!Number.isFinite(y) || y < L.py0 || y > L.py1) return;
        out += `<rect x="${L.x1 + 2}" y="${(y - 16).toFixed(1)}" width="${L.W - L.x1 - 4}" height="32" rx="4" class="reel-pos-axis-tag ${cls}"/>`
          + `<text x="${(L.W - 8).toFixed(1)}" y="${(y + 8).toFixed(1)}" class="reel-axis reel-pos-axis-txt ${cls}">${escText(posFmtP(sp, v))}</text>`;
      });
    });
    return out ? `<g class="reel-pos-axis" pointer-events="none">${out}</g>` : '';
  }

  // Dragging one of a Position's lines sets that price only.
  function posDragTo(ch, handle, price) {
    if (handle === 'pe') ch.p = price;
    else if (handle === 'pt') ch.tp = price;
    else if (handle === 'ps') ch.sl = price;
    else if (/^p[az]\d+$/.test(handle)) {
      const a = Array.isArray(ch.adds) && ch.adds[+handle.slice(2)];
      if (a) a[handle[1] === 'a' ? 'p' : 'sl'] = price;
    }
  }

  // The Position tab of the settings row.
  function posPropsHtml(d, name) {
    const r = posEval(d, null), sp = r.sp, nm = escText(name);
    const fmtIn = v => Number.isFinite(v) ? String(+v.toFixed(posDp(sp, v))) : '';
    const field = (f, v, label, i) => `<label class="reel-pos-f"><span>${label}</span><input type="text" inputmode="decimal" autocomplete="off" data-act="pos-field" data-f="${f}"${i != null ? ` data-i="${i}"` : ''} data-name="${nm}" value="${escText(v == null ? '' : String(v))}"></label>`;
    const row = (k, v, cls) => `<div class="reel-pos-kv"><span>${k}</span><b${cls ? ` class="${cls}"` : ''}>${escText(v)}</b></div>`;
    const qMoney = q => (q < 0 ? '−' : '+') + Math.abs(q).toFixed(2) + ' ' + (sp.q || '');
    const first = r.stages[0], last = r.stages[r.stages.length - 1];
    let sum = '';
    sum += row('Direction', r.dir ? r.dir.toUpperCase() : '—', r.dir === 'buy' ? 'is-tp' : r.dir === 'sell' ? 'is-sl' : '');
    if (r.rate) {
      if (r.nowZ != null) sum += row('Now', posR(r.nowZ), r.nowZ < 0 ? 'is-sl' : 'is-tp');
      sum += row(r.stages.length > 1 ? 'At target, all adds' : 'At target', posR(r.profitZ), 'is-tp');
      sum += row(r.stages.length > 1 ? 'Worst stop-out' : 'At stop', r.stopOk ? posR(-r.lossZ) + (r.pctBal != null ? ` · ${r.pctBal.toFixed(1)}% of R${(+d.bal).toFixed(2)}` : '') : 'stop on the wrong side', 'is-sl');
      sum += row('Reward : risk', r.rr != null ? r.rr.toFixed(2) + ' : 1' : '—');
      sum += row('Win rate to break even', r.winBE != null ? r.winBE.toFixed(0) + '%' : '—');
      sum += row('Rand rate', `1 ${sp.q} = R${r.rate.toFixed(r.rate < 1 ? 4 : 3)}` + (r.rateInfo.via.length ? ` (${r.rateInfo.via.join(' · ')})` : ''));
    } else {
      sum += row('At target', qMoney(last.tq));
      sum += row('At stop', r.stopOk ? qMoney(first.q) : 'stop on the wrong side');
      sum += row('Rand', sp.q ? `no ${sp.q} to rand price in SwingPulse` : 'not available for this market');
    }
    sum += row('To target · to stop', `${posDist(sp, d.tp, d.p)} · ${posDist(sp, d.sl, d.p)}`);
    if (d.hold > 0) sum += row(`Swap over ${d.hold} days`, r.nightly == null ? `not known for a ${r.dir || ''} on ${d.name}` : `${posR(r.swapZ)} (${r.nights} charges × ${posR(r.nightly)})`);
    else sum += row('Swap per night', r.nightly == null ? 'not known' : posR(r.nightly) + ' · ' + posTool.SWAP_DATE);
    let size = '';
    if (r.sized != null) {
      const lim = `${d.risk}% of R${(+d.bal).toFixed(2)} = R${(d.bal * d.risk / 100).toFixed(2)}`;
      size = r.sized >= sp.min
        ? `<p class="reel-pos-note">${escText(lim)} allows ${escText(posAmt(sp, r.sized))} with this stop.</p><button class="reel-tool reel-tool-pct" data-act="pos-size" data-name="${nm}"${Math.abs(r.sized - r.amt) < 1e-9 ? ' disabled' : ''}>Use ${escText(posAmt(sp, r.sized))}</button>`
        : `<p class="reel-pos-note is-warn">${escText(lim)} allows only ${escText(posAmt(sp, +r.sizedRaw.toPrecision(3)))}, below the smallest ${escText(posAmt(sp, sp.min))}. The smallest trade loses ${escText(posR(-Math.abs(d.p - d.sl) * sp.min * r.rate))} at this stop.</p>`;
    }
    const issues = r.issues.map(t => `<p class="reel-pos-note is-warn">${escText(t)}</p>`).join('');
    const stages = r.stages.length > 1 && r.rate
      ? `<div class="reel-pos-stages">${r.stages.map(st => `<div class="reel-pos-kv${st === r.worst && st.z < 0 ? ' is-worst' : ''}"><span>${escText(st.label)} · ${escText(posAmt(sp, st.amt))} · stop ${escText(posFmtP(sp, st.stop))}</span><b class="${st.z < 0 ? 'is-sl' : 'is-tp'}">${escText(posR(st.z))}</b></div>`).join('')}</div>` : '';
    const adds = (Array.isArray(d.adds) ? d.adds : []).map((a, i) => `<div class="reel-pos-add"><b>Add ${i + 1}</b>${field('ap', fmtIn(a.p), 'Entry', i)}${field('aa', a.amt, 'Amount', i)}${field('as', fmtIn(a.sl), 'Move stop to', i)}<button class="reel-tool reel-tool-pct" data-act="pos-rm" data-i="${i}" data-name="${nm}" aria-label="Remove add ${i + 1}">Remove</button></div>`).join('');
    // The Buy / Sell line's thickness (2026-12-12), only on a Position that
    // carries one (placed from ▲ / ▼). Same buttons as a marker's Style tab,
    // so the draw-weight handler stores `strokeWeight`.
    const cr = modules.chartReadability;
    const lineW = d.vt0 && d.vt2
      ? `<div class="reel-pos-linew"><span>Line</span><span class="reel-dash-seg reel-weight-seg" role="group" aria-label="Buy / Sell line thickness">`
        + cr.levels.map(([v, label]) => {
          const on = cr.drawingLevel(d) === v;
          return `<button class="reel-tool reel-weight-btn${on ? ' on' : ''}" data-act="draw-weight" data-v="${v}" data-name="${nm}" aria-pressed="${on}" aria-label="${label} line">${label}</button>`;
        }).join('') + '</span></div>'
      : '';
    return `<div class="reel-pos-panel">`
      + lineW
      + `<div class="reel-pos-sum">${sum}</div>${issues}${stages}`
      + `<div class="reel-pos-grid">${field('amt', r.amt, `Amount (${escText(sp.unit)})`)}${field('p', fmtIn(d.p), 'Entry')}${field('tp', fmtIn(d.tp), 'Target')}${field('sl', fmtIn(d.sl), 'Stop')}${field('bal', d.bal, 'Balance (R)')}${field('risk', d.risk, 'Max loss %')}${field('hold', d.hold || 0, 'Hold days')}</div>`
      + size + adds
      + `<div class="reel-pos-btns"><button class="reel-tool reel-tool-pct" data-act="pos-flip" data-name="${nm}">Flip buy/sell</button><button class="reel-tool reel-tool-pct" data-act="pos-add" data-name="${nm}">+ Add-on</button><button class="reel-tool reel-tool-pct" data-act="pos-toggle" data-name="${nm}">${posHidden ? 'Show positions' : 'Hide positions'}</button></div>`
      + `<p class="reel-pos-note">Remove: the bin above. Prices are SwingPulse's feed, which can differ a little from XM (gold most). Not included: spread, commission, slippage.</p>`
      + `</div>`;
  }

  function posAct(d, btn) {
    const act = btn.dataset.act;
    if (act === 'pos-flip') {
      const f = v => 2 * d.p - v;
      d.tp = f(d.tp); d.sl = f(d.sl);
      (d.adds || []).forEach(a => { a.p = f(a.p); a.sl = f(a.sl); });
    } else if (act === 'pos-add') {
      const sp = posSpec(d), adds = d.adds || (d.adds = []);
      const prevP = adds.length ? adds[adds.length - 1].p : d.p;
      adds.push({ p: prevP + (d.tp - prevP) * 0.4, amt: sp.min, sl: prevP });
    } else if (act === 'pos-rm') {
      if (Array.isArray(d.adds)) { d.adds.splice(+btn.dataset.i, 1); if (!d.adds.length) delete d.adds; }
    } else if (act === 'pos-size') {
      const r = posEval(d, null);
      if (r.sized >= r.sp.min) d.amt = r.sized;
    }
    d.ed = new Date().toISOString();
  }

  // Every chart on screen, the full-screen one included.
  function posRepaintAll() {
    reelRepaintVisible();
    const full = chartFullEl();
    const fh = full && full.classList.contains('open') && full.querySelector('.reel-chart');
    if (fh && fh._reelCtx) reelRepaint(fh);
    document.querySelectorAll('[data-act="pos-toggle"]').forEach(b => { b.textContent = posHidden ? 'Show positions' : 'Hide positions'; });
  }

  // A channel's TEN DIVISIONS (user, 2026-10-21: "make the channel the same
  // way [as the ladder] with the 10 divisions but have a switch to turn the
  // divisions on and off"). With `div` set, the band between the two edges is
  // split into ten equal parts by dotted lines in the ladder's style, without
  // the ladder's % labels. The 50% line is the midline the
  // channel already draws. Off (no field) is the default, so seeded channels
  // and every channel saved before stay as they were.
  const CHANNEL_DIVS = 10;

  // ── Glass on a coloured channel (user, 2026-11-28: "the channel should
  // also have that classy look ... going across the header") ─────────────
  // The header's liquid glass, laid over a channel whose Background is on:
  //   - a gloss across the band, bright at the upper edge and gone by the
  //     middle, measured ACROSS the band (perpendicular to its slope) so it
  //     follows a sloped channel the way the header's top shine follows the
  //     panel;
  //   - the header's diagonal reflection streak, repeated along the channel
  //     (one every ~370 viewBox units), since a channel runs the whole width;
  //   - a white rim just inside each edge, like the header's white outline.
  // Only on a coloured band: the highlights are white and the plot is white,
  // so over nothing they would not show at all. Plain SVG gradients, no
  // filters, so a pan costs the same as before. Ids only need to be unique
  // in the document; each repaint replaces the chart's innerHTML.
  let reelGlassSeq = 0;
  function reelChannelGlass(ch, pts, XA, XB, yA, yB, dUp, dDn, slope) {
    const k = Math.sqrt(1 + slope * slope);
    const width = Math.abs(dDn - dUp) / k;            // across the band
    if (!(width > 6)) return '';
    const id = `reelGlass${++reelGlassSeq}`;
    // Across: from the upper edge, one band-width along the normal.
    const mx = (XA + XB) / 2, my = (yA + yB) / 2 + Math.min(dUp, dDn);
    const nx = -slope / k, ny = 1 / k;
    const f = v => v.toFixed(1);
    const across = `<linearGradient id="${id}a" gradientUnits="userSpaceOnUse" x1="${f(mx)}" y1="${f(my)}" x2="${f(mx + nx * width)}" y2="${f(my + ny * width)}">`
      + `<stop offset="0" stop-color="#fff" stop-opacity=".62"/><stop offset=".3" stop-color="#fff" stop-opacity=".2"/>`
      + `<stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#646a76" stop-opacity=".1"/></linearGradient>`;
    // Streaks: the header's 135deg band (a broad one and a thin one).
    const streak = `<linearGradient id="${id}s" gradientUnits="userSpaceOnUse" spreadMethod="repeat" x1="0" y1="0" x2="260" y2="260">`
      + `<stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".4" stop-color="#fff" stop-opacity="0"/>`
      + `<stop offset=".5" stop-color="#fff" stop-opacity=".5"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/>`
      + `<stop offset=".72" stop-color="#fff" stop-opacity="0"/><stop offset=".75" stop-color="#fff" stop-opacity=".3"/>`
      + `<stop offset=".78" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
    const rim = 3 * k;   // a few units inside each edge
    const top = Math.min(dUp, dDn), bot = Math.max(dUp, dDn);
    const rimLine = off => `<line x1="${f(XA)}" y1="${f(yA + off)}" x2="${f(XB)}" y2="${f(yB + off)}" class="reel-glass-rim"/>`;
    return `<g class="reel-glass"><defs>${across}${streak}</defs>`
      + `<polygon points="${pts}" fill="url(#${id}a)"/><polygon points="${pts}" fill="url(#${id}s)"/>`
      + rimLine(top + rim) + rimLine(bot - rim) + `</g>`;
  }

  function reelChannelSvg(ch, b, L, sc, bw, editing, idx, isActive) {
    if (!ch) return '';
    const i1 = reelBarIndexForDate(b, ch.t1);
    const i2 = reelBarIndexForDate(b, ch.t2);
    if (i1 == null || i2 == null) return '';
    const xAt = fi => L.x0 + fi * bw + bw / 2;
    let x1 = xAt(i1), x2 = xAt(i2);
    const y1 = sc.y(ch.p1), y2 = sc.y(ch.p2);
    if (Math.abs(x2 - x1) < 0.5) x2 = x1 + 0.5;    // guard a vertical midline
    const slope = (y2 - y1) / (x2 - x1);
    const yAtX  = x => y1 + slope * (x - x1);
    // The price scale is linear, so a price offset is a CONSTANT pixel offset —
    // the edges stay parallel without recomputing per x. Each edge gets its own
    // because each moves on its own.
    const dUp  = sc.y(ch.p1 + ch.up) - sc.y(ch.p1);   // negative: up the screen
    const dDn  = sc.y(ch.p1 + ch.dn) - sc.y(ch.p1);   // positive: down
    const dMid = (dUp + dDn) / 2;                     // halfway, by measurement

    // A channel normally spans the whole panel — a projection is what it is for.
    // A SEEDED one is bounded instead (`clipL` / `clipR`, set by
    // reelChannelForLeg): two auto-placed channels at full width put six long
    // dotted lines across the price in the same ink as the ribbon, and the user's
    // report was exactly that — "the trend covers all the MAs and price". Bounded,
    // each one sits over the leg it describes. Seeds stopped setting the flags
    // on 2026-09-18 (the user wants them extended); the clip stays for any
    // channel stored with them.
    const xLegL = Math.min(x1, x2), xLegR = Math.max(x1, x2);
    let XA = ch.clipL ? Math.max(L.x0, xLegL) : L.x0;
    let XB = ch.clipR ? Math.min(L.x1, xLegR) : L.x1;
    if (!(XB - XA > 1)) { XA = L.x0; XB = L.x1; }     // degenerate: draw it all
    const yA = yAtX(XA), yB = yAtX(XB);

    // Off-scale guard. A channel drawn on Weekly, seen on 1H, is being
    // PROJECTED forward months past its anchors — legitimately, that is what a
    // trend channel is for — but if price has since left the projection the
    // lines land far outside the panel and there is nothing to see. Rather
    // than draw invisible geometry, say where it went, the way the clipped
    // ribbon already does.
    const panelH = L.py1 - L.py0;
    const lo = Math.min(yA + dUp, yB + dUp, yA + dDn, yB + dDn);
    const hi = Math.max(yA + dUp, yB + dUp, yA + dDn, yB + dDn);
    if (lo > L.py1 + panelH * 0.15 || hi < L.py0 - panelH * 0.15) {
      const above = hi < L.py0;
      return `<text x="${L.x1 - 6}" y="${above ? L.py0 + 34 : L.py1 - 24}" class="reel-clip-tag" text-anchor="end">channel ${above ? '↑' : '↓'} off-scale</text>`;
    }
    const seg = (off, cls) =>
      `<line x1="${XA.toFixed(1)}" y1="${(yA + off).toFixed(1)}" x2="${XB.toFixed(1)}" y2="${(yB + off).toFixed(1)}" class="${cls}"/>`;
    const chW = ch.weight === 2 || ch.weight === 3 ? ` is-w${ch.weight}` : '';

    const bandPts = `${XA.toFixed(1)},${(yA + dUp).toFixed(1)} ${XB.toFixed(1)},${(yB + dUp).toFixed(1)} ${XB.toFixed(1)},${(yB + dDn).toFixed(1)} ${XA.toFixed(1)},${(yA + dDn).toFixed(1)}`;
    // A coloured band (and its glass) is painted UNDER the ribbon and the
    // candles (user, 2026-12-01: "in the glossy channel the bars and the MAs
    // have to be on top"). reelChannelsSvgAll collects it into the chart's
    // under-layer; the edges, arrow and handles stay above the price.
    let band = drawFillStyle(ch)
      ? `<polygon class="reel-fill" ${drawFillStyle(ch)} points="${bandPts}"/>` + reelChannelGlass(ch, bandPts, XA, XB, yA, yB, dUp, dDn, slope)
      : `<polygon class="reel-ch-band" points="${bandPts}"/>`;
    if (drawFillStyle(ch) && reelUnderSink) { reelUnderSink.push(band); band = ''; }

    let handles = '';
    if (editing) {
      // TWO circles per handle. The viewBox is 1000 wide against a ~370px card,
      // so a unit is about a third of a pixel: the r=13 dot that looks right is
      // a 9px target, which is half a fingertip. The invisible r=42 circle over
      // it is ~30px — an actual thumb — and carries the same data-h, so the hit
      // test does not care which one you land on.
      // data-ci carries WHICH channel the handle belongs to, so one pointer
      // handler serves any number of them.
      const hcls = isActive ? 'reel-ch-h' : 'reel-ch-h is-idle';
      const hx = (x, y, id, r = 42) => !(x >= L.x0 - 2 && x <= L.x1 + 2) ? ''
        : ch.locked ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="13" class="reel-ch-h is-locked"/>`
        : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="13" class="${hcls}" data-h="${id}" data-ci="${idx}"/>` +
          `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${+r.toFixed(1)}" class="reel-ch-grab" data-h="${id}" data-ci="${idx}"/>`;
      // Four: both ENDS of the midline, and both EDGES. Each edge moves on its
      // own. The end handles sit ON the midline — the spine is not drawn, and a
      // handle floating on an invisible line is not a thing you can aim at.
      //
      // The END handles are pinned to their dates, so they legitimately go
      // off-screen and you pan to reach them. The EDGE handles are not: their x
      // is arbitrary, and putting them at the midpoint of the two anchors left
      // them unreachable whenever that midpoint fell outside the window — a
      // channel plainly visible on Daily with no way to widen it. They are
      // clamped into the panel instead, so whenever the channel can be seen it
      // can be adjusted.
      const pad = 60;
      // END handles are always on screen (user, 2026-11-01: "sometimes both
      // ends, when I try to adjust the direction, it doesn't move"). An end
      // whose date had scrolled off the panel had NO handle, so the direction
      // could not be changed without panning to find it. Such an end now gets
      // its handle at the panel edge, ON the midline; dragging it re-anchors
      // that end there — the line already passes through that point, so
      // nothing jumps — and the channel pivots on the other end. If both ends
      // land on the same edge they are spread to a quarter and three quarters.
      // They go where the midline is on screen VERTICALLY too, clear of the
      // drawing bar along the bottom: an edge handle above or below the plot
      // is as unreachable as one off the side.
      const inPanel = x => x >= L.x0 - 2 && x <= L.x1 + 2;
      let vL = L.x0 + pad, vR = L.x1 - pad;
      const ph = L.py1 - L.py0, yLo = L.py0 + ph * 0.08, yHi = L.py1 - ph * 0.22;
      if (Math.abs(slope) > 1e-9) {
        const xa = x1 + (yLo - dMid - y1) / slope, xb = x1 + (yHi - dMid - y1) / slope;
        vL = Math.max(vL, Math.min(xa, xb)); vR = Math.min(vR, Math.max(xa, xb));
      }
      // Midline nowhere in view (price has moved far from the channel): there
      // is no honest place for a stand-in, so none is drawn and the note below
      // says to zoom out. A handle 2,000px off the plot only looks broken.
      const midInView = vR >= vL;
      const edgeX = x => midInView ? Math.min(Math.max(x, vL), vR) : NaN;
      let ha = inPanel(x1) ? x1 : edgeX(x1), hb = inPanel(x2) ? x2 : edgeX(x2);
      if (midInView && Math.abs(ha - hb) < 160 && !(inPanel(x1) && inPanel(x2))) {
        const q1 = vL + (vR - vL) * 0.25, q3 = vL + (vR - vL) * 0.75;
        if (!inPanel(x1)) ha = x1 <= x2 ? q1 : q3;
        if (!inPanel(x2)) hb = x1 <= x2 ? q3 : q1;
      }
      // The move square sits EXACTLY halfway between the two end dots as
      // drawn, always (user, 2026-12-01: "the middle ... has to always be in
      // the middle and the points on each side movable adjustable"). It used
      // to step 130 units aside when the ends were close or the channel thin.
      // Now nothing moves it: the WIDTH dots step aside in a thin channel
      // (their x is free, the edges are parallel), and every grab circle is cut
      // to half the distance to its nearest neighbour, so an end dot right
      // beside the square still takes its own touch.
      const mx = midInView || (inPanel(x1) && inPanel(x2))
        ? (ha + hb) / 2
        : Math.min(Math.max((x1 + x2) / 2, L.x0 + pad), L.x1 - pad);
      const tight = Math.min(Math.abs(dUp - dMid), Math.abs(dDn - dMid)) < 40;
      let wx = mx;
      if (tight) {
        const clear = x => Math.abs(x - ha) >= 90 && Math.abs(x - hb) >= 90 && Math.abs(x - mx) >= 90 && x <= L.x1 - 60 && x >= L.x0 + 60;
        const o = [130, -130, 195, -195, 260, -260].find(v => clear(mx + v));
        if (o != null) wx = mx + o;
      }
      const spots = [
        { x: ha, y: yAtX(ha) + dMid, id: 'a' }, { x: hb, y: yAtX(hb) + dMid, id: 'b' },
        { x: wx, y: yAtX(wx) + dUp,  id: 'u' }, { x: wx, y: yAtX(wx) + dDn,  id: 'd' },
        { x: mx, y: yAtX(mx) + dMid, id: 'm' },
      ].filter(sp => sp.x >= L.x0 - 2 && sp.x <= L.x1 + 2);
      for (const sp of spots) {
        let near = Infinity;
        for (const o of spots) if (o !== sp) near = Math.min(near, Math.hypot(o.x - sp.x, o.y - sp.y));
        sp.r = Math.max(14, Math.min(42, near / 2));
      }
      handles = spots.filter(sp => sp.id !== 'm').map(sp => hx(sp.x, sp.y, sp.id, sp.r)).join('');
      const mv = spots.find(sp => sp.id === 'm');
      if (handles && mv) handles += reelMoveHandle(L, mv.x, mv.y, idx, isActive, mv.r);
      // Zoom in past both anchors and there is nothing left on screen to grab —
      // the channel still draws in the right place (it is anchored to dates and
      // prices, not to the window), it just cannot be adjusted from here. Say
      // which control brings the handles back rather than leaving it a puzzle.
      if (!handles || (!midInView && !inPanel(x1) && !inPanel(x2))) {
        handles += `<text x="${((L.x0 + L.x1) / 2).toFixed(1)}" y="${(L.py0 + 22).toFixed(1)}" class="reel-ch-note" text-anchor="middle">Handles are outside this range — zoom out to adjust</text>`;
      }
    }

    // A locked channel says so on the chart, so "why will this not move" has an
    // answer without hunting through the footer.

    // Divisions: each one parallel to the edges, a fixed share of the way from
    // the bottom edge (dDn) to the top (dUp). No % labels (user, 2026-10-21:
    // "remove the labels on the channel") — the lines alone.
    let divs = '';
    if (ch.div) {
      for (let j = 1; j < CHANNEL_DIVS; j++) {
        const off = dDn + (dUp - dDn) * j / CHANNEL_DIVS;
        if (2 * j !== CHANNEL_DIVS) divs += seg(off, 'reel-ladder reel-ch-div') + reelHitLine(XA, yA + off, XB, yB + off, idx);
      }
    }

    return band + divs
      + seg(dUp,  'reel-ch reel-ch-edge' + (ch.dash ? ' is-dash' : '') + chW)
      + seg(dDn,  'reel-ch reel-ch-edge' + (ch.dash ? ' is-dash' : '') + chW)
      + seg(dMid, 'reel-ch reel-ch-mid' + (ch.dash ? ' is-dash' : '') + chW)
      // Tap targets over all three lines, so a channel can be made the active
      // drawing by touching any part of it rather than only its handles.
      + reelHitLine(XA, yA + dUp,  XB, yB + dUp,  idx)
      + reelHitLine(XA, yA + dDn,  XB, yB + dDn,  idx)
      + reelHitLine(XA, yA + dMid, XB, yB + dMid, idx)
      + handles;
  }

  // One equal grid for every chart in a market group/timeframe, saved and synced.
  const GRID_DIVISIONS = modules.chartPreferences.choices;
  // The Term and Half-term divisions (four- and two-year) are offered on the slow charts only.
  const TERM_GRID_TFS = new Set(['D', 'M']);
  const TERM_GRID_CODES = new Set(['T', 'T2']);
  // Ten and twenty years on Monthly only (Weekly also had ten until its chart
  // was removed, 2026-11-16).
  // Nine months on 3H, Daily and Monthly (user, 2026-12-16).
  const LONG_GRID_TFS = { Y10: new Set(['M']), Y20: new Set(['M']), Y40: new Set(), Y80: new Set(), Y160: new Set(),
    M9: new Set(['3H', 'D', 'M']) };
  // Yearly offers ten and twenty years and nothing else (user, 2026-11-24:
  // "Make yearly time grid 10 and 20 only"; 40/50/80/100 from 2026-11-23
  // were dropped). Monthly keeps all of its own, 10Y and 20Y included.
  // 40, 80 and 160 years added on Yearly only (user, 2026-11-29).
  // 15m: a day, a week or a month (user, 2026-12-22); two months of bars hold
  // nothing longer. 1m and 5m the same (user, 2026-12-28: "daily, divided
  // into four", "weekly divided into" five, and monthly). Day and week are
  // theirs alone (gridOffered).
  const ONLY_GRID_CODES = { '1m': new Set(['DY', 'WK', 'M']), '2m': new Set(['DY', 'WK', 'M']), '5m': new Set(['DY', 'WK', 'M']), '10m': new Set(['DY', 'WK', 'M']), '15m': new Set(['DY', 'WK', 'M']), Y: new Set(['Y10', 'Y20', 'Y40', 'Y80', 'Y160']) };
  const gridOffered = (code, tf) => ONLY_GRID_CODES[tf] ? ONLY_GRID_CODES[tf].has(code)
    : !['DY', 'WK'].includes(code) && (!TERM_GRID_CODES.has(code) || TERM_GRID_TFS.has(tf))
      && (!LONG_GRID_TFS[code] || LONG_GRID_TFS[code].has(tf));
  const GRID_SCOPE_LABELS = { stocks: 'Stocks', indices: 'Indices', energy: 'Energy', commodities: 'Commodities',
    crypto: 'Crypto', currency: 'Currencies', other: 'Other markets',
    usIndices: 'US indices', euIndices: 'EU indices', asiaIndices: 'Asian indices', ccyIndices: 'Currency indices',
    themeIndices: 'Thematic indices', caIndices: 'Canadian indices', africaIndices: 'African indices' };
  // Oil is its own market, apart from metals and crops (user, 2026-10-21:
  // "Fx, crypto, commodities, stocks and brent as energy"). Rates stay 'other'.
  // Time grid, its splits and the shaded-gap swap per market, with INDICES
  // per their own group (user, 2026-12-19: an EU index's grid or shading must
  // not change the US, Asian or currency indices). Copies use the same groups
  // (viewCopyScope). The currency indices take USDX (ladderIsCurrency); an
  // index of an unlisted group stays 'indices'.
  // Every regional index that is not US goes with the EU indices (user,
  // 2026-12-19: Canada, then "the non-EU or US also have to be added under
  // the EU indices, except the Nikkei, because the Nikkei looks like it moves
  // with the US"). They trade exchange hours; NI225 draws its intraday bars
  // from round-the-clock futures (config.H4_SOURCE NKD=F), as the US indices
  // do, so it goes with them. 'caIndices', 'asiaIndices', 'africaIndices'
  // and 'sectorIndices' stay valid store fields, unused.
  // So does every index drawn from Capital.com's round-the-clock CFDs
  // (config.CAPITAL_SOURCE; user, 2026-12-22: "make all indices futures
  // adjustable with us indices in terms of time and shades"). The EU group
  // keeps the ones still on exchange hours: CAN60, SA40, NQTW, CHINAH.
  // SING25 is Capital.com's Singapore 25 (ticker CAPITAL:SG25, 2026-12-22).
  // tests/capital_feed_test.py checks this list against the config.
  const INDEX_GROUP_SCOPES = { 'US Index': 'usIndices', 'EU Index': 'euIndices', 'Asia Index': 'euIndices',
    'XM Index': 'themeIndices', 'CA Index': 'euIndices', 'Africa Index': 'euIndices' };
  const ROUND_THE_CLOCK_INDICES = ['NI225', 'DAX', 'EU50EUR', 'UK100', 'FRA40', 'SPAIN35', 'NETH25', 'IT40', 'SW20',
    'HANGSENG', 'AUS200', 'CHINA50', 'SING25'];
  const INDEX_NAME_SCOPES = Object.fromEntries(ROUND_THE_CLOCK_INDICES.map(n => [n, 'usIndices']));
  function reelGridScope(item) {
    const market = reelMarketScope(item);
    if (market !== 'indices') return market;
    if (ladderIsCurrency(item.instrument_name)) return 'ccyIndices';
    return INDEX_NAME_SCOPES[item.instrument_name] || INDEX_GROUP_SCOPES[(item.group || '').trim()] || 'indices';
  }
  function reelMarketScope(item) {
    if (!item) return 'other';
    const kind = assetClassOf(item);
    if (kind === 'Equity') return 'stocks';
    if (kind === 'Index' && item.group !== 'Rates') return 'indices';
    if (kind === 'Commodity') return item.industry === 'Energy' ? 'energy' : 'commodities';
    if (kind === 'Crypto') return 'crypto';
    if (kind === 'Currency') return 'currency';
    return 'other';
  }
  function reelGridDivision(tf, scope = 'other') {
    const d = chartPreferences.division(tf, scope);
    // 15m's month is in four, like its day (user, 2026-12-22); 1m's and 5m's too.
    return ['1m', '2m', '5m', '10m', '15m'].includes(tf) && d.code === 'M' ? { ...d, split: 4 } : d;
  }
  function reelSetGridDivision(tf, code, scope = 'other') {
    return !!TF_BY_CODE[tf] && chartPreferences.set(tf, code, scope);
  }
  function reelTimeGridSwitchHtml(name) {
    const scope = name ? reelGridScope(instrumentByName(name)) : 'other';
    const selected = reelGridDivision(timeframe, scope).code, label = GRID_SCOPE_LABELS[scope];
    return `<span class="reel-time-grid-label">Time grid · ${label}</span><div class="reel-time-grid-options" role="group" aria-label="${label}: time grid for all ${tfMeta().label} charts">`
      + GRID_DIVISIONS.filter(d => gridOffered(d.code, timeframe)).map(d => {
        const what = d.code === 'T' ? 'one equal part per four-year administration term'
          : d.code === 'T2' ? 'two equal parts per administration term, two years each'
          : d.code === 'DY' ? 'one block per day, from midnight SAST'
          : d.code === 'WK' ? 'one block per week, from Monday'
          : d.code === 'M9' ? 'one equal part per nine months, counted from January 2000'
          : /^Y\d+$/.test(d.code) ? `one equal part per ${d.code.slice(1)} years`
          : `${d.parts} equal ${d.parts === 1 ? 'part' : 'parts'} per year`;
        return `<button type="button" class="reel-tool reel-time-grid-opt${selected === d.code ? ' on' : ''}" data-act="time-grid-set" data-grid-scope="${scope}" data-division="${d.code}" aria-pressed="${selected === d.code}" aria-label="${d.name}: ${what}" title="${d.name} · ${what}">${d.label || d.code}</button>`;
      }).join('')
      + `</div><span class="reel-time-grid-scope">${tfMeta().label}</span><span class="reel-time-grid-note">Saved for ${modules.chartPreferences.fromIndices.has(scope) ? label : label.toLowerCase()} · ${tfMeta().label} only</span>`;
  }
  function reelTimeGridSwitch(name) {
    return `<div class="reel-time-grid-switch">${reelTimeGridSwitchHtml(name)}</div>`;
  }
  // Chart range, laid out like the Time grid row above it.
  function reelRangeSwitch() {
    const cur = reelRange(), tf = tfMeta().label;
    return `<div class="reel-time-grid-switch"><span class="reel-time-grid-label">Chart range · bars</span><div class="reel-time-grid-options" role="group" aria-label="Chart range for ${tf} charts">`
      + REEL_RANGE_STEPS.map(([v, lbl, what]) =>
        `<button type="button" class="reel-tool reel-time-grid-opt${cur === v ? ' on' : ''}" data-act="range-set" data-range="${v}" aria-pressed="${cur === v}" aria-label="${lbl}: ${what}" title="${what}">${lbl}</button>`).join('')
      + `</div><span class="reel-time-grid-scope">${tf}</span><span class="reel-time-grid-note">Remembered · ${tf} only</span></div>`;
  }

  const isIntradayTf = tf => INTRADAY_TFS.has(tf);
  function reelEndStopLabel(ts) {
    // A Yearly bar is its year (a short history may have no grid line in view).
    if (timeframe === 'Y') return String(ts).slice(0, 4);
    if (!isIntradayTf(timeframe)) return String(ts).slice(0, 10);
    return freshness.chartTime(ts, timeframe, true) + ' local';
  }
  // The time grid in use, after the timeframe in the full-screen header (user,
  // 2026-10-28: "i just need to see what time grid i am on when the app is on
  // full screen"). Read off the lines just drawn.
  function reelSyncGridTag(host, lines) {
    const tag = host.closest('#chartFull') && document.querySelector('#chartFull [data-cf-grid]');
    if (!tag) return;
    const code = (lines.find(l => !l.fixedOnly) || {}).division;
    const d = GRID_DIVISIONS.find(x => x.code === code);
    tag.textContent = d ? '· ' + (d.label || d.code) : '';
    tag.title = d ? `Time grid: ${d.name}` : '';
  }
  function reelTimeGrid(b, tf, item, slots = 0) {
    const scope = reelGridScope(item);
    return window.SwingPulseModules.gridGeometry.timeGrid(b, tf, { barTimes: reelBarTimes, slots, allWeek: scope === 'crypto', getDivision: code => {
      const d = reelGridDivision(code, scope);
      if (['Q', 'H', 'Y', 'M9'].includes(d.code) && chartPreferences.thirds(code, scope)) return { ...d, thirds: true };
      if (d.split) return { ...d, parted: chartPreferences.split(code, scope) };
      // Term fourths: Daily only (user, 2026-11-04).
      if (d.code === 'T' && code === 'D' && chartPreferences.fourths(code, scope)) return { ...d, fourths: true };
      return d;
    } });
  }


  // ── Volume strip (2026-11-08, user) ──────────────────────────────────────
  // Took the trend strip's place under the price (user: "remove the trend
  // line strip, then replace it with the volume at the bottom"). Daily and
  // Monthly only — each its own bars' volume; 1H ships none.
  //
  // One soft black bar per price bar, standing up from the floor of the band, and
  // ONE dashed black line across it at the instrument's average volume: a bar
  // that ends under the line traded less than average, one that pokes through
  // it traded more. No red, no green (user). Same colour token as the OHLC
  // bars, so it is black on the light chart and follows them in dark mode.
  //
  // The average is the mean of the REPORTED volume of the bars on screen
  // (zero bars are "not reported", indicators._reported_volume), so it is a
  // straight line, as asked, and moves when the window is panned or zoomed.
  // It is NOT the engine's 25-bar rolling average behind volume_spike_flag.
  //
  // Scale: the band's top is always REEL_VOL_CAP x the average, so the line
  // sits ~31% up on every chart. A bigger bar is NOT cut at the band's top
  // (user, 2026-11-08: a flat ceiling hid "if they've gone over"): it carries
  // on up over the price chart, at most REEL_VOL_OVER band heights. The
  // strip is drawn UNDER the bars, ribbon and drawings, so a tall bar sits
  // behind the candles rather than covering them.
  // The today's still-open daily bar is drawn as is, so it reads short
  // until its session closes.
  // Instruments whose Daily volume is a contract switch, not a market
  // (chart_feed.unreliable_volume_names -> index `novol`, 2026-11-08): the
  // metal and crop =F futures. Their strip stays empty on every timeframe,
  // like an instrument that reports no volume (user: "build it").
  let reelNoVolSrc = null, reelNoVol = new Set();
  function reelVolumeHidden(name) {
    const list = reel.index && reel.index.novol;
    if (list !== reelNoVolSrc) { reelNoVolSrc = list; reelNoVol = new Set(list || []); }
    return reelNoVol.has(name);
  }
  function reelVolumeStripSvg(b, L, xOf, bw, name) {
    if (!REEL_VOLUME_ON || !REEL_VOL_TFS.has(timeframe) || reelVolumeHidden(name)) return '';
    const n = b.c.length, v = b.v;
    if (!n || !v || L.stripY == null) return '';
    const vol = i => (Number.isFinite(+v[i]) && +v[i] > 0 ? +v[i] : null);
    let sum = 0, cnt = 0;
    for (let i = 0; i < n; i++) {
      const x = vol(i);
      if (x == null) continue;
      sum += x; cnt++;
    }
    if (!cnt) return '';                       // no reported volume (currencies, some indices)
    const avg = sum / cnt;
    const top = avg * REEL_VOL_CAP;
    const H = L.stripH, y1 = L.stripY + H;      // band floor
    const yOf = x => Math.max(L.py0, y1 - H * (1 + REEL_VOL_OVER), y1 - (x / top) * H);
    // Thin (user: "it shouldn't be thick"), capped at 1.8 units so a sparse
    // Monthly keeps separate hairlines. On a 520-bar Daily a slot is under one
    // phone pixel, so the bars blend: their TONE there is width x opacity, and
    // under ~45% of the slot it washes out to light grey, which the user
    // rejected. Zooming in brings the gaps back.
    const wid = Math.max(0.9, Math.min(bw * 0.45, 1.8));
    const seg = [];
    for (let i = 0; i < n; i++) {
      const x = vol(i);
      if (x == null) continue;
      seg.push('M', xOf(i).toFixed(1), ' ', y1.toFixed(1), 'V', yOf(x).toFixed(1));
    }
    const ya = yOf(avg).toFixed(1);
    return `<g class="reel-vol">`
      + `<path d="${seg.join('')}" fill="none" stroke="var(--reel-bar)" stroke-opacity="${REEL_VOL_BAR_OPACITY}" stroke-width="${wid}"/>`
      + `<line x1="${L.x0}" y1="${ya}" x2="${L.x1}" y2="${ya}" stroke="var(--reel-bar)" stroke-width="2.4" stroke-dasharray="12 8"/>`
      + `<text x="${L.W - 8}" y="${(+ya + 6).toFixed(1)}" text-anchor="end" class="reel-axis reel-vol-lbl">${fmtVol(avg)}</text>`
      + `</g>`;
  }

  // Display-only append: published completed arrays and signal indices stay
  // untouched. Repainting an already-expanded bundle must not append twice.
  // LIVE LAST CANDLE (user, 2026-11-23: "Price changes live", then "price
  // feed changes must happen on open chart" for 1H and Daily). While a chart
  // is on screen, each 30s live poll (chartPaintLive) redraws it with the bar
  // in progress following wlQuote's price, the header's: its close moves to
  // it, its high and low widen to take it, and its MA point(s) follow. Display
  // only: the published arrays, the signals and the alerts never see it.
  //   1H     the forming hour (chart_feed._attach_forming), while the price
  //          falls inside it: from its start to closes_at.
  //   Daily  today's bar, the last one in the bundle while it is still open
  //          (final once the next UTC day begins, drop_unfinished_daily's
  //          rule), for a price dated that UTC day.
  //   Monthly the forming month and Yearly the forming year (`live`,
  //          chart_feed.forming_feed via reelWithFeedForming, user 2026-11-26),
  //          for a price newer than the daily bar it was built from.
  // A price more than 25% from the candle's own close is not the same level
  // (a futures print against a cash index) and is not used.
  const LIVE_FORMING_BAND = 0.25;
  function reelLivePrice(name, c0, from, until) {
    const x = name && wlQuote(name), p = x && x.p, at = x && freshness.timestamp(x.t);
    if (!Number.isFinite(p) || p <= 0 || !Number.isFinite(c0) || c0 <= 0 || at == null) return null;
    if (from == null || at < from || (until != null && at >= until)) return null;
    return Math.abs(p / c0 - 1) > LIVE_FORMING_BAND ? null : p;
  }
  // EVERY PRICE SEEN SINCE THE RUN (user, 2026-12-28: how the bar updates with
  // live prices). A redraw starts from the published candle, so with the newest
  // price alone a spike that fell back lost its wick on the next poll. Each poll
  // is kept here: name -> Map(quote time ms -> the prices, in order); several
  // polls can share a time (Yahoo stamps the 5m bar), so each price is kept:
  // one off the level is left out alone, not the good ones beside it. Prints older than the run's
  // quote are dropped: the published candle has them, and a new run's bars
  // correct anything kept here. This page only, display only.
  const reelSeen = new Map();
  function reelSeenRun(name) {
    const q = quotesData && quotesData.q && quotesData.q[name];
    return (q && freshness.timestamp(q.t)) || 0;
  }
  function reelSeenAdd(names) {
    names.forEach(name => {
      const L = wlLive[name], run = reelSeenRun(name);
      if (!L || !(L.p > 0) || L.t * 1000 < run) return;
      const seen = reelSeen.get(name) || new Map(), at = L.t * 1000, e = seen.get(at) || [];
      if (e[e.length - 1] !== L.p) e.push(L.p);
      seen.set(at, e);
      for (const t of seen.keys()) if (t < run) seen.delete(t);
      reelSeen.set(name, seen);
    });
  }
  // The high, low and last price seen from `from` to `until`, or null.
  function reelSeenRange(name, c0, from, until) {
    const run = reelSeenRun(name), ok = v => Math.abs(v / c0 - 1) <= LIVE_FORMING_BAND;
    let out = null, last = -1;
    (reelSeen.get(name) || []).forEach((prices, t) => {
      if (t < run || t < from || (until != null && t >= until)) return;
      const good = prices.filter(ok);
      if (!good.length) return;
      const h = Math.max(...good), l = Math.min(...good), c = good[good.length - 1];
      out = out ? { h: Math.max(out.h, h), l: Math.min(out.l, l), c: out.c } : { h, l, c };
      if (t > last) { last = t; out.c = c; }
    });
    return out;
  }
  function reelLiveForming(bundle, name) {
    const f = bundle.forming, w = reelFormingWindow(f);
    const seen = w && reelSeenRange(name, f.c, w[0], w[1]);
    let p = w && reelLivePrice(name, f.c, w[0], w[1]);
    // The bar has closed and the next run has not landed: it keeps the last
    // price seen in it (`ended`: no longer live, the next bar can start).
    const q = wlQuote(name), ended = p == null && !!seen && w[1] != null && freshness.timestamp(q && q.t) >= w[1];
    if (ended) p = seen.c;
    if (p == null) return f;
    const c = bundle.c, n = c.length;
    const m = (bundle.p || []).map((per, i) => n >= per - 1
      ? (reelMaCloses(bundle, n - (per - 1)).reduce((a, v) => a + v, 0) + p) / per : (f.m || [])[i]);
    return { ...f, c: p, h: Math.max(f.h, p, seen ? seen.h : p), l: Math.min(f.l, p, seen ? seen.l : p), m, ended };
  }
  // Daily: today's bar is the bundle's last while it is still open.
  function reelLiveLastBar(src, name) {
    const n = src.t.length, from = n ? freshness.timestamp(src.t[n - 1]) : null;
    if (from == null || Date.now() >= from + 864e5) return null;
    const c0 = src.c[n - 1], p = reelLivePrice(name, c0, from, from + 864e5);
    if (p == null) return null;
    const seen = reelSeenRange(name, c0, from, from + 864e5) || { h: p, l: p };
    const hi = Math.max(src.h[n - 1], p, seen.h), lo = Math.min(src.l[n - 1], p, seen.l);
    if (p === c0 && hi === src.h[n - 1] && lo === src.l[n - 1]) return null;
    const out = { ...src, c: [...src.c], h: [...src.h], l: [...src.l] };
    out.c[n - 1] = p;
    out.h[n - 1] = hi;
    out.l[n - 1] = lo;
    // The ribbon's last sample is the last bar's: an N-bar mean moves by
    // the change in its newest close over N.
    out.m = (src.m || []).map((series, i) => {
      const per = (src.p || [])[i], s = [...series];
      if (per && s.length) s[s.length - 1] += (p - c0) / per;
      return s;
    });
    out._live = true;
    return out;
  }
  // 2H's forming bar follows the price since 2H took 1H's signals (user,
  // 2026-12-12: "keep the 2h active bar updated"), and still does as a chart
  // only (2026-12-16). 3H's too (user, 2026-12-16, asked: "Yes, follow live").
  // Named, not SIGNAL_TF: moving the signals must not stop a chart following.
  const LIVE_CHART_TFS = new Set(['1m', '2m', '5m', '10m', '15m', '1H', '2H', '3H', 'D', 'M', 'Y']);
  // Redraw the charts in view after a live price (chartPaintLive). Not one a
  // finger or the mouse is on: a pan or a drag is not cut short by a
  // repaint; it is redrawn on the next poll.
  function reelRepaintLiveForming(names) {
    if (!LIVE_CHART_TFS.has(timeframe)) return;
    const want = new Set(names);
    document.querySelectorAll('#chartReel .reel-chart, #chartFull.open .reel-chart').forEach(h => {
      const item = h._reelItem;
      if (!h._reelCtx || !item || !want.has(item.instrument_name)) return;
      if (h._reelBusy && h._reelBusy()) return;
      reelRepaint(h);
    });
  }

  // A repaint hands back the expanded copy (ctx.bundle); `_base` is the
  // published bundle it was made from. A candle that takes live prices is
  // redone from `_base` each time, with the newest price; anything else is
  // returned as it is, so a repaint never appends twice.
  function reelDisplayBundle(bundle, name, tf) {
    const pub = bundle._base || bundle, base = reelFillLiveBars(pub, name, tf);
    const liveForming = !!reelFormingWindow(base.forming), liveLast = !base.forming && LIVE_LAST_BAR_TFS.has(tf);
    if (bundle._base && base === pub && !liveForming && !liveLast) return bundle;
    if (liveLast) {
      // Daily: today's bar follows the price; once the UTC day has turned and
      // the data run has not yet added the new day, the new day's bar starts
      // from the live price (reelLiveNextBar).
      const out = reelLiveLastBar(base, name) || reelLiveNextBar(base, name, 864e5);
      return out ? { ...out, _base: base } : base;
    }
    let src = base, live = null;
    if (liveForming) {
      const f = reelLiveForming(src, name);
      if (f !== src.forming && !f.ended) live = true;
      src = { ...src, forming: f };
    }
    const f = src.forming, n = src.t.length;
    if (!f || !n || f.t <= src.t[n - 1] || !['o', 'h', 'l', 'c'].every(k => Number.isFinite(f[k]))) return bundle;
    let out = reelCopyForAppend(src, { _base: pub });
    for (const key of ['t', 'o', 'h', 'l', 'c']) out[key] = [...src[key], f[key]];
    out.mi = [...(src.mi || src.m[0].map((_, j) => Math.min(j * (src.ms || 1), n - 1))), n];
    out.m = src.m.map((series, i) => [...series, f.m?.[i] ?? series[series.length - 1]]);
    if (live) out._live = live;
    // 1H: the forming hour has closed and the next run has not published the
    // new one yet (user, 2026-11-27: "price is updating but charts not"; the
    // runs land about half an hour into the hour). The new hour starts from
    // the live price. Monthly/Yearly forming candles have `live` and are not
    // extended this way.
    else if (liveForming && !f.live) {
      const w = reelFormingWindow(f);
      const next = w && reelLiveNextBar(out, name, w[1] - w[0], w[1]);
      if (next) out = { ...next, _base: pub };
    }
    return out;
  }

  // LIVE BARS ON 15m (user, 2026-12-22: the chart must not wait for the hourly
  // run). The run lands about half an hour into the hour, and one forming bar
  // plus one bar from the live price cover 30 minutes, so a 15m chart would
  // stand still for most of the hour. While one is on screen the finished
  // 15-minute bars since the run come from the cron Worker's /bars (the
  // symbol /live prices, `y`) and are added after the published ones, their
  // MA points worked out as usual; the newest is the forming bar, which the
  // live price then moves. Display only: the published bundle is not changed
  // and the next run's bars replace these.
  // Level: /bars is the raw feed (a future, or a cash index where the chart is
  // Capital.com's), so it is moved by the median gap to the published closes
  // the two share, else by the quote's own basis `b`. A Capital.com index with
  // no shared bar, or a hole between the two, is left as published.
  const LIVE_BARS_TFS = { '1m': 6e4, '2m': 12e4, '5m': 3e5, '10m': 6e5, '15m': 9e5 };
  const liveBarsKey = (name, tf) => tf + '|' + name;
  // /live stamps Yahoo prices with the 5-minute bar they fall in, too coarse to
  // place one in a 1m or 2m bar: there only an exchange's price moves the open bar,
  // and the rest follow /hist.
  function liveOwnClock(b, name, tf) {
    if ((tf === '1m' || tf === '2m') && b.forming && !/:/.test(((quotesData && quotesData.q[name]) || {}).y || '')) delete b.forming.closes_at;
    return b;
  }
  const liveBars = new Map();      // tf|name -> { at, bars: [[unix s, o, h, l, c], ...] }
  const liveFilled = new WeakMap();   // published bundle -> { got, out }
  function reelFillLiveBars(pub, name, tf) {
    const len = LIVE_BARS_TFS[tf];
    if (!len || !name) return pub;
    liveBarsWant(name, tf);
    const got = liveBars.get(liveBarsKey(name, tf)), n = pub.t.length;
    if (!got || !got.bars.length || !n) return pub;
    const kept = liveFilled.get(pub);
    if (kept && kept.got === got) return kept.out;
    const out = liveOwnClock(reelWithLiveBars(pub, got.bars, len, quotesData && quotesData.q && quotesData.q[name] || {}), name, tf);
    liveFilled.set(pub, { got, out });
    return out;
  }
  function reelWithLiveBars(pub, bars, len, q) {
    const n = pub.t.length, lastT = freshness.timestamp(pub.t[n - 1]), c0 = pub.c[n - 1];
    const fresh = bars.filter(b => b[0] * 1000 > lastT);
    if (!fresh.length) return pub;
    const formT = pub.forming ? freshness.timestamp(pub.forming.t) : null;
    if (formT != null && fresh[fresh.length - 1][0] * 1000 < formT) return pub;
    const closeAt = new Map(bars.map(b => [b[0] * 1000, b[4]])), gaps = [];
    for (let i = n - 1; i >= 0 && i >= n - 120; i--) {
      const c = closeAt.get(freshness.timestamp(pub.t[i]));
      if (c != null) gaps.push(c - pub.c[i]);
    }
    let shift = q.b || 0;
    if (gaps.length >= 3) { gaps.sort((a, b) => a - b); shift = gaps[gaps.length >> 1]; }
    else if (q.oh) return pub;
    if (q.oh && fresh[0][0] * 1000 - lastT > len) return pub;
    if (Math.abs(shift) < Math.abs(c0) * 1e-5) shift = 0;
    if (fresh.some(b => !b.every(Number.isFinite)) || Math.abs((fresh[0][1] - shift) / c0 - 1) > LIVE_FORMING_BAND) return pub;
    const out = reelCopyForAppend(pub);
    for (const k of ['t', 'o', 'h', 'l', 'c']) out[k] = [...pub[k]];
    out.mi = [...(pub.mi || (pub.m[0] || []).map((_, j) => Math.min(j * (pub.ms || 1), n - 1)))];
    out.m = pub.m.map(series => [...series]);
    const maAt = (i, close) => {      // MA i with `close` as the next bar
      const per = (pub.p || [])[i], k = out.c.length, s = out.m[i];
      return per && k >= per - 1 ? (reelMaCloses(out, k - (per - 1)).reduce((a, x) => a + x, 0) + close) / per : s[s.length - 1];
    };
    fresh.forEach((b, j) => {
      const t = reelBarLabel(b[0] * 1000, false), [o, h, l, c] = b.slice(1).map(v => v - shift);
      const m = out.m.map((_, i) => maAt(i, c));
      if (j === fresh.length - 1) {
        out.forming = { t, closes_at: new Date(b[0] * 1000 + len).toISOString(), o, h, l, c, m };
        return;
      }
      out.mi.push(out.t.length);
      out.t.push(t); out.o.push(o); out.h.push(h); out.l.push(l); out.c.push(c);
      m.forEach((v, i) => out.m[i].push(v));
    });
    return out;
  }
  // Ask for a chart's bars, at most once a minute each; charts drawn together
  // go in one request. Failure keeps the published chart, and the next live
  // poll asks again.
  const LIVE_BARS_EVERY = 55000;
  const liveBarsAsked = new Map(), liveBarsQueue = new Set();
  let liveBarsT = 0;
  // 1m and 2m ask on every 30s poll: a minute's wait is a whole 1m bar.
  function liveBarsWant(name, tf) {
    const key = liveBarsKey(name, tf);
    const q = quotesData && quotesData.q && quotesData.q[name];
    if (!q || !q.y || document.hidden || Date.now() - (liveBarsAsked.get(key) || 0) < (tf === '1m' || tf === '2m' ? 25000 : LIVE_BARS_EVERY)) return;
    liveBarsAsked.set(key, Date.now());
    liveBarsQueue.add(key);
    if (!liveBarsT) liveBarsT = setTimeout(liveBarsFetch, 150);
  }
  async function liveBarsFetch() {
    const asked = [...liveBarsQueue].map(k => k.split(/\|(.*)/s)), names = asked.filter(([tf]) => !LIVE_ONLY_TFS.has(tf)).map(([, n]) => n);
    liveBarsT = 0; liveBarsQueue.clear();
    // 1m / 5m: only the bars since the last answer, joined to those kept.
    asked.filter(([tf]) => LIVE_ONLY_TFS.has(tf)).forEach(async ([tf, n]) => {
      try {
        const key = liveBarsKey(n, tf), had = liveBars.get(key);
        if (!had) return;
        const len = LIVE_BARS_TFS[tf] / 1000, from = had.bars[had.bars.length - 1][0] - 20 * len;
        const rows = await reelHistRows(n, tf, from);
        if (!rows || !rows.length) return;
        liveBars.set(key, { at: Date.now(), bars: [...had.bars.filter(b => b[0] < rows[0][0]), ...rows] });
        if (timeframe === tf) reelRepaintLiveForming([n]);
      } catch (_) { /* as it was until the next poll */ }
    });
    const symOf = n => ((quotesData && quotesData.q[n]) || {}).y;
    for (let i = 0; i < names.length; i += 20) {
      const part = names.slice(i, i + 20);
      try {
        // Crypto from its exchange, the rest (and what failed) from the Worker.
        const all = [...new Set(part.map(symOf).filter(Boolean))], direct = {};
        await Promise.all(all.map(async s => { const rows = await exchangeBars(s, '15m'); if (rows) direct[s] = rows; }));
        const take = got => {
          const at = Date.now(), news = part.filter(n => Array.isArray(got[symOf(n)]) && got[symOf(n)].length);
          news.forEach(n => liveBars.set(liveBarsKey(n, '15m'), { at, bars: got[symOf(n)] }));
          if (news.length) reelRepaintLiveForming(news);
        };
        take(direct);
        const syms = all.filter(s => !direct[s]);
        if (!syms.length) continue;
        const res = await fetch(WL_BARS_URL + '?s=' + syms.map(encodeURIComponent).join(','), { cache: 'no-store', signal: AbortSignal.timeout(12000) });
        if (!res.ok) continue;
        take(await res.json());
      } catch (_) { /* as published until the next poll */ }
    }
  }

  // A copy of a bundle that is about to get one more bar: without the caches
  // worked out from the source's bars (times, opening view, default window,
  // rolled MAs), which a plain { ...src } would carry over one bar short.
  // (Here, inside the stretch tests/chart_refresh_test.cjs runs.)
  function reelCopyForAppend(src, extra) {
    const out = { ...src, ...extra };
    for (const k of ['_bt', '_btT', '_sv', '_defBars', '_cma']) delete out[k];
    return out;
  }
  // Kept between reelDisplayBundle and the SVG builder: tests/chart_refresh_test.cjs
  // runs that stretch of this file on its own.
  // The time window a forming candle takes live prices in, or null.
  function reelFormingWindow(f) {
    if (!f) return null;
    if (f.live) return [freshness.timestamp(f.asof), freshness.timestamp(f.closes_at)];
    if (f.closes_at) return [freshness.timestamp(f.t), freshness.timestamp(f.closes_at)];
    return null;
  }
  const LIVE_LAST_BAR_TFS = new Set(['D']);

  // NEXT BAR FROM THE LIVE PRICE (2026-11-27). The bundle's newest bar has
  // closed (it started `len` ms before `start`) and the data run that adds the
  // next one has not landed. A live price inside the next period becomes that
  // period's bar: open at the last close, close at the price, high and low
  // widened by every price seen since (reelLiveSeen, this page only). The MA
  // points follow, as reelLiveForming's do. Display only, like the rest.
  // Only for a market that traded the same period a day earlier, so a
  // stock's after-close print never opens a bar the session does not have.
  const reelLiveSeen = new Map();
  function reelBarLabel(ms, daily) {
    const iso = new Date(ms).toISOString();
    return daily ? iso.slice(0, 10) : iso.slice(0, 10) + ' ' + iso.slice(11, 16);
  }
  function reelLiveNextBar(src, name, len, start) {
    const n = src.t.length;
    if (!n || !(len > 0)) return null;
    const daily = len >= 864e5;
    if (start == null) start = freshness.timestamp(src.t[n - 1]) + len;
    if (!Number.isFinite(start)) return null;
    const c0 = src.c[n - 1], p = reelLivePrice(name, c0, start, start + len);
    if (p == null) return null;
    const dayAgo = reelBarLabel(start - 864e5, daily);
    let traded = false;
    for (let i = n - 1; i >= Math.max(0, n - Math.max(40, Math.ceil(864e5 / len) + 4)) && !traded; i--) traded = src.t[i] === dayAgo;
    if (!traded) return null;
    const t = reelBarLabel(start, daily), key = name + '|' + t, seen = reelLiveSeen.get(key) || { h: c0, l: c0 };
    seen.h = Math.max(seen.h, p); seen.l = Math.min(seen.l, p);
    reelLiveSeen.set(key, seen);
    const out = reelCopyForAppend(src);
    for (const k of ['t', 'o', 'h', 'l', 'c']) out[k] = [...src[k]];
    out.t.push(t); out.o.push(c0); out.h.push(seen.h); out.l.push(seen.l); out.c.push(p);
    out.mi = [...(src.mi || src.m[0].map((_, j) => Math.min(j * (src.ms || 1), n - 1))), n];
    out.m = src.m.map((series, i) => {
      const per = (src.p || [])[i];
      const v = per && n >= per - 1 ? (reelMaCloses(src, n - (per - 1)).reduce((a, x) => a + x, 0) + p) / per : series[series.length - 1];
      return [...series, v];
    });
    out._live = true;
    return out;
  }

  // Closes from bar `from` on, as an MA averages them: a futures chart that
  // changed contract carries `rf`, each bar's factor onto the newest contract
  // (data_fetcher.on_daily_contract). Every other chart has none.
  function reelMaCloses(b, from) {
    const c = b.c.slice(from);
    return b.rf ? c.map((v, i) => v * (b.rf[from + i] || 1)) : c;
  }

  // Build the whole chart as one SVG string.
  function reelChartSvg(bundle, item, host) {
    bundle = reelDisplayBundle(bundle, item && item.instrument_name, timeframe);
    // The window is a fixed number of SLOTS. Panning forward past the newest bar
    // fills the tail of it with nothing rather than making the bars wider, so
    // bar width — the thing that makes a chart look zoomed — never changes.
    const _seeded  = reelViewSeedTime(item.instrument_name, bundle);
    const _winBars = reelWindowBars(bundle, item.instrument_name);
    const _pan     = reelPanOf(item.instrument_name, bundle);
    const _future  = Math.max(0, -_pan);
    // ...and the same the other way: scrolled back past the oldest bar, the
    // head of the window is empty slots (reelSlice `lead`).
    // Only for a chart the reader scrolled there (reel.back): an opening view
    // on a short history keeps its bars against the left edge as before.
    const _back    = reel.back.has(item.instrument_name) && reel.pan.has(item.instrument_name);
    const _lead    = _back ? Math.max(0, _pan + _winBars - bundle.c.length) : 0;
    const b  = reelSlice(bundle, Math.max(2, _winBars - _future - _lead), Math.max(0, _pan), _lead);
    const L  = reelLayout(host);
    if (host && host.closest('#chartFull')) try { channelsRoll(item.instrument_name, bundle); } catch (e) { reportFailure('replace old channels', e); }
    {
      const nm = item.instrument_name;
      if (_seeded) viewPricePending.add(nm);
      if (viewPricePending.has(nm)) {
        // A price window the reader set in the meantime wins over the saved one.
        if (reel.lockY.has(nm) || reelViewSeedPrice(nm, bundle, host, L, b)) viewPricePending.delete(nm);
      }
    }
    // Price scale. It fits the visible slice, EXCEPT while this card is being
    // panned: then it is pinned to the bounds captured when the drag began, so
    // scrolling back through history does not re-fit the axis under the reader.
    // Re-fitting is what made a sideways drag look like a zoom — the bars kept
    // their x and changed their y. Double-tap restores the fit.
    // An opening view has its own price rule (reelStockView); all but 1H fit
    // the overlay MAs and drawings too. Once the reader zooms or pans, the fit is the
    // bars' alone again.
    const _nm = item.instrument_name;
    const _sv = !reel.tzoom.has(_nm) && !reel.pan.has(_nm) ? reelStockView(bundle, _nm) : null;
    let _ovFit = _sv && _sv.fit !== 'centre'
      ? reelOverlayRange(_nm, reelBarTimes(b)[0], reelBarTimes(b)[b.c.length - 1] + OV_TF_MS.D, b) : null;
    if (_sv && _sv.fit === 'all') {
      const from = b._from || 0;
      const dr = reelDrawingRange(channelSeedsFor(_nm, b._bars || b), b._src || b, from,
        from + _winBars + reelRightPadBars(_winBars));
      if (dr) _ovFit = _ovFit ? { ..._ovFit, lo: Math.min(_ovFit.lo, dr.lo), hi: Math.max(_ovFit.hi, dr.hi) } : dr;
    }
    const sc = reelScale(b, L, reel.lockY.get(_nm)
      || null, _ovFit, _sv && _sv.fit);   // fitted to the bars on every timeframe (2026-09-30)
    if (!sc) return '<div class="reel-nodata">No price data</div>';

    const n  = b.c.length;
    // Leave a margin of empty bars between the last bar and the price axis,
    // the way a real chart does — price pinned to the scale is hard to read,
    // and the ribbon needs somewhere to run to.
    const bw = (L.x1 - L.x0) / (_winBars + reelRightPadBars(_winBars));
    const xOf = i => L.x0 + i * bw + bw / 2;

    // ── Price axis ──
    // LABELS ONLY since 2026-09-11. The horizontal gridlines that used to run
    // across the panel at the round numbers are gone at the user's request:
    // reelTicks re-picks its levels every time the price window changes, so
    // panning or zooming made lines appear and disappear under the price —
    // movement that reads as the chart doing something when nothing happened.
    // The numbers still sit in the gutter, which is where a level is read.
    const axisUnit = (host.clientWidth || 360) / L.W;
    const _want = modules.chartReadability.axisTarget((L.py1 - L.py0) * axisUnit, 24 * axisUnit);
    // Round levels are bold since 2026-11-07 (TradingView-style option 1):
    // 100 and 110 stand out from 105, so the scale reads at a glance.
    const _major = modules.chartReadability.majorStep(sc.lo, sc.hi, _want);
    const grid = modules.chartReadability.axisLabels(sc.lo, sc.hi, _want, reelFmtPrice, sc.y, axisUnit, b.c[n - 1]).map(v =>
      `<text x="${L.W - 8}" y="${(sc.y(v) + 6).toFixed(1)}" text-anchor="end" class="reel-axis reel-price-tick${modules.chartReadability.isMajor(v, _major) ? ' major' : ''}">${reelFmtPrice(v)}</text>`
    ).join('');

    // ── MA ribbon ──
    // Dotted, and each line coloured by its OWN slope: falling red, rising
    // neutral. That colouring is the trend read — a ribbon that has rolled
    // over goes red from the fast edge inward, and you see it without reading
    // a single label. Split into runs of constant direction so each run is one
    // polyline; the MAs are smooth, so there are only a handful of runs each.
    // Three lines since 2026-09-09: MA50, MA250, MA500.
    //
    // Points are sampled every b.ms bars (chart_feed decimates the ribbon);
    // b.mi carries the bar index of each sample so the x mapping stays exact.
    const nMa  = b.p.length;
    const mIdx = b.mi || b.m[0].map((_, j) => Math.min(j * (b.ms || 1), n - 1));

    // The three MAs the signal rules actually name — the fast edge (MA50, where
    // B2/S2 fire), mid-ribbon (MA250, B3/S3) and the anchor (MA500, B4/S4).
    // Since 2026-09-09 those three ARE the ribbon, so all three draw heavy.
    //
    // Picked by POSITION, not by the number: a 4H ribbon on a session-
    // normalised instrument has its periods scaled (see _h4_ma_periods), and a
    // short-history instrument has the tail of the ribbon truncated, so
    // `period === 250` is not a test that survives either case. Mid-ribbon is
    // whichever period sits closest to half the slowest one.
    const slowest = b.p[nMa - 1];
    let midIdx = 0, midGap = Infinity;
    for (let k = 0; k < nMa; k++) {
      const gap = Math.abs(b.p[k] - slowest / 2);
      if (gap < midGap) { midGap = gap; midIdx = k; }
    }

    let ribbon = '';
    for (let k = nMa - 1; k >= 0; k--) {          // slowest first, fast on top
      const series = b.m[k];
      const isAnchor = k === nMa - 1;
      const isKey    = isAnchor || k === 0 || k === midIdx;
      // Thick retains the original 7-unit native ribbon; two lighter choices
      // share its slope colours and dotted pattern on every device.
      // DOTTED, ALWAYS (user, 2026-11-07, after one release of solid lines:
      // "No the must not be solid"). Do not make these solid again.
      const wid = (isKey ? 7.0 : 2.4) * modules.chartReadability.nativeScale((tfOverlay.nativeW || {})[timeframe]);
      const dash = isKey ? `${wid * 0.46} ${wid * 1.7}` : `${wid * 0.6} ${wid * 2.4}`;

      let run = [], runDown = null;
      const flush = () => {
        if (run.length >= 2) {
          const col = runDown ? 'var(--sell)' : 'var(--reel-ma-up)';
          ribbon += `<polyline class="reel-native-ma" points="${run.join(' ')}" fill="none" stroke="${col}" stroke-width="${wid}" stroke-opacity="${isKey ? .95 : .8}" stroke-linecap="round" stroke-dasharray="${dash}"/>`;
        }
        run = [];
      };

      // Colour by direction over 10 bars, not point to point (2026-11-07,
      // see chartReadability.maFalling): the line is unchanged.
      const falling = modules.chartReadability.maFalling(series, mIdx, MA_SLOPE_BARS);
      let prev = null;
      for (let j = 0; j < series.length; j++) {
        const v = series[j];
        if (v == null) { flush(); prev = null; runDown = null; continue; }
        const pt = xOf(mIdx[j]).toFixed(1) + ',' + sc.y(v).toFixed(1);
        if (prev == null) { run = [pt]; prev = v; continue; }
        const down = falling[j] ?? v < prev;
        if (runDown === null) runDown = down;
        else if (down !== runDown) {
          // Direction flipped: close the run at this point, reopen from it so
          // the line has no gap where the colour changes.
          run.push(pt); flush(); run = [pt]; runDown = down;
          prev = v; continue;
        }
        run.push(pt);
        prev = v;
      }
      flush();
    }

    // ── Ribbon shade ── two bands, one polygon per unbroken stretch (user,
    // 2026-12-14). Trend = the MA50 against the MA500: green above, red below
    // (user, 2026-09-28: "red for down and green for up").
    //  1. Trend band, in the trend's colour: from the MA500 to the side of
    //     each bar that faces it ("the shade from the 50 to go touch price ...
    //     let it pass"). It used to stop at the MA50.
    //  2. Reaction band, in the OTHER colour: while price is on the wrong side
    //     of the MA50 (a pullback under it in an uptrend, a rally over it in a
    //     downtrend), from the bar's facing side to the MA50 ("those reactions
    //     they must give a shade of red between price and the [50]"). Once
    //     price is past the MA500 as well, only this band is drawn, so the two
    //     never overlap.
    // A bar that straddles a line pins its band to it (zero width): a band
    // never reaches across the bar it touches. Built per BAR: the feed
    // samples the MAs every b.ms bars, so they are interpolated between
    // samples. Colour and strength are CSS variables (no repaint); on/off is
    // geometry.
    const ribShadeSvg = (slowAt, fastAt) => {
      const segs = { up: [], dn: [] };
      // One band: its top and bottom points, run by run. A run ends ON the bar
      // where its colour changes and the next starts there, so it has no gap.
      const band = () => {
        let top = [], bot = [], col = null;
        const cut = () => { if (top.length >= 2) segs[col].push(top.join(' ') + ' ' + bot.slice().reverse().join(' ')); top = []; bot = []; col = null; };
        const add = (x, hi, lo, c) => {
          const pt = x + ',' + sc.y(hi).toFixed(1), pb = x + ',' + sc.y(lo).toFixed(1);
          if (col !== null && c !== col) { top.push(pt); bot.push(pb); cut(); }
          col = c; top.push(pt); bot.push(pb);
        };
        return { add, cut };
      };
      const trend = band(), react = band();
      for (let i = 0; i < n; i++) {
        const m = slowAt[i], f = fastAt[i], c = b.c[i];
        if (m == null || f == null || c == null) { trend.cut(); react.cut(); continue; }
        const hiP = b.h[i] ?? c, loP = b.l[i] ?? c, x = xOf(i).toFixed(1);
        const up = f >= m, tc = up ? 'up' : 'dn', rc = up ? 'dn' : 'up';
        // Trend band: price on the trend's side of the MA500.
        if (up ? c >= m : c <= m) {
          if (up) trend.add(x, Math.max(m, loP), m, tc);
          else trend.add(x, m, Math.min(m, hiP), tc);
        } else trend.cut();
        // Reaction band: price on the wrong side of the MA50.
        if (up ? c < f : c > f) {
          if (up) react.add(x, f, Math.min(f, hiP), rc);
          else react.add(x, Math.max(f, loP), f, rc);
        } else react.cut();
      }
      trend.cut(); react.cut();
      const poly = list => list.map(pts => `<polygon points="${pts}"/>`).join('');
      return !segs.up.length && !segs.dn.length ? '' : `<g class="reel-rib-g" style="opacity:var(--ov-${timeframe}-rib,0)">` +
        (segs.up.length ? `<g class="reel-rib up">${poly(segs.up)}</g>` : '') +
        (segs.dn.length ? `<g class="reel-rib dn">${poly(segs.dn)}</g>` : '') + '</g>';
    };
    // Each series at every bar: linear between its samples, null outside
    // them or across a gap.
    const atBars = series => {
      const out = new Array(n).fill(null);
      for (let j = 0; j < series.length; j++) {
        const v = series[j], i0 = mIdx[j];
        if (v == null) continue;
        out[i0] = v;
        const w = series[j + 1], i1 = mIdx[j + 1];
        if (w == null || i1 == null || i1 <= i0 + 1) continue;
        for (let i = i0 + 1; i < i1 && i < n; i++) out[i] = v + (w - v) * (i - i0) / (i1 - i0);
      }
      return out;
    };
    const ribOn = ribShade(timeframe).on;
    const ribFill = ribOn && nMa >= 2 ? ribShadeSvg(atBars(b.m[nMa - 1]), atBars(b.m[0])) : '';

    // ── OHLC bars ──
    // One neutral colour. Direction is the ribbon's job here, not the bars'.
    // Price has to stay findable against the ribbon, so the bars keep a
    // minimum weight even when 520 of them share the width.
    // ONE path, not three <line> elements per bar. Every bar shares a colour
    // and a stroke width, so there is nothing to gain from separate elements
    // and a great deal to lose: at 520 bars that was ~1,560 DOM nodes and
    // ~168 KB of markup, rebuilt from scratch on EVERY frame of a drag.
    // Measured on the live app: 14 ms median just to re-parse it, 35 ms at the
    // tail, against a 16.7 ms frame budget — so a drag could not hold 60fps on
    // a desktop, let alone a phone. That is the whole of the "not smooth".
    //
    // V and H (vertical/horizontal lineto) keep the path data short: a bar is
    // "M x yh V yl M x-t yo H x M x yc H x+t" and carries no attributes at all.
    // Minimums raised 2026-09-30 (user: "make sure that all bars are blacker"):
    // at 0.9 a dense window drew hairlines that a phone anti-aliases to grey.
    const tick = Math.max(1.6, Math.min(bw * 0.45, 4.5));
    const bwid = Math.max(1.5, Math.min(bw * 0.3, 2.4));
    const seg = [], segVol = [];
    const volMask = volBlueMask(b, item.instrument_name);
    for (let i = 0; i < n; i++) {
      const o = b.o[i], h = b.h[i], l = b.l[i], c = b.c[i];
      if (c == null) continue;
      const out = volMask && volMask[i] ? segVol : seg;   // blue on high volume
      const x = +xOf(i).toFixed(1);
      if (h != null && l != null && h !== l) {
        out.push('M', x, ' ', sc.y(h).toFixed(1), 'V', sc.y(l).toFixed(1));
      }
      if (o != null) {
        const yo = sc.y(o).toFixed(1);
        out.push('M', (x - tick).toFixed(1), ' ', yo, 'H', x);
      }
      const yc = sc.y(c).toFixed(1);
      out.push('M', x, ' ', yc, 'H', (x + tick).toFixed(1));
    }
    const bars = (seg.length
      ? `<path d="${seg.join('')}" fill="none" stroke="var(--reel-bar)" stroke-width="${bwid}"/>`
      : '') + (segVol.length
      ? `<path class="reel-bars-vol" d="${segVol.join('')}" fill="none" stroke="var(--reel-bar-vol)" stroke-width="${bwid}"/>`
      : '');

    // ── Last-signal marker ── REMOVED 2026-09-09.
    // The arrow and its code used to sit on the bar the signal fired on. The
    // card header already carries the signal chip, and on a chart zoomed in to
    // ten bars the marker covered the very price action it was pointing at.
    // Nothing here recomputes fires, so nothing is lost but the drawing.

    // ── Last price ──
    const last = b.c[n - 1];
    const lastY = sc.y(last);
    // Coloured by the last bar since 2026-11-07 (user picked the TradingView-
    // style option 1): green when it closed at or above the bar before, red
    // below. The amber tag said where price was; this also says which way it
    // went. Tag, its line and its text halo all read the same class.
    const lastDir = n > 1 && last < b.c[n - 2] ? 'dn' : 'up';
    const lastTag =
      // Heavier since 2026-09-15 ("make the price line more visible"): a 1-unit
      // 2/4 dash at 80% was a faint dotted thread on the white ground. The line
      // takes a DEEPER amber than the tag: the app's accent is chosen for a
      // black background and all but disappears as a thin stroke on white.
      // Thin again (user, same day: "don't make the price line bold") — kept
      // at full strength in the deeper amber, which is what makes it findable.
      // It is painted over the drawings, so it takes no touches (2026-11-02):
      // a channel end handle sitting on the current price was not grabbable
      // through it (CI, the day the fixture's close fell on the flat channel).
      // Dotted in the tag's colour since 2026-11-07 (was a 6/5 dash in amber).
      `<line x1="${L.x0}" y1="${lastY.toFixed(1)}" x2="${L.x1}" y2="${lastY.toFixed(1)}" class="reel-last-line ${lastDir}" stroke-width="1.6" stroke-dasharray="2 5" stroke-linecap="round" pointer-events="none"/>` +
      `<rect x="${L.x1 + 2}" y="${(lastY - 16).toFixed(1)}" width="${L.W - L.x1 - 4}" height="32" rx="4" class="reel-last-tag ${lastDir}"/>` +
      `<text x="${(L.W - 8).toFixed(1)}" y="${(lastY + 8).toFixed(1)}" class="reel-axis reel-axis-last ${lastDir}">${reelFmtPrice(last)}</text>`;

    // ── Live bar marker (user, 2026-11-27) ──
    // While the newest bar follows the live price (reelDisplayBundle's
    // `_live`) and is on screen: a pulse on its close (the solid dot in its
    // middle was removed 2026-11-29, user: "On the active bar remove the dot
    // and leave the pulse"). It does not show on a bar that is not moving, so
    // a frozen chart no longer looks live.
    // The time-left box under the price tag was removed the same day (user:
    // "This grey price can go").
    let liveMark = '';
    if (bundle._live && _pan <= 0 && lastY >= L.py0 && lastY <= L.py1) {
      const lx = xOf(n - 1).toFixed(1), ly = lastY.toFixed(1);
      liveMark = `<g class="reel-live-mark" pointer-events="none">`
        + `<circle cx="${lx}" cy="${ly}" r="20" class="reel-live-halo ${lastDir}"/></g>`;
    }

    // Clipped-ribbon tag — says which way the ribbon ran off and by how much,
    // so a capped scale never silently hides where the anchor is.
    let clipTag = '';
    if (sc.clipped) {
      const above = sc.maHi > sc.hi;
      const dist  = above ? (sc.maHi / last - 1) : (sc.maLo / last - 1);
      clipTag = `<text x="${L.x1 - 6}" y="${above ? L.py0 + 16 : L.py1 - 6}" class="reel-clip-tag" text-anchor="end">ribbon ${above ? '↑' : '↓'} ${Math.abs(dist * 100).toFixed(0)}%</text>`;
    }
    // Overlay MAs the capped opening fit left out: named at the edge they
    // ran off, with their level, so a hidden line is never silent.
    if (_ovFit && _ovFit.lines) {
      const off = d => _ovFit.lines.filter(l => d > 0 ? l.v > sc.hi : l.v < sc.lo)
        .map(l => `${l.tag} ${reelFmtPrice(l.v)}`).join(' · ');
      const up = off(1), dn = off(-1);
      if (up) clipTag += `<text x="${L.x0 + 6}" y="${L.py0 + 16}" class="reel-clip-tag reel-ov-off">${up} ↑ off-screen</text>`;
      if (dn) clipTag += `<text x="${L.x0 + 6}" y="${L.py1 - 6}" class="reel-clip-tag reel-ov-off">${dn} ↓ off-screen</text>`;
    }

    // ── Time lines + date labels ──
    // The boundary lines carry their own labels; the window's own first and
    // last dates stay as end-stops so the axis is never blank on a range that
    // happens to cross no boundary at all.
    // Daily keeps its own YEAR grid at every zoom (user, 2026-09-26: the week
    // lines a zoomed Daily switched to read as the 15m grid on the Daily chart).
    // To the window's right edge, so a chart zoomed far out keeps its lines,
    // labels and shading over the time ahead (2026-11-29).
    let tg = reelTimeGrid(b, timeframe, item, _winBars + reelRightPadBars(_winBars));
    // A grid too crowded to read (Yearly pinched far out: ten-year lines a few
    // units apart turned the panel into a grey hatch) keeps every 2nd, 4th,
    // ... line by its place in the series, so the same ones stay as it pans,
    // and its shading alternates over those. Its light extra lines go with it.
    {
      const div = tg.filter(t => !t.fixedOnly && t.ord != null);
      const gap = div.length > 1 ? Math.abs(xOf(div[1].fi) - xOf(div[0].fi)) : Infinity;
      const MIN_GRID_GAP = 16;
      // A day's or week's parts go when they would stand closer than this.
      const pl = tg.filter(t => t.partLine);
      if (pl.length > 1 && Math.abs(xOf(pl[1].fi) - xOf(pl[0].fi)) < 12) tg = tg.filter(t => !t.partLine);
      if (gap > 0 && gap < MIN_GRID_GAP) {
        let k = 2;
        while (gap * k < MIN_GRID_GAP) k *= 2;
        tg = tg.filter(t => t.fixedOnly ? !(t.third || t.fourth || t.partLine) : (t.ord == null || ((t.ord % k) + k) % k === 0))
          .map(t => (t.fixedOnly || t.ord == null) ? t : { ...t, par: ((Math.round(t.ord / k) % 2) + 2) % 2 });
      }
    }
    // Every boundary gets its LINE; labels are thinned so they cannot overlap.
    // On the slow timeframes a boundary is rare enough that this never fires,
    // but 10m crosses a session every ~39 bars, so zoomed out its labels would
    // print on top of one another — one unreadable smear where the dates should
    // be. The line is the navigation aid and is always drawn; the label is the
    // annotation and is dropped when there is no room for it. LABEL_MIN_GAP is
    // in viewBox units, where the panel is ~880 wide and a "8 Sep" at font-size
    // 16 measures ~70.
    const LABEL_MIN_GAP = 116;
    // Laptop / iPad: labels right up to the edges, and dates between the lines.
    const deskDates = !!host.closest('.desktop-chart');
    // Where the labels that SURVIVE the thinning actually land, and how wide
    // they are, so the end-stops below can get out of their way. Width is the
    // same estimate LABEL_MIN_GAP is built on — about 14 viewBox units per
    // character at the axis font size.
    const lblW = s => String(s).length * 14;
    const drawnLabels = [];
    // Which lines get a label: the BOLD ones (a month start on a week grid, an
    // administration year) claim their places first, then the ordinary lines
    // fill the gaps — otherwise "Mon 31" could take the room "Mon 7 Sep" needed.
    const keepLbl = new Set();
    {
      const placed = [];
      const pick = strong => tg.forEach((t, i) => {
        if (!t.label || !!(t.annual || t.quarter || t.admin || t.month) !== strong) return;
        const x = xOf(t.fi);
        if (x < L.x0 || x > L.x1) return;
        if (deskDates ? x - L.x0 < lblW(t.label) / 2 || L.x1 - x < lblW(t.label) / 2 :
          (x - L.x0) < (L.x1 - L.x0) * 0.1 || (L.x1 - x) < (L.x1 - L.x0) * 0.1) return;
        // Room by WIDTH, at least LABEL_MIN_GAP: a term label ("2013 · Obama II")
        // is three times a year's, and Monthly puts a term every ~35 units.
        const w = Math.max(LABEL_MIN_GAP, lblW(t.label) + 16);
        if (placed.some(([px, pw]) => Math.abs(px - x) < (w + pw) / 2)) return;
        placed.push([x, w]); keepLbl.add(i);
      });
      pick(true); pick(false);
    }
    // Lines and their date labels are kept apart: the Grid contrast slider
    // (--ov-<tf>-grid) fades the LINES only, so the dates stay readable.
    let gridLbls = '';
    const timeGrid = tg.map((t, ti) => {
      const x = xOf(t.fi);
      if (x < L.x0 || x > L.x1) return '';
      const near = !keepLbl.has(ti);
      const room = true;
      const cls  = t.admin ? 'reel-tgrid reel-tgrid-admin'
                 : t.annual ? 'reel-tgrid reel-tgrid-year'
                 : t.quarter ? 'reel-tgrid reel-tgrid-quarter'
                 : t.month ? 'reel-tgrid reel-tgrid-month'
                 : t.partLine ? 'reel-tgrid reel-tgrid-part'
                 : 'reel-tgrid';
      const label = (!near && room && !!t.label);
      let text = t.label;
      if (label) {
        drawnLabels.push([x, lblW(text)]);
      }
      if (label) gridLbls += `<text x="${x.toFixed(1)}" y="${L.dateY}" class="reel-axis reel-tgrid-lbl" text-anchor="middle">${text}</text>`;
      return `<line x1="${x.toFixed(1)}" y1="${L.gTop}" x2="${x.toFixed(1)}" y2="${L.gBot}" class="${cls}"/>`;
    }).join('');

    // Grid bands: shade line → next line, skip the next gap, shade the one after.
    // A line with an even parity OPENS a band; the whole-bundle grids (day, week,
    // half) number by position, which a pan cannot change. The gap before the
    // first line / after the last is filled when a band runs through the edge.
    let gridBands = '';
    {
      // "Swap" (user, 2026-09-27: "a choice in where the highlight should be")
      // moves the shading onto the gaps that were clear.
      const flip = gridFlip(timeframe, reelGridScope(item)) ? 1 : 0;
      const lines = tg.filter(t => !t.fixedOnly).map((t, i) => ({ x: xOf(t.fi), odd: (((t.par != null ? t.par : i) + flip) % 2) === 1 }))
        .filter(l => isFinite(l.x)).sort((a, b) => a.x - b.x);
      const band = (xa, xb) => {
        const a = Math.max(L.x0, xa), z = Math.min(L.x1, xb);
        if (z > a) gridBands += `<rect x="${a.toFixed(1)}" y="${L.gTop}" width="${(z - a).toFixed(1)}" height="${L.gBot - L.gTop}"/>`;
      };
      if (lines.length && lines[0].odd) band(L.x0, lines[0].x);
      lines.forEach((l, i) => { if (!l.odd) band(l.x, i + 1 < lines.length ? lines[i + 1].x : L.x1); });
    }

    // Once the calendar lines are labelled they ARE the axis, so the window's
    // own first/last dates are dropped — they sat on top of the year labels the
    // moment you panned, because the last bar is no longer at the right edge.
    // They come back only on a range that crosses no boundary at all, so the
    // axis is never left blank.
    //
    // "Enough labels" is TWO, not one (2026-09-14). A single label cannot collide
    // with the end-stops the way a panned row of year labels does — it is
    // nowhere near the edges, which is precisely why the `near` rule let it
    // through — so letting one label replace the whole axis left charts whose
    // only date was "Sep". It still earns its keep on the day grid: a 10m window
    // that crosses exactly one midnight keeps its end-stop times as well as the
    // day line.
    const gridLabelCount = (gridLbls.match(/reel-tgrid-lbl/g) || []).length;
    const hasGridLabels = gridLabelCount >= 2;
    // An end-stop that the ONE surviving grid label would print on top of is
    // dropped — the calendar line is the better reference, and two dates in the
    // same centimetre of axis are worse than one. The `near` rule above only
    // suppresses a label inside the outer tenth of the panel, which is not far
    // enough for a ten-character end-stop: it was exposed by 4H, where 520
    // four-hour bars is about ONE calendar quarter on a 24h instrument, so the
    // window usually carries exactly one quarter line and it can land anywhere —
    // BTCUSD read "2026-06-1Q3 2026" at the left edge.
    const clearOfGrid = (x, w, anchor) => {
      const lo = anchor === 'start' ? x : x - w;
      const hi = anchor === 'start' ? x + w : x;
      return !drawnLabels.some(([gx, gw]) => gx + gw / 2 > lo && gx - gw / 2 < hi);
    };
    // LAST BAR FIRST, then the window's start — the order decides which one
    // survives when the two collide, and they do: panning forward moves the last
    // bar off the right edge and into the middle of the panel, so on a window
    // with one grid label both end-stops end up in the same centimetre of axis
    // ("2026-08-05" printed through "2026-09-09"). The last bar's date is the one
    // worth keeping — it is where the data ends, and the blank space to its right
    // is the thing being read — so it is placed first and the start is dropped.
    // Each one placed joins drawnLabels, so the test is the same one the grid
    // labels get rather than a second rule about the same pixels.
    const dates = hasGridLabels ? '' :
      [n - 1, 0].filter((v, i, a) => a.indexOf(v) === i && v >= 0).map(i => {
        const anchor = i === 0 ? 'start' : 'end';
        const x = i === 0 ? L.x0 : xOf(i);
        const text = reelEndStopLabel(b.t[i]);
        const w = lblW(text);
        if (!clearOfGrid(x, w, anchor)) return '';
        drawnLabels.push([anchor === 'start' ? x + w / 2 : x - w / 2, w]);
        return `<text x="${x.toFixed(1)}" y="${L.dateY}" class="reel-axis" text-anchor="${anchor}">${text}</text>`;
      }).join('');

    // The dates between the grid lines (gridGeometry.innerDates), same row and
    // size: the finest step with room for every label. One that would touch a
    // line's own label is left out.
    if (deskDates && tg.length) {
      const gap = 22, mains = tg.filter(t => t.label && !t.partLine).map(t => t.fi);
      const sets = modules.gridGeometry.innerDates(b, timeframe, { barTimes: reelBarTimes, lines: tg.filter(t => !t.fixedOnly),
        getDivision: tf => reelGridDivision(tf, reelGridScope(item)), span: [(L.x0 - xOf(0)) / bw, (L.x1 - xOf(0)) / bw] });
      const set = sets.find(s => s.length && (s.length < 2
        || Math.abs(xOf(s[1].fi) - xOf(s[0].fi)) >= Math.max(...s.slice(0, 40).map(d => lblW(d.label))) + gap));
      (set || []).forEach(d => {
        const x = xOf(d.fi), w = lblW(d.label);
        if (x - w / 2 < L.x0 || x + w / 2 > L.x1 || mains.some(m => Math.abs(m - d.fi) * bw < 1)) return;
        if (!clearOfGrid(x - w / 2 - gap / 2, w + gap, 'start')) return;
        gridLbls += `<text x="${x.toFixed(1)}" y="${L.dateY}" class="reel-axis reel-tgrid-sub" text-anchor="middle">${d.label}</text>`;
      });
    }

    // ── Trend channel, if one is saved for this instrument ──
    const name    = item.instrument_name;
    // Builds this chart's two default channels the first time it is painted, if
    // it has none of its own. Read-only — nothing is stored until an edit.
    channelSeedsFor(name, b._bars || b);
    const _editing = reel.editing === name;
    const _ovTf = ovOtherTf();
    const _ovB  = _ovTf && reelCachedBundle(name, _ovTf);
    const _htf  = ovHtfView(name, timeframe === 'D' ? (b._src || b) : _ovB, b);
    const _ovOn = !!_htf && ovAny();
    // With the overlay on, this timeframe's drawings take its own contrast too —
    // except while they are being edited, when they must be seen.
    const _hideOwn = _ovOn && !_editing && ovLayer(timeframe).draw === 0;
    const _drawn = _hideOwn ? { svg: '', under: '' } : reelChannelsSvg(channelsFor(name), b, L, sc, bw,
                                    _editing, activeIdx(name), name);
    let channel = _drawn.svg, channelUnder = _drawn.under;
    const ov = _ovOn ? reelOverlaySvg(ovHtfOn('D') ? _ovB : null, _htf, b, L, sc, bw) : null;
    if (ov) {
      clipTag += ovEdgeSvg(ov, L, channelUnder + channel + channelWidthsSvg(name, b, L));
      ribbon = `<g ${ovLayerStyle(timeframe, 'ma')}>${ribbon}</g>`;
      if (channel && !_editing) channel = `<g ${ovLayerStyle(timeframe, 'draw')}>${channel}</g>`;
      if (channelUnder && !_editing) channelUnder = `<g ${ovLayerStyle(timeframe, 'draw')}>${channelUnder}</g>`;
    }
    const barsOut = ov ? `<g ${ovLayerStyle(timeframe, 'bars')}>${bars}</g>` : bars;
    // PRICE ZERO (user, 2026-09-30: "a dashed bold line at 0 on all time
    // frames that is unmovable"): part of the chart, not a drawing — no handle,
    // no hit target, never stored. Only on screen when the scale reaches 0.
    const y0 = sc.y(0);
    const zeroLine = (y0 >= L.gTop && y0 <= L.gBot)
      ? `<line x1="${L.x0}" y1="${y0.toFixed(1)}" x2="${L.x1}" y2="${y0.toFixed(1)}" class="reel-zero"/>`
        + `<text x="${(L.x1 - 6).toFixed(1)}" y="${(y0 - 8).toFixed(1)}" class="reel-zero-lbl" text-anchor="end">0</text>` : '';

    // The pointer handlers need the exact geometry that was DRAWN, not a
    // recomputation that might drift from it, so it is stashed on the host.
    // plotPx is read HERE, while layout is already clean: reading it later in a
    // tap handler forced a reflow of the whole ~800-card reel (Save felt slow).
    // `win` / `pan` are the window and offset this paint used, so a gesture can
    // start from exactly what is on screen (reelSyncGestureState).
    const sgHits = [], sgm = sgSvg(b, bundle, sc, xOf, axisUnit, L.x1, sgHits);
    host._reelCtx = { L, sc, bw, b, name, bundle, plotPx: plotPixelHeight(host, L), win: _winBars, pan: _pan, back: _lead > 0, sg: sgHits };
    updateChartFreshness(host, bundle, name);
    reelSyncGridTag(host, tg);

    // Park the tool bar just above the volume strip and the date row.
    //
    // The bar has to be a SIBLING of the chart — the chart's innerHTML is
    // replaced on every repaint, so a child would be destroyed — which means
    // its `bottom` is measured against the CARD, footer and all. No CSS
    // constant can express "clear of the dates" for both a phone card and a
    // wide desktop one, because the reserve below the plot is a fixed number of
    // viewBox units and the viewBox height tracks the box's own aspect. The
    // layout already knows where that reserve starts (L.stripY), and one
    // viewBox unit is clientWidth/1000 CSS px, so measure it here instead.
    const _tb = host.parentElement && host.parentElement.querySelector('.reel-toolbar');
    if (_tb) {
      const unit    = (host.clientWidth || 360) / L.W;
      const hostR   = host.getBoundingClientRect();
      const baseR   = (_tb.offsetParent || host.parentElement).getBoundingClientRect();
      const stripTop = hostR.top + L.stripY * unit;      // top of the volume strip
      _tb.style.bottom = Math.max(0, Math.round(baseR.bottom - stripTop + 4)) + 'px';
    }

    // Grab strip over the price scale. Drag it up and the price window narrows,
    // so the same bars are drawn over the same height with less price in
    // between — the candles stretch. Drag down and it widens, and they pinch.
    //
    // It is a real DOM element rather than a <rect> in the SVG for one reason:
    // `touch-action` is what stops a vertical drag here from being claimed by
    // the reel's own scrolling, and applying it to an SVG child is not reliably
    // honoured on iOS Safari — which is the one browser this has to work in.
    // Width is derived from the layout that DREW the axis, so the strip cannot
    // drift away from the numbers it is sitting on.
    const gripPct = (((L.W - L.x1) / L.W) * 100).toFixed(2);

    // And the matching strip over the DATE row. Drag it right and the window
    // holds fewer bars, so each one gets wider; drag it left and more of
    // history is squeezed in. Same rule as the price scale — pull in the
    // direction the axis grows (up, right) and you zoom in.
    //
    // Height comes from the layout too (everything below py1 is the date row
    // and its padding). That is only ~13 CSS px on a phone-sized card, far
    // under a thumb, so the CSS floors it at a real touch target and lets it
    // reach up into the bottom of the plot. It stops short of the price gutter
    // so the two strips never fight over the corner.
    // Under a see-through footer (full screen) the strip stops at the
    // footer's top edge, so the footer's buttons never swallow the drag.
    const tgripBot = L.H - L.dateY - 8;
    const tgripPct = (((L.H - tgripBot - L.py1) / L.H) * 100).toFixed(2);
    const tgripOff = tgripBot > 0 ? `;bottom:${((tgripBot / L.H) * 100).toFixed(2)}%` : '';

    const strip = reelVolumeStripSvg(b, L, xOf, bw, name);

    // Price, ribbon and drawings are clipped to the plot. A channel or trend
    // line is drawn edge to edge at its own slope, so a steep one used to run
    // straight down through the volume strip and the date labels — on screen and
    // in the shared picture. The id is keyed by geometry, so two charts of the
    // same size sharing one id resolve to identical rectangles.
    const plotClipId = `reelPlot-${L.x1}-${Math.round(L.py1)}-${Math.round(L.clipBot)}`;

    return `<svg class="reel-svg${L.overlaid ? ' is-overlaid' : ''}" style="${reelDotVars(L)}" data-grid-weight="${modules.chartReadability.level((tfOverlay.gridW || {})[timeframe])}" viewBox="0 0 ${L.W} ${L.H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Price chart with moving-average ribbon">
      <defs><clipPath id="${plotClipId}"><rect x="0" y="${L.clipTop}" width="${L.x1}" height="${L.clipBot - L.clipTop}"/></clipPath></defs>
      <g class="reel-band-g" style="fill:var(--ov-${timeframe}-band-color,#3b82f6);opacity:var(--ov-${timeframe}-band,0)">${gridBands}</g>${grid}<g class="reel-tgrid-g" ${ovLayerStyle(timeframe, 'grid')}>${timeGrid}</g>${gridLbls}${strip}<g clip-path="url(#${plotClipId})">${trendMarksSvg(name, b, L, xOf)}${channelUnder}${ribFill}${ov ? ov.under : ''}${ribbon}${barsOut}${zeroLine}${ov ? ov.draw : ''}${channel}${sgm}</g>${_hideOwn ? '' : channelWidthsSvg(name, b, L) + posAxisTagsSvg(name, L, sc) + hlineAxisTagsSvg(name, L, sc, last)}${lastTag}${liveMark}${clipTag}${dates}
    </svg>${posHiddenTagHtml(name, L)}${reelPressModeBtnHtml(L)}<div class="reel-ygrip" data-ygrip="1" style="width:${gripPct}%" aria-hidden="true"></div>` +
      `<div class="reel-tgrip" data-tgrip="1" style="height:${tgripPct}%;right:${gripPct}%${tgripOff}" aria-hidden="true"></div>`;
  }

  // ── Timeframe switch ON the chart (2026-09-15) ────────────────────────
  // The pill in each chart's footer opens a menu of every chart timeframe, and
  // picking one redraws THAT instrument — on the card, or in full screen, which
  // stays open. The header toggle already kept the reel's place, but it is off
  // screen behind the full-screen view, so there was no way to flick one chart
  // from 10m to Weekly without closing it and finding it again.
  // ── Grid menu (2026-09-27) ── a Grid button in every chart header: line
  // strength, and shading of every other gap between grid lines, as big
  // one-tap choices. Applies to all timeframes.
  const GRID_ICON = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="2"/><rect x="3" y="3" width="6" height="18" fill="currentColor" opacity=".35" stroke="none"/><rect x="15" y="3" width="6" height="18" fill="currentColor" opacity=".35" stroke="none"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/></svg>`;
  // Lit while anything in the Grid menu is set on this timeframe, the Chart
  // range included, so a zoom always has a visible cause.
  function gridBtnOn(name) { return !!gridBand() || ribShade(timeframe).on || !!reelRange(); }
  function gridBtnHtml(name) {
    return `<button class="reel-share-btn reel-grid-btn${gridBtnOn(name) ? ' on' : ''}" data-act="grid-menu" data-name="${escText(name)}" aria-haspopup="menu" aria-label="Grid lines and shading" title="Grid">${GRID_ICON}</button>`;
  }
  function reelGridMenuHtml(name) {
    const g = gridShade(timeframe), on = g.on, lvl = g.lvl, bc = g.color;
    const scope = name ? reelGridScope(instrumentByName(name)) : 'other';
    // The switch first; strength and colour appear only once it is on (user,
    // 2026-09-27: "a matter of on and off, then adjust if on").
    // Quarter thirds (user, 2026-11-02): an on/off switch under the Q grid,
    // under 9M, H and Y (2026-12-16: "divide 9 months into 3 ... 3 months
    // each"; "divide the half time grid into 3 ... 2 months" each; "the
    // yearly time grid ... 4, 8, 12").
    const thirdsOn = chartPreferences.thirds(timeframe, scope);
    const THIRDS_TEXT = { Q: 'Split each quarter into 3<em>two light lines per quarter</em>',
      H: 'Split each half-year into 3<em>light lines at months 2 and 4</em>',
      Y: 'Split each year into 3<em>light lines at months 4 and 8</em>',
      M9: 'Split each 9 months into 3<em>light lines at months 3 and 6</em>' };
    const thirdsText = THIRDS_TEXT[reelGridDivision(timeframe, scope).code];
    const thirds = !thirdsText ? ''
      : `<button class="reel-tool reel-grid-switch${thirdsOn ? ' on' : ''}" data-act="time-grid-thirds" data-grid-scope="${scope}" role="menuitemcheckbox" aria-checked="${thirdsOn}">
        <span>${thirdsText}</span><i class="reel-ov-knob" aria-hidden="true"></i></button>`;
    // Term fourths (user, 2026-11-04, "Each term into 4"): under the T grid,
    // on Daily only.
    const fourthsOn = chartPreferences.fourths(timeframe, scope);
    const fourths = timeframe !== 'D' || reelGridDivision(timeframe, scope).code !== 'T' ? ''
      : `<button class="reel-tool reel-grid-switch${fourthsOn ? ' on' : ''}" data-act="time-grid-fourths" data-grid-scope="${scope}" role="menuitemcheckbox" aria-checked="${fourthsOn}">
        <span>Split each term into 4<em>three light lines per term, one a year</em></span><i class="reel-ov-knob" aria-hidden="true"></i></button>`;
    // Day into 4, week into 5, month into 4 (user, 2026-12-22): on unless switched off.
    const div = reelGridDivision(timeframe, scope), partedOn = chartPreferences.split(timeframe, scope);
    const parted = !div.split ? ''
      : `<button class="reel-tool reel-grid-switch${partedOn ? ' on' : ''}" data-act="time-grid-split" data-grid-scope="${scope}" role="menuitemcheckbox" aria-checked="${partedOn}">
        <span>Split each ${div.name.toLowerCase()} into ${div.split}<em>${div.split - 1} light lines, equal parts</em></span><i class="reel-ov-knob" aria-hidden="true"></i></button>`;
    let h = `${reelTimeGridSwitch(name)}
      ${thirds}${fourths}${parted}
      ${reelRangeSwitch()}
      <div class="reel-grid-sep"></div>
      <button class="reel-tool reel-grid-switch${on ? ' on' : ''}" data-act="grid-set" data-part="on" role="menuitemcheckbox" aria-checked="${on}">
        <span>Shade every other gap<em>${TF_BY_CODE[timeframe].label} chart</em></span><i class="reel-ov-knob" aria-hidden="true"></i></button>`;
    if (on) {
      h += `<div class="reel-grid-row">${GRID_BAND_STEPS.map(([v, lbl]) =>
          `<button class="reel-tool reel-grid-opt${v === lvl ? ' on' : ''}" data-act="grid-set" data-part="band" data-v="${v}">${lbl}</button>`).join('')}</div>
        <div class="reel-grid-row reel-grid-cols">${OV_BAND_COLORS.map(c =>
          `<button class="reel-tool reel-swatch${c === bc ? ' on' : ''}" data-act="grid-set" data-part="color" data-color="${c}" aria-label="Shading colour" style="--sw:${c}"><i></i></button>`).join('')}</div>
        <button class="reel-tool reel-grid-opt reel-grid-swap" data-act="grid-set" data-part="flip">⇄ Swap shaded gaps · ${GRID_SCOPE_LABELS[scope]}</button>`;
    }
    const r = ribShade(timeframe);
    h += `<div class="reel-grid-sep"></div>
      <button class="reel-tool reel-grid-switch${r.on ? ' on' : ''}" data-act="rib-set" data-part="on" role="menuitemcheckbox" aria-checked="${r.on}">
        <span>Shade from the MA500 to price<em>green up · red down · a pullback past the 50 in the other colour</em></span><i class="reel-ov-knob" aria-hidden="true"></i></button>`;
    if (r.on) {
      h += `<div class="reel-grid-row">${GRID_BAND_STEPS.map(([v, lbl]) =>
          `<button class="reel-tool reel-grid-opt${v === r.lvl ? ' on' : ''}" data-act="rib-set" data-part="band" data-v="${v}">${lbl}</button>`).join('')}</div>`;
    }
    if (VOL_BLUE_TFS.has(timeframe)) {
      const vb = volBlue();
      h += `<div class="reel-grid-sep"></div>
      <button class="reel-tool reel-grid-switch${vb ? ' on' : ''}" data-act="volblue-set" data-part="on" role="menuitemcheckbox" aria-checked="${!!vb}">
        <span>Blue bars on high volume<em>Daily and Monthly · vs each bar's last 25</em></span><i class="reel-ov-knob" aria-hidden="true"></i></button>`;
      if (vb) h += `<div class="reel-grid-row">${VOL_BLUE_STEPS.map(([v, lbl]) =>
          `<button class="reel-tool reel-grid-opt${v === vb ? ' on' : ''}" data-act="volblue-set" data-part="lvl" data-v="${v}">${lbl}</button>`).join('')}</div>`;
    }
    if (SG_TFS.has(timeframe)) {
      const so = sgOn();
      h += `<div class="reel-grid-sep"></div>
      <button class="reel-tool reel-grid-switch${so ? ' on' : ''}" data-act="sg-set" role="menuitemcheckbox" aria-checked="${so}">
        <span>Signal labels<em>B1–B5 / S1–S5 · the active one ringed green, coming ones in grey · ${escText(TF_BY_CODE[timeframe].label)} and the other signal timeframe</em></span><i class="reel-ov-knob" aria-hidden="true"></i></button>`;
      const wo = swOn();
      h += `<button class="reel-tool reel-grid-switch${wo ? ' on' : ''}" data-act="sw-set" role="menuitemcheckbox" aria-checked="${wo}">
        <span>Swings<em>The trend's tops and bottoms: Top (1st), Bottom (2nd) …</em></span><i class="reel-ov-knob" aria-hidden="true"></i></button>`;
    }
    // Its own close button (user, 2026-12-25: "I don't have the close button there").
    h = `<div class="reel-grid-hd"><b>Chart options</b><button type="button" class="reel-grid-x" data-act="grid-close" aria-label="Close chart options">✕</button></div>` + h;
    return h + `<div class="reel-grid-note">${TF_BY_CODE[timeframe].label} only — each timeframe keeps its own; the swap is kept per market</div>`;
  }
  function reelGridMenuClose() {
    document.querySelectorAll('.reel-grid-menu').forEach(m => m.remove());
    document.querySelectorAll('.reel-grid-btn').forEach(b => b.classList.toggle('on', gridBtnOn(b.dataset.name)));
  }
  function reelGridMenuToggle(btn) {
    const open = document.querySelector('.reel-grid-menu');
    const same = open && open._btn === btn;
    reelGridMenuClose();
    if (same) return;
    // Pinned to the SCREEN under the button (position: fixed). Hung off the
    // header it opened below the bottom edge in full screen — the button looked
    // dead (2026-09-27).
    const menu = document.createElement('div');
    menu.className = 'reel-grid-menu';
    menu.setAttribute('role', 'menu');
    menu._btn = btn;
    menu._name = btn.dataset.name;
    menu.innerHTML = reelGridMenuHtml(menu._name);
    // Inside the card / full-screen view so its clicks reach the same handler.
    (btn.closest('.reel-card') || document.body).appendChild(menu);
    reelGridMenuPlace(menu);
  }
  function reelGridMenuPlace(menu) {
    const r = menu._btn && menu._btn.getBoundingClientRect();
    if (!r) return;
    menu.style.maxHeight = '';
    const w = menu.offsetWidth, h = menu.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w));
    // The phone's tab bar is drawn over the menu, so the room ends at its top.
    const nav = document.getElementById('bottomNav'), nr = nav ? nav.getBoundingClientRect() : null;
    const floor = nr && nr.height && nr.top > innerHeight / 2 ? Math.min(innerHeight, nr.top) : innerHeight;
    let top = r.bottom + 8;
    if (top + h > floor - 8) {
      // Too tall for the room under the button: above it if it fits there,
      // else it stays under the button and scrolls. It used to slide up over
      // its own button, which then could not be tapped to close it.
      const room = floor - 8 - top;
      if (r.top - h - 8 >= 8) top = r.top - h - 8;
      else if (room >= 200) menu.style.maxHeight = room + 'px';
      else top = Math.max(8, r.top - h - 8);
    }
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    // The menu hangs off the card, and a card that makes `fixed` relative to
    // itself (a transform or containment) moved it down by the card's own
    // offset: on a phone the Grid menu opened ~160px low and its last rows,
    // the volume and fund-move switches, were off the screen (2026-11-22).
    // Measure where it landed and take the difference back out.
    const got = menu.getBoundingClientRect();
    if (Math.abs(got.top - top) > 0.5) menu.style.top = (2 * top - got.top) + 'px';
    if (Math.abs(got.left - left) > 0.5) menu.style.left = (2 * left - got.left) + 'px';
  }
  // A scroll moves the button away from a fixed menu — close it.
  window.addEventListener('scroll', () => { if (document.querySelector('.reel-grid-menu')) reelGridMenuClose(); }, { passive: true });
  document.addEventListener('click', e => {
    if (!document.querySelector('.reel-grid-menu')) return;
    if (e.target.closest('.reel-grid-menu, .reel-grid-btn') && !e.target.closest('.reel-grid-x')) return;
    reelGridMenuClose();
  }, true);

  function reelTfMenuClose() {
    document.querySelectorAll('.reel-tf-menu').forEach(m => m.remove());
    document.querySelectorAll('.reel-tf-tag[aria-expanded="true"]')
      .forEach(b => b.setAttribute('aria-expanded', 'false'));
  }

  // 1m, 5m and 15m under one button (user, 2026-12-28: "let me have 1 minute,
  // 5 minute and 15 under one thing", "if I tap on it, it drops down and I can
  // select instead of adding them side by side"): a list over the menu, which
  // keeps its size. The button names the one in use. ‹ › still step through all.
  function reelTfRowHtml(name) {
    const opt = code => {
      const on = code === timeframe;
      return `<button class="reel-tf-opt${on ? ' on' : ''}" role="menuitemradio" aria-checked="${on}" data-act="tf-set" data-tf="${code}" data-name="${escText(name)}">${escText(TF_BY_CODE[code].label)}</button>`;
    };
    const all = tabTfs('charts'), mins = all.filter(code => /^\d+m$/.test(code)), on = mins.includes(timeframe);
    if (mins.length < 2) return all.map(opt).join('');
    return `<div class="reel-tf-drop"><button class="reel-tf-opt reel-tf-mins${on ? ' on' : ''}" role="menuitem" aria-haspopup="menu" aria-expanded="false" aria-label="Minute charts" data-act="tf-mins" data-name="${escText(name)}">${on ? escText(tfMeta().label) : 'Min'} <span aria-hidden="true">▾</span></button>`
      + `<div class="reel-tf-sub" role="menu" aria-label="Minute charts" hidden>${mins.map(opt).join('')}</div></div>`
      + all.filter(code => !mins.includes(code)).map(opt).join('');
  }
  function reelTfMenuToggle(tag) {
    viewCopyHide();
    const foot = tag.closest('.reel-foot');
    const open = foot && foot.querySelector('.reel-tf-menu');
    reelTfMenuClose();
    if (!foot || open) return;
    const name = tag.dataset.name;
    const menu = document.createElement('div');
    menu.className = 'reel-tf-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = `<div class="reel-grid-hd"><b>Timeframe</b><button type="button" class="reel-grid-x reel-tf-x" aria-label="Close timeframe menu">✕</button></div>`
      + `<div class="reel-tf-row">${reelTfRowHtml(name)}</div><div class="reel-ov-panel">${reelOvMenuHtml()}</div>`;
    // Sliders move the layer's opacity live (CSS variables, no repaint); the
    // release saves, and repaints only when a drawings layer crosses 0 — at 0
    // this chart's own drawings leave the SVG so they cannot catch a tap.
    menu.addEventListener('input', e => {
      const r = e.target.closest('input[data-ov-tf]');
      if (!r) return;
      ovLayer(r.dataset.ovTf)[r.dataset.ovPart] = +r.value;
      const out = r.parentElement.querySelector('b');
      if (out) out.textContent = r.value + '%';
      ovApplyVars();
    });
    menu.addEventListener('change', e => {
      const r = e.target.closest('input[data-ov-tf]');
      if (!r) return;
      ovSave();
      if (r.dataset.ovPart === 'draw') {
        reelRepaintVisible();
        const full = chartFullEl();
        const h = full && full.classList.contains('open') && full.querySelector('.reel-chart');
        if (h && h._reelCtx) reelRepaint(h);
      }
    });
    foot.appendChild(menu);
    tag.setAttribute('aria-expanded', 'true');
  }

  // Any tap outside the open menu closes it. Capture phase, so it runs before
  // the tap does anything else — and a tap on the pill itself is left to the
  // toggle, or the menu would close and immediately reopen.
  document.addEventListener('click', e => {
    if (!document.querySelector('.reel-tf-menu')) return;
    if (e.target.closest('.reel-tf-menu, .reel-tf-tag') && !e.target.closest('.reel-tf-x')) return;
    reelTfMenuClose();
  }, true);

  function reelSwitchTf(name, tf) {
    if (!isTf(tf) || tf === timeframe) return;
    const full = chartFullName;
    setTimeframe(tf, name);
    // applyTimeframe redraws full screen; the workspace is redrawn here.
    if (full && desktopChart.active) chartFullOpen(full);
  }

  // ── Full-screen chart ────────────────────────────────────────────────
  //
  // The same renderer, the same gesture wiring and the same buttons — only the
  // box is bigger. reelLayout() derives its geometry from the host's real size,
  // so a taller host simply draws a taller chart; nothing here re-implements
  // the chart. The overlay carries class `reel-card` on purpose: the delegated
  // dispatch finds its chart host with closest('.reel-card'), and giving it the
  // same shape means the controls behave identically without a second copy.

  let chartFullPrevLock = undefined;   // the reader's own price scale, put back on close
  // Price span the full-screen view opened with. The baseline a zoom done
  // while expanded is measured against, so the ratio can be carried back to
  // the card on close.
  let chartFullOpenSpan = 0;
  let chartFullOpenMid  = 0;

  function chartFullEl() { return document.getElementById('chartFull'); }

  // Expanded charts have their own host, outside the list renderAll rebuilds.
  // Replace its bundle after a data refresh while retaining pan and price scale.
  // Desktop is an arrangement of the existing chart, not a second renderer.
  function desktopChartEligible() { return desktopChartMedia.matches && currentTab === 'charts'; }
  function desktopChartMount() {
    if (!desktopChartEligible()) return null;
    let workspace = document.getElementById('desktopChartWorkspace');
    if (!workspace) {
      workspace = document.createElement('div');
      workspace.id = 'desktopChartWorkspace';
      workspace.innerHTML = '<div id="dcDivider" role="separator" aria-orientation="vertical" aria-label="Width of the list" title="Drag to resize; double click to reset" tabindex="0"></div>'
        + '<section id="desktopChartStage" aria-label="Selected chart"></section>'
        + '<aside id="desktopChartWatchlist" aria-label="Chart watchlist">'
        + '<div class="dc-list-head"><strong>Watchlist</strong><button type="button" data-desktop-toggle aria-label="Collapse watchlist" title="Collapse watchlist">›</button></div>'
        + '<div id="desktopChartFilters"></div><nav id="desktopChartList" aria-label="Instruments"></nav></aside>'
        + '<aside id="dcNotifs" aria-label="Notifications"></aside>';
      document.getElementById('pane-charts').appendChild(workspace);
      document.getElementById('desktopChartWatchlist').addEventListener('click', e => {
        const row = e.target.closest('[data-desktop-name]');
        if (row) desktopChartSelect(row.dataset.desktopName);
        if (e.target.closest('[data-desktop-toggle]')) desktopChartToggleList();
      });
      desktopSplitWire(workspace);
    }
    desktopChart.active = true;
    document.getElementById('pane-charts').classList.add('desktop-workspace-active');
    document.body.classList.add('desktop-workspace-open');
    const filters = document.getElementById('desktopChartFilters'), bar = document.getElementById('reelFilterBar');
    if (bar.parentNode !== filters) filters.appendChild(bar);
    desktopSplitMount(workspace);
    return workspace;
  }
  // ── Chart windows (see CHART_WIN) ─────────────────────────────────────
  const chartWinUrl = (name, tf, tabs) => '/?win=1&chart=' + encodeURIComponent(name || '') + '&tf=' + encodeURIComponent(tf || 'D') + (tabs ? '&tabs=' + encodeURIComponent(tabs) : '');
  const CHART_WIN_SIZE = 'sp-chartwin-size';
  let chartWinCount = 0;
  // Opened a step lower each time, at the size the last one was left at; from
  // there it is the computer's own window: drag, minimise, maximise. Never on an iPad.
  // `at`: where on the screens it was let go (a tab dragged out).
  function chartWinOpen(name, tf, at) {
    if (!name) return false;
    let size = null;
    try { size = JSON.parse(localStorage.getItem(CHART_WIN_SIZE) || 'null'); } catch (_) {}
    const w = Math.max(700, Math.min(+size?.w || 1000, screen.availWidth)), h = Math.max(480, Math.min(+size?.h || 700, screen.availHeight));
    const step = 36 * (chartWinCount++ % 8);
    const x = at ? at.x - 120 : (window.screenX || 0) + 80 + step, y = at ? at.y - 20 : (window.screenY || 0) + 80 + step;
    const url = chartWinUrl(name, tf);
    const win = window.open(url, '_blank', `popup=yes,width=${w},height=${h},left=${Math.round(x)},top=${Math.round(y)}`);
    if (!win) window.alert('The browser blocked the new chart window. Allow pop-ups for SwingPulse, then try again.');
    return !!win;
  }
  // The window's own chart and timeframe, in its address: a reload, or the browser
  // bringing its windows back, opens the same chart.
  function chartWinNote(name) {
    if (!CHART_WIN || !name) return;
    history.replaceState({}, '', chartWinUrl(name, timeframe, chartTabs.list.length > 1 ? chartTabsPack() : ''));
    document.title = name + ' · ' + tfMeta().label;
  }

  // ── CHART TABS (user, 2026-12-26: "you add a plus sign ... how the browser works in
  // terms of adding other tabs ... click on it, drag it out to another screen"). Laptop
  // and iPad. + adds a tab with the chart on screen; each tab is an instrument and a
  // timeframe, and whatever opens next (a list row, an arrow, an alert) opens in the
  // tab in front. Pulled off the row, a tab becomes a window of its own (chartWinOpen).
  // With one chart there is no row, only the +. Kept for the next visit: the app's in
  // storage, a window's in its address.
  const CHART_TABS_KEY = 'sp-chart-tabs';
  // [{ name, tf }], and which is in front. NAME~TF|NAME~TF with the front one's index first.
  const chartTabsPack = () => [chartTabs.on, ...chartTabs.list.map(t => t.name + '~' + t.tf)].join('|');
  const chartTabs = (() => {
    let raw = '';
    try { raw = CHART_WIN ? new URLSearchParams(window.location.search).get('tabs') || '' : localStorage.getItem(sk(CHART_TABS_KEY)) || ''; } catch (_) {}
    const [on, ...rest] = raw.split('|');
    const list = rest.map(x => { const i = x.lastIndexOf('~'); return { name: x.slice(0, i), tf: x.slice(i + 1) }; }).filter(t => t.name && isTf(t.tf));
    return list.length > 1 ? { on: Math.min(Math.max(+on || 0, 0), list.length - 1), list, busy: false } : { on: 0, list: [], busy: false };
  })();
  function chartTabsSave() {
    if (CHART_WIN) { chartWinNote(chartFullName); return; }
    try { if (chartTabs.list.length > 1) localStorage.setItem(sk(CHART_TABS_KEY), chartTabsPack()); else localStorage.removeItem(sk(CHART_TABS_KEY)); } catch (_) {}
  }
  // A chart opened: it is the tab in front.
  function chartTabsNote(name) {
    const t = chartTabs.list[chartTabs.on];
    if (!t || chartTabs.busy || !desktopChartMedia.matches || (t.name === name && t.tf === timeframe)) return;
    t.name = name; t.tf = timeframe; chartTabsSave();
  }
  function chartTabsHtml() {
    if (chartTabs.list.length < 2 || !desktopChartEligible()) return '';
    return '<div class="ct-row"><div class="ct-tabs" role="tablist" aria-label="Open charts">' + chartTabs.list.map((t, i) =>
      `<div class="ct-tab${i === chartTabs.on ? ' on' : ''}" data-ct="${i}"${isIPad ? '' : ' title="Drag it out to open it in its own window"'}>`
      + `<button class="ct-name" role="tab" aria-selected="${i === chartTabs.on}" data-act="ct-open"><b>${escText(t.name)}</b><span data-short="${escText(t.tf)}">${escText((TF_BY_CODE[t.tf] || TF_BY_CODE.D).label)}</span></button>`
      + `<button class="ct-x" data-act="ct-close" aria-label="Close ${escText(t.name)}">✕</button></div>`).join('')
      + '</div><button class="ct-add" data-act="ct-add" aria-label="Add a chart" title="Add a chart">+</button></div>';
  }
  // More tabs than fit: the one in front in view, and a finger scrolls the row
  // (otherwise a finger's drag moves the tab).
  function chartTabsFit(el) {
    const row = el.querySelector('.ct-tabs'), on = row?.querySelector('.on');
    if (!on) return;
    row.classList.toggle('is-long', row.scrollWidth > row.clientWidth + 1);
    row.scrollLeft = on.offsetLeft + on.offsetWidth / 2 - row.clientWidth / 2;
  }
  function chartTabsShow() {
    const t = chartTabs.list[chartTabs.on], name = t ? t.name : chartFullName;
    if (t && allData.some(d => d.instrument_name === t.name)) {
      chartTabs.busy = true;
      try {
        desktopChart.name = t.name;
        if (t.tf !== timeframe) setTimeframe(t.tf, t.name);
      } finally { chartTabs.busy = false; }
    }
    chartTabsSave();
    desktopChartSelect(name, true);
  }
  function chartTabsAdd() {
    const now = { name: chartFullName || desktopChart.name, tf: timeframe };
    if (!now.name) return;
    if (!chartTabs.list.length) chartTabs.list.push({ ...now });
    chartTabs.list.splice(++chartTabs.on, 0, now);
    // Which chart: from the list beside it, or the one that floats over it.
    if (desktopChart.expanded || !desktopChart.split) desktopChart.sideList = true;
    chartTabsShow();
    // Several screens: asked once by the browser, so a tab let go on another
    // screen can open there. Without it the window opens on this one.
    if (!isIPad && window.screen.isExtended && window.getScreenDetails) window.getScreenDetails().catch(() => {});
  }
  function chartTabsClose(i) {
    if (!chartTabs.list[i]) return;
    chartTabs.list.splice(i, 1);
    if (i < chartTabs.on || chartTabs.on >= chartTabs.list.length) chartTabs.on = Math.max(0, chartTabs.on - 1);
    chartTabsShow();
    if (chartTabs.list.length === 1) { chartTabs.list = []; chartTabs.on = 0; chartTabsSave(); }
  }
  function chartTabsAct(e) {
    const act = e.target.closest('[data-act^="ct-"]');
    if (!act) return false;
    const i = +act.closest('[data-ct]')?.dataset.ct;
    if (act.dataset.act === 'ct-add') chartTabsAdd();
    else if (act.dataset.act === 'ct-close') chartTabsClose(i);
    else if (i !== chartTabs.on) { chartTabs.on = i; chartTabsShow(); }
    return true;
  }
  // Dragging: along the row it changes places; off the row it becomes a window, on a
  // laptop only (user: "on the iPad ... we don't need to have that extra screen thing.
  // We just need to have like a second tab").
  document.addEventListener('pointerdown', e => {
    const tab = e.target.closest?.('.ct-tab');
    if (!tab || e.button || e.target.closest('.ct-x')) return;
    const row = tab.parentElement, x0 = e.clientX, y0 = e.clientY, id = e.pointerId, box = tab.getBoundingClientRect();
    let ghost = null, out = false;
    const move = ev => {
      if (ev.pointerId !== id) return;
      if (!ghost) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 7) return;
        try { tab.setPointerCapture(id); } catch (_) {}   // keeps following past the window's edge
        ghost = tab.cloneNode(true); ghost.classList.add('ct-ghost'); ghost.style.width = box.width + 'px';
        document.body.appendChild(ghost); tab.classList.add('ct-held');
      }
      const r = row.parentElement.getBoundingClientRect();
      out = !isIPad && (ev.clientY > r.bottom + 28 || ev.clientY < r.top - 28 || ev.clientX < r.left - 40 || ev.clientX > r.right + 40);
      ghost.classList.toggle('is-out', out);
      ghost.style.transform = `translate(${ev.clientX - (x0 - box.left)}px, ${out ? ev.clientY - 16 : box.top}px)`;
      if (out) return;
      const over = [...row.querySelectorAll('.ct-tab')].find(t => { const b = t.getBoundingClientRect(); return t !== tab && ev.clientX > b.left && ev.clientX < b.right; });
      if (over) { const b = over.getBoundingClientRect(); row.insertBefore(tab, ev.clientX > b.left + b.width / 2 ? over.nextSibling : over); }
    };
    const end = ev => {
      if (ev.type === 'keydown' ? ev.key !== 'Escape' : ev.pointerId !== id) return;
      for (const t of ['pointermove', 'pointerup', 'pointercancel', 'keydown']) window.removeEventListener(t, t === 'pointermove' ? move : end, true);
      if (!ghost) return;
      ghost.remove(); tab.classList.remove('ct-held');
      // The click that ends a drag opens nothing. A real press on another button straight
      // after it still counts (+ was lost, release check 2026-12-26).
      const eat = c => { if (c.target.closest?.('[data-act]') && !c.target.closest('.ct-tab')) return; c.stopPropagation(); c.preventDefault(); };
      window.addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', eat, true), 60);
      const i = +tab.dataset.ct;
      if (ev.type !== 'pointerup') { chartTabsShow(); return; }
      if (out) { const t = chartTabs.list[i]; if (t && chartWinOpen(t.name, t.tf, { x: ev.screenX, y: ev.screenY })) chartTabsClose(i); return; }
      const order = [...row.querySelectorAll('.ct-tab')].map(t => +t.dataset.ct), front = chartTabs.list[chartTabs.on];
      chartTabs.list = order.map(k => chartTabs.list[k]); chartTabs.on = chartTabs.list.indexOf(front);
      chartTabsShow();
    };
    for (const t of ['pointermove', 'pointerup', 'pointercancel', 'keydown']) window.addEventListener(t, t === 'pointermove' ? move : end, true);
  });
  document.addEventListener('auxclick', e => { const t = e.button === 1 && e.target.closest?.('.ct-tab'); if (t) { e.preventDefault(); chartTabsClose(+t.dataset.ct); } });

  async function chartWinLand(name, tf) {
    for (let i = 0; i < 240 && !allData.length; i++) await new Promise(r => setTimeout(r, 250));
    if (!allData.length) return;
    if (!allData.some(d => d.instrument_name === name)) name = wlWorking && allData.some(d => d.instrument_name === wlWorking) ? wlWorking : allData[0].instrument_name;
    // The arrows and the floating list go through the Watchlist's list when the chart is on it.
    const set = wlShownSet();
    await openChartAt(name, tf, '', set.names.includes(name) ? set : undefined);
  }
  if (CHART_WIN) {
    let t = 0;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => {
      try { localStorage.setItem(CHART_WIN_SIZE, JSON.stringify({ w: innerWidth, h: innerHeight })); } catch (_) {}
    }, 400); });
  }
  function desktopChartControls() {
    if (!desktopChartEligible()) return '';
    return '<button class="dc-action dc-newwin" data-act="ct-add" aria-label="Add a chart" title="Add a chart"' + (chartTabs.list.length > 1 ? ' hidden' : '') + '>'
      + '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>'
      + '<button class="dc-action" data-act="desktop-list-toggle" aria-controls="desktopChartWatchlist" aria-expanded="' + desktopChart.sideList + '" title="Show or hide watchlist">'
      + '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M16 4v16"/></svg><span>Watchlist</span></button>'
      + (desktopChart.split ? '<button class="dc-action dc-bell" data-act="dc-notifs" aria-label="Notifications" title="Notifications">' + DC_BELL + '<span data-dc-count></span></button>' : '')
      + '<button class="dc-action dc-expand" data-act="desktop-expand" aria-label="' + (desktopChart.expanded ? 'Restore workspace' : 'Expand chart') + '">'
      + '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/></svg>'
      + '<span>' + (desktopChart.expanded ? 'Restore' : 'Expand') + '</span></button>';
  }
  function desktopChartPlace(el) {
    if (!desktopChart.active || !el) return;
    el.classList.add('desktop-chart');
    el.classList.toggle('desktop-expanded', desktopChart.expanded);
    (desktopChart.expanded ? document.body : document.getElementById('desktopChartStage')).appendChild(el);
    document.body.classList.toggle('chart-full-open', desktopChart.expanded);
    document.body.classList.toggle('desktop-chart-expanded', desktopChart.expanded);
    const expand = el.querySelector('[data-act="desktop-expand"]');
    if (expand) {
      expand.setAttribute('aria-label', desktopChart.expanded ? 'Restore workspace' : 'Expand chart');
      expand.querySelector('span').textContent = desktopChart.expanded ? 'Restore' : 'Expand';
    }
    const list = el.querySelector('[data-act="desktop-list-toggle"]');
    if (list) {
      // Beside its own list card the button has nothing to open.
      list.hidden = !!desktopChart.split && !desktopChart.expanded;
      list.setAttribute('aria-expanded', String(desktopChart.sideList));
    }
    desktopChartSideList(el);
  }
  // THE WATCHLIST BESIDE THE EXPANDED CHART (user, 2026-12-26: "when the screen
  // is expanded, I'd like to have a thing whereby it shows me the current watch
  // list that I'm on"). The workspace's own list, moved out of the hidden pane
  // while expanded, floating over the chart ("like it pops up floating ... I
  // should be able to see both sides"): the chart keeps the full width, and the
  // list floats over the prices, from under the tools down to the footer.
  // Closed until opened, then kept for the visit. The same on a chart that is not
  // expanded ("it pushes the chart to the right. I don't need that ... it needs to
  // float across all charts"): the chart's size never depends on the list.
  function desktopChartSideList(el) {
    const aside = document.getElementById('desktopChartWatchlist'), workspace = document.getElementById('desktopChartWorkspace');
    if (!aside || !workspace) return;
    dcNotifsRender();
    const show = desktopChart.sideList && !!chartFullName && (desktopChart.expanded || !desktopChart.split);
    el.classList.toggle('dc-with-list', show);
    const home = show ? document.body : workspace;
    if (aside.parentNode !== home) home.appendChild(aside);
    aside.classList.toggle('dc-side', show);
    if (!show) return;
    // From just under the tools to just above the footer, over the dates
    // ("it should start from the top, to the bottom ... it can float over the date").
    const box = el.getBoundingClientRect(), tools = el.querySelector('.cf-actions')?.getBoundingClientRect(), foot = el.querySelector('.reel-foot')?.getBoundingClientRect();
    if (tools?.height) aside.style.setProperty('--dc-top', Math.round(tools.bottom) + 8 + 'px');
    if (foot?.height) aside.style.setProperty('--dc-bottom', Math.round(innerHeight - foot.top) + 2 + 'px');
    aside.style.setProperty('--dc-right', Math.round(innerWidth - box.right) + 16 + 'px');
  }
  function desktopChartToggleExpand(force) {
    if (!desktopChart.active || CHART_WIN) return;
    desktopChart.expanded = typeof force === 'boolean' ? force : !desktopChart.expanded;
    // The floating list's own search ends with it: back beside the Watchlist,
    // the arrows and the counter follow that list again.
    if (!desktopChart.expanded && desktopChart.split && reel.search) { reelSearchSet(''); buildReel(); }
    desktopChartPlace(chartFullEl());
    requestAnimationFrame(() => {
      const host = chartFullEl()?.querySelector('.reel-chart');
      if (host?._reelCtx) reelRepaint(host);
      chartFullEl()?.querySelector('[data-act="desktop-expand"]')?.focus();
    });
  }
  function desktopChartToggleList() {
    if (!desktopChart.active) return;
    desktopChart.sideList = !desktopChart.sideList;
    desktopChartPlace(chartFullEl());
    desktopChartHighlight();
  }
  function desktopChartHighlight() {
    desktopSplitHighlight();
    const list = document.getElementById('desktopChartList');
    if (!list) return;
    list.querySelectorAll('[data-desktop-name]').forEach(row => {
      const selected = row.dataset.desktopName === chartFullName;
      row.classList.toggle('selected', selected);
      if (selected) row.setAttribute('aria-current', 'true'); else row.removeAttribute('aria-current');
    });
  }
  function desktopChartSelect(name, force = false) {
    // Beside the Watchlist any instrument can be on screen: a notification's, or
    // the chart you were on when the list changed.
    if (!desktopChartEligible() || !allData.some(d => d.instrument_name === name)) return;
    desktopChart.name = name;
    desktopChartMount();
    const el = chartFullEl();
    if (!force && chartFullName === name && desktopChart.tf === timeframe && el?.classList.contains('open') && el.classList.contains('desktop-chart')) {
      desktopChartHighlight(); desktopSplitPos(); return;
    }
    if (chartFullName) chartFullClose();
    desktopChart.tf = timeframe;
    chartFullOpen(name);
    desktopChartHighlight();
  }
  function desktopChartRender() {
    if (!desktopChartMount()) return;
    const list = document.getElementById('desktopChartList'), top = list.scrollTop;
    list.innerHTML = (reel.list || []).map(item => {
      const name = item.instrument_name, quote = wlQuote(name), price = quote?.p ?? item.close;
      const move = quote?.pct ?? (item.pct_1d == null ? NaN : Number(item.pct_1d));
      return '<button type="button" class="dc-instrument" data-desktop-name="' + escText(name) + '">'
        + '<span class="dc-instrument-name"><strong>' + escText(name) + '</strong><small>' + escText(instName(name) || item.group || '') + '</small></span>'
        + '<span class="dc-instrument-price"><strong>' + escText(wlFmtPrice(price)) + '</strong>'
        + '<small class="' + (move >= 0 ? 'up' : 'dn') + '">' + (Number.isFinite(move) ? escText(wlFmtPct(move)) : '—') + '</small></span></button>';
    }).join('');
    list.scrollTop = top;
    const kept = desktopChart.split && desktopChart.hold && allData.find(d => d.instrument_name === desktopChart.name);
    desktopChart.hold = true;
    if (kept && !(desktopChart.expanded && !reel.list.length)) { desktopChartSelect(kept.instrument_name); return; }
    if (!reel.list.length) {
      // A search that finds nothing leaves the chart where it is.
      list.innerHTML = '<div class="dc-empty">No instruments match.</div>';
      const last = allData.find(d => d.instrument_name === desktopChart.name) || allData[0];
      if (!chartFullName && last) desktopChartSelect(last.instrument_name);
      return;
    }
    const name = reel.list.some(d => d.instrument_name === desktopChart.name) ? desktopChart.name : reel.list[0].instrument_name;
    desktopChartSelect(name);
  }
  function desktopChartSchedule() {
    if (!desktopChartEligible()) return;
    cancelAnimationFrame(desktopChart.frame);
    desktopChart.frame = requestAnimationFrame(desktopChartRender);
  }

  // ── LIST, CHART, NOTIFICATIONS (user, 2026-12-26) ─────────────────────
  // On a laptop or iPad the Watchlist tab is three floating cards: the list
  // ("half the list, and then the other side. Give me the chart, and then the
  // notification"; "the same way with floaters"), the chart of the row clicked,
  // and the day's signals. The list IS #pane-watchlist, moved into the workspace
  // while it is on, so its lists, filters, search, folding and editing are the
  // phone's; currentTab stays 'charts' (the chart, its keys and its timeframe)
  // and desktopChart.split says which tab the list belongs to. The arrows and
  // the counter follow the list. The phone never enters any of this.
  const DC_BELL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0"/></svg>';
  // Too narrow for three cards: the notifications float over the chart instead.
  // An iPad on its side has their card, upright it has the bell (user, 2026-12-26:
  // "when it's landscape, it should show ... when it's portrait, it shouldn't").
  const dcCompact = window.matchMedia(isIPad ? '(orientation: portrait), (max-width: 1023px)' : '(max-width: 1199px)');
  const DC_LIST_MIN = 240, DC_CHART_MIN = 420;
  function dcSigMark(d) {
    const sig = d.primary_signal;
    return sig ? `<span class="wl2-sigm ${sig[0] === 'B' ? 'buy' : 'sell'}" title="${escText(sig)} on the Daily, today">${escText(sig)}</span>` : '';
  }
  function desktopSplitNav() {
    if (desktopChart.split) document.querySelector(`.nav-tab[data-tab="${desktopChart.split}"]`)?.classList.add('active');
  }
  // On a tab that has the layout, with nothing open yet: open it, on the chart
  // last looked at.
  function desktopSplitOpen() {
    if (CHART_WIN || !desktopChartMedia.matches || !DC_SPLIT[currentTab] || !allData.length) return;
    const has = n => n && allData.some(d => d.instrument_name === n);
    // With several charts open, the one in front stays, on its timeframe.
    const front = chartTabs.list[chartTabs.on];
    if (front && has(front.name)) {
      if (tabTfs('charts').includes(front.tf)) tfPrefs.charts = front.tf;
      openChartFor(front.name, currentTab === 'scanner' ? alShownSet() : wlShownSet());
      return;
    }
    if (currentTab === 'scanner') {
      // The chart last looked at when it has an alert, else the newest alert's.
      const set = alShownSet(), on = n => has(n) && set.names.includes(n);
      openChartFor([reelLastSeen, set.names[0], reelLastSeen, wlWorking].find((n, i) => i < 2 ? on(n) : has(n)) || allData[0].instrument_name, set.names.length ? set : null);
      return;
    }
    const name = [reelLastSeen, wlWorking, wlShown[0]].find(has) || allData[0].instrument_name;
    openChartFor(name, wlShownSet());
  }
  function desktopSplitAgain() {
    if (desktopChart.expanded) desktopChartToggleExpand(false);
    if (desktopChart.split === 'scanner') renderAlerts(); else renderWatchlist();
    document.querySelectorAll('.dc-list-pane, .dc-list-pane .al-feed').forEach(x => { x.scrollTop = 0; });
  }
  function desktopSplitMount(workspace) {
    const on = !!desktopChart.split;
    document.body.classList.toggle('dc-split', on);
    if (!on) return;
    const pane = document.getElementById(DC_SPLIT[desktopChart.split]);
    if (pane.parentNode !== workspace) {
      workspace.prepend(pane);
      pane.classList.add('dc-list-pane');
      const al = desktopChart.split === 'scanner', div = workspace.querySelector('#dcDivider');
      workspace.classList.toggle('dc-alerts', al);
      div.setAttribute('aria-orientation', al ? 'horizontal' : 'vertical');
      div.setAttribute('aria-label', al ? 'Height of the alerts' : 'Width of the list');
      desktopSplitNav();
      try { desktopChart.notifs = !dcCompact.matches && localStorage.getItem(sk('sp-dc-notifs')) === 'open'; } catch (_) {}
      dcNotifsRender(); dcSetWidth();   // the room left once the notifications have theirs
      requestAnimationFrame(() => desktopSplitHighlight(true));
    }
  }
  function desktopSplitUnmount() {
    const pane = document.querySelector('.dc-list-pane');
    if (pane) { pane.classList.remove('dc-list-pane'); document.getElementById('pane-trends').before(pane); }
    document.body.classList.remove('dc-split');
    desktopChart.split = ''; desktopChart.notifs = false;
  }
  function desktopSplitPick(name) {
    if (!reel.listSet || reel.listSet.kind !== 'wl' || !(reel.list || []).some(d => d.instrument_name === name)) {
      reel.similarTo = ''; reel.listSet = wlShownSet(); reelFiltersOff(); reelHoldSet(); buildReel();
    }
    trendToDaily(name);
    desktopChartSelect(name, !!(reel.listSet && reel.listSet.trend));
  }
  // The list was drawn again: the arrows follow it, the chart stays.
  function desktopSplitSync() {
    if (!desktopChart.split || !desktopChart.active) return;
    if (desktopChart.split === 'scanner') {
      const set = alShownSet(), was = reel.listSet;
      if (set.names.length && !(was && was.kind === 'al' && was.label === set.label && was.names.join() === set.names.join())) {
        reel.similarTo = ''; reel.listSet = set; reelFiltersOff(); reelHoldSet(); buildReel();
      }
    } else if (reelFollowWatchlist()) buildReel();
    dcNotifsRender(); desktopSplitHighlight();
  }
  let dcMarked = '';
  function desktopSplitHighlight(show) {
    if (!desktopChart.split) return;
    const moved = dcMarked !== chartFullName; dcMarked = chartFullName;
    let at = null;
    document.querySelectorAll('.dc-list-pane [data-wl-row]').forEach(row => {
      const on = row.dataset.wlRow === chartFullName;
      row.classList.toggle('wl2-working', on);
      if (on) { row.setAttribute('aria-current', 'true'); at = at || row; } else row.removeAttribute('aria-current');
    });
    const mine = [...document.querySelectorAll('.dc-list-pane .al-row[data-al-open]')].filter(row => row.dataset.alOpen === chartFullName);
    const pick = mine.find(row => alRowKey(row) === alPicked) || mine[0];
    document.querySelectorAll('.dc-list-pane .al-row').forEach(row => {
      row.classList.toggle('on', row === pick);
      if (row === pick) { row.setAttribute('aria-current', 'true'); at = row; } else row.removeAttribute('aria-current');
    });
    document.querySelectorAll('#dcNotifs [data-dc-notif]').forEach(row => row.classList.toggle('on', row.dataset.dcNotif === chartFullName));
    if (!at || !(moved || show)) return;
    // Stepped past the edge of the list: bring the row into view.
    const pane = at.closest('.al-feed, .dc-list-pane'), p = pane.getBoundingClientRect(), b = at.getBoundingClientRect();
    const head = pane.querySelector('.wl2-head, .al-top')?.offsetHeight || 0;
    if (b.top < p.top + head || b.bottom > p.bottom) pane.scrollTop += b.top - p.top - head - (p.height - head - b.height) / 2;
  }
  function desktopSplitPos() {
    const pos = desktopChart.split && chartFullEl()?.querySelector('.cf-pos');
    if (!pos) return;
    const { i, n } = chartAutoPos();
    pos.textContent = `${i < 0 ? '–' : i + 1}/${n}`;
    pos.setAttribute('aria-label', (i < 0 ? 'Not in this list' : `Chart ${i + 1} of ${n}`) + ': auto-play');
  }
  // The dividers: drag, arrow keys, double click for the usual size. Each tab keeps
  // its own (user, 2026-12-26: "when I drag the blocks, it affects this one here"):
  // the Watchlist its list's width; Alerts how much of the height its boxes have,
  // and how much of the width the first of them has.
  const DC_BOX_MIN = 150;
  const dcSaved = key => { try { return +localStorage.getItem(sk(key)) || 0; } catch (_) { return 0; } };
  const dcKeep = (key, v) => { try { if (v) localStorage.setItem(sk(key), String(v)); else localStorage.removeItem(sk(key)); } catch (_) {} };
  const dcWithin = (v, lo, hi) => Math.min(Math.max(lo, hi), Math.max(lo, v));
  function dcSetWidth(px) {
    const ws = document.getElementById('desktopChartWorkspace');
    if (!ws) return;
    if (desktopChart.split === 'scanner') dcSetAlerts();
    else {
      if (px === undefined) px = dcSaved('sp-dc-list-w');
      const full = ws.clientWidth || window.innerWidth - 24;
      const w = px || Math.min(360, Math.max(264, Math.round(full * .24)));
      const right = dcCompact.matches ? 0 : (document.getElementById('dcNotifs')?.offsetWidth || 44) + 12;
      ws.style.setProperty('--dc-w', Math.round(dcWithin(w, DC_LIST_MIN, full - right - 12 - DC_CHART_MIN)) + 'px');
    }
    // A narrow chart card (iPad upright): the header's buttons keep their icons only.
    const room = document.getElementById('desktopChartStage')?.offsetWidth || 999;
    ws.classList.toggle('dc-tight', room < 640); ws.classList.toggle('dc-slim', room < 460);
  }
  function dcSetAlerts(tall = dcSaved('sp-al-tall') || .4, wide = dcSaved('sp-al-wide') || .5) {
    const ws = document.getElementById('desktopChartWorkspace');
    const h = (ws.clientHeight || 700) - 12, w = (document.getElementById('pane-scanner').clientWidth || 900) - 12;
    ws.style.setProperty('--al-h', Math.round(dcWithin(h * tall, DC_BOX_MIN, h - 280)) + 'px');
    ws.style.setProperty('--al-w', Math.round(dcWithin(w * wide, DC_LIST_MIN, w - DC_LIST_MIN)) + 'px');
  }
  // What a divider moves: its size now, a new size, and what is remembered.
  function dcDrag(id) {
    const size = q => document.querySelector(q)?.getBoundingClientRect() || { width: 0, height: 0 };
    if (id === 'alDivider') {
      const full = () => size('#pane-scanner').width - 12, now = () => size('.al-box').width;
      return { now, set: v => dcSetAlerts(undefined, v / full()), keep: v => dcKeep('sp-al-wide', v && v / full()) };
    }
    if (desktopChart.split === 'scanner') {
      const full = () => size('#desktopChartWorkspace').height - 12, now = () => size('#pane-scanner').height;
      return { now, up: true, set: v => dcSetAlerts(v / full()), keep: v => dcKeep('sp-al-tall', v && v / full()) };
    }
    return { now: () => size('.dc-list-pane').width, set: dcSetWidth, keep: v => dcKeep('sp-dc-list-w', v) };
  }
  function desktopSplitWire(ws) {
    const hit = e => e.target.closest('#dcDivider, #alDivider');
    ws.addEventListener('pointerdown', e => {
      const div = hit(e);
      if (!div || e.button) return;
      const d = dcDrag(div.id), from = d.now(), at = ev => d.up ? -ev.clientY : ev.clientX, x0 = at(e);
      e.preventDefault(); div.setPointerCapture(e.pointerId);
      const move = ev => d.set(from + at(ev) - x0);
      const up = () => { div.removeEventListener('pointermove', move); div.classList.remove('is-dragging'); if (d.now() !== from) d.keep(d.now()); };
      div.classList.add('is-dragging');
      div.addEventListener('pointermove', move);
      div.addEventListener('lostpointercapture', up, { once: true });
    });
    ws.addEventListener('dblclick', e => { const div = hit(e); if (div) { dcDrag(div.id).keep(0); dcSetWidth(); } });
    ws.addEventListener('keydown', e => {
      const div = hit(e), d = div && dcDrag(div.id);
      const step = d && { [d.up ? 'ArrowUp' : 'ArrowRight']: 16, [d.up ? 'ArrowDown' : 'ArrowLeft']: -16 }[e.key];
      if (!step) return;
      e.preventDefault(); e.stopPropagation();
      d.set(d.now() + step); d.keep(d.now());
    });
    ws.querySelector('#dcNotifs').addEventListener('click', e => {
      if (e.target.closest('[data-dc-notifs]')) return dcNotifsToggle();
      const row = e.target.closest('[data-dc-notif]');
      if (row) desktopChartSelect(row.dataset.dcNotif);
    });
  }
  function dcNotifsToggle() {
    desktopChart.notifs = !desktopChart.notifs;
    if (!dcCompact.matches) try { localStorage.setItem(sk('sp-dc-notifs'), desktopChart.notifs ? 'open' : 'folded'); } catch (_) {}
    dcNotifsRender(); dcSetWidth();
  }
  // The day's Daily signals (the account menu's list): the ones on the list in
  // view first. Folded, a strip with how many of those there are.
  function dcNotifsRender() {
    const box = document.getElementById('dcNotifs'), ws = document.getElementById('desktopChartWorkspace');
    if (!box || !ws || !desktopChart.split) return;
    const open = desktopChart.notifs, count = dcNotifsFill(box, open);
    ws.classList.toggle('dc-notifs-open', open);
    ws.classList.toggle('dc-compact', dcCompact.matches);
    const bell = chartFullEl()?.querySelector('.dc-bell');
    if (bell) {
      bell.querySelector('[data-dc-count]').textContent = count;
      bell.setAttribute('aria-expanded', String(open)); bell.classList.toggle('on', open);
    }
  }
  // The strip or the card in `box`; gives back the number it shows.
  function dcNotifsFill(box, open) {
    const mine = new Set(wlShown), items = notifItems();
    const all = wlUi.list === 'all' && wlShownSet().full;
    const own = items.filter(d => mine.has(d.instrument_name)), rest = items.filter(d => !mine.has(d.instrument_name));
    // The number of the top bar's badge, which this card takes over (user, 2026-12-26).
    const count = items.length > 99 ? '99+' : items.length || '';
    const row = d => `<button type="button" class="notif-item" data-dc-notif="${escText(d.instrument_name)}"><span class="notif-sig ${d.primary_signal[0] === 'B' ? 'notif-buy' : 'notif-sell'}">${sigStack(d.primary_signal)}</span><span class="notif-body"><span class="notif-name">${escText(d.instrument_name)}</span><span class="notif-detail">${escText(d.confirmation_status || instName(d.instrument_name) || '')}</span></span></button>`;
    const part = (title, list) => list.length ? `<h4>${title} · ${list.length}</h4>${list.map(row).join('')}` : '';
    const html = open
      ? `<div class="dc-list-head"><strong>Notifications${count ? ` <b>${count}</b>` : ''}</strong><button type="button" data-dc-notifs aria-label="Fold notifications" title="Fold">›</button></div><div class="dc-notif-list">${
        all ? part('All markets', items) : (own.length ? part('Your list', own) : '<h4>Your list</h4><p>No signals today.</p>') + part('Other markets', rest)}${items.length ? '' : '<p>No signals fired today.</p>'}</div>`
      : `<button type="button" class="dc-notif-strip" data-dc-notifs aria-label="Notifications: ${items.length} today, ${own.length} on this list" title="${items.length} today, ${own.length} on this list">${DC_BELL}${count ? `<b>${count}</b>` : ''}<span>Notifications</span></button>`;
    if (box._html === html) return count;
    const top = box.querySelector('.dc-notif-list')?.scrollTop || 0;
    box._html = html; box.innerHTML = html;
    const list = box.querySelector('.dc-notif-list'); if (list) list.scrollTop = top;
    box.querySelectorAll('[data-dc-notif]').forEach(b => b.classList.toggle('on', b.dataset.dcNotif === chartFullName));
    return count;
  }
  // The same strip on every other tab (user, 2026-12-26: "The notification thing ...
  // should also stay in the other tabs as well"): on Alerts and Market it opens
  // beside the page, on a chart opened from them it floats, so the chart never
  // moves. The Watchlist's three cards have their own; a phone has none.
  // `var`: the start-up draws the badge before this line has run.
  var tabNotifs = document.createElement('aside');
  tabNotifs.id = 'tabNotifs'; tabNotifs.setAttribute('aria-label', 'Notifications');
  document.body.append(tabNotifs);
  let tabNotifsOpen = false, tabNotifsTab = '';
  function tabNotifsRender() {
    if (!tabNotifs || !railMedia.matches) return;
    if (tabNotifsTab !== currentTab) {
      tabNotifsTab = currentTab; tabNotifsOpen = false;
      if (currentTab !== 'charts' && !dcCompact.matches) try { tabNotifsOpen = localStorage.getItem(sk('sp-dc-notifs')) === 'open'; } catch (_) {}
    }
    document.body.classList.toggle('tab-notifs-open', tabNotifsOpen);
    dcNotifsFill(tabNotifs, tabNotifsOpen);
  }
  tabNotifs.addEventListener('click', e => {
    if (e.target.closest('[data-dc-notifs]')) {
      tabNotifsOpen = !tabNotifsOpen;
      if (currentTab !== 'charts' && !dcCompact.matches) try { localStorage.setItem(sk('sp-dc-notifs'), tabNotifsOpen ? 'open' : 'folded'); } catch (_) {}
      return tabNotifsRender();
    }
    const row = e.target.closest('[data-dc-notif]');
    if (row) openChartFor(row.dataset.dcNotif);
  });
  railMedia.addEventListener('change', tabNotifsRender);
  tabNotifsRender();
  dcCompact.addEventListener('change', () => { if (desktopChart.split) { if (dcCompact.matches) desktopChart.notifs = false; dcNotifsRender(); dcSetWidth(); } });
  window.addEventListener('resize', () => {
    if (desktopChart.split) dcSetWidth();
    if (desktopChart.active && chartFullName) desktopChartSideList(chartFullEl());
  });
  function desktopChartExit() {
    if (!desktopChart.active) return;
    cancelAnimationFrame(desktopChart.frame);
    const el = chartFullEl();
    if (chartFullName) chartFullClose();
    if (el) { el.classList.remove('desktop-chart', 'desktop-expanded'); document.body.appendChild(el); }
    const pane = document.getElementById('pane-charts');
    pane.insertBefore(document.getElementById('reelFilterBar'), document.getElementById('chartReel'));
    desktopSplitUnmount();
    document.getElementById('desktopChartWatchlist')?.remove();
    document.getElementById('desktopChartWorkspace')?.remove();
    pane.classList.remove('desktop-workspace-active');
    document.body.classList.remove('desktop-workspace-open', 'desktop-chart-expanded', 'chart-full-open');
    desktopChart.active = false; desktopChart.expanded = CHART_WIN;
  }
  desktopChartMedia.addEventListener('change', () => {
    if (wlOnScreen()) renderWatchlist();   // its rows carry the layout's marks
    if (alOnScreen()) renderAlerts();
    if (currentTab !== 'charts') { desktopSplitOpen(); return; }
    const name = chartFullName || desktopChart.name;
    if (!desktopChartMedia.matches) {
      desktopChartExit(); viewPlaceSync();
      reelRebuildKeepingPlace(name);
      if (name) chartFullOpen(name); else chartScreenEnsure();
    } else {
      desktopChart.name = name;
      desktopChart.split = !CHART_WIN && chartReturn && DC_SPLIT[chartReturn.tab] ? chartReturn.tab : '';
      viewPlaceSync();
      if (alOnScreen()) renderAlerts();
      desktopChartRender();
      if (wlOnScreen()) renderWatchlist();
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !desktopChart.active || !desktopChart.expanded) return;
    if (document.querySelector('.sheet.open, .modal.open, .reel-grid-menu, .reel-tf-menu, .share-prev, .saved-work-panel, #chartFull details[open]')) return;
    e.preventDefault(); e.stopImmediatePropagation(); desktopChartToggleExpand(false);
  }, true);

  async function chartFullRefresh() {
    const name = chartFullName;
    const tf = timeframe;
    const version = reelDataVersion;
    const el = chartFullEl();
    const host = el && el.querySelector('.reel-chart');
    if (!name || !host) return;
    const data = await reelLoadChunk(name, tf);
    await ovLoadHtf(name);
    if (chartFullName !== name || timeframe !== tf || reelDataVersion !== version
        || chartFullEl()?.querySelector('.reel-chart') !== host) return;
    const bundle = data && data[name];
    if (!bundle) return;
    host._reelItem = allData.find(d => d.instrument_name === name) || host._reelItem;
    host.innerHTML = reelChartSvg(bundle, host._reelItem, host);
    reelMatchPhoneStrokes(host);
    chartFullSyncButtons();
  }


  async function chartFullOpen(name) {
    const item = (reel.list || []).find(d => d.instrument_name === name)
              || allData.find(d => d.instrument_name === name);
    if (!item) return;
    chartFullName = name;
    trendShowFor(name);
    if (chartReturn && !chartReturn.first) chartReturn.first = name;
    if (currentTab === 'charts') reelLastSeen = name;   // where closing lands on the list
    noteWorkingChart(name);
    chartTabsNote(name);
    chartWinNote(name);
    if (desktopChartEligible()) { desktopChart.name = name; desktopChart.tf = timeframe; desktopChartMount(); }

    let el = chartFullEl();
    if (!el) {
      el = document.createElement('div');
      el.id = 'chartFull';
      document.body.appendChild(el);
      el.addEventListener('click', e => {
        if (e.target.closest('[data-act]')) el.querySelectorAll('.cf-actions-more[open]').forEach(box => { box.open = false; });
        if (chartTabsAct(e)) return;
        if (e.target.closest('[data-act="desktop-expand"]')) { desktopChartToggleExpand(); return; }
        if (e.target.closest('[data-act="desktop-list-toggle"]')) { desktopChartToggleList(); return; }
        if (e.target.closest('[data-act="dc-notifs"]')) { dcNotifsToggle(); return; }
        if (e.target.closest('[data-act="chart-full-close"]')) { chartExit(); return; }
        if (e.target.closest('[data-act="trend-today"]')) { trendToday(); return; }
        const step = e.target.closest('[data-act="chart-full-step"]');
        if (step) { if (!step.disabled) chartFullStep(+step.dataset.dir); return; }
        const auto = e.target.closest('[data-act^="chart-auto-"]');
        if (auto) { chartAutoAct(auto); return; }
        // ‹ › around the timeframe pill (user, 2026-11-13: "an option to
        // screen through times by clicking right or left like the
        // instrument"): the next / previous chart timeframe in the switch's
        // order (1H, 2H, Daily, Monthly, Yearly), wrapping like the instruments.
        const tfStep = e.target.closest('[data-act="chart-tf-step"]');
        if (tfStep) {
          const tfs = tabTfs('charts'), i = tfs.indexOf(timeframe);
          if (chartFullName && tfs.length > 1) reelSwitchTf(chartFullName, tfs[((i < 0 ? 0 : i) + (+tfStep.dataset.dir) + tfs.length) % tfs.length]);
          return;
        }
        window.__reelBtnAct(e);
      });
      // Any touch on the chart screen outside the auto-play controls pauses
      // auto-play and closes its menu (user, 2026-11-17: "The menu should
      // disappear if I tap on a chart"). Capture phase, so it runs before the
      // chart's own gestures; it claims nothing.
      el.addEventListener('pointerdown', e => {
        if (!chartAuto.on && !chartAuto.menu) return;
        if (e.target.closest('.cf-auto-menu, [data-act="chart-auto-menu"]')) return;
        chartAutoInterrupt();
      }, true);
    }
    el.className = 'reel-card chart-full open';
    el.dataset.name = name;
    el.innerHTML = chartFullHtml(item);
    chartTabsFit(el);
    requestAnimationFrame(() => chartTabsFit(el));   // and once the chart has its width
    // Stepped to a chart not yet priced this session: price it now.
    if (livePrices.running && !wlLive[name]) wlPollLive();
    chartAutoAdopt();
    chartAutoSync();
    chartHistNote(name);
    document.body.classList.add('chart-full-open');
    if (desktopChart.active) desktopChartPlace(el);

    const host = el.querySelector('.reel-chart'), openTf = timeframe;
    const data = await reelLoadChunk(name, openTf);
    await ovLoadHtf(name);
    if (chartFullName !== name || timeframe !== openTf || el.querySelector('.reel-chart') !== host) return;
    const bundle = data && data[name];
    if (!bundle) { host.innerHTML = '<div class="reel-nodata">No chart data</div>'; return; }
    host._reelItem = item;

    // Automatic views fit the visible candles to the full-screen plot, just
    // as they do on the card. Expanding an automatic price range in proportion
    // to the extra height left the candles flat in a large empty frame.
    // Only a saved or manually held scale keeps its chosen price-per-pixel.
    // Opening full screen is coming back to the chart: a saved one opens on
    // its saved view, not where the card was last dragged (2026-11-03).
    reelBackToSaved(name);
    chartFullPrevLock = reel.lockY.has(name) ? reel.lockY.get(name) : undefined;
    const src = chartFullSourceCtx(name);
    // When the card is still waiting to apply a SAVED price window, full
    // screen applies it itself (reelViewSeedPrice on its own plot) rather than
    // copying the card's un-applied default and marking the view done.
    // A SAVED frame is absolute prices and opens as it was saved.
    if (src && chartFullPrevLock && !chartFullPrevLock._saved && !viewPricePending.has(name)) {
      const srcPlot  = plotPixelHeight(src.host, src.ctx.L);
      const fullPlot = plotPixelHeight(host, reelLayout(host));
      if (srcPlot > 0 && fullPlot > 0) {
        const mid  = (src.ctx.sc.lo + src.ctx.sc.hi) / 2;
        const span = (src.ctx.sc.hi - src.ctx.sc.lo) * (fullPlot / srcPlot);
        reel.lockY.set(name, { lo: mid - span / 2, hi: mid + span / 2 });
      }
    }

    trendViewSet(name, bundle);
    host.innerHTML = reelChartSvg(bundle, item, host);
    reelMatchPhoneStrokes(host);
    // Read the span off the scale that was actually PAINTED rather than the one
    // computed above: they differ whenever the source card was gone and no lock
    // could be imposed, and the baseline has to match what the reader sees.
    chartFullOpenSpan = host._reelCtx ? (host._reelCtx.sc.hi - host._reelCtx.sc.lo) : 0;
    chartFullOpenMid  = host._reelCtx ? (host._reelCtx.sc.hi + host._reelCtx.sc.lo) / 2 : 0;
    reelWireChart(host);
    chartFullSyncButtons();
    // The chart box can change height AFTER this paint — the footer wrapping
    // when its tag or buttons change width — and the tool bar's position and
    // the SVG layout were measured for the old box, so the bar slid down over
    // the date row (overlay on, 2026-09-26). Repaint when the box resizes.
    chartFullRO.disconnect();
    chartFullROh = 0; chartFullROw = 0;
    chartFullRO.observe(host);
  }
  let chartFullROh = 0, chartFullROw = 0;
  const chartFullRO = typeof ResizeObserver === 'function'
    ? new ResizeObserver(ents => {
        const host = ents[0] && ents[0].target, h = Math.round(ents[0].contentRect.height);
        const w = Math.round(ents[0]?.contentRect.width || 0);
        if (!host || !host.isConnected || h === chartFullROh && (!desktopChart.active || w === chartFullROw)) return;
        const first = chartFullROh === 0; chartFullROh = h; chartFullROw = w;
        if (!first) requestAnimationFrame(() => reelRepaint(host));
      })
    : { observe() {}, disconnect() {} };

  // The card this was opened from, if it is still painted — the reference for
  // how big a bar was before the chart got a bigger box.
  function chartFullSourceCtx(name) {
    const card = [...document.querySelectorAll('#chartReel .reel-card')]
      .find(c => c.dataset.name === name);
    const h = card && card.querySelector('.reel-chart');
    return (h && h._reelCtx) ? { ctx: h._reelCtx, host: h } : null;
  }

  // Plot height in SCREEN pixels. The viewBox is 1000 wide on both hosts but
  // they are not the same number of CSS pixels wide (the full-screen one is
  // inset), so viewBox units do not convert to pixels at the same rate and
  // comparing them directly got the scaling wrong by 14%.
  function plotPixelHeight(host, L) {
    const px = host.getBoundingClientRect().height;
    return px > 0 && L.H > 0 ? px * (L.py1 - L.py0) / L.H : 0;
  }

  // AUTO-PLAY THROUGH THE LIST (user, 2026-11-17: "press in the middle ...
  // a menu pop that allows me to press play and have the chart auto change by
  // themselves ... different speeds ... per selected list or watchlist").
  // The ‹ 31/37 › counter opens a menu: Play / Pause / Continue and a speed.
  // It steps through reel.list, the charts of the list selected on the
  // Watchlist, from the chart on screen to the LAST one and stops there
  // (Play on the last chart starts again from 1). Any touch on the chart
  // screen pauses it and closes the menu; the counter then shows a paused
  // mark and the menu offers Continue. The speed is remembered on the device.
  // CONTINUE PICKS UP WHERE IT LEFT OFF (user, 2026-11-17: "If I pause then
  // replay it must continue from where it left off not start over"). The
  // chart the run is on is remembered per list (chartAutoAt, on the device),
  // so Continue goes back to it even after browsing other charts with ‹ ›,
  // leaving full screen (which pauses rather than ends the run), switching
  // lists and coming back, or reopening the app. Stop, or reaching the last
  // chart, forgets it.
  const CHART_AUTO_SPEEDS = [3000, 5000, 10000, 20000];
  const CHART_AUTO_KEY = 'sp-chart-auto-ms';
  const chartAuto = { on: false, paused: false, menu: false, timer: 0, ms: 5000 };
  try {
    const v = +localStorage.getItem(CHART_AUTO_KEY);
    if (CHART_AUTO_SPEEDS.includes(v)) chartAuto.ms = v;
  } catch (_) {}
  let chartFullStepping = false;
  const CHART_AUTO_AT_KEY = 'sp-chart-auto-at';
  let chartAutoAt = {};
  try {
    const v = JSON.parse(localStorage.getItem(CHART_AUTO_AT_KEY) || '{}');
    if (v && typeof v === 'object' && !Array.isArray(v)) chartAutoAt = v;
  } catch (_) {}
  // Which list the charts come from: the Watchlist's list and filters as it
  // names them, or a "Charts like X" set.
  function chartAutoListKey() {
    if (reel.similarTo) return 'like:' + reel.similarTo;
    return reel.listSet && reel.listSet.label ? 'list:' + reel.listSet.label : 'all';
  }
  function chartAutoRemember(name) {
    const k = chartAutoListKey();
    delete chartAutoAt[k];
    if (name) chartAutoAt[k] = name;     // re-added last: newest at the end
    const keys = Object.keys(chartAutoAt);
    for (const old of keys.slice(0, Math.max(0, keys.length - 30))) delete chartAutoAt[old];
    try { localStorage.setItem(CHART_AUTO_AT_KEY, JSON.stringify(chartAutoAt)); } catch (_) {}
  }
  // The chart this list's run left off at, if it is still in the list.
  function chartAutoLeftAt() {
    const at = chartAutoAt[chartAutoListKey()];
    return at && (reel.list || []).some(d => d.instrument_name === at) ? at : null;
  }
  // Opening full screen on a list with a run left off shows it paused there.
  function chartAutoAdopt() {
    if (chartAuto.on || !chartAutoLeftAt()) return;
    chartAuto.on = true; chartAuto.paused = true; chartAuto.menu = false;
  }
  // Leaving full screen pauses the run; Continue picks it up later.
  function chartAutoLeave() {
    chartAutoClear();
    if (chartAuto.on && chartFullName && !chartAuto.paused) chartAutoRemember(chartFullName);
    chartAuto.on = false; chartAuto.paused = false; chartAuto.menu = false;
  }

  function chartAutoPos() {
    const list = reel.list || [];
    return { i: list.findIndex(d => d.instrument_name === chartFullName), n: list.length };
  }
  function chartAutoClear() { if (chartAuto.timer) { clearTimeout(chartAuto.timer); chartAuto.timer = 0; } }
  function chartAutoSchedule() {
    chartAutoClear();
    if (!chartAuto.on || chartAuto.paused) return;
    chartAuto.timer = setTimeout(chartAutoTick, chartAuto.ms);
    // Restart the counter's progress bar for the new wait.
    const pos = chartFullEl()?.querySelector('.cf-pos');
    if (pos) { pos.classList.remove('is-playing'); void pos.offsetWidth; pos.classList.add('is-playing'); }
  }
  function chartAutoTick() {
    chartAuto.timer = 0;
    if (!chartAuto.on || chartAuto.paused) return;
    const { i, n } = chartAutoPos();
    if (!chartFullName || i < 0 || n < 2) { chartAutoStop(); return; }
    chartFullStep(1);
    // The last chart of the list ends the run.
    if (i + 1 >= n - 1) { chartAuto.on = false; chartAuto.paused = false; chartAutoRemember(null); chartAutoSync(); return; }
    chartAutoRemember(chartFullName);
    chartAutoSchedule();
  }
  function chartAutoStop() {
    chartAutoClear();
    chartAuto.on = false; chartAuto.paused = false; chartAuto.menu = false;
    chartAutoRemember(null);
    chartAutoSync();
  }
  function chartAutoInterrupt() {
    if (chartAuto.on && !chartAuto.paused) { chartAuto.paused = true; chartAutoClear(); }
    chartAuto.menu = false;
    chartAutoSync();
  }
  function chartAutoAct(btn) {
    const act = btn.dataset.act;
    if (act === 'chart-auto-menu') { chartAuto.menu = !chartAuto.menu; chartAutoSync(); return; }
    if (act === 'chart-auto-stop') { chartAutoStop(); return; }
    if (act === 'chart-auto-play') {
      if (chartAuto.on && !chartAuto.paused) { chartAuto.paused = true; chartAutoClear(); chartAutoSync(); return; }
      const { i, n } = chartAutoPos();
      if (i < 0 || n < 2) return;
      // Continue goes back to the chart the run left off at.
      const at = chartAuto.on && chartAutoLeftAt();
      chartAuto.on = true; chartAuto.paused = false;
      if (at && at !== chartFullName) chartFullGo(at);
      // Play on the last chart starts the list again from 1.
      else if (!at && i >= n - 1) chartFullStep(1);
      chartAutoRemember(chartFullName);
      chartAutoSync();
      chartAutoSchedule();
    }
  }
  // The slider: the seconds follow the finger, the speed is kept on release.
  document.addEventListener('input', e => {
    if (!e.target.matches('[data-auto-speed]')) return;
    const ms = CHART_AUTO_SPEEDS[CHART_AUTO_SPEEDS.length - 1 - +e.target.value];
    if (!ms) return;
    const txt = `${ms / 1000} seconds per chart`;
    e.target.setAttribute('aria-valuetext', txt);
    e.target.closest('.cf-auto-menu').querySelector('.cf-auto-sec').textContent = txt;
  });
  document.addEventListener('change', e => {
    if (!e.target.matches('[data-auto-speed]')) return;
    const ms = CHART_AUTO_SPEEDS[CHART_AUTO_SPEEDS.length - 1 - +e.target.value];
    if (!ms) return;
    chartAuto.ms = ms;
    try { localStorage.setItem(CHART_AUTO_KEY, String(ms)); } catch (_) {}
    chartFullEl()?.querySelector('.cf-pos')?.style.setProperty('--cf-auto-ms', ms + 'ms');
    chartAutoSchedule();
  });
  function chartAutoMenuHtml() {
    const { i, n } = chartAutoPos();
    const left = i < 0 ? 0 : Math.max(0, n - 1 - i);
    const playing = chartAuto.on && !chartAuto.paused, paused = chartAuto.on && chartAuto.paused;
    const label = playing ? 'Pause' : paused ? 'Continue' : 'Play';
    const at = paused && chartAutoLeftAt();
    const atI = at ? (reel.list || []).findIndex(d => d.instrument_name === at) : -1;
    const note = playing ? `Playing · ${left} to go`
      : paused && at && at !== chartFullName ? `Paused at ${at} (${atI + 1}/${n})`
      : paused ? `Paused · ${left} to go`
      : left ? `Plays the next ${left} chart${left === 1 ? '' : 's'} of this list` : 'Plays this list from 1';
    // The speed is a slider like a volume control, slow on the left, fast on the
    // right, that snaps to the four speeds (user, 2026-12-25).
    const at0 = CHART_AUTO_SPEEDS.length - 1 - CHART_AUTO_SPEEDS.indexOf(chartAuto.ms);
    return `<div class="cf-auto-menu" role="menu" aria-label="Auto-play">`
      + `<div class="cf-auto-top"><button class="cf-auto-play${playing ? ' on' : ''}" data-act="chart-auto-play" role="menuitem" aria-label="${label}"><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${playing ? '<rect x="5.5" y="4" width="4.5" height="16" rx="1.4"/><rect x="14" y="4" width="4.5" height="16" rx="1.4"/>' : '<path d="M7 4.6v14.8c0 .9 1 1.4 1.7.9l11-7.4c.6-.4.6-1.4 0-1.8l-11-7.4C8 3.2 7 3.7 7 4.6z"/>'}</svg></button>`
      + `<div class="cf-auto-txt"><b>${label}</b><div class="cf-auto-note">${escText(note)}</div></div>`
      + (chartAuto.on ? `<button class="cf-auto-stop" data-act="chart-auto-stop" role="menuitem">Stop</button>` : '') + '</div>'
      + `<div class="cf-auto-speed"><span>Slow</span><div class="cf-auto-track"><i>${'<u></u>'.repeat(CHART_AUTO_SPEEDS.length)}</i><input type="range" min="0" max="${CHART_AUTO_SPEEDS.length - 1}" step="1" value="${at0}" data-auto-speed aria-label="Speed" aria-valuetext="${chartAuto.ms / 1000} seconds per chart"></div><span>Fast</span></div>`
      + `<div class="cf-auto-sec">${chartAuto.ms / 1000} seconds per chart</div>`
      + `</div>`;
  }
  // Puts the counter's state and the menu on the screen as they are now.
  function chartAutoSync() {
    const el = chartFullEl();
    if (!el) return;
    el.querySelectorAll('.cf-auto-menu').forEach(m => m.remove());
    const pos = el.querySelector('.cf-pos');
    if (!pos) return;
    pos.classList.toggle('is-playing', chartAuto.on && !chartAuto.paused);
    pos.classList.toggle('is-paused', chartAuto.on && chartAuto.paused);
    pos.style.setProperty('--cf-auto-ms', chartAuto.ms + 'ms');
    pos.setAttribute('aria-expanded', String(chartAuto.menu));
    const foot = pos.closest('.reel-foot');
    if (chartAuto.menu && foot) foot.insertAdjacentHTML('beforeend', chartAutoMenuHtml());
  }

  // Step to the neighbouring chart WITHOUT leaving full screen (2026-09-11).
  // The reel behind steps with it, so closing lands on the chart you were last
  // looking at rather than the one you opened.
  function chartFullStep(dir) {
    const list = reel.list || [];
    const n = list.length;
    if (!n) return;
    const i = list.findIndex(d => d.instrument_name === chartFullName);
    if (i < 0) { if (desktopChart.split) chartFullGoTo(list[dir > 0 ? 0 : n - 1]); return; }
    // The list WRAPS (2026-09-12, user's request): pressing back on chart 1
    // lands on the LAST chart and counts down from there, and forward from the
    // last one returns to 1. Before this both ends were dead buttons, which
    // reads as broken rather than as "you have reached the end".
    const j = (i + dir + n) % n;
    if (j === i) return;                     // a one-chart list has nowhere to go
    chartFullGoTo(list[j]);
  }
  // Full screen on another chart of the list, the reel behind on its card.
  function chartFullGo(name) {
    const list = reel.list || [];
    const i = list.findIndex(d => d.instrument_name === chartFullName);
    const j = list.findIndex(d => d.instrument_name === name);
    if (j < 0 || j === i) return;
    chartFullGoTo(list[j]);
  }
  function chartFullGoTo(next) {
    if (desktopChart.active) { desktopChartSelect(next.instrument_name); return; }
    chartFullGoOpen(next.instrument_name);
  }

  function chartFullClose() {
    // Leaving full screen pauses auto-play (chartAutoLeave); stepping to the
    // next chart (which closes and reopens) does not.
    if (!chartFullStepping) chartAutoLeave();
    const el = chartFullEl();
    // Put the reader's own price scale back — the one full screen imposed was
    // ours, not theirs, and leaving it would zoom the card out on return.
    if (chartFullName && !el?.classList.contains('desktop-chart')) {
      // ...UNLESS the reader stretched or pinched the scale themselves while
      // it was open (_userY). That IS theirs and has to survive the close —
      // but not as an absolute price window: the card's plot is shorter, so
      // handing it the full-screen span would zoom the card out, which is the
      // very distortion the restore above exists to prevent. Carry the RATIO
      // they applied and re-apply it to the card's own scale.
      const cur   = reel.lockY.get(chartFullName);
      const owned = !!(cur && cur._userY && chartFullOpenSpan > 0);
      const ratio = owned ? (cur.hi - cur.lo) / chartFullOpenSpan : 1;
      // How far they slid the window, in units of the span they slid it at —
      // a fraction, for the same reason the zoom is a ratio. The card's span is
      // different, so carrying the raw price offset would move it by the wrong
      // amount and leave the chart somewhere they never put it.
      const shift = owned ? ((cur.hi + cur.lo) / 2 - chartFullOpenMid) / chartFullOpenSpan : 0;

      if (cur && cur._saved) reel.lockY.set(chartFullName, cur);
      else if (chartFullPrevLock === undefined) reel.lockY.delete(chartFullName);
      else reel.lockY.set(chartFullName, chartFullPrevLock);

      if (Math.abs(ratio - 1) > 0.005 || Math.abs(shift) > 0.005) {
        // Base = whatever the card would show on its own: the reader's earlier
        // window if they had one, else the card's live fitted scale.
        const src  = chartFullSourceCtx(chartFullName);
        const base = chartFullPrevLock
          || (src ? { lo: src.ctx.sc.lo, hi: src.ctx.sc.hi } : null);
        if (base) {
          const baseSpan = base.hi - base.lo;
          const mid  = (base.lo + base.hi) / 2 + shift * baseSpan;
          const span = baseSpan * ratio;
          if (isFinite(span) && span > 0 && isFinite(mid)) {
            reel.lockY.set(chartFullName, { lo: mid - span / 2, hi: mid + span / 2, _userY: true });
          }
        }
      }
      chartFullPrevLock = undefined;
      chartFullOpenSpan = 0;
      chartFullOpenMid  = 0;
    }
    chartFullPrevLock = undefined; chartFullOpenSpan = 0; chartFullOpenMid = 0;
    // Closing full screen returns to the card: a saved chart shows its saved
    // view there, whatever was moved full screen (2026-11-03).
    if (!el?.classList.contains('desktop-chart')) reelBackToSaved(chartFullName);
    if (el) { el.classList.remove('open'); el.innerHTML = ''; }
    document.body.classList.remove('chart-full-open');
    chartFullName = null;
    // The reel behind it shares the channel and pan state, so anything drawn
    // full-screen has to be redrawn on the card.
    reelRepaintVisible();
  }

  function chartSectorHtml(item) {
    const sector = String(item.sector || '').trim(), industry = String(item.industry || '').trim();
    if (!sector && !industry) return '';
    const parts = [sector && `<b>${escText(sector)}</b>`, industry && industry !== sector && escText(industry)].filter(Boolean);
    const label = [sector, industry !== sector ? industry : ''].filter(Boolean).join(' · ');
    return `<div class="cf-sector" title="${escText(label)}">${parts.join(' · ')}</div>`;
  }
  function chartIndicesHtml(name) {
    if (!indicesData) { indicesLoad(); return ''; }
    const list = indicesData[name];
    return Array.isArray(list) ? list.map(l => `<span class="cf-index-tag">${escText(l)}</span>`).join('') : '';
  }
  function indicesLoad() {
    if (indicesData || indicesLoading) return;
    indicesLoading = fetchJson('/api/indices', null).then(d => {
      // No file yet (or unreadable): no tags, and no retry loop.
      indicesData = d && typeof d === 'object' && d.members && typeof d.members === 'object' ? d.members : {};
      const row = document.querySelector('#chartFull [data-cf-indices]'), el = chartFullEl();
      if (row && el && el.dataset.name) {
        const html = chartIndicesHtml(el.dataset.name);
        row.innerHTML = html; row.hidden = !html;
        // The chart's readable frame starts under the header (reelLayout
        // measures it when painting), so a header that just grew a line
        // needs a repaint or the handles sit a line off where they are drawn.
        const host = document.getElementById('chartFullHost');
        if (html && host && host._reelCtx) reelRepaint(host);
      }
    });
  }

  function chartFullHtml(item) {
    const name  = item.instrument_name;
    const edit  = reel.editing === name;
    const list  = reel.list || [];
    const pos   = list.findIndex(d => d.instrument_name === name);
    // Neither button is ever disabled (2026-09-12): the list WRAPS. Back from
    // chart 1 goes to the last one and counts down from there, which is what
    // the reader asked for — a dead ‹ on the first chart just looked broken.
    // The instrument's full name under the symbol (user, 2026-10-28: "add the
    // instrument full name here"); left out when it is just the symbol again.
    const full = instName(name);
    const fullRow = full && full !== name ? `<div class="cf-fullname" title="${escText(full)}">${escText(full)}</div>` : '';
    // Sector · Industry under the name, then the indices the stock is part of
    // (user, 2026-12-19: "Add an extra line below instrument name for sector
    // and industry. And also need to see part of an index"; layout B of the
    // mockup: each on its own line, nothing cut).
    const sectorRow = chartSectorHtml(item);
    const steps = pos < 0 && !desktopChart.split ? '' :
      `<button class="cf-step" data-act="chart-full-step" data-dir="-1" aria-label="Previous chart">‹</button>`
      // The counter opens the auto-play menu (chartAuto, 2026-11-17).
      + `<button class="cf-pos" data-act="chart-auto-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Chart ${pos + 1} of ${list.length}: auto-play">${pos < 0 ? '–' : pos + 1}/${list.length}</button>`
      + `<button class="cf-step" data-act="chart-full-step" data-dir="1" aria-label="Next chart">›</button>`;
    return `
      <header class="cf-head">
        ${wlBadge(name, item.asset_class)}
        <div class="cf-main-row">
        ${chartTabsHtml()}
        <div class="cf-title">
          <span class="reel-name" title="${escText(name)}">${escText(name)}</span>
          <span class="reel-group">${tfMeta().label}</span>
          <span class="reel-group cf-grid-tag" data-cf-grid></span>
        </div>
        <div class="cf-actions">
        ${viewMarkBtns(name)}
        ${wlMarkBtn(name, 'reel-share-btn', 'wl-pick')}
        ${gridBtnHtml(name)}
        <details class="cf-actions-more">
          <summary aria-label="More chart actions" title="More chart actions">···</summary>
          <div class="cf-actions-menu">
            ${chartBackBtnHtml('Previous chart')}
            <button class="reel-share-btn" data-act="chart-share" data-name="${escText(name)}" aria-label="Share chart">${SHARE_ICON}<span>Share chart</span></button>
            <button class="reel-share-btn" data-act="pos-toggle" data-name="${escText(name)}">${posHidden ? 'Show positions' : 'Hide positions'}</button>
          </div>
        </details>
        ${desktopChartControls()}
        <button class="cf-close" data-act="chart-full-close" aria-label="Close full screen">✕</button>
        </div>
        </div>
        <div class="cf-sub">${fullRow}${chartHeadChangeHtml(name)}</div>
        ${sectorRow}
        <div class="cf-indices" data-cf-indices${chartIndicesHtml(name) ? '' : ' hidden'}>${chartIndicesHtml(name)}</div>
        <details class="reel-data-status cf-info" data-freshness-name="${escText(name)}">
          <summary title="Chart information: moving average clusters and candle times">
            <span class="cf-info-trend">${trendContextHtml(item, timeframe, true)}</span>
            <span class="cf-info-freshness" data-compact-freshness>Loading…</span>
            <span class="cf-info-chevron" aria-hidden="true">⌄</span>
          </summary>
          <div class="cf-info-panel">
            <div class="cf-instrument-details"><strong>${escText(instName(name) || name)}</strong><span>${escText(item.group || '')} · ${tfMeta().label}</span></div>
            <div class="cf-info-cluster">${clusterBadgeHtml(item, true)}</div>
            <div class="reel-freshness-detail"></div>
          </div>
        </details>
        <div class="cf-trend"${trendShown ? '' : ' hidden'}>${trendRowHtml()}</div>
      </header>
      <div class="reel-chart" id="chartFullHost"><div class="reel-skel"><span></span></div></div>
      ${reelToolbarHtml(name, edit)}
      <footer class="reel-foot">
        ${steps ? `<div class="cf-steps">${steps}</div>` : ''}
        <div class="reel-foot-actions">
          ${reelCapsuleHtml(name)}
        </div>
        <div class="cf-tf-steps">
          <button class="cf-step cf-tf-step" data-act="chart-tf-step" data-dir="-1" aria-label="Previous timeframe">‹</button>
          <button class="reel-tf-tag" data-act="tf-menu" data-name="${escText(name)}" aria-haspopup="menu" aria-label="Change timeframe">${reelTfTagHtml()}</button>
          <button class="cf-step cf-tf-step" data-act="chart-tf-step" data-dir="1" aria-label="Next timeframe">›</button>
        </div>
      </footer>`;
  }

  // Mirrors reelSyncChannelButtons for the one full-screen card.
  function chartFullSyncButtons() {
    const el = chartFullEl();
    if (!el || !el.classList.contains('open')) return;
    const name = el.dataset.name;
    const edit = reel.editing === name;
    const q = a => el.querySelector(`[data-act="${a}"]`);
    const b = q('channel');
    const add = el.querySelector('[data-tools]');
    if (b) { b.innerHTML = channelBtnHtml(name); b.classList.toggle('on', edit); b.setAttribute('aria-pressed', String(edit)); }
    if (add) add.hidden = !edit;
    reelSyncProps(el, name);
    el.classList.toggle('ch-editing', edit);
  }

  // Repaint whatever cards are currently drawn — used when returning from full
  // screen, where the shared channel/pan state may have changed underneath.
  function reelRepaintVisible() {
    document.querySelectorAll('#chartReel .reel-chart').forEach(h => {
      if (h._reelCtx && h._reelItem) reelRepaint(h);
    });
    reelSyncChannelButtons();
  }

  // ── Filtering ────────────────────────────────────────────────────────

  function reelFiltered() {
    const rowsAll = getActiveData();
    // The search looks through EVERY instrument, whatever set is in view (a
    // Watchlist list, lookalikes, a Market tap): user, 2026-11-26, "make the
    // search work in finding all instruments any list i may be". It used to
    // look inside the set first and only fell back to everything on no match.
    // Clearing it goes back to the set (reel.searchAll hides its bar meanwhile).
    reel.searchAll = !!reel.search;
    if (reel.search) return sortBySignal(rowsAll.filter(d => matchesSearch(d, reel.search)), 'signal');
    // "Charts like X" REPLACES the list rather than narrowing it: it is an
    // explicit set in similarity order, so the pills, the search and the sort
    // are deliberately bypassed. Anchor first, then descending similarity —
    // that is the order you want to flick through when comparing.
    if (reel.similarTo) {
      const by = new Map(rowsAll.map(d => [d.instrument_name, d]));
      const out = [];
      const anchor = by.get(reel.similarTo);
      if (anchor) out.push(anchor);
      shapeNeighbours(reel.similarTo).forEach(n => {
        const d = by.get(n.name);
        if (d) out.push(d);
      });
      return out;
    }
    // Opened from the Watchlist (2026-09-26, "I should only scroll through the
    // watchlist charts"): the reel is exactly the rows the Watchlist showed, in
    // its order — same REPLACE-not-narrow rule as the lookalikes above.
    if (reel.listSet) {
      const by = new Map(rowsAll.map(d => [d.instrument_name, d]));
      return reel.listSet.names.map(n => by.get(n)).filter(Boolean);
    }
    let rows = rowsAll;

    // The Charts tab has no filters of its own since 2026-11-04 (they moved to
    // the Watchlist). What is left: a Market tap (group, class, trend) and the
    // search, over every instrument, signals first.
    if (reel.gp)     rows = rows.filter(d => gpKeyOf(d, reel.gp.mode) === reel.gp.key);
    if (reel.cls)    rows = rows.filter(d => browseClassOf(d) === reel.cls);
    if (reel.trend !== 'all') rows = rows.filter(d => mainTrendOf(d) === reel.trend);
    return sortBySignal([...rows], 'signal');
  }

  // Signals first (fired on the last bar, then any open signal, then a watch
  // flag), then by how recently they fired, then name; 'recent' is newest
  // fire first. Reads the signal timeframe. Shared by the reel's own order and
  // the Watchlist's Signals first / Newest signal sorts. Sorts in place.
  function sortBySignal(rows, mode) {
    return withSignalTf(() => {
      const sigRank = d => {
        if (firedOnLatestBar(d)) return 0;
        if (d[f('primary_signal')]) return 1;
        if (d[f('watch_flag')] === 'yes') return 2;
        return 3;
      };
      const daysAgo = d => {
        const v = parseFloat(d[f('last_signal_days_ago')]);
        return isNaN(v) ? 1e9 : v;
      };
      return mode === 'recent'
        ? rows.sort((a, b) => daysAgo(a) - daysAgo(b))
        : rows.sort((a, b) => sigRank(a) - sigRank(b) || daysAgo(a) - daysAgo(b) || a.instrument_name.localeCompare(b.instrument_name));
    });
  }

  // The nearest MA of the chosen kind within reach, or null:
  // { key: 'W250', atr: signed ATRs (+ = price above), pct }.
  // st: the filter state holding near / nearWithin (the Watchlist's wlUi).
  function reelNearHit(name, st) {
    const near = reel.index && reel.index.near;
    const all = near && near[name];
    if (!all || !st || !st.near || st.near === 'all') return null;
    let best = null;
    for (const [key, [atr, pct]] of Object.entries(all)) {
      if (st.near !== 'any' && key[0] !== st.near) continue;
      if (!ovPeriods(key[0]).includes(+key.slice(1))) continue;   // the overlay's MA set
      if (Math.abs(atr) > (+st.nearWithin || 0.5)) continue;
      if (!best || Math.abs(atr) < Math.abs(best.atr)) best = { key, atr, pct };
    }
    return best;
  }

  // Redraw ONE chart in place — used by the pan drag and the channel drag,
  // which must not go through reelPaint (it early-exits on anything already
  // painted, and re-fetching a chunk mid-gesture would stutter).
  function reelRepaint(host) {
    const ctx = host && host._reelCtx;
    if (!ctx || !host._reelItem) return;
    // Carry the hint across the rebuild. It is a child of the host, so
    // replacing innerHTML deleted it — and every hint is raised BY a gesture,
    // which is exactly what repaints. The pan hint had the same problem and
    // was being destroyed within a frame or two of appearing; the zoom-limit
    // hint made it obvious because that one fires when nothing else changes.
    const hint = host.querySelector('.reel-hint');
    host.innerHTML = reelChartSvg(ctx.bundle, host._reelItem, host);
    reelMatchPhoneStrokes(host);
    if (hint) host.appendChild(hint);
  }

  // ── Share the chart as a picture ─────────────────────────────────────
  //
  // The chart is an inline SVG that gets ALL of its colour from stylesheet
  // classes and CSS custom properties. Serialise it as-is and every one of
  // those resolves to nothing — you get a black rectangle. So the clone is
  // walked against the live element and each painted property is copied across
  // as an explicit attribute. That is why this reads the computed style of the
  // original rather than trying to ship the stylesheet with the image.
  const SHARE_STYLE_PROPS = [
    'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity',
    'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'vector-effect',
    'opacity', 'font-size', 'font-family', 'font-weight', 'text-anchor',
    // The overlay's MA tags are haloed (white stroke painted UNDER the fill);
    // without this the halo paints over the text and the tag vanishes.
    'paint-order',
  ];

  function inlineSvgStyles(liveEl, cloneEl) {
    const cs = getComputedStyle(liveEl);
    for (const prop of SHARE_STYLE_PROPS) {
      const v = cs.getPropertyValue(prop);
      // `none` IS a value and must be copied. Skipping it (2026-09-15) left the
      // channel band — `.reel-ch-band { fill: none }` — with no fill attribute
      // at all, and an SVG shape with no fill paints BLACK: every shared chart
      // with a channel came out with the inside of the channel blacked in.
      if (v && v !== 'normal') cloneEl.setAttribute(prop, v.trim());
    }
    // The overlay layers carry their contrast as `style="opacity:var(--ov-…)"`.
    // Inline style beats the attribute set above, and the picture has no :root
    // to resolve the variable against — it fell back to 1 and every faded
    // layer came out at full strength. Write the resolved number instead.
    const st = cloneEl.getAttribute && cloneEl.getAttribute('style');
    if (st && st.includes('var(--ov-')) {
      cloneEl.style.opacity = cs.opacity;
      if (st.includes('fill:var(')) cloneEl.style.fill = cs.fill;   // shade colours
    }
    const lk = liveEl.children, ck = cloneEl.children;
    for (let i = 0; i < lk.length && i < ck.length; i++) inlineSvgStyles(lk[i], ck[i]);
  }

  // THE PICTURE FOLLOWS THE SCREEN'S ORIENTATION (user, 2026-11-14: "The
  // share button for the iPad if i am on land scape i should be able to share
  // it the landscape. Apply across"). Held upright, every device shares 1:2
  // portrait, near a phone screen's shape: 9:16 until 2026-12-26 (user: "let it be
  // a little bit more" in length) (user, 2026-11-12: "make that a standard
  // screen size"; 4:5 was tried first and undone the same day — opened on a
  // phone it filled only half the screen). Turned sideways — an iPad or phone
  // in landscape, and a laptop, whose window is wider than tall — it shares
  // 16:9 landscape. Before this the picture was always portrait, so an iPad
  // held sideways sent a tall picture of a wide chart. The chart is redrawn
  // off screen for the picture: same bars, same price window, same drawings,
  // in a box that makes header + plot + footer come to the target shape.
  //
  // Portrait: the box is REEL_PHONE_CARD_PX wide, so reelLayout() gives the
  // 1000-unit phone layout and a 1000 x 2000 picture (2000 x 4000 PNG).
  // Landscape: the box is twice that, a 2000-unit layout (reelLayout widens
  // the viewBox past a phone card rather than scaling text up) and a
  // 2000 x 1125 picture (4000 x 2250 PNG). Header and footer keep their size
  // in units (smaller sideways), so the plot takes the extra width. H is what is left of TOTAL
  // after the header and footer bands, taken back through the plot's inset.
  function shareFrame(landscape) {
    // Sideways the header is ONE small row (user, 2026-12-27, of the laptop's: "the
    // headings look bigger than the chart ... the chart should be maximized").
    const K = landscape ? .8 : 1.4, HEAD = Math.round((landscape ? 72 : 150) * K), FOOT = Math.round((landscape ? 60 : 76) * K), PAD = 18;
    const W = landscape ? 2000 : 1000;
    const TOTAL = landscape ? Math.round(W * 9 / 16) : W * 2;
    return { landscape, K, HEAD, FOOT, PAD, W, TOTAL,
             H: Math.round((TOTAL - HEAD - FOOT) * W / (W - 2 * PAD)) };
  }
  // Read when the share button is tapped: the picture takes the shape of the
  // screen at that moment. A window exactly square counts as portrait.
  function shareIsLandscape() {
    return window.matchMedia ? window.matchMedia('(orientation: landscape)').matches
                             : window.innerWidth > window.innerHeight;
  }
  function shareStage(host, frame) {
    const ctx = host && host._reelCtx, item = host && host._reelItem;
    if (!ctx || !item || !ctx.sc || !host.parentElement) return null;
    const stage = document.createElement('div');
    stage.className = 'reel-chart';
    stage.setAttribute('aria-hidden', 'true');
    const px = REEL_PHONE_CARD_PX / 1000;
    stage.style.cssText = `position:fixed;left:-99999px;top:0;width:${(frame.W * px).toFixed(2)}px;`
      + `height:${(frame.H * px).toFixed(2)}px;margin:0;flex:none;pointer-events:none;`;
    // Beside the live chart, so it takes the same scoped colours and weights.
    host.parentElement.appendChild(stage);
    // The price window is the one on screen, held for this one draw: the
    // reader shares what they are looking at, not a re-fit of it. The clipped
    // flags ride along so the "ribbon ↑ 12%" tag still prints (reelScale).
    const nm = item.instrument_name, had = reel.lockY.has(nm), prev = reel.lockY.get(nm);
    const pending = viewPricePending.has(nm);
    reel.lockY.set(nm, { lo: ctx.sc.lo, hi: ctx.sc.hi, clipped: ctx.sc.clipped, maLo: ctx.sc.maLo, maHi: ctx.sc.maHi });
    try {
      stage.innerHTML = reelChartSvg(ctx.bundle, item, stage);
      reelMatchPhoneStrokes(stage);
    } catch (err) {
      stage.remove();
      throw err;
    } finally {
      if (had) reel.lockY.set(nm, prev); else reel.lockY.delete(nm);
      if (pending) viewPricePending.add(nm);
    }
    return stage;
  }

  // Render one card's chart to a PNG blob, with a caption strip so the picture
  // still says what it is once it has left the app.
  async function chartToPngBlob(name, liveHost) {
    if (!liveHost || !liveHost.querySelector('svg.reel-svg')) return null;
    // No stage (a chart with no painted context) falls back to the live chart.
    const frame = shareFrame(shareIsLandscape());
    const stage = shareStage(liveHost, frame);
    const host = stage || liveHost;
    const svg = host.querySelector('svg.reel-svg');
    if (!svg) { if (host !== liveHost) host.remove(); return null; }

    const vb = (svg.getAttribute('viewBox') || '0 0 1000 800').split(/\s+/).map(Number);
    const W = vb[2] || 1000, H = vb[3] || 800;
    // The picture is a black card: header band, the plot inset with rounded
    // corners on its own ground, footer band. The plot keeps its
    // aspect — it is scaled into the inset, never stretched.
    // K sizes the header and footer as a whole: they are laid out in a
    // 150- and 76-unit logical band (72 and 60 sideways) and drawn under ctx.scale(K), so every
    // font, pill and gap grows together and the plot keeps its full width.
    // From the stage, the picture is exactly the frame's shape: the stage's
    // box is whole CSS pixels, so its viewBox height can land a unit off the
    // frame's, and the plot takes up that sub-pixel difference (never the
    // picture). The fallback live chart keeps its own aspect.
    const { landscape, K, HEAD, FOOT, PAD } = frame, SCALE = 2;
    const CW = W - 2 * PAD;
    const CH = stage && W === frame.W ? frame.TOTAL - HEAD - FOOT : Math.round(H * CW / W);
    const TOTAL = HEAD + CH + FOOT;

    const clone = svg.cloneNode(true);
    const closes = (host._reelCtx && host._reelCtx.bundle.c || []).filter(c => c > 0);
    let ground;
    try {
    inlineSvgStyles(svg, clone);
    // Editing chrome is not part of the picture: the drag handles, their
    // invisible grab circles and tap targets, and the "zoom out to adjust" note
    // only exist while Draw is open. Removed AFTER the style walk, which pairs
    // live and cloned children by position.
    clone.querySelectorAll('.reel-ch-h, .reel-ch-grab, .reel-ch-hit, .reel-ch-note')
         .forEach(el => el.remove());
    // Its own size is the pixels it fills in the picture. At W x H it was half
    // that, and Safari may draw an SVG at its own size and stretch it: soft
    // lines and prices (user, 2026-12-27: "low quality, a little bit blurry").
    clone.setAttribute('width', CW * SCALE);
    clone.setAttribute('height', CH * SCALE);
    clone.setAttribute('preserveAspectRatio', 'none');
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

    // GROUND AND INK COME FROM THE CHART BOX ITSELF, never from :root.
    //
    // This used to fill --bg-card (#121211) and caption in --text-primary. That
    // was right while the plot was dark. Since the white plot ground (v271) the
    // ground is a CSS `background` on the .reel-chart DIV — not on the SVG — so
    // the serialized clone is transparent, and the bars, which inlineSvgStyles
    // correctly resolves to the #14140f ink chosen FOR a white panel, were being
    // painted onto a #121211 canvas. Near-black on near-black: the share button
    // emitted a plain black chart.
    //
    // Reading the live host's own computed value instead means the picture
    // cannot drift from the chart again. The header and footer are a separate
    // matter: they sit on the picture's own black (below), whatever the theme.
    // Read here, before the first await: the off-screen stage is removed below.
    const hcs    = getComputedStyle(host);
    ground = (hcs.backgroundColor && !/^rgba\(0, 0, 0, 0\)$|^transparent$/.test(hcs.backgroundColor))
                   ? hcs.backgroundColor : '#ffffff';
    } finally {
      if (host !== liveHost) host.remove();   // everything needed from it has been read
    }

    const url = 'data:image/svg+xml;charset=utf-8,' +
                encodeURIComponent(new XMLSerializer().serializeToString(clone));
    const img = await new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = url;
    });

    const cv = document.createElement('canvas');
    cv.width = W * SCALE; cv.height = TOTAL * SCALE;
    const ctx = cv.getContext('2d');
    ctx.scale(SCALE, SCALE);

    const item  = allData.find(d => d.instrument_name === name) || {};
    // Same rule as the card: on a chart view the signal is the signal
    // timeframe's and says so; 1H has no trend word.
    const _sig  = withSignalTf(() => item[f('primary_signal')] || '');
    const sig   = _sig && !SIGNAL_TFS.has(timeframe) ? `${_sig} (${TF_BY_CODE[tfPrefs.signals].label})` : _sig;
    // chartOnly first, for the reason in reelTrendlineHtml: a stale h4_ column
    // must not put a trend word on a shared 4H card that the app itself shows
    // no trend word for.
    const trend = (!tfMeta().chartOnly && item[f('close')] !== undefined && item[f('close')] !== '')
      ? effectiveTrend(item) : '';
    const full  = instName(name);

    // Black with white writing in both themes (user, 2026-12-26: "Kill that yellow
    // thing, man. Make it all black"; black over white from two pictures, 2026-12-27).
    // Green and red only say up or down.
    const PAPER = '#000000', TXT = '#ffffff', MUTED = '#a1a1aa', BUY = '#22c55e', SELL = '#ff5252';
    const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, system-ui, sans-serif';   // the app's
    const sideCol = _sig.startsWith('B') ? BUY : _sig.startsWith('S') ? SELL : TXT;

    const rr = (x, y, w, h, r) => {
      ctx.beginPath();
      if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);         ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    };
    const hexA = (hex, a) => {
      const n = parseInt(hex.slice(1), 16);
      return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
    };

    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, W, TOTAL);

    // Header band, in logical units under K. X0/XR still line up with the
    // plot's edges once scaled.
    ctx.save();
    ctx.scale(K, K);
    const X0 = (PAD + 8) / K, XR = (W - PAD - 8) / K;
    const Y0 = landscape ? 52 : 62;   // the row's baseline; upright a second row follows

    // Right block: last price and its 5-bar change, off the chart's own newest
    // candle, which follows the live price. They used to be the last data run's:
    // BTC read 49,303.86 above a chart tagged 49,677 (user, 2026-12-27: "They
    // should match").
    ctx.textBaseline = 'alphabetic';
    const n = closes.length, now = closes[n - 1];
    const priceStr = formatPrice(now || item[f('close')]);
    const roc      = n > 5 ? (now / closes[n - 6] - 1) * 100 : NaN;
    let rightW = 0;
    if (priceStr !== '--') {
      ctx.textAlign = 'right';
      ctx.fillStyle = TXT;
      ctx.font = `700 40px ${FONT}`;
      ctx.fillText(priceStr, XR, Y0);
      rightW = ctx.measureText(priceStr).width;
      if (!isNaN(roc)) {
        ctx.fillStyle = roc >= 0 ? BUY : SELL;
        ctx.font = `600 22px ${FONT}`;
        const rs = `${roc >= 0 ? '▲ +' : '▼ '}${roc.toFixed(1)}%  5 bars`;
        ctx.fillText(rs, landscape ? XR - rightW - 18 : XR, landscape ? Y0 : 96);
        const rsW = ctx.measureText(rs).width;
        rightW = landscape ? rightW + 18 + rsW : Math.max(rightW, rsW);
      }
      ctx.textAlign = 'left';
    }

    // Ticker, then the full name dimmed beside it — cut to fit the price block.
    ctx.fillStyle = TXT;
    ctx.font = `800 46px ${FONT}`;
    ctx.fillText(name, X0, Y0 + 2);
    const nameW = ctx.measureText(name).width;
    let chipX = X0 + nameW + 24;   // sideways the chips follow the name on its row
    if (full && full !== name) {
      ctx.fillStyle = MUTED;
      ctx.font = `400 24px ${FONT}`;
      const room = XR - rightW - 28 - (X0 + nameW + 14) - (landscape ? 560 : 0);
      let t = full;
      while (t.length > 1 && ctx.measureText(t).width > room) t = t.slice(0, -2) + '…';
      if (room > 40) { ctx.fillText(t, X0 + nameW + 14, Y0); chipX = X0 + nameW + 38 + ctx.measureText(t).width; }
    }

    // Chip row: timeframe · trend · signal.
    const pill = (x, text, o) => {
      ctx.font = `700 19px ${FONT}`;
      const w = ctx.measureText(text).width + 30, y = landscape ? Y0 - 28 : 100, h = 34;
      rr(x, y, w, h, h / 2);
      ctx.fillStyle = o.fill; ctx.fill();
      if (o.stroke) { rr(x + 0.75, y + 0.75, w - 1.5, h - 1.5, h / 2); ctx.strokeStyle = o.stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
      ctx.fillStyle = o.color;
      ctx.font = `700 19px ${FONT}`;
      ctx.fillText(text, x + 15, y + 24);
      return x + w + 10;
    };
    let px = landscape ? chipX : X0;
    px = pill(px, tfMeta().label.toUpperCase(), { fill: TXT, color: PAPER });
    if (trend) {
      const tc = trend === 'UPTREND' ? BUY : trend === 'DOWNTREND' ? SELL : MUTED;
      const arrow = trend === 'UPTREND' ? '▲ ' : trend === 'DOWNTREND' ? '▼ ' : '◆ ';
      px = pill(px, arrow + trend.charAt(0) + trend.slice(1).toLowerCase(),
                { fill: hexA(tc, 0.14), stroke: hexA(tc, 0.5), color: tc });
    }
    if (sig) pill(px, sig, { fill: sideCol, color: PAPER });
    ctx.restore();

    // The plot, inset on its own ground with rounded corners.
    ctx.save();
    rr(PAD, HEAD, CW, CH, 16);
    ctx.clip();
    ctx.fillStyle = ground;
    ctx.fillRect(PAD, HEAD, CW, CH);
    ctx.drawImage(img, PAD, HEAD, CW, CH);
    ctx.restore();

    // Footer: the app's mark and name on the left, the moment on the right.
    ctx.save();
    ctx.scale(K, K);
    const fy = (HEAD + CH) / K + (landscape ? 60 : 76) / 2 + 2;
    rr(X0, fy - 18, 36, 36, 10); ctx.fillStyle = TXT; ctx.fill();
    ctx.beginPath(); ctx.moveTo(X0 + 8, fy + 6); ctx.lineTo(X0 + 14.5, fy - 2); ctx.lineTo(X0 + 19.5, fy + 3); ctx.lineTo(X0 + 28, fy - 7);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = PAPER; ctx.lineWidth = 3.2; ctx.stroke();
    ctx.fillStyle = TXT;
    ctx.font = `700 26px ${FONT}`;
    ctx.fillText('SwingPulse', X0 + 48, fy + 9);

    const d = new Date(), MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const pad2 = n => String(n).padStart(2, '0');
    const stamp = `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()} · ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = MUTED;
    ctx.font = `500 20px ${FONT}`;
    ctx.fillText(stamp, XR, fy + 7);
    ctx.restore();

    return await new Promise(res => cv.toBlob(res, 'image/png'));
  }

  async function shareChartImage(name, host) {
    let blob;
    try { blob = await chartToPngBlob(name, host); }
    catch (_) { blob = null; }
    if (!blob) { if (host) reelHint(host, 'Could not render this chart'); return; }

    const file = new File([blob], `${name.replace(/[^\w.-]+/g, '_')}-${tfMeta().code}.png`,
                          { type: 'image/png' });

    showSharePreview(blob, file, name, host);
  }

  // The picture is shown BEFORE it goes anywhere: the image, then Share / Save /
  // Cancel. A side benefit: the share sheet now opens from a fresh tap. It used
  // to open at the end of an async render, by which time Safari can consider the
  // original tap spent and refuse navigator.share.
  function showSharePreview(blob, file, name, host) {
    const url = URL.createObjectURL(blob);
    const canShareFile = !!(navigator.canShare && navigator.canShare({ files: [file] }));
    const ov = document.createElement('div');
    ov.className = 'share-prev';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-label', 'Share preview');
    ov.innerHTML = `
      <div class="share-prev-img"><img alt="Preview of the shared ${escText(name)} chart"></div>
      <div class="share-prev-bar">
        <button type="button" class="share-prev-btn" data-sp="cancel">Cancel</button>
        <button type="button" class="share-prev-btn" data-sp="save">Save</button>
        ${canShareFile ? '<button type="button" class="share-prev-btn is-main" data-sp="share">Share</button>' : ''}
      </div>`;
    ov.querySelector('img').src = url;

    const close = () => {
      ov.remove();
      document.removeEventListener('keydown', onKey);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    };
    const onKey = e => { if (e.key === 'Escape') close(); };
    const save = () => {
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a); a.click(); a.remove();
      close();
      if (host) reelHint(host, 'Chart saved as ' + file.name);
    };

    ov.addEventListener('click', async e => {
      const btn = e.target.closest('[data-sp]');
      if (!btn) { if (e.target === ov) close(); return; }
      const act = btn.dataset.sp;
      if (act === 'cancel') return close();
      if (act === 'save')   return save();
      try {
        await navigator.share({ files: [file], title: `${name} · ${tfMeta().label}` });
        close();
      } catch (err) {
        if (!err || err.name !== 'AbortError') save();   // share refused → fall back to saving
      }
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(ov);
  }

  // ── Chart gestures: pan sideways, and drag the channel handles ───────
  //
  // ONE pointer handler does both. Which one you get is decided at the first
  // few pixels of movement and then LOCKED for the gesture:
  //   * started on a channel handle (edit mode only) → drag that handle
  //   * mostly horizontal                            → pan through history
  //   * mostly vertical                              → let the reel scroll
  // The axis lock is what makes this usable on a phone. Without it a slightly
  // diagonal flick either scrolls the feed when you meant to pan, or eats the
  // scroll when you meant to leave.
  const REEL_AXIS_LOCK_PX = 7;

  // How far the price scale may be stretched or pinched, as a multiple of the
  // visible slice's own high-to-low range. Past roughly this the chart has
  // stopped being readable in either direction — expanded, one bar fills the
  // panel and there is no context; pinched, every bar is a flat line on the
  // mid. Stops rather than limits: they are only reached by deliberately
  // dragging into them, and a double-tap resets.
  const REEL_Y_ZOOM_MAX = 24;

  // High-to-low of the bars actually on screen. This is the ABSOLUTE reference
  // the zoom stops are measured against — measuring against the current window
  // instead would let repeated drags compound past any bound.
  function reelPriceExtent(b) {
    let lo = Infinity, hi = -Infinity;
    for (const v of b.l) if (v != null && v < lo) lo = v;
    for (const v of b.h) if (v != null && v > hi) hi = v;
    if (!isFinite(lo) || !isFinite(hi)) return null;
    const span = hi - lo;
    return span > 0 ? { lo, hi, span } : null;
  }

  // Two-finger pinch. The axis strips are a drag, which works with a mouse and
  // on a phone, but "pinch" on a touch screen means two fingers and that is
  // what a reader reaches for first — so this is the same two zooms driven by
  // how far apart the fingers are.
  //
  // The axes are independent: the HORIZONTAL spread drives the bar count and
  // the VERTICAL spread drives the price window, each measured against the
  // spread at the moment the second finger landed. Pinch sideways and only
  // time changes; pinch up and down and only price does; pinch diagonally and
  // both move, by their own amounts. An axis the fingers barely span is left
  // alone — dividing by a few pixels of noise would send the chart flying.
  function reelApplyPinch(host, ctx, base, pair) {
    const [a, b] = pair;
    const sx = Math.abs(a.x - b.x), sy = Math.abs(a.y - b.y);
    const MIN_SPREAD = 24;
    let changed = false;

    // Fingers apart = zoom in = FEWER bars over the same width.
    if (base.dx0 >= MIN_SPREAD && sx >= 1) {
      const n = reelMaxBars(ctx.bundle, ctx.name);
      let bars = Math.round(base.bars * (base.dx0 / sx));
      bars = Math.min(Math.max(bars, REEL_MIN_WINDOW_BARS), n);
      if (bars === reelWindowBars(ctx.bundle, ctx.name)) {
        if (bars >= n && sx < base.dx0) reelZoomLimitHint(host, n, 'out');
      } else {
        if (bars === reelDefaultBars(ctx.bundle, ctx.name)) reel.tzoom.delete(ctx.name);
        else                                                reel.tzoom.set(ctx.name, bars);
        reelSetPan(ctx.name, reelPanOf(ctx.name, ctx.bundle), ctx.bundle);
        changed = true;
      }
    }

    // Fingers apart = zoom in = LESS price over the same height.
    if (base.dy0 >= MIN_SPREAD && sy >= 1) {
      const mid = (base.hi + base.lo) / 2;
      let span  = (base.hi - base.lo) * (base.dy0 / sy);
      if (base.ext) {
        span = Math.min(Math.max(span, base.ext.span / REEL_Y_ZOOM_MAX),
                        base.ext.span * REEL_Y_ZOOM_MAX);
      }
      if (isFinite(span) && span > 0) {
        const cur = reel.lockY.get(ctx.name);
        if (!cur || Math.abs((cur.hi - cur.lo) - span) > span * 1e-6) {
          reel.lockY.set(ctx.name, { lo: mid - span / 2, hi: mid + span / 2, _userY: true });
          changed = true;
        }
      }
    }
    return changed;
  }

  // Why a time zoom just did nothing. The bundle is a fixed 520 bars, and the
  // DEFAULT view is all of them — so "zoom out" has nowhere to go until you
  // have zoomed in first, which reads as a broken gesture rather than a limit.
  // Throttled: this is called from a pointermove, and reelHint re-arms its own
  // timer on every call.
  // Silent since 2026-09-15: the user asked for the black message bubbles over
  // the chart to go. Reaching a zoom limit simply stops the zoom.
  function reelZoomLimitHint(host, n, dir) {}

  // Apply a drag of `dx` CSS pixels to the time window captured at grab time.
  // Exponential, so the same travel is the same ratio wherever you start, and
  // scaled by the host's WIDTH so a card and a full-screen panel feel the same.
  //
  // Drag LEFT to zoom in (fewer, wider bars), RIGHT to zoom out. That is the
  // opposite of the price scale, where up zooms in, and it is the right way
  // round: you are dragging the timeline itself, and pulling it left drags
  // later dates toward you, which is what zooming in on the recent end does.
  //
  // The right edge of the window does not move: `pan` counts bars back from the
  // newest, so holding it fixed while the width changes adds and removes bars
  // on the LEFT. That is what makes the zoom feel anchored instead of sliding
  // the chart sideways as it scales. The pan is re-clamped afterwards because
  // a wider window has less history left to scroll back through.
  function reelApplyTZoom(host, ctx, grab, dx) {
    const wPx = host.getBoundingClientRect().width || 0;
    const K   = Math.max(140, wPx * 0.9);
    const n   = reelMaxBars(ctx.bundle, ctx.name);
    let bars  = grab.bars * Math.exp(dx / K);
    bars = Math.min(Math.max(Math.round(bars), REEL_MIN_WINDOW_BARS), n);
    if (bars === reelWindowBars(ctx.bundle, ctx.name)) {
      // Zooming OUT from the default does nothing, and it is not obvious why:
      // the default view is ALREADY the whole bundle, so there is no more chart
      // to reveal. Say so rather than letting the gesture read as broken —
      // this is the same failure the pan hint covers for the same reason.
      if (bars >= n && dx > 0)  reelZoomLimitHint(host, n, 'out');
      if (bars <= REEL_MIN_WINDOW_BARS && dx < 0) reelZoomLimitHint(host, n, 'in');
      return false;
    }
    // Clear the override only when it lands back on the DEFAULT window, not on
    // the whole bundle. Those used to be the same number; since the bundle
    // carries more than a card opens with, deleting at full width snapped the
    // chart straight back to 520 bars — zooming all the way out undid itself.
    if (bars === reelDefaultBars(ctx.bundle, ctx.name)) reel.tzoom.delete(ctx.name);
    else                                                reel.tzoom.set(ctx.name, bars);
    reelSetPan(ctx.name, reelPanOf(ctx.name, ctx.bundle), ctx.bundle);   // re-clamp, never widen
    return true;
  }

  // Shift the price window by a drag of `dy` CSS pixels, so the chart can be
  // moved up and down and not only sideways. Pixels are converted through the
  // window's own price-per-pixel, which is what keeps the content stuck to the
  // finger at any zoom.
  //
  // Clamped to keep the data reachable: the window's centre may wander up to
  // three quarters of the visible bar range beyond the highest high or lowest
  // low, which is enough to park price at the very top or bottom of the panel
  // and no further. Without it a flick sends the chart somewhere with nothing
  // in it and no obvious way back.
  //
  // On a price scale squeezed well past the bars' own range that was not far
  // enough: the window is many times taller than the bars, so three quarters
  // of the bars' range moved them only a little, and they stopped part of the
  // way up the panel (user, 2026-12-06, NVDA Yearly squeezed: the chart would
  // not move down any further). The limit is now also half the window less a
  // margin, so the highest high can come down to just above the bottom edge
  // and the lowest low up to just below the top, on every timeframe.
  function reelApplyYPan(host, ctx, grab, dy) {
    const plotPx = plotPixelHeight(host, ctx.L);
    if (!plotPx) return false;
    const span = grab.hi - grab.lo;
    // Drag DOWN and the paper comes with you: higher prices arrive from above,
    // so the window moves UP in price.
    let mid = (grab.hi + grab.lo) / 2 + dy * (span / plotPx);

    if (grab.ext) {
      const pad = Math.max(grab.ext.span * 0.75, span * 0.45);
      // ...and a pan may bring 0 just inside the bottom edge.
      mid = Math.min(Math.max(mid, Math.min(grab.ext.lo - pad, span * 0.45)), grab.ext.hi + pad);
    }
    if (!isFinite(mid)) return false;

    const cur = reel.lockY.get(ctx.name);
    if (cur && Math.abs((cur.hi + cur.lo) / 2 - mid) < span * 1e-6) return false;
    reel.lockY.set(ctx.name, { lo: mid - span / 2, hi: mid + span / 2, _userY: true });
    return true;
  }

  // Apply a drag of `dy` CSS pixels to the price window captured at grab time.
  // Returns true if the window changed.
  //
  // Exponential, not linear: the same finger travel gives the same RATIO of
  // zoom wherever you start from, so a chart that is already stretched does not
  // suddenly become twice as touchy. `K` is tied to the host's own height so
  // the gesture feels identical on a reel card and full screen — the same
  // fraction of the panel travelled is the same amount of zoom, which is what
  // "it should work expanded and not expanded" has to mean in practice.
  function reelApplyYZoom(host, ctx, grab, dy) {
    const hPx = host.getBoundingClientRect().height || 0;
    const K   = Math.max(120, hPx * 0.8);
    // Drag UP (dy negative) -> factor < 1 -> a NARROWER price window over the
    // same pixels -> taller bars. Drag down pinches. Matches the price scale on
    // every other chart the reader uses.
    const factor = Math.exp(dy / K);
    const mid    = (grab.hi + grab.lo) / 2;
    let   span   = (grab.hi - grab.lo) * factor;

    if (grab.ext) {
      // Zooming OUT may always go far enough to show 0 (user, 2026-11-01): on
      // a 25,000 index a month of 1H bars spans ~1,000 points, and 24x that
      // stopped well short of zero.
      span = Math.min(Math.max(span, grab.ext.span / REEL_Y_ZOOM_MAX),
                      Math.max(grab.ext.span * REEL_Y_ZOOM_MAX, grab.ext.hi * 2.2));
    }
    if (!isFinite(span) || span <= 0) return false;

    const cur = reel.lockY.get(ctx.name);
    if (cur && Math.abs((cur.hi - cur.lo) - span) < span * 1e-6) return false;
    // _userY marks a window the READER chose, as against the provisional one a
    // pan takes or the one full screen imposes to keep bar shape. chartFullClose
    // reads it to decide whether to carry the zoom back to the card.
    reel.lockY.set(ctx.name, { lo: mid - span / 2, hi: mid + span / 2, _userY: true });
    return true;
  }

  // A one-line note over the chart, for the case where a gesture correctly does
  // nothing and the reason is not on screen. Auto-clears; never stacks.
  function reelHint(host, text) {
    let el = host.querySelector('.reel-hint');
    if (!el) {
      el = document.createElement('div');
      el.className = 'reel-hint';
      host.appendChild(el);
    }
    el.textContent = text;
    clearTimeout(host._hintTimer);
    host._hintTimer = setTimeout(() => { if (el.parentNode) el.remove(); }, 2200);
  }

  function reelSvgPoint(host, ev) {
    const svg = host.querySelector('svg.reel-svg');
    const ctx = host._reelCtx;
    if (!svg || !ctx) return null;
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return {
      x: (ev.clientX - r.left) / r.width  * ctx.L.W,
      y: (ev.clientY - r.top)  / r.height * ctx.L.H,
      pxPerUnit: r.width / ctx.L.W,
    };
  }

  // MAGNIFIER ON LONG PRESS (user, 2026-11-17: "add a magnifying glass when
  // I long press on the chart that moves with my finger"). Full screen only:
  // a card's vertical drag belongs to the feed's scroll (touch-action pan-y),
  // which would cancel the press as soon as the finger moved up or down.
  // Holding still for REEL_LOUPE_MS opens a round lens (280px at 1.8x since
  // 2026-11-25; it was 140px, then 190px at 2.2x, then 240px) above the
  // finger, showing REEL_LOUPE_ZOOM times larger the chart UNDER THE LENS
  // (user, 2026-11-25: "misaligned ... i have to go up a lot to see bars that
  // are not even high"): until then it showed the point under the fingertip,
  // 154px below the glass, so a bar seen through the lens was not the bar
  // behind it. The red cross-hair and the price and bar date read the point
  // behind the lens centre. It follows the finger until release; the chart
  // does not pan meanwhile. The lens is a copy of the chart's SVG made once
  // per press, inside the chart box so the chart's styles apply.
  // The price and date are written along the curve of the glass, on top of
  // it (user, 2026-11-25: "Put the information on top of the glass and let
  // the info follow the curve of the glass"; it was a pill under the glass):
  // an SVG text on an arc just outside the rim. Near the top of the chart,
  // where that arc would be off the chart, it runs along the bottom instead.
  const REEL_LOUPE_MS = 450, REEL_LOUPE_R = 140, REEL_LOUPE_ZOOM = 1.8, REEL_LOUPE_GAP = 50;
  const REEL_LOUPE_ARC_M = 30;   // room around the glass for the arc text
  function reelLoupeArcSvg(R) {
    const M = REEL_LOUPE_ARC_M, c = R + M, S = 2 * c, rt = R + 7, rb = R + 18;
    // Top: left to right over the top (baseline outside the rim, letters
    // outward). Bottom: left to right under the bottom (letters inward, so
    // the baseline sits further out).
    return `<svg class="reel-loupe-arc" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">`
      + `<path id="reelLoupeArcTop" d="M ${c - rt} ${c} A ${rt} ${rt} 0 0 1 ${c + rt} ${c}" fill="none"/>`
      + `<path id="reelLoupeArcBot" d="M ${c - rb} ${c} A ${rb} ${rb} 0 0 0 ${c + rb} ${c}" fill="none"/>`
      + '<text class="reel-loupe-read"><textPath href="#reelLoupeArcTop" startOffset="50%" text-anchor="middle"></textPath></text>'
      + '</svg>';
  }
  function reelLoupeEnd(host) { host.querySelectorAll(':scope > .reel-loupe').forEach(l => l.remove()); }
  function reelLoupeMove(host, cx, cy) {
    const svg = host.querySelector('svg.reel-svg'), ctx = host._reelCtx;
    if (!svg || !ctx) return;
    let lens = host.querySelector(':scope > .reel-loupe');
    if (!lens) {
      lens = document.createElement('div');
      lens.className = 'reel-loupe';
      lens.setAttribute('aria-hidden', 'true');
      const copy = svg.cloneNode(true);
      copy.removeAttribute('id');
      copy.style.width = '100%'; copy.style.height = '100%';
      lens.innerHTML = '<div class="reel-loupe-glass"><div class="reel-loupe-inner"></div></div>' + reelLoupeArcSvg(REEL_LOUPE_R);
      lens.querySelector('.reel-loupe-inner').appendChild(copy);
      host.appendChild(lens);
    }
    const hr = host.getBoundingClientRect(), sr = svg.getBoundingClientRect();
    if (!sr.width || !sr.height) return;
    const Z = REEL_LOUPE_ZOOM, R = REEL_LOUPE_R;
    // The lens centre sits straight above the finger, clear of it, and is
    // the point it magnifies. Near the top of the chart it stops at the top
    // edge (half the glass still shows); near a side it runs off the screen
    // rather than slide sideways, so the centre always stays over its point.
    const fx = cx - hr.left, fy = cy - hr.top;
    const cxL = fx, cyL = Math.max(0, fy - R - REEL_LOUPE_GAP);
    lens.style.transform = `translate(${(cxL - R).toFixed(1)}px, ${(cyL - R).toFixed(1)}px)`;
    const px = Math.max(0, Math.min(sr.width, hr.left + cxL - sr.left));
    const py = Math.max(0, Math.min(sr.height, hr.top + cyL - sr.top));
    const inner = lens.querySelector('.reel-loupe-inner');
    inner.style.width = (sr.width * Z) + 'px';
    inner.style.height = (sr.height * Z) + 'px';
    inner.style.transform = `translate(${(R - px * Z).toFixed(1)}px, ${(R - py * Z).toFixed(1)}px)`;
    // Price and bar date behind the lens centre.
    const { L, sc, bw } = ctx;
    const xv = px / sr.width * L.W, yv = py / sr.height * L.H;
    const parts = [];
    if (yv >= L.py0 && yv <= L.py1) { const p = sc.inv(yv); if (isFinite(p)) parts.push(formatPrice(p)); }
    const n = ctx.b && ctx.b.c ? ctx.b.c.length : 0, i = Math.round((xv - L.x0 - bw / 2) / bw);
    if (bw > 0 && i >= 0 && i < n) { const d = reelDateForBarIndex(ctx.b, i); if (d) parts.push(String(d).replace('T', ' ').slice(0, 16)); }
    const read = lens.querySelector('.reel-loupe-read'), tp = read.firstChild;
    tp.textContent = parts.join('  ·  ');
    tp.setAttribute('href', cyL - R - REEL_LOUPE_ARC_M < 0 ? '#reelLoupeArcBot' : '#reelLoupeArcTop');
    read.style.display = parts.length ? '' : 'none';
  }

  // LONG PRESS: MAGNIFIER OR TIME LINE (user, 2026-12-14: "Add a vertical line
  // onto the chart ... it's going to compete with the magnifying glass ... Tap
  // 1 ... tap 2, and it switches ... 1 will be for the magnifying glass, and the
  // other one is to see time ... it must show me the year and the month").
  // Single and double taps on the chart are already taken (open / select a
  // drawing; snap back to the newest bar), so the switch is a button in the
  // corner where the price scale meets the date row: a tap flips what the long
  // press shows. Full screen only, like the magnifier; kept on this device.
  // The third tap is a dashed cross with the price and the time (user,
  // 2026-12-23: "At the third press button that gives me a cross. A dashed
  // cross. Like it shows me price and time"); a fourth is the magnifier again.
  const PRESS_MODE_KEY = 'sp-press-mode', PRESS_MODES = ['loupe', 'time', 'cross'];
  let pressMode = 'loupe';
  try { const m = localStorage.getItem(PRESS_MODE_KEY); if (PRESS_MODES.includes(m)) pressMode = m; } catch (_) { /* preference */ }
  function pressModeSet(m) {
    pressMode = PRESS_MODES.includes(m) ? m : 'loupe';
    try { localStorage.setItem(PRESS_MODE_KEY, pressMode); } catch (_) { /* preference */ }
    document.querySelectorAll('.reel-press-mode').forEach(pressModeBtnSync);
  }
  // The icons are CSS masks (style.css), not <svg>: the chart host holds one
  // SVG, the chart, and checks find it as `.reel-chart svg`.
  const PRESS_ICON = '<span class="reel-press-ico" aria-hidden="true"></span>';
  // The cross stands clear above the finger, as the magnifier does, and reads
  // the point it stands on (user, 2026-12-25: "must be not on my finger").
  const REEL_CROSS_GAP = 80;
  const pressModeLabel = () => ({
    time: 'Long press shows the time line. Tap for the price and time cross',
    cross: 'Long press shows the price and time cross. Tap for the magnifier',
  }[pressMode] || 'Long press shows the magnifier. Tap for the time line');
  function pressModeBtnSync(b) {
    b.classList.toggle('is-time', pressMode === 'time');
    b.classList.toggle('is-cross', pressMode === 'cross');
    b.setAttribute('aria-label', pressModeLabel());
    b.title = pressModeLabel();
  }
  // On the date row, raised clear of the see-through footer; as wide as the price scale (from the layout that
  // drew them). Hidden outside full screen by CSS, where there is no long press.
  function reelPressModeBtnHtml(L) {
    const st = `top:calc(${(L.dateY / L.H * 100).toFixed(2)}% - 30px);width:${(((L.W - L.x1) / L.W) * 100).toFixed(2)}%`;
    const on = pressMode === 'loupe' ? '' : ` is-${pressMode}`;
    return `<button type="button" class="reel-act reel-press-mode${on}" data-act="press-mode" style="${st}" aria-label="${pressModeLabel()}" title="${pressModeLabel()}">${PRESS_ICON}</button>`;
  }
  // The date under the time line: always the month and year. Daily adds the
  // weekday and day; the intraday charts the day and the hour, in SAST (the user's zone;
  // the feed's bar times are UTC). Yearly is the year alone.
  function reelTimeLineLabel(raw, tf) {
    const t = reelParseTs(raw);
    if (!isFinite(t)) return '';
    const d = new Date(t);
    if (tf === 'Y') return String(d.getUTCFullYear());
    if (tf === 'M') return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    if (INTRADAY_TFS.has(tf)) {
      const z = { timeZone: 'Africa/Johannesburg' };
      return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...z })
        + ' · ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, ...z }) + ' SAST';
    }
    return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  function reelTimeLineEnd(host) { host.querySelectorAll(':scope > .reel-tline').forEach(l => l.remove()); }
  // A vertical line through the bar under the finger, from the top of the plot
  // to the date row, and that bar's date in a pill on the date row. It snaps to
  // bar centres and follows the finger sideways until release. The cross is the
  // same line with a level one REEL_CROSS_GAP above the finger (`cy`) and its
  // price on the price scale.
  function reelTimeLineMove(host, cx, cy = null) {
    const svg = host.querySelector('svg.reel-svg'), ctx = host._reelCtx;
    if (!svg || !ctx || !ctx.b || !(ctx.bw > 0)) return;
    const hr = host.getBoundingClientRect(), sr = svg.getBoundingClientRect();
    if (!sr.width || !sr.height) return;
    const { L, bw } = ctx, n = ctx.b.c ? ctx.b.c.length : 0;
    const kx = sr.width / L.W, ky = sr.height / L.H;
    const xv = Math.max(0, Math.min(L.x1, (cx - sr.left) / kx));
    let i = Math.round((xv - L.x0 - bw / 2) / bw);
    const xOf = k => L.x0 + k * bw + bw / 2;
    if (xOf(i) > L.x1) i -= 1;
    if (xOf(i) < 0) i += 1;
    // The empty space ahead of the newest bar still has dates (projected with
    // the bars' own spacing, as a drawing's anchor there is).
    const raw = n ? reelDateForBarIndex(ctx.b, i) : null;
    const text = raw ? reelTimeLineLabel(raw, timeframe) : '';
    let el = host.querySelector(':scope > .reel-tline');
    if (!el) {
      el = document.createElement('div');
      el.className = 'reel-tline';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<div class="reel-tline-bar"></div><div class="reel-tline-date"></div>'
        + (cy == null ? '' : '<div class="reel-tline-level"></div><div class="reel-tline-price"></div>');
      host.appendChild(el);
    }
    const x = sr.left - hr.left + xOf(i) * kx;
    const top = sr.top - hr.top + L.py0 * ky, dateMid = sr.top - hr.top + (L.dateY - 4) * ky;
    const bar = el.querySelector('.reel-tline-bar'), pill = el.querySelector('.reel-tline-date');
    bar.style.transform = `translate(${x.toFixed(1)}px, ${top.toFixed(1)}px)`;
    bar.style.height = Math.max(0, dateMid - top).toFixed(1) + 'px';
    pill.textContent = text;
    pill.style.display = text ? '' : 'none';
    // Centred on the line, kept inside the plot (left of the price scale).
    const pw = pill.offsetWidth, plotR = sr.left - hr.left + L.x1 * kx;
    const px = Math.max(2, Math.min(plotR - pw - 2, x - pw / 2));
    pill.style.transform = `translate(${px.toFixed(1)}px, ${(dateMid - pill.offsetHeight / 2).toFixed(1)}px)`;
    el.dataset.bar = String(i);
    const level = el.querySelector('.reel-tline-level');
    if (!level || cy == null) return;
    const yv = Math.max(L.py0, Math.min(L.py1, (cy - REEL_CROSS_GAP - sr.top) / ky)), y = sr.top - hr.top + yv * ky, price = ctx.sc.inv(yv);
    const left = sr.left - hr.left + L.x0 * kx, tag = el.querySelector('.reel-tline-price');
    level.style.transform = `translate(${left.toFixed(1)}px, ${y.toFixed(1)}px)`;
    level.style.width = Math.max(0, plotR - left).toFixed(1) + 'px';
    tag.textContent = isFinite(price) ? reelFmtPrice(price) : '';
    tag.style.display = tag.textContent ? '' : 'none';
    // On the price scale, against its right edge.
    tag.style.transform = `translate(${(sr.right - hr.left - tag.offsetWidth - 1).toFixed(1)}px, ${(y - tag.offsetHeight / 2).toFixed(1)}px)`;
  }

  function reelWireChart(host) {
    if (host.dataset.gestureWired) return;
    host.dataset.gestureWired = '1';

    let mode = null;         // null | 'pan' | 'handle' | 'scroll' | 'yzoom'
    let handle = null;       // 'a' | 'b' | 'u' | 'd'
    let chIdx = -1;          // which channel the grabbed handle belongs to
    let moveStart = null;    // move handle: {orig, fi0, p0} captured at grab
    let tapPick = null;      // a line touched at pointerdown; selected only if it stays a tap
    const TAP_SLOP_PX = 8, TAP_MAX_MS = 600;
    let sx = 0, sy = 0, downAt = 0, startPan = 0, pid = null, raf = 0;
    let grab = null;         // price window captured when the scale was grabbed
    // Every finger currently down, so a second one can turn the gesture into a
    // pinch. Keyed by pointerId; the values are updated in place on move.
    const pts = new Map();
    let pinch = null;        // spreads + windows captured when the 2nd finger landed
    let holdTimer = 0;       // long press -> magnifier (reelLoupeMove) or time line (reelTimeLineMove)
    let pressKind = 'loupe'; // which of the three this press opened (pressMode when it opened)
    const holdCancel = () => { if (holdTimer) { clearTimeout(holdTimer); holdTimer = 0; } };
    const pressMove = (x, y) => (pressKind === 'loupe' ? reelLoupeMove(host, x, y) : reelTimeLineMove(host, x, pressKind === 'cross' ? y : null));

    // Coalesce redraws to one per frame. rAF is the right scheduler while the
    // page is visible, but a backgrounded or hidden tab never runs it — and a
    // drag that silently stops following the finger is worse than a slightly
    // coarser one, so a timeout takes over if the frame never arrives.
    const schedule = () => {
      if (raf) return;
      const run = () => { if (!raf) return; cancelAnimationFrame(raf); raf = 0; reelRepaint(host); };
      raf = requestAnimationFrame(run);
      setTimeout(run, 60);
    };

    // A finger or the mouse is on this chart (reelRepaintLiveForming waits).
    host._reelBusy = () => pts.size > 0;
    host.addEventListener('pointerdown', ev => {
      const ctx = host._reelCtx;
      if (!ctx) return;
      // The "positions hidden" tag is a button, not part of the plot: its tap
      // must not start a pan or select a drawing.
      if (ev.target.closest && ev.target.closest('.reel-pos-hidden, .reel-press-mode')) return;
      reelSyncGestureState(ctx);
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

      // Second finger down: whatever this was becomes a pinch. A channel
      // handle is the exception — that drag is a deliberate edit and a stray
      // second touch must not turn it into a zoom.
      holdCancel();
      if (pts.size === 2 && mode !== 'handle' && mode !== 'loupe') {
        const pair = [...pts.values()];
        mode  = 'pinch';
        pinch = {
          dx0:  Math.abs(pair[0].x - pair[1].x),
          dy0:  Math.abs(pair[0].y - pair[1].y),
          bars: reelWindowBars(ctx.bundle, ctx.name),
          lo:   ctx.sc.lo, hi: ctx.sc.hi,
          ext:  reelPriceExtent(ctx.b),
        };
        host.classList.add('is-pinching');
        try { host.setPointerCapture(ev.pointerId); } catch (_) {}
        return;
      }

      if (pid !== null) return;
      pid = ev.pointerId;
      sx = ev.clientX; sy = ev.clientY; downAt = Date.now();
      startPan = reelPanOf(ctx.name, ctx.bundle);
      mode = null; handle = null;
      // Capture the price window as it stands right now. If this becomes a pan
      // that is the view we hold; if it turns out to be a scroll or a handle
      // drag, it is dropped again on pointerup.
      if (!reel.lockY.has(ctx.name)) {
        reel.lockY.set(ctx.name, { lo: ctx.sc.lo, hi: ctx.sc.hi, _provisional: true });
      }

      // A grab on the price scale wins immediately and is settled here, not on
      // the first move: the whole gesture is vertical, so the usual
      // horizontal-or-vertical decision would read it as a scroll and hand it
      // to the reel. Nothing is written to lockY yet — a TAP on the scale must
      // still fall through to opening the instrument, so the window is only
      // committed once the finger actually travels.
      // One grab serves every mode: the price window, the bar count and the
      // data extent as they stood the moment the finger landed. Every gesture
      // is measured from HERE rather than from the last frame, so nothing
      // compounds and a drag back to where it started lands where it started.
      grab = { lo: ctx.sc.lo, hi: ctx.sc.hi,
               bars: reelWindowBars(ctx.bundle, ctx.name),
               ext: reelPriceExtent(ctx.b), moved: false };

      if (ev.target && ev.target.dataset && ev.target.dataset.tgrip) {
        mode = 'tzoom';
        try { host.setPointerCapture(pid); } catch (_) {}
        return;
      }

      if (ev.target && ev.target.dataset && ev.target.dataset.ygrip) {
        mode = 'yzoom';
        // Capture keeps the drag alive after the first repaint, which rebuilds
        // the strip the pointer went down on. Guarded because it throws for a
        // pointer the browser no longer considers active — and an exception
        // here would abandon the gesture half-armed, leaving the chart
        // unresponsive until the next reload.
        try { host.setPointerCapture(pid); } catch (_) {}
        // Deliberately NO preventDefault here. It is what the handle branch
        // below does, and on the scale it broke both of the gestures that are
        // supposed to keep working: preventDefault on pointerdown suppresses
        // the synthesized click and dblclick, so a double-tap on the scale
        // stopped resetting the view and a single tap stopped opening the
        // instrument. Scrolling is already held off by `touch-action: none` on
        // the strip, and the drag itself calls preventDefault on the first
        // move — by which point we know it is a drag and not a tap.
        return;
      }

      // TAP A DRAWING TO SELECT IT (2026-09-11). Lock, Unlock and Clear act on
      // the ACTIVE drawing, and until now the only way to change which one that
      // was is to grab a handle — so on a chart carrying three drawings the
      // buttons silently meant the last one added. Touching any part of a line
      // now makes it active and opens editing, so its handles appear where you
      // just touched. Deliberately does NOT claim the gesture: no capture, no
      // preventDefault, no mode — a drag that happens to start on a line still
      // pans the chart exactly as it did before.
      //
      // ON A REAL TAP ONLY (2026-09-15). This used to select on pointerDOWN, so
      // a pan that merely started on a line — they are fat tap targets —
      // opened Draw mode and the properties pop-up in the middle of scrolling
      // the chart. Now the line is only remembered here, and finish() selects
      // it if the finger came up where it went down, quickly, without the
      // gesture having become a pan, a scroll or a handle drag.
      const _di = ev.target && ev.target.dataset ? ev.target.dataset.di : undefined;
      tapPick = (_di !== undefined && _di !== '' && !isNaN(+_di))
        ? { di: +_di, x: ev.clientX, y: ev.clientY, t: Date.now() } : null;

      // A finger held still opens the magnifier (full screen only; see
      // reelLoupeMove). A handle grab below claims the gesture first.
      if (host.closest('#chartFull') && !(reel.editing === ctx.name && ev.target && ev.target.dataset && ev.target.dataset.h)) {
        const hp = pid;
        holdTimer = setTimeout(() => {
          holdTimer = 0;
          if (pid !== hp || mode !== null || pts.size !== 1) return;
          // 'loupe' is the held-finger mode for both: no pan, no pinch, no
          // tap on release. pressKind says which of the two it draws.
          mode = 'loupe';
          pressKind = pressMode;
          tapPick = null;
          try { host.setPointerCapture(pid); } catch (_) {}
          host.classList.add('is-loupe');
          const at = pts.get(pid);
          if (at) pressMove(at.x, at.y);
        }, REEL_LOUPE_MS);
      }

      // A handle grab wins immediately — no axis lock, because dragging a
      // handle straight up is a legitimate gesture and must not scroll away.
      if (reel.editing === ctx.name && ev.target && ev.target.dataset && ev.target.dataset.h) {
        mode = 'handle';
        handle = ev.target.dataset.h;
        // Grabbing any handle makes that channel the active one, so Lock and
        // Clear act on the channel you were just touching rather than on
        // whichever happened to be added last.
        chIdx = +ev.target.dataset.ci;
        if (!isNaN(chIdx)) setActiveIdx(ctx.name, chIdx);
        moveStart = null;
        ladderScaleDrag = String(handle).startsWith('ls:') ? { idx: chIdx, k: +String(handle).slice(3) } : null;
        if (handle === 'm') {
          const pt0 = reelSvgPoint(host, ev);
          const d0  = channelsFor(ctx.name)[chIdx];
          if (pt0 && d0) moveStart = {
            orig: JSON.parse(JSON.stringify(d0)),
            fi0:  (pt0.x - ctx.L.x0 - ctx.bw / 2) / ctx.bw,
            p0:   ctx.sc.inv(pt0.y),
          };
        }
        host.setPointerCapture(pid);
        ev.preventDefault();
      }
    });

    host.addEventListener('pointermove', ev => {
      const ctx = host._reelCtx;
      if (!ctx) return;
      const tracked = pts.get(ev.pointerId);
      if (tracked) { tracked.x = ev.clientX; tracked.y = ev.clientY; }

      // A pinch is driven by BOTH fingers, so it is handled before the
      // primary-pointer filter below — the second finger's moves would
      // otherwise be dropped and the gesture would follow one finger only.
      if (mode === 'pinch') {
        ev.preventDefault();
        if (pts.size >= 2 && reelApplyPinch(host, ctx, pinch, [...pts.values()].slice(0, 2))) schedule();
        return;
      }

      if (ev.pointerId !== pid) return;
      const dx = ev.clientX - sx, dy = ev.clientY - sy;

      if (holdTimer && Math.hypot(dx, dy) > TAP_SLOP_PX) holdCancel();
      if (mode === 'loupe') { ev.preventDefault(); pressMove(ev.clientX, ev.clientY); return; }

      if (mode === 'yzoom') {
        ev.preventDefault();
        if (!grab.moved) {
          if (Math.abs(dy) < 2) return;    // a tap with a shiver is still a tap
          grab.moved = true;
          // The class goes on the HOST, not the grip: every repaint of this
          // drag rebuilds the grip from scratch, so a class set on it would
          // survive exactly one frame.
          host.classList.add('is-yzooming');
        }
        if (reelApplyYZoom(host, ctx, grab, dy)) schedule();
        return;
      }

      if (mode === 'tzoom') {
        ev.preventDefault();
        if (!grab.moved) {
          if (Math.abs(dx) < 2) return;
          grab.moved = true;
          host.classList.add('is-tzooming');
        }
        if (reelApplyTZoom(host, ctx, grab, dx)) schedule();
        return;
      }

      if (mode === null) {
        if (Math.abs(dx) < REEL_AXIS_LOCK_PX && Math.abs(dy) < REEL_AXIS_LOCK_PX) return;
        // Full screen has no feed behind it, so nothing else wants a vertical
        // drag and every direction can pan. On a CARD a straight vertical drag
        // still belongs to the reel's scrolling — but a drag that starts
        // sideways is ours, and from that point it may go anywhere, which is
        // what makes the chart draggable around the panel without taking the
        // scroll gesture away.
        const freeVertical = !!host.closest('#chartFull');
        mode = (freeVertical || Math.abs(dx) > Math.abs(dy)) ? 'pan' : 'scroll';
        if (mode === 'pan') {
          host.setPointerCapture(pid);
          host.classList.add('is-panning');
        }
      }
      if (mode === 'scroll') return;         // the feed keeps it
      ev.preventDefault();

      if (mode === 'pan') {
        // Drag RIGHT walks back through history, the way every chart behaves.
        const lk = reel.lockY.get(ctx.name);
        if (lk) delete lk._provisional;      // committed: this really is a pan
        const pt = reelSvgPoint(host, ev);
        const perBar = (pt ? pt.pxPerUnit : 1) * ctx.bw;
        // Grab the paper and pull it RIGHT and older bars come in from the
        // left, so a rightward drag INCREASES the offset into history. Window
        // WIDTH never changes here — resizing is the time scale's job.
        let moved = reelSetPan(ctx.name, startPan + dx / Math.max(0.0001, perBar), ctx.bundle, true);
        // ...and the same drag carries the price window up and down with it.
        if (reelApplyYPan(host, ctx, grab, dy)) moved = true;
        // Nothing off-screen to scroll to → nothing happens. The "Whole chart is
        // already shown" bubble that used to pop up here was removed at the
        // user's request (2026-09-15): black text sitting over the bars.
        if (moved) schedule();
        return;
      }

      // mode === 'handle'
      const pt = reelSvgPoint(host, ev);
      if (!pt) return;
      const list = channelsFor(ctx.name);
      const ch = list[chIdx] || activeChannel(ctx.name);
      if (!ch) return;
      // The user placed this one now, whoever drew it first (provenance) —
      // every kind since the 2026-09-30 fresh start, so Claude can read them all.
      if (ch.seed) { delete ch.seed; delete ch.role; delete ch.own; }
      ch.ed = new Date().toISOString();
      const price = ctx.sc.inv(pt.y);
      const fi    = (pt.x - ctx.L.x0 - ctx.bw / 2) / ctx.bw;

      // The whole drawing, shape untouched.
      if (handle === 'm') {
        if (moveStart) reelShiftDrawing(ch, moveStart.orig, Math.round(fi - moveStart.fi0), price - moveStart.p0, ctx.b);
        if (ch.kind === 'ladder') ladderHoldZero(ch, ctx.sc, 'm');
        schedule();
        return;
      }

      if (ch.kind === 'pos') { posDragTo(ch, handle, price); schedule(); return; }
      // A horizontal level is one number and one handle.
      if (ch.kind === 'hline') { ch.p = price; schedule(); return; }
      if (ch.kind === 'vline') {
        const dt = reelDateForBarIndex(ctx.b, Math.round(fi));
        if (dt) ch.t = dt;
        schedule();
        return;
      }

      // Entry: the × moves the whole marker and keeps its length in bars; the
      // far end only changes the length, and never crosses back past the ×.
      if (ch.kind === 'entry') {
        const iE = reelBarIndexForDate(ctx.b, ch.t), iR = reelBarIndexForDate(ctx.b, ch.t2);
        if (iE == null || iR == null) return;
        if (handle === 'e') {
          const to = Math.round(fi);
          const dt = reelDateForBarIndex(ctx.b, to);
          const dt2 = reelDateForBarIndex(ctx.b, to + (iR - iE));
          const iL = ch.t0 ? reelBarIndexForDate(ctx.b, ch.t0) : null;
          if (dt && dt2) {
            ch.t = dt; ch.t2 = dt2;
            if (iL != null) { const dt0 = reelDateForBarIndex(ctx.b, to - (iE - iL)); if (dt0) ch.t0 = dt0; }
          }
          ch.p = price;
        } else if (ch.side && (handle === 'l' || handle === 'r')) {
          // Buy/Sell marker (user, 2026-09-30: "must adjust automatically and
          // equally on the other side when i pull it to the right or left"):
          // either end sets a half-length in bars, and both ends sit that far
          // from the anchor, so the dot always stays in the middle.
          const half = Math.max(1, Math.round(Math.abs(fi - iE)));
          const dt0 = reelDateForBarIndex(ctx.b, iE - half), dt2 = reelDateForBarIndex(ctx.b, iE + half);
          if (dt0 && dt2) { ch.t0 = dt0; ch.t2 = dt2; }
        } else if (handle === 'l') {
          const dt0 = reelDateForBarIndex(ctx.b, Math.min(fi, iE - 1));
          if (dt0) ch.t0 = dt0;
        } else if (handle === 'r') {
          const dt2 = reelDateForBarIndex(ctx.b, Math.max(fi, iE + 1));
          if (dt2) ch.t2 = dt2;
        }
        schedule();
        return;
      }

      // Ladder: the 0% and 30% lines are the anchors, the rest follow.
      // Refuse a drag that would collapse them onto one price (they vanish).
      if (ch.kind === 'ladder') {
        const minGap = (ctx.sc.hi - ctx.sc.lo) * 0.01;
        const pz = Math.max(0, price);   // the anchors never go below 0 either
        // ZERO STAYS WHILE RESIZING (user, 2026-11-07: "I should be able to
        // take it down and take it up without it moving on the 0% level ...
        // when I try to make it big, it doesn't move because of the zero").
        // A ladder whose lowest line (a block below 0% included) rests on
        // price 0 is resized AROUND ZERO by the 40% dot and the scale dot:
        // zero stays, the dragged line follows the finger, and every line —
        // 0% included — spreads out from zero or closes in on it. It used to
        // pivot on the 0% line, so with a block below, a bigger ladder pushed
        // that block under zero and ladderHoldZero refused the drag, and a
        // smaller one lifted the ladder off zero. A ladder clear of zero
        // still pivots on 0% until its bottom reaches zero, then on zero.
        // Without a block below, 0% is the bottom line, so nothing changes.
        const lj = handle === 'l4' ? ladderDotSteps(timeframe)
          : String(handle).startsWith('ls:') ? +String(handle).slice(3) : null;
        const kd = -Math.min(0, ladderKRange(ch)[0]);          // steps below 0%
        if (lj != null && kd > 0 && kd + lj > 0) {
          const s0 = (ch.p4 - ch.p1) / 3;
          const snap = Math.abs(ctx.sc.inv(ctx.sc.y(0) - LADDER_ZERO_SNAP) - ctx.sc.inv(ctx.sc.y(0)));
          const sPivot = (pz - ch.p1) / lj;                    // the 0%-held answer
          const onZero = s0 > 0 && ch.p1 - kd * s0 <= snap;
          if (s0 > 0 && (onZero || !(ch.p1 - kd * sPivot > snap))) {
            const s1 = pz / (kd + lj);
            if (s1 > 0 && pz >= minGap) { ch.p1 = kd * s1; ch.p4 = ch.p1 + 3 * s1; }
            schedule();
            return;
          }
        }
        if (handle === 'l1' && Math.abs(ch.p4 - pz) >= minGap) ch.p1 = pz;
        // The dot is on the 40% line (37.5% on eight divisions), ladderDotSteps steps
        // up; p4 is three.
        else if (handle === 'l4' && Math.abs(pz - ch.p1) >= minGap) ch.p4 = ch.p1 + (pz - ch.p1) * 3 / ladderDotSteps(timeframe);
        // The scale dot near the price: its line, k steps from 0%, goes to
        // the finger; 0% stays. Never through 0% (the spacing would flip).
        else if (String(handle).startsWith('ls:')) {
          const k = +String(handle).slice(3), s0 = (ch.p4 - ch.p1) / 3, s1 = k ? (pz - ch.p1) / k : NaN;
          if (isFinite(s1) && s1 * s0 > 0 && Math.abs(pz - ch.p1) >= minGap) ch.p4 = ch.p1 + 3 * s1;
        }
        ladderHoldZero(ch, ctx.sc, String(handle).startsWith('ls:') ? 'l4' : handle);
        schedule();
        return;
      }

      // A trend line is two anchors and nothing else — there is no offset to
      // solve back through, so the pointer's price IS the anchor price. Running
      // it through the channel branch read ch.up/ch.dn, which a trend does not
      // have, and wrote NaN into the anchor.
      if (ch.kind === 'trend' || ch.kind === 'circle' || ch.kind === 'triangle') {
        const dt = reelDateForBarIndex(ctx.b, fi);
        if (dt) {
          if (handle === 'a')      { ch.t1 = dt; ch.p1 = price; }
          else if (handle === 'c') { ch.t3 = dt; ch.p3 = price; }
          else                     { ch.t2 = dt; ch.p2 = price; }
        }
        schedule();
        return;
      }

      if (handle === 'a' || handle === 'b') {
        // The end handles ride the MIDLINE, so the pointer's price is where the
        // midline should land — the spine sits (up+dn)/2 away from it.
        const d = reelDateForBarIndex(ctx.b, fi);
        const spine = price - (ch.up + ch.dn) / 2;
        // Never onto the OTHER end's bar: two anchors on one bar have no
        // direction, and the edge handles stop working until they part.
        const other = reelBarIndexForDate(ctx.b, handle === 'a' ? ch.t2 : ch.t1);
        const clash = other != null && Math.abs(fi - other) < 0.5;
        if (d && !clash) { if (handle === 'a') { ch.t1 = d; ch.p1 = spine; } else { ch.t2 = d; ch.p2 = spine; } }
      } else {
        // An EDGE handle. ONLY its own offset changes — the opposite edge does
        // not move, which is the whole point of storing two of them.
        const i1 = reelBarIndexForDate(ctx.b, ch.t1);
        const i2 = reelBarIndexForDate(ctx.b, ch.t2);
        if (i1 != null && i2 != null && Math.abs(i2 - i1) > 1e-6) {
          const spinePrice = ch.p1 + (ch.p2 - ch.p1) * (fi - i1) / (i2 - i1);
          const unitPx = Math.abs(ctx.sc.y(spinePrice + 1) - ctx.sc.y(spinePrice)) || 1;
          const minGap = CH_MIN_SPAN / unitPx;   // in price
          const want   = price - spinePrice;
          // The edges may not be dragged through one another, or onto the same
          // pixels: past the stop, the edge being dragged parks minGap clear of
          // the other one — which still leaves the OTHER one where it was.
          if (handle === 'u') ch.up = Math.max(want, ch.dn + minGap);
          else                ch.dn = Math.min(want, ch.up - minGap);
        }
      }
      schedule();
    });

    const finish = ev => {
      pts.delete(ev.pointerId);
      if (ev.pointerId === pid) holdCancel();

      if (mode === 'pinch') {
        tapPick = null;
        if (pts.size >= 2) return;              // a third finger left; still pinching
        reel.lastGestureAt = Date.now();        // never let a pinch open the instrument
        host.classList.remove('is-pinching', 'is-yzooming', 'is-tzooming', 'is-panning');
        try { host.releasePointerCapture(ev.pointerId); } catch (_) {}
        mode = null; pinch = null; grab = null; handle = null; chIdx = -1; pid = null; ladderScaleDrag = null;
        return;
      }

      if (ev.pointerId !== pid) return;
      const pick = tapPick; tapPick = null;
      const wasTap = !!pick && ev.type === 'pointerup' && mode === null
        && Math.hypot(ev.clientX - pick.x, ev.clientY - pick.y) <= TAP_SLOP_PX
        && Date.now() - pick.t <= TAP_MAX_MS;
      // A gesture that never became a pan leaves the axis free to fit again.
      const c = host._reelCtx;
      if (c) {
        const lk = reel.lockY.get(c.name);
        if (lk && lk._provisional) { reel.lockY.delete(c.name); reelRepaint(host); }
      }
      // After a handle drag the properties row follows the drawing just moved —
      // grabbing a handle selects that drawing, and the row must say so.
      if (mode === 'handle') { ladderScaleDrag = null; channelSave(); reelSyncChannelButtons(); }
      const isTap = ev.type === 'pointerup' && mode === null
        && Math.hypot(ev.clientX - sx, ev.clientY - sy) <= TAP_SLOP_PX && Date.now() - downAt <= TAP_MAX_MS;
      const sgTap = isTap && c && reel.editing !== c.name ? sgHitAt(host, c, ev) : null;
      if (sgTap) {
        sgOpen(host, sgTap);
        reel.lastGestureAt = Date.now();   // the click that follows must not open the instrument
      } else if (wasTap && c && channelsFor(c.name)[pick.di]) {
        setActiveIdx(c.name, pick.di);
        reel.editing = c.name;
        // A tapped Position opens straight onto its adjustments (user,
        // 2026-12-03: "when i tap it it gives me the adjustments").
        if (channelsFor(c.name)[pick.di].kind === 'pos') {
          drawToolsCollapsed.delete(chKey(c.name, timeframe));
          drawAddOpen.delete(chKey(c.name, timeframe));
        }
        // The click that follows this pointerup must not open the instrument.
        reel.lastGestureAt = Date.now();
        reelRepaint(host);
        reelSyncChannelButtons();
      } else if (!pick && c && reel.editing === c.name && activeIdx(c.name) >= 0
          && ev.type === 'pointerup' && mode === null
          && Math.hypot(ev.clientX - sx, ev.clientY - sy) <= TAP_SLOP_PX
          && Date.now() - downAt <= TAP_MAX_MS) {
        // A tap on EMPTY chart while drawing clears the selection (user,
        // 2026-11-01). Draw mode stays open; tap a drawing to pick it again.
        clearActiveIdx(c.name);
        reel.lastGestureAt = Date.now();
        reelRepaint(host);
        reelSyncChannelButtons();
      }
      // Suppresses the click that a drag inevitably ends with, which would
      // otherwise open the instrument modal every time you panned. A grab on
      // the price scale that never moved is NOT suppressed — it was a tap, and
      // taps on the chart open the instrument.
      if (mode === 'pan' || mode === 'handle' || mode === 'loupe' ||
          ((mode === 'yzoom' || mode === 'tzoom') && grab && grab.moved)) {
        reel.lastGestureAt = Date.now();
      }
      if (mode === 'loupe') { reelLoupeEnd(host); reelTimeLineEnd(host); }
      host.classList.remove('is-yzooming', 'is-tzooming', 'is-panning', 'is-pinching', 'is-loupe');
      try { host.releasePointerCapture(pid); } catch (_) {}
      pid = null; mode = null; handle = null; chIdx = -1; grab = null; moveStart = null;
    };
    host.addEventListener('pointerup', finish);
    host.addEventListener('pointercancel', finish);

    // The price-scale drag deliberately does NOT preventDefault on pointerdown
    // (it would kill the tap and double-tap). Native drag-and-drop is the one
    // default that has to be stopped anyway: starting it mid-gesture fires
    // pointercancel and the stretch dies halfway through the drag.
    host.addEventListener('dragstart', ev => ev.preventDefault());

    // TRACKPAD AND MOUSE WHEEL (user, 2026-11-07: "make my charts on the
    // laptop responsive to the mousepad gestures like the two fingers up and
    // down for compressing the time and expanding and side way as well").
    //   two fingers up / wheel down  -> compress time (more bars)
    //   two fingers down / wheel up  -> expand time (fewer, wider bars)
    //   two fingers sideways         -> move through history
    //   pinch (ctrl+wheel; Safari's gesture events) -> apart expands, together compresses
    // Press-and-hold on the pad then move is the pointer pan above: it starts
    // when the pad goes down and stops when it is let go. The right edge holds
    // still while zooming, exactly as the time-scale drag does. Only where the
    // chart owns the screen (laptop/iPad workspace, full screen): a card in the
    // phone feed leaves the wheel to the feed's own scrolling.
    const WHEEL_ZOOM_PX  = 450;   // scroll travel that changes the window e-fold (~2.7x)
    const PINCH_ZOOM_PX  = 90;    // the same for a pinch, whose deltas are much smaller
    const WHEEL_IDLE_MS  = 180;   // a pause this long ends one trackpad gesture
    let wAxis = null, wIdle = 0, wBars = null, wPan = null, gBars = null;
    const ownsWheel = () => !!host.closest('#chartFull') && !!host._reelCtx && mode === null;
    const zoomTo = (ctx, want) => {
      const n = reelMaxBars(ctx.bundle, ctx.name);
      wBars = Math.min(Math.max(want, REEL_MIN_WINDOW_BARS), n);
      const bars = Math.round(wBars);
      if (bars === reelWindowBars(ctx.bundle, ctx.name)) return;
      if (bars === reelDefaultBars(ctx.bundle, ctx.name)) reel.tzoom.delete(ctx.name);
      else                                                reel.tzoom.set(ctx.name, bars);
      reelSetPan(ctx.name, reelPanOf(ctx.name, ctx.bundle), ctx.bundle);   // re-clamp, never widen
      reel.lastGestureAt = Date.now();
      schedule();
    };
    // Fractional bars carried between events, so a slow scroll still moves a
    // 10-bar window instead of rounding back to where it was every time.
    const curBars = ctx => {
      const now = reelWindowBars(ctx.bundle, ctx.name);
      return wBars != null && Math.round(wBars) === now ? wBars : now;
    };
    host.addEventListener('wheel', ev => {
      if (!ownsWheel()) return;
      const ctx = host._reelCtx;
      ev.preventDefault();
      const px = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1;
      const dx = ev.deltaX * px, dy = ev.deltaY * px;
      if (ev.ctrlKey) {                       // trackpad pinch (and ctrl+wheel)
        if (gBars == null) zoomTo(ctx, curBars(ctx) * Math.exp(dy / PINCH_ZOOM_PX));
        return;
      }
      // One axis per gesture: a vertical swipe always carries a little
      // sideways drift, and that must not pan the chart while it zooms.
      clearTimeout(wIdle);
      wIdle = setTimeout(() => { wAxis = null; }, WHEEL_IDLE_MS);
      if (!wAxis) wAxis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (wAxis === 'y') { zoomTo(ctx, curBars(ctx) * Math.exp(dy / WHEEL_ZOOM_PX)); return; }
      const svg = host.querySelector('svg.reel-svg');
      const perBar = (svg ? svg.getBoundingClientRect().width / ctx.L.W : 1) * ctx.bw;
      const now = reelPanOf(ctx.name, ctx.bundle);
      if (wPan == null || Math.round(wPan) !== now) wPan = now;
      // Fingers sideways move the paper with them: fingers right (deltaX < 0
      // with natural scrolling) bring older bars in from the left, as a drag does.
      wPan -= dx / Math.max(0.0001, perBar);
      // Fractions carry over to the next event; at an end of the range the
      // check above snaps wPan back to the clamped pan.
      if (reelSetPan(ctx.name, wPan, ctx.bundle, true)) { reel.lastGestureAt = Date.now(); schedule(); }
    }, { passive: false });
    // Safari reports a trackpad pinch as gesture events instead of ctrl+wheel.
    host.addEventListener('gesturestart', ev => {
      if (!ownsWheel()) return;
      ev.preventDefault();
      gBars = reelWindowBars(host._reelCtx.bundle, host._reelCtx.name);
    });
    host.addEventListener('gesturechange', ev => {
      if (gBars == null || !host._reelCtx) return;
      ev.preventDefault();
      if (ev.scale > 0) zoomTo(host._reelCtx, gBars / ev.scale);
    });
    host.addEventListener('gestureend', ev => { if (gBars != null) ev.preventDefault(); gBars = null; });

    // Double-tap / double-click snaps back to the newest bar.
    host.addEventListener('dblclick', () => {
      const ctx = host._reelCtx;
      if (!ctx || (!reel.pan.has(ctx.name) && !reel.lockY.has(ctx.name) &&
                   !reel.tzoom.has(ctx.name))) return;
      reel.pan.delete(ctx.name); reel.back.delete(ctx.name);
      reel.lockY.delete(ctx.name);
      reel.tzoom.delete(ctx.name);
      reelRepaint(host);
    });
  }

  // The pane is a fixed layer, so it needs the topbar's real height — which
  // moves with the notch inset. Measured, not assumed.
  function reelSyncTop() {
    const bar = document.querySelector('.topbar-stack');
    if (!bar) return;
    const h = Math.round(bar.getBoundingClientRect().height);
    if (h > 0) document.documentElement.style.setProperty('--reel-top', h + 'px');
  }
  const topbarStack = document.querySelector('.topbar-stack');
  if (topbarStack && typeof ResizeObserver !== 'undefined') new ResizeObserver(reelSyncTop).observe(topbarStack, { box: 'border-box' });   // the notch is padding

  function buildReel() {
    reelSyncTop();
    const host = document.getElementById('chartReel');
    const empty = document.getElementById('reelEmpty');
    const count = document.getElementById('reelCount');
    if (!host) return;

    reel.list = reelFiltered();
    reel.drawn.clear();

    if (count) {
      count.textContent = reel.list.length + (reel.list.length === 1 ? ' chart' : ' charts');
    }
    // No cards since 2026-11-27 (user: "no more chart tabs with the
    // minimized charts gone as well"): reel.list is the list the chart screen
    // steps through, shown full screen on a phone and in the laptop / iPad
    // workspace (desktopChartRender).
    host.innerHTML = '';
    if (empty) empty.style.display = 'none';
    reelSyncPills();
    if (desktopChartEligible()) desktopChartSchedule();
  }

  // Rebuild without losing the reader's place — used on timeframe flip, where
  // the instrument under your thumb should stay under your thumb.
  function reelRebuildKeepingPlace() {
    // The chart in view is the one open (chartFullName); only the list behind
    // it is rebuilt.
    buildReel();
  }

  function reelVisibleName() {
    return chartFullName || desktopChart.name || null;
  }

  // ── Filter wiring ────────────────────────────────────────────────────

  // ── Stepping: the next / previous chart of the list ──────────────────
  function reelStepBy(dir) {
    if (desktopChart.active || chartFullName) chartFullStep(dir);
  }

  function reelSyncNav() {
    const el   = document.getElementById('chartReel');
    const nav  = document.getElementById('reelNav');
    const pos  = document.getElementById('reelNavPos');
    // The step buttons are gone; nothing here may require them any more, or the
    // counter and the scroll sync go with them.
    if (!el || !nav) return;
    // Back-history sees every settle, including a one-chart search result —
    // which is exactly how you usually get to a chart — so it runs BEFORE the
    // single-chart early return below.
    if (!chartFullName) {
      const rb0 = el.getBoundingClientRect();
      let best = null, bestOv = 0;
      for (const c of el.querySelectorAll('.reel-card')) {
        const b = c.getBoundingClientRect();
        const ov = Math.min(b.bottom, rb0.bottom) - Math.max(b.top, rb0.top);
        if (ov > bestOv) { bestOv = ov; best = c; }
      }
      if (best) chartHistNote(best.dataset.name);
      if (best && currentTab === 'charts') { reelLastSeen = best.dataset.name; noteWorkingChart(best.dataset.name); }
    }

    const total = reel.list ? reel.list.length : 0;
    // One chart cannot be stepped through, and no charts must not show a "0/0".
    nav.hidden = total < 2;
    if (nav.hidden) return;

    // Park it on the top-left corner of the visible CHART, measured live.
    // Two fixed positions were wrong before this: against the pane it landed on
    // the search box (the filter bar between them changes height when its pills
    // wrap), and against the reel it landed on the instrument name. The top-left
    // of the plot itself is the one corner that is reliably empty. This already
    // re-runs on scroll and on resize, so it tracks.
    // The chart with the MOST of itself inside the reel's viewport — not the
    // first one that is partly visible. Scrolled even slightly, the first
    // partly-visible card is the PREVIOUS one sliding off the top, and its top
    // edge is negative, so the counter was being positioned above the visible
    // area and vanished on every card but the first.
    const anc = nav.offsetParent;
    const rb  = el.getBoundingClientRect();
    let host = null, bestOverlap = 0;
    for (const c of el.querySelectorAll('.reel-chart')) {
      const b = c.getBoundingClientRect();
      if (b.height <= 0) continue;
      const overlap = Math.min(b.bottom, rb.bottom) - Math.max(b.top, rb.top);
      if (overlap > bestOverlap) { bestOverlap = overlap; host = c; }
    }
    if (anc && host) {
      const hb = host.getBoundingClientRect(), ab = anc.getBoundingClientRect();
      nav.style.top  = Math.round(hb.top  - ab.top  + 6) + 'px';
      nav.style.left = Math.round(hb.left - ab.left + 8) + 'px';
    }

    const h = el.clientHeight || 1;
    // 2px of slack: snap positions land on sub-pixel offsets, and an exact
    // comparison leaves the end button live with nowhere to go.
    if (pos) {
      const idx = Math.min(total, Math.max(1, Math.round(el.scrollTop / h) + 1));
      pos.textContent = `${idx}/${total}`;
    }
  }

  function wireReelNav() {
    const el = document.getElementById('chartReel');
    if (!el) return;

    const simClear = document.getElementById('reelSimClear');
    if (simClear) simClear.addEventListener('click', clearSimilarCharts);

    // Coalesced to one run per frame: a smooth scroll fires this continuously
    // and the handler reads layout. rAF is the right scheduler while the page
    // is being drawn — but it never fires in a tab that is hidden or
    // backgrounded, and scrolling still happens there, so a timeout takes over
    // if the frame does not arrive. Without it the counter silently freezes on
    // whatever card it last saw. Same belt-and-braces as reelWireChart's
    // schedule(), and for the same reason.
    let ticking = 0;
    el.addEventListener('scroll', () => {
      if (ticking) return;
      const run = () => { if (!ticking) return; cancelAnimationFrame(ticking); ticking = 0; reelSyncNav(); };
      ticking = requestAnimationFrame(run);
      setTimeout(run, 80);
    }, { passive: true });

    window.addEventListener('resize', reelSyncNav);

    document.addEventListener('keydown', e => {
      if (currentTab !== 'charts') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Never steal a key from something the user is typing into — the reel's
      // own search box lives on this tab.
      // e.target is not necessarily an Element — a key delivered with nothing
      // focused targets `document`, which has no .matches, and the raw call
      // threw TypeError and killed the handler silently.
      const t = e.target;
      if (t && typeof t.matches === 'function' &&
          (t.matches('input, textarea, select') || t.isContentEditable)) return;
      if (t && t.isContentEditable) return;
      // A sheet or modal over the reel owns the arrows while it is open.
      if (document.querySelector('.sheet.open, .modal.open, .filter-pill[open], .fdrop-menu:not([hidden])')) return;
      // Left and right on an open chart: the chart before, the chart after
      // (user, 2026-12-26). With Alt / Ctrl / Cmd they stay the browser's.
      const side = chartFullName && !(e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) ? e.key : '';
      const down = e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === 'j' || side === 'ArrowRight';
      const up   = e.key === 'ArrowUp'   || e.key === 'PageUp'   || e.key === 'k' || side === 'ArrowLeft';
      if (!down && !up) return;
      e.preventDefault();
      // Full screen steps to the next chart in place instead of scrolling the reel behind it.
      if (chartFullName) { chartFullStep(down ? 1 : -1); return; }
      reelStepBy(down ? 1 : -1);
    });
  }

  // ── Back to the previous chart (2026-09-15) ───────────────────────────
  // A chart counts as "used" once you have stayed on it for CHART_HIST_DWELL_MS
  // — flicking past twenty charts on the way to one is not twenty visits. The
  // entry is instrument AND timeframe, so switching AVGO from Daily to Weekly
  // is a step Back can undo. Back walks one step further each press, like a
  // browser's back button; in memory for this visit only.
  const CHART_HIST_DWELL_MS = 1200;
  const CHART_HIST_MAX = 30;
  const chartHist = { back: [], cur: null, pending: null, timer: 0, jumping: false };
  // The chart last on screen in the reel — where the Watchlist scrolls to on
  // the way back from Charts (doTabSwitch).
  let reelLastSeen = '';

  function chartHistNote(name) {
    if (!name || currentTab !== 'charts') return;
    const here = { name, tf: timeframe };
    if (chartHist.cur && chartHist.cur.name === name && chartHist.cur.tf === timeframe) {
      clearTimeout(chartHist.timer); chartHist.pending = null;
      return;
    }
    if (chartHist.pending && chartHist.pending.name === name && chartHist.pending.tf === timeframe) return;
    chartHist.pending = here;
    clearTimeout(chartHist.timer);
    // Arriving by Back is not a new visit — it must not push the chart you left.
    const delay = chartHist.jumping ? 0 : CHART_HIST_DWELL_MS;
    chartHist.timer = setTimeout(() => {
      const p = chartHist.pending;
      chartHist.pending = null;
      if (!p) return;
      if (chartHist.cur && !chartHist.jumping) {
        chartHist.back.push(chartHist.cur);
        if (chartHist.back.length > CHART_HIST_MAX) chartHist.back.shift();
      }
      chartHist.jumping = false;
      chartHist.cur = p;
      chartHistSyncButtons();
    }, delay);
  }

  function chartHistLabel(e) {
    return e ? `${e.name} · ${(TF_BY_CODE[e.tf] || {}).label || e.tf}` : '';
  }

  function chartBackBtnHtml(label = '') {
    const prev = chartHist.back[chartHist.back.length - 1];
    return `<button class="reel-share-btn reel-back-btn" data-act="chart-back" aria-label="Back to previous chart"${prev ? ` title="Back to ${chartHistLabel(prev)}"` : ' hidden'}>${ICON_BACK}${label ? `<span>${escText(label)}</span>` : ''}</button>`;
  }

  function chartHistSyncButtons() {
    const prev = chartHist.back[chartHist.back.length - 1];
    document.querySelectorAll('[data-act="chart-back"]').forEach(b => {
      b.hidden = !prev;
      if (prev) b.title = 'Back to ' + chartHistLabel(prev);
    });
  }

  function chartGoBack() {
    const target = chartHist.back.pop();
    if (!target) { chartHistSyncButtons(); return; }
    clearTimeout(chartHist.timer); chartHist.pending = null;
    chartHist.jumping = true;
    const full = !!chartFullName;
    if (target.tf !== timeframe && isTf(target.tf)) setTimeframe(target.tf, target.name);
    // Filtered out since (a search, another list): every instrument rather
    // than leave Back doing nothing.
    if (!(reel.list || []).some(d => d.instrument_name === target.name)) {
      reel.similarTo = ''; reel.listSet = null; reelFiltersOff(); buildReel(); reelSyncSimBar();
    }
    if (desktopChart.active) desktopChartSelect(target.name);
    else if (full) chartFullGoOpen(target.name);
    // Settle straight onto the target as the current chart.
    chartHist.cur = null;
    chartHistNote(target.name);
    chartHistSyncButtons();
  }

  // Open the Charts tab showing this instrument and the charts most like it,
  // in similarity order. The modal could only ever LIST the lookalikes; the
  // whole reason to know GOLD looks like SA40 is to put the two charts in
  // front of your eyes, which is what the reel is for.
  // Open the Charts tab ON this instrument. Clears any "lookalikes" filter
  // first — landing inside a comparison set you did not ask for is disorienting
  // — then rebuilds and scrolls the reel to the card.
  // What a Market tap or the search left on the reel; a new set clears it.
  function reelFiltersOff() {
    reel.gp = null; reel.cls = ''; reel.trend = 'all'; reelSearchSet('');
  }
  function reelSearchSet(v) {
    reel.search = (v || '').toLowerCase();
    const inp = document.getElementById('reelSearch'), clr = document.getElementById('reelSearchClear');
    if (inp) inp.value = v || '';
    if (clr) clr.style.display = v ? '' : 'none';
  }
  const reelSetKey = () => reel.similarTo ? 'like:' + reel.similarTo
    : reel.listSet ? 'list:' + reel.listSet.label + '|' + reel.listSet.names.join(',') : '';

  // CHARTS FOLLOW THE WATCHLIST (user, 2026-11-04: "make sure that the chart
  // tab works hand in hand with the watch list"). The reel shows the
  // Watchlist's view — its list, filters and order — whenever that view has
  // changed since the reel last took it: on opening a chart from it, or on
  // coming to Charts from the tab bar. The Watchlist itself is never changed
  // from here, so going back lands on the sector or list you were working in.
  // "Show all" puts every instrument in the reel until the Watchlist changes.
  let reelWlSig = null;
  function reelFollowWatchlist() {
    if (typeof wlViewSig !== 'function' || wlShownPending || !wlShown.length) return false;
    const sig = wlViewSig();
    if (sig === reelWlSig) return false;
    reelWlSig = sig;
    reel.similarTo = '';
    reel.listSet = wlShownSet();
    reelFiltersOff();
    return true;
  }
  // The reel was given a set on purpose: the tab switch that follows must not
  // swap it for the Watchlist's view.
  function reelHoldSet() { if (!wlShownPending) reelWlSig = wlViewSig(); }
  function reelShowAll() {
    reel.similarTo = ''; reel.listSet = null;
    reelFiltersOff();
    buildReel();
    const el = document.getElementById('chartReel');
    if (el) el.scrollTop = 0;
    reelSyncSimBar();
    reelSyncNav();
  }

  function openChartFor(name, listSet) {
    if (!name) return;
    // data-act buttons call this as (arg, element) — only a real set counts.
    if (!(listSet && Array.isArray(listSet.names))) listSet = null;
    if (!listSet && wlModalFrom && wlModalFrom.name === name && wlOnScreen()) listSet = wlModalFrom.set;
    wlModalFrom = null;
    // Whatever set this opens (the Watchlist's view, an Active sector, a
    // Market list) stays in the reel when Charts is next tapped in the tab
    // bar, until the Watchlist's view changes. A lone chart (a details sheet,
    // a notification) does not: the next tap goes back to the Watchlist's view.
    // An alert opens with the Alerts tab's filtered list (2026-12-18).
    reelHoldSet();
    // Beside the Watchlist a lone chart (a notification, a sheet) keeps the list.
    if (!listSet && desktopChart.split === 'watchlist') listSet = wlShownSet();
    const before = reelSetKey();
    reel.similarTo = '';
    reel.listSet = listSet && listSet.names && listSet.names.length ? listSet : null;
    if (reelSetKey() !== before) reelFiltersOff();
    closeModal();
    navigateToTab('charts');
    trendToDaily(name);
    if (!reel.listSet) reelWlSig = null;
    buildReel();
    reelSyncSimBar();
    // A search left on the chart screen (laptop / iPad workspace) can hide
    // the very chart asked for: clear it in that case, and only then; past
    // that, every instrument.
    const inReel = () => (reel.list || []).some(d => d.instrument_name === name);
    if (!inReel() && reel.search) { reelSearchSet(''); buildReel(); }
    if (!inReel() && !desktopChart.split) {
      reel.similarTo = ''; reel.listSet = null; reelFiltersOff(); buildReel(); reelSyncSimBar();
    }
    desktopChart.name = desktopChartEligible() ? name : desktopChart.name;
    if (desktopChartEligible()) desktopChartSelect(name);
    else chartFullGoOpen(name);
  }
  // JUMP TO THE LONGEST TREND (user, 2026-12-30: "jump to where the trend
  // started ... show me where the trend started"). A chart opened from the
  // Watchlist under Longest trend / Most trends opens on Daily at that trend, its
  // start and end marked, and so does the next one along the list. Today puts the
  // chart back as it always opens; so does opening it from anywhere else. Only
  // that sort does it: alerts keep the normal view (user, 2026-10-27). The Daily
  // bundle already reaches every such start, so nothing more is loaded.
  let trendShown = null;          // { name, seg, live } for the chart on screen
  let trendDone = '';             // Today was tapped on this one: it stays there
  function trendShowFor(name) {
    const had = trendShown;
    if (name !== trendDone) trendDone = '';
    const d = !trendDone && reel.listSet && reel.listSet.trend && timeframe === 'D' && { instrument_name: name };
    const s = d && wlTrendStat(d);
    trendShown = s ? { name, seg: s.top, live: s.top === trendsData[name][0] } : null;
    // The place it left a chart at is not the reader's own: not kept.
    if (had) trendViewOff(had.name);
  }
  function trendViewOff(name) {
    reel.pan.delete(name); reel.back.delete(name); reel.tzoom.delete(name); reel.lockY.delete(name);
  }
  // Daily, without making it the reader's chart timeframe.
  function trendToDaily(name) {
    trendDone = '';
    if (reel.listSet && reel.listSet.trend && timeframe !== 'D' && wlTrendStat({ instrument_name: name })) applyTimeframe('D', name);
  }
  // First and last bar of the trend in a bundle's dates.
  function trendBars(t, seg) {
    const i0 = t.findIndex(x => x.slice(0, 10) >= seg.start);
    let i1 = t.length - 1;
    while (i1 > 0 && t[i1].slice(0, 10) > seg.end) i1--;
    return i0 < 0 || i1 <= i0 ? null : [i0, i1];
  }
  function trendViewSet(name, bundle) {
    if (!trendShown || trendShown.name !== name) return;
    const at = trendBars(bundle.t, trendShown.seg);
    if (!at) { trendShown = null; trendRowSync(); return; }
    const room = Math.max(8, Math.round((at[1] - at[0]) * 0.08));
    trendViewOff(name);
    reel.tzoom.set(name, Math.max(REEL_MIN_WINDOW_BARS, Math.min(at[1] - at[0] + 1 + 2 * room, reelMaxBars(bundle, name))));
    reel.pan.set(name, 0);
    reelSetPan(name, bundle.c.length - reelWindowBars(bundle, name) - (at[0] - room), bundle, true);
  }
  function trendMarksSvg(name, b, L, xOf) {
    if (!trendShown || trendShown.name !== name || timeframe !== 'D') return '';
    const src = b._src || b, at = trendBars(src.t, trendShown.seg);
    if (!at) return '';
    const from = b._from || 0, x0 = xOf(at[0] - from), x1 = xOf(at[1] - from), y = L.clipTop, h = L.clipBot - y;
    const line = x => `<line x1="${x.toFixed(1)}" y1="${y}" x2="${x.toFixed(1)}" y2="${y + h}"/>`;
    return `<g class="reel-trend ${trendShown.seg.direction === 'UPTREND' ? 'up' : 'down'}"><rect x="${x0.toFixed(1)}" y="${y}" width="${Math.max(0, x1 - x0).toFixed(1)}" height="${h}"/>${line(x0)}${trendShown.live ? '' : line(x1)}</g>`;
  }
  function trendRowHtml() {
    if (!trendShown) return '';
    const { seg, live } = trendShown, up = seg.direction === 'UPTREND';
    return `<span><b class="${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${seg.days.toLocaleString('en-US')}d</b> ${trendDay(seg.start)} – ${live ? 'still running' : trendDay(seg.end)}</span><button type="button" data-act="trend-today">Today ›</button>`;
  }
  function trendRowSync() {
    const row = chartFullEl()?.querySelector('.cf-trend');
    if (row) { row.innerHTML = trendRowHtml(); row.hidden = !trendShown; }
  }
  function trendToday() {
    const name = trendShown && trendShown.name;
    if (!name) return;
    trendShown = null; trendDone = name; trendViewOff(name); trendRowSync();
    const host = chartFullEl()?.querySelector('.reel-chart');
    if (host && host._reelCtx) reelRepaint(host);
  }
  // Full screen on `name`, replacing whichever chart is up.
  function chartFullGoOpen(name) {
    if (chartFullName === name && chartFullEl()?.classList.contains('open')) return;
    if (chartFullName) { chartFullStepping = true; try { chartFullClose(); } finally { chartFullStepping = false; } }
    chartFullOpen(name);
  }

  function showSimilarCharts(name) {
    if (!name || !shapeNeighbours(name).length) return;
    if (reel.similarTo !== name) reelFiltersOff();
    reel.similarTo = name;
    reel.listSet = null;
    reelHoldSet();
    closeModal();
    navigateToTab('charts');
    buildReel();
    reelSyncSimBar();
    // Starts on the instrument you came from.
    if (desktopChartEligible()) desktopChartSelect(name); else chartFullGoOpen(name);
  }

  function clearSimilarCharts() {
    if (!reel.similarTo && !reel.listSet) return;
    reelShowAll();
  }

  function reelSyncSimBar() {
    const bar = document.getElementById('reelSimBar');
    const nm  = document.getElementById('reelSimName');
    if (!bar || !nm) return;
    bar.hidden = (!reel.similarTo && !reel.listSet) || !!reel.searchAll;
    // Prefix, the set's name, then how many charts it holds (user, 2026-11-04:
    // "a number next to it").
    const pre = bar.querySelector('.reel-simbar-pre'), num = document.getElementById('reelSimN');
    const n = reel.listSet ? reel.listSet.names.length : reel.similarTo ? 1 + shapeNeighbours(reel.similarTo).length : 0;
    if (pre) pre.textContent = reel.listSet ? (reel.listSet.kind === 'active' ? 'Active:' : reel.listSet.kind === 'wl' ? '' : 'List:') : reel.similarTo ? 'Like' : '';
    nm.textContent = reel.listSet ? reel.listSet.label : reel.similarTo || '';
    if (num) num.textContent = n ? String(n) : '';
    bar.title = (pre && pre.textContent || '') + nm.textContent + (n ? ` · ${n} charts` : '');
    // Already every instrument (All markets, nothing filtered): nothing to reset.
    const clr = document.getElementById('reelSimClear');
    if (clr) clr.hidden = !!(reel.listSet && reel.listSet.full);
  }

  // The Charts header has only the search and the set bar since 2026-11-04;
  // what used to redraw its filter row now just keeps the set bar current.
  function reelSyncPills() { reelSyncSimBar(); }

  function wireReel() {
    // Chart range is remembered PER TIMEFRAME (2026-10-28, user: "it must
    // always remember where it was last saved"). The one range that used to be
    // stored for every timeframe at once (`swingpulse-reel-range`, until
    // 2026-10-27) zoomed every chart in after a single tap; it is dropped, not
    // carried over. Only values the buttons offer, on timeframes that exist.
    try {
      localStorage.removeItem('swingpulse-reel-range');
      const offered = new Set(REEL_RANGE_STEPS.map(([v]) => v).filter(v => v > 0));
      const stored = JSON.parse(localStorage.getItem(REEL_RANGE_STORE) || '{}') || {};
      for (const [tf, bars] of Object.entries(stored)) if (isTf(tf) && offered.has(bars)) reel.ranges[tf] = bars;
    } catch (_) {}

    const search = document.getElementById('reelSearch');
    const clear  = document.getElementById('reelSearchClear');
    if (search) {
      search.addEventListener('input', debounce(() => {
        reel.search = search.value.trim().toLowerCase();
        reel.gp = null; reel.cls = '';     // typing replaces a Market-tap filter
        if (clear) clear.style.display = reel.search ? '' : 'none';
        buildReel();
      }, 220));
    }
    if (clear) {
      clear.addEventListener('click', () => {
        search.value = ''; reel.search = ''; reel.gp = null; reel.cls = '';
        clear.style.display = 'none';
        buildReel();
      });
    }

    window.addEventListener('resize', debounce(() => {
      if (currentTab === 'charts') reelSyncTop();
    }, 250));

    // ONE dispatch for the card buttons, used by the reel AND by the full-screen
    // view — the two must never drift into doing different things.
    // Returns true when it handled the click.
    window.__reelBtnAct = function (e) {
      // .reel-share-btn lives in the card HEADER, so it is matched here too —
      // it is not a .reel-act and closest('.reel-act') silently skipped it.
      const btn = e.target.closest('.reel-act, .reel-share-btn, .reel-tool, .reel-draw-tab, .reel-tf-tag, .reel-tf-opt, .reel-ov-set');
      if (!btn) return false;
      const name = btn.dataset.name;
      if (btn.dataset.act === 'tf-menu') { reelTfMenuToggle(btn); return true; }
      if (btn.dataset.act === 'tf-mins') {
        const sub = btn.parentElement.querySelector('.reel-tf-sub');
        sub.hidden = !sub.hidden;
        btn.setAttribute('aria-expanded', String(!sub.hidden));
        return true;
      }
      if (btn.dataset.act === 'tf-set')  { reelTfMenuClose(); reelSwitchTf(name, btn.dataset.tf); return true; }
      if (btn.dataset.act === 'grid-menu') { reelGridMenuToggle(btn); return true; }
      if (btn.dataset.act === 'time-grid-set' || btn.dataset.act === 'time-grid-thirds' || btn.dataset.act === 'time-grid-fourths' || btn.dataset.act === 'time-grid-split') {
        const scope = btn.dataset.gridScope || 'other';
        const ok = btn.dataset.act === 'time-grid-set'
          ? reelSetGridDivision(timeframe, btn.dataset.division, scope)
          : btn.dataset.act === 'time-grid-split'
            ? !!TF_BY_CODE[timeframe] && chartPreferences.setPartSplit(timeframe, !chartPreferences.split(timeframe, scope), scope)
          : btn.dataset.act === 'time-grid-fourths'
            ? timeframe === 'D' && chartPreferences.setFourths(timeframe, !chartPreferences.fourths(timeframe, scope), scope)
            : !!TF_BY_CODE[timeframe] && chartPreferences.setThirds(timeframe, !chartPreferences.thirds(timeframe, scope), scope);
        if (!ok) return true;
        document.querySelectorAll('.reel-grid-menu').forEach(menu => {
          menu.innerHTML = reelGridMenuHtml(menu._name);
          reelGridMenuPlace(menu);
        });
        reelRepaintVisible();
        const full = chartFullEl();
        const host = full && full.classList.contains('open') && full.querySelector('.reel-chart');
        if (host && host._reelCtx) reelRepaint(host);
        return true;
      }
      if (btn.dataset.act === 'range-set') {
        const bars = +btn.dataset.range || 0;
        if (bars && !REEL_RANGE_STEPS.some(([v]) => v === bars)) return true;
        if (bars) reel.ranges[timeframe] = bars; else delete reel.ranges[timeframe];
        reelRangesSave();
        reelResetPan();       // a different window width makes old offsets meaningless
        document.querySelectorAll('.reel-grid-menu').forEach(menu => {
          menu.innerHTML = reelGridMenuHtml(menu._name);
          reelGridMenuPlace(menu);
        });
        document.querySelectorAll('.reel-grid-btn').forEach(b => b.classList.toggle('on', gridBtnOn(b.dataset.name)));
        const full = chartFullEl();
        const fh = full && full.classList.contains('open') && full.querySelector('.reel-chart');
        if (fh && fh._reelCtx) reelRepaint(fh);
        return true;
      }
      if (btn.dataset.act === 'sw-set') {
        tfOverlay.swLbl = swOn() ? 0 : 1;
        ovSave();
        reelRepaintShown();
        const menu = btn.closest('.reel-grid-menu');
        if (menu) { menu.innerHTML = reelGridMenuHtml(menu._name); reelGridMenuPlace(menu); }
        return true;
      }
      if (btn.dataset.act === 'sg-set') {
        tfOverlay.sigLbl = sgOn() ? 0 : 1;
        ovSave();
        reelRepaintShown();
        const menu = btn.closest('.reel-grid-menu');
        if (menu) { menu.innerHTML = reelGridMenuHtml(menu._name); reelGridMenuPlace(menu); }
        return true;
      }
      if (btn.dataset.act === 'volblue-set') {
        const cur = volBlue();
        if (btn.dataset.part === 'on') tfOverlay.volBlue = cur ? 0
          : (VOL_BLUE_STEPS.some(([a]) => a === tfOverlay.volBlueLast) ? tfOverlay.volBlueLast : 2);
        else {
          const v = +btn.dataset.v;
          if (!VOL_BLUE_STEPS.some(([a]) => a === v)) return true;
          tfOverlay.volBlue = tfOverlay.volBlueLast = v;
        }
        ovSave();
        reelRepaintVisible();
        const full = chartFullEl();
        const fh = full && full.classList.contains('open') && full.querySelector('.reel-chart');
        if (fh && fh._reelCtx) reelRepaint(fh);
        const menu = btn.closest('.reel-grid-menu');
        if (menu) { menu.innerHTML = reelGridMenuHtml(menu._name); reelGridMenuPlace(menu); }
        return true;
      }
      if (btn.dataset.act === 'rib-set') {
        const v = +btn.dataset.v, part = btn.dataset.part, r = ribShade(timeframe);
        if (part === 'on') r.on = !r.on;
        else if (part === 'band' && GRID_BAND_STEPS.some(([a]) => a === v)) r.lvl = v;
        else return true;
        ovShadeStamp('rib', timeframe);
        ovSave();
        ovApplyVars();
        if (part === 'on') {
          // The band is geometry: switching it repaints; colour/strength don't.
          reelRepaintVisible();
          const full = chartFullEl();
          const fh = full && full.classList.contains('open') && full.querySelector('.reel-chart');
          if (fh && fh._reelCtx) reelRepaint(fh);
        }
        const menu = btn.closest('.reel-grid-menu');
        if (menu) { menu.innerHTML = reelGridMenuHtml(menu._name); reelGridMenuPlace(menu); }
        document.querySelectorAll('.reel-grid-btn').forEach(b => b.classList.toggle('on', gridBtnOn(b.dataset.name)));
        return true;
      }
      if (btn.dataset.act === 'grid-set') {
        const v = +btn.dataset.v, part = btn.dataset.part, g = gridShade(timeframe);
        if (part === 'on') g.on = !g.on;
        else if (part === 'flip') {
          const menuEl = btn.closest('.reel-grid-menu');
          const scope = menuEl && menuEl._name ? reelGridScope(instrumentByName(menuEl._name)) : 'other';
          g.flipBy[scope] = !gridFlip(timeframe, scope);
          // Which gaps are shaded is geometry, not a CSS variable: repaint.
          ovShadeStamp('shade', timeframe);
          ovSave();
          reelRepaintVisible();
          const full = chartFullEl();
          const fh = full && full.classList.contains('open') && full.querySelector('.reel-chart');
          if (fh && fh._reelCtx) reelRepaint(fh);
        }
        else if (part === 'band' && GRID_BAND_STEPS.some(([a]) => a === v)) g.lvl = v;
        else if (part === 'color' && OV_BAND_COLORS.includes(btn.dataset.color)) g.color = btn.dataset.color;
        else return true;
        ovShadeStamp('shade', timeframe);
        ovSave();
        ovApplyVars();
        const menu = btn.closest('.reel-grid-menu');
        if (menu) { menu.innerHTML = reelGridMenuHtml(menu._name); reelGridMenuPlace(menu); }
        document.querySelectorAll('.reel-grid-btn').forEach(b => b.classList.toggle('on', gridBtnOn(b.dataset.name)));
        return true;
      }
      if (btn.dataset.act === 'ov-proj' || btn.dataset.act === 'ov-pjw') {
        const pj = ovProj();
        if (btn.dataset.act === 'ov-proj') pj.on = !pj.on;
        else if (OV_MA_WIDTHS.some(([a]) => a === +btn.dataset.v)) pj.w = +btn.dataset.v;
        else return true;
        ovSave();
        ovApplyVars();
        const panel = btn.closest('.reel-ov-panel');
        if (panel) panel.innerHTML = reelOvMenuHtml();
        reelRepaintVisible();
        const full = chartFullEl();
        const fh = full && full.classList.contains('open') && full.querySelector('.reel-chart');
        if (fh && fh._reelCtx) reelRepaint(fh);
        return true;
      }
      if (btn.dataset.act === 'chart-weight') {
        const v = +btn.dataset.v, key = btn.dataset.part;
        if (!['nativeW', 'gridW'].includes(key) || !modules.chartReadability.valid(v)) return true;
        (tfOverlay[key] || (tfOverlay[key] = {}))[timeframe] = v;
        ovSave();
        const panel = btn.closest('.reel-ov-panel');
        if (panel) panel.innerHTML = reelOvMenuHtml();
        reelRepaintVisible();
        const full = chartFullEl(), fh = full && full.classList.contains('open') && full.querySelector('.reel-chart');
        if (fh && fh._reelCtx) reelRepaint(fh);
        return true;
      }
      if (btn.dataset.act === 'ov-maw') {
        const v = +btn.dataset.v, tf = btn.dataset.tf;
        if (!OV_MA_WIDTHS.some(([a]) => a === v) || !isTf(tf)) return true;
        (tfOverlay.maW || (tfOverlay.maW = {}))[tf] = v;
        ovSave();
        const panel = btn.closest('.reel-ov-panel');
        if (panel) panel.innerHTML = reelOvMenuHtml();
        reelRepaintVisible();
        const full = chartFullEl();
        const fh = full && full.classList.contains('open') && full.querySelector('.reel-chart');
        if (fh && fh._reelCtx) reelRepaint(fh);
        return true;
      }
      if (btn.dataset.act === 'ov-set') {
        if (!OV_SETS[btn.dataset.v]) return true;
        tfOverlay.set = btn.dataset.v;
        ovSave();
        const panel = btn.closest('.reel-ov-panel');
        if (panel) panel.innerHTML = reelOvMenuHtml();
        reelRepaintVisible();
        const full = chartFullEl();
        const fh = full && full.classList.contains('open') && full.querySelector('.reel-chart');
        if (fh && fh._reelCtx) reelRepaint(fh);
        return true;
      }
      if (btn.dataset.act === 'ov-htf') {
        const tf = btn.dataset.tf;
        if (!ovHtfChoices().some(([t]) => t === tf)) return true;
        const sel = ovSel();
        sel[tf] = !sel[tf];
        ovHtfStamp(timeframe);
        ovSave();
        const panel = btn.closest('.reel-ov-panel');
        if (panel) panel.innerHTML = reelOvMenuHtml();
        ovRefresh();
        return true;
      }
      if (btn.dataset.act === 'wl-pick') { wlPick(name); return true; }
      if (btn.dataset.act === 'detail') { window.SP.openModal(name); return true; }
      const cardEl = btn.closest('.reel-card');
      const chHost = cardEl && cardEl.querySelector('.reel-chart');
      if (btn.dataset.act === 'chart-back')    { chartGoBack(); return true; }
      if (btn.dataset.act === 'chart-expand')  { chartFullOpen(name); return true; }
      if (btn.dataset.act === 'chart-share')   { shareChartImage(name, chHost); return true; }
      if (btn.dataset.act === 'pos-toggle')    { posSetHidden(!posHidden); posRepaintAll(); return true; }
      if (btn.dataset.act === 'pos-show')      { posSetHidden(false); posRepaintAll(); return true; }
      if (btn.dataset.act === 'press-mode')    { pressModeSet(PRESS_MODES[(PRESS_MODES.indexOf(pressMode) + 1) % PRESS_MODES.length]); return true; }
      if (btn.dataset.act === 'chart-view-save') { reelViewToggle(name, chHost); return true; }
      // Anything that CHANGES this chart's drawings commits its seeds first —
      // the two channels a chart opens with are not in the store until then, so
      // without this Delete quietly did nothing (clearChannelFor returns early
      // when the chart has no stored list), a colour or a lock was written to an
      // object nothing saves, and adding a drawing created the stored list from
      // scratch and took both seeded channels off the chart. Opening Draw mode
      // is NOT in this list: looking at the tools changes nothing.
      if (DRAW_MUTATING_ACTS.has(btn.dataset.act)) channelSeedCommit(name);
      if (btn.dataset.act === 'draw-tools-toggle') {
        const key = chKey(name, timeframe);
        if (drawToolsCollapsed.has(key)) drawToolsCollapsed.delete(key);
        else drawToolsCollapsed.add(key);
        reelSyncChannelButtons();
        return true;
      }
      // Tabs (Style · Fill · Show on · Ladder) and "+" (the tool grid) only
      // change what the panel shows, never a drawing.
      if (btn.dataset.act === 'draw-tab') { drawingToolbar.setTab(name, btn.dataset.tab); reelSyncChannelButtons(); return true; }
      if (btn.dataset.act === 'draw-add') { drawingToolbar.toggleAdd(name); reelSyncChannelButtons(); return true; }
      if (btn.dataset.act === 'draw-done') {
        if (reel.editing === name) channelToggleEdit(name, chHost);
        return true;
      }
      if (btn.dataset.act === 'channel')       { viewCopyHide(); channelToggleEdit(name, chHost); return true; }
      if (btn.dataset.act === 'channels-apply') { channelsApply(name, chHost); return true; }
      if (btn.dataset.act === 'channel-add')   { channelAdd(name, chHost, btn.dataset.kind, btn.dataset.dir); return true; }
      if (/^pos-(flip|add|rm|size)$/.test(btn.dataset.act)) {
        const d = activeChannel(name);
        if (d && d.kind === 'pos') { posAct(d, btn); channelSave(); if (chHost) reelRepaint(chHost); reelSyncChannelButtons(); }
        return true;
      }
      if (btn.dataset.act === 'view-mark')     { channelAdd(name, chHost, 'pos', btn.dataset.side === 'sell' ? 'sell' : 'buy'); return true; }
      if (btn.dataset.act === 'draw-lock')   { const d = activeChannel(name); if (d) channelSetLocked(name, !d.locked, chHost); return true; }
      if (btn.dataset.act === 'draw-undo') { drawHistoryStep(name, chHost, -1); return true; }
      if (btn.dataset.act === 'draw-redo') { drawHistoryStep(name, chHost, 1); return true; }
      if (btn.dataset.act === 'draw-dup')  { channelDuplicate(name, chHost); return true; }
      if (btn.dataset.act === 'draw-ext') {
        const d = activeChannel(name), k = btn.dataset.dir === 'L' ? 'extL' : 'extR';
        if (d && d.kind === 'entry' && d.side) {
          if (d[k]) delete d[k]; else d[k] = true;
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      if (btn.dataset.act === 'draw-bold') {
        const d = activeChannel(name);
        if (d && DRAW_BOLDABLE.has(d.kind)) {
          if (d.bold) delete d.bold; else d.bold = true;
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      if (btn.dataset.act === 'draw-stack') {
        const d = activeChannel(name);
        if (d && d.kind === 'ladder') {
          const dir = btn.dataset.dir === 'down' ? 'down' : 'up';
          const n = ladderStack(d, dir) + (Number(btn.dataset.d) || 0);
          if (n > 0) d[dir] = n; else delete d[dir];
          // A block added below a ladder near zero LIFTS the ladder so the new
          // block's bottom line sits on 0 (user, 2026-11-01: lines must not
          // hide under zero). It used to refuse the block without a word.
          const ctx = chHost && chHost._reelCtx;
          if (ctx) ladderHoldZero(d, ctx.sc, 'm', false);
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      if (btn.dataset.act === 'draw-reverse') {
        const d = activeChannel(name);
        if (d && d.kind === 'ladder') {
          if (d.reverse) delete d.reverse; else d.reverse = true;
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      if (btn.dataset.act === 'draw-tfs') {
        const d = activeChannel(name);
        if (d && drawToggleTf(d, btn.dataset.tf, timeframe)) {
          // Keep it selected by name, even when switched off on this chart,
          // so it can be switched straight back on (activeIdx's fallback
          // never picks a drawing this chart does not show).
          const at = channelsFor(name).indexOf(d);
          if (at >= 0) reel.activeCh.set(name + '|' + timeframe, at);
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      if (btn.dataset.act === 'draw-link') {
        // On: the drawing is copied onto the instrument's other timeframes and
        // kept in step. Off: the copies are removed; this one stays here.
        const d = activeChannel(name);
        if (d) {
          if (d.link) delete d.link; else d.link = drawLinkId();
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      // Blue glow on a selected ladder (user, 2026-11-01: "add it as a feature
      // that I can activate and deactivate, but only for the percentage
      // lines"). Off unless switched on; selection itself shows on the dots.
      // LADDER LINE ALERTS (user, 2026-11-03: alerts on the percentage lines,
      // Daily and hourly, as phone notifications). The sync Worker checks every
      // ladder with `alert` on after each data run: its Daily 10% lines and the
      // 1H 2% steps. Turning it on also turns this phone's notifications on.
      if (btn.dataset.act === 'draw-alert') {
        const d = activeChannel(name);
        if (d && d.kind === 'ladder') {
          if (d.alert) delete d.alert; else d.alert = true;
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
          if (d.alert && !isPushEnabled()) {
            subscribeToPush().then(ok => {
              if (!ok) window.alert('Alert saved. To get it on this phone, sign in and allow notifications for SwingPulse (on iPhone, from the app on your home screen).');
            });
          }
        }
        return true;
      }
      if (btn.dataset.act === 'draw-glow') {
        const d = activeChannel(name);
        if (d && d.kind === 'ladder') {
          if (d.glow) delete d.glow; else d.glow = true;
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      if (btn.dataset.act === 'draw-glow-color') {
        const d = activeChannel(name);
        if (d && d.kind === 'ladder' && DRAW_COLORS.includes(btn.dataset.color)) {
          d.glowColor = btn.dataset.color;
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      // "0" (user, 2026-11-01: "on the US index I can't get to zero because
      // price is very high on 1 hour"): frames this chart's price scale from
      // zero to the top of the visible bars, so a ladder can be set on zero.
      // Tap again to go back to the normal fit. A view, not a drawing.
      if (btn.dataset.act === 'chart-zero') {
        if (reelZeroShown(name)) reel.lockY.delete(name);
        else {
          const ctx = chHost && chHost._reelCtx, ext = ctx && reelPriceExtent(ctx.b);
          if (ext && ext.hi > 0) reel.lockY.set(name, { lo: -ext.hi * 0.04, hi: ext.hi * 1.04, _userY: true, _zero: true });
        }
        if (chHost) reelRepaint(chHost);
        reelSyncChannelButtons();
        return true;
      }
      if (btn.dataset.act === 'draw-moves') {
        const d = activeChannel(name);
        if (d && d.kind === 'ladder') {
          if (d.moves) delete d.moves; else d.moves = true;
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      if (btn.dataset.act === 'draw-labels') {
        const d = activeChannel(name);
        if (d && d.kind === 'ladder') {
          if (d.hideLabels) delete d.hideLabels; else d.hideLabels = true;
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      if (btn.dataset.act === 'draw-delete') { channelClear(name, chHost); return true; }
      if (btn.dataset.act === 'draw-fill-toggle' || btn.dataset.act === 'draw-fill-color' || btn.dataset.act === 'draw-fill-a') {
        const d = activeChannel(name);
        if (!d || !DRAW_FILLABLE.has(d.kind)) return true;
        if (btn.dataset.act === 'draw-fill-toggle') { if (d.fillOn) delete d.fillOn; else d.fillOn = true; }
        else if (btn.dataset.act === 'draw-fill-color') { if (!DRAW_COLORS.includes(btn.dataset.color)) return true; d.fill = btn.dataset.color; }
        else { const v = +btn.dataset.v; if (!DRAW_FILL_STEPS.some(([a]) => a === v)) return true; d.fillA = v; }
        channelSave();
        if (chHost) reelRepaint(chHost);
        reelSyncChannelButtons();
        return true;
      }
      if (btn.dataset.act === 'draw-dash') {
        const d = activeChannel(name);
        if (d && (d.kind === 'channel' || d.kind === 'ladder' || d.kind === 'hline')) {
          // A ladder switched to dashed starts on Thin (user, 2026-11-06:
          // "dash lines as an option for the percentage line with thin med
          // and thick. With thin being default"); Medium / Thick from there.
          // Medium since 2026-11-20 (was Thin): "the standard dash lines
          // should be on medium".
          if (d.kind === 'ladder' && btn.dataset.v === '1' && !d.dash) d.strokeWeight = 2;
          if (btn.dataset.v === '1') d.dash = true; else delete d.dash;
          // A ladder set back to dotted stays dotted (see ladderDashOnce).
          if (d.kind === 'ladder') { if (d.dash) delete d.dashOff; else d.dashOff = true; }
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      // Channel ten divisions: on stores `div`, off stores no field.
      if (btn.dataset.act === 'draw-div') {
        const d = activeChannel(name);
        if (d && d.kind === 'channel') {
          if (d.div) delete d.div; else d.div = true;
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      // Every drawing gets an explicit three-level stroke choice. Legacy weight
      // and bold fields remain intact for geometry/older backups; strokeWeight
      // takes precedence for visible strokes without shrinking hit targets.
      if (btn.dataset.act === 'draw-weight') {
        const d = activeChannel(name), v = +btn.dataset.v;
        if (d && [1, 2, 3].includes(v)) {
          d.strokeWeight = v;
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      if (btn.dataset.act === 'draw-color')  {
        const d = activeChannel(name);
        if (d && DRAW_COLORS.includes(btn.dataset.color)) {
          d.color = btn.dataset.color;
          channelSave();
          if (chHost) reelRepaint(chHost);
          reelSyncChannelButtons();
        }
        return true;
      }
      return false;
    };

    // Colour wheel + intensity slider on the selected drawing: live while
    // dragging (no repaint), saved on release.
    const drawInputHost = el => {
      const card = el.closest('.reel-card');
      return card && card.querySelector('.reel-chart');
    };
    document.addEventListener('input', e => {
      const r = e.target.closest('input[data-act="draw-any-color"], input[data-act="draw-any-fill"], input[data-act="draw-any-glow"], input[data-act="draw-fill-a"]');
      if (!r) return;
      const h = drawInputHost(r);
      if (r.dataset.act === 'draw-any-glow') {
        const g = h && h.querySelector('.reel-draw.is-sel');
        if (g && DRAW_HEX.test(r.value)) g.style.setProperty('--reel-glow', r.value);
        return;
      }
      // Background strength slider: live on the drawn shape, saved on release.
      if (r.dataset.act === 'draw-fill-a') {
        const v = Math.max(FILL_MIN, Math.min(FILL_MAX, +r.value));
        (h ? h.querySelectorAll('.reel-draw.is-sel .reel-fill') : []).forEach(fe => { fe.style.fillOpacity = String(v / 100); });
        const out = r.parentElement.querySelector('b');
        if (out) out.textContent = Math.round(v / FILL_MAX * 100) + '%';
        return;
      }
      if (r.dataset.act === 'draw-any-fill') {
        const fe = h && h.querySelector('.reel-draw.is-sel .reel-fill');
        if (fe && DRAW_HEX.test(r.value)) fe.style.fill = r.value;
        // The Strength track shades from pale to this colour (2026-11-28).
        if (DRAW_HEX.test(r.value)) {
          const panel = r.closest('.reel-tab-fill');
          const slider = panel && panel.querySelector('input[data-act="draw-fill-a"]');
          if (slider) slider.style.setProperty('--sw', r.value);
          const sw = r.closest('.reel-swatch-any');
          if (sw) sw.style.setProperty('--sw', r.value);
        }
        return;
      }
      const g = h && h.querySelector('.reel-draw.is-sel');
      if (DRAW_HEX.test(r.value)) {
        if (g) g.style.setProperty('--reel-ch-color', r.value);
        const sw = r.closest('.reel-swatch-any');
        if (sw) sw.style.setProperty('--sw', r.value);
      }
    });
    document.addEventListener('change', e => {
      const r = e.target.closest('input[data-act="draw-any-color"], input[data-act="draw-any-fill"], input[data-act="draw-any-glow"], input[data-act="draw-fill-a"]');
      if (!r) return;
      const name = r.dataset.name;
      channelSeedCommit(name);
      const d = activeChannel(name);
      if (r.dataset.act === 'draw-fill-a') {
        if (!d || !DRAW_FILLABLE.has(d.kind)) return;
        d.fillA = Math.max(FILL_MIN, Math.min(FILL_MAX, Math.round(+r.value)));
        channelSave();
        const h = drawInputHost(r);
        if (h) reelRepaint(h);
        return;
      }
      if (!d || !DRAW_HEX.test(r.value)) return;
      if (r.dataset.act === 'draw-any-fill') d.fill = r.value.toLowerCase();
      else if (r.dataset.act === 'draw-any-glow') { if (d.kind !== 'ladder') return; d.glowColor = r.value.toLowerCase(); }
      else d.color = r.value.toLowerCase();
      channelSave();
      const h = drawInputHost(r);
      if (h) reelRepaint(h);
      reelSyncChannelButtons();
    });
    // A Position field's number onto its drawing; false when it is not one.
    const posApplyField = (r, d) => {
      const f = r.dataset.f, v = parseFloat(String(r.value).replace(/\s/g, '').replace(',', '.'));
      const ok = Number.isFinite(v) && (f === 'hold' ? v >= 0 : v > 0);
      if (!ok) return false;
      if (r.dataset.i != null) {
        const a = Array.isArray(d.adds) && d.adds[+r.dataset.i];
        if (!a) return false;
        a[{ ap: 'p', aa: 'amt', as: 'sl' }[f]] = v;
      } else if (['amt', 'p', 'tp', 'sl', 'bal', 'risk', 'hold'].includes(f)) {
        d[f] = f === 'hold' ? Math.floor(v) : v;
      } else return false;
      return true;
    };
    // While a number is typed, the chart's pills (TOTAL, TP, SL) follow it
    // (user, 2026-12-03: "see the rand value for the whole trade change").
    // Only the chart is redrawn, so the box keeps the cursor.
    document.addEventListener('input', e => {
      const r = e.target.closest('input[data-act="pos-field"]');
      if (!r) return;
      channelSeedCommit(r.dataset.name);
      const d = activeChannel(r.dataset.name);
      if (!d || d.kind !== 'pos' || !posApplyField(r, d)) return;
      const h = drawInputHost(r);
      if (h) reelRepaint(h);
    });
    // On change (Enter or leaving the box) the number is saved and the
    // Position tab is rebuilt with the new figures.
    document.addEventListener('change', e => {
      const r = e.target.closest('input[data-act="pos-field"]');
      if (!r) return;
      const name = r.dataset.name;
      channelSeedCommit(name);
      const d = activeChannel(name);
      if (!d || d.kind !== 'pos') return;
      if (posApplyField(r, d)) {
        if (r.dataset.f === 'bal' || r.dataset.f === 'risk') {
          try { localStorage.setItem(POS_ACCOUNT_KEY, JSON.stringify({ bal: d.bal, risk: d.risk })); } catch (_) { /* preference */ }
        }
        d.ed = new Date().toISOString();
        channelSave();
      }
      const h = drawInputHost(r);
      if (h) reelRepaint(h);
      reelSyncChannelButtons();
    });

    // Card actions — delegated, so re-rendering the reel never orphans them.
    const host = document.getElementById('chartReel');
    if (host) {
      host.addEventListener('click', e => {
        if (window.__reelBtnAct(e)) return;
        // Tapping the chart itself opens the full instrument view — but a pan
        // or a handle drag ends in a click too, and while a channel is being
        // edited every tap on the chart is aimed at the channel, not the modal.
        const card = e.target.closest('.reel-card');
        if (!card || !e.target.closest('.reel-chart')) return;
        if (reel.editing === card.dataset.name) return;
        if (Date.now() - (reel.lastGestureAt || 0) < 350) return;
        window.SP.openModal(card.dataset.name);
      });
    }
  }


  // ── Filter dropdown clamping ─────────────────────────────────────────
  // Every .filter-pop opens left-anchored under its pill, which runs off the
  // right of a narrow screen for a pill near the right edge. The old fix
  // right-aligned the LAST pill, which broke the moment the pill rows wrapped:
  // the last pill is then the leftmost one on row two, and right-aligning sent
  // its menu off the left of the screen. So measure where it actually landed
  // and slide it back inside. Applies to both tabs' pills — same class.
  function clampFilterPop(pill) {
    const pop = pill.querySelector('.filter-pop');
    if (!pop) return;
    pop.style.transform = '';           // measure un-nudged
    const margin = 8;
    const r = pop.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    let dx = 0;
    if (r.right > vw - margin) dx = (vw - margin) - r.right;   // pull left
    if (r.left + dx < margin)  dx = margin - r.left;           // but never past the left edge
    if (dx) pop.style.transform = `translateX(${Math.round(dx)}px)`;
  }

  function wireFilterPopClamp() {
    // `toggle` does not bubble, so listen in the capture phase.
    document.addEventListener('toggle', e => {
      const pill = e.target;
      if (!(pill instanceof HTMLElement) || !pill.classList.contains('filter-pill')) return;
      if (pill.open) clampFilterPop(pill);
    }, true);

    window.addEventListener('resize', debounce(() => {
      document.querySelectorAll('.filter-pill[open]').forEach(clampFilterPop);
    }, 150));
  }

  // Wired here, not with the other boot wiring: `reel` is declared in this
  // block, so an earlier call would hit its temporal dead zone.
  wireReel();
  wireReelNav();
  wireFilterPopClamp();

})();
