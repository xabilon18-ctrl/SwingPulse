"""
Yahoo Finance data fetcher with incremental disk-based parquet cache.

Strategy:
  - First run / force_refresh: downloads full history from scratch.
  - Daily runs: fetches ONLY bars newer than the last cached date (~1-2 rows)
                then appends to the existing parquet file.
  - Cache < 20 hours old: returned as-is (no network call at all).
  - Network failure: falls back to existing cache rather than crashing.
"""

from __future__ import annotations

import os
import time
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
import yfinance as yf

import capital_feed
import exchange_feed
from _active_config import (HISTORY_YEARS, CACHE_DIR, MIN_ROWS_REQUIRED, H4_SOURCE, CAPITAL_SOURCE,
                            FIVE_MIN_PERIOD, FIVE_MIN_KEEP_DAYS)


def h4_ticker(ticker: str) -> str:
    """The ticker the 4H timeframe is built from.

    A cash index's 1h feed is regular-session only (~2 four-hour bars a
    session), so its 4H ribbon reaches ~3x further back than the 24h contract
    the instrument is actually charted on. H4_SOURCE redirects the 4H feed to
    that contract. DAILY is unaffected and still comes from `ticker` — the two
    timeframes are independent. See config.py §"4H bar geometry".
    """
    # Non-US indices: Capital.com's index CFD, only when its secrets are set
    # (config.CAPITAL_SOURCE); without them, the cash index (or CHINA50's
    # SGX future). Checked first: it replaces SGX_FRONT for CHINA50.
    if _capital(ticker):
        return CAPITAL_SOURCE[ticker]
    if ticker in SGX_FRONT:
        return sgx_front(SGX_FRONT[ticker])
    return H4_SOURCE.get(ticker, ticker)


def _capital(ticker: str) -> bool:
    return ticker in CAPITAL_SOURCE and capital_feed.configured()


def level_ref(ticker: str) -> str | None:
    """The ticker whose LEVEL the intraday feed is shifted to, or None. A
    Capital.com CFD is on the cash / spot level already."""
    return None if _capital(ticker) else FIVE_MIN_LEVEL_REF.get(ticker)


# ── SGX front-month futures (2026-09-24) ─────────────────────────────────────
# CHINA50 is the user's FOREX.com "China A50 CFD" (TradingView FOREXCOM:CHINA50,
# ~14,300 index points), priced off SGX's FTSE China A50 future. Yahoo carries
# the SGX contracts per month (CN-U26.SI = Sep 2026) — 5m, day session only
# (01:00-08:35 UTC; the night session is not on Yahoo), ~60 days deep, no
# daily history. So the 5m chart reads the FRONT contract, rolled
# automatically: of this month's and the next two, the one that traded the
# most on its latest day. Daily history comes from the CSOP A50 ETF 2822.HK
# (from 2012) scaled to index points — see daily_level_scale.
SGX_FRONT = {'2822.HK': 'CN'}
_MONTH_CODES = 'FGHJKMNQUVXZ'


def sgx_candidates(root: str, now=None) -> list[str]:
    now = now or _utc_now()
    out = []
    for k in range(3):
        m = (now.month - 1 + k) % 12
        y = now.year + (now.month - 1 + k) // 12
        out.append(f'{root}-{_MONTH_CODES[m]}{y % 100:02d}.SI')
    return out


def sgx_front(root: str) -> str:
    """The most-traded of the candidate contracts on its latest day in the 5m
    cache; this month's contract when nothing is cached yet."""
    best, best_vol = None, -1
    for sym in sgx_candidates(root):
        path = _cache_path(sym, suffix='5m')
        try:
            df = pd.read_parquet(path, columns=['Volume'])
            last = df.index[-1]
            vol = float(df['Volume'][df.index.normalize() == last.normalize()].sum())
            # A contract whose last print is days older than today's front has
            # expired: judge only on bars from the last 3 days.
            if (_utc_now() - (last.tz_convert('UTC').tz_localize(None) if last.tzinfo else last)).days > 3:
                continue
            if vol > best_vol:
                best, best_vol = sym, vol
        except Exception:
            continue
    return best or sgx_candidates(root)[0]


# Daily bars of these tickers are multiplied by a factor so the DAILY chart is
# in the same units as the 5m source (index points, not the ETF's HK$). One
# constant across the whole history: MAs, crossings, % moves and every signal
# are unchanged by it — only the axis labels move. Factor = median over the
# last 10 shared days of (front-contract 5m close nearest 08:00 UTC) /
# (ETF daily close), recomputed each run.
DAILY_SCALE_FROM_5M = {'2822.HK'}


def daily_level_scale(ticker: str, daily: pd.DataFrame) -> float:
    if ticker not in DAILY_SCALE_FROM_5M or daily is None or daily.empty:
        return 1.0
    try:
        five = pd.read_parquet(_cache_path(h4_ticker(ticker), suffix='5m'), columns=['Close'])
        if five.index.tz is not None:
            five.index = five.index.tz_convert('UTC').tz_localize(None)
        d = daily.copy()
        if d.index.tz is not None:
            d.index = d.index.tz_localize(None)
        ratios = []
        for day, row in d['Close'].dropna().tail(15).items():
            seg = five['Close'][(five.index.normalize() == pd.Timestamp(day).normalize())
                                & (five.index.hour < 8)]
            if len(seg) and row:
                ratios.append(float(seg.iloc[-1]) / float(row))
        ratios = ratios[-10:]
        return float(pd.Series(ratios).median()) if ratios else 1.0
    except Exception:
        return 1.0


# ── Daily bars repaired from the hourly feed (2026-10-31) ─────────────────
# User, PALLADIUM Daily screenshot: "Why palladium platinum and silver candles
# or bars look like they breaking up." Measured on the live Daily chart feed:
#   * FLAT BARS. Yahoo's daily PA=F / PL=F print one price for the day
#     (open = high = low = close) on 72% / 59% of days since 2025 — a dot, not
#     a bar; a row of dots at different levels reads as a dashed line. Across
#     814 instruments the others with >= 10% are USDCNH 73%, COCOA 25%,
#     COTTON 17%, COFFEE 15%, OATMEAL 14% (SILVER 8%, GOLD 3%).
#   * TRUNCATED METAL FUTURES. Even on the days Yahoo gives a range, the COMEX
#     metals' daily bar covers about HALF of what traded: the hourly feed's
#     range over the same trade date is 1.98x the daily on SILVER, 2.14x
#     PALLADIUM, 2.00x PLATINUM, 1.85x COPPER, 1.50x GC=F (raw fixture). The
#     median instrument is 1.00x, and so are CL=F, WHEAT, COCOA and OATMEAL.
#   * WEEKEND STUBS. Since the weekend runs went hourly (late Aug/Sep), a run
#     on Saturday/Sunday captures Yahoo's live weekend snapshot of a currency or
#     futures contract as a bar dated that day, and the cache keeps it: 91
#     non-crypto instruments carry 5-19 of them, none before 2026-08-29. Their
#     13 years of history hold none, so each is an extra bar the ribbon counts
#     (PALLADIUM's "Downtrend since 27 Sep 2026" is dated on one: a Sunday).
# The hourly feed is clean (PALLADIUM 0 flat bars of 2,921, PLATINUM 2, SILVER
# 5), so a daily bar is rebuilt from the instrument's OWN hourly file (its own
# ticker, never the h4_ticker redirect: a cash index's hourly is its future).
# Hourly bars are grouped by CME TRADE DATE — 18:00 New York opens the next
# date. On the raw CL=F fixture that reproduces Yahoo's daily high/low exactly
# on 75% of days and its open on 75%, against 53% / 1% for UTC days; a session
# that never trades across 18:00 New York (equities, ICE softs) is unaffected.
# The hourly series runs at an offset from the daily (another contract month,
# dividend adjustment): ~+0.5% on the metals, 3-10% on the softs' flat days,
# which fall where Yahoo's daily sits on a near-expiry month that no longer
# trades while the hourly has moved on. The bars are scaled by
# the rolling median of daily close / hourly close over the previous
# DAILY_REPAIR_BASIS_DAYS trade dates (trailing — no look-ahead), snapped to
# exactly 1 within DAILY_REPAIR_SNAP so a feed that already agrees stays put.
#   flat bar (any instrument):  open/high/low from the hourly, close KEPT
#                               (Yahoo's close is the settlement)
#   futures (=F), other days:   high/low widened to every hourly print; never
#                               narrowed, open and close kept — ONLY when the
#                               feed is measurably truncated: the median hourly
#                               range over the frame's own non-flat days is
#                               >= DAILY_REPAIR_TRUNCATED x the daily (gold
#                               1.50x, other metals 1.85-2.14x). CL=F (1.00x)
#                               is left alone: widening it anyway moved 54
#                               bars, clustered on its roll
#                               dates (16th-22nd) where the hourly and daily
#                               feeds briefly quote different contract months.
# Hourly history is ~729 days, so bars older than that are left as they are.
DAILY_REPAIR_MIN_HOURS  = 3      # hourly bars a trade date needs to rebuild a bar
DAILY_REPAIR_BASIS_DAYS = 20     # trade dates in the rolling close/close median
DAILY_REPAIR_MAX_BASIS  = 0.10   # largest daily/hourly level gap accepted: a contract-month
                                 # spread (softs 3-10% near expiry), never a split (50%+)
DAILY_REPAIR_MAX_DEV    = 0.03   # skip a date whose own close ratio is this far off the scale
DAILY_REPAIR_SNAP       = 0.0025 # a scale within 0.25% of 1 is the same series: use 1 exactly
DAILY_REPAIR_TRUNCATED  = 1.3    # hourly/daily range median at which a futures feed is truncated
                                 # (measured: GC=F 1.50, metals 1.85-2.14 | COFFEE 1.19, CL/WHEAT/COCOA 1.00)
DAILY_REPAIR_MIN_DAYS   = 20     # shared non-flat days needed to measure that ratio
DAILY_REPAIR_LOOKBACK   = 800    # daily bars searched for flat ones (hourly reaches ~729 days)
# A frame trades weekends when weekend bars are a real share of it (crypto
# 2/7 = 29%). Weekend stubs on a currency are 19 bars in ~3,300 (0.6%).
WEEKEND_TRADER_SHARE    = 0.15


def drop_weekend_stubs(df: pd.DataFrame) -> pd.DataFrame:
    """Drop Saturday/Sunday daily bars from a market that does not trade weekends.

    Crypto keeps them. The test is the frame's own history, not a ticker list:
    weekend bars are 29% of a coin's days and under 1% of a currency's."""
    if df is None or df.empty:
        return df
    weekend = pd.DatetimeIndex(df.index).day_of_week >= 5
    n = int(weekend.sum())
    if n == 0 or n / len(df) >= WEEKEND_TRADER_SHARE:
        return df
    return df[~weekend]


