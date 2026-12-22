"""
SwingPulse — MA500 Profile Configuration
=========================================
MA ribbon: 50, 250, 500 (3 MAs).

Data requirements:
    Daily   : 500 bars min → 45 yr history covers ~11,340 bars ✓
    4H      : 500 bars     → Yahoo provides ~729 days of hourly (~2,919 4H bars ✓)
    Note: instruments with less than 45 yr history get MA periods clipped automatically.
"""

import os

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(BASE_DIR)

# ---------------------------------------------------------------------------
# MA Ribbon  — 50, 250, 500  (3 MAs)
# ---------------------------------------------------------------------------
# Cut from the 20-line ribbon (25, 50, 75 ... 500) to the three lines the
# signal rules actually name, 2026-09-09:
#     MA50   fast edge   — B2/S2 fire here   (was MA25)
#     MA250  mid-ribbon  — B3/S3 fire here
#     MA500  anchor      — B4/S4 fire here, and the B1/S1 gate
# The other seventeen lines were drawn and scored but never triggered anything;
# they only made the chart unreadable and let ribbon-fraction metrics claim a
# precision the rules did not have. The fast edge moves 25 -> 50: every B2/S2
# that used to fire on the MA25 cross now fires on the MA50 cross.
MA_PERIODS  = [50, 250, 500]

