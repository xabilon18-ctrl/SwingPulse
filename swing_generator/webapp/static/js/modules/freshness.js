/* Quote, completed-bar and dataset times have separate meanings. */
(function (root) {
  'use strict';
  function timestamp(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? (value < 1e12 ? value * 1000 : value) : null;
    if (typeof value !== 'string' || !value.trim()) return null;
    let text = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) text += 'T00:00:00Z';
    else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?$/.test(text)) text = text.replace(' ', 'T') + 'Z';
    const ms = Date.parse(text);
    return Number.isFinite(ms) ? ms : null;
  }
  function age(value, now = Date.now()) { const ms = timestamp(value); return ms == null ? null : Math.max(0, now - ms); }
  function ago(value, now = Date.now()) {
    const elapsed = age(value, now);
    if (elapsed == null) return 'time unavailable';
    if (elapsed < 60000) return 'just now';
    if (elapsed < 3600000) return Math.floor(elapsed / 60000) + 'm ago';
    if (elapsed < 86400000) return Math.floor(elapsed / 3600000) + 'h ago';
    return Math.floor(elapsed / 86400000) + 'd ago';
  }
  function time(value, date = false) {
    const ms = timestamp(value);
    if (ms == null) return 'unavailable';
    return new Date(ms).toLocaleString([], date ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
  }
  // Cash indices the Watchlist prices from the INDEX itself (2026-11-02): they
  // print only in their exchange's regular hours, so before the open they read
  // "Opens 10:00" instead of a red "No recent quote". [zone, [[open, close]...]]
  // in local minutes; Hong Kong breaks for lunch. Indices priced from a
  // near-24h future (US500 via ES=F, US100, US30, RUSSELL, NI225) are NOT
  // here — their quote keeps printing outside cash hours. Yahoo carries no
  // usable future for these (measured 2026-11-02, PR #120).
  const EU = [[540, 1050]];
  const HK = [[570, 720], [780, 960]];
  const INDEX_SESSIONS = {
    '^GDAXI': ['Europe/Berlin', EU], '^STOXX50E': ['Europe/Berlin', EU], '^FCHI': ['Europe/Paris', EU],
    '^IBEX': ['Europe/Madrid', EU], '^AEX': ['Europe/Amsterdam', EU], 'FTSEMIB.MI': ['Europe/Rome', EU],
    '^SSMI': ['Europe/Zurich', EU], '^FTSE': ['Europe/London', [[480, 990]]],
    '^SOX': ['America/New_York', [[570, 960]]], '^GSPTSE': ['America/Toronto', [[570, 960]]],
    '^HSI': ['Asia/Hong_Kong', HK], '^HSCE': ['Asia/Hong_Kong', HK], '2822.HK': ['Asia/Hong_Kong', HK],
    '^TWII': ['Asia/Taipei', [[540, 810]]], '^STI': ['Asia/Singapore', [[540, 1020]]],
    '^AXJO': ['Australia/Sydney', [[600, 960]]], '^J200.JO': ['Africa/Johannesburg', [[540, 1020]]],
  };
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function localClock(zone, ms) {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
    const get = type => parts.find(p => p.type === type).value;
    return { day: DAYS.indexOf(get('weekday')), minute: +get('hour') * 60 + +get('minute') };
  }
  // The next regular open as an instant. Exchange holidays are not known.
  function nextOpen(zone, spans, now) {
    const at = localClock(zone, now);
    for (let d = 0; d <= 7; d++) {
      const day = (at.day + d) % 7;
      if (day === 0 || day === 6) continue;
      for (const [open] of spans) {
        if (d === 0 && open <= at.minute) continue;
        let ms = Math.floor(now / 60000) * 60000 + (d * 1440 + open - at.minute) * 60000;
        // A daylight-saving change in between moves the wall clock: correct it.
        const drift = localClock(zone, ms).minute - open;
        if (drift) ms -= ((((drift + 720) % 1440) + 1440) % 1440 - 720) * 60000;
        return ms;
      }
    }
    return null;
  }
  function opensLabel(ms, now) {
    const d = new Date(ms), sameDay = d.toDateString() === new Date(now).toDateString();
    const hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    return 'Opens ' + (sameDay ? '' : d.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ') + hm;
  }
  // FUTURES HOURS (2026-12-31), New York minutes of the week from Sunday 00:00,
  // checked on two weeks of 15m bars: CME indices, metals and energy trade
  // Sunday 18:00 to Friday 17:00 with an hour's break each day; grains and
  // cotton have their own; cocoa, coffee and sugar the day session only.
  const week = (days, open, close, after = 0) => days.map(d => [d * 1440 + open, (d + after) * 1440 + close]);
  const EVES = [0, 1, 2, 3, 4], WEEKDAYS = [1, 2, 3, 4, 5];
  const CME = week(EVES, 1080, 1020, 1);
  const GRAINS = [...week(EVES, 1200, 525, 1), ...week(WEEKDAYS, 570, 860)].sort((a, b) => a[0] - b[0]);
  const FUTURES = { 'ZC=F': GRAINS, 'ZW=F': GRAINS, 'ZS=F': GRAINS, 'ZO=F': GRAINS, 'CT=F': week(EVES, 1260, 860, 1),
    'CC=F': week(WEEKDAYS, 285, 810), 'KC=F': week(WEEKDAYS, 255, 810), 'SB=F': week(WEEKDAYS, 210, 780) };
  function futuresSession(spans, now) {
    const zone = 'America/New_York', clock = localClock(zone, now), at = clock.day * 1440 + clock.minute;
    if (spans.some(([a, b]) => at >= a && at < b)) return { known: true, closed: false };
    const wait = Math.min(...spans.map(([a]) => (a - at + 10080) % 10080));
    let ms = Math.floor(now / 60000) * 60000 + wait * 60000;
    const drift = localClock(zone, ms).minute - (at + wait) % 1440;      // daylight saving in between
    if (drift) ms -= ((((drift + 720) % 1440) + 1440) % 1440 - 720) * 60000;
    return { known: true, closed: true, label: opensLabel(ms, now), note: 'Session closed · regular hours; holidays may differ' };
  }
  // Only claim a closed session when its regular hours are known. Quote age
  // alone cannot distinguish a closed exchange from a broken price feed.
  // Hours published with the quote (quotes.json `oh`, 2026-12-22): seven
  // days from Sunday, each a list of [open, close] minutes of the UTC day.
  // Capital.com's own week, holidays included, for the indices priced there.
  function publishedSession(days, now) {
    const t = new Date(now), day = t.getUTCDay(), minute = t.getUTCHours() * 60 + t.getUTCMinutes();
    if ((days[day] || []).some(([a, b]) => minute >= a && minute < b)) return { known: true, closed: false };
    for (let d = 0; d < 7; d++) {
      const starts = (days[(day + d) % 7] || []).map(([a]) => a).filter(a => d > 0 || a > minute).sort((x, y) => x - y);
      if (starts.length) {
        const ms = Math.floor(now / 60000) * 60000 + (d * 1440 + starts[0] - minute) * 60000;
        return { known: true, closed: true, label: opensLabel(ms, now), note: 'Session closed · broker hours this week' };
      }
    }
    return { known: true, closed: true, label: 'Session closed', note: 'Session closed · broker hours this week' };
  }
  // The Crypto class also holds shares (COIN, MSTR ...), which keep share hours.
  const classOf = (assetClass, symbol) => assetClass === 'Crypto' && /^[A-Z][A-Z0-9]*$/.test(symbol) ? 'Equity' : assetClass;
  function session({ assetClass: group = '', symbol = '', feed = '', hours: published = null } = {}, now = Date.now()) {
    const assetClass = classOf(group, symbol);
    if (Array.isArray(published) && published.length === 7) return publishedSession(published, now);
    // Keyed by ticker alone: SOX lives in the US100 group, so its class is Equity.
    const idx = INDEX_SESSIONS[symbol];
    if (idx) {
      const [zone, spans] = idx, at = localClock(zone, now);
      const open = at.day > 0 && at.day < 6 && spans.some(([a, b]) => at.minute >= a && at.minute < b);
      if (open) return { known: true, closed: false };
      const next = nextOpen(zone, spans, now);
      return { known: true, closed: true, label: next == null ? 'Session closed' : opensLabel(next, now),
        note: 'Session closed · regular hours; holidays may differ' };
    }
    // GOLD's second source is a token that never closes, so it is not here.
    if (/=F$/.test(feed) && !/-USDT?$/.test(symbol)) return futuresSession(FUTURES[feed] || CME, now);
    if (assetClass === 'Crypto' || /-USD[T]?$/.test(symbol)) return { known: true, closed: false };
    if (assetClass === 'Currency' || symbol.endsWith('=X') || /^CCY_/.test(symbol)) {
      // Forex trades Sunday 17:00 to Friday 17:00 NEW YORK time. Fixed UTC
      // hours (22:00) were right only in northern winter; in summer the market
      // opens and closes at 21:00 UTC, so the label was an hour off each end.
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now));
      const day = parts.find(p => p.type === 'weekday').value, hour = +parts.find(p => p.type === 'hour').value;
      return { known: true, closed: day === 'Sat' || day === 'Fri' && hour >= 17 || day === 'Sun' && hour < 17, label: 'Market closed' };
    }
    if (assetClass !== 'Equity') return { known: false, closed: false };
    const exchanges = { '.L': ['Europe/London', 480, 990], '.DE': ['Europe/Berlin', 540, 1050], '.PA': ['Europe/Paris', 540, 1050], '.AS': ['Europe/Amsterdam', 540, 1050], '.MI': ['Europe/Rome', 540, 1050], '.MC': ['Europe/Madrid', 540, 1050], '.SW': ['Europe/Zurich', 540, 1050], '.JO': ['Africa/Johannesburg', 540, 1020], '.TO': ['America/Toronto', 570, 960], '.AX': ['Australia/Sydney', 600, 960] };
    const suffix = Object.keys(exchanges).find(key => symbol.endsWith(key));
    const hours = suffix ? exchanges[suffix] : /^[A-Z][A-Z0-9-]*$/.test(symbol) ? ['America/New_York', 570, 960] : null;
    if (!hours) return { known: false, closed: false };
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: hours[0], weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now));
    const get = type => parts.find(p => p.type === type).value;
    const minute = +get('hour') * 60 + +get('minute');
    return { known: true, closed: ['Sat', 'Sun'].includes(get('weekday')) || minute < hours[1] || minute >= hours[2], label: 'Session closed', note: 'Regular session hours; holidays may differ' };
  }
  // PRICE DELAYED (user, 2026-12-31, after Yahoo stopped sending bars for 20
  // futures and nothing said so): the market has been open for the whole of
  // `lateAfter` minutes and no price came in that time. Never when the hours are
  // not known, or on a holiday.
  // `polled` false: the live feed was not asked for it (a row off the screen), so
  // its price is the hourly run's.
  function lateAfter({ assetClass: group = '', symbol = '', feed = '', hours = null, polled = true } = {}) {
    const assetClass = classOf(group, symbol);
    if (polled && /^CAPITAL:/.test(feed)) return 60;                          // its live price
    if (feed !== 'ZO=F' && !polled || hours || /^(CCY_|CAPITAL:)/.test(feed || symbol)) return 150;        // priced by the hourly run: one missed run
    if (feed === 'ZO=F') return 360;                                          // oats can go five hours without a trade
    return FUTURES[feed] || assetClass === 'Equity' ? 120 : 60;               // a thin share can go an hour
  }
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
    const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
    return Date.UTC(y, Math.floor(n / 31) - 1, n % 31 + 1);
  }
  // New Year, Good Friday and Christmas for all; for a US market the other
  // days New York is shut too (futures stop early on them). A date is the New
  // York one seven hours on: an evening session belongs to the next day.
  function holiday(info, now) {
    const { symbol = '', feed = '' } = info, assetClass = classOf(info.assetClass || '', symbol);
    if (assetClass === 'Crypto') return false;
    const ny = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
    const [y, m, d] = ny.format(new Date(now + 7 * 3600000)).split('-').map(Number), dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const today = ny.format(new Date(now)).slice(5);
    if ([`${m}-${d}`, today.replace(/^0/, '').replace('-0', '-')].some(x => x === '1-1' || x === '12-25')) return true;
    if (Date.UTC(y, m - 1, d) === easter(y) - 2 * 864e5) return true;
    if (!(/=F$/.test(feed) || assetClass === 'Equity' && /^[A-Z][A-Z0-9-]*$/.test(symbol) || symbol === '^SOX')) return false;
    const nth = Math.ceil(d / 7), on = (mm, dd) => m === mm && (d === dd || dow === 1 && d === dd + 1 || dow === 5 && d === dd - 1);
    return dow === 1 && (nth === 3 && (m === 1 || m === 2) || m === 5 && d > 24 || m === 9 && nth === 1)
      || dow === 4 && m === 11 && nth === 4 || on(6, 19) || on(7, 4) || on(12, 25) || dow === 1 && m === 1 && d === 2;
  }
  function isLate(elapsed, info, now) {
    const wait = lateAfter(info);
    if (elapsed < wait * 60000 || holiday(info, now)) return false;
    for (let m = 0; m <= wait; m += 15) { const s = session(info, now - m * 60000); if (!s.known || s.closed) return false; }
    return true;
  }
  const span = ms => ms < 2 * 3600000 ? Math.floor(ms / 60000) + 'm' : ms < 2 * 864e5 ? Math.floor(ms / 3600000) + 'h' : Math.floor(ms / 864e5) + 'd';
  function quote(value, info = {}, now = Date.now()) {
    const elapsed = age(value, now), market = session(info, now);
    if (elapsed == null) return { state: 'unknown', label: 'Quote time unavailable', detail: 'No quote timestamp received' };
    const detail = 'Last quote ' + time(value, true) + ' · ' + ago(value, now);
    if (market.closed) return { state: 'closed', label: market.label, detail: detail + (market.note ? ' · ' + market.note : '') };
    // A share may simply not have traded; anything else has a broken feed.
    if (isLate(elapsed, info, now)) return { state: 'stale', late: true, label: (classOf(info.assetClass, info.symbol || '') === 'Equity' && !/=F$/.test(info.feed || '') ? 'No price ' : 'Delayed ') + span(elapsed), detail };
    if (elapsed >= 60 * 60000) return { state: 'stale', label: 'No recent quote', detail };
    if (elapsed >= 8 * 60000) return { state: 'delayed', label: Math.floor(elapsed / 60000) + 'm delayed', detail };
    return { state: 'recent', label: 'Recent quote', detail };
  }
  function dataset(value, failed = false, now = Date.now()) {
    // This device could not load the data; the hourly update itself may be fine.
    if (failed === 'load') return { state: 'failed', short: "Couldn't load", label: "Couldn't load the latest data on this device", detail: 'Showing the last loaded data · trying again every minute' };
    if (failed) return { state: 'failed', label: 'Data update failed', detail: 'Showing the last available data' };
    const elapsed = age(value, now);
    if (elapsed == null) return { state: 'unknown', label: 'Data update time unavailable', detail: '' };
    // Hourly publication runs around the clock; allow 30 minutes of headroom
    // for fetching, computation and upload before reporting an overdue update.
    const overdue = elapsed > 90 * 60000;
    return { state: overdue ? 'stale' : 'ok', label: 'Data updated ' + ago(value, now), detail: 'Last successful update ' + time(value, true) + (overdue ? ' · Update overdue' : '') };
  }
  function chartTime(value, tf, weekday = false, zone = false) {
    const ms = timestamp(value);
    if (ms == null) return 'unavailable';
    // Intraday feed timestamps are UTC instants; display them in the device's
    // timezone. A daily bar is a market-session date, not midnight to convert.
    const daily = tf === 'D' || /^\d{4}-\d{2}-\d{2}$/.test(String(value));
    const d = new Date(ms);
    // A Yearly bar is a calendar year: "2025", not its first day "1 Jan".
    if (tf === 'Y') return String(d.getUTCFullYear());
    const date = d.toLocaleDateString('en-GB', {
      day: 'numeric', month: 'short', ...(weekday ? { weekday: 'short' } : {}),
      ...(daily ? { timeZone: 'UTC' } : {}),
    });
    return daily ? date : date + ' ' + d.toLocaleTimeString('en-GB', {
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      ...(zone ? { timeZoneName: 'short' } : {}),
    });
  }
  function chart(value, tf, now = Date.now(), forming = null) {
    const provisional = !!forming && forming.t === value;
    const end = provisional ? timestamp(forming.closes_at) : null;
    const state = provisional ? (end != null && now >= end ? 'Awaiting final update' : 'Still forming') : '';
    // Monthly bars are dated like Daily ones, by their first day.
    const dated = { D: 'daily', M: 'monthly', Y: 'yearly' }[tf];
    return { label: provisional ? tf + ' candle · ' + state : 'Last completed ' + (dated || tf) + ' bar', state,
      time: chartTime(value, tf), detailTime: chartTime(value, tf, false, true),
      basis: dated ? 'session date' : 'local', age: ago(value, now) };
  }
  const api = Object.freeze({ timestamp, age, ago, time, session, quote, dataset, chartTime, chart });
  (root.SwingPulseModules ||= {}).freshness = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