def _trade_dates(idx: pd.DatetimeIndex) -> pd.DatetimeIndex:
    """CME trade date of each UTC-naive hourly timestamp: 18:00 New York (the
    Globex open) starts the next date. A bar earlier in the New York day keeps
    its date, so a session that does not cross 18:00 NY is grouped by its own day."""
    ny = pd.DatetimeIndex(idx).tz_localize('UTC').tz_convert('America/New_York')
    return (ny + pd.Timedelta(hours=6)).tz_localize(None).normalize()


# ── Bars printed in a unit 100x off (2026-11-26) ───────────────────────────
# User: "check that all bars are updating ... check all and time frames". A
# sweep of every live chart found Yahoo printing some JSE bars in rand among
# bars in cents (and the reverse): EPS 134 -> 1.34 -> 134 eleven times since
# 2024, MCZ 192 -> 1.92, WEZ 0.45 for a whole year (2025-06-10 to 2026-06-02),
# SBK, PAN, CPR, and on 1H KP2 72 -> 0.71 -> 71. One such bar drags every MA
# that spans it. A one-bar step of x100 (or x1/100) in the close is never a
# market move, so the bars are put back on the unit of the NEWEST bar.
HUNDRED_STEP = (70.0, 140.0)    # a close-to-close ratio in this band (or its inverse) is a unit slip


def fix_hundredfold(df: pd.DataFrame) -> pd.DataFrame:
    """df with every bar on the newest bar's price unit (a copy when changed).

    A run of bars between a x1/100 step and the next x100 step (or the other
    way round) is put back on its neighbours' unit; the oldest bars before a
    first, unpaired step go onto the newer unit. An Open/High/Low left on the
    other unit than its own bar's close (100x off it) is moved to the close's.
    Volume is untouched."""
    if df is None or df.empty or 'Close' not in df.columns or len(df) < 2:
        return df
    c = df['Close'].to_numpy(dtype=float)
    lo, hi = HUNDRED_STEP
    with np.errstate(divide='ignore', invalid='ignore'):
        r = c[1:] / c[:-1]                      # r[i]: bar i+1 against bar i
    up = (r >= lo) & (r <= hi)                  # bar i+1 is 100x bar i: bar i is in the smaller unit
    down = (r >= 1 / hi) & (r <= 1 / lo)
    cols = [k for k in ('Open', 'High', 'Low', 'Close') if k in df.columns]
    vals = {k: df[k].to_numpy(dtype=float) for k in cols}
    with np.errstate(divide='ignore', invalid='ignore'):
        stray = {k: ((vals[k] / c >= lo) & (vals[k] / c <= hi), (c / vals[k] >= lo) & (c / vals[k] <= hi))
                 for k in cols if k != 'Close'}
    if not up.any() and not down.any() and not any(a.any() or b.any() for a, b in stray.values()):
        return df
    # Pair each step with the next one the other way: the bars between them
    # are the slip. Only a first step left unpaired puts everything before it
    # (the oldest bars) on the newer unit; any other unpaired step is left as
    # it is, so one missed step can never rescale good history.
    steps = [(i, 1 if up[i] else -1) for i in np.flatnonzero(up | down)]
    g = np.ones(len(c))
    k = 0
    while k < len(steps):
        i, sign = steps[k]
        if k + 1 < len(steps) and steps[k + 1][1] == -sign:
            j = steps[k + 1][0]
            g[i + 1:j + 1] = 100.0 if sign < 0 else 0.01
            k += 2
            continue
        if k == 0:
            g[:i + 1] = 100.0 if sign > 0 else 0.01
        k += 1
    out = df.copy()
    for k in cols:
        v = vals[k].copy()
        if k != 'Close':
            big, small = stray[k]
            v[big] /= 100.0
            v[small] *= 100.0
        out[k] = v * g
    return out


# ── 1H on the Daily's price level (2026-11-26) ──────────────────────────────
# The same sweep: IHG and CPG's 1H read 10,420 -> 140 and 2,073 -> 26.69 on
# one bar. Yahoo moved those London listings from pence to US dollars around
# 2 Jan 2026 and its hourly history still holds the old bars in pence (the
# Daily history was converted). APH and MNST's 1H halve on their 2:1 splits:
# the hourly cache only appends and never re-checks old bars the way fetch()
# does. Either way the older hourly bars sit on another level than the Daily
# of the same instrument, which IS consistent. Measured on each trade date as
# Daily close / last hourly close: where the recent dates agree (within 10%)
# and a block of older dates ending at a cut sits off by more than x1.45
# (a split or a currency; a contract-month spread is under 10%), those older
# hourly bars are scaled by that ratio (5-date rolling median). Read time
# only; the cache on disk is not touched.
HOURLY_LEVEL_BREAK = 1.45
HOURLY_LEVEL_AGREE = 0.10


def align_hourly_level(ticker: str, hourly: pd.DataFrame | None) -> pd.DataFrame | None:
    if hourly is None or hourly.empty or 'Close' not in hourly.columns or ticker in DAILY_SCALE_FROM_5M:
        return hourly
    path = _cache_path(ticker)
    if not os.path.exists(path):
        return hourly
    try:
        daily = fix_hundredfold(_read_cache(path))
        di = pd.DatetimeIndex(daily.index)
        if di.tz is not None:
            di = di.tz_convert('UTC').tz_localize(None)
        dc = pd.Series(daily['Close'].to_numpy(dtype=float), index=di.normalize())
        dc = dc[~dc.index.duplicated(keep='last')]
        hi = pd.DatetimeIndex(hourly.index)
        if hi.tz is not None:
            hi = hi.tz_convert('UTC').tz_localize(None)
        day = hi.normalize()
        hc = pd.Series(hourly['Close'].to_numpy(dtype=float), index=day).dropna()
        hc = hc.groupby(level=0).last()
        common = hc.index.intersection(dc.index)
        if len(common) < 10:
            return hourly
        ratio = (dc.reindex(common) / hc.reindex(common)).replace([np.inf, -np.inf], np.nan).dropna()
        if len(ratio) < 10 or not ((ratio.tail(5) - 1).abs() < HOURLY_LEVEL_AGREE).all():
            return hourly
        off = np.log(ratio).abs() > np.log(HOURLY_LEVEL_BREAK)
        if not off.any():
            return hourly
        cut = off[off].index.max()
        block = ratio[ratio.index <= cut]
        if off.reindex(block.index).mean() < 0.8:      # stray days, not a block
            return hourly
        f = block.rolling(5, min_periods=1, center=True).median()
        fac = f.reindex(f.index.union(pd.DatetimeIndex(day.unique()))).ffill().bfill()
        per_bar = np.where(day <= cut, fac.reindex(day).to_numpy(), 1.0)
        out = hourly.copy()
        for k in ('Open', 'High', 'Low', 'Close'):
            if k in out:
                out[k] = out[k].to_numpy(dtype=float) * per_bar
        return out
    except Exception as exc:
        print(f'    WARN [{ticker}] hourly level check skipped: {exc}')
        return hourly


# ── Intraday on the Daily's futures contract (2026-12-26) ───────────────────
# Yahoo's continuous futures (NG=F ...) switch contract month on different days
# intraday and Daily. Checked against the single contracts: at 08:00 UTC on 23
# Dec 2026 NG=F's hourly went from January (3.51) to February (3.17) while its
# Daily stayed on January, so NGAS's quote read 3.121 on a day whose Daily low
# was 3.385, and the 3H chart had a 10% candle nobody traded. Measured over two
# years it is every month on natural gas, Brent, gasoline and heating oil, and
# for weeks at a time on coffee, cotton, sugar and the grains (oats 20% apart).
#
# It also flips back and forth for days before it settles (oats went to the
# next month and back four times on 25-26 June 2026).
#
# Per CME trade date the gap is the median of the high, low and close gaps: the
# same contract reads 0 (median |gap| 0.0000), another month shifts all three.
# Around the dates with a gap every BAR is then given one of two states, on
# the Daily's contract or on the other one, by the cheapest path that explains
# the bar-to-bar steps, agrees with the clean dates, and keeps each bar inside
# its Daily's own high and low, which one contract can never leave
# (_contract_states).
# From that, two things:
#   * every intraday bar is put on the DAILY's contract, so a price reads the
#     same on both charts and against the Daily MAs;
#   * the `Roll` column says what each bar must be multiplied by to sit on the
#     newest bar's contract, with the contract changes taken out. Averages and
#     signals run on that (see `continuous`), so a change of contract is never
#     a close past MA500. The candles still step where the Daily steps.
# Not the metals: their Daily bar covers half the session (see repair_daily),
# so its high and low say nothing about the contract, and their hourly shows no
# contract step. Not the redirected indices or gold: they follow a cash level.
# The Daily itself is left as Yahoo publishes it.
CONTRACT_GAP    = 0.012    # smaller gaps are settlement noise
CONTRACT_SKIP   = {'GC=F', 'SI=F', 'PL=F', 'PA=F', 'HG=F'}
CONTRACT_AROUND = 6        # trade dates each side of a gap searched for flips
CONTRACT_CLEAN  = 0.4      # high, low and close gaps this close together (as a share of the gap) are one contract


def _contract_states(step, size, first, off0, off1, noise):
    """(state, by_feed) per bar: state 1 = on the other contract.

    Two-state shortest path. A change costs a little; it is either the intraday
    feed's own (`by_feed`: the bar's step is then the contract gap) or, on the
    first bar of a trade date only, the Daily's (no step). `off0` / `off1`:
    what being on the Daily's contract, or on the other, costs each bar."""
    n = len(step)
    cost = [0.0, 0.0]
    came = np.zeros((n, 2), dtype=np.int8)       # 0 stay, 1 feed change, 2 Daily change
    for k in range(n):
        plain = abs(step[k]) / noise[k]
        new = [0.0, 0.0]
        for st in (0, 1):
            best, how = cost[st] + plain, 0
            jump = size[k] if st else -size[k]
            c = cost[1 - st] + abs(step[k] - jump) / noise[k] + 4.0
            if c < best:
                best, how = c, 1
            if first[k]:
                c = cost[1 - st] + plain + 6.0
                if c < best:
                    best, how = c, 2
            new[st] = best + (off1[k] if st else off0[k])
            came[k, st] = how
        cost = new
    state, by_feed = np.zeros(n, dtype=np.int8), np.zeros(n, dtype=bool)
    st = 0 if cost[0] <= cost[1] else 1
    for k in range(n - 1, -1, -1):
        state[k] = st
        how = came[k, st]
        if how:
            by_feed[k] = how == 1
            st = 1 - st
    return state, by_feed