SMALL_MA_RANGE = [p for p in MA_PERIODS if p <= 250]   # BP2/SP2: fast MAs [50, 250]
MA_MIDPOINT    = MA_PERIODS[len(MA_PERIODS) // 2]       # MA250 — mid-ribbon line

# ---------------------------------------------------------------------------
# ---------------------------------------------------------------------------
# Data
# ---------------------------------------------------------------------------
HISTORY_YEARS     = 13   # daily MA500 warmup (~2y) + backtest window since 2016
                         # (2016 signals need data from ~2014). Was 45 — that
                         # depth only served the removed monthly timeframe.
CACHE_DIR         = os.path.join(BASE_DIR, 'cache_ma500')
INSTRUMENTS_FILE  = os.path.join(ROOT_DIR, 'Instruments.txt')
MIN_ROWS_REQUIRED = 10    # min daily bars to LIST an instrument (price/volume only).
                          # MA ribbon & signals fill in automatically as history grows
                          # (MA500 needs 500+ bars). Recent IPOs (e.g. Cerebras) still
                          # appear with no signal until they accumulate enough bars.

# ---------------------------------------------------------------------------
# Volume
# ---------------------------------------------------------------------------
VOLUME_LOOKBACK = 25   # unchanged

# ---------------------------------------------------------------------------
# Key Levels
# ---------------------------------------------------------------------------
PIVOT_LOOKBACK            = 5
KEY_LEVEL_TOUCH_TOLERANCE = 0.002
KEY_LEVEL_CLUSTER_RANGE   = 0.005
KEY_LEVEL_WINDOW_BARS     = 1500   # detect levels on the last ~6y of daily bars
KEY_LEVEL_MAJOR_COUNT     = 8      # touched-today alerts consider only the N most-touched
                                   # levels — against ALL levels ~80% of instruments "touch"
                                   # one every day (levels blanket the range), vs ~8% for top-8

# ---------------------------------------------------------------------------
# Signal Detection
# ---------------------------------------------------------------------------
MA_TOUCH_TOLERANCE        = 0.001
TREND_DURATION_THRESHOLD  = 200   # trading days before "potential turning point"
WATCH_APPROACH_PCT        = 0.015
MIDPOINT_BOUNCE_PCT       = 0.015

# Wider MA spacing → slightly looser penetration tolerances
MAX_PENETRATION_4H    = 0.025  # 2.5%  (was 2.0%)
MAX_PENETRATION_DAILY = 0.020  # 2.0%  (was 1.5%)

# Signal lookback — same cadence as original
# 1H reports a SHORTER calendar window than 4H, deliberately. 4H's 60 bars is
# ~30 sessions on an equity; carrying that calendar across would need ~210 bars
# at 7 hourly bars a session, and an hourly signal from a month ago is not a
# thing anyone acts on. 120 bars is ~17 sessions on an equity and ~5 on a 24h
# contract — the same "recent enough to still matter" intent, read on the
# faster bar.
SIGNAL_LOOKBACK_1H     = 120
# 3H (signals since 2026-12-16, taking over 2H's 60 bars): the same ~17
# sessions as 1H's 120 bars.
SIGNAL_LOOKBACK_3H     = 40
SIGNAL_LOOKBACK_4H     = 60
SIGNAL_LOOKBACK_DAILY  = 20
# Weekly bars are slow: 12 bars is a quarter, which is how long a weekly setup
# stays the thing you are watching. 4H/Daily both report ~1-1.5 months back.
SIGNAL_LOOKBACK_WEEKLY = 12
# 3-day sits between Daily and Weekly and its lookback does too: 10 bars is 30
# trading days (~6 weeks), against Daily's 20 bars (~1 month) and Weekly's 12
# (~3 months). Carrying Daily's 20 across would report a 3-month-old fire.
SIGNAL_LOOKBACK_3D     = 10
SIGNAL_LOOKBACK_15M    = 96    # one 24h day of 15m bars
SIGNAL_LOOKBACK_30M    = 48    # one 24h day of 30m bars
FIFTEEN_MIN_SIGNAL_CODES      = ('B1', 'S1')
FIFTEEN_MIN_SIGNAL_LIVE_HOURS = 24
# How long an intraday B1/S1 stays live, by column prefix. 1H: 24 hours. 3H
# (user, 2026-12-16, asked "72 hours" (24 bars) or "48 hours" (16 bars): "72
# hours"): 72 hours, the same 24 bars as 2H's 48 hours had while it held the
# signals (2026-12-12 to 2026-12-16).
SIGNAL_LIVE_HOURS = {'h1_': FIFTEEN_MIN_SIGNAL_LIVE_HOURS, 'h3_': 72}
# Signal clusters in the Alerts Filter (webapp/signal_clusters.py; user,
# 2026-12-18): this many instruments or more with the same chart marker on the
# same bar. Asked: Daily "6 or more"; the intraday signal timeframe stays at 4.
SIGNAL_CLUSTER_MIN = {'intraday': 4, 'D': 6}
# 30m bars are RESAMPLED from the 5m download (2026-09-29, user: "replace 15
# with 30m" — 15m had replaced 5m on 2026-09-25). Six 5m bars make one 30m bar.
# A session opening on a quarter hour (xx:15/xx:45) starts with a short bar.
THIRTY_MIN_RULE = '30min'
# 15m back beside 30m (2026-09-29, user: "bring back the 15min").
FIFTEEN_MIN_RULE = '15min'

# Dedup windows
P3P4_DEDUP_WINDOW = 3
P2_DEDUP_WINDOW   = 5

# TTP cooldown
TTP_COOLDOWN_BARS = 30

# ---------------------------------------------------------------------------
# Ribbon Analytics
# ---------------------------------------------------------------------------
# MAs spaced 25 apart → wider natural spread → raise compression threshold
# Step 10 was 3.0%; step 25 scales by (25/10) = 2.5 → 7.5 → round to 5.0%
RIBBON_COMPRESSION_THRESHOLD = 5.0
ROC_PERIOD              = 5
SLOPE_LOOKBACK          = 10
NEUTRAL_SLOPE_THRESHOLD = 0.5

# ---------------------------------------------------------------------------
# Trend classification (indicators.add_trend)
# ---------------------------------------------------------------------------
# trend_direction is decided by how much of the RIBBON price holds, not by the
# MA500 anchor alone. The old rule was `UPTREND ⇔ Close > MA500` — one line, the
# other 19 ignored, and (because np.select takes the first true condition)
# DOWNTREND was unreachable while price sat above the anchor at all. On 4H that
# anchor spans ~305 calendar days for equities/indices (2 bars/session), so the
# "4-hour trend" was really a 10-month trend and could not report a 4H
# breakdown until price gave up a year's worth of average.
#
# Now: UPTREND needs price above TREND_UP_FRAC of the ribbon AND above the
# anchor; DOWNTREND needs price below all but TREND_DOWN_FRAC of it AND below
# MA50. Anything in between is NEUTRAL — price is inside the ribbon, which is
# the honest read for a pullback or a chop zone.
#
# RESCALED 2026-09-09 for the 3-line ribbon. On 20 MAs the fraction could take
# 21 values and 0.75/0.25 meant "15 of 20" / "5 of 20". On 3 MAs it can only be
# 0, 1/3, 2/3 or 1, so 0.75 would have silently hardened to "above ALL THREE"
# and 0.25 to "below all three" — which contradicts the rule this block exists
# to state: a shallow pullback below the FAST line must still read UPTREND, and
# it is the slow ribbon that has to break. 2/3 and 1/3 keep that meaning:
#   UPTREND   = above MA500 and at least 2 of the 3 lines (so a dip under MA50
#               while MA250 and MA500 still hold is still an uptrend)
#   DOWNTREND = below MA50 and at most 1 of the 3 lines held
TREND_UP_FRAC   = 0.65   # ≥2 of 3 MAs held → UPTREND
TREND_DOWN_FRAC = 0.35   # ≤1 of 3 MAs held → DOWNTREND

# ---------------------------------------------------------------------------
# 4H bar geometry  (fixed 2026-07-30)
# ---------------------------------------------------------------------------
# A "4H bar" is only as fast as the session it comes from. yfinance 1h returns
# REGULAR SESSION ONLY for a cash index — ^NDX gives 13:00–19:00 UTC, which
# _resample_4h buckets into 2 bars a session. A 24h contract gives 6. Same
# label, three times the bar count, so MA500 spanned ~305 calendar days instead
# of ~83 and the 4H was a 10-month read wearing a 4H badge. Measured cost on the
# 07-28 cache: all 20 cash indices carried a 4H trend label that disagreed with
# a true-4H read, and 5 produced NO fire while a true 4H fired — US100 S1
# (07-24), SOX S1 (07-27), NI225 S1 (07-28), NQTW S1 (07-28), CHINAH B1.
#
# NB this is NOT a universal problem. A US equity really does trade 6.5h, so its
# 4H chart is ~2 bars/session everywhere, TradingView included — our ribbon
# already matches. Only instruments CHARTED as 24h contracts are affected.
#
# CORRECTION 2026-09-17: that "~2 bars/session everywhere" was true for HALF THE
# YEAR. While _resample_4h bucketed on the clock from midnight UTC, a US session
# straddled three buckets on winter time (14:30-21:00 UTC) and two on summer time
# (13:30-20:00) — so AAPL and AVGO carried 166 four-hour bars in 2026Q1 against
# 124 in 2026Q2, a 34% swing with no market event behind it. It stretched the
# ribbon across a winter and drew a visibly wider quarter on a bar-indexed chart.
# _resample_4h now counts four hours from each SESSION'S OWN OPEN, which makes it
# 2.00 bars/session year-round (measured; EU indices 3.00, crypto 6.00) and this
# paragraph true as written. A 24h instrument is unaffected — its session opens
# at 00:00, so the groups land on the same clock buckets as before.
#
# Two fixes, in order of preference:
#   1. H4_SOURCE — pull the 4H timeframe from the 24h contract. Exact: real 24h
#      bars, so wick-touch setups (B3/B4) are right too. Daily is untouched and
#      still comes from the cash index — the timeframes are independent.
#   2. H4_SESSION_NORMALIZE — where no 24h feed exists, scale the ribbon by the
#      instrument's bars/session so it spans the calendar window a 24h chart
#      would. Approximate (the BARS are still session bars) but far closer than
#      a ribbon reaching 3x too far back.
H4_BARS_PER_SESSION_TARGET = 6      # what a ~23h-session 4H chart delivers

# Cash index → 24h contract, for the 4H TIMEFRAME ONLY. Verified 2026-07-30:
# each returns 1h bars across 0–23 UTC → 6.0 four-hour bars/session.
H4_SOURCE = {
    '^NDX':  'NQ=F',    # US100
    '^GSPC': 'ES=F',    # US500
    '^DJI':  'YM=F',    # US30
    '^RUT':  'RTY=F',   # RUSSELL
    '^N225': 'NKD=F',   # NI225
}

# Cash index → Capital.com index CFD, for the intraday feeds (1H/2H/3H and
# the 5m quotes) — the EU indices' answer to H4_SOURCE (user, 2026-12-21:
# the EU indices "do not run like the US 100"). Read from a Capital.com demo
# account (capital_feed.py); data_fetcher.h4_ticker applies it only when the
# CAPITAL_* secrets are set, so without them nothing changes. Epics and hours
# checked 2026-12-21 (tools/check_capital_feed.py): DE40, EU50, UK100, HK50
# trade ~23h a weekday, AU200 ~22h, FR40 00:15-21:00 UTC, SP35/NL25/IT40/
# SW20 07:00-21:00 UTC. Hourly history >= 729 days on all of them, and the
# level is the cash index's (median hourly gap within 0.03%), so no level
# reference (FIVE_MIN_LEVEL_REF) is needed.
# No Capital.com CFD for CAN60, NQTW, CHINAH or SA40 (searched by name and
# epic, 2026-12-22); SG25 is a different index from the Straits Times (~1/11
# of its level, hourly returns 0.958 correlated); HK50 is the Hang Seng, not
# CHINAH (0.756).
CAPITAL_SOURCE = {
    '^GDAXI':     'CAPITAL:DE40',    # DAX
    '^STOXX50E':  'CAPITAL:EU50',    # EU50EUR
    '^FTSE':      'CAPITAL:UK100',   # UK100
    '^FCHI':      'CAPITAL:FR40',    # FRA40
    '^IBEX':      'CAPITAL:SP35',    # SPAIN35
    '^AEX':       'CAPITAL:NL25',    # NETH25
    'FTSEMIB.MI': 'CAPITAL:IT40',    # IT40
    '^SSMI':      'CAPITAL:SW20',    # SW20
    '^HSI':       'CAPITAL:HK50',    # HANGSENG
    '^AXJO':      'CAPITAL:AU200',   # AUS200
    # CHINA50: the same index (FTSE China A50) as its SGX future, hourly
    # returns 0.986 correlated, level +1.2% over the Dec 2026 contract; trades
    # 01:00-08:30 and 09:00-21:00 UTC where the SGX day session on Yahoo
    # stops at 08:35 (user, 2026-12-22). Replaces SGX_FRONT while on.
    '2822.HK':    'CAPITAL:CN50',    # CHINA50
}

# Charted as 24h contracts but with no usable yfinance future — scale the
# ribbon instead. Every remaining cash index in the book.
H4_SESSION_NORMALIZE = {
    '^SOX', '^FTSE', '^GDAXI', '^FCHI', '^IBEX', '^AEX', '^STOXX50E', '^SSMI',
    '^GSPTSE', '^TWII', '^HSI', '^HSCE', '^STI', '^AXJO', '^J200.JO',
}

# ---------------------------------------------------------------------------
# 1H bar geometry  (added 2026-09-03)
# ---------------------------------------------------------------------------
# The 1H timeframe reads the SAME hourly parquet cache the 4H timeframe is
# resampled from — no new download, no new feed. It therefore inherits both 4H
# geometry fixes unchanged: H4_SOURCE already redirects the hourly cache of a
# cash index to its 24h contract (data_fetcher.h4_ticker), and the instruments
# with no usable future still need their ribbon scaled.
#
# The scale problem is SHARPER at 1H than at 4H, because the divisor is bigger:
# measured over the cache on 2026-09-03, an equity returns 7 hourly bars a
# session and a 24h contract returns 23-24. So an unscaled MA500 spans
#   equity        500 / 7  = 71 sessions  (~3.4 months)
#   24h contract  500 / 24 = 21 sessions  (~1 month)
# — the same label reaching 3.4x further back on one instrument than another,
# which is exactly the bug the 4H timeframe shipped with for four months.
H1_BARS_PER_SESSION_TARGET = 24     # what a 24h-session 1H chart delivers

# Same set as the 4H case, and for the same reason: charted as a 24h contract,
# no usable yfinance future, so scale the ribbon instead of switching the feed.
H1_SESSION_NORMALIZE = H4_SESSION_NORMALIZE

# ---------------------------------------------------------------------------
# Weekly bar geometry  (added 2026-09-02)
# ---------------------------------------------------------------------------
# The weekly timeframe runs the SAME MA50-MA500 ribbon on weekly bars, exactly
# as Daily and 4H each run it on theirs. No scaling: unlike the 4H case there is
# no session ambiguity — a week is a week on every venue in the book, and one
# weekly bar is one weekly bar whether the instrument trades 6.5h or 24h.
#
# What that ribbon spans, and why it is worth having:
#   4H    MA500 ~ 12 months (2 bars/session on an equity)
#   Daily MA500 ~ 24 months
#   Weekly MA500 ~ 9.6 years,  MA50 ~ 1 year
# So Weekly is a genuinely different scale, where 4H is a half-length Daily
# (measured 2026-09-01: D/4H trend labels agree on 71.7% of instruments and
# oppose on 8 of 717). Adding a SLOWER timeframe is the direction the evidence
# supports; adding a faster one is not.
#
# History: 82.1% of the 808 cached instruments carry >= 500 weekly bars
# (median 1052, ~20 years). The rest clip the ribbon through the same
# `p <= len(df)` rule the daily side already uses for short-history names.
WEEKLY_RESAMPLE_RULE = 'W-FRI'      # weeks END Friday; label is the week-ending date

# UNTUNED starting values — chosen by scaling Daily by sqrt(5) (a weekly bar
# holds 5 daily bars, so its moves are ~2.2x). Sweep these with backtest.py
# before treating either as measured.
REFIRE_PCT_WEEKLY    = 0.08
NEW_TREND_PCT_WEEKLY = 0.05

# ---------------------------------------------------------------------------
# 3-Day bar geometry  (added 2026-09-08)
# ---------------------------------------------------------------------------
# The 3-day timeframe runs the SAME MA50-MA500 ribbon on 3-day bars. It exists
# to fill the gap between Daily and Weekly:
#   Daily  MA500 ~ 2.0 years
#   3-Day  MA500 ~ 6.0 years      <- measured over the cache 2026-09-08
#   Weekly MA500 ~ 9.6 years
# Right now the app jumps from a 2-year view straight to a 9.6-year one with
# nothing in between.
#
# What it is NOT: an independent read. Measured over 183 instruments and 270,371
# bars, the 3D trend label agrees with Daily 66.5% of the time and opposes it on
# 0.9% (Weekly: 54.3% / 2.3%; 4H: 71.7%). So it is more distinct than 4H, which
# was demoted to confirmation for exactly this reason, and markedly less distinct
# than Weekly. Ship it for the 6-year middle view, not for disagreement. It is
# a calmer feed either way: 42 fires per instrument against Daily's 187.
#
# GROUPING — 3 BUSINESS DAYS FROM A FIXED EPOCH, not `resample('3D')` and not
# "every 3 rows". Both of those alternatives repaint:
#   * resample('3D') bins on CALENDAR days, so the 3-day window rotates through
#     the week and a bar holds 1, 2 or 3 sessions depending on where the weekend
#     falls.
#   * "every 3 rows from the start of the frame" re-phases every historical bar
#     the moment the cache start moves — and it does move (see the truncation
#     rule in data_fetcher). Every 3D bar in the app would silently change.
# Counting business days from a fixed epoch is independent of what history is
# loaded, so bar N is the same bar on every run and after any refetch.
THREE_DAY_EPOCH = '1970-01-05'   # a Monday; never change it (it re-phases every bar)
THREE_DAY_SIZE  = 3              # business days per bar

# UNTUNED starting values, interpolated between Daily (0.05 / 0.05) and Weekly
# (0.08 / 0.05). Sweep with backtest.py before treating either as measured.
REFIRE_PCT_3D    = 0.065
NEW_TREND_PCT_3D = 0.05

# ---------------------------------------------------------------------------
# 10-minute bar geometry  (added 2026-09-14)  — CHART ONLY
# ---------------------------------------------------------------------------
# A chart view, like Monthly. It emits NO signal columns and votes in no
# alignment: the measured record of intraday signals on this app is that they
# do not beat a same-day random entry (1H -0.031R/-0.006R over n=13,309, 4H 82%
# of fires never confirmed), and both were removed on 2026-09-11 for it. What
# the user asked for is the picture, so the picture is all this builds.
#
# YAHOO HAS NO 10m INTERVAL. Verified 2026-09-14 — the API answers
#   "Invalid input - interval=10m is not supported. Valid intervals:
#    [1m, 2m, 5m, 15m, 30m, 60m, 90m, 1h, 4h, 1d, 5d, 1wk, 1mo, 3mo]"
# so the frame is RESAMPLED FROM 5m, which is the only divisor of 10 on offer.
# 1m would also divide it and is useless here: Yahoo serves 1m for 7 days, and
# 7 days is 273 ten-minute bars on an equity — not even a warm MA500.
#
# HOW DEEP IT CAN EVER GO. Yahoo caps the 5m feed and the two request forms do
# NOT cap it the same way (both measured on AAPL, 2026-09-14):
#   period='60d'          -> 4,650 5m rows, 60 sessions, 88 calendar days
#   start/end, 60 days    -> 3,169 5m rows, 41 sessions
#   start/end, 75+ days   -> REFUSED, "must be within the last 60 days"
# So the full download uses the PERIOD form and gets 60 sessions; the
# incremental top-up uses a short start/end range, which is well inside the cap.
# 60 sessions is the ceiling on this timeframe, permanently — there is no
# deeper 10m history to buy from this feed at any price.
FIVE_MIN_PERIOD   = '60d'   # Yahoo's deepest 5m window (~60 sessions)
# The 5m cache keeps what earlier runs downloaded, up to this many calendar
# days: 5 months of 30m chart for every instrument (user, 2026-09-30, "5 months
# max"). Yahoo still only serves 60 days — the rest is kept, never re-asked.
FIVE_MIN_KEEP_DAYS = 155
TEN_MIN_RULE      = '10min' # pandas resample rule; 5m -> 10m is exact

# HOW OLD THE 5m CACHE MAY BE before a run re-downloads it. This has to be set
# from the BAR, not from the run cadence, and that is why it is here rather than
# left to data_fetcher's DEFAULT_MAX_AGE_HOURS.
#
# That default is 1h in CI (FETCH_MAX_AGE_HOURS), which is right for a daily bar
# and wrong for a ten-minute one. The eight weekday runs land ~45min-2h apart,
# so on 2026-09-16 three of the six weekday gaps were UNDER an hour — those runs
# found a "fresh" 5m cache, skipped the download, and republished a 10m chart
# identical to the previous run's. A ten-minute chart that only moves on some
# runs is the reported "the 10m chart never updates on every run".
#
# 0.15h = 9 minutes: just inside one bar, so any run that lands after a new 10m
# bar closed fetches it, and two runs genuinely minutes apart still share one
# download. Costs ~1 minute of wall clock on the runs that previously skipped.
FIVE_MIN_MAX_AGE_HOURS = 0.15

# ── Ribbon normalisation for ROUND-THE-CLOCK instruments (2026-09-14) ────────
# Measured bars per CALENDAR day on the 10m frame, and what MA500 therefore
# averages over:
#     Tokyo equity     23.3  -> 21.5 days      UK / EU equity  ~36   -> 14.0 days
#     US equity        27.1  -> 18.5 days      Forex          100.9  ->  5.0 days
#     Johannesburg     33.0  -> 15.2 days      Crypto         144.0  ->  3.5 days
# Every exchange-traded name lands in a 14-21 day band because they all close
# overnight and at weekends. A 24/7 or 24/5 instrument does not, so it packs 5.3x
# more bars into the same calendar day and the SAME MA500 reaches a fifth as far
# back — the ribbon collapses onto price and stops being a trend reference.
#
# This is the identical fault H4_SESSION_NORMALIZE exists to correct one
# timeframe up, with the sign reversed: there a session-limited index reached too
# FAR back against a 24h contract, here a 24h instrument reaches too SHORT
# against a session-limited one.
#
# Scaled by MEASURED bars/day rather than by asset class, so a new 24h instrument
# is handled without being listed anywhere. Sampled one instrument per group
# across all 37 groups (2026-09-14), the population is sharply bimodal:
#     exchange-traded   23.3 .. 36.7   (Tokyo 23.3 ... Frankfurt/Paris/Milan 36.7)
#     round-the-clock   95.5 .. 144.0  (dollar index 95.5, commodities 96.3,
#                                       forex 101.2, crypto 144.0)
# — a gap 58.8 wide with nothing in it. The threshold could sit anywhere inside
# that gap; it sits just ABOVE the equity cluster rather than in the middle of it
# because the gap is not quite empty: ^VIX measures 55.6 bars/day on its ~15h
# extended session, and at a mid-gap threshold it would have been the one chart
# left reaching 9.0 days while every other instrument reached 14-21. 45 clears
# the densest equity venue by 23% and catches ^VIX with it.
#
# COST, stated plainly: a normalised crypto chart no longer matches what a stock
# TradingView 10m MA500 would draw for the same symbol. That parity is the reason
# the first cut of this timeframe did NOT normalise. It was the wrong call — a
# ribbon that means a different length of market on different instruments is not
# one ribbon, and this app's whole read is "where is price against the ribbon".
TEN_MIN_BARS_PER_DAY_TARGET   = 27.1   # a US equity: 39 bars/session, 5 sessions a week
TEN_MIN_NORMALIZE_ABOVE       = 45.0   # above this many bars/day, scale the ribbon

# The 5m CHART (2026-09-24, replaced 10m and 3D) uses the same normalisation at
# twice the bar density: a 5m bar is half a 10m bar, so every measured bars/day
# above doubles and the gap between the exchange-traded and round-the-clock
# clusters (~47-73 vs ~191-288) keeps the same shape. Same calendar reach for
# MA500 as the 10m ribbon had (~9 days on a US equity).
FIVE_MIN_BARS_PER_DAY_TARGET  = 2 * TEN_MIN_BARS_PER_DAY_TARGET   # 54.2
FIVE_MIN_NORMALIZE_ABOVE      = 2 * TEN_MIN_NORMALIZE_ABOVE       # 90.0

# (The 30m chart's ribbon was stretched on round-the-clock markets 2026-10-03 and
# put back to exact 50/250/500 on 2026-10-04 to match TradingView — main._m30_ma_periods.)

# NO SESSION SCALING, and that is deliberate. Bars per session measured across
# all 37 instrument groups (2026-09-14, one ticker each, 37/37 returned data):
#   Japan equity   34.0      US equity      38.8      European equity  51.0
#   ^VIX           77.8      crypto/forex  143.3
# so MA500 spans 14.7 sessions on a Tokyo name and 3.5 days on BTC. That is the
# same spread H4_SESSION_NORMALIZE exists to correct — but that rule fires ONLY
# for cash indices redirected to a 24h contract by H4_SOURCE, where the ribbon
# would otherwise describe a different instrument's clock. Nothing is redirected
# here: every 10m chart is built from its own ticker's own 5m bars, so 38.8
# bars/session IS a US equity's session, and it is what TradingView draws for
# the same symbol. Scaling would make this app's 10m chart disagree with every
# other 10m chart in the world. See main._h4_ma_periods for the same reasoning.

# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------
OUTPUT_DIR = os.path.join(BASE_DIR, 'output_ma500')

# ── Auto-retired instruments (2026-10-17, user: "automatically removed but let
# me know when it happens") ──
# An instrument whose last daily bar is more than STALE_INSTRUMENT_DAYS behind
# the newest bar of the run is dropped from that run: Yahoo has stopped
# publishing it (delisted, taken private, renamed). EA, FERG.L and QRVO each
# froze this way and kept publishing a stale card until noticed. Nothing is
# edited — main.py rewrites RETIRED_FILE every run, so an instrument whose data
# resumes comes back on its own. 10 days matches tools/health_check.py
# MAX_INSTRUMENT_STALE_DAYS (sized for Golden Week / Lunar New Year closures),
# measured on FINISHED daily bars like the board it checks; change both together. tools/retired_issues.py opens a GitHub issue for every
# removal and closes it on a restore — that is the "let me know".
STALE_INSTRUMENT_DAYS = 10
# More than RETIRE_MAX_PER_RUN instruments crossing the limit within the same
# few days is a feed outage, not delistings: those are held back (left on the
# board, health check loud) while long-dead ones still retire. More than
# RETIRE_MAX_SHARE of the board stale at once holds back everything.
RETIRE_MAX_PER_RUN = 10
RETIRE_MAX_SHARE = 0.10
RETIRED_FILE = os.path.join(OUTPUT_DIR, 'retired_instruments.json')

# Prefixes whose bars are NOT unique by date, and therefore carry an extra
# `{p}datetime` column naming the exact bar. A 4H date holds 2-6 bars, so the
# date alone cannot identify which one fired (see main.py _extract_row). Daily
# and Weekly are both unique by date — a weekly bar IS its week-ending date —
# so neither gets one. This used to be `if prefix`, which was the same thing
# while 4H was the only prefixed timeframe and stopped being true the moment
# Weekly arrived.
# 30m (2026-09-29, replaced 15m): a day holds up to 48 thirty-minute bars.
# 1H (2026-09-27, back with the hourly download): up to 24 bars a day.
# 4H (2026-09-29, back, resampled from the hourly download): up to 6 a day.
# 3H (2026-12-16, signals): up to 8 a day.
INTRADAY_PREFIXES = {'m15_', 'm30_', 'h1_', 'h2_', 'h3_', 'h4_'}

# THE timeframe table — every timeframe the app knows, ONE row each, ordered
# fast to slow. To switch a timeframe off, set `enabled` to False; the run,
# the chart feed, the Monthly job, the local server and the app's
# Charts switch all read this table, so nothing else needs editing.
#
#   code      what the app and the chart feed call it
#   prefix    signal-column prefix ('' = Daily's unprefixed columns)
#   label / bar / bar_short   the words the app uses for it
#   signals   the hourly run computes signal columns for it (main.py)
#   intraday  bars within a day: rows carry a {prefix}datetime
#   name      the full name on the chart's timeframe button ('Hourly' for 1H)
#   chart     'run' = built by the hourly run (chart_feed.<builder>);
#             'htf' = built by tools/publish_htf.py on its own schedule
#   builder   the chart_feed function that builds its chart from the local
#             cache (the hourly run, and server.py for M; publish_htf.py
#             builds M from the whole Yahoo history instead)
#   hidden    computed and built as usual, but not in the app's list (so no
#             chart button, alerts, setups or trend reads in the app)
#
# Weekly has no row: its chart was removed on 2026-11-16 (user: "Delete
# weekly no more hiding") and its dormant code deleted the same day.
# tools/publish_htf.py still builds weekly bundles on Mondays, for the
# Watchlist strip's Week row only (activity/W.json), and the Weekly MA lines
# on other charts come from the Daily bundle's `w` block.
#
# A timeframe whose builder or signal code no longer exists (5m, 10m,
# 30m, 2H, 4H, 12H, 3D, W were deleted) cannot be switched back on here alone:
# restore its code from git history first. History: CHANGE_NOTES.md.
TIMEFRAME_TABLE = (
    # 15m (user, 2026-12-22, asked by name; chart only, "no signals"): built
    # each hourly run from the 5m download in 15-minute bars
    # (chart_feed.build_15m). Between runs the app adds the finished bars
    # itself from the cron Worker's /bars (app.js reelFillLiveBars).
    {'code': '15m', 'prefix': '', 'label': '15m', 'name': '15-min', 'bar': '15-minute bars', 'bar_short': '25-bar',
     'signals': False, 'intraday': True, 'chart': 'run', 'builder': 'build_15m', 'enabled': True},
    # 1H HIDDEN (user, 2026-12-12: "hide 1h on the app ... the signals move to
    # 2h"; asked, "Keep hidden"): its h1_ signal columns and its chart are
    # still computed every run, so bringing it back is this one switch.
    {'code': '1H', 'prefix': 'h1_', 'label': '1H', 'name': 'Hourly', 'bar': 'hourly bars', 'bar_short': '25-bar',
     'signals': True, 'intraday': True, 'chart': 'run', 'builder': 'build_1h', 'enabled': True, 'hidden': True},
    # 2H (user, 2026-12-11: chart only, "Drop-down under 1H"; signals
    # 2026-12-12 to 2026-12-16, then moved to 3H; asked, "Keep 2H as chart"):
    # built each hourly run from the 1H feed in bars counted from each
    # session's open (chart_feed.build_2h). No signals: its h2_ columns,
    # h2_fires.json and main._compute_2h_state are gone. HIDDEN (user,
    # 2026-12-16: "hide the 2-hour ... but don't delete it"): its chart is
    # still built every run, so bringing it back is this one switch.
    {'code': '2H', 'prefix': '', 'label': '2H', 'name': '2-hour', 'bar': '2-hour bars', 'bar_short': '25-bar',
     'signals': False, 'intraday': True, 'chart': 'run', 'builder': 'build_2h', 'enabled': True, 'hours': 2,
     'hidden': True},
    # 3H (user, 2026-12-16: "at a 3-hour time frame", chart only; the same day
    # "give the privileges of 2h to 3h signals and all"; asked, "Move to 3H"):
    # built each hourly run from the 1H feed in 3-hour bars counted from each
    # session's open (chart_feed.build_3h, main.py _compute_3h_state). The
    # app's intraday signal timeframe (SIGNAL_TF_INTRADAY).
    {'code': '3H', 'prefix': 'h3_', 'label': '3H', 'name': '3-hour', 'bar': '3-hour bars', 'bar_short': '25-bar',
     'signals': True, 'intraday': True, 'chart': 'run', 'builder': 'build_3h', 'enabled': True, 'hours': 3},
    {'code': 'D', 'prefix': '', 'label': 'Daily', 'name': 'Daily', 'bar': 'days', 'bar_short': '25-day',
     'signals': True, 'intraday': False, 'chart': 'run', 'builder': 'build_daily', 'enabled': True},
    {'code': 'M', 'prefix': '', 'label': 'Monthly', 'name': 'Monthly', 'bar': 'months', 'bar_short': '25-month',
     'signals': False, 'intraday': False, 'chart': 'htf', 'builder': 'build_monthly', 'enabled': True},
    # Yearly (user, 2026-11-23): candles only, no MA lines. Built with Monthly
    # by tools/publish_htf.py.
    {'code': 'Y', 'prefix': '', 'label': 'Yearly', 'name': 'Yearly', 'bar': 'years', 'bar_short': '25-year',
     'signals': False, 'intraday': False, 'chart': 'htf', 'builder': 'build_yearly', 'enabled': True},
)
def derive_timeframes(table=TIMEFRAME_TABLE) -> dict:
    """Everything the code reads, derived from the table. A function of the
    table so tests can check that switching a row off really removes it."""
    enabled = tuple(t for t in table if t['enabled'])
    # Daily is the base every other view falls back to (the app, the ledger,
    # the Market tab); it cannot be switched off.
    if not any(t['code'] == 'D' for t in enabled):
        raise ValueError('config.TIMEFRAME_TABLE: Daily must stay enabled')
    return {
        'enabled': enabled,
        # Signal timeframes the run computes: (code, prefix), fast to slow.
        'signal': tuple((t['code'], t['prefix']) for t in enabled if t['signals']),
        # ...and those the app shows (alerts, setups, trend reads): not hidden.
        'shown_signal': tuple(t['code'] for t in enabled if t['signals'] and not t.get('hidden')),
        # Charts built by the hourly run / by tools/publish_htf.py: code -> builder.
        'run_charts': {t['code']: t['builder'] for t in enabled if t['chart'] == 'run'},
        'htf_charts': {t['code']: t['builder'] for t in enabled if t['chart'] == 'htf'},
        # The app's timeframe list, injected into index.html as window.SP_TIMEFRAMES
        # by publish.build_ui and server.py (the __SP_TIMEFRAMES__ token).
        'app': [{'code': t['code'], 'prefix': t['prefix'], 'label': t['label'],
                 'name': t.get('name', t['label']), 'bar': t['bar'],
                 'barShort': t['bar_short'], 'signals': t['signals'], 'intraday': t['intraday'],
                 **({} if t['signals'] else {'chartOnly': True})} for t in enabled if not t.get('hidden')],
    }


_TF = derive_timeframes()
ENABLED_TIMEFRAMES = _TF['enabled']
# Every consumer that loops over signal timeframes (column emission, context
# modifiers, the ledger, the backtest) reads TIMEFRAMES rather than restating it.
TIMEFRAMES = _TF['signal']
# The signal timeframes the app shows, fast to slow (3H and D since 2026-12-16;
# 2H and D from 2026-12-12).
SHOWN_SIGNAL_TFS = _TF['shown_signal']
# The app's intraday signal timeframe: its alerts, setups, entries and trend
# read (3H since 2026-12-16; 2H from 2026-12-12; 1H before). Every module that meant "the hourly
# signal chart" reads this, not a literal.
SIGNAL_TF_INTRADAY = next(t['code'] for t in ENABLED_TIMEFRAMES
                          if t['code'] in SHOWN_SIGNAL_TFS and t['intraday'])
# Its bar length in hours (a bar is final this long after its start).
SIGNAL_TF_HOURS = next(t.get('hours', 1) for t in ENABLED_TIMEFRAMES if t['code'] == SIGNAL_TF_INTRADAY)
RUN_CHART_BUILDERS = _TF['run_charts']
HTF_CHART_BUILDERS = _TF['htf_charts']


def app_timeframes() -> list[dict]:
    return _TF['app']


TF_PREFIXES = tuple(p for _, p in TIMEFRAMES)
TF_CODE_BY_PREFIX = {p: c for c, p in TIMEFRAMES}


# Columns that only mean something on Daily. On an intraday prefix they were
# blank on every row (confidence context, watch and turning-point flags: the
# context rules are Daily-only) or computed and read by nothing (ribbon slope,
# rollover): 2026-11-16 audit, shape_audit "dead"/"orphan column".
# Daily keeps them: CONTEXT_RULES reads rollover_stage.
_DAILY_ONLY_COLUMNS = {
    'confidence_context', 'watch_flag', 'potential_turning_point_flag',
    'ribbon_slope_pct', 'rollover_score', 'rollover_max', 'rollover_dir', 'rollover_stage',
}


# Helper: per-timeframe signal/indicator columns
def _tf_signal_columns(prefix, ma_periods=None):
    """Return signal-related column names for a timeframe prefix."""
    if ma_periods is None:
        ma_periods = MA_PERIODS
    p = prefix
    cols = _all_tf_signal_columns(p, ma_periods)
    if p in INTRADAY_PREFIXES:
        cols = [c for c in cols if c[len(p):] not in _DAILY_ONLY_COLUMNS]
    return cols


def _all_tf_signal_columns(p, ma_periods):
    return [
        f'{p}date', *([f'{p}datetime'] if p in INTRADAY_PREFIXES else []),
        f'{p}open', f'{p}high', f'{p}low', f'{p}close', f'{p}volume',
        f'{p}volume_average', f'{p}volume_spike_flag', f'{p}pvo', f'{p}pvo_signal',
        *[f'{p}ma_{per}' for per in ma_periods],
        f'{p}trend_direction', f'{p}established_trend', f'{p}trend_run_days',
        f'{p}confirmation_status',
        f'{p}primary_signal',
        f'{p}signal_confidence',
        f'{p}last_signal_type', f'{p}last_signal_date', f'{p}last_signal_days_ago', f'{p}last_signal_price',
        f'{p}confidence_context',
        f'{p}watch_flag', f'{p}potential_turning_point_flag',
        f'{p}ribbon_spread', f'{p}ribbon_compression', f'{p}ribbon_slope_pct', f'{p}ma_order_score', f'{p}roc', f'{p}rsi',
        f'{p}rollover_score', f'{p}rollover_max', f'{p}rollover_dir', f'{p}rollover_stage',
        # MA stack — where the 50, 250 and 500 sit relative to each other.
        # DISPLAY ONLY: measured 2026-09-03 over 40,476 cross events, the
        # 50x250 cross has no edge as an entry (47-53% win, below buy-and-hold
        # on every timeframe) and none as an exit either (a control that simply
        # held longer with no cross matched it). These four fields feed a card
        # strip and a filter; nothing in signals.py reads them.
        f'{p}stack_state', f'{p}stack_pair', f'{p}stack_gap_pct', f'{p}stack_flip_bars',
        # ATR(14) as % of close (main._atr_pct) — the card's "worth the cost?" line.
        f'{p}atr_pct',
    ]

# ---------------------------------------------------------------------------
# Context confidence modifiers — edge-audit phase 3a (2026-07-15)
# ---------------------------------------------------------------------------
# Each rule nudges signal_confidence one tier (high > standard > low) when its
# condition holds at fire. Deltas stack; the result is clamped at the ends.
# Provenance = measured edge in R vs the signal's blind baseline + trade count n
# from the 120k-trade context backtest (edge_audit.py / EDGE_AUDIT_PHASE3.md).
# R1 (4H counter-to-daily-trend) was REJECTED in 3a: after the look-ahead fix its
# edge attenuated (B2 -0.061 robust, B3/B4 directional) below the ship bar.
CONTEXT_RULES = [
    # R2a  D B1 overbought entry — edge -0.099 R, n=1862, robust
    {'id': 'R2a', 'tf': 'D', 'signals': ('B1',), 'field': 'rsi',
     'op': 'ge', 'value': 70, 'delta': -1, 'reason': 'RSI 70+'},
    # R2b (D B1 `ma_order_score <= 5`, -1) REMOVED 2026-12-14: measured on the
    # 20-MA ribbon (19 pairs). On the 3-MA ribbon the score is 0-2, so the test
    # always hit and marked every Daily B1 down. Re-measure on 50/250/500 before
    # adding any replacement. CHANGE_NOTES 2026-12-14.
    # R3a  D B2 chasing strength — edge -0.059 R, n=5826, robust
    {'id': 'R3a', 'tf': 'D', 'signals': ('B2',), 'field': 'roc',
     'op': 'ge', 'value': 3, 'delta': -1, 'reason': 'chasing (ROC 3%+)'},
    # R3b  D B2 buying into weakness — edge +0.082 R, n=829, robust
    {'id': 'R3b', 'tf': 'D', 'signals': ('B2',), 'field': 'roc',
     'op': 'le', 'value': -3, 'delta': 1, 'reason': 'buying weakness (ROC -3%+)'},
    # R4   D S3/S4 topping structure present — edge S3 +0.114 (n713), S4 +0.136 (n1240), robust
    {'id': 'R4', 'tf': 'D', 'signals': ('S3', 'S4'), 'field': 'rollover_stage',
     'op': 'eq', 'value': 2, 'delta': 1, 'reason': 'rollover stage 2'},
]

CONF_TIER_ORDER = ['low', 'standard', 'high']

# Column order for output
OUTPUT_COLUMNS = [
    'instrument_name', 'group', 'sector', 'industry', 'asset_class', 'signal_rule_version',
    # ── Daily (full signals + indicators — unprefixed, same engine as 4H) ──
    *_tf_signal_columns(''),
    # ── 1H (B1/S1 only, see TIMEFRAMES; hidden in the app since 2026-12-12).
    # m30_ and h4_ went 2026-11-11. ──
    *_tf_signal_columns('h1_'),
    # ── 3H (B1/S1 only, the app's intraday signals since 2026-12-16; 2H's
    # h2_ columns, 2026-12-12 to 2026-12-16, went with it) ──
    *_tf_signal_columns('h3_'),
    'pct_1d', 'pct_1w', 'pct_1m', 'pct_1y',
    'neutral_oscillation', 'ma_fast_cross_count', 'new_trend_flag',
    'key_level_price', 'key_level_type', 'key_level_date',
    'key_level_touch_count', 'key_level_touched_today', 'key_levels_all',
]

# ---------------------------------------------------------------------------
# 10-day expected-move band — the Market tab (2026-09-27)
# ---------------------------------------------------------------------------
# log|ln(C[t+10]/C[t])| = a + b·log rv20 + c·log rv250 + d·atr_rank, where rv
# = std of daily log returns (20 / 250 days) and atr_rank = ATR14's percentile
# against its own last 252 values (0..1). Fitted by research/expected_move_fit.py
# on 793 daily caches before 2022 (381k samples); BAND_K scale the fitted size
# so 50% / 80% of 10-day moves fall inside. Tested on 2022-2026 (191k samples,
# never seen by the fit): 47.8% / 77.5% inside, 76-79% in every ATR-rank
# quintile (a plain sqrt(10)·rv20 band drifts 73% -> 87% and is 7% wider).
# It predicts SIZE, not direction.
EXPECTED_MOVE_BETA = (-0.1429, 0.2915, 0.5955, 0.1930)
EXPECTED_MOVE_K    = {'50': 1.259, '80': 2.485}
EXPECTED_MOVE_TEST_COVERAGE = {'50': 47.8, '80': 77.5}


# ---------------------------------------------------------------------------
# Big-fund moves (SEC 13F) on the Monthly chart — webapp/holdings_feed.py
# ---------------------------------------------------------------------------
# User, 2026-11-22: "Propose the fund list with your rules", red and green
# markers on the Monthly chart, tap one for the details, and a switch to show
# or hide them.
#
# THE RULES a fund has to meet to be on this list:
#   1. Discretionary and founder-led: one named person's decisions, and that
#      person (or a co-founder) still runs it. Excludes quant funds
#      (Renaissance), macro books whose 13F is mostly ETFs (Bridgewater),
#      multi-manager platforms whose 13F is hundreds of pod trades (Point72,
#      Millennium, Citadel) and index houses (Vanguard, BlackRock).
#   2. At least 10 years of 13F filings, so there is a record to read.
#   3. A US equity book of at least $1bn on its latest 13F.
#   4. Concentrated: its ten largest holdings are at least half the book, so a
#      change is a decision and not rebalancing noise.
#   5. Still filing (Scion stopped after Q3 2025, Greenlight's old ID after
#      Q4 2023: the ID list follows a fund when its filer changes).
# tools/holdings_report.py prints every fund's numbers against rules 2-4.
#
# `ciks`: every SEC filer ID the fund's 13F has been filed under. When two file
# for the same quarter, the larger book is used.
SMART_MONEY_FUNDS = [
    {'id': 'brk',  'name': 'Berkshire Hathaway',     'who': 'Warren Buffett (chair) · Greg Abel (CEO)', 'ciks': [1067983]},
    {'id': 'duq',  'name': 'Duquesne Family Office', 'who': 'Stanley Druckenmiller', 'ciks': [1536411]},
    {'id': 'psq',  'name': 'Pershing Square',        'who': 'Bill Ackman',           'ciks': [1336528, 2026053]},
    {'id': 'app',  'name': 'Appaloosa',              'who': 'David Tepper',          'ciks': [1656456]},
    {'id': 'bau',  'name': 'Baupost Group',          'who': 'Seth Klarman',          'ciks': [1061768]},
    {'id': 'tpt',  'name': 'Third Point',            'who': 'Dan Loeb',              'ciks': [1040273]},
    {'id': 'tgr',  'name': 'Tiger Global',           'who': 'Chase Coleman',         'ciks': [1167483]},
    {'id': 'coa',  'name': 'Coatue',                 'who': 'Philippe Laffont',      'ciks': [1135730]},
    {'id': 'vik',  'name': 'Viking Global',          'who': 'Andreas Halvorsen',     'ciks': [1103804]},
    {'id': 'ell',  'name': 'Elliott',                'who': 'Paul Singer',           'ciks': [1791786]},
    {'id': 'icn',  'name': 'Icahn',                  'who': 'Carl Icahn',            'ciks': [921669]},
    {'id': 'grn',  'name': 'Greenlight Capital',     'who': 'David Einhorn',         'ciks': [1079114, 1489933]},
    {'id': 'him',  'name': 'Himalaya Capital',       'who': 'Li Lu',                 'ciks': [1709323]},
    {'id': 'alt',  'name': 'Altimeter',              'who': 'Brad Gerstner',         'ciks': [1541617]},
    {'id': 'fsm',  'name': 'Fundsmith',              'who': 'Terry Smith',           'ciks': [1569205]},
    {'id': 'trn',  'name': 'Trian',                  'who': 'Nelson Peltz',          'ciks': [1345471]},
]
# 13F information tables are XML from Q2 2013; the text ones before it are not read.
SMART_MONEY_SINCE = '2013-06-30'
# A move is shown when the stock was at least this % of the fund's 13F book in
# either quarter, and the share count changed by at least SMART_MONEY_MIN_CHANGE
# % (after splits), or the position is new or gone.
SMART_MONEY_MIN_WEIGHT = 0.5
SMART_MONEY_MIN_CHANGE = 25
# Index charts: one marker per quarter, the net of the moves in the stocks your
# list files under that index. `groups` = Instruments.txt Index/Group column,
# `industry` = a regex on the Industry column.
SMART_MONEY_INDEX_ROLLUPS = {
    'US100': {'groups': ['US100', 'US30/US100']},
    'US30':  {'groups': ['US30', 'US30/US100']},
    'US500': {'groups': ['US500', 'US100', 'US30', 'US30/US100', 'NYSE']},
    'SOX':   {'industry': r'Semiconductor'},
}

# ── Index membership (the chart header's index tags) ─────────────────────────
# User, 2026-12-19: show which index a stock is part of, under its sector and
# industry. The Index/Group column cannot say it: a stock has one group, and
# groups mix indices with themes (JBL is 'AI Infra' though it is in the
# S&P 500; NVDA is 'US30/US100' and in the S&P 500 too). So membership comes
# from published constituent lists, by Yahoo ticker, rebuilt with every
# Monthly run (tools/publish_htf.py -> indices.json; webapp/index_feed.py).
# The source updates its lists on the 1st of each month.
INDEX_MEMBERS_URL = 'https://raw.githubusercontent.com/yfiua/index-constituents/main/docs/constituents-{code}.json'
# Shown in this order. code -> label.
INDEX_MEMBER_SOURCES = {
    'sp500':     'S&P 500',
    'nasdaq100': 'Nasdaq 100',
    'dowjones':  'Dow 30',
    'dax':       'DAX',
    'ftse100':   'FTSE 100',
    'ftsemib':   'FTSE MIB',
}
# Below this many members a fetched list is broken (a blank page, an error
# body that parsed): the build stops rather than publish missing tags.
INDEX_MEMBERS_MIN = {'sp500': 450, 'nasdaq100': 90, 'dowjones': 28, 'dax': 35,
                     'ftse100': 90, 'ftsemib': 35}
# Indices with no published list: the group they are filed under in
# Instruments.txt names the index. Taken from the list as it was built, so not
# refreshed when the index itself changes. JSE and Japan are left out: those
# groups are exchanges, not an index.
INDEX_GROUP_LABELS = {
    'FRA40':   'CAC 40',
    'SPAIN35': 'IBEX 35',
    'CAN60':   'TSX 60',
    'ASX200':  'ASX 200',
    'SMI20':   'SMI',
    'AEX':     'AEX',
    'OMX30':   'OMX 30',
    'OMXC25':  'OMXC 25',
    'OBX':     'OBX',
}