def on_daily_contract(ticker: str, intraday: pd.DataFrame | None) -> pd.DataFrame | None:
    """`intraday` on the contract month its own Daily is on, with a `Roll`
    column when any contract change was found; the same frame when none was."""
    if (intraday is None or intraday.empty or not str(ticker).endswith('=F') or ticker in CONTRACT_SKIP
            or level_ref(ticker) or (h4_ticker(ticker) != ticker and not _capital(ticker))):
        return intraday
    path = _cache_path(ticker)
    if not os.path.exists(path):
        return intraday
    try:
        intraday = intraday.dropna(subset=['Close'])
        daily = fix_hundredfold(drop_weekend_stubs(_read_cache(path)))
        di = pd.DatetimeIndex(daily.index)
        if di.tz is not None:
            di = di.tz_localize(None)
        daily = daily.set_axis(di.normalize())
        daily = daily[~daily.index.duplicated(keep='last')]
        date = _trade_dates(intraday.index)
        g = intraday.groupby(date).agg(hi=('High', 'max'), lo=('Low', 'min'), c=('Close', 'last'),
                                       n=('Close', 'size'))
        g = g[(g['n'] >= DAILY_REPAIR_MIN_HOURS) & (g[['hi', 'lo', 'c']] > 0).all(axis=1)]
        d = daily.reindex(g.index)[['High', 'Low', 'Close']]
        ok = (d > 0).all(axis=1)
        g, d = g[ok], d[ok]
        if len(g) < 5 or (intraday['Close'] <= 0).any():
            return intraday
        diff = np.log(g[['hi', 'lo', 'c']].to_numpy(dtype=float) / d.to_numpy(dtype=float))
        # A flat Daily bar has no high or low of its own: its close decides.
        flat = (d['High'] <= d['Low']).to_numpy()
        diff[flat] = diff[flat][:, [2]]
        gap, width = np.median(diff, axis=1), diff.max(axis=1) - diff.min(axis=1)
        smooth = pd.Series(gap).rolling(3, center=True, min_periods=1).median().to_numpy(copy=True)
        # The newest date has no later one to confirm it, and on the day of
        # the change its high or low is still the old contract's: its close is
        # the best measure of the gap, and _contract_states wants a step.
        smooth[-1] = diff[-1, 2] if abs(smooth[-2]) <= CONTRACT_GAP else gap[-1]
        off = (np.abs(smooth) > CONTRACT_GAP) & (np.abs(gap) > CONTRACT_GAP / 2)

        close = intraday['Close'].to_numpy(dtype=float)
        step = np.concatenate([[0.0], np.diff(np.log(close))])
        span = daily[['High', 'Low']].reindex(pd.DatetimeIndex(date)).to_numpy(dtype=float, copy=True)
        span[~(span[:, 0] > span[:, 1])] = np.nan       # no Daily bar, or a flat one
        with np.errstate(invalid='ignore', divide='ignore'):
            over = np.log(intraday['High'].to_numpy(dtype=float) / span[:, 0])
            under = np.log(span[:, 1] / intraday['Low'].to_numpy(dtype=float))
        # Hours on another contract inside a day whose close is back on the
        # Daily's: the gap is the step that took a bar out of the day's range.
        # Never on the newest date, whose Daily bar is still being built.
        out_of = np.nan_to_num(np.maximum(over, under)) > CONTRACT_GAP
        flip = pd.Series(np.nan, index=g.index)
        for day in pd.DatetimeIndex(date[out_of & (date < g.index[-1])]).unique().intersection(g.index):
            here = np.flatnonzero((date == day) & out_of)
            jumps = np.concatenate([step[here], -step[np.minimum(here + 1, len(step) - 1)]])
            side = np.sign(np.where(over[here] > under[here], 1.0, -1.0))
            jumps = np.where(np.sign(jumps) == np.concatenate([side, side]), jumps, 0.0)
            best = jumps[np.argmax(np.abs(jumps))]
            if abs(best) > CONTRACT_GAP:
                flip[day] = best
        if not off.any() and flip.isna().all():
            return intraday

        # Every trade date near a gap: the gap's size there, and which contract
        # the date is on when its high, low and close all say the same.
        size = pd.Series(np.where(off, smooth, np.nan)).rolling(5, center=True, min_periods=1).median()
        size = size.where(off)
        own = flip.to_numpy()
        use = np.isfinite(own) & ~(np.abs(size.to_numpy()) > np.abs(own) * (1 - CONTRACT_CLEAN))
        size = size.where(~use, own)
        near = size.ffill(limit=CONTRACT_AROUND).bfill(limit=CONTRACT_AROUND)
        by_date = pd.DataFrame({'size': near.to_numpy(), 'want': -1, 'hold': 0.0, 'n': g['n'].to_numpy()},
                               index=g.index)
        clean = width <= CONTRACT_CLEAN * np.abs(near.to_numpy())
        closer = (np.abs(gap - near.to_numpy()) < np.abs(gap)).astype(int)
        by_date.loc[clean, 'want'] = closer[clean]
        by_date.loc[clean, 'hold'] = 40.0 / by_date.loc[clean, 'n']
        bar = by_date.reindex(pd.DatetimeIndex(date))
        at = np.flatnonzero(bar['size'].ffill(limit=3).notna().to_numpy())
        if not len(at):
            return intraday
        sizes = bar['size'].ffill(limit=3).to_numpy()

        typical = pd.Series(np.abs(step)).rolling(400, center=True, min_periods=20).median().bfill().ffill()
        noise = np.maximum(typical.to_numpy() * 1.5, 0.0008)
        first = np.concatenate([[True], date[1:] != date[:-1]])
        want = bar['want'].fillna(-1).to_numpy()
        hold = bar['hold'].fillna(0.0).to_numpy()
        gone = [np.minimum(np.nan_to_num(np.maximum(over - z, 0) + np.maximum(under + z, 0)) / 0.004, 6.0)
                for z in (0.0, np.nan_to_num(sizes))]
        off0 = gone[0] + np.where(want == 1, hold, 0.0)
        off1 = gone[1] + np.where(want == 0, hold, 0.0)

        shift = np.zeros(len(close))        # log(bar / the Daily's contract)
        roll = np.zeros(len(close))         # log step to add to every OLDER bar
        for block in np.split(at, np.flatnonzero(np.diff(at) > 1) + 1):
            z = sizes[block]
            state, by_feed = _contract_states(step[block], z, first[block], off0[block], off1[block], noise[block])
            shift[block] = state * z
            for k in np.flatnonzero(by_feed):
                roll[block[k]] += z[k] if state[k] else -z[k]
        if not shift.any() and not roll.any():
            return intraday
        # Older bars x exp(every later step): the feed without its jumps.
        later = np.concatenate([np.cumsum(roll[::-1])[::-1][1:], [0.0]])
        ratio = np.exp(later + shift)
        out = intraday.copy()
        for k in ('Open', 'High', 'Low', 'Close'):
            out[k] = out[k].to_numpy(dtype=float) * np.exp(-shift)
        out['Roll'] = ratio / ratio[-1]
        return out
    except Exception as exc:
        print(f'    WARN [{ticker}] contract check skipped: {exc}')
        return intraday


def continuous(df: pd.DataFrame) -> pd.DataFrame:
    """`df` with its contract changes taken out, on the newest bar's level:
    what averages and signals read. The same frame when it has no `Roll`."""
    if df is None or 'Roll' not in getattr(df, 'columns', ()) or df.empty:
        return df
    k = df['Roll'].to_numpy(dtype=float) / float(df['Roll'].iloc[-1])
    out = df.drop(columns='Roll')
    for c in ('Open', 'High', 'Low', 'Close'):
        if c in out:
            out[c] = out[c].to_numpy(dtype=float) * k
    return out


def repair_daily(ticker: str, df: pd.DataFrame,
                 hourly: pd.DataFrame | None = None) -> pd.DataFrame:
    """Weekend stubs dropped, bars printed 100x off put back (fix_hundredfold),
    then flat (and, on futures, truncated) daily bars rebuilt from the
    instrument's own hourly bars. Returns a new frame when anything changed;
    the cache on disk is never touched. See the note above."""
    if df is None or df.empty or not {'Open', 'High', 'Low', 'Close'} <= set(df.columns):
        return df
    out = fix_hundredfold(drop_weekend_stubs(_drop_priceless(df)))
    if out.empty:
        return out
    future = str(ticker).endswith('=F')
    rng = (out['High'] - out['Low']).to_numpy(dtype=float)
    flat = rng <= 0                         # NaN compares False: left alone
    flat[:-DAILY_REPAIR_LOOKBACK] = False
    if not future and not flat.any():
        return out
    try:
        if hourly is None:
            hourly = _read_5m_raw(h4_ticker(ticker) if future else ticker, suffix='1h')
        if hourly is None or hourly.empty:
            return out
        h = hourly.dropna(subset=['Open', 'High', 'Low', 'Close'])
        if getattr(h.index, 'tz', None) is not None:
            h = h.copy()
            h.index = h.index.tz_convert('UTC').tz_localize(None)
        if h.empty:
            return out
        g = h.groupby(_trade_dates(h.index)).agg(
            o=('Open', 'first'), hi=('High', 'max'), lo=('Low', 'min'),
            c=('Close', 'last'), n=('Close', 'size'))
        g = g[g['n'] >= DAILY_REPAIR_MIN_HOURS]

        didx = pd.DatetimeIndex(out.index)
        if didx.tz is not None:
            didx = didx.tz_convert('UTC').tz_localize(None)
        dates = didx.normalize()
        if dates.has_duplicates:
            return out
        close = pd.Series(out['Close'].to_numpy(dtype=float), index=dates)
        common = g.index.intersection(dates)
        if len(common) == 0:
            return out
        ratio = close.reindex(common) / g.loc[common, 'c']
        scale = ratio.rolling(DAILY_REPAIR_BASIS_DAYS, min_periods=5).median()
        # Same series (CL=F: hourly and daily print the same highs on 75% of
        # days): a 0.03% settlement-vs-last-hour wobble must not widen them.
        scale = scale.mask((scale - 1).abs() <= DAILY_REPAIR_SNAP, 1.0)
        ok = (scale.notna() & ((scale - 1).abs() <= DAILY_REPAIR_MAX_BASIS)
              & ((ratio / scale - 1).abs() <= DAILY_REPAIR_MAX_DEV))
        use = scale.index[ok.to_numpy()]
        if len(use) == 0:
            return out

        # Widen only a futures feed that is measurably truncated, judged on
        # the days both feeds call a real bar (see DAILY_REPAIR_TRUNCATED).
        widen = False
        if future:
            at = pd.Series(np.arange(len(dates)), index=dates)
            real = common[rng[at.reindex(common).to_numpy()] > 0]
            if len(real) >= DAILY_REPAIR_MIN_DAYS:
                ratio_r = ((g.loc[real, 'hi'] - g.loc[real, 'lo']).to_numpy()
                           / rng[at.reindex(real).to_numpy()])
                widen = float(np.median(ratio_r)) >= DAILY_REPAIR_TRUNCATED
        if not widen and not flat.any():
            return out

        pos = pd.Series(range(len(dates)), index=dates).reindex(use).to_numpy()
        s = scale.loc[use].to_numpy()
        ho = g.loc[use, 'o'].to_numpy() * s
        hh = g.loc[use, 'hi'].to_numpy() * s
        hl = g.loc[use, 'lo'].to_numpy() * s

        o = out['Open'].to_numpy(dtype=float).copy()
        hi = out['High'].to_numpy(dtype=float).copy()
        lo = out['Low'].to_numpy(dtype=float).copy()
        c = out['Close'].to_numpy(dtype=float)
        f = flat[pos] & np.isfinite(c[pos])
        fp = pos[f]
        o[fp] = ho[f]
        hi[fp] = np.maximum.reduce([hh[f], ho[f], c[fp]])
        lo[fp] = np.minimum.reduce([hl[f], ho[f], c[fp]])
        if widen:
            w = ~f & np.isfinite(hi[pos]) & np.isfinite(lo[pos])
            wp = pos[w]
            hi[wp] = np.maximum(hi[wp], hh[w])
            lo[wp] = np.minimum(lo[wp], hl[w])
        if not len(fp) and not widen:
            return out
        out = out.copy()
        out['Open'], out['High'], out['Low'] = o, hi, lo
        return out
    except Exception as exc:
        print(f'    WARN [{ticker}] daily repair from hourly skipped: {exc}')
        return out


def scale_daily(ticker: str, df: pd.DataFrame) -> pd.DataFrame:
    """df with OHLC multiplied by daily_level_scale (a copy; Volume untouched).

    Also the one place every daily reader passes through (signals, chart feed,
    ledger, backtest, market), so it applies repair_daily first: weekend stubs
    out, flat/truncated bars rebuilt from the hourly feed. See repair_daily."""
    df = repair_daily(ticker, df)
    f = daily_level_scale(ticker, df)
    if f == 1.0:
        return df
    out = df.copy()
    for c in ('Open', 'High', 'Low', 'Close'):
        if c in out:
            out[c] = out[c] * f
    return out


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _cache_path(ticker: str, suffix: str = '') -> str:
    """Convert ticker to a safe filename. suffix differentiates daily vs hourly."""
    safe = (ticker
            .replace(':', '_C_')
            .replace('=', '_EQ_')
            .replace('^', '_IDX_')
            .replace('.', '_DOT_'))
    tag = f'_{suffix}' if suffix else ''
    return os.path.join(CACHE_DIR, f'{safe}{tag}.parquet')


# ── Where a cache's bars came from ─────────────────────────────────────────
# Crypto moved from Yahoo to the exchanges (exchange_feed.py, 2026-10-19). The
# fetchers APPEND to a cache, so a Yahoo cache topped up with exchange bars
# would be two price sources spliced into one series. A `<cache>.source` file
# names the feed that wrote it; when it is not the feed this ticker now uses,
# the next fetch replaces the whole cache instead of appending. Yahoo caches
# carry no file, so nothing else is touched.
def _cache_source_changed(path: str, ticker: str) -> bool:
    try:
        with open(path + '.source') as fh:
            have = fh.read().strip() or None
    except OSError:
        have = None
    return os.path.exists(path) and have != exchange_feed.source(ticker)


def _save_cache(df: pd.DataFrame, path: str, ticker: str) -> pd.DataFrame:
    """Write a WHOLE cache (a full download) and record which feed it came from."""
    df.to_parquet(path)
    want = exchange_feed.source(ticker)
    if want:
        with open(path + '.source', 'w') as fh:
            fh.write(want)
    elif os.path.exists(path + '.source'):
        os.remove(path + '.source')
    return df


# How old a cache file may be before a run downloads again. 20h locally, so
# repeated dev runs reuse one download; CI sets FETCH_MAX_AGE_HOURS=1 so every
# scheduled run downloads (2026-09-11). Under the 20h gate only the first run of
# the day fetched, and the next morning's run then finalised that mid-session
# snapshot as a closed bar — the US bar was taken ~4% into its session.
DEFAULT_MAX_AGE_HOURS = float(os.environ.get('FETCH_MAX_AGE_HOURS', '20'))


def _is_fresh(path: str, max_age_hours: float | None = None) -> bool:
    """Return True if the cache file exists and is newer than max_age_hours."""
    if not os.path.exists(path):
        return False
    age = datetime.now() - datetime.fromtimestamp(os.path.getmtime(path))
    limit = DEFAULT_MAX_AGE_HOURS if max_age_hours is None else max_age_hours
    return age < timedelta(hours=limit)


def _normalise(df: pd.DataFrame) -> pd.DataFrame:
    """Flatten MultiIndex columns (newer yfinance versions) and standardise."""
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = df.columns.get_level_values(0)
    df.index.name = 'date'
    df.columns = [c.strip() for c in df.columns]
    return df


def _drop_priceless(df: pd.DataFrame) -> pd.DataFrame:
    """Drop bars Yahoo returned with no Close.

    Yahoo intermittently serves a bar carrying real Volume but NaN OHLC — an
    upstream defect, not a market holiday (2026-07-24: 365 of 741 instruments
    had one, MU showing 40.3M shares traded against NaN prices; re-fetching
    returns the same broken bar, so the prices are simply unrecoverable).

    Left in place these are corrosive out of all proportion to their size,
    because a rolling mean whose window contains a NaN is itself NaN:
      - as the LAST bar it blanks close + all 20 MAs for that instrument, and
        `trend_direction` (indicators.py) then falls through np.select to its
        default of NEUTRAL. 426 of 727 instruments read NEUTRAL on the Daily
        tab, of which only 49 were genuinely between the MAs; the rest were
        strong trends with no data. No daily signal can fire for them either.
      - mid-history one NaN blanks MA500 for the following 500 bars.

    The 4H path never had this problem because `_resample_4h` in main.py ends
    in .dropna(subset=['Close']); daily fed the raw frame to add_all_indicators.

    Verified safe before adopting: across 1,587 caches ZERO NaN-Close rows
    carried a real Open/High/Low, and a 300-cache sample found ZERO rows with
    a real Close but NaN OHLC (which this would keep). Nothing of value is lost.
    """
    if 'Close' not in df.columns or df.empty:
        return df
    return fill_zero_prices(df).dropna(subset=['Close'])


def fill_zero_prices(df: pd.DataFrame) -> pd.DataFrame:
    """A price of exactly 0 is a missing print, never a trade (2026-12-26).

    EU50EUR's 24 Dec 2026 bar arrived with open = high = low = 0 and a real
    close, and COCOA's 18 Dec one the same: a wick to 0 'touches' every MA and
    fires a false B4. A zero close becomes NaN (the bar is dropped as
    priceless); a zero open, high or low becomes the bar's own close, which
    leaves a flat bar for repair_daily to rebuild from the hourly feed.
    Real NEGATIVE prices are kept: WTI closed at -37.63 on 2020-04-20 and the
    US 3-month yield was below zero in March 2020."""
    cols = [c for c in ('Open', 'High', 'Low', 'Close') if c in df.columns]
    if 'Close' not in cols or not (df[cols] == 0).any(axis=None):
        return df
    out = df.copy()
    close = out['Close'].astype(float).mask(out['Close'] == 0)
    bad = pd.Series(False, index=out.index)
    for c in cols:
        zero = out[c] == 0
        bad |= zero
        out[c] = out[c].astype(float).mask(zero, close)
    # The filled bar must still contain its own open and close.
    body = out[[c for c in ('Open', 'Close') if c in cols]]
    if 'High' in cols:
        out['High'] = out['High'].where(~bad, pd.concat([out['High'], body], axis=1).max(axis=1))
    if 'Low' in cols:
        out['Low'] = out['Low'].where(~bad, pd.concat([out['Low'], body], axis=1).min(axis=1))
    return out


# ---------------------------------------------------------------------------
# Finished sessions only
# ---------------------------------------------------------------------------
#
# A bar is admitted to the pipeline only once the session that builds it has
# ENDED. A run that lands while a market is open otherwise reads a half-made
# day as if it were a close.
#
# This is not hypothetical. The 20-hour freshness gate in fetch() means that of
# the three CI runs a day, only the first actually downloads — so the whole
# day's dashboard is built from ONE snapshot taken at 03:00 UTC. At 03:00 UTC
# New York has closed and London has not opened (both fine), but Tokyo, Hong
# Kong and Sydney are MID-SESSION and crypto never stops. Measured 2026-08-04
# against a fresh pull: ASX200 held 28% of its session's volume, Japan 51%,
# the Asian indices 0%, and their closes were off by 0.5-1.3% — an unfinished
# price that then fed the ribbon and the signals.
#
# Deliberately NOT a per-exchange timetable. Every venue in the universe closes
# before midnight UTC on its own bar date (Asia ~06:00, Europe ~16:30, US
# ~20:00-21:00, CME ~21:00) and a crypto UTC day ends exactly there, so "the
# UTC day after the bar's date has begun" is one rule that is correct for all
# 736 instruments with no table to maintain and nothing to drift.
#
# Late volume is a SEPARATE problem and is not solved here — Yahoo settles the
# close immediately but backfills volume for hours (US bars first arrive at
# ~79% of final volume, UK/Spain far less). That is what re-requesting the last
# cached date in fetch() is for. The two work together: this keeps unfinished
# bars OUT, the re-request pulls late corrections IN.

def _utc_now() -> pd.Timestamp:
    return pd.Timestamp.now('UTC').tz_localize(None)


def drop_unfinished_daily(df: pd.DataFrame) -> pd.DataFrame:
    """Drop trailing daily bars whose session has not closed yet."""
    if df.empty:
        return df
    idx = df.index
    if getattr(idx, 'tz', None) is not None:
        idx = idx.tz_convert('UTC').tz_localize(None)
    # Bar dated D is final once the UTC day after D has started.
    return df[pd.DatetimeIndex(idx).normalize() + pd.Timedelta(days=1) <= _utc_now()]


def drop_unfinished_1h(df: pd.DataFrame) -> pd.DataFrame:
    """Drop trailing hourly bars whose hour has not elapsed yet.

    Same rule as drop_unfinished_4h with a one-hour window (Important Rule 10:
    the pipeline never computes on a bar whose period is still open). Hourly
    caches are stored in UTC, so no per-exchange timetable is needed.
    """
    if df.empty:
        return df
    idx = df.index
    if getattr(idx, 'tz', None) is not None:
        idx = idx.tz_convert('UTC').tz_localize(None)
    return df[pd.DatetimeIndex(idx) + pd.Timedelta(hours=1) <= _utc_now()]


def drop_unfinished_4h(df: pd.DataFrame) -> pd.DataFrame:
    """Drop trailing 4H bars whose 4-hour window has not elapsed yet.

    Applied after resampling, so a bucket is judged by its own window rather
    than by the session — the last bucket of a short session is simply admitted
    a few hours late, which the once-a-day fetch cadence makes free.
    """
    if df.empty:
        return df
    idx = df.index
    if getattr(idx, 'tz', None) is not None:
        idx = idx.tz_convert('UTC').tz_localize(None)
    return df[pd.DatetimeIndex(idx) + pd.Timedelta(hours=4) <= _utc_now()]


def drop_unfinished_5m(df: pd.DataFrame) -> pd.DataFrame:
    """Drop trailing 5-minute bars whose window has not elapsed yet (Rule 10)."""
    if df.empty:
        return df
    idx = df.index
    if getattr(idx, 'tz', None) is not None:
        idx = idx.tz_convert('UTC').tz_localize(None)
    return df[pd.DatetimeIndex(idx) + pd.Timedelta(minutes=5) <= _utc_now()]


def drop_unfinished_30m(df: pd.DataFrame) -> pd.DataFrame:
    """Drop trailing 30-minute bars whose window has not elapsed yet (Rule 10)."""
    if df.empty:
        return df
    idx = df.index
    if getattr(idx, 'tz', None) is not None:
        idx = idx.tz_convert('UTC').tz_localize(None)
    return df[pd.DatetimeIndex(idx) + pd.Timedelta(minutes=30) <= _utc_now()]


def drop_unfinished_15m(df: pd.DataFrame) -> pd.DataFrame:
    """Drop trailing 15-minute bars whose window has not elapsed yet (Rule 10)."""
    if df.empty:
        return df
    idx = df.index
    if getattr(idx, 'tz', None) is not None:
        idx = idx.tz_convert('UTC').tz_localize(None)
    return df[pd.DatetimeIndex(idx) + pd.Timedelta(minutes=15) <= _utc_now()]


def _read_cache(path: str) -> pd.DataFrame:
    """Read a parquet cache, healing any priceless bars already stored in it.

    Existing caches are cleaned on read and rewritten, so the fix reaches the
    365 files that already hold a bad bar without forcing a full re-download.
    Rewriting also rolls the cache's last date back to the last real bar, which
    makes the next incremental run re-request the bad day — so if Yahoo ever
    repairs it, the bar returns on its own with no manual step.
    """
    df = pd.read_parquet(path)
    cleaned = _drop_priceless(df)
    if len(cleaned) != len(df) or fill_zero_prices(df) is not df:
        try:
            cleaned.to_parquet(path)
        except Exception:
            pass        # read-only FS / race — the in-memory frame is still correct
    return cleaned


def _full_download(ticker: str, start: datetime, end: datetime,
                   interval: str = '1d', period: str | None = None) -> pd.DataFrame | None:
    """Download a date range from Yahoo Finance. Raises on empty response.

    Uses Ticker.history() rather than yf.download() — download() mutates
    module-level shared state (shared._DFS/_ERRORS) and cross-contaminates
    results when called from multiple threads (the 2026-06 cache-corruption
    bug). Ticker.history() is self-contained and thread-safe.

    `period`, when given, REPLACES start/end. It exists for one measured reason:
    on the 5m feed Yahoo's two request forms do not return the same history.
    period='60d' answers with 60 SESSIONS (~88 calendar days, 4,650 rows on
    AAPL); the same window asked for as start/end is refused outright ("must be
    within the last 60 days") and a legal 60-calendar-day range yields only 41
    sessions. So the deep 5m pull asks by period and the incremental top-up
    asks by range. Everything downstream — tz handling, _normalise,
    _drop_priceless — is shared, so there is still one definition of "a clean
    frame from Yahoo". See config.py §"10-minute bar geometry".
    """
    # Crypto: the exchange the user's TradingView chart reads (exchange_feed).
    venue = exchange_feed.source(ticker)
    if venue:
        return _drop_priceless(exchange_feed.download(venue, interval, start, end, period))
    # EU index CFDs: Capital.com (h4_ticker hands out 'CAPITAL:DE40').
    if ticker.startswith('CAPITAL:'):
        return _drop_priceless(capital_feed.download(ticker, interval, start, end, period))
    hist_kw = ({'period': period} if period else
               {'start': start.strftime('%Y-%m-%d'), 'end': end.strftime('%Y-%m-%d')})
    df = yf.Ticker(ticker).history(
        interval=interval,
        auto_adjust=True,
        actions=(interval == '1d'),
        **hist_kw,
    )
    if df.empty:
        raise ValueError('empty response')
    # Match the cache's index convention: daily bars are tz-naive exchange
    # dates; hourly bars are tz-aware UTC instants.
    if df.index.tz is not None:
        if interval == '1d':
            df.index = df.index.tz_localize(None).normalize()
        else:
            df.index = df.index.tz_convert('UTC')
    # Never let a priceless bar into the cache. May return an empty frame when
    # the only bar on offer is broken — callers handle that as "no new bars".
    return _drop_priceless(_normalise(df))


def _unadjusted_split(df: pd.DataFrame) -> str | None:
    """Describe a split the cache holds but never back-adjusted, else None.

    An incremental fetch appends new bars and never rewrites older ones, while
    Yahoo re-adjusts the whole history after a split. When a split lands between
    two runs the cache keeps pre-split prices before it and post-split prices
    after it: a one-bar drop by exactly the split factor that the engine reads
    as a crash. MNST 90.36 -> 45.53 on 2026-08-11 and APH 158.55 -> 79.56 on
    2026-09-01 (both 2:1) each fired a false S1 that way. An adjusted history
    has no such bar. Yahoo's split row can sit a couple of bars away from the
    price move (APH's is dated 09-03), so look five bars either side.

    Only REAL splits count — factor >= 1.5 or <= 1/1.5, and a matching one-bar
    move. Yahoo's split column also carries small corporate-action ratios
    (0.91, 1.03, 1.1 ...); a first cut without that floor matched an ordinary
    day's move against them and flagged 80 of 812 caches, which would have
    re-downloaded all 80 on every run. With it: MNST and APH only (2026-09-11).
    """
    if 'Stock Splits' not in df.columns or 'Close' not in df.columns or len(df) < 3:
        return None
    splits = df['Stock Splits']
    splits = splits[(splits >= 1.5) | ((splits > 0) & (splits <= 1 / 1.5))]
    if splits.empty:
        return None
    close = df['Close'].astype(float)
    jump = close.shift(1) / close          # > 1 where price fell from one bar to the next
    for day, factor in splits.items():
        pos = int(close.index.searchsorted(day))
        window = jump.iloc[max(pos - 5, 1):pos + 6].dropna()
        hit = window[((window / float(factor) - 1).abs() < 0.10) & ((window - 1).abs() > 0.3)]
        if not hit.empty:
            return (f'{float(factor):g}-for-1 split near {str(day)[:10]} not adjusted '
                    f'(x{hit.iloc[0]:.2f} drop on {str(hit.index[0])[:10]})')
    return None


PROBE_DAYS = 21   # calendar days of already-cached bars re-requested to check history still matches Yahoo


def _history_mismatch(existing: pd.DataFrame, probe: pd.DataFrame,
                      skip_from: pd.Timestamp) -> str | None:
    """Describe a cached history that no longer matches a fresh download, else None.

    Yahoo re-adjusts every past bar after a split, so the bars before it come
    back at a fraction of what the cache holds. _unadjusted_split needs Yahoo's
    'Stock Splits' row to be in the cache, and CI's APH cache never received
    one: after the 2026-09-11 run repaired MNST that way, APH's 2:1 split
    stayed live there with its false S1. Comparing the overlap catches a split
    whether or not the row arrived. Dividend adjustment moves a close by a
    percent or two, so only a >25% disagreement counts; bars from `skip_from`
    on are ignored because the last cached one may be a mid-session snapshot.
    """
    common = existing.index.intersection(probe.index)
    common = common[common < skip_from]
    if len(common) == 0:
        return None
    ratio = (existing.loc[common, 'Close'].astype(float)
             / probe.loc[common, 'Close'].astype(float)).dropna()
    bad = ratio[(ratio - 1).abs() > 0.25]
    if bad.empty:
        return None
    return (f'cached closes disagree with a fresh download '
            f'(x{bad.iloc[-1]:.2f} on {str(bad.index[-1])[:10]}), likely a split')


CUT_HISTORY_DAYS = 10    # a history starting this much later than expected has lost its older bars
CUT_ACCEPT_AFTER = 10    # ...and is taken anyway once the cache itself is this many days old


def _replace_history(existing: pd.DataFrame, df: pd.DataFrame, path: str, ticker: str,
                     asked_from: datetime) -> pd.DataFrame:
    """Save a full download over `existing`, unless it lost the older bars.

    SITM (2026-12-07 02:26 UTC): two hours after its 3-for-1 split Yahoo
    answered a full-history request with ONE bar, which replaced 1,769 good
    ones; every run after it only appended. A download that starts later than
    the cache does (within the window asked for) is refused: the cache stays
    as it is, nothing is appended to it (its prices are the old ones), and the
    next run asks again. A symbol whose history really was replaced is taken
    once the cache has had no new bar for CUT_ACCEPT_AFTER days.
    """
    naive = lambda t: pd.Timestamp(t).tz_localize(None)      # noqa: E731
    if df.empty:
        print(f'    WARN [{ticker}] full download came back empty — cache kept')
        return existing
    want = max(naive(existing.index[0]), pd.Timestamp(asked_from))
    late = (naive(df.index[0]) - want).days
    idle = (naive(df.index[-1]) - naive(existing.index[-1])).days
    if late > CUT_HISTORY_DAYS and idle <= CUT_ACCEPT_AFTER:
        print(f'    WARN [{ticker}] full download starts {str(df.index[0])[:10]}, {late} days late '
              f'({len(df)} bars for {len(existing)}) — cache kept, asking again next run')
        return existing
    return _save_cache(df, path, ticker)


def _cut_history(ticker: str, daily: pd.DataFrame) -> str | None:
    """Describe a daily cache that starts after the ticker's own hourly one, else
    None. The hourly feed reaches ~2 years back and the daily 13, so that only
    happens when the daily lost its older bars (_replace_history). Only a
    daily cache younger than the hourly window can show it."""
    path = _cache_path(ticker, suffix='1h')
    if not len(daily) or daily.index[0] < _utc_now() - pd.Timedelta(days=HOURLY_HISTORY_DAYS) or not os.path.exists(path):
        return None
    try:
        hourly = pd.read_parquet(path, columns=['Close']).index
    except Exception:
        return None
    if not len(hourly):
        return None
    first = pd.Timestamp(hourly[0]).tz_localize(None)
    if (daily.index[0] - first).days <= CUT_HISTORY_DAYS:
        return None
    return f'daily history starts {str(daily.index[0])[:10]}, its hourly one {str(first)[:10]}: older bars lost'


def _append_new_bars(path: str, new_df: pd.DataFrame, keep_days: int | None = None) -> pd.DataFrame:
    """Append new_df rows to the parquet file, deduplicate, and save.
    `keep_days` trims anything older (the 5m cache only — see FIVE_MIN_KEEP_DAYS)."""
    existing = pd.read_parquet(path)
    combined = pd.concat([existing, new_df])
    combined = combined[~combined.index.duplicated(keep='last')]
    combined.sort_index(inplace=True)
    combined = _drop_priceless(combined)
    if keep_days and len(combined):
        combined = combined[combined.index >= combined.index[-1] - pd.Timedelta(days=keep_days)]
    combined.to_parquet(path)
    return combined


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def fetch(ticker: str, force_refresh: bool = False) -> pd.DataFrame | None:
    """
    Return a daily OHLCV DataFrame for *ticker*.

    - force_refresh=True  → re-downloads full 16-year history (used by /refresh-data)
    - Normal daily run    → appends only bars newer than last cached date (~1-2 rows)
    - Cache < 20 hrs old  → returned immediately, no network call
    """
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = _cache_path(ticker)
    if _cache_source_changed(path, ticker):
        print(f'    INFO [{ticker}] price source changed — replacing the cached history')
        force_refresh = True

    # ── Already fresh: return immediately ────────────────────────────────
    if not force_refresh and _is_fresh(path):
        cached = _read_cache(path)
        problem = _unadjusted_split(cached)
        if problem is None:
            return cached
        print(f'    WARN [{ticker}] {problem} — re-downloading full history')
        force_refresh = True

    # yfinance treats `end` as EXCLUSIVE, so add a day to include today's bar.
    end = datetime.today() + timedelta(days=1)

    # ── Force refresh: re-download full history ───────────────────────────
    if force_refresh or not os.path.exists(path):
        start = end - timedelta(days=int(HISTORY_YEARS * 365.25))
        try:
            df = _full_download(ticker, start, end)
            if df.empty:
                raise ValueError('no priced bars in response')
            _save_cache(df, path, ticker)
            return df
        except Exception as exc:
            print(f'    WARN [{ticker}] download failed: {exc}')
            if os.path.exists(path):
                print(f'    INFO [{ticker}] using stale cache')
                return _read_cache(path)
            return None

    # ── A split the cache never adjusted, or older bars lost: replace the
    #    whole history ─────────────────────────────────────────────────────
    try:
        cached = _read_cache(path)
        problem = _unadjusted_split(cached) or _cut_history(ticker, cached)
    except Exception:
        problem = None
    if problem:
        print(f'    WARN [{ticker}] {problem} — re-downloading full history')
        try:
            start = end - timedelta(days=int(HISTORY_YEARS * 365.25))
            return _replace_history(_read_cache(path), _full_download(ticker, start, end), path, ticker, start)
        except Exception as exc:
            print(f'    WARN [{ticker}] full re-download failed: {exc}')

    # ── Incremental: fetch only new bars ─────────────────────────────────
    try:
        # Clean BEFORE reading last_date: a trailing priceless bar would
        # otherwise make last_date the broken day and start the fetch the day
        # AFTER it, so the missing session would never be requested again.
        existing   = _read_cache(path)
        last_date  = existing.index[-1]
        # Re-request the last cached date rather than starting the day AFTER it.
        #
        # A run that lands mid-session writes a bar that is real but INCOMPLETE,
        # and starting at last_date+1 meant that bar was never asked for again —
        # it froze at whatever the market had done by the time the run fired.
        # Measured 2026-08-04 against a fresh pull: 299 of 727 cached last bars
        # (41%) held less volume than the session finally traded.
        #
        # Two flavours, same cause. Yahoo settles the CLOSE immediately but
        # backfills VOLUME for some venues, so UK100 (75 names) and SPAIN35 (19)
        # froze at ~0.1% of true volume with a correct close — volume-only
        # damage. Where the run caught a genuinely live session the PRICE is
        # wrong too: Crypto off 1.34%, Commodity 1.05%, Japan 0.77%, ASX200
        # 0.54% at the median, which reaches the ribbon and the signals.
        #
        # `_append_new_bars` already dedupes with keep='last', so the corrected
        # bar simply overwrites the stale one; a bar that was already complete
        # is rewritten identically. Costs one extra bar per instrument per run.
        start      = last_date

        if start.date() > end.date():
            # Cache is already up to date — touch file to reset freshness timer
            os.utime(path, None)
            return existing

        # Ask for PROBE_DAYS of already-cached bars as well, to check the
        # history still matches Yahoo's (_history_mismatch), then append only
        # the bars from last_date on — rewriting older bars would step their
        # dividend adjustment against the rest of the cache.
        probe = _full_download(ticker, start - timedelta(days=PROBE_DAYS), end)
        problem = _history_mismatch(existing, probe, last_date)
        if problem:
            print(f'    WARN [{ticker}] {problem} — re-downloading full history')
            start_full = end - timedelta(days=int(HISTORY_YEARS * 365.25))
            return _replace_history(existing, _full_download(ticker, start_full, end), path, ticker, start_full)
        new_df = probe[probe.index >= last_date]

        # Every bar on offer was priceless (Yahoo serving NaN OHLC for a session
        # it has volume for). Not an error and not worth a warning — there is
        # simply nothing new to add. The next run asks for the same day again.
        if new_df.empty:
            os.utime(path, None)
            return _drop_priceless(existing)

        # Sanity guard: a long gap or an absurd price discontinuity between
        # the cached series and the new bars means the cache went stale or
        # Yahoo's symbol mapping changed underneath us. Stitching across it
        # fabricates a giant one-bar move that fires fake reversal signals
        # (the APT-USD incident: dead-token history + one real bar = fake B1).
        # Re-download the full history instead.
        gap_days   = (new_df.index[0] - last_date).days
        prev_close = existing['Close'].iloc[-1]
        new_close  = new_df['Close'].iloc[0]
        ratio = (float(new_close) / float(prev_close)
                 if pd.notna(prev_close) and pd.notna(new_close) and float(prev_close) != 0
                 else 1.0)
        if gap_days > 10 or ratio > 3 or ratio < 1 / 3:
            print(f'    WARN [{ticker}] discontinuity (gap {gap_days}d, '
                  f'jump ×{ratio:.2f}) — re-downloading full history')
            start_full = end - timedelta(days=int(HISTORY_YEARS * 365.25))
            return _replace_history(existing, _full_download(ticker, start_full, end), path, ticker, start_full)

        return _append_new_bars(path, new_df)

    except Exception as exc:
        print(f'    WARN [{ticker}] incremental update failed: {exc}')
        if os.path.exists(path):
            return _read_cache(path)
        return None


# ---------------------------------------------------------------------------
# Hourly (4H timeframe)
# ---------------------------------------------------------------------------

HOURLY_HISTORY_DAYS = 729   # Yahoo Finance max for 1h interval


def fetch_hourly(ticker: str, force_refresh: bool = False,
                 max_age_hours: float | None = None) -> pd.DataFrame | None:
    """
    Return an hourly OHLCV DataFrame for *ticker*.

    - force_refresh=True   → re-downloads full 729-day hourly history
    - Normal daily run     → fetches last 5 days and appends new bars only
    - Cache < max_age_hours → returned immediately (default 20h; use 1 for hourly pipelines)
    """
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = _cache_path(ticker, suffix='1h')
    if _cache_source_changed(path, ticker):
        print(f'    INFO [{ticker}] price source changed — replacing the cached hourly history')
        force_refresh = True

    # ── Already fresh ─────────────────────────────────────────────────────
    if not force_refresh and _is_fresh(path, max_age_hours=max_age_hours):
        return _read_cache(path)

    # yfinance treats `end` as EXCLUSIVE, so add a day to include today's bars.
    end = datetime.today() + timedelta(days=1)

    # ── Force refresh: full 729-day download ─────────────────────────────
    if force_refresh or not os.path.exists(path):
        start = end - timedelta(days=HOURLY_HISTORY_DAYS)
        try:
            df = _full_download(ticker, start, end, interval='1h')
            if df.empty:
                raise ValueError('no priced bars in response')
            _save_cache(df, path, ticker)
            return df
        except Exception as exc:
            print(f'    WARN [{ticker}] hourly download failed: {exc}')
            if os.path.exists(path):
                print(f'    INFO [{ticker}] using stale hourly cache')
                return _read_cache(path)
            return None

    # ── Incremental: fetch from the last cached bar onward ───────────────
    # Resumes from the last cached date (minus 1 day of overlap; dedup handles
    # repeats) so a multi-day pause between runs can't leave a gap in the cache.
    # Clamped to Yahoo's 729-day hourly limit.
    try:
        existing  = _read_cache(path)   # clean first — see the daily path
        last_date = existing.index[-1]
        if getattr(last_date, 'tzinfo', None) is not None:
            last_date = last_date.tz_localize(None)
        start = max(
            last_date.to_pydatetime() - timedelta(days=1),
            end - timedelta(days=HOURLY_HISTORY_DAYS),
        )

        new_df = _full_download(ticker, start, end, interval='1h')

        # Nothing priced on offer — see the daily path. Not an error.
        if new_df.empty:
            os.utime(path, None)
            return _drop_priceless(existing)

        # A split since the last run: Yahoo re-adjusts the overlap it sends
        # back, the cache does not (2026-11-26: APH and MNST's 1H halved on
        # their splits and stayed that way). Same check as fetch().
        problem = _history_mismatch(existing, new_df, existing.index[-1])   # tz-aware, as the cache
        if problem:
            print(f'    WARN [{ticker}] hourly {problem} — re-downloading full hourly history')
            start_full = end - timedelta(days=HOURLY_HISTORY_DAYS)
            return _replace_history(existing, _full_download(ticker, start_full, end, interval='1h'),
                                    path, ticker, start_full)

        # Sanity guard (same as daily): an absurd discontinuity between the
        # cached series and the new bars means the cache holds bad data —
        # re-download the full hourly history instead of stitching onto it.
        prev_close = existing['Close'].iloc[-1]
        new_close  = new_df['Close'].iloc[-1]
        ratio = (float(new_close) / float(prev_close)
                 if pd.notna(prev_close) and pd.notna(new_close) and float(prev_close) != 0
                 else 1.0)
        if ratio > 3 or ratio < 1 / 3:
            print(f'    WARN [{ticker}] hourly discontinuity (jump ×{ratio:.2f}) '
                  f'— re-downloading full hourly history')
            start_full = end - timedelta(days=HOURLY_HISTORY_DAYS)
            return _replace_history(existing, _full_download(ticker, start_full, end, interval='1h'),
                                    path, ticker, start_full)

        return _append_new_bars(path, new_df)

    except Exception as exc:
        print(f'    WARN [{ticker}] hourly incremental failed: {exc}')
        if os.path.exists(path):
            return _read_cache(path)
        return None


FIVE_MIN_FALLBACK_DAYS = 55   # incremental ceiling; Yahoo refuses past 60


def fetch_5m(ticker: str, force_refresh: bool = False,
             max_age_hours: float | None = None) -> pd.DataFrame | None:
    """
    Return a 5-minute OHLCV DataFrame for *ticker* — the feed the 10m CHART is
    resampled from. Nothing else reads it: 10m emits no signals.

    - force_refresh=True / no cache → full period='60d' pull (~60 sessions)
    - Normal run                    → fetches from the last cached bar and appends
    - Cache < max_age_hours         → returned immediately

    Structured exactly like fetch_hourly, with ONE deliberate difference: the
    full pull asks by PERIOD, not by start/end, because on the 5m feed those two
    forms return different amounts of history (see _full_download). The
    incremental path still asks by range — it only ever wants the last few days,
    which is comfortably inside Yahoo's 60-day window.
    """
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = _cache_path(ticker, suffix='5m')
    if _cache_source_changed(path, ticker):
        print(f'    INFO [{ticker}] price source changed — replacing the cached 5m history')
        force_refresh = True

    # ── Already fresh ─────────────────────────────────────────────────────
    if not force_refresh and _is_fresh(path, max_age_hours=max_age_hours):
        return _read_cache(path)

    # yfinance treats `end` as EXCLUSIVE, so add a day to include today's bars.
    end = datetime.today() + timedelta(days=1)

    # ── Force refresh / cold cache: the deepest window Yahoo will serve ───
    if force_refresh or not os.path.exists(path):
        try:
            # Capital.com serves more than Yahoo's 60 days: all the cache keeps.
            deep = f'{FIVE_MIN_KEEP_DAYS}d' if ticker.startswith('CAPITAL:') else FIVE_MIN_PERIOD
            df = _full_download(ticker, end, end, interval='5m', period=deep)
            if df.empty:
                raise ValueError('no priced bars in response')
            _save_cache(df, path, ticker)
            return df
        except Exception as exc:
            print(f'    WARN [{ticker}] 5m download failed: {exc}')
            if os.path.exists(path):
                print(f'    INFO [{ticker}] using stale 5m cache')
                return _read_cache(path)
            return None

    # ── Incremental: fetch from the last cached bar onward ───────────────
    # A 5m cache goes STALE in a way the daily and hourly ones do not: its whole
    # window is only 60 sessions, so a long enough pause leaves a hole that can
    # never be stitched — the missing bars have aged out of Yahoo entirely.
    # Clamping the resume point and re-pulling the full period when the cache
    # has fallen too far behind is what keeps the frame continuous.
    try:
        existing  = _read_cache(path)
        last_date = existing.index[-1]
        if getattr(last_date, 'tzinfo', None) is not None:
            last_date = last_date.tz_localize(None)

        gap_days = (end - last_date.to_pydatetime()).days
        if gap_days > FIVE_MIN_FALLBACK_DAYS:
            # The hole is older than the feed. Stitching would splice two
            # disjoint series into one frame and draw a chart with a silent
            # discontinuity in it; start again instead.
            print(f'    INFO [{ticker}] 5m cache {gap_days}d behind — re-pulling full window')
            df = _full_download(ticker, end, end, interval='5m', period=FIVE_MIN_PERIOD)
            _save_cache(df, path, ticker)
            return df

        start = last_date.to_pydatetime() - timedelta(days=1)   # overlap; dedup handles repeats
        new_df = _full_download(ticker, start, end, interval='5m')

        # Nothing priced on offer — see the daily path. Not an error.
        if new_df.empty:
            os.utime(path, None)
            return _drop_priceless(existing)

        # Same sanity guard as daily and hourly: an absurd discontinuity means
        # the cache holds bad data, so re-pull rather than stitch onto it.
        prev_close = existing['Close'].iloc[-1]
        new_close  = new_df['Close'].iloc[-1]
        ratio = (float(new_close) / float(prev_close)
                 if pd.notna(prev_close) and pd.notna(new_close) and float(prev_close) != 0
                 else 1.0)
        if ratio > 3 or ratio < 1 / 3:
            print(f'    WARN [{ticker}] 5m discontinuity (jump x{ratio:.2f}) '
                  f'— re-downloading full 5m window')
            df = _full_download(ticker, end, end, interval='5m', period=FIVE_MIN_PERIOD)
            _save_cache(df, path, ticker)
            return df

        # Yahoo serves only 60 days of 5m, so everything older exists only
        # because this cache kept it — that is how the 30m chart reaches back
        # up to 5 months (user, 2026-09-30). Capped so it cannot grow forever.
        return _append_new_bars(path, new_df, keep_days=FIVE_MIN_KEEP_DAYS)

    except Exception as exc:
        print(f'    WARN [{ticker}] 5m incremental failed: {exc}')
        if os.path.exists(path):
            return _read_cache(path)
        return None


# ---------------------------------------------------------------------------
# Bulk fetch helpers (called by main.py)
# ---------------------------------------------------------------------------

# Parallel fetch workers — network-bound, so threads give a near-linear
# speedup. Each ticker writes its own parquet file (no write contention).
# Override with FETCH_WORKERS=1 to fall back to sequential fetching.
FETCH_WORKERS = int(os.environ.get('FETCH_WORKERS', 8))


def _fetch_all_parallel(instruments, fetch_fn, min_rows, kind='', short=None):
    """Shared driver: fetch every instrument via fetch_fn on a thread pool.
    Returns dict ticker → DataFrame, skipping None / too-short results.

    `short`, when given a list, collects (ticker, rows) for every instrument
    that returned SOME bars but fewer than min_rows: a new listing waiting for
    its history, as opposed to one that returned nothing."""
    import concurrent.futures

    # Synthetic instruments (currency_index.py: CCY_USD ...) have no Yahoo ticker —
    # they are BUILT from the pairs after this download, never fetched.
    instruments = [i for i in instruments if not str(i['ticker']).startswith('CCY_')]
    data  = {}
    total = len(instruments)
    done  = 0

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(FETCH_WORKERS, 1)) as ex:
        futures = {ex.submit(fetch_fn, inst['ticker']): inst for inst in instruments}
        for future in concurrent.futures.as_completed(futures):
            inst   = futures[future]
            ticker = inst['ticker']
            label  = f'{ticker:<15} ({inst["name"]:<12})'
            done  += 1
            try:
                df = future.result()
            except Exception as exc:
                print(f'  [{done:3d}/{total}] {label}  SKIP — error: {exc}')
                continue

            if df is None:
                print(f'  [{done:3d}/{total}] {label}  SKIP — no {kind}data')
                continue
            if len(df) < min_rows:
                print(f'  [{done:3d}/{total}] {label}  SKIP — only {len(df)} rows (need {min_rows})')
                if short is not None and len(df) > 0:
                    short.append((ticker, len(df)))
                continue

            data[ticker] = df
            print(f'  [{done:3d}/{total}] {label}  OK   {len(df)} rows  '
                  f'({df.index[0].date()} → {df.index[-1].date()})')

    return data


def fetch_all(instruments: list[dict], force_refresh: bool = False,
              short: list | None = None) -> dict[str, pd.DataFrame]:
    """Fetch daily data for every instrument. Returns dict ticker → DataFrame.

    NB the frames do not feed the indicators — main.py's workers re-read each
    parquet per-ticker, and `drop_unfinished_daily` is applied there, at the
    read that does, NOT here. main._retire_stale reads their last finished
    bar to spot instruments whose data stopped.
    """
    data = _fetch_all_parallel(
        instruments,
        lambda t: fetch(t, force_refresh),
        min_rows=MIN_ROWS_REQUIRED,
        short=short,
    )
    print(f'\n  Loaded {len(data)}/{len(instruments)} instruments.\n')
    return data


def fetch_all_hourly(instruments: list[dict], force_refresh: bool = False,
                     max_age_hours: float | None = None) -> dict[str, pd.DataFrame]:
    """Fetch hourly data for every instrument. Returns dict ticker → DataFrame.

    Cash indices in H4_SOURCE are fetched from their 24h contract instead. The
    cache is keyed by the SOURCE ticker (NQ=F lands in NQ_EQ_F_1h.parquet, not
    under ^NDX), so a file always holds what its name says and the incremental
    fetch/freshness logic keeps working per real ticker. main.py resolves the
    same mapping when it reads the cache back.
    """
    data = _fetch_all_parallel(
        instruments,
        lambda t: fetch_hourly(h4_ticker(t), force_refresh, max_age_hours=max_age_hours),
        min_rows=200,
        kind='hourly ',
    )
    print(f'\n  Loaded hourly data for {len(data)}/{len(instruments)} instruments.\n')
    return data


def fetch_all_5m(instruments: list[dict], force_refresh: bool = False,
                 max_age_hours: float | None = None) -> dict[str, pd.DataFrame]:
    """Fetch 5-minute data for every instrument — the 10m chart's only feed.

    NOT routed through h4_ticker. That redirect exists so a cash index's 4H
    ribbon matches the 24h contract it is charted on; here every instrument is
    charted on ITSELF at 10m, so ^NDX must show ^NDX's own session and not NQ=F's
    around-the-clock one. See config.py §"10-minute bar geometry".

    min_rows is 200 as on the hourly side: below that there is no MA50, let
    alone a ribbon, and the instrument simply gets no 10m chart.
    """
    # Only instruments whose market can have printed a bar since the last run
    # (2026-09-24, 30-minute runs). A closed market's 5m file cannot change, so
    # asking Yahoo for it is a wasted request — ~half the book at a typical run,
    # ~85% at 22:00 SAST. Its cached file is still read by the signal and chart
    # steps, so nothing downstream changes.
    # US cash indices (and the Nikkei) are charted at 5m on their nearly-24h
    # FUTURES (H4_SOURCE: ^GSPC -> ES=F, ^DJI -> YM=F, ^NDX -> NQ=F, ^RUT ->
    # RTY=F, ^N225 -> NKD=F) — user, 2026-09-24: "indices run throughout, why
    # not these?". The cash index only prints 13:30-20:00 UTC, so its 5m chart
    # sat on yesterday's close all morning while the CFD the user trades moved.
    # Fetched under the CONTRACT's name, as the hourly feed was.
    # Plus each one's LEVEL reference (FIVE_MIN_LEVEL_REF: the cash index for a
    # futures-drawn index, XAUT for gold), which load_5m needs current too.
    by_t = {i['ticker']: i for i in instruments}
    instruments = [{**by_t.get(t, {'name': t}), 'ticker': t}
                   for t in five_min_fetch_list([i['ticker'] for i in instruments])]
    if not force_refresh:
        now = _utc_now()
        todo = [i for i in instruments if _may_have_traded_5m(i['ticker'], now)]
        skipped = len(instruments) - len(todo)
        if skipped:
            print(f'  5m: {skipped} instruments skipped — market closed since the last bar')
    else:
        todo = instruments
    _fetch_all_parallel(
        todo,
        lambda t: fetch_5m(t, force_refresh, max_age_hours=max_age_hours),
        min_rows=200,
        kind='5m ',
    )
    print(f'\n  5m data fetched for {len(todo)}/{len(instruments)} instruments.\n')
    return {}


# ── 5m LEVEL ADJUSTMENT (2026-09-24) ──────────────────────────────────────
# Some 5m charts are drawn from a FUTURES contract for its clean, near-24h
# bars, but the user trades — and compares against on TradingView — the SPOT /
# CASH price. Futures sit above spot by the carry ("basis"): measured
# 2026-09-24, GC=F ran $34-38 over spot gold, which put the app's gold 5m chart
# at 4,303 against TradingView's 4,270. So the futures bars are SHIFTED by the
# basis measured against a level reference while both trade — the way CFD
# brokers price these instruments out of hours. Shape and liquidity stay the
# contract's; the level becomes the reference's.
#   instrument ticker -> reference ticker for the price LEVEL
FIVE_MIN_LEVEL_REF = {
    '^GSPC': '^GSPC', '^NDX': '^NDX', '^DJI': '^DJI', '^RUT': '^RUT',  # via ES/NQ/YM/RTY=F
    '^N225': '^N225',                                                 # via NKD=F
    'GC=F':  'XAUT-USD',   # spot gold: XAUT read 4,270.0 when TradingView spot did
}
# Basis = rolling MEDIAN of (source - reference) over the last 24h of bars the
# two share: one cash session for an index, a full day for gold. A median
# because the reference can be thin (XAUT's 5m returns correlate 0.31 with
# GC=F's) — its LEVEL is right, its individual prints are noisy.
FIVE_MIN_BASIS_WINDOW = '24h'


def _read_5m_raw(ticker: str, suffix: str = '5m') -> pd.DataFrame | None:
    path = _cache_path(ticker, suffix=suffix)
    if not os.path.exists(path):
        return None
    df = pd.read_parquet(path)
    if df.empty:
        return None
    if df.index.tz is not None:
        df.index = df.index.tz_convert('UTC').tz_localize(None)
    return fill_zero_prices(df[~df.index.duplicated(keep='last')].sort_index())


def load_5m(ticker: str) -> pd.DataFrame | None:
    """The 5m OHLCV every 5m consumer reads (chart, signals, quotes): the
    instrument's 5m source (its own ticker, or its futures contract via
    h4_ticker), shifted to the level of FIVE_MIN_LEVEL_REF when it has one.
    Without the reference file the unadjusted source is returned."""
    src = _read_5m_raw(h4_ticker(ticker))
    if src is None:
        return None
    ref_t = level_ref(ticker)
    if not ref_t:
        return on_daily_contract(ticker, src)
    ref = _read_5m_raw(ref_t)
    if ref is None or 'Close' not in ref:
        return src
    both = pd.concat([src['Close'], ref['Close']], axis=1, keys=['s', 'r']).dropna()
    if len(both) < 12:
        return src
    diff = (both['s'] - both['r'])
    basis = diff.rolling(FIVE_MIN_BASIS_WINDOW, min_periods=6).median().dropna()
    if basis.empty:
        return src
    b = basis.reindex(src.index.union(basis.index)).ffill().bfill().reindex(src.index)
    out = src.copy()
    for c in ('Open', 'High', 'Low', 'Close'):
        if c in out:
            out[c] = out[c] - b
    return out


def five_min_fetch_list(tickers) -> list[str]:
    """Every ticker whose 5m file must be current: each instrument's 5m source
    plus its level reference."""
    out = []
    for t in tickers:
        extra = sgx_candidates(SGX_FRONT[t]) if t in SGX_FRONT and not _capital(t) else []
        for x in (h4_ticker(t), level_ref(t), *extra):
            if x and x not in out:
                out.append(x)
    return out


# How far back an instrument's own trading hours are learned from, and the
# longest a cached 5m file may go without a fetch whatever those hours say
# (so a new session pattern, a holiday change or a relisting is picked up).
FIVE_MIN_HOURS_LOOKBACK_DAYS = 14
FIVE_MIN_FORCE_FETCH_HOURS   = 6


def _may_have_traded_5m(ticker: str, now: pd.Timestamp, suffix: str = '5m') -> bool:
    """True if this instrument may have new 5m bars: its cache is missing or
    unreadable, not fetched for FIVE_MIN_FORCE_FETCH_HOURS, or it has traded in
    this (weekday, UTC hour) or the previous one at any point in the last two
    weeks. The previous hour catches the final bars of a session that closed
    since the last run."""
    path = _cache_path(ticker, suffix=suffix)
    try:
        if not os.path.exists(path):
            return True
        if (time.time() - os.path.getmtime(path)) > FIVE_MIN_FORCE_FETCH_HOURS * 3600:
            return True
        idx = pd.read_parquet(path, columns=['Close']).index
        if getattr(idx, 'tz', None) is not None:
            idx = idx.tz_convert('UTC').tz_localize(None)
        idx = idx[idx >= idx[-1] - pd.Timedelta(days=FIVE_MIN_HOURS_LOOKBACK_DAYS)]
        seen = set(zip(idx.dayofweek, idx.hour))
        for back in (0, 1):
            t = now - pd.Timedelta(hours=back)
            if (t.dayofweek, t.hour) in seen:
                return True
        return False
    except Exception:
        return True


# ── 1H (2026-09-27, user: "bring it back and apply the same signals as the
# 15 min") ─────────────────────────────────────────────────────────────────
# The hourly download returns for the 1H chart + 1H B1/S1 signals: the month
# view between the 15m's week and the Daily's year. Yahoo keeps ~729 days of
# 1h, so the full MA500 (~71 sessions of a US stock) is warm from the first
# run, which the ~3 months of saved 5m history could not give.
#
# Same sources as the 15m so the two intraday charts show the same market: a
# US index reads its futures contract, gold its COMEX contract (h4_ticker),
# each shifted to the cash/spot LEVEL of FIVE_MIN_LEVEL_REF.

def fetch_all_1h(instruments: list[dict], force_refresh: bool = False,
                 max_age_hours: float | None = None) -> dict:
    """Bring every instrument's hourly file up to date: its source (as the 5m
    feed resolves it) plus its level reference. Same closed-market skip as
    fetch_all_5m — a market that has not traded since the last bar has nothing
    new to ask Yahoo for."""
    by_t = {i['ticker']: i for i in instruments}
    todo = [{**by_t.get(t, {'name': t}), 'ticker': t}
            for t in five_min_fetch_list([i['ticker'] for i in instruments])]
    total = len(todo)
    if not force_refresh:
        now = _utc_now()
        todo = [i for i in todo if _may_have_traded_5m(i['ticker'], now, suffix='1h')]
        if total - len(todo):
            print(f'  1h: {total - len(todo)} instruments skipped — market closed since the last bar')
    _fetch_all_parallel(
        todo,
        lambda t: fetch_hourly(t, force_refresh, max_age_hours=max_age_hours),
        min_rows=200,
        kind='1h ',
    )
    print(f'\n  1h data fetched for {len(todo)}/{total} instruments.\n')
    return {}


def load_1h(ticker: str) -> pd.DataFrame | None:
    """The hourly OHLCV the 1H chart and 1H signals read: load_5m's rule on
    the hourly files. The basis is matched by TIME, not by stamp — a cash
    index's hourly bars sit on :30 (13:30, 14:30 …) and its futures' on :00,
    so the reference close is the last one printed at or before each source
    bar (within an hour), then the same 24h rolling median as the 5m."""
    src = _read_5m_raw(h4_ticker(ticker), suffix='1h')
    if src is None:
        return None
    ref_t = level_ref(ticker)
    if not ref_t:
        # Its own feed: older bars brought onto the Daily's level first (a
        # currency switch or an unadjusted split; see align_hourly_level), then
        # stray bars 100x off put back. In that order: IHG's pence-to-dollar
        # step (x1/75) also falls in HUNDRED_STEP and would be read as pence
        # to pounds. A redirected feed is another contract.
        if h4_ticker(ticker) == ticker:
            src = align_hourly_level(ticker, src)
        return on_daily_contract(ticker, fix_hundredfold(src))
    ref = _read_5m_raw(ref_t, suffix='1h')
    if ref is None or 'Close' not in ref:
        return src
    r = ref['Close'].dropna()
    r.index = r.index + pd.Timedelta(hours=1)          # a bar's close time
    s = src['Close'].dropna()
    at = pd.DataFrame({'t': s.index + pd.Timedelta(hours=1), 's': s.values})
    rr = pd.DataFrame({'t': r.index, 'r': r.values})
    m = pd.merge_asof(at, rr, on='t', direction='backward',
                      tolerance=pd.Timedelta(hours=1)).dropna()
    if len(m) < 6:
        return src
    diff = pd.Series((m['s'] - m['r']).values, index=m['t'] - pd.Timedelta(hours=1))
    basis = diff.rolling(FIVE_MIN_BASIS_WINDOW, min_periods=4).median().dropna()
    if basis.empty:
        return src
    b = basis.reindex(src.index.union(basis.index)).ffill().bfill().reindex(src.index)
    out = src.copy()
    for c in ('Open', 'High', 'Low', 'Close'):
        if c in out:
            out[c] = out[c] - b
    return out
