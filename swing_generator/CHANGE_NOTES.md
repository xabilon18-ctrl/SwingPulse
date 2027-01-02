# SwingPulse — Change Notes

History moved verbatim out of `CLAUDE.md` on 2026-10-21, so `CLAUDE.md` holds only
what is true now. Each entry describes the code AT THE TIME it was written:
versions, counts and file locations may have moved since. Check the code
before relying on one. Add new entries at the top of the first section.

## Dated notes (newest first)

- **2027-01-02: overlay MA story 3, the dollar index** (`research/OVERLAY_MA_STORIES.md`): the repeated crossings of
  W500 in 2025 and 2026, then W50, W250 and M50. The 29 January 2026 date moved there from Bitcoin (user's correction).
  Nothing in the app changed.

- **2027-01-01: JSE shares in rand** (user: "I need to see the rands. I don't need to see what the JSE shows them by";
  app v855). Their prices come in cents and STAY in cents in the data, saved drawings, positions and the alert check, so
  nothing saved moved; only what is shown or typed is / 100: `inCents(name)` (the JSE group; SA40 is an index in points),
  `listPrice` / `showPrice` / `axisPrice`, `fmtRand` in format.js. Any new place that prints or reads a price must use
  them. Typed boxes (Entry, Target, Stop, add-ons, channel width) take rand and save cents. A Position on a JSE share
  now gives its result in rand (it had none). Price sort uses the rand number. Ladder notifications: the sync Worker
  marks a `.JO` alert `cents`, sw.js shows rand. Test: tests/rand_checks.cjs.

- **2027-01-01: Price: low to high and Price: high to low in the Watchlist's Sort** (user: "sort my instruments by price
  ... from smallest price to the highest price ... or vice versa"; app v854). By the number on the row, as it is quoted:
  no currency is converted (JSE shares: rand, see above). Inside each division, or the whole list
  with Divisions off, like the other sorts; no price goes last both ways. Charts opened from the list step in that order.

- **2027-01-01: one chart header height on the phone, no TOTAL line, and a hidden trade opens from its line** (app v853,
  style v558).
  - The header is 130px on every instrument (user: "it should be the same on all instruments"). It was about 21px shorter
    where there are no index tags; that line now keeps its place. There it says what the instrument
    is, by its group: "Forex pair", "Commodity market", "JSE", "AI chips" ... and "US currency index" for USDX (user:
    "fill in the space ... use whatever you see fit"; `ALONE_LABELS`).
  - The TOTAL line under the header is gone, on every screen (user: "it looks like clutter", then, shown inside the header,
    "is really not needed"). The Position tab has the size and the result.
  - Positions hidden: a tap on a trade's green or red line brings them back, open on its settings (user: "I just need to
    click the green or the red line"). The "1 position hidden · Show"
    button under the header is gone; a trade placed without that line gets one across the chart at its entry.

- **2027-01-01: the channel widths pop up when a channel is tapped** (user: "why is that thing so big? ... it's just taking
  space there ... let it pop up when I tap the channel"; app v852, style v557). Same place, top right, smaller: "Width 21.00"
  for the tapped channel, then "Previous 16.00" (or "Current" when the older one is tapped). Gone with a tap beside it or
  on Done. They follow the channel while it is dragged. A tap on the number opens a box to type a width, or to take the
  other channel's in one tap ("give me an option to tap on it and then type"; aim: "get the trends to be the same size"):
  the edge price rests on stays, the other moves (`channelSetWidth`). A locked channel keeps its width.
  Two ways to match (user, USDX, 21.46 against 21.40: "visually it looks bigger"): **Same points**, and **Same look**, as far
  across on the screen at the zoom of that moment; a steep channel looks thinner than a flat one of the same height. The line in the drawing toolbar was shown to the user and turned
  down: it is folded while they adjust channels.

- **2027-01-01: a Capital.com 2m chart opens at once the second time** (user: "Once it's loaded, right? When I open the
  chart again, the chart should just be there"; app v851). Four days of US100, gold, DAX and the other 29 take 4 to 6
  seconds, and were loaded again after every hourly data run and every time the app was closed.
  - The bars stay on the device (Cache Storage `sp-2m-bars`, the last 12 charts). Kept the same SAST day, within six
    hours: drawn at once, the live poll adds the new bars. Older: only the bars since are asked for and joined.
  - Kept bars that do not meet the new ones, or are on another level, are loaded afresh (`live-prices.js joinRows`).
  - The first opening draws the recent days from the first answer (1 to 2 seconds); the older ones are then asked for and
    come in under the same view (`capitalOlder`, `reelAddOlder`; user: "when I scroll back ... they should just load").
  - Crypto, shares and currencies load in under a second and keep nothing.

- **2027-01-01: the channel widths are in the clear, and the chart's glossy glass is back** (user: "It's covered by
  that drawing tool", "the position of it, it is really not that clear"; "whatever happened to my the glow on my footer
  in my header? ... The glossy glass look"; app v850, style v556).
  - Widths: two larger lines top right, under the "position hidden" button ("Channel width 26.33 so far", "Previous 51.02 · now 52% of
    it"), on every screen. They were one 10px line at the foot, where the drawing toolbar opens on a phone. Not top left:
    the ladder's percentages and the overlay MAs' names are there (user's US100 2m screenshot).
  - Phone chart header and footer: the liquid glass of 2026-11-27 again (corner shine, streak, bright rim), which the
    restyle of 2026-12-25 had turned into plain white glass. The layout of 2026-12-25 stays. Laptop and iPad keep the clear
    header and footer asked for on 2026-12-26.

- **2027-01-01: every 2m chart holds four days** (user, on BTCUSD: "I can see yesterday and today, but I can't see
  the day before"; then "Not just for crypto, I think for all instruments", "it drops the last one", "Let's do it 4
  days for everything"; app v849, cron Worker). It was whatever each source's first answer held: 30 hours on
  Coinbase, 50 on Binance, about three trading days on Capital.com, four to eight elsewhere.
  - The newest day and the three trading days before it, SAST days as the day grid draws them; when a new day
    begins the oldest goes (on the next hourly reload of an open chart). `live-prices.js daysStart`.
  - 500 bars more are fetched and not shown, so MA500 runs across all four days.
  - Coinbase: about 23 requests instead of 6, ten at a time. Capital.com: a second or third four-day answer
    when a weekend or holiday is inside (`capitalRows`, the Worker's `/hist` takes `to`).
  - The opening view stays the last eight hours, and only the chart on screen is loaded. 2m alerts ask for what they did.
  - A share that hardly trades keeps at least 240 bars. If an exchange refuses and the relay answers, crypto has its
    old shorter span.

- **2027-01-01: the Yearly check works in any year** (test only). `yearly_chart_checks.cjs` expected 2026 as the year
  in progress, so from 02:00 SAST on 1 January every release stopped there. It now reads the years from the fixture, and
  adds this year's candle on the days the fixture has none. The app was right.

- **2027-01-01: overlay MA stories saved, to be continued** (user: "save up this data somehow but have a note to say
  we still have to continue with the story"). `research/OVERLAY_MA_STORIES.md` holds the US100 and Bitcoin stories,
  the WB2 / WB3 / MB2 names, the open questions and what comes next (more Daily stories, then 3H and smaller). First
  test, 792 instruments: WB2 did no better than any other day in a weekly uptrend (`research/overlay_ma_study.py`,
  `overlay_ma_results.txt`). Nothing in the app changed.

- **2026-12-31: MA50, MA250 and MA500 in one grey** (user: black was "too much", red on a downtrend "not that
  visible", "just a gentle gray. For up and down"; picked from pictures; app v848, style v555). #6f747d on the
  light theme, on the dark one the light grey a rising MA already had (`--reel-ma`). Still dotted. An MA's turn no
  longer shows as a colour change. Overlay MAs and the shade keep their colours.

- **2026-12-31: Alerts on 15m and 2m; B5 on Daily only** (user: "it should be 2 minutes and 15 minutes",
  "give me B3 and B4 on 3 hour. And also give me that on 15 and 2 minutes", "B5 only applies to the daily
  charts", then "just do all signals, man"; app v848, style v555). The Alerts switch is 2m, 15m, 3H, Daily; on a laptop the left box has
  2m, 15m, 3H and the right one stays Daily.
  - Both list B1 to B4 and S1 to S4 by the 3H rules (B1/S1 known 16 candles after the cross). In Alerts only: the charts carry no labels.
  - 15m: every instrument, last 3 days, from the hourly run (`alerts_15m.json`, `minute_events`).
  - 2m: the first 100 instruments on the user's lists, last 24 hours, worked out in the app from /hist while
    Alerts shows 2m (`mnLoad`, `modules/minute-signals.js`, held equal to Python by
    `tests/minute_signals_test.py`). New bars every two minutes. Nothing runs with Alerts closed.
  - Measured on 19 instruments' 2m bars, 4 to 10 sessions: 70 to 81 signals a day on a currency
    pair, 6 to 14 on a share; an hour later price had gone the signal's way 49.5% of the time, before spread.
  - "B1 · S1" and "B3 · B4" quick filters on every timeframe. 3H's own list is unchanged (B1 to B4).
  - B5/S5 and the coming B5 are gone from the 3H chart (`frame_context`).

- **2026-12-31: drawings saved on 1m deleted** (user: "they must go. Everything 1 minute must go"; app v847).
  As with 6H and 3D: from the device, the sync store and any backup restored later (`DELETED_DRAW_TFS`, app.js
  and saved-work-store.js). A channel also shown on 2m or another chart stays there. No undo.
- **2026-12-31: Apply channels follows price on the minute charts** (user, on US100 15m, with a picture of
  what it drew and one of what it should have drawn: "It doesn't give direction"). On 2m and 15m the
  trend-side edge now runs from the turning point along the lows of a rise or the highs of a fall instead
  of parallel to MA500, which is flat there when a trend ends; a cross that gets less than a fifth as far
  from MA500 as the trend before it is part of that trend (`majorTrends`). On that US100 chart the edges
  are within about 65 points of the user's own. Daily and 3H are unchanged.
- **2026-12-31: 1m deleted, code and all** (user: "Delete 1 minute time frame", "This includes the code
  and anything that has to do with 1 minute", "But leave the 2 minutes"; app v846). The minute charts
  are 2m and 15m. A device left on 1m opens on 2m (`MIN_NEAR`). One thing named 1m is left because 2m
  needs it: no exchange nor Capital.com has 2m bars, so theirs are joined from one-minute ones. The
  Worker's `/hist` refuses `i=1m`. Drawings saved on 1m are not shown and not deleted.
- **2026-12-31: names pinned for GILD, XBI, IBB and SANOFI** (`publish.build_names` OVERRIDES). They
  showed their industry as their name, so "gilead" found nothing.

- **2026-12-31: Movers split into up and down; the Market ranking lists steady climbs that are still
  climbing** (user: "one for up, another one for down, so it shouldn't be mixed"; on Bunzl, Target and
  Sirius XM: "fix this ranking thing. This is not how it's supposed to work"; app v845).
  - Movers: six each way, biggest first, from the previous day's close.
  - Ranking (`rotation.compute_leaders`): slope of a year of log closes x R squared / volatility, only
    markets within 10% of their year high, above the 200-day average and up over 3 months. The old rule
    (12-month-minus-last-month / volatility) looked at neither the path nor now: Dell 4th at 39% below
    its high. The new one drops MPC, PSX, DELL, TGT, MRNA; BNZL stays (R squared 0.90, 2% below its high).
  - **It tests weaker than the old rule.** 2014-2026, 907 markets, every 20 trading days, top 20, two
    per sector, against the average market before costs: old +1.03 points (2014-21) and +0.75
    (2022-26); new +0.40 and +0.33, behind in 2018 and 2021-23. The filters cost it, not the
    steadiness (steady without them +0.73 / +0.45). It is a list to look at, not a strategy.
  - `rotation_paper.json` starts afresh for the new rule (`rule_id`); the old record is kept whole under
    `retired` and its result stays on the card.

- **2026-12-31: sector paths: dotted, tappable, dated** (user: "instead of a solid line, a dotted
  line"; "when I tap on one line, it must highlight that line, and the other ones must fade"; "an
  option to search in between them"; "where they turn ... tap, and it pops up a date"; app v844,
  style v554). Market > Sectors > Show paths. ○ is eight weeks ago, ● is now: paths starting in Leading
  read as if they ended there. A tap on a line, a name or a chip picks a sector (‹ › step through
  them), fades the rest, adds arrows and says when it changed corner; a tap on a weekly point gives its
  Friday. Weeks past the map's scale (Crypto) are drawn on its edge, and the text says how many.
  Dates are counted back from `wheel.week`, one point a week. `tests/sector_paths_checks.cjs`.

- **2026-12-31: Gilead and the biotech funds XBI and IBB added** (user: "Yes, add Gilead, XBI and
  IBB"; 997 -> 1000, app v843). #1019 GILD (US100), #1020 XBI and #1021 IBB, in a new group
  `US ETF`: neither is a member of an index. They are scored as shares, in dollars, under Healthcare /
  Biotechnology, so "biotech" lists ten. Typing "ETF"
  lists the ten ETFs only (`isEtf`; the letters also found Netflix), "biotech etf" the two of them.

- **2026-12-31: search knows everyday words for an industry** (user: "when I say pharmaceuticals
  ... when I type a word like a sector, it shows me what I want"; app v842). `SEARCH_WORDS` in
  app.js: about 150 words onto Yahoo's labels (pharmaceuticals = Drug Manufacturers, hotels =
  Lodging, energy = oil, gas, coal, energy futures and power). The whole word lists
  those rows only; from five letters on they are added to the ordinary matches. "stocks",
  "shares", "sector" after a word are ignored. A sector or industry now matches where a
  word begins, so "tech", and the Tech filter, no longer hold biotech stocks. Biotech and pharma stay apart.

- **2026-12-31: Amgen and Biogen are Biotechnology** (user: "include these two on the biotech
  list"). Yahoo files both as "Drug Manufacturers - General"; the label is in `Instruments.txt`
  and in `yahoo_industries.OWN_LABELS`, so the next Yahoo refresh keeps it. Sector unchanged.

- **2026-12-31: overlay MAs stay when a chart is scrolled back to its first bar** (user, 1m:
  "the overlay disappears"; app v841). Daily, Weekly and Monthly values that closed before the
  chart's first bar were placed only while the first bar was off the screen; past it all of them
  went at once (AAPL 1m: 9 lines to 0). The lines now start on the first bar. How far back 1m
  goes: what the source has, 3,000 bars at most, less the 500 that warm MA500.

- **2026-12-31: live prices from Capital.com** (the second half of the entry below; app v840,
  freshness v12, live-prices v8). The cron Worker's /live, /bars and /hist answer
  `CAPITAL:<epic>`: one login an instance, all prices in one request kept 10 seconds,
  requests 120 ms apart (429 when six pages of two charts went at once), only
  the epics of `config.CAPITAL_SOURCE`, only GETs after the login. Prices are stamped in
  the account's own time zone (`timezoneOffset` of the login). quotes.json names it in `y`
  only with CAPITAL_LIVE=1, which the workflow PR sets along with the Worker's
  secrets; the cash index stays as `yc`. It covers the EU and Asian indices, CHINA50 and SING25
  too, and gives all of them 1m and 2m charts (four days). Tried against the real feed: 32 of 32.

- **2026-12-31: US indices, Nikkei, metals, energy, grains and cotton from Capital.com**
  (user: "Let's switch to capital", after Yahoo sent no 5m bars for 20 futures from 17:15
  SAST on 30 Dec). `config.CAPITAL_SOURCE` takes 20 more: the 15m to 3H charts, their
  signals and the hourly price. Daily stays Yahoo; COCOA, COFFEE and SUGAR (never
  stopped) too. The indices and gold are on the cash / spot level, so they lose their
  level reference (`data_fetcher.level_ref`); energy, grains and cotton are brought
  onto their Daily's contract month as before. Cotton is in dollars there
  (`CAPITAL_SCALE`). First download 155 days of 5m, not 60. Rehearsed on real data:
  closes within about 0.8% of the old charts' at the median over 60 days, on all 20.
  Requests now overlap, 0.15 s apart: 20 markets' first download took 199 s, not 17+
  minutes. Until the live Worker has the login these commodities' prices move with each hourly
  run (gold with its token, the indices with their cash index in its hours).

- **2026-12-31: "Delayed 10h" in words** (user: "Yes", after Yahoo stopped sending
  bars for 20 futures on 30 Dec and nothing said so; app v839, style v553,
  freshness v11). When the market has been open for the whole wait and no price has
  come, the Watchlist row and the chart header say "Delayed 10h" in amber; a
  share says "No price 2h", as it may just not have traded. Before, a dead future
  had the same dot as its normal ten-minute delay, and a chart said nothing. The wait
  (`freshness.lateAfter`): 60 min; shares, grains and softs 120; prices from the
  hourly run, or for a row off the screen, 150; oats 360. Shares in the Crypto class
  (COIN, MSTR) keep share hours. Futures now have hours (`FUTURES`), so at the weekend and
  in the daily break they read "Opens ..." and not "No recent quote". Not said on New
  Year, Good Friday, Christmas or New York's holidays, or where the hours are not
  known (Tokyo, Stockholm, Oslo, Copenhagen, Seoul, US rates, VIX, USDX). GOLD follows
  its token while its future is dead, so it is not marked, though its bars stop.

- **2026-12-31: 5m and 10m off, 1m and 2m back** (user: "delete the 5 minute and the
  10 minute time frame and bring back 1 minute and 2 minutes"; app v838). The
  reverse of 2026-12-30: `enabled` in `config.TIMEFRAME_TABLE`, code and drawings
  kept. A device left on 5m opens on 2m, on 10m on 15m. Yearly ladders go back on
  1m and 2m once (new `sp-ladder-yearly-*-2026-12-31` keys: adding 10m had taken
  them off). The 18 currency indices, 5m and 10m only until now, are built on 1m
  and 2m from their pairs' own 1m and 2m bars (about 4 and 8 days); a pair that did not
  print keeps its last bar for half an hour, as on 5m.

- **2026-12-30: a future's daily % is measured on one contract** (user: "fix it",
  on BRENT's -4.25%; app v837). On the day a Daily moves to the next month the
  previous close was the old month's: BRENT read -4.35%, traded -1.94%; NGAS
  -11.30% against -1.09%. quotes.json `ps` is the previous close on today's
  contract: the 5m feed, already on it, at that session's settlement
  (`_settle_price`; 87.17 and 2.762 against the exchange's 87.18 and 2.766). The app's change, Top gainers / losers and
  the lock widget use it. `pc`, the charts and the line alerts are unchanged. The
  week, month, quarter and year moves still cross contracts.

- **2026-12-30: 10m Yearly ladder same as 15m** (user: "make the 10 minute ladder
  divisions the same as 15"; app v836): 24, on a currency 36, taken from 15m's own
  split so the two stay equal. It was 48 / 54 for a few hours. 5m stays 96 / 108.

- **2026-12-30: the chart jumps to the longest trend** (user: "jump to where the
  trend started ... show me where the trend started", "as long as it's not heavy";
  app v835, style v552). Only for a chart opened from the Watchlist sorted by
  Longest trend or Most trends, and the next ones along that list: Daily, the
  window on that trend, its start and end marked, its dates in the header, and
  Today back to the usual view. Nothing is saved and the chart timeframe kept.
  The Daily file already reaches the start of all 977 checked: no extra download.

- **2026-12-30: trend age, volume and daily range in the Watchlist's filter** (user
  said yes to the three; app v834). Trend > Daily trend age: the trend running now
  in trends.json, calendar days. A seventh tab, Moves: the last daily bar's volume
  against its 25-day average, and the usual daily range (atr_pct). Not
  `volume_spike_flag`: it only means above average. Rows without the number are
  left out of any choice but Any. All read what the app already loads.

- **2026-12-30: Longest trend and Most trends in the Watchlist's Sort** (user, on
  the Trends tab the Watchlist replaced on 2026-09-24: "it would tell me the number
  of trends, and then the longest"; app v833, style v551). Daily, from trends.json,
  already loaded, so nothing more is downloaded. Each row shows the count, the
  longest in calendar days and its start date. Divisions On / Off applies.

- **2026-12-30: 5m and 10m for the 18 currency indices** (user: "build 5m and 10m
  for the currency indices"; app v832). Nobody publishes them, so /hist refused
  CCY_*. The app fetches the seven or eight pairs' 5m bars and builds the index
  (`live-prices.js currencyParts` / `currencyRows`) as `currency_index.py` does, on
  the level in quotes.json `k` (`currency_index.level`). All the pairs or no
  chart. Checked on ten days of Yahoo bars: every shared bar equal on all 18.
  CHINA50 and SING25 still have none (Capital.com only).

- **2026-12-30: Watchlist divisions on / off under a sort** (user: "Not that I want
  those divisions gone. I need an option to switch them off and switch them on
  again"). Filters > Sort: with any sort but By group, "Divisions On / Off"
  (`wlUi.flat`, kept on the device, On by default). Off ranks the whole list as one
  run, folded divisions included; crypto is not moved up at weekends there.

- **2026-12-30: "Quarter" in Move over** (user: "Maybe add a quarter. Just leave
  the 6 months"). Top gainers / losers over 63 sessions, between 1M and 1Y:
  `pct_3m`, and live from a fourth reference in quotes.json `r` (app v831; last, so an app
  not yet refreshed still reads the first three by place).

- **2026-12-30: 10m Yearly ladder in 48, on a currency 54** (user, on the 10m
  chart only: 96 is too tight, currencies to match; app v830). Tiers `[12, 4]` and
  `[18, 3]`: every second 5m line. 5m stays 96 / 108.

- **2026-12-30: 1m and 2m off, 10m chart added** (user: "remove 1 minute. And 2
  minutes, and then add 10 minutes", held, then confirmed: "way too many charts
  to look at"; app v829, cron Worker). 1m and 2m are
  `enabled: False` in `config.TIMEFRAME_TABLE`: their code stays and what was drawn
  on them stays saved; a device left on one opens on 5m. 10m is chart only, as 5m:
  no source has 10m bars, so 5m bars (45 days; Coinbase and Binance about 6 and 10)
  are joined in pairs (`live-prices.js parseHist`). It starts on 5m's Yearly
  ladder (96, on a currency 108) and, once, on 5m's overlay switches
  (`ovTenMinuteOnce`). 10m left `publish.RETIRED_CHART_TFS`.

- **2026-12-30: 119 JSE shares under R100 added** (#900-1018; user: "anything below
  100 rands", then "Yes, yes, do that"). JSE 45 -> 164, total 997. Instruments.txt
  only. 154 candidates were checked on Yahoo: 114 have 500+ daily bars, hourly bars
  and trade on most days; CCD, GCT, OPA, SRI and CNP are recent listings, so MA500
  comes later. Left out as too thin or with bad prints: ACS AME BCF BRT CCC CHP CKS
  DNB EMH EUZ EXP GRSP ISB MHB MMP MTU NCS NTU OAO OAS PMV PPR QFH RHB RNG SDL SEB
  SLG SZK TEX TLM TMT TPC TRL VUN. Renamed for a clash: APH_ZA CAT_ZA SPG_ZA WBC_ZA.
  Sectors are Yahoo's, except GCT (none given) and SRI (given as Consulting).

- **2026-12-30: "JSE" searches as "South Africa" does** (user: "JSE or South
  Africa, everything that's South African ... should show up"; app v828): the rand
  pairs and the rand index too. Test: tests/search_topics_test.cjs.

- **2026-12-30: Yearly ladder on 5m in 96, on a currency 108** (was 36 on both;
  user: "Let's do 96 here as well", then "Okay" to 96 / 108; app v827). As 1m and
  2m, so every 3H line stays. Lines about 0.10% apart. Alerts unchanged. Test:
  short_chart_checks.cjs.

- **2026-12-30: "gold" and "South Africa" searches, and 1nvest Gold ETF** (app v826).
  User: "if I type South African shares or South Africa, everything that's South
  African linked, it must pop up ... if I search gold, anything that's linked to
  gold". `SEARCH_TOPICS` in app.js: gold = Yahoo industry 'Gold' plus `GOLD_ALSO`;
  South Africa = the JSE group, SA40, the rand pairs and the rand index. "gold" no
  longer finds Goldman Sachs or the NewGold platinum / palladium ETFs.
  ETFGLD.JO added (#899, JSE 45, total 878); the other JSE gold names were in
  already. Yahoo's ETFGLD bar for 2026-07-10 closes at 76,875, above its own high
  of 65,799 (a bad print, not repaired). Test: tests/search_topics_test.cjs.

- **2026-12-30: overlay on for 2m** (user: "Turn the overlays on for the 2 min
  too"; app v825). 2m takes 1m's Daily / Weekly / Monthly switches once
  (`ovTwoMinuteOnce`), after the sync pull, unless it has a choice of its own.

- **2026-12-30: 2m chart** (user: "Give me a 2 min chart"; app v824, cron Worker).
  Beside 1m, 5m and 15m, chart only, with everything they have: Yahoo's own 2m
  bars (two weeks) through the cron Worker's `/hist`; Coinbase and Binance have
  no 2m, so their 1m bars are joined in pairs (`live-prices.js parseHist`).
  Opens on 240 bars. Yearly ladder 96, on a currency 108 (user: "Same ladder
  as 1min"). Ladders saved before are switched
  on there once. Overlay switches stay per timeframe, so 2m's start off.

2026-12-29 (the shades sync) PHONE AND LAPTOP SHARE BOTH SHADES: app.js v823, sync
Worker. User: "can the app the phone and the laptop sync in terms of the shades ... on
every gap ... the shade from the moving averages ... even the split of on the grids".
- `overlayPrefs.shade` and `.rib`: a row per chart timeframe, `{v, at}`, newest wins on
  its own: on / off, strength, and for the gaps the colour and the swaps.
- Set before this (no stamp): one that is on wins over one that is off, and a market
  swapped on either device stays swapped. A later tap on any device wins as usual.
- The grid and its splits (parts, thirds, fourths) already synced (chart-preferences.js).
- Tests: saved_work_test.mjs, saved_work_browser.cjs.

2026-12-29 (overlay lines off the screen) NAMED AT THE EDGE ON 1m, 5m AND 15m: app.js
v822, style.css v550. User, on a small label such as "W 25,331 ↓": "you can add them".
- `ovEdgeSvg`: the nearest Daily, Weekly and Monthly overlay MA above and below the
  window, with its price at the newest candle, in its line's colour and contrast. They
  sit at the left, clear of text the drawings put there. A line on screen is not named.
- Other timeframes keep what they had. Test: short_chart_checks.cjs.
- THE LINES NO LONGER VANISH: user, "why are these overlaid lines appearing and
  disappearing? They should permanently be there." Each refresh dropped the Daily and
  Monthly charts they come from, so every repaint until those landed drew none, and a
  failed fetch left them off. `reelCachedBundle` keeps the last ones until then, on
  every timeframe. Test: overlay_stays_checks.cjs.

2026-12-29 (Daily overlay on 1m and 5m) THE DAILY OVERLAY MAs WERE NOT DRAWN: app.js
v821. User: "if you look at the 1 minute, they are hardly loading. And we should have
them there." The data was loaded. A line was drawn only where one of its own points (a
day's close) fell inside the window; a 1m window is about four hours wide, so usually
none did. Weekly and Monthly could drop out the same way.
- `reelOverlaySvg`: a line that crosses the whole window between two closes is drawn,
  labelled at the left edge. A close before the chart's first bar is placed to its left.
- Still off the screen when far from price, as on 3H: the scale follows the candles
  (REEL_OV_FIT_CAP). Test: short_chart_checks.cjs.

2026-12-29 (Yearly ladder) 1m IN 96, ON A CURRENCY 108; NO LINES DROPPED ON 1m, 5m AND
15m: app.js v820. User: "No lines should be dropped out here", "for the currencies, you
must also double it" (from 48 and 54), then the same for 15m and 5m, whose splits stay (24
and 36 on 15m, 36 on 5m). Every split line stays however far out the price is zoomed
(ladderLineMin); a crowded chart used to fall back to the 12 or the 18, then none. The
small % labels still hide when crowded. 3H and longer, and alerts, as before. Test:
short_chart_checks.cjs.

2026-12-29 (later still) CHANNELS ROLL FORWARD ON 1m, 5m AND 15m; SAVE COPIES PER
REGION THERE: app.js v819, trend-channels.js v4. User: "in the one trend that
happened, it should take out the last trend, and leave the one that was current as
the last one and the new one as current ... two trends have happened, it must delete
those two ... Whether touched or not touched".
- **When** (channelsRoll): a 1m, 5m or 15m chart that already has channels is open and
  a trend has been confirmed, on a closed candle, since they were last right for it
  (`seen`; else when they were drawn). Signed in, only after the first sync of the
  visit, so an old copy never replaces newer work. Not while Draw is open.
- **One new trend**: the oldest goes. The current one becomes the previous, Thin: one
  the user drew or moved stays exactly where it is, an untouched one is fitted to the
  finished trend. **Two or more**: both are replaced.
- **Locked channels too** (nearly all the user's are locked). Never touched: Thick
  channels, those shown from another timeframe, every other drawing, a chart with no
  channels, and Daily and 3H. Undo brings the old pair back for good.
- **Save's copy strip** on 1m, 5m and 15m reaches one region: US, EU, Asian, Canadian or
  African indices ("the US and the EU on small time frames, they're not the same").
  The Nikkei stays with the US (user, 2026-12-19). 3H and longer, the time grid and the
  shading keep their groups. Frames already copied stay until saved again.
- Tests: apply_channels_checks.cjs, view_copy_browser.cjs.

2026-12-29 (later) A SAVED FRAME MOVES WITH THE CHART: app.js v818. User: "I need
the frame to move with the time ... If it moves a day, it should move a day", on
the minute charts too: "the next day when I go in, I don't want to see it saved
on that frame that I was looking at yesterday". Replaces the fixed dates of v553.
- **Every timeframe**: each new candle drops one on the left. The zoom, the blank
  space on the right and the place of the newest candle stay as saved. Frames
  saved before this move too; nothing stored is rewritten.
- **Price**: the saved price window holds while the newest close is inside it, a
  tenth clear of both edges. Past that it follows, with the newest close back at
  the height it was saved at (viewPriceNow).
- **Copied frames** (viewCopyNow) hold dates only: they move on by the candles
  since the newest one on the chart they came from, or since the copy.
- **Not moved**: a frame saved scrolled back, its newest candle out of view. None
  of the 537 frames in the user's 2026-12-29 backup is one.
- **Left open**: back in the app after an hour or more, charts with a saved frame
  return to it. Not while Draw is open.
- Test: tests/saved_frame_moves_checks.cjs (in the app smoke test).

### 2026-12-29 (SAST): Apply channels on 1m, 5m and 15m (app v817, trend-channels v3)
User: "since the logic is the same for the channels, can you also make the apply feature available to 1 minute, 5 minute, 15
minute". The same fit and width line, with workflow_signals' 16-candle hold for anything under Daily.
- Those charts carry no B1 / S1 marks: a trend there is the chart's own MA500 cross that stood.
- Checked, nothing tuned, against the user's own channels on the named watchlist, on the candles there when each was drawn:
  15m median miss 9% (6 current), 10% (5 previous). 5m and 1m have one chart each (US100): 6% / 51% and 29% / 32%.
- Correction to the entry below: no chart in the user's backup had a Daily channel shown on 3H that blocked it. The guard
  stays, but it changed none of their charts.

### 2026-12-29 (SAST): Apply channels refitted to the watchlist (app v816, trend-channels v2)
User: "some of the trend lines are not placed correctly. You can only study from the ones I'm telling you now": Bitcoin (USD,
JPY, GBP, EUR), Ether, US100, US30, US500, German 40 and the EU indices, the Chinese indices, the dollar index, gold.
- The v1 rule was measured on every chart with a channel. On these alone its slope was wrong. User: "the trend line is in
  parallel with the 500-day moving average", which the lines confirm: the edge now runs parallel to MA500 as it slopes over
  the leg's last quarter, and meets it at the trend's end. Daily legs under 500 candles slope as price does instead.
- Median miss of the trend-side edge, as a share of the user's channel width, v1 to v2, on the candles there when each chart was
  last drawn on: Daily current 15% to 7%, Daily previous 29% to 8%, 3H current 35% to 4%. Tuned on these same channels, so
  expect a bit worse elsewhere.
- User: "I don't have the previous trend drawn. That was just me being lazy ... But they have to apply." Two gaps closed: a short
  leg whose price had already turned (US500, NETH25 Daily) had no channel, and a Daily channel linked onto 3H stopped the 3H
  trend being placed. All 21 named instruments now get both on both timeframes, but CHINAH 3H (no earlier B1 / S1 held).
- The 3H up channels on US500, US100 and US30 are the user's projections, not trends ("you can ignore those ones"). That leaves
  four 3H previous channels to compare with, too few to tune on: BTCUSD close, GOLD fair, DAX and EU50EUR well off.

### 2026-12-29 (SAST): Apply channels, and the channels' widths (app v815, drawing-toolbar v26, trend-channels v1, style v549)
User: "just click apply channel, and then it places them", "it has to have both. I need to see what the previous trend was,
and what the current trend is", current bold and previous not, on Daily and 3H; and "a way in which I can know that the
channels are the same". What starts a trend: "It's B1. And S1."
- Draw -> **Apply channels** (Daily and 3H only): `app.js channelsApply`, fitted by `modules/trend-channels.js`. Current is
  Medium, previous Thin, both dashed. Applying again replaces them (`seed`), the October purple ones on that chart
  included. A direction the user has drawn is never drawn over. A dragged one becomes the user's own.
- The rule was measured on the user's own channels (111 Daily and 37 3H charts, backup of 2026-12-29): the trend-side edge joins
  the turning point before the B1 / S1 to MA500 at the trend's end; the midline sits on the furthest reach. It replaces the
  2026-10-04 rule for this button only: `channel_rule.py` still writes the trend reads.
- B1 / S1 are worked out in the module with `workflow_signals.py`'s hold (20 / 16 candles, two closes back cancel), because
  the 3H chart's own `sg` marks include crosses that did not stand. Same trend start as the engine on 106 of 106 Daily charts
  and 33 of 35 3H ones (the 3H chart holds less history than the engine reads).
- Width line at the foot of the plot: edge to edge, straight up and down in price. A current trend that has not reached the
  previous width is DRAWN at that width, as the user does, but its number is the width so far.
- Equal widths, tested on finished neighbouring trends of 100+ candles, all instruments: within 20% of each other in 34% of
  1,941 Daily pairs and 29% of 192 3H pairs; the typical pair differs by about 1.35 times.
- Test: `apply_channels_checks.cjs` (run from `app_smoke`).

### 2026-12-29 (SAST): IRDM (Iridium) removed: taken over
User: "It must go." Instruments.txt only (878 -> 877). Issue #464 (auto-retired, last daily bar 2026-12-17): Rocket Lab
completed its takeover of Iridium that day, so there is no successor ticker. RKLB was already listed.

### 2026-12-28 (SAST): the day grid on short 1m and 5m charts (app v814, grid-geometry v32)
User, with BTCUSD on 1m at 07:18 on Monday: "This doesn't look right". "Tue 29 Dec" stood on the live price. A day in
progress takes the length of the finished days before it, and Coinbase's 21 hours of 1m bars hold none, so it was only as
long as the hours since midnight. The bars themselves were right.
- `usualBars`: with no finished day, a market that trades through midnight gets a whole day of bars, one with sessions its
  longest day so far. Weeks the same: seven days on crypto, else five.
- Crypto always counts Saturday and Sunday (`allWeek`): a bundle without a weekend in it named Friday's next day Monday.
- Yearly ladder labels on 1m have two decimals (3.75, 3.96, 4.17), not "3.75, 4, 4.2". Other timeframes keep theirs.
- Test: `time_grid_test.cjs`.

### 2026-12-28 (SAST): crypto bars and live prices straight from the exchange (app v813, live-prices v3)
User: "Crypto have no data. I checked Bitcoin and Ether." The cron Worker's `/hist` answered 502 for every crypto pair
tried (BTC, ETH on Coinbase, SOL on Binance) while Yahoo's worked and Coinbase answered the same request from elsewhere.
The tests used made-up exchange answers, so none of this showed.
- `reelHistRows` asks the exchange itself (`live-prices.js exchangeUrls`), then the Worker if that fails. Both hosts are
  in `publish.content_security_policy`.
- `/hist` now passes on the source's status (`{"error": "source answered 429"}`) and logs it.
- Test: `crypto_short_chart_checks.cjs`; on a deployed page it opens BTCUSD and SOLUSDT on 5m and 1m with real bars.
- User, next: "fix the crypto live prices and 15m bars too". `/live` left out the Binance pairs and `/bars` failed now and
  then. The poll (`live-prices.js exchangePrices`) and the 15m chart's added bars (`exchangeBars`) now ask the exchange
  first, the Worker for the rest and for whatever is missing. Binance refuses a whole list for one delisted pair, so then
  each is asked alone and the refused one is left out until the page is reloaded.

### 2026-12-28 (SAST): Yearly ladder on 1m in 48, on a currency 54 (app v812)
User: "48 54" (both were 36; first asked as 42 and 52, which do not divide by the 12 / 18 above them).
`LADDER_HOME_SUB.Y['1m']` is [12, 4] and `LADDER_HOME_SUB_CCY.Y['1m']` [18, 3], so 1m keeps every 3H line and a crowded
chart keeps the 12 or the 18. 5m stays at 36. Alerts unchanged (1H tiers). Test: `short_chart_checks.cjs`.

### 2026-12-28 (SAST): 1m, 5m and 15m in one drop-down (app v811, style v548)
User: "let me have 1 minute, 5 minute and 15 under one thing", "it drops down and I can select instead of adding them side by
side ... I don't want it to be longer". In the chart's timeframe menu they are one button, "Min ▾" or the one in use
("15m ▾"); a tap drops a list over the menu (`reelTfRowHtml`). ‹ › still step through every timeframe. Test:
`tests/tf_minutes_menu_checks.cjs`.

### 2026-12-28 (SAST): the live bar keeps its wicks (app v810)
User: "Manage how to update with live prices", meaning the bar. A redraw starts from the published candle and took only
the newest live price, so a spike that fell back lost its wick on the next 30s poll.
- `reelSeen` keeps every polled price since the run's own quote, on any tab that polls. The forming bar and today's
  Daily bar take their high and low from all of them (`reelSeenRange`). A price off the level (25% band) is left out alone.
  This page only.
- An intraday bar that closes before the next run keeps its last seen price and wick (`ended`) instead of going back to
  the run's copy, and the next bar opens there. A closed Daily bar still shows its published values.
- A new run drops the prices older than its quote, so its bars correct the chart. Display only: no signal or alert.
- Tests: `chart_refresh_test`, `live_last_bar_checks`.

### 2026-12-28 (SAST): 1m and 5m charts, on trial (app v809, live-prices v2, chart-preferences v27, grid-geometry v31)
User, who misses pullbacks while following 3H: "seeing it sooner and where it turns", "on the moving averages", then "Add
the 5 minute and the 1 minute. Let's have a look and see". Charts only: no signals, alerts or volume strip.
- `config.TIMEFRAME_TABLE` rows `1m` and `5m` with `chart: 'live'`: no builder, no R2 folder, nothing added to the hourly
  run. `enabled: False` takes either away again. 5m is off `publish.RETIRED_CHART_TFS`.
- The cron Worker's `GET /hist?s=&i=1m|5m[&from=]` passes on Yahoo's, Binance's or Coinbase's bars: a week of 1m or a
  month of 5m on opening, then only the newest (every 30s on 1m, every minute on 5m). `parseHist` and `histBundle`
  (`modules/live-prices.js`) make the bundle: quotes.json's level (`b`), exact 50/250/500. `reelFillLiveBars` adds bars.
- 1m: `/live` stamps Yahoo prices with their 5m bar, so only an exchange's price moves the open 1m bar.
- Opens on the last 240 bars (1m) or 288 (5m). Time grids on both: Day in four (the default), Week in
  five (user's numbers) and Month in four, as on 15m.
- Yearly ladder on 5m and 1m: each 10% gap in 36, currencies too (user: "for the 24 ... let's make it 36"; forex 40, then
  "also make it a 36"). 15m keeps 24 and 36. Saved ladders are switched on there once per device
  (`ladderYearlyShortOnce`). Alerts unchanged.
- Limits, measured this day: forex is under a minute behind, gold and the US index futures 10. Yahoo's EURUSD 1m bars are a
  single price each (no wicks). Capital.com indices follow their cash index, so exchange hours only; no CHINA50 or SING25.
- Removed: the 2026-09-25 copy of 5m drawings onto 15m, which would have copied each new 5m drawing.
- Tests: `short_chart_checks.cjs`, `/hist` in `live_worker_test.mjs`.

### 2026-12-27 (SAST): SITM's Daily history restored; drawings on 6H and 3D deleted (app v807)
- SITM had 15 Daily bars of 1,783. At 02:26 UTC on 2026-12-07, just after its 3-for-1 split, Yahoo answered the
  full-history request with ONE bar and `fetch` saved it over 1,769; every later run only appended. The only one of 860.
  `_replace_history` now refuses a download that starts over 10 days later than the cache (daily and hourly): the cache
  stays as it is and the next run asks again. `_cut_history` heals a daily cache that starts after its own hourly one,
  which is how SITM's comes back. Tests: `CutHistoryTests` in `tests/exchange_feed_test.py`.
- User, on drawings made only on 6H or 3D: "they must go". `expandChannelStore` drops them (device, sync, restored
  backup), `mergeSavedWork` in the sync Worker drops them from every save. Channels also shown on Daily stay on Daily.
  Replaces "Saved drawings are not touched" below.

### 2026-12-27 (SAST): the 6H and 3-day charts removed (app v806, chart-preferences v26)
User: "delete the 6 hour and the 3 day ... No questions asked". 3D had been live since that evening (#452, reverted
whole: its live candle, `T8` grid, splits and `tf3dFromDailyOnce`); 6H since 2026-12-26.
- Gone with 6H: `build_6h`, `CARRY_MONTHS_6H`, `_build_nh(warm=)`, `NO_TREND_MA_TFS` and the shade on the Daily overlay,
  Term on 6H, Daily channels linked to 6H, `copyTf`, its once-per-device passes. A new Daily channel is on Daily alone.
- Both are in `publish.RETIRED_CHART_TFS`: the next data publish deletes `chart/6H/` and `chart/3D/` on R2.
- A device last left on either opens on Daily. Saved drawings are not touched: one drawn only on 6H or 3D stays in
  storage, unseen; a Buy / Sell marker there is listed as "old chart" and can be deleted from the Watchlist.
- Test: `tests/retired_timeframes_checks.cjs`.

### 2026-12-27 (SAST): a 3-day chart after Daily, on trial; 6H stays (app v805, chart-preferences v25, grid-geometry v31, freshness v11)
User: "instead of maybe deleting it, let's just build a 3 day chart. I just wanna have a look at the 3 day chart for
some time". Asked for by name; it was a chart until 2026-09-24.
- `config.TIMEFRAME_TABLE` has a 3D row between Daily and Monthly: chart only, no signals, alerts or volume strip.
  `enabled: False` takes it away again.
- `chart_feed.build_3d`: finished Daily bars in groups of three business days from the fixed epoch (`_resample_3d`),
  50/250/500, all of the 13-year Daily cache, each bar stamped on its first day. No extra download.
- The three days in progress are a forming candle that follows the live price (`LIVE_CHART_TFS`), as on Monthly (user,
  asked: "Yes, yes, I need that"). It holds today's open Daily bar. Display only.
- Yearly ladder's 10% gap: 3, on a currency 5 (user: "on the 3 day chart. The split for 10% should be three", then "three
  and five, we say"). Alerts unchanged.
- Time grids: Term (the default), Two terms (new, `T8`: 2009, 2017, 2025, 2033; 3D only), 10, 20 and 40 years, nothing
  shorter (user: "a term, two terms, 10 years, 20 and 40"). Every line alike, as on Monthly. The candles start in 2013,
  so the 40-year lines (2000, 2040) fall outside them. The sync worker accepts `T8`.
- Each is divided in four by light lines: 1, 2, 2.5, 5 and 10 years apart (user: "if it's a term, you give me the
  divisions by four ... two terms ... 2 years ... 10 years ... 2.5 ... 20, it's 5 ... 40 years, it's 10"). On unless
  switched off, per grid and market, the 15m grids' own switch (`splitsOff`).
- It opens on the term before this one as well (2021 to 2030).
- Its own MA50 / MA250 / MA500, the D / W / M overlays, shade and drawings work as on the other charts. Test:
  `tests/three_day_checks.cjs`.
- Once per device: it starts from the reader's own Daily shading, contrast and overlay switches
  (`tf3dFromDailyOnce`), saved Yearly ladders show on it (`ladderYearly3dOnce`), and so do channels on Daily
  (`channelsDailyOn3dOnce`; new ones too).

### 2026-12-27 (SAST): the shared picture: one price, and a small header sideways (app v804)

- User, of the laptop's picture: "The headings look bigger than the chart ... Those should
  be small, and the chart should be maximized". Sideways the header is one small row and
  the footer is smaller (app.js `shareFrame`): the chart has 90% of the height, was 72%.
- User: "They should match". The price and 5-bar change at the top came from the last
  data run, the tag on the chart from the live price. Both now read the chart's newest
  candle (app.js `chartToPngBlob`).
- Test: `tests/app_smoke.cjs`.

### 2026-12-27 (SAST): the shared chart is drawn at full size (app v803)

- User, on the black picture: "low quality, looks a little bit blurry". The chart went
  into the picture as an SVG of half its pixels, which Safari may stretch. It is now the
  size it fills (app.js `chartToPngBlob`). Sharp in Chromium before and after; Safari
  could not be tested here.

### 2026-12-27 (SAST): Alerts keeps its own saved charts (app v802)

- User: in Alerts "each and every time I have to adjust ... price gets pinched, even
  though I have saved some of these", and a save there "might affect how it looks on the
  other". It did: one saved view served both, so the Watchlist's price window was squeezed
  into the shorter chart, and Save in Alerts replaced it (Saved removed it).
- Alerts saves under its own key (`NAME|TF|L|A`, app.js `viewPlace`), with its own zoom
  and pan. A chart not saved there opens on the dates saved for the Watchlist with its
  prices fitted to the space. Views saved before stay the Watchlist's.
- Test: `tests/watchlist_cards_checks.cjs`.

### 2026-12-27 (SAST): crypto on top while every other market is shut (app v802)

- User: at the weekend "I don't want the other instruments hidden, but I would want to
  see ... the crypto instruments on top ... come Monday, everything goes back to normal".
  The Watchlist shows the list's crypto first, under "Crypto · open now", from the forex
  close on Friday to its open on Sunday (17:00 New York: midnight SAST, 23:00 in the US
  summer), and on Christmas and New Year's Day (app.js `wlOnlyCryptoOpen`). The saved
  order is not touched, and the chart arrows follow what is shown. Not in a search, nor
  in a filter that ranks its own matches.
- Test: `tests/watchlist_cards_checks.cjs`.

### 2026-12-27 (SAST): the shared chart picture is black and white (app v801, style v547)

- User: "Kill that yellow thing, man ... make it all black", and after seeing
  both, black over white. The picture (app.js `chartToPngBlob`) is black with white
  writing, the white chart rounded on it, the app's own mark beside a one-colour
  SwingPulse, in Apple's font. The amber stripe, glow, trace, pill and Share
  button are gone; green and red stay for up and down. Every device shares the same one.
- User: "let it be a little bit more" in length: upright it is 1:2 (2000 x 4000), was 9:16.
  Sideways stays 16:9.
- Test: `tests/app_smoke.cjs` (black, and no yellow, in the picture's header and footer).

### 2026-12-26 (SAST): Alerts has its own layout and its own sizes (app v800, style v546)

- User: "whatever I do in the alerts tab ... when I drag the blocks, it affects this one
  here. I don't want them looking the same." Picked from two pictures: "the wide chart on
  top ... black is okay". Laptop and iPad: the chart across the top, the 3-hour alerts and
  the Daily alerts in a box each under it (app.js `alDuo`), so the timeframe switch is the
  phone's only. The Filter is one button, on the Daily box, for both; "My lists" and the
  other quick filters are in it.
- Sizes are kept per tab: `sp-dc-list-w` the Watchlist's list, `sp-al-tall` and
  `sp-al-wide` the Alerts boxes (a share of the room). Chart tabs stay shared.
- A filter menu opens above its button when there is more room there.
- Test: `tests/watchlist_cards_checks.cjs`.

### 2026-12-26 (SAST): no space under the tabs; "Couldn't load" is not "Update failed" (app v799, style v545)

- User: "Are you gonna kill the space?" The laptop header's second line now sits right
  under the first, with tabs or without: 71 pixels, was 86. With more tabs than fit, the
  tab in front is kept in sight (it was not when it was the last).
- User: "the 1 hour update ... says update failed". The 19:25 update had worked: the app
  used the same words when the device itself could not load the data, and did not try
  again. It now says "Couldn't load", and tries each minute and when the network is back.
  "Update failed" is only for a failed hourly update (`status.json`).
- Tests: `tests/chart_window_checks.cjs`, `tests/load_failure_checks.cjs`.

### 2026-12-26 (SAST): chart tabs take no height from the chart (app v798, style v544)

- User: the tabs' own line drove "what was previously there" down, "which now defeats
  the whole purpose of me wanting the entire screen". The tabs now stand in the name's
  place on the header's first line, and the full name, change and sector join the trend
  on the second. The header is as tall as with one chart.
- Test: `tests/chart_window_checks.cjs` (laptop and upright iPad).

### 2026-12-26 (SAST): chart tabs (app v797, style v543)

- User: "you add a plus sign ... how the browser works in terms of adding other tabs ...
  you can click on it, drag it out to another screen. Can you make it work like that?"
  Laptop and iPad: the + adds a tab over the chart (app.js `chartTabs`). A tab is an
  instrument and a timeframe; whatever opens next opens in the tab in front. Tabs change
  places by dragging and are kept for the next visit. With one chart there is no row.
- Laptop: a tab dragged off the row becomes a chart window (v796), which replaces the +
  opening one directly. iPad: tabs only ("we just need to have like a second tab").
- Test: `tests/chart_window_checks.cjs`.

### 2026-12-26 (SAST): a chart in its own window (app v796, style v542)

- Ladder: Medium is at least one screen dot over Thin and Thick over Medium. On a screen
  of one dot a pixel the whole-dot lines (v794) made Thin and Medium the same, which
  stopped the v794 release at its preview check, so v794 to v796 went live together.
- User, on laptop and iPad: "I should be able to open multiple charts ... take it out and
  drag it to another screen ... just be like a chart, not an app". A **+** beside Expand
  opens the chart on screen in a window of its own (`/?win=1&chart=GOLD&tf=D`, app.js
  `CHART_WIN`): the expanded chart with all its tools, no tabs or header. Its chart and
  timeframe are in its address, so windows never move each other and a reload keeps both.
  On an iPad Safari opens it as a tab (no loose windows there).
- Two windows used to overwrite each other's drawings: each held the whole store in memory
  and wrote it whole. `channelSave` now takes in what another window saved first, and a
  `storage` event brings changes in at once (`windowsMerge`); newer edit wins per chart.
- A notification tap never takes over a chart window (`sw.js`).
- Test: `tests/chart_window_checks.cjs`.
- An iPad on its side shows the notifications card beside the chart, as a laptop does;
  upright they stay behind the bell (user: "when it's landscape, it should show").

### 2026-12-26 (SAST): Alerts and Market in floating cards, one shadow (app v795, style v541)

- User, on laptop and iPad: "you also need to put this in a floater ... in an oval box".
  Alerts uses the Watchlist's layout (`DC_SPLIT.scanner`): the alerts in a card, the
  chart of the one you pick beside it (marked yellow; the arrows step through the
  alerts), notifications on the right. On every device the alerts are newest first
  ("dates in proper order"): the feed puts Daily B1 / S1 on top.
- Market: "two box ... like a table". `#marketToday` (main trends, clusters, currencies,
  range) and the new `#marketMore` (movers, sectors, ranking) are two cards side by side,
  one above the other on an upright iPad; each scrolls on its own.
- "The shadow should be across all the floaters", "also ... the floaters that are on the
  chart": timeframe, Save / Draw, magnifier, Expand, menus, drawing bar, floating list.

### 2026-12-26 (SAST): a ladder is really black on laptop and iPad (app v794)

- User: "On the phone it seems to be okay, but on the laptop it doesn't really look like
  it's black ... a little bit grayish." The colour was black, but at the wide chart's
  scale the lines fell between two screen dots and came out as greys. `reelCrispLadder`
  makes each ladder line a whole number of screen dots on a wide chart: division lines at
  least one, 10% lines at least one more, the 0% / 100% ends one more again. Phones are
  unchanged.
- `line_match_checks.cjs` checks it on iPad and laptop, on normal and sharp screens.

### 2026-12-26 (SAST): Dash is the time grid's own dashed line (app v793, style v540)

- User, with a photo of a dashed channel beside the year / term lines: "it's not the same
  as the grid ... They should be the same size, the same length, same everything." The
  short 3.1px dash of v791 matched neither grid line. Now every dashed channel (middle
  too), Horizontal, ladder and Position line has the year / term line's 14 / 6
  dash. Channel and Horizontal lines also take its thickness (Thin / Medium /
  Thick = 2 / 3.5 / 6). Dotted lines (trend lines
  are always dotted) still copy the light grid line. Ladder lines keep
  their thicknesses, so the 10% lines stay bolder than the division lines.
- `line_match_checks.cjs` compares each dashed line with the real grid line.

### 2026-12-26 (SAST): notifications on every tab, the phone's footer on laptop and iPad (app v792, style v539)

- User: "The notification thing ... should also stay in the other tabs as well." Laptop
  and iPad: the strip with today's number (`#tabNotifs`) is on Alerts and Market too. It
  opens beside the page; on a chart opened from those tabs (and on every iPad) it floats,
  so the chart never moves. Hidden while a chart is expanded; the Watchlist keeps its card.
  The number is no longer on the account button there; a phone is unchanged.
- User: "skipping the charts, on the phone and the laptop it's different ... That footer
  should be the same as the phone": timeframe left, Save / Draw middle, chart arrows
  right, in the phone's look (no bar behind: the see-through footer stays). The timeframe
  menu opens over its button. CSS order only.
- User: "check the scrolling thing for the watch list ... It breaks through the frame of
  the floater." With scroll bars always shown, a square bar covered the card's rounded
  corners. A slim bar inside the frame now, on the list, the notifications and the
  floating list. (A test browser hides scroll bars: look with `--hide-scrollbars` off.)

### 2026-12-26 (SAST): one dash for every drawn line, the list floats over every chart, the notification number on its card (app v791, style v538)

- User, on a Dashed channel: "They're too long. They have a little bit of space
  ... the ones on the sides should complement the time grids in terms of size and
  space", the middle "a little bit smaller"; then "Let's go with A" from two
  pictures. Sides 3.1 / 3.1 and middle 1.8 / 3.1 screen pixels (were 18 / 11 and
  10 / 10 chart units), the same on phone, iPad and laptop, at every weight.
- User: "make sure that the dotted lines are the same, like the dash. Across the
  app ... this includes the ladders, right?" Dashed Horizontal, trend and ladder
  lines take the same dash; dotted channel sides take the grid's dot at every
  weight (Medium and Thick had longer ones). A ladder's bold lines keep the dash
  of the grid's bold lines (14 / 6).
- User: "all their thin should be the same size, all their medium ..., all their
  thick ... This applies also to the dotted. These are universal." Thin / Medium /
  Thick are 1 / 1.7 / 2.6 on every drawn line; the dot and the dash are the same at
  all three. Lines with no size buttons (a Position's entry, stop and target, the
  live price) are Medium. Bold on purpose: a ladder's 0% / 100% ends, year and
  term lines. Moving averages keep their own size buttons.
- User: "10, 20, 30, 40, 50 ... are a little bit bolder ... when you go to the small
  time frames, I should be able to distinguish them from the division lines": where a
  ladder is split, its 10% lines are bolder (2 / 3.2 / 4.6) than the division
  lines (1 / 1.7 / 2.6). v788 had made them equal by mistake.
- User: "when I click the watch list, it pushes the chart to the right. I don't
  need that ... float across all charts on the laptop view. Or iPad view": the
  Watchlist button floats the list over every chart, expanded or not. On the
  Watchlist tab the list is its own card, so the button is gone there, and with it
  the collapsed list (`sp-desktop-watchlist`).
- User: "the number of notifications for the laptop view ... can move to that
  side thing": the top bar's number of today's signals is on the notifications
  card (the bell on an iPad) while the card is on screen, and in the top bar on
  the other tabs. It counts every market; the open card splits it into this list
  and the others.
- Tests: `tests/line_match_checks.cjs`, `tests/watchlist_cards_checks.cjs`.

### 2026-12-26 (SAST): the laptop / iPad Watchlist in floating cards, the tabs down the side (app v790, style v537)

User: "Maybe do half the list, and then the other side. Give me the chart, and
then the notification"; "a full floater for on the left ... for the watch list,
... a full floater for the chart, and then another one for the notifications";
of the tab row, "it's taking to a bit of space and messing up this whole
floating new thing", and, from two pictures, "I like the side idea".

- Laptop and iPad (`desktopChartMedia`): the Watchlist tab is the list, the
  chart of the row clicked and the notifications, each a floating card. The
  arrows and the counter follow the list. Rows show today's Daily mark (B2, B3).
  `⋯` on the selected row (or a right click) opens the old sheet.
- The divider drags; its width and the notifications' fold are remembered. A
  double click resets it. Notifications: this list first, then other markets.
  On an iPad and up to 1199px they float over the chart from the bell.
- `#pane-watchlist` itself is moved into the workspace while it is open and
  put back on leaving (`desktopSplitMount` / `Unmount`); it is not a copy.
- The tab row is a strip down the left side (`.sp-rail`, `railMedia`). Phones
  keep the bar at the bottom, upright and on their side.
- The list over the expanded chart also covers the prices, 16px from the edge
  (user: "Let it float over the price, but not too close to the edge").
  Replaces "left of the price scale" in the note of the release before.
- Buttons and search boxes follow the page font (Apple's on Apple devices).
- A soft grey shadow under every card and the strip (user: "a little bit of a
  shadow on the floaters. Just a bit").
- Alerts and Market keep their layout until the user has tried this one.
- Test: `tests/watchlist_cards_checks.cjs`.

2026-12-26 (laptop and iPad chart, SAST) THE EXPANDED CHART'S WATCHLIST FLOATS OVER IT (app.js v789, style.css v536).
User: "a nice frame ... to see the separation of the list from the chart", "look like it's floating over the chart ... I
should be able to see both sides", "smooth, like curvy corners. Like capsules. But not too capsule".
- `#desktopChartWatchlist.dc-side` pops up in its own frame (dark line, 26px corners, shadow) over the chart, which now
  keeps the whole width (it used to give the list a strip). The list lies left of the price scale, from just under the
  tools to just above the footer, over the dates ("it should start from the top, to the bottom ... it can float over the
  date"; `--dc-top` / `--dc-bottom`, measured in `desktopChartSideList`).
- A chart menu open under it (More, information, timeframe, grid) hides it meanwhile. Test:
  `tests/desktop_clear_checks.cjs`.

2026-12-26 (all charts, SAST) DRAWN LINES AT THE TIME GRID'S THICKNESS AND BLACK (app.js v788, style.css v535). User:
"the dash lines for the time grids, the light ones, and then ... the channel, and ... the ladders. They should be the
same size ... and the same color black ... for the laptop, the iPad, the phone view"; measured first and shown to the
user, who said yes. Dots and gaps already matched; thickness did not (channel edges 2-3x the grid's).
- Channel edges and middle, trend, Horizontal, Vertical, triangle and ladder lines (10% and finer) are 1 / 1.7 / 2.6
  units on Thin / Medium / Thick, the grid's own (`.reel-tgrid` by `data-grid-weight`), dotted or dashed, #000, solid.
  Replaces the heavier channel weights (1.9 / 3.5 / 7.5) and the 2026-11-03 rule that finer ladder steps are thinner.
- Unchanged: the ladder's 0% / 100% ends and a Daily ladder's bold 20s on 1H, year / quarter / term grid lines, boxes,
  circles, Buy / Sell, moving averages. Test: `tests/line_match_checks.cjs`.

2026-12-26 (laptop and iPad chart, SAST) LAPTOP AND iPAD: CLEAR HEADER AND FOOTER, DATES BETWEEN THE LINES, SIDE
WATCHLIST, ARROW KEYS; TERM ON 6H (app.js v787, style.css v534, grid-geometry.js v30). User: "make it like clear see
through ... almost as if they are part of the chart ... give me the space", "it shouldn't be white white".
- `#chartFull.desktop-chart`: the chart fills its box; header and footer lie on it with no panel, a white halo on the
  words. From 1200px wide the header takes two lines instead of five. Its empty part lets the chart be dragged. This
  replaces the in-flow header / footer kept there since 2026-11-05. The phone is unchanged.
- Dates between the grid lines, same row and size, for every grid (`gridGeometry.innerDates`): months on a quarter,
  half, nine months or year, years on longer ones, days in a month or week, hours in a day. The finest step that fits
  is drawn, so more appear on zooming in. Laptop and iPad only.
- "when the screen is expanded ... shows me the current watch list that I'm on": the Watchlist button now works while
  expanded and opens the list on the right; the chart makes room (`desktopChartSideList`).
- Left / right arrow keys go to the previous / next chart of the list (up / down did already).
- 6H's time grid offers Term after Year ("add a term there"). A term line keeps its own name on an hourly chart.
- The SwingPulse name in the top bar is black (gold on the dark theme).

2026-12-26 (6H shade on the Daily overlay, SAST) 6H: NO TREND MAs OF ITS OWN, THE SHADE LIES ON THE DAILY OVERLAY
(app.js v786). User: "Remove them from the 6 hour time frame just the trend moving averages ... only for the daily
overlay, the blue ones ... put the shading over there", and it must "work hand in hand with shades from the other time
frame ... this one should be the same".
- `NO_TREND_MA_TFS` (6H): the chart's MA50 / MA250 / MA500, their width buttons, their contrast slider and the "ribbon"
  off-screen tag are not drawn. The feed still ships them.
- The same green / red shade as every chart, between price and the DAILY MA500, with the pullback colour at the Daily
  MA50, read along the lines as drawn (`dailyAt`). It needs the Daily overlay on. The lines stay blue.
- No setting of its own: `ribShade('6H')` is on when another chart's shade is on, at that chart's strength (Daily's
  first, then 3H and the rest). Chart options on 6H says which one it follows.

2026-12-26 (Daily channels on 6H, SAST) A CHANNEL ON DAILY ALSO SHOWS ON 6H, AS STANDARD (app.js v785). User: "The
channels that I place on the daily. They should show on the 6 hour. As a standard", and "the current daily channels
that I've placed on all the charts should automatically show on the 6 hour".
- A new channel drawn on Daily is linked to 6H (`channelDailyOn6h`, in `channelAdd`); its chips turn 6H off.
- Saved ones: `channelsDailyOn6hOnce`, once per device after a sync pull (`sp-channels-daily-6h-2026-12-26`), keeping
  the other timeframes each is on. The link id is made from the channel, so two devices agree on it.
- It is one drawing: moving or deleting it on either chart does the same on the other. Channels only; a channel drawn
  on 6H stays on 6H.

2026-12-26 (Weekly orange, Monthly black, SAST) OVERLAY MAs: WEEKLY TAKES MONTHLY'S ORANGE, MONTHLY IS BLACK
(style.css v533, app.js v784, comments only). User: "Take the current orange ... make it a weekly ... just make
monthly black", after yellow "doesn't look good" beside orange. `--reel-ov-w` `#ea580c`, `--reel-ov-m` `#000`, on
every chart, projected lines included. Daily stays blue. Known cost: a Monthly line and a black dashed drawing are
the same colour; the M50 / M250 / M500 tags and the thicker line tell them apart.

2026-12-26 (6H ladder and depth, SAST) 6H: DAILY'S LADDER SPLIT, TWO YEARS OF CANDLES (app.js v783). User: "I need the
ladder of the 6 hour time frame to be exactly as the daily ... It shouldn't be like the 3 hour", and "it's only giving
me a year's data ... can it give me 2 years".
- A Yearly ladder's 10% gap on 6H is split as on Daily: 4, on a currency 6 (3H stays 12 / 18). Alerts unchanged.
- `CARRY_MONTHS_6H` 24 and no MA500 cap at the left edge (`_build_nh(warm=False)`): all of the ~2-year hourly history
  shows. MA lines start where they have their bars, so on a US stock MA500 begins about a year in. 2H and 3H unchanged.

2026-12-26 (Weekly overlay yellow, SAST) THE WEEKLY OVERLAY MAs ARE YELLOW, NOT PURPLE (style.css v532, app.js v782,
a comment only). User: "I need this purple overlay for the weekly. To be yellow", "a yellow that's okay visible", and
told apart from Monthly's orange. `--reel-ov-w` is `#eab308` (was `#a855f7`), on every chart, projected lines included.
Compared on AAPL Daily over white and amber shading: `#facc15` washed out on white, `#ca8a04` came close to Monthly's
orange (`#ea580c`). Daily stays blue, Monthly orange.

2026-12-26 (6H chart, SAST) 6H CHART ADDED, A COPY OF 3H, AFTER 3H IN THE TIMEFRAME MENU (app.js v781,
chart-preferences.js v24, grid-geometry.js v29). User: "Build me a 6 hour time frame ... you copy the 3 hour ... the
time grids, the shading, and all that".
- `config.TIMEFRAME_TABLE` has a 6H row between 3H and Daily: chart only (`signals: False`), as 2H and 3H came in.
  Alerts, setups, trend reads and markers stay on 3H and Daily.
- `chart_feed.build_6h`: the hourly feed in 6-hour bars counted from each session's open, 50/250/500, a year of
  calendar, a forming bar. A round-the-clock market has 4 bars a day; a US stock 2 (six hours, then the last half
  hour). 2H, 3H and 6H now share `_build_nh`; 2H's and 3H's output is unchanged.
- App, as 3H: month frame, month grid by default, 9M offered, bold year lines, live price on the forming bar, SAST time
  line, projected MAs to the next month, the hourly Yearly ladder split (12, currency 18) by the existing rule.
  `ladderYearly6hOnce` switches saved Yearly ladders on for 6H once per device.
- `tf6hFrom3hOnce` (`sp-tf-6h-from-3h-2026-12-26`), once per device: the reader's own 3H grid and splits per market,
  shading (colour, strength, swap), ribbon shade, contrast, line weights and D/W/M overlay switches become 6H's
  starting ones. Each is set on its own afterwards. Not copied: saved views (Save on a chart) and drawings that live on
  3H alone.

2026-12-26 (Big-fund moves removed, SAST) THE 13F SWITCH, MARKERS AND FEED ARE GONE (app.js v780). User: "Nah, let's
remove this thing" (the Big-fund moves switch in the Monthly chart's options). It never showed anything: holdings.json
was never built, because PR #249 (the SEC secret and schedule) was not merged. Removed: the switch, markers and pop-up,
`fund-moves.js`, `holdings_feed.py`, `holdings_report.py`, `SMART_MONEY_*` and their tests. The index tags
(`index_feed.py`, `--indices-only`) stay. `fmRepaint`, which the Signal labels and Swings switches also used, is now
`reelRepaintShown`.

2026-12-26 (futures, zero prices, track record, wording, SAST) FOUR AUDIT FIXES (app.js v779). User: "Yes, fix all
four and put them live".
- **Futures contracts** (`data_fetcher.on_daily_contract`): Yahoo's hourly `NG=F` moved from the January to the February
  contract on 23 Dec while Daily stayed on January, and it flips back and forth for days first. Same on Brent, WTI,
  gasoline, heating oil, coffee, cotton, sugar, corn, oats, wheat and soybeans. Each hourly/5m bar is now put on the
  contract its Daily is on, judged by the bar-to-bar steps, the closes and the Daily's own high and low. Metals and
  every non-future are left alone.
- The `Roll` column is each bar's factor onto the newest contract; averages, signals, trend context, ledger and backtest
  run on `continuous(df)`. A chart whose shown bars include a change carries it as `rf`, and app.js's live averages use it
  (`reelMaCloses`). Quotes carry the shift as `b`. Checked against NGF27 and BZG27: 3H error mean 1.05% -> 0.05% and
  1.78% -> 0.14%. The feed is noisy, so a small number of days on a few futures (coffee and gasoline most) stay off.
  The DAILY series is unchanged and still steps when it rolls.
- **Zero prices** (`fill_zero_prices`): a price of exactly 0 is a missing print (EU50EUR, COCOA): O/H/L take the bar's
  close, a zero close drops the bar. Real negative prices (WTI April 2020, US 3-month 2020) are kept.
- **Track record**: `backtest.track_record` rebuilds `backtest.json` when `RULE_VERSION` changes and weekly, Daily
  signals only, kept in the price cache folder. The app compares its engine with the rows' `signal_rule_version` (it was
  tied to `daily500-4h-v1`, so it was hidden). The details page opens the full sheet; the filter chips that did nothing
  are gone. `tools/health_check.py` warns if it goes stale or off-version.
- **Wording**: one table, `SIG_WHAT` (app.js) with its Daily copy `_SIG_WHAT` (publish.py), in the rules file's words;
  B1/S1 no longer say "all three MAs" and nothing says a setup "fails" at MA50. `workflowRowValues` leaves B5/S5 out and
  shows B2/S2 only on the candle it fires; 3H rows take their words from the current rules.

2026-12-25 (overlay widths, SAST) THE OVERLAY'S OLD THIN IS NOW THICK (app.js v778). User: "Let the current thin be the
thickest, and then you need to create a new thin and new medium overlay", then "the thin ... shouldn't be too thin".
- `OV_MA_WIDTHS`: Thin 0.32, Medium 0.45, Thick 0.6 (were 0.6 / 1 / 1.7). Weekly and Monthly lines are 5.1 / 7.2 / 9.6 wide.
- 0.6 stays the default and what a saved wider choice (1, 1.7) reads as, so a chart on the old Thin looks the same and its
  menu says Thick. The projected MAs share the three widths.

2026-12-25 (Draw and Save, SAST) THE DRAW AND SAVE MENUS IN THE SAME LOOK (app.js v777, style.css v529). User: "it's the draw menu.
And then also the save"; from the pictures: "Everything should go live".
- Phone chart only (`#chartFull:not(.desktop-chart)`): one white panel, round buttons, the open tab black, what is chosen yellow.
  Same buttons and settings as before. The iPad and desktop chart keep theirs.
- The Save strip ("View saved", copy to the market) is the same panel with its close button beside the title.
- Fixed: with the Save strip open, Draw opened under it and the strip covered the tools. Opening Draw or the timeframe menu
  now closes the strip (`viewCopyHide`).

2026-12-25 (footer menus, SAST) THE FOOTER'S MENUS, THE CROSS ABOVE THE FINGER, NO CHANNEL ARROWS (app.js v776, style.css v528,
drawing-toolbar.js v25). Shown as pictures, then "Yes, remove the channel arrows and put everything live".
- Timeframe menu and auto-play menu: the Chart options panel, on phones the full width above the footer. The timeframes are one
  row with their own close button. User: "it needs to be complementary ... with the nice play button there".
- Auto-play speed: a slider, slow to fast, that snaps to the four `CHART_AUTO_SPEEDS` (stored as before).
- The long-press cross stands `REEL_CROSS_GAP` (80px) above the finger and reads the price at the cross, not at the finger:
  "the cross must be not on my finger. It should be up". The magnifier's centre is 190px up; 80 still reaches low prices.
- Channel direction arrows (2026-12-01) and their switch are removed. A saved `arrow: true` is left on the channel, unused.

2026-12-25 (font, SAST) ONE FONT EVERYWHERE (style.css v527). User: "it'll make sense for the San Francisco thing to go live".
The system font (San Francisco on Apple devices) replaces Space Grotesk in its last places: the Market card headings, the
initial beside the name, the alerts pop-up's title and the wordmark. The Google Fonts links are gone from index.html, so the
app no longer downloads a font.

2026-12-25 (fix, SAST) THE ROWS UNDER THE TOP BAR WERE HIDDEN ON THE IPHONE (app.js v775, style.css v526). User: "the menu ... is
hiding underneath". `--reel-top` was measured by a ResizeObserver on the content box, which does not fire when only the padding
(the notch inset) changes; an inset that arrives after the page opens left it at 57px under a 104px bar. On phones the rows and
the page now use `--top-h` (57px + `env(safe-area-inset-top)`), and the observer watches the border box. `app_smoke` changes the
inset on an open page and checks all three rows.

2026-12-25 (last, SAST) NOTHING PINNED SHAKES, AND THE TOP BAR'S TEXT AND DOTS (app.js v774, style.css v525). User: the row with
"all markets, my watch list and the search button" and the Alerts and Market rows "shake" when scrolling; the date and name
"complementary to the text that's on the list, but not as big"; the two dots at the back of the date, "on top of each other";
the MA500 tag black. Approved from a picture.
- Below 720px `.topbar-stack`, `#wl2Head` and `.al-top` are `position: fixed`, like the tab bar, not `sticky`; `body` and the
  panes keep their space by padding (`--reel-top`, `--bar-h`). The three panes fade in without a transform, which would carry a
  fixed row along. The shake was not reproduced here (no iPhone; Chromium showed no movement before or after): the cause is
  inferred, so ask the user whether it is gone.
- `.date-badge` and the name: the list's font, 15px / 500. The date stays black when data is overdue; its dot says so.
- Dots after the date: hourly data on top (`::before`), live prices under it (`::after`).

2026-12-25 (later still, SAST) CHART HEADER, FOOTER, PRICE SCALE AND CHART MENU, PHONE (app.js v773, style.css v524). User: "look
at the header and the footer", the prices leave "a bit of space on the right ... push it to the wall", the chart menu is "a
little bit too long ... I don't have the close button there". Shown as pictures, then approved ("Yeah, looks good").
- Header and footer: the Watchlist's white glass in place of the grey shine; still no backdrop blur. The header gains the badge
  and a round close, and is a grid (`.cf-main-row` / `.cf-sub` are `display: contents` on phones). No control was removed.
- Price scale: labels are right-aligned at `L.W - 8`, and the phone chart runs to the right edge.
- Chart menu (`.reel-grid-menu`): opens above the footer below 720px, switches as tiles, options under their switch, no scrolling
  at 393x852; `.reel-grid-x` closes it at every width. The captions under the switches are hidden on phones only.

2026-12-25 (later, SAST) ALERTS, MARKET AND THE INSTRUMENT MENU IN THE WATCHLIST'S LOOK; STEADY TOP BAR; LIVE PRICE
DOT (app.js v772, style.css v523). User: "Keep this top bar stable when scrolling", "give the alert tab the same look and
feel", "give this menu a complimentary look", "And the last tab as well". Shown, then approved.
- Top bar: the pull-to-update strip opened above `#wl2Head` and pushed it down about 78px. It now opens after it. Watchlist and
  Alerts use `overscroll-behavior-y: none`; the list tabs snap into view only when the list changes.
- Live prices: coloured digits were refused ("I don't want it to be all up in my face"), then a grey "Prices 06:27" line under
  the date. Now one small dot after the time (`livePriceDot`): green while `/live` answers, amber when a check fails. Tapping the
  box gives the time of the last check; the instrument menu gives that price's own time. The gold flash on prices is gone.
- Alerts: 3H | Daily tabs, a round Filter with its count, one-tap chips, flat rows (`alRowHtml`: badge, name, main trend, price
  now, move since). Live prices poll here too (`alPaintLive`). 3H setup levels fold under "Levels". List-name tags are gone.
- Instrument menu (`wlOpenSheet`): price first, Open chart as the main button, the rest grouped, a round close.
- Market: below 720px one section at a time (`mkTabs`, `mkUi.sec`, remembered); wider screens keep the columns. Movers, clusters,
  ranges, pairs and ranking are flat rows. Cluster rows no longer show the 3H trend.

2026-12-25 (later, SAST) HOURLY UPDATE STOPPED BY NGAS; FLOATING BAR FOLLOWS THE LAST PICK; GREY ICONS, BLACK DIVISIONS (app.js
v771, style.css v522). User, on the live Watchlist: "should be for last selected instrument not just gold", "Check why update
failed", "make the orange icon dark grey", "the divisions names black".
- Update: the 02:25 SAST run built everything, then `validate_workflow_release.py` refused it: "Daily MA500 mismatch: NGAS". The
  20th candle after NGAS crossed MA500 confirmed its B1 and itself closed back below (3.125, MA500 3.379). One close back does
  not cancel, so the B1 stands by the rules; the check now allows it on the confirming candle only. Signal rules unchanged.
- Floating bar: `wlOpenSheet` calls `noteWorkingChart`, so a tapped row takes the bar. It followed opened charts only.
- `.logo-icon` and `.um-avatar` are dark grey (#3a3a3c) with white marks. `.wl2-udiv` / `.wl2-divname` use `--text-primary`.

2026-12-25 (SAST) WATCHLIST REBUILT: LIST TABS, SMART FILTERS, FLAT ROWS, FLOATING GLASS BARS (app.js v770, style.css v521).
User, with a screenshot of the search box squeezed to a few letters: "The time frames buttons must go", Sort and Trades
"are too wide"; "Rebuild this with the latest Liquid Glass designs using smart filters"; then, sending another app's
watchlist, "I was thinking along these lines". Third version shown; approved ("Yes, put version 3 live").
- Head (`#wl2Head`, sticky): the lists as tabs (`#wl2Lists`, always the lists, so the sideways swipe steps lists only), then two
  round buttons. On a phone `#wl2FindBtn` opens the search over the row (`wlFind`, `.finding`); emptied, it closes. From
  720px the search stays open. `#pane-watchlist` is `overflow-x: clip`: hidden stops the head sticking.
- Gone: `#wl2TfSwitch`, `#wl2DdSort`, `#wl2DdMode`, `#wl2InList`, their menus, `fdropSync`, and the fold handle (`#wl2Fold`, `#wl2Grab`).
- Smart filters (`WL_SMART`, `wlSmartHtml`, `#wl2Smart`): one tap on, one off, with counts, cached by `wlSmartSync` so typing does
  not recount. One that matches nothing is left out. A filter set in the menu gets a chip with an ✕ (`WL_UNSET`). "My trades"
  is the old Trades button (`#wl2Trades`). ✎ before them edits the open list.
- Filter menu (`#wl2MenuFilter`, `wlRenderFilterMenu`, picks through `wlFilterTap`): Sort, Signals, Trend, Class, Sector, MA.
  Daily / 3H (`wlUi.ttf`, read only by the signal filters) is at the top of Signals. The quote status line is at its foot.
- Rows: today's change in price and percent (`wlChgText`, the price's decimals). Main trend is ▲ / ▼; the quote state is a dot
  (grey closed, amber late or unknown, none current). The trend's words, the MA cluster and the quote's words are in the
  row's sheet. The working row's tint is gone: the floating bar says which chart was last open.
- Floating bar (`#wl2Mini`, `wlMiniSync`): the chart last open, its price, change and latest day of 15m closes. Tap opens the
  chart, the arrow its sheet. Hidden while editing or searching.
- Phone tab bar: an inset glass capsule on every tab, the selected tab grey (it was gold). The blur sits on a `::before`
  behind the text: text inside a blurred layer went soft in Safari ("It's blurry", 2026-12-06). Not yet seen on a real
  iPhone; if text blurs or scrolling lags, make `--lg-clear` solid and drop the backdrop-filter.

2026-12-23 (22:35 SAST) HORIZONTAL LINE: PRICE, DOTTED / DASHED; DASHED CROSS ON LONG PRESS (app.js v769, style.css v520,
drawing-toolbar.js v24). User: "put price on it on the side ... when I move it around", "make it dotted, and dashed. With all
the sizes". The Horizontal drawing's price was drawn but cut off with the plot; it is now a box on the price scale
(`hlineAxisTagsSvg`) that follows the drag. Its Style tab has Dotted / Dashed next to Thin / Medium / Thick; it starts dotted.
The corner button's time line is a thin dashed black line ("It shouldn't be a solid line"), and a third press gives "a
dashed cross ... it shows me price and time" (`pressMode` 'cross'): magnifier, time line, cross, magnifier.

2026-12-23 (21:55 SAST) RULES FILE: THE TWO SETS OF MAs HAVE NAMES. Wording only. User: MA50, MA250 and MA500, "that move with
price", are "called trend moving averages"; the weekly and monthly ones drawn over the chart are the overlay moving
averages, whose rules are still to be written with the user.

2026-12-23 (21:45 SAST) THE ACTIVE SIGNAL SITS BESIDE THE LAST CANDLE; TAP IT FOR ITS AGE (app.js v768, style.css v519). User, with a
black dot on US100 Daily: "Not close to where price is actively moving right now, but ... a little bit closer to it. So I
know where B3 is." The green ring is now in the open space right of the last candle, a little above the price (its own
candle when that is off screen or there is no room). "make the active signal clickable ... it pops up like this is how
old the signal is": `sgOpen`; no age is written on the chart any more. B2/S2 never take the ring ("The active signal
right now is B3", with a B2 one candle newer); a B2 just after it shows once zoomed in ("there shouldn't be B2 there").
A B2/S2 count ends at any other signal: "B2 ×8" had joined one of 21 Dec to seven of July to September. When signals
fire is unchanged.

2026-12-23 (21:20 SAST) LABELS STAY AT THEIR OWN CANDLE (app.js v767, style.css v518). User, on US100 Daily: the active B3 "is placed
where B4 should be ... it's me telling me that B4 fired". The label fix of the same day moved a label past every candle
under its width, so the B3 of 18 Dec went below the 20 Nov low, to MA500. `sgPlace` now keeps a label within a few lines
of its own candle; where the only near place is on other candles it goes there, on a wider halo. Tops and bottoms never
stack over another one's peak ("10th, 12th, 11th" sat over the 10th): the highest top / lowest bottom shows first, the
rest once zoomed in. Checked on 874 charts, Daily and 3H, 0.3 to 10 px a bar: furthest label from its candle 342 px
before, 59 px after. The B4 touch rule is unchanged (user: "it actually did not touch it. So we can leave it").

2026-12-23 (21:15 SAST) THREE UNUSED FILES DELETED. No code change. User: "Yes, delete those three files": `DOCUMENTATION.md` and
`webapp/DOCUMENTATION.md` (an old version of the app, with old signal rules) and `EDGE_AUDIT_PHASE3.md` (a finished plan
from July). All are in git before this commit. Signal rules: `HOW_I_READ_THE_MARKET.md` only.

2026-12-23 (21:15 SAST) B2 AND S2 FIRE IN CLEAN TRENDS; BUNCHED ONES SHARE A LABEL WITH A COUNT. app.js v766. Rule version daily500-4h-v3. User: "Make B2 and S2 fire in clean trends".
`signals.add_signals(recover_above_all=True)`, passed by `workflow_signals` only (the older 3H `h3_` columns are unchanged):
the "above all MAs" branch now fires B2 when a pullback below MA50 has just been recovered. Before, none fired with the MAs in
order (0 of 4,946). Compared on 107 live charts: only B2/S2 changed; B2+S2 per chart per 252 candles 0.5 -> 6.0 on
Daily, 0.2 -> 3.2 on 3H. Golden: 558 new B2/S2, 6 moved. Labels, user: "if ... you find a
lot more congested together, just say B2 and then somehow indicate how many times has it fired" (instead of a switch):
B2/S2 within one label's width (their labels would overlap) of the newest of a bunch are one label there, "B2 ×4"; the latest has its age; B1/S1 between them
starts a new bunch; zooming in splits it. Until now only the most recent B2/S2 was drawn. `trend_context_feed._recent`
keeps 60 other events plus 60 B2/S2 in each chart (10 in the all-instrument file). The signal ledger restarts under the new version. Not changed: B3/S3 on a
candle that closes beyond all MAs. Not re-run: backtest / confidence_map.json (the workflow engine does not read it).

2026-12-23 (21:00 SAST) ONE SIGNAL-RULES FILE: `HOW_I_READ_THE_MARKET.md`. No signal change. User: does the file "for how I
look at the market ... stand alone?" It did not. Then: the rules now on the app "are the right ones", and rules that are
not active must go. Written from `workflow_signals.py` and `signals.py`. Deleted: `SIGNAL_RULES.md` and
`research/signal_decisions_2026-12.md` (superseded rules beside current ones); both are in git before this commit.
Found while writing: `signals.add_signals` tests `above_all` before B2/B3/B4, so B2 never fires with the MAs in order (0 of
4,946 Daily MA50 recoveries on 108 charts), and a B3 candle that closes above all three MAs is not marked (S side mirrors).
Not changed: the user's decision.

2026-12-23 (20:45 SAST) SIGNAL AND SWING LABELS: ONE RINGED LABEL, NOTHING ON TOP OF ANYTHING, NO BOLD. app.js v765,
style.css v517. User, with a US100 Daily screenshot (Signals and Swings both on): "I need just one to be circled", "the
signals and the other labels, they are on top of each other", "kill the bold for all labels", "The size is correct".
- The extra label: the ringed label skipped the "a run of one code is one label" rule, so the run's first label was drawn
  beside it (US100 B3 of 9 Nov next to the ringed B3 of 18 Dec). The active signal's run now keeps only the ringed one.
  Runs further back are still one label at their first bar; zoomed in, every signal shows.
- `sgPlace`: signals, coming signals and swings share one list of taken places, filled in that order (active first, then
  newest first). A label sits clear of the candles over its whole width, centred on its candle or just to its left or right,
  whichever is nearest. A swing label with no free place within three lines shows once zoomed in. Two coming signals at
  one level (a provisional cross) sit side by side.
- Weight 400 for `sg-lbl`, `sg-coming-lbl` and `sw-lbl`. Their halo was `--bg-card`, near black in the dark theme on a
  chart that is always light, which made them look bolder still: white now.
- Measured on the live bundles (Daily and 3H, 874 charts each, 0.5 to 5 px a bar): charts with overlapping labels at
  0.5 px went from 843 (Daily) and 862 (3H) to 0.
- Check: tests/signal_labels_test.cjs, run from app_smoke.cjs.

2026-12-22 (16:10 SAST) THE 11 US SECTOR FUNDS DELETED (889 -> 878). app.js v764, Instruments.txt.
User: "let's delete these sector indices completely. I don't use them. So delete them from the app and also remove them
from the list."
- #887-897 (group Sector Index, added 2026-12-09) are out of Instruments.txt; the numbers are not reused.
- `DELETED_INSTRUMENTS` in app.js hides them until the next hourly run and `wlPrune` takes them out of every watchlist
  (Edit list would otherwise show the bare names), with a heading they were alone under. Drawings on them are kept in
  the saved work. The `sectorIndexGrids` field stays valid in chart-preferences and the sync worker, unused.

2026-12-22 (16:00 SAST) WATCHLIST FILES. saved-work.js v7, style.css v516. User: "You can create this watch list for me."
A SwingPulseBackup with `listsOnly: true` and only `data.watchlists` loads through Saved work > Choose backup file and
offers "Add back only: <name>", with no Restore button. It carries no `channels`, so an app before v7 refuses it rather
than restoring an empty store. A list is matched by `id`, so the same file cannot add it twice.

2026-12-22 (15:45 SAST) SAVED WORK: RESTORE WORKS WITH POSITION DRAWINGS AND LARGE STORES; ADD BACK ONLY A WATCHLIST.
app.js v763, saved-work.js v6, style.css v515. User deleted a watchlist by mistake; Restore stopped with "Could not save a recovery
copy ... free browser storage" at 84% used.
- `validate` did not know the `pos` drawing (▲ / ▼ Position), so one of them made every backup, download and restore
  fail; and it stopped at 100,000 values, which 2,610 drawings and 832 KB of saved views come up against. `pos` added,
  the bound raised to 1,000,000 (the 5 MB file limit stays). The message now gives the real reason.
- The preview has "Add back only: <names>" when the copy holds watchlists the app no longer has: only those are added.
- The newest copy holding a watchlist deleted in the last seven days is not pushed out by later copies, and a reload
  with no change no longer stores a duplicate copy.

2026-12-22 (13:15 SAST) 15m MONTH GRID IN FOUR; A SWITCH PER SPLIT; YEARLY LADDER IN 24 / 36 ON 15m. app.js v762, grid-geometry.js v28,
chart-preferences.js v23. User: "Just split the month into
four." 15m only (`reelGridDivision` adds `split: 4`), with the Day / Week grids' switch. 15m's months are now real ones
(`gridGeometry.monthGrid`: the first bar of each month, SAST); the equal-year geometry put AAPL's December line on
2 December. Other timeframes' M grid is unchanged. The week stays in five: three parts
and no parts were both considered the same day and dropped (user: "the divisions of the five? That's what I want").
Day, Week and Month each have their own split switch (user: "there should be like a separate"): the row's `splitsOff`
lists the grids whose parts are hidden, synced; it replaces the one shared `split: false`.
YEARLY LADDER on 15m, both sets: a 10% gap in 24 (0.42%), on a currency in 36 (0.28%), twice 3H's 12 and 18 (user:
"everything that's a 12 from the 3 hour, on the 15, make it a 24. And then for 18 ... times 2"). Two tiers, `[12, 2]` and
`[18, 2]`: the 3H lines a little darker, and kept when the halves are too close to draw. Alerts stay on the 1H steps.

2026-12-22 (12:30 SAST) 15m CHART BACK, WITH LIVE BARS BETWEEN RUNS; DAY AND WEEK TIME GRIDS. app.js v761, grid-geometry.js v27,
chart-preferences.js v22, style.css v514. User: "how big
of a job is it to add a 15-minute time frame"; asked, a chart with live candles between updates and no signals: "Okay".
- `config.TIMEFRAME_TABLE` has a 15m row, first in the list: `signals: False` (no columns, alerts, trend read, ledger
  or backtest), built every hourly run by `chart_feed.build_15m`: `load_5m` in quarter-hour bars (`main._frame_15m`),
  no extra download, exact 50/250/500, `CARRY_MONTHS_15M` (2), capped at 6,000 bars, with a forming bar
  (`_forming_bar`, split out of `_attach_forming`). Own-feed instruments get load_1h's level fixes. Off
  `publish.RETIRED_CHART_TFS`.
- LIVE BARS: the run lands ~30-40 minutes into the hour, and a forming bar plus one bar from the live price cover only
  30 minutes, so the chart would stand still for ~45 minutes of every hour. The cron Worker's new `GET /bars?s=...`
  returns the last 24 hours in 15-minute bars (Yahoo 5m bucketed, Binance, Coinbase; 20 symbols a call). `app.js
  reelFillLiveBars` asks for the charts on screen once a minute and adds the bars newer than the published ones, with
  their MA points; the newest is the forming bar, which the live price moves. Display only.
- Level: moved by the median gap to the published closes both share (a future above cash, a Capital.com index against
  Yahoo's cash index), else by quotes.json `b`. Capital.com indices are filled only while their cash index prints and
  only with no hole; CHINA50 and SING25 have no Yahoo symbol (`y`), so theirs move with each hourly run.
- `reelLiveNextBar` looks back a whole day of bars for "traded this period yesterday" (40 bars is 10 hours on 15m).
- DAY AND WEEK GRIDS, 15m only (user, same day: "one block is daily ... divide it into four ... also have a weekly,
  where we divide by five", then "divide by five. Yeah. So with crypto, of course, you can go that route"). `DY` (the
  15m default) and `WK` in chart-preferences `choices`; 15m offers Day, Week and Month. `gridGeometry.dayWeekGrid`:
  real boundaries, SAST days and weeks from Monday, not the year's equal parts; 4 and 5 light lines' worth of equal
  parts of each block's OWN bars (a seven-day crypto week is in five too, 1.4 days each), on unless switched off
  (`split: false`, synced: saved-work-store). "Shade every other gap" alternates the blocks. 15m opens on ten days of a
  session market, 520 bars of a round-the-clock one.
- Removed: the 2026-09-29 migrations that copied 15m drawings and overlay settings onto 30m on every load; with 15m
  back they would have written each new 15m drawing to the retired 30m (app_smoke caught it).
- Ladders: 15m takes the hourly Yearly split by the existing rule, and saved Yearly ladders are switched on for it once
  per device (`ladderYearlyAddTfOnce`, shared with 3H). No split changed. Tests: fifteen_minute_checks.cjs (browser),
  chart_refresh_test, live_worker_test, four_hour_test.

2026-12-22 (04:40 SAST) SING25 GETS ITS QUOTE AND DAILY CHART; ONE CACHE-FILE NAME RULE. After #397 went live, SING25
had signals but no quote (quotes.json 886 of 887) and no Daily chart. `chart_feed._cache_name` kept its own copy of
the file-name rule, without ':' -> '_C_', so it looked for 'CAPITAL:SG25.parquet' while data_fetcher wrote
CAPITAL_C_SG25.parquet. It now returns data_fetcher._cache_path's name (one rule; publish_htf uses it too);
chart_cache's pickle names map ':' as well. capital_feed_test OwnTickerQuoteTests builds a SING25 quote (fails on the
old rule). Also app_smoke.cjs waits until the Alerts Filter and 3H | Daily switch both have a box: a null box failed
the release check on 2026-12-21 (#394) and stopped the production deploy of #397 until a re-run.

2026-12-22 (04:00 SAST) SG30SGD AND CHINA_NET REMOVED; SING25 (CAPITAL.COM SINGAPORE 25) ADDED. app.js v760,
Instruments.txt (890 -> 889). User, with 3H screenshots of both: "Remove these two. And add sing25".
- Removed: #41 ^STI SG30SGD (Straits Times; Capital.com has no STI) and #739 KWEB CHINA_NET (XM Index, 5 -> 4).
- Added: #898 `CAPITAL:SG25` SING25, Asia Index. The first instrument with no Yahoo listing: its ticker IS the
  Capital.com source, so `_full_download` sends every feed there, Daily included (DAY bars are stamped 00:00 UTC of
  their own date; none on weekends; history 14-16 years). `capital_feed.download(period='max')` is 25 years for
  daily (2 intraday). Name from publish.py OVERRIDES; its quote has no `y` (no Yahoo symbol to poll) and carries `oh`.
  On the US time grid with the other round-the-clock indices (`ROUND_THE_CLOCK_INDICES`; capital_feed_test counts
  every `CAPITAL:` ticker in). Without the secrets (local runs, publish-htf, signal preflight) it has no new data and
  the Weekly/Monthly job falls back to its Daily cache.

2026-12-22 (02:30 SAST) CHINA50 FROM CAPITAL.COM; "OPENS" FOLLOWS THE BROKER'S HOURS; ROUND-THE-CLOCK INDICES SHARE THE US GRID. app.js v759, freshness.js v9.
User: Capital.com's China 50 should replace CHINA50's source; screenshot at 02:19 SAST showed DAX, EU50EUR, SPAIN35,
FRA40 and NETH25 "OPENS 10:00" while DE40/EU50 were trading at Capital.com: "Do they still open at 10am".
- CHINA50: `config.CAPITAL_SOURCE['2822.HK'] = 'CAPITAL:CN50'`, checked before SGX_FRONT in `h4_ticker` (and the SGX
  candidates are no longer fetched while it is on). Same index: hourly returns 0.986 correlated with CN-Z26.SI over 301
  shared hours, level +1.2% over that contract; trades 01:00-08:30 and 09:00-21:00 UTC against the SGX day session's
  01:00-08:35 on Yahoo. The Daily keeps its 2822.HK history, scaled to CN50's level by `daily_level_scale`. Its quote
  has no `y` (the ticker is an HK$ ETF), so its Watchlist price moves with each hourly run.
- Not replaceable (tools/check_capital_feed.py --compare, 2026-12-22): SG25 tracks the STI at 0.958 but at 0.091 of its
  level (another index); HK50 is the Hang Seng (CHINAH correlation 0.756, level x2.97); no CHINAH, CAN60 or NQTW by any
  name or epic tried. Those and SA40 stay on Yahoo.
- `capital_feed.opening_hours` reads each epic's openingHours once a run (this week's, holidays included) as minutes
  of the UTC day from Sunday; quotes.json `oh`. `freshness.session` uses them before INDEX_SESSIONS, so SPAIN35 at
  02:19 SAST reads "Opens 09:00" and the DAX shows its quote age instead of "Opens 10:00". tests/freshness_test.cjs
  (the Christmas-week schedule), tests/capital_feed_test.py (spans, CHINA50 routing).
- Time grid and shading: every index drawn from Capital.com now shares the US indices' scope, as NI225 (on NKD=F)
  already did (user: "make all indices futures adjustable with us indices in terms of time and shades").
  `app.js ROUND_THE_CLOCK_INDICES` = NI225 + DAX, EU50EUR, UK100, FRA40, SPAIN35, NETH25, IT40, SW20, HANGSENG,
  AUS200, CHINA50 -> 'usIndices'; CAN60, SA40, NQTW, CHINAH, SG30SGD (exchange hours) stay 'euIndices'.
  capital_feed_test checks the list against config.CAPITAL_SOURCE; time_grid_test.cjs updated.

2026-12-21 (22:00 SAST) EU AND ASIA-PACIFIC INDICES FROM CAPITAL.COM (DORMANT UNTIL THE WORKFLOWS PASS THE SECRETS). User: the EU indices
"do not run like the US 100"; OANDA does not take South African residents, so a Capital.com DEMO account (FSCA-licensed
in SA) supplies round-the-clock index CFD prices. Secrets CAPITAL_API_KEY, CAPITAL_API_PASSWORD (the key's own password),
CAPITAL_IDENTIFIER (login email) added by the user on 2026-12-21.
- `capital_feed.py`: session (demo host, else live), markets, prices; mid of bid/ask; Yahoo-shaped frames; one shared,
  serialised session per run (10 requests/s limit; re-login on 401). Windows of `WINDOW_BARS` (990: a 999-bar span
  passes, 1,000 answers 400 error.invalid.max.daterange); a refused window is halved, an empty one (404) skipped.
  A cold start (two years of 1h, 60 days of 5m) measured ~75s an index at 500-bar windows; ~half that at 990.
  Prints no credential: the repo and its Actions logs are public. Every Capital.com key can trade; only GETs are made.
- `config.CAPITAL_SOURCE`: DAX, EU50EUR, UK100, FRA40, SPAIN35, NETH25, IT40, SW20, HANGSENG, AUS200 -> 'CAPITAL:<epic>'.
  `data_fetcher.h4_ticker` hands it out ONLY when the three secrets are set, so the 1H/2H/3H feeds and the 5m quotes move
  and the Daily stays Yahoo; without them (tests, golden, local runs) nothing changes. `_full_download` routes
  'CAPITAL:' sources; `_cache_path` writes ':' as '_C_'. quotes.json `y` stays the cash index (no Capital.com route in
  the live Worker).
- Measured 2026-12-21 (tools/check_capital_feed.py, branch-only probe workflow): DE40/EU50/UK100/HK50 ~23.3 bars a
  weekday, AU200 22.4, FR40 20.8 (00:15-21:00 UTC), SP35/NL25/IT40/SW20 14 (07:00-21:00 UTC). Hourly history >= 729
  days, daily >= 20 years. Level = the cash index: median hourly gap within 0.03% on all ten, so no FIVE_MIN_LEVEL_REF.
  Capital.com lists 20 indices in all (market navigation, 2026-12-21): none for CAN60, SA40, NQTW, CHINAH or the STI
  (SG25 is another index, ~1/11 of the STI's level). CN50 (China A50, 01:00-21:00 UTC) exists; CHINA50 keeps its SGX
  future until CN50's level is checked against it. NI225 already reads NKD=F round the clock.
- Turned on by a separate workflow PR (Claude does not merge workflow changes): the secrets go to publish.yml's and
  deploy-app.yml's data steps, and tests/capital_feed_test.py joins the test lists.

2026-12-21 (15:15 SAST) NEW LISTINGS GET CANDLE-ONLY CHARTS. app.js v758. User: "Show new listings with candles and
no MAs". ANTHROPIC (listed 2026-11-19; 21 daily bars, ~147 hourly) had no chart on any timeframe: `build_daily`
dropped a chart with no MA50, `build_1h/2h/3h` one with fewer than `MIN_RIBBON_LINES` (2) MAs, so 3H waited for
~250 3H bars (~mid-March 2027) and Daily for 50 bars (~3 Feb 2027).
- `chart_feed`: below those floors a chart now ships its candles and the MAs it has warmed (none under 50 bars; the
  MA50 alone on 1H/2H/3H between 50 and 249 bars), flagged `candles_only` (`CANDLES_ONLY`, `_candles_only`): no
  trend context, references, deep block or Weekly/Monthly overlay lines. Intraday ones keep the forming bar.
- Display only: `build_chart_feed` holds these apart from every after-step (markers, setup context, alerts, signal
  clusters, activity, trend read, `near`, `novol`, the M/Y forming candle) and adds them to the chunks as they are
  written. `stats['candles_only']` counts them; `stats[tf]` is unchanged in meaning.
- app.js `reelStockView`: a `candles_only` chart opens fitted to its own bars instead of the timeframe's opening
  frame. Daily's term frame (mid-2023 to 2030) put 21 bars in ~2% of the width (seen in the browser check before the
  fix). Once a listing passes the floor it is an ordinary chart and opens on the ordinary frame, so on Daily a
  50-bar chart is again a narrow strip of the term view until it has more history.
- Not changed: Monthly (needs 50 months for its MA50) and Yearly (needs 3 years), Weekly (activity strip only), signals,
  the golden snapshot. ANTHROPIC has one closed month, which is too few for a Monthly chart either way.
- Checks: `tests/hourly_test.py` `test_new_listing_gets_candles_without_mas` (every after-step file identical with and
  without the new listing; fails on the old code); `tests/new_listing_checks.cjs` from `app_smoke.cjs` (Daily and 3H drawn,
  no MA line, candles across >= 60% of the width; fails without the app.js change).

2026-12-21 THE 20 DEC TREND RULES IN THE ENGINE; COMING SIGNALS AND SWINGS ON THE CHART. app.js v757, style.css v513,
rule version daily500-4h-v2. User: "use your defaults" (window 20 Daily candles, top = high before closes below MA50,
no retest, band 3% Daily / 1% 3H). `workflow_signals.add_workflow_signals`: a close past MA500 is provisional for
20 Daily / 16 intraday candles; two closes back cancel it (B4/S4); B1/S1 on the candle where it stands, with
`trend_cross_at`; tops/bottoms and B5/S5 (`swing_signal`); `df.attrs` swings and coming. `trend_context_feed.frame_context`
passes them on (`from`, `swings`, `coming`; direction and `since` from the engine); `workflow_context` leaves swings
and coming out of the all-instrument file (size); `workflow_alerts` skips B5/S5. `chart_feed` places Daily `sg` at
`from`. app.js: `sgComingSvg` (grey, ringed orange, right of the last candle at the level), `swSvg` and a Swings switch
(`tfOverlay.swLbl`, off by default) under Signal labels; B5/S5 labels. Checked on Yahoo data: utilities 3H Nov-Dec 2026
gives S4 on 12 Nov, 17 Nov and 8 Dec (no B1/S1 flips), BTC Daily S1 from 17 Nov 2025 (known 7 Dec). Golden refreshed
(452 B1/S1 lost, 64 new, 158 new B4/S4 from cancels). Not re-run: backtest / confidence_map.json. Not changed: 3H
`h3_` columns (legacy engine). The signal ledger restarts under the new rule version.

2026-12-20 (23:50 SAST) THE ACTIVE SIGNAL IS RINGED GREEN ON THE CHART. app.js v756, style.css v512.
User, after a mock-up (claude.ai artifact "SwingPulse chart labels mock-up"): "the active signal ... circle it green", "The size
looks okay ... they don't look like they overpower the chart", "go ahead with building them, deploying them". `sgSvg`: the most
recent label of any code (`active`) gets `<rect class="sg-ring">`, a pill with rounded ends round the code, green, no fill;
it is never dropped by the run-of-one-code rule. Only when signal labels are switched on (unchanged, off by default).
Not built yet, waiting on the engine: the coming signals (grey, ringed orange, at their trigger levels) and the Swings
switch need the 20 Dec rules in the engine first (research/signal_decisions_2026-12.md rules 32-37), so a coming B1 or S5
matches what the engine will fire.

2026-12-19 (23:00 SAST) SECTOR, INDUSTRY AND INDEX TAGS UNDER THE NAME ON THE FULL-SCREEN CHART. app.js v755, style.css v511.
User: "Add an extra line below instrument name for sector and industry. And also need to see part of an index"; shown
three mockups, chose B (each on its own line, nothing cut), and real membership over the Index/Group column.
- Header: `chartSectorHtml` (Sector · Industry from the row) and `chartIndicesHtml` (tags) under `.cf-sub`. Tags come
  from `indices.json` (`indicesLoad`, fetched once at load); when they arrive after the chart was painted it is repainted,
  because `reelLayout` measures the header to place the readable frame.
- Why not the group: one group per stock, mixing indices and themes (JBL 'AI Infra' though in the S&P 500; NVDA
  'US30/US100' and in the S&P 500 too).
- `webapp/index_feed.py`: S&P 500, Nasdaq 100, Dow 30, DAX, FTSE 100, FTSE MIB from yfiua/index-constituents (Yahoo
  tickers; `BRK.B`, `BP/.L`, `BT/A.L` matched to `BRK-B`, `BP.L`, `BT-A.L`; matched within a market only). CAC 40, IBEX 35,
  TSX 60, ASX 200, SMI, AEX, OMX 30, OMXC 25, OBX from the group (`config.INDEX_GROUP_LABELS`, not refreshed). JSE and
  Japan get no tag (exchanges, not an index). A list under `INDEX_MEMBERS_MIN` stops the build; the live file stays.
- Built with every Monthly run (`publish_htf.write_indices`) and alone with `--indices-only`. On 2026-12-19: 512
  instruments tagged.
- Checks: htf_feed_test.py `IndexFeedTest`; app_smoke.cjs (sector line and tags). drawing_toolbar_checks.cjs starts its
  pan under the header: the taller header put its old start point under the header's rounded corner.

2026-12-19 (13:45 SAST) EVERY NON-US REGIONAL INDEX GOES WITH THE EU INDICES; THE NIKKEI WITH THE US. app.js v754. User: "the
non-EU or US also have to be added under the EU indices, except the Nikkei, because the Nikkei looks like it moves with the
US", then "It can just go with the US"; an interim grouping "until we find a solution like opening an Oanda" for
round-the-clock EU data. `INDEX_GROUP_SCOPES`: Asia Index and Africa Index read `euIndices` (CA Index since 13:00);
`INDEX_NAME_SCOPES`: NI225 reads `usIndices` (its intraday bars come from NKD=F, round the clock, like the US indices').
Sector, thematic and currency indices unchanged. Checks: time_grid_test.cjs, view_copy_browser.cjs (an Asian index follows
an EU grid change).

2026-12-19 (13:00 SAST) CANADA GOES WITH THE EU INDICES. app.js v753. User: "the Canadian indice should also be part of the
EU indice ... So it changes the way the EU changes". `INDEX_GROUP_SCOPES`: 'CA Index' (CAN60) reads `euIndices` for the time
grid, its splits, the shading swap and copies. The `caIndices` store field stays valid and unused (live for ten minutes).
Checks: time_grid_test.cjs, view_copy_browser.cjs (a Canadian index follows an EU grid change).

2026-12-19 (13:15 SAST) TIME GRID AND SHADING PER INDEX GROUP. app.js v752, chart-preferences.js v21, sync Worker. User:
changing an EU index's grid ("quarterly ... 9 months, or even a year") or shading must "only adjust on EU instruments and
not touch all the other indices"; "please add that".
- `reelGridScope`: indices read their own group: US, EU, Asian, Canadian, African, Sector, Thematic (XM) and currency
  indices (with USDX, `ladderIsCurrency`); an unlisted index group stays 'indices'. Copies use the same groups
  (`viewCopyScope = reelGridScope`), replacing the copy-only map of the 12:45 entry.
- `chart-preferences.js`: one field per group (`usIndexGrids`, `euIndexGrids`, ...); each reads the 'indices' row until set
  (`fromIndices`), so nothing moved on the split. The shaded-gap swap (`gridFlip`) reads the indices' swap likewise.
- Sync Worker `mergeSavedWork` keeps and merges the new fields (it lists them; unlisted fields were dropped).
- Checks: time_grid_test.cjs (group per index, USDX with the currency indices), saved_work_test.cjs and the Worker's
  saved_work_test.mjs (an EU edit leaves US and currency indices; groups sync), view_copy_browser.cjs (EU grid choice in
  the Grid menu leaves the US and currency indices on theirs).

2026-12-19 (12:45 SAST) COPIES STAY IN THE INDEX'S OWN GROUP; A FRAME SHOWING ZERO KEEPS IT. app.js v752. User: the EU
indices looked "thrown off" after copying from US100; told that a copy reached all 54 indices (their hand-framed currency
indices included) and that EU indices never fell near zero (EU50 from 1,765, data from 2007), they said "Go ahead" to both.
- `viewCopyScope`: indices copy within their group: US, EU, Asian, Canadian, African, Sector, Thematic (XM) indices, and the
  currency indices with USDX (`ladderIsCurrency`). Other markets as before (`reelMarketScope`). Strip: "Copy to other US
  indices · Daily charts".
- A source frame that shows the zero line (frame low <= 0, candles >= 0) is copied as multiples of the highest high
  (`zlo`, `zhi`): zero and the high sit at the same heights on every copy. Otherwise the candle-height spacing of 07:45.
- Found while checking, not changed: on 3H the US indices carry ~6.5 bars a trading day (~2,020 a year) and the EU ones 3
  (~755), so a copy by dates shows the EU charts with candles 2-3x wider. Daily is ~250 a year on both.
- Check: view_copy_browser.cjs (a US index reaches only the other US index, not the EU or currency one; zero and high
  at the same heights on an index far above zero).

2026-12-19 (08:40 SAST) YOUR WORK SAVES FIRST WHEN STORAGE IS FULL. app.js v751, saved-work.js v5. User, with a
screenshot of "This device could not save your last change (storage full or blocked)" on reopening the app: "build the fix
so my work saves first". Cause: the five local recovery copies (`sp-work-backups`) each hold every saved view and drawing
again, and copies to whole markets (2026-12-18) grew the views, so the ~5 MB filled and the work's own save was refused
(on every reopen, when the sync pull's merge saved the views).
- `storeWork`: a refused save drops the oldest recovery copy and tries again (`storeWorkFreeRecovery`), until it fits or
  none is left; only then the notice. The synced copy and the server's previous version remain as safety nets.
- `saved-work.js remember`: keeps fewer recovery copies (newest first) instead of none when five do not fit.
- Copied views are slimmer: no `tf` (the key has it) or `savedAt` (viewsMod has it); `top`/`bot` to 4 decimals.
- Checks: view_copy_browser.cjs fills the device with recovery copies, then Save and a copy still store without a notice
  (fails with the trimming switched off); saved_work_test.cjs keeps fewer copies on a full store.

2026-12-19 (07:45 SAST) COPIED FRAMES CARRY THE SOURCE'S SPACING. app.js v750. User, with two Yearly screenshots:
"Bitcoin is the way I want to see it. And then ETH is way too stretched ... the size of my candles". BTC/GBP was framed
0 to ~420k with its high (~100k) a quarter of the way up; ETH, copied from it, filled the height with its own candles (the
first copy fitted each chart's candles with a 5% margin). A "dates only" fix was built and dropped unshipped: Yearly's
opening fit is 'all', so it would have looked the same.
- `viewCopyFrame` now also measures the source's price frame as spacing around its own candles in the copied dates, in
  candle-heights: `top` = (frame high - highest high) / candle range, `bot` = (lowest low - frame low) / candle range
  (`viewCopyCandles`). Copies store them; `reelViewSeedPrice` puts the same spacing around each target's candles, so
  their candles take the same share of the height at any price. Copies made before this (no `top`) keep the 5% margin
  until copied again.
- Check: view_copy_browser.cjs serves TEST2 at ten times TEST's price; after a squeezed save, its spacing matches.

2026-12-19 (07:30 SAST) STORAGE USED IN SAVED WORK. app.js v749, style.css v510, saved-work.js v4. User, asking how much
room saving a chart frame across every instrument takes: "How's my memory going there?", then "I would need to see that" and
chose the in-app line over an R2 bucket report (R2 holds market data, not their saved work).
- Menu → Saved work has a "Storage used" section: this device's local storage used of about 5 MB (counted in characters, as
  browsers count it), split into Recovery copies (n), Saved chart views, Drawings, Watchlists and notes and Everything else;
  and the synced copy's size of KV's 25 MB per value, as last sent or read (`syncCopySize`, set in `syncPushNow` and
  `syncPull`, cleared on a user switch). At 80% the device line turns amber and says to download a backup and delete views
  or drawings no longer needed.
- Measured on 2026-12-19: one saved view is about 140 characters with its stamp; a copy to all 890 instruments on one
  timeframe about 128 KB; every timeframe on phone and laptop keys about 1.5 MB. The five local recovery copies
  (`sp-work-backups`) each hold the views again, so device use is up to six times the views' own size.
- `modules/saved-work.js`: `measure`, `formatSize`, `storageLines`; checks in tests/saved_work_test.cjs and
  tests/saved_work_browser.cjs.

2026-12-18 (22:20 SAST) COPY A SAVED FRAME TO THE MARKET. app.js v748, style.css v509. User: an option under the Save
button to save one chart's adjusted view across the other instruments of its group, "across instruments that have not been
adjusted, or override even the existing saved ones"; time carries over, price "maybe we can work that out later". Offered a
one-time copy instead of bringing back the "Same frame" switch (removed 2026-11-25); they chose the strip after Save, Energy
kept apart from Commodities, current timeframe only.
- After Save, a strip over the footer (`viewCopyOffer`, `#viewCopyStrip`): "Saved · Copy to other <Market> · <TF> charts ›",
  then "Only unsaved (n)" or "Replace all (n)", then "Copied to n charts · Undo". It closes itself (8s, 20s, 15s).
- Markets are `reelMarketScope`'s (Stocks, Indices, Energy, Commodities, Crypto, Currencies, Other); the source chart is
  never written. Keys are the device's own (`viewKey`, `|L` on the laptop workspace) on the strip's timeframe only.
- Each target gets an ordinary saved view, version 3 (`VIEW_COPY_V`): `start`/`end` DATES of the source's first and last
  slot, `from` (source name), no prices. It opens on those dates (`viewCopySpan`, so crypto and stocks show the same
  calendar span) and fits ITS OWN candles in them with the 'all' margin (`REEL_ALL_FIT_PAD`). Nothing stays linked: Save or
  forget on any chart is that chart's alone; to re-frame the market, save and copy again.
- Undo puts back each chart's previous view, or none. One local save and one sync for the whole batch.
- research/read_views.py lists v3 views with `copied_from` and leaves them out of the frame medians.
- Check: tests/view_copy_browser.cjs (the fixture served as two more stocks plus an Energy and a Metals market). It is not in
  a workflow yet: adding it to deploy-app.yml is a separate PR for the user (workflow files are theirs to merge).

2026-12-18 (late) SIGNAL LABELS BOLD BLACK. app.js v747, style.css v508. User: "for the labels use the black bold";
sizes tried on their picture: 27px "Too big", 18px "Smaller", then "The current size seems to be okay. But now it needs to be
black" and "I do not like the current colors". Labels stay 12px and are bold black (#111) for buys and sells alike; the latest
B2/S2 with its age is unchanged ("B2 · 135 days" on GOLD Daily). Look only: no signal rule changed.

2026-12-18 (latest) SIGNAL LABELS: CODE ONLY, NOT IN THE WAY; LATEST B2/S2 WITH ITS AGE. app.js v746, style.css v507.
User, with a picture of GOLD 3H labelled S1, S3, S3, "S2 - 2 days": "This is how I want my signal labels to be. Not
obstructing my view and since the b2 s2 fires a lot that can only show the current fired and its age days or hours."
Asked: 3H labels every setup-engine signal ("All except b2/s2 ... only show the most recent b2/s2 and its age"), the code
only like the picture, 3H and Daily.
- Source: on 3H, bundle.context.events (the setup engine the Alerts tab lists: B1-B4, S1-S4), no longer only the B1/S1
  markers (`sg`); Daily keeps `sg`, which is that engine's already. The labels switch is unchanged (off until switched on).
- Look: bold code, green buy / red sell, just under the low (buy) or over the high (sell), thin halo; no triangle, no MA name.
- B2/S2: only the most recent one of either, labelled with its age from its bar ("S2 · 2 days", "B2 · 5h").
- Not in the way: a run of one code on neighbouring bars is one label (at its first bar); a label that would cover another
  moves one line further from the candles. GOLD 3H on live data: six S3 labels piled up became three, as in the picture.
- Note: Signal clusters on 3H still count the B1/S1 chart markers (`sg`, h3_fires), the user's choice for clusters.

2026-12-18 (later) SIGNAL CLUSTERS FILLED IN. webapp/signal_clusters.py, chart_feed (signal_clusters.json),
config SIGNAL_CLUSTER_MIN, publish upload + /api/signal-clusters, app.js v745, style.css v506. User: "now let's fill in the
signal clusters with real data". Asked first: a Daily cluster is "6 or more" (3H stays 4+); the days run to the "next
opposite reversal"; a signal-cluster pick works alone ("No, cluster filter alone").
- A cluster: SIGNAL_CLUSTER_MIN (3H 4, Daily 6) or more instruments whose CHART MARKER (bundle `sg`) has the same code
  on the same bar (3H opening time, or Daily date). Built every hourly run from the chart bundles, so the history is what
  the charts hold. Measured on the published charts 2026-12-18: 3H 380 (B1 177, S1 203) back to Dec 2025; Daily 2,255
  back to Oct 2021 (B1 826, B2 21, B3 354, B4 92, S1 822, S2 15, S3 85, S4 40). ~128 KB gzipped.
- Each member: days to its next opposite reversal on that timeframe (any buy B1-B4 runs to the next S1, any sell to the
  next B1), or "open · N d so far". Each cluster: a reason line from the instrument list (the currency the pairs share and
  which way, groups, a sector held by half).
- The Filter's Signal clusters section: Off plus each code with its count; a pick shows that code's clusters (newest first,
  25 at a time), and charts opened from it swipe through the instruments shown ("S1 clusters · 3H"). Switching to 3H drops a
  Daily-only code. Tests: trend_context_feed_test SignalClusterTests, app_smoke.

2026-12-18 ALERTS: ONE FILTER DROPDOWN + SMALL 3H | DAILY SWITCH; CHARTS FOLLOW THE FILTER. app.js v744,
style.css v505, index.html (#alMenuFilter). User: "1 filter option which a drop down. And right next to it a switch
3h daily all in one line with the switch being smaller than the filter. Then the drop down should group same filter
by color using gray and no color then grey repeat", then "add the other signal clusters like b2, b3 and b4 and their
opposites" and "the chart flows according to the filter always".
- The four chip rows and the MA clusters pill are gone from the Alerts tab. One line: a Filter button (shows
  "Filter · N" when N filters differ from the defaults) and beside it a smaller 3H | Daily switch (3H first).
- The Filter menu (#alMenuFilter, body level like the Watchlist menus; app.js alMenuHtml) holds every filter in
  sections, grey and no colour in turn: Show, Instruments (only with lists), Daily main trend, 3H trend, MA clusters
  (with the width), Signal clusters, then Reset filters. Picks apply at once and the menu stays open.
- Signal clusters: listed, NOT yet selectable ("next step"): B1/S1 on 3H, B1-B4 and S1-S4 on Daily (3H has
  B1/S1 only). Their data is the next piece of work.
- An alert opens its chart with the Alerts tab's list behind it (openChartAt(..., listSet)): a swipe moves through
  exactly the instruments on screen, in that order; the reel bar reads "Alerts · 3H|Daily[ · filtered]" with the
  count. Checked on live data: Daily 82 rows -> 82 charts, 3H 154 -> 154, 3H + Main up 150 -> 150.
- Test: app_smoke (one line, switch smaller, menu sections, signal-cluster codes per switch, count, reset, the
  reel holds the filtered list when the data has alerts).

2026-12-16 (latest) YEAR GRID SPLIT INTO 3. app.js v743, chart-preferences.js v20, grid-geometry.js v26.
User: "for the yearly time grid, let's divide that into 3 as well, which is 4, 8, 12, 4 months." The split-into-3
switch (`thirds` on the grid row) now also shows under the Year (`Y`) grid: light, unlabelled lines at months 4
and 8 of each year, outside the shading; the year lines and Daily's bold term lines are unchanged. The Yearly
chart's own 10Y+ grids are not affected. Test: `time_grid_test` (half-year and year thirds).

2026-12-16 (later) 2H HIDDEN; 9-MONTH TIME GRID; HALF-YEAR AND 9M SPLIT INTO 3. app.js v742,
chart-preferences.js v19, grid-geometry.js v25, sync worker saved-work-store.
User: "hide the 2-hour app, but don't delete it. Then on the time grid ... add 9 months ... divided into 3",
then before the deploy "divide the half time grid into 3 as well ... 2 months, 2 months, 2 months". Asked: the 9M
split is "like a quarter into 3" (3 months each), counted from "January 2000", on "3H, Daily, Monthly".
- 2H: `hidden: True` in `config.TIMEFRAME_TABLE` (as 1H). Its chart is still built every run (`build_2h`,
  `chart/2H/`), so bringing it back is that one switch. A saved 2H chart, signal choice, Watchlist switch or Alerts
  chip opens on 3H. Drawings on 2H stay in its list.
- 9M (`M9`, button "9M", between H and Y): a line on every month that is a multiple of nine months after Jan 2000
  (Jan 2000, Oct 2000, Jul 2001, Apr 2002, Jan 2003, ...; Oct 2024, Jul 2025, Apr 2026, Jan 2027), labelled
  "Jul 2025", shading alternating block by block, on the equal-year geometry. Offered on 3H, Daily and Monthly
  (`LONG_GRID_TFS.M9`). The sync worker accepts `M9`.
- Split into 3: the quarter's thirds switch (`thirds` on the grid row) now also shows under H (light lines at
  months 2 and 4 of each half) and 9M (months 3 and 6 of each block). One flag per row, so it carries between
  Q, H and 9M. A bold Daily term line that falls on a 9M third stands as its own line (`permanent` no longer
  reuses a light split line).
- Tests: the browser checks that drew on 2H now draw on 3H; the browser fixture gives the 3H chart 1,600 more
  hours of the same hourly line (1,600 made only 33 3H bars once MA500 was warm); `time_grid_test` covers 9M and
  both new splits; `validate_hourly_release --live` expects 2H out of the live table and its chart still built.

2026-12-16 (15:45 SAST) SIGNALS MOVE TO 3H; 2H A CHART ONLY. app.js v741, trend-context.js v7.
User: "give the privileges of 2h to 3h signals and all". Answers to the questions asked first: "Move to 3H" (3H is
the one intraday signal timeframe; 2H keeps none), "Keep 2H as chart" (still in the menu, not hidden like 1H),
a 3H signal lasts "72 hours" (`config.SIGNAL_LIVE_HOURS['h3_']`, 24 3H bars, the bar count 2H's 48 hours had),
drawings that live only on 2H are left there ("Leave on 2H"), not copied to 3H.
- Engine: the 3H row of `config.TIMEFRAME_TABLE` has `signals`, prefix `h3_`; 2H has `signals: False`, no prefix.
  `main._compute_3h_state` (was `_compute_2h_state`) runs the intraday engine on `_frame_3h` (1H bars in 3-hour
  buckets from each session's open, finished bars only, the bars `chart_feed.build_3h` draws);
  `SIGNAL_LOOKBACK_3H` 40 (2H had 60: the same ~17 sessions); writes `h3_fires.json` (no `h2_fires.json`); the
  `h2_` columns are gone from `OUTPUT_COLUMNS`; row caches drop their `h2_fp` / `h2_state`. Golden pins 3H in
  2H's place (Daily and 1H frames byte-identical).
- Feed: `SIGNAL_TF_INTRADAY` is '3H' (derived from the table): B1/S1 markers, `events_by_tf`, workflow context,
  setups, entries and alerts are on 3H (`build_3h` has `context_tf='3H'`, `build_2h` none). On the live data of
  16 Dec, 3H charts covered 885 of 887 instruments.
- App: Alerts, Watchlist switch, setup cards and trend reads say 3H (all from `SIGNAL_TF`). A saved 2H Watchlist
  switch, Alerts chip or signal timeframe choice opens on 3H; a saved 2H chart stays on 2H. `LIVE_CHART_TFS`
  names 1H, 2H, 3H, D, M, Y (it read `SIGNAL_TF`, which would have stopped 2H's live bar).
- Unchanged: ladders (2H and 3H both take the hourly Yearly split; alerts read the 1H tiers), 1H (hidden, still
  computed). Confidence on 3H is the fixed intraday 'standard' (no 3H tier in `confidence_map.json`).
- Release checks: `validate_hourly_release.py` / `validate_workflow_release.py` expect 3H signals, 2H chart only.

2026-12-16 (15:25 SAST) REVERTED: CHART MA50 / MA250 / MA500 BACK TO SLOPE COLOURS. app.js v740, style.css v504.
User: "Reverse back", right after the all-black change below went out (#362). The three lines are again near-black
rising and red falling (`--reel-ma-up` / `--sell`); `--reel-ma-main` is removed. Versions bumped forward, not back,
so every device re-fetches.

2026-12-16 CHART MA50 / MA250 / MA500 ALL BLACK. app.js v739, style.css v503. User: "make the chart moving
averages black, but only make the 50, 250 and 500, make them all black."
- The chart's own MA50, MA250 and MA500 lines draw in `--reel-ma-main` (#000) whatever their slope; they used to be
  near-black rising and red falling, so the red roll-over read is gone from these three. Width and dots unchanged.
- Unchanged: the Yearly MA10 (still slope-coloured) and the other-timeframe overlay lines (Daily blue, Weekly
  purple, Monthly slope-coloured), the ribbon shade, bars and signals.

2026-12-16 (08:30 SAST) 3H CHART ADDED, AFTER 2H IN THE TIMEFRAME MENU. app.js v738, grid-geometry.js v24,
chart-preferences.js v18. User: "at a 3-hour time frame" / "Please add". Asked: "Chart only" (2H keeps the
intraday signals) and the forming bar "Yes, follow live".
- `config.TIMEFRAME_TABLE` has a 3H row between 2H and Daily: `signals: False` (no columns, alerts, trend read,
  ledger or backtest), `intraday: True`, `hours: 3`, `chart: 'run'`, built every hourly run by
  `chart_feed.build_3h`: `load_1h` in 3-hour bars counted from each session's open (`_frame_nh(df, 3)`, 3 bars a
  US session, the last a half hour), exact 50/250/500, `CARRY_MONTHS_3H` (12), capped at `BARS_BY_TF['3H']` 3,000,
  with a forming bar (`_attach_forming`). On Yahoo's hourly history: AAPL 745 bars, BTC-USD 2,920, GC=F 1,986.
- app.js: `barsLabel` (180 min a bar), `WL_TF_NAME`, `OV_TF_MS`, `OV_PROJ_DIV` (month), `REEL_FRAME_VIEW['3H']`
  (the 1H / 2H month frame), the time-line label in SAST, and `LIVE_CHART_TFS` (its forming bar follows the live
  price). grid-geometry.js: bold year lines as on 1H / 2H. chart-preferences.js: month grid by default.
- Ladders: 3H takes the hourly Yearly split by the existing rule (2026-12-12, every hourly timeframe takes 1H's:
  standard 12, currency 18), so no ladder split was changed. Yearly ladders saved before today were put on every
  timeframe by the 2026-12-12 once-per-device pass, which ran before 3H existed; `ladderYearly3hOnce`
  (`sp-ladder-yearly-3h-2026-12-16`) switches each one on for 3H once per device. Alerts unchanged (1H tiers).
- Tests: `four_hour_test.py` (3H session-anchored bars, forming bar, no context), `htf_feed_test.py` (table, app
  list, switch-off, chart only), and the ladder / timeframe-list browser checks now expect 3H.

2026-12-15 (09:20 SAST) B1/S1 RULES DECIDED, NOT CODED; FAILURE-EXIT STUDY. Research only, no app change.
New `research/signal_decisions_2026-12.md` holds every signal rule the user decided on 14–15 Dec that the engine
does not do yet (B1/S1 = MA500 cross; every cross is a change in trend, so S1 ends B1 and B1 ends S1; B1 also ends
at the first B2, S1 at S2; no separate exit and no 60-candle limit for B1/S1; the B3/B4 lifecycle, ATR touch and
sharp point from the 14 Dec session), plus what is still open. `research/b1_exit_study.py` and
`b1_exit_results.txt`: on 13 instruments since 2008, holding B1 until B2 with no exit let 30 of 249 B1s run more
than 15% against; of the exits tested, 10% beat 3 ATR, but the user chose the opposite MA500 cross as the end
("Copper is S1 since 11 Dec"), which needs no exit and costs many quick flips (450 of 611 B1s ended by S1).
B2 lifecycle (user, later the same morning): B2 ends at a B3, a B4, a close below MA250 or S1; no target, no time
limit; it fires again while the trend lasts (S2 mirrors). `research/b2_lifecycle_study.py` / `b2_lifecycle_results.txt`:
as a buy, B2 did no better than a random day in the same uptrend with any stop or target tried, so it is a marker,
not an entry. `research/b3_b4_study.py` / `b3_b4_results.txt`: B3 and B4 as decided did not beat a random day near the
same MA on average; the sharp close lifts B3's hit rate (45% vs 36%) but not its average. No decision taken. Re-run on all
867 instruments (`b3_b4_all_results.txt`, from the app's Daily chart history): same result with every target and stop.

2026-12-15 (01:20 SAST) MA LABELS ON SIGNAL CODES; SIGNAL LABELS ON THE CHART; DAILY | 2H SWITCH. app.js v737, style.css v502.
User: "Yes, add the MA labels"; "Add labels but with option to turn off as I like my charts clearly most of the times";
"Watchlist too, and drop the All view".
- `SIG_MA` / `sigName()` / `sigStack()`: a code shows the MA it fires at ("B3 · MA250", B1/S1 "all MAs"): signal chip in
  the detail sheet, instrument track record, similar-instrument badges, Market leaders tag, track-record sheet (MA on a
  second line), trend cards, notification list (second line), share text.
- Chart: `sgSvg()` draws the bundle's `sg` events (already published, never drawn before) as a triangle at the bar
  with "B3 · MA250", on Daily and the intraday signal timeframe. Switch "Signal labels" in the chart's grid menu,
  OFF by default, per device (`tfOverlay.sigLbl === 1`). These are the workflow engine's codes (B1/S1 = close across
  MA500), so MA500 whipsaws show; the user chose that knowingly.
- Watchlist: a Daily | 2H switch (`#wl2TfSwitch`, `wlUi.ttf`, which had no reader) sets the timeframe the signal
  filters read (Fired today, Any open signal, Buys, Sells). The 2H-only filters are offered in 2H mode only.
- Alerts: the "All · 2H setups · Daily" chips became a Daily | 2H switch; no All view (a saved 'all' opens on Daily).
- Fixed two Alerts chips that printed a literal "${SIGNAL_TF}" (single quotes inside a template).

2026-12-14 (23:55 SAST) CONTEXT RULE R2b REMOVED: IT MARKED EVERY DAILY B1 DOWN. config.py, SIGNAL_RULES.md 4a.
R2b lowered a Daily B1 one tier when `ma_order_score <= 5`. The threshold came from the edge audit on the old
20-MA ribbon (19 adjacent pairs, score 0-19). The ribbon is now MA50/250/500 (2 pairs, score 0-2), so the test
could not fail: on the live data all 10 Daily B1s carried "ribbon disordered -1" and all 10 read low, including
one with a perfectly ordered ribbon (2/2). User chose to switch it off rather than rescale it to `<= 0`, because
the -0.134R evidence belongs to a different ribbon and different fires. A replacement needs a fresh measurement
on 50/250/500. Still open: R2a, R3a, R3b, R4 and `confidence_map.json` (2026-09-09) were measured before the
ribbon changed too.

2026-12-14 (23:20 SAST) RELEASE FIX: THE LIVE READABILITY CHECK OPENS ABT. Test only, no app change.
With the Yearly fix below merged (#353), the main release stopped again at the release-check preview (22:54 SAST),
one step later: on 2H the check waits for the Yearly ladder's split lines (`.reel-ladder-daily`), which are drawn
only inside the visible price range. The chart was again ALGOUSDT (1/887 by then), whose Yearly ladder spans about
3.50 to 0.09, so on 2H only its 0% line was in view. Both failures came from the instrument, not from the build:
the live check measured whichever chart the live list opened on. Live runs now open ABT (long history) before
measuring; the fixture run is unchanged (TEST). First try (#354) asked for ABT before the chart screen had drawn
its own first chart; on the live data the screen's own opening won and it stayed on ALGOUSDT (stopped again at
23:09 SAST). ABT is now asked for after that first chart is drawn (fixture: opening another chart then holds).

2026-12-14 (22:50 SAST) RELEASE FIX: THE READABILITY CHECK'S YEARLY STEP NO LONGER NEEDS AN MA LINE. Test only, no app
change. The main release of #352 (long press: magnifier or time line) stopped before production at 22:40 SAST:
`chart_readability_browser.cjs` timed out in `toTf(page,'Y')` waiting for `.reel-native-ma`. The chart screen had opened
on ALGOUSDT (127/887), whose Yearly chart is drawn but has no MA10 (under 10 closed years). That step only weighs the
ladder, so on Yearly `toTf` now waits for the new chart's SVG instead; the other timeframes still wait for MA lines.
Which instrument it lands on follows the live list, which is why the release before passed.

2026-12-14 (22:20 SAST) LONG PRESS: MAGNIFIER OR TIME LINE. app.js v736, style.css v501. User: "Add a vertical line onto
the chart ... it's going to compete with the magnifying glass ... Tap 1 ... tap 2, and it switches ... 1 will be for the
magnifying glass, and the other one is to see time ... it must show me the year and the month".
- Single and double taps on the chart were already taken (tap: open / select a drawing; double tap: back to the newest
  bar), so the switch is a button (`.reel-press-mode`, act `press-mode`) in the corner where the price scale meets the
  date row: a magnifier icon, or a clock (white on black) in time mode. A tap flips what the long press shows. Full
  screen only, like the magnifier; kept on this device (`sp-press-mode`, default magnifier). Icons are CSS masks, not
  <svg>: checks find the chart as `.reel-chart svg` and expect one.
- Time mode (`reelTimeLineMove`): the same 450ms hold, no pan, no pinch, no tap on release (it reuses mode 'loupe',
  `pressKind` says which). A vertical line through the bar under the finger, snapped to bar centres, from the top of
  the plot to the date row, and that bar's date in a black pill on the date row (kept left of the price scale). Past
  the newest bar it reads the projected date, as a drawing anchor there does. Labels (`reelTimeLineLabel`): Yearly
  "2024", Monthly "Mar 2024", Daily "Thu, 14 Mar 2024", 1H / 2H "14 Mar 2024 · 21:00 SAST" (the feed's bar times are
  UTC). The magnifier's own reading is unchanged (UTC bar time).
- Test: tests/chart_time_line_checks.cjs (in app_smoke): the switch, line on a bar centre at the finger, date on the
  date row, follows the finger, no pan, Monthly / Yearly / 2H labels (2H in SAST), kept over a reload, back to the
  magnifier.

2026-12-14 (earlier that evening) MA SHADE STRONG AGAIN. app.js v735. User: "bring back the colors. I like that strong color".
- `RIB_MAX` back to 0.6 (Light / Medium / Strong ~21 / 39 / 60% fill), as in v733; v734's revert to 0.35 is undone.

2026-12-14 (later, undone) MA SHADE STRENGTH REVERTED. app.js v734. User: "Revert to the old colors on the shade. To strong".
- `RIB_MAX` back to 0.35 (Light / Medium / Strong ~12 / 23 / 35% fill), undoing v733's 0.6 the same evening.

2026-12-14 (later, reverted) MA SHADE STRONGER. app.js v733. User: "make the shade stronger".
- `RIB_MAX` 0.35 -> 0.6: Light / Medium / Strong fill ~21 / 39 / 60% (were ~12 / 23 / 35%). A device keeps its chosen
  step; each step is now stronger. The bars are drawn on top, so price still reads.

2026-12-14 (later) MA SHADE: FROM THE MA500 TO PRICE, PULLBACKS IN THE OTHER COLOUR. app.js v732. User: "the shade from
the 50 to go touch price ... let it pass and go touch price ... in between the 500-day moving average and ... the pricing",
then "those reactions they must give a shade of red between price and the [50] ... on the way down we need that bit of
red". Previewed on real data (AMZN, ADI, AXON, ABT, GOLD, NVDA, BTCUSD) and approved before release.
- The Grid menu's MA shade (renamed "Shade from the MA500 to price") is two bands. Trend = MA50 vs MA500, green above,
  red below, as before. Trend band, trend colour: from the MA500 to the side of each bar facing it (the low above the
  MA500, the high below), past the MA50/MA250. Reaction band, other colour: while price is on the wrong side of the MA50
  (pullback in an uptrend, rally in a downtrend), from the bar's facing side to the MA50. Once price is past the MA500
  too, only the reaction band is drawn. A bar straddling a line pins its band to it.
- Built per bar, with the MA50 and MA500 interpolated between the feed's MA samples (`b.ms`). Same classes, colours,
  strengths and per-timeframe switch as before. It used to span only the three MAs.

2026-12-14 (later) CANDLES AND GREEN / RED REMOVED. app.js v731, style.css v500. User: "Ok remove the colors and the
candle sticks".
- Back to black OHLC bars only, as before #345: the Bars / Candles choice and the Green and red switch are gone from the
  Grid menu, with `reelPriceStyle`, the `--reel-bar-up` / `--reel-bar-dn` tokens and tests/price_style_checks.cjs.
  The chart renderer's OHLC block is the pre-#345 code. A device's saved `priceKind` / `priceColor` is no longer read
  and drops out of `sp-overlay` at its next save.

2026-12-14 (later, superseded) BLACK CANDLES ALL SOLID. app.js v730. User: "make the black candles all solid".
- With Candles and the Green and red switch off, every body is filled black (one path, class `reel-candles`). Rising
  candles were hollow in v729. Green / red candles and both bar styles are unchanged.
- Test: price_style_checks reads one solid black body path and no hollow one.

2026-12-14 (earlier) CANDLESTICKS, AND GREEN / RED BARS AND CANDLES. app.js v729, style.css v499. User: "add candlesticks to the
charts, and then also for the bars that I already have, give me an option to change color to green and red ... all
black, which is currently, and then ... another switch that switches to green and red ... black, like I do have with the
bars, and then red and green for the candlesticks".
- Grid menu, under "Shade between the 3 MAs": a Bars / Candles choice and a "Green and red" switch (off = all black).
  Every timeframe, kept on this device (`tfOverlay.priceKind`, `tfOverlay.priceColor`), like the blue volume bars; not
  in the cross-device sync. Default is unchanged: black OHLC bars, the same single path as before.
- `reelPriceStyle()`; drawn in the OHLC block of the chart renderer, still one path per colour (the drag-speed reason
  in the comment there). Up = close at or above the open (no open: the close before). Candle body ~70% of a slot,
  never thinner than a bar's stroke; wicks stop at the body; open = close draws a flat line.
- Black candles: a rising candle is hollow, a falling one solid black (otherwise a black candle would not show which
  way it went). Green / red: both solid. Colours `--reel-bar-up` / `--reel-bar-dn`, the same pair as the last-price
  tag on the white chart. Blue on high volume still wins over either colour.
- Test: tests/price_style_checks.cjs (in app_smoke) sets all four and reads the paths; the choice survives a reload.

2026-12-12 (later) RELEASE FIX: THE LIVE CHECK RETRIES A PAGES SERVER ERROR. Test tooling only, no app change.
The main release of #343 (Daily overlay width, Position line weight) stopped twice: on the first run at the
release-check preview (06:35 UTC = 08:35 SAST), and on the one re-run after production was deployed
(06:43 UTC = 08:43 SAST). Both times `validate_hourly_release.py --live` got HTTP 500 on its first request,
3 s after the Pages deploy; the preview passed seconds later on the re-run. The loop already waited up to 60 s for
an old build but raised on any request error. Now a 5xx, a dropped connection or a timeout is retried every 5 s
until that deadline; a 4xx still fails at once. Tested locally against a server answering 500 twice, then the page.

2026-12-12 (later) DAILY OVERLAY AT THE WEEKLY / MONTHLY WIDTH; BUY / SELL LINE OF A POSITION THIN / MEDIUM / THICK.
app.js v728, style.css v498. User: "Make the daily overlay same size as monthly and weekly. Then the Sell and buy line
that fits in the half way point of channel needs an option it had before to make medium and bolder".
- `reelOverlaySvg`: the Daily overlay MAs are drawn at `wW * 1.6` (was `wW`), the Weekly and Monthly width; the dash
  follows the width. Colour and projection width unchanged.
- `posViewLineSvg`: the Buy / Sell line a Position carries (placed from ▲ / ▼, fitted to the channel half) takes
  Thin / Medium / Thick, 5 / 9 / 16 units (`REEL_VIEW_W`, as the plain marker); the dot stays wider than the line.
  Thin until one is picked. The choice is the drawing's `strokeWeight`, set by the usual `draw-weight` buttons, now
  shown at the top of the Position tab ("Line", `.reel-pos-linew`) on a Position that has the line. A hidden Position's
  line keeps its weight.
- Test: chart_view_mark_checks picks Medium and Thick on each side and reads 9 and 16 units.

2026-12-12 (later) SIGNALS MOVE TO 2H; 1H HIDDEN IN THE APP. app.js v727, trend-context.js v6.
User: "hide 1h on the app and keep the 2h active bar updated. And the signals move to 2h". Answers to the
questions asked first: 1H signals "Keep hidden" (still computed, `h1_` columns and `h1_fires.json` kept, not in
the app); a 2H signal lasts "48" hours (`config.SIGNAL_LIVE_HOURS['h2_']`, wall-clock hours, 24 2H bars);
drawings that live only on 1H are left there ("leave hidden on 1"), not copied to 2H.
- Engine: the 2H row of `config.TIMEFRAME_TABLE` has `signals`, prefix `h2_`, `hours: 2`; 1H has `hidden`.
  `main._compute_2h_state` runs the intraday engine on `_frame_2h` (1H bars in 2-hour buckets from each
  session's open, finished bars only); `SIGNAL_LOOKBACK_2H` 60; writes `h2_fires.json`. Golden pins 2H.
- Feed: `config.SIGNAL_TF_INTRADAY` ('2H') is the one intraday signal timeframe: the chart's B1/S1 markers,
  `events_by_tf`, workflow context, setups, entries and alerts read it (`chart_feed`, `trend_context_feed`,
  `setup_context`, `alerts_feed`, `server.py`). The 1H chart is still built, without signals or context.
- App: `SPTrendContext.SIGNAL_TF` / `SIGNAL_PREFIX` from the page's table (its script now loads before the
  modules); Alerts, Watchlist filters, setup cards and trend reads say 2H; a saved 1H chart, Alerts chip or
  Watchlist setting opens on 2H. `LIVE_CHART_TFS` has 2H, so its forming bar follows the live price.
- Confidence on 2H is the fixed intraday 'standard' (no 2H tier in `confidence_map.json`); alerts' "1h"
  follow-through horizon reads the next 2H bar.

2026-12-12 RELEASE FIX: THE READABILITY CHECK WEIGHS THE LADDER ON YEARLY. Test only, no app change.
The main release of the Yearly-only ladders (#339) stopped before production at 03:21 SAST:
`chart_readability_browser.cjs` (run only on main, against the release-check preview, so PR CI never ran it)
picked the Ladder tool on the 1H chart, where it no longer exists. The check now weighs the nine other tools
on 1H, asserts no Ladder tool there, weighs the ladder on Yearly, and after Expand compares the ladder's 1H
split-line width (`.reel-ladder-daily`, wider by design) with the same line before expanding. A new `toTf`
waits for the NEW chart after a timeframe switch: `ready()` alone passed on the old chart still showing.
Run this check locally before changing ladders or drawing tools.

2026-12-12 ONLY YEARLY LADDERS; MONTHLY AND DAILY LADDERS DELETED. app.js v726, drawing-toolbar.js v23.
User, after "How many ladders are there" (Daily, Monthly, Yearly): "Remove last two", and asked hide or delete:
"Delete". Applies to both ladder sets (the standard and currency splits of the Yearly ladder are unchanged).
- New ladders are drawn on Yearly only (`LADDER_DRAW_TF`): the Ladder tool is offered there alone (drawing-toolbar
  `ladderToolOn`), `channelAdd` refuses one elsewhere, and the Daily-ladder branch of `channelAdd` is gone.
- `ladderMonthlyDailyDeleteOnce` (`sp-ladder-md-delete-2026-12-12`, after a sync pull like the other ladder updates,
  after `ladderYearlyAllOnce`): deletes every Monthly ladder (`home: 'M'`), every Daily ladder (`ladderIsDaily`) and
  any other non-Yearly ladder SHOWN on the Daily or Monthly chart, with all their linked copies. A linked drawing's
  hidden copy in the D / M list does not count (a ladder drawn on 1H and linked to 2H is kept). Saved like any edit,
  so it reaches the other devices. Yearly ladders and ladders drawn on their own on 1H / 2H are untouched (no new
  ones of those can be drawn).
- Sync worker `ladder-alerts.js` `isMonthlyOrDailyLadder`: those ladders no longer alert, so a blob not yet updated
  by a device sends nothing for them. Yearly and 1H / 2H ladders alert as before.
- Left in place: the older once-per-device ladder updates (cleanup, dashes, Monthly passes); their results are now
  deleted by this one. `LADDER_HOME_SUB.M` / `LADDER_SUB_BY_TF` remain for the code that reads them.
- Tests: `ladder_daily_sub_checks` became `ladder_alert_labels_checks` (no Ladder tool off Yearly; bell and 1H labels
  on a Yearly ladder); `ladder_cleanup_checks` became `ladder_md_delete_checks` (the delete); `ladder_monthly_sub_checks`
  removed. Moves, dash, scale dot, zero scale, zoomed-in, offset, hidden copy, the drawing toolbar and the desktop
  workspace now draw on Yearly. The scale-dot check drags toward the plot's middle (on Yearly the dot sits near the
  top); the toolbar's "0" check asserts the scale leaves the "0" window (Yearly frames the whole ladder, now on 0).

2026-12-12 YEARLY LADDERS ON 2H, SPLIT AS ON 1H; ON EVERY TIMEFRAME AS STANDARD. app.js v725.
User: "The 1h split for 10% yearly should apply across all hourly time frames" (after a BTCUSD 1H screenshot with
a Daily ladder's 2% steps and a Yearly ladder's 0.83% steps on top of each other, and asking whether 2H had added
ladders to 1H / Daily: checked in the browser on the live 2H build, it had not).
- `LADDER_HOME_SUB.Y` / `LADDER_HOME_SUB_CCY.Y`: every intraday timeframe other than 1H (from the table, today 2H)
  takes 1H's tier: 12 on a standard instrument, 18 on a currency. So a new Yearly ladder shows on 2H too.
- User, next: "as a standard yearly ladder should show on all timeframes with its splits". `ladderYearlyAllOnce`
  (`sp-ladder-yearly-all-2026-12-12`, after a sync pull like the other ladder updates): every saved Yearly ladder is
  switched on for Yearly, Monthly, Daily, 2H and 1H, including ones with a timeframe switched off before;
  channelSave copies it onto 2H. Its chips still turn any off afterwards.
- Unchanged: Daily and Monthly ladders stay off 2H; 1H itself; the ladder alerts (sync-worker reads the 1H tiers).
- Tests: `ladder_yearly_checks.cjs` measures the split on 2H (12, currency 18) and a new ladder's `tfs`;
  `ladder_yearly_hourly_checks.cjs` (app_smoke) checks the once-per-device update.

2026-12-11 2H CHART BACK, UNDER 1H IN THE TIMEFRAME MENU. app.js v724, grid-geometry.js v23.
User: "added to our time frame ... at a 2 hours time frame". Asked, as 2H had been removed twice (2026-11-02 and
2026-11-20, "2 and 4h will never be used ever again"): "Chart only" and "Drop-down under 1H". 4H stays removed.
- `config.TIMEFRAME_TABLE` has a 2H row between 1H and Daily: `signals: False` (no columns, alerts, trend read,
  ledger or backtest), `chart: 'run'`, built every hourly run by `chart_feed.build_2h` (restored from #236):
  `load_1h` in 2-hour bars counted from each session's open (`_frame_nh` -> `main._resample_4h(hours=2)`, 4 bars a
  US session), exact 50/250/500, CARRY_MONTHS_2H (12), capped at 4,400 bars, with a forming bar (`_attach_forming`).
- `publish.RETIRED_CHART_TFS` no longer lists 2H (4H stays on it), so its R2 folder is kept.
- "Under 1H": the header timeframe bar the 20 Nov drop-down hung from was removed on 2026-11-29, so 2H is listed
  straight after 1H in the chart's own timeframe pill menu and in its ‹ › order (1H, 2H, Daily, Monthly, Yearly).
  No `group` flag or header menu code came back.
- app.js: `barsLabel` (120 min a bar), `OV_TF_MS`, `OV_PROJ_DIV` (month) and the opening frame
  (`REEL_FRAME_VIEW['2H']`: the 1H month frame). grid-geometry.js: bold year lines on 2H as on 1H.
- Not extended to 2H (ask first): live-price following of the last bar (`LIVE_CHART_TFS`), ladder splits (no
  `LADDER_HOME_SUB` tier, so new ladders do not show on 2H; which ladder set would be asked), Alerts and Watchlist.
- Tests: `four_hour_test.py` (2H session-anchored bars and forming bar, no 4H), `htf_feed_test.py` (table, app list,
  prune list), `yearly_chart_checks.cjs` (timeframe list), release validator (2H chunk for the checked instrument,
  ribbon, no signals, bar spacing; 2H in and 4H out of the live table). `chart_tf_step_checks.cjs` now ends on 1H
  explicitly: its last step (‹ from Daily) used to land on 1H by chance, and the ▲ / ▼ and Position checks after it
  open on the saved timeframe; on Daily or 2H the fixture's TP fell off-scale and they failed.

2026-12-11 (later) ▲ / ▼ PLACE ONE TOOL: THE BUY / SELL LINE WITH ITS TP AND SL. app.js v723, style.css v497.
User, with a GOLD Daily screenshot of a Sell Position (SL / SELL / TP labels circled): "What do you mean... this should be
embedded with the buy ans sell buttons". The Line / Position menu from earlier the same day (v722) is gone.
- One tap on ▲ / ▼ places a Position (`channelAdd(name, host, 'pos', side)`) that carries the Buy / Sell line on its
  entry: `vt0` / `vt2` (the line's ends, fitted to the channel half as for the plain line: `reelDefaultView`), `made`
  and `tf`. Draw opens on its Position tab, as before. The Position now starts at the newest bar of the whole bundle
  even when the chart is panned back (`reelDefaultPos(b._src || b)`), the same bar as the line.
- `posViewLineSvg`: the line is solid, Thin (5 units), green for a buy and red for a sell, read from the target, so
  Flip recolours it; a dot on the bar it was placed at. It rides the entry price when the entry is dragged; its ends
  keep their dates. The dotted full-width entry, TP and SL lines and their labels are unchanged.
- Positions count as trades in the Watchlist (`drawTradeSide`): the Buy / Sell tag, "My Buy / Sell markers" scopes and
  the sheet's delete button, now "Delete Buy / Sell trade(s)", which removes Positions too.
- `research/grade_views.py` grades a Position placed from ▲ / ▼ (`vt0` and `made` set) like a marker, side from its
  target.
- The plain Buy / Sell line (no TP / SL) is still in the Draw grid's Buy / Sell tiles.
- Hide positions (user: "And i should have the option to hide like i did before but still keep the green and red line
  in the channel"): hidden, a Position draws only its Buy / Sell line (`reel-pos-hidden-line`, no labels, tags or
  handles, not tappable); the "N position(s) hidden · Show" tag and the switch are unchanged. Positions placed before
  this have no line, so they still vanish completely when hidden.
- Tests: chart_view_mark_checks taps ▲ and ▼ (entry, TP, SL and a Thin coloured line with its dot; no menu) and keeps
  the 4 : 6 channel-half check on the embedded line; position_checks places from ▲ / ▼ and asserts a hidden
  Position keeps its line and loses its labels.

2026-12-11 BUY / SELL LINE FITTED TO THE CHANNEL HALF; POSITION MOVED ONTO THE ▲ / ▼ MENUS. app.js v722, style.css v496,
drawing-toolbar.js v22. User, with a GOLD Daily screenshot (a green buy line across a falling channel): "Can the line for
sell and buy fit perfectly inside the channel in the half side where price is and can the option with the pt and sl be
[moved] with this buttons of buy and sell and removed from the drawing menu", then "Small menu: Line or Position" when
asked what a tap on ▲ should do.
- Fit: a Buy / Sell line (header menu or the Draw grid's Buy / Sell tiles) placed while the latest close is inside a
  channel shown on that chart runs from where that price meets the channel's middle line to where it meets the edge of
  the half the price is in (`reelViewChannelFit`; top half above the middle, bottom half below). The ends are stored as
  exact interpolated dates (`reelDateAtIndex`), not snapped to a bar, so they sit on the lines at any zoom. Where
  channels overlap, the narrowest one holding the price wins. No channel holding the price, or one too flat to meet it
  within a bundle's length: the old short line centred on the bar (6% of the visible bars each side). The line is fitted
  when placed only; moving the channel later does not move it.
- ▲ and ▼ each open a two-item menu (`viewMarkBtns`, a `.cf-actions-more` so the header's open/close rules apply):
  "Buy line" / "Buy position · TP / SL" (and Sell). The position item is `channel-add` with `kind: 'pos'`, as the Draw
  tile was, so it opens Draw with the Position tab showing.
- The Draw grid no longer has "Buy pos." / "Sell pos."; a selected Position is still edited from Draw ("Adjust").
- Tests: chart_view_mark_checks opens each menu (a line and a position offered, closes on a pick) and, in its own
  browser context, places a buy line in a falling channel built so the dot must split it 4 : 6; position_checks places
  both sides from the header and asserts no Position tile in the Draw grid; drawing_toolbar_checks' tile list drops
  them.

2026-12-09 11 US SECTORS ADDED AS SPDR SECTOR FUNDS, NAMED BY SECTOR (879 -> 890). app.js v721, Instruments.txt.
User: "Are there sector indices from yahoo finaces?", then "Add but name them by sector. But confirm if thier chart
are close?" (after being told the indices have no history and what the SPDR funds are).
- Yahoo serves only the latest quote for 10 of the 11 S&P 500 sector indices (^SP500-15 to -55, ^GSPE; ^SP500-10 is
  not found); only ^SP500-60 (Real Estate) has history. The Dow Jones US sector indices (^DJUSxx) and S&P Select
  Industry indices (^SPSIxx) are the same. So each sector is its Select Sector SPDR fund.
- Added #887-897, group Sector Index, section "US SECTORS — SPDR SECTOR FUNDS": ENERGY (XLE), MATERIALS (XLB),
  INDUSTRIALS (XLI), CONS_DISC (XLY), CONS_STAPLES (XLP), HEALTHCARE (XLV), FINANCIALS (XLF), TECHNOLOGY (XLK),
  COMM_SERV (XLC), UTILITIES (XLU), REAL_ESTATE (XLRE). The sector column is the canonical sector; the group ends in
  "Index", so asset_class_of() gives Index: they are scored as indices and the rotation wheel and radar count them
  under Index, not inside their own sector. Not in main.compute_flow_volumes' REGION_MAP (that sums index volume by
  region; adding them would count S&P 500 volume twice). app.js GP_REGION_MAP puts the group under Americas.
- `data_fetcher.fetch` and `fetch_hourly` run on all 11 before merge: daily from 2013-12-10 (XLRE 2015-10-08, XLC
  2018-06-19, 2130 bars), last bar 2026-12-08; 1H current.
- Fund vs index: XLRE vs ^SP500-60 over 10 years: daily return correlation 0.995, same weekly direction 98% of weeks,
  price change 10y +40.8% vs +47.0% (1y +8.2% vs +9.4%). The other ten could not be compared: no index history on
  Yahoo, and the fund pages (ssga.com, sectorspdrs.com) are not reachable from the Claude sandbox. The funds track
  the Select Sector indices, which hold the same S&P 500 stocks with single-stock weight caps; the caps matter most
  for TECHNOLOGY (XLK) and COMM_SERV (XLC).

2026-12-08 (night) POSITION: SL / TP PRICES ON THE PRICE SCALE, SOFT BOX BEHIND THE LABELS. app.js v720, style.css v495.
User, with a GOLD 1H sell screenshot (MA lines and candles crossing the plain labels): "Maybe we need a shaded
background" → "Behind the text"; then "Can the sl and tp price be on the price line itself?" → "On the right scale";
then "Yes the last image it fine".
- Each label (TOTAL, entry, SL, TP, add-ons) has a soft see-through white box behind it (`.reel-pos-bg`, white at
  .82, the old pill shape). Text stays coloured and regular weight; no outline on the label text.
- SL and TP prices are tags on the right-hand price scale (`posAxisTagsSvg`), red and green, shaped like the
  live-price tag, under it, outside the plot clip; not drawn while Positions are hidden or off-scale. On overlaid
  charts the axis halo takes the tag's colour, as for the live-price tag. The SL and TP labels drop the price
  ("SL · −R522.79", "TP · +R16,119.25"). The entry keeps its price in its label (no entry tag).
- Tests: position_checks asserts a box per label (see-through white), SL and TP tags with their prices, and no price
  repeated in the SL / TP labels.

2026-12-08 (evening) POSITION LINES ACROSS THE WHOLE CHART. app.js v719. User: "The lines for the tool can run
across", then "Full width" when asked whether that meant the lines or the labels.
- Entry, target, stop and add-on lines now run from the plot's left edge to its right (`reelPosSvg`: `xa = L.x0`);
  they used to start at the bar the Position was placed on (`d.t`), so a new one was a short stub at the right.
- The drag handles keep their fractions along the line, which now puts them on the left, clear of the labels.
- Test: position_checks asserts every Position line starts at the same x near the left edge.

2026-12-08 (later) POSITION: PLAIN COLOURED LABELS, DOTTED LINES, NO SHADING, "ADJUST" BUTTON, HIDDEN TAG. app.js v718,
style.css v494, drawing-toolbar.js v21. User, with a BTCUSD 1H sell screenshot: "The adjustments for this tool are
hard to find. And also removed the background and keep the text size but change text colours. [Blue] for entry, red
for sl and green for tp. And remove the percentage on the text and also remove the highlights in between the entry tp
and sl and use small dotted lines", then "don't make text bold" and "when this tool is hidden how will i known on the
chart and how can i unhide ?" ("Yes add the hidden tag and deploy all together").
- Labels: no pill; regular-weight text in the line's colour (entry #2563eb, TP #15803d, SL #dc2626, TOTAL #111827) at
  the same size and with the same stacking. The transparent tap area that opens the Position tab is kept.
- The SL label no longer shows "(x.x% )" of the balance; the Position tab still does.
- The shaded profit and loss zones (`.reel-pos-zone`) are gone. Entry, target and stop are small round dots
  (`stroke-dasharray: 0.5 6`, round caps); add-on lines stay dashed so they read apart from the first trade.
- The drawing bar's fold control reads "Adjust" for a selected Position on every screen (phones hid the drawing's
  name, leaving an unlabelled icon), blue while the settings are folded.
- Hidden positions: a chart with any Position shows "N position(s) hidden · Show" at the top of its plot
  (`posHiddenTagHtml`, an HTML button after the SVG, act `pos-show`); a tap shows them all again. The chart's
  pointerdown ignores it, so the tap is not a pan. Hide is still all charts, per device.
- Without a pill, a line or drag handle can cross a label where the lines sit close together.
- Tests: position_checks asserts no zones or pills, regular weight, the three text colours, no % on the labels, dotted
  lines, a visible "Adjust", and the hidden tag (its text, a real tap showing the Positions again, then gone).

2026-12-08 POSITION: BUY OR SELL CHOSEN WHEN PLACING. app.js v717, drawing-toolbar.js v20, drawing-icons.js v3.
User: "Position tool only gives the buy option does it have the sell?", then "Add a Buy/Sell choice when placing a
Position". Every new Position started as a buy; a sell needed the Flip button inside the Position tab.
- The Draw grid's single "Position" tile is now two: "Buy pos." and "Sell pos." (three lines with an arrow up or
  down). Both add `kind: 'pos'`; the button's `data-dir` is passed through `channelAdd` and `reelDefaultDrawing` to
  `reelDefaultPos(b, dir)`.
- A sell starts at the latest close with its stop just above the last 20 bars' high and its target twice as far below
  (the mirror of the buy, which uses the 20-bar low). Flip buy/sell stays in the Position tab for changing side later.
- Stored drawings are unchanged (no side field: the direction is still read from target vs entry).
- Tests: drawing_toolbar_checks lists the two tiles; position_checks places a buy as before, then a sell and checks
  it is labelled SELL, its target is below the entry and its stop above.

2026-12-06 (night) FOREX LIST FROM THE FOREX CLASS; TOP BAR SOLID AND SHARPER. app.js v716, style.css v493.
User, after the AI list landed: "Good now do one for forex and then let's do something to make this clearer" (an iPhone
screenshot with the top bar circled), then "It's blurry… leave everything as is just make it clear somehow".
- Forex: `wlForexCopyOnce`, the same run-once copy as the AI list (both now go through `wlCopyOnce(key, mark, list,
  sections)`). The list named Forex (made if none) becomes all 57 pairs of the Class Forex (asset class Currency), in
  Majors 7 / EUR crosses 6 / GBP crosses 5 / Other crosses 10 / Scandinavian 5 / Exotics 24, read from each pair's
  Instruments.txt industry. Own done-mark `wlStore.fxCopy`; zabs only; after a good pull. The test is renamed
  `tests/list_copy_browser.cjs` and covers both lists; it fails when the Forex mark is ignored.
- Top bar: same content, same layout. In the screenshot the date, the 39 alert badge and the logo were soft and faded
  while the list below was sharp; a headless Chrome render of the live page is sharp, so it is Safari's drawing. The
  bar was frosted glass (`backdrop-filter: blur(30px) saturate(180%)`, which Safari draws as its own layer, as with the
  chart bars on 2026-11-14). Now solid in the same colour (white 80% over the page = rgb(253,253,252); dark
  rgb(10,10,11)). Also: the date in the primary text colour at weight 700 (was the secondary grey), the alert badge
  20px with a .68rem count (was 18px / .6rem), and a crisp 1px shadow under the logo instead of a 14px gold glow.
  The bottom bar keeps its blur (not asked). Not checkable off an iPhone; app_smoke.cjs now asserts the top bar has
  no backdrop blur and a solid background.

2026-12-06 (evening) THE USER'S AI LIST BECOMES A COPY OF THE AI GROUP, ONCE. app.js v715. User: "No the AI in the
class make a copy of it and replace one under list that will be editable". Their own list named AI lives in the sync
blob, which cannot be written from a Claude session (the Cloudflare token has no KV access), so the app does it:
`wlAiCopyOnce` runs with the other run-once fixes after the startup pull. It replaces the items of the list named AI
(any case; made if none exists) with every instrument in the Class group AI (`WL_GROUP_MATCH.ai`), under divisions
AI Semi / AI Infra / AI Energy / AI Theme / AI in other groups. Other lists are not touched. A snapshot: the list is
the user's to edit and does not follow the group afterwards.
- Only for sync user `zabs`, only after a good pull, only once: the done-mark is `wlStore.aiCopy`, inside the synced
  watchlist store, so a second device pulls the mark with the store and does not replace the list over later edits.
  The server keeps the previous blob at `zabs:prev` (`/sync/backup`) if the old list is wanted back.
- Test: `tests/ai_list_copy_browser.cjs` (real app, sync Worker in memory): copy and divisions, other list untouched,
  mark synced, a second device keeps an edit made after the copy, hemi untouched. It fails when the copy is off, when
  the mark is ignored and when the user check is removed. Not in a workflow (adding it needs a reviewed workflow PR).

2026-12-06 (later still) AI GROUP FIXED AND 24 AI INSTRUMENTS ADDED (855 -> 879). app.js v714, Instruments.txt.
User: "What ai instruments am I missing? Infrastructure semis and neos?", then "check my watch list called AI, if it
has all the AI instruments. If not, please edit and add them all", and "Both" (the built-in AI group and their own
list).
- The Watchlist's AI group was `matchesSearch(d, 'ai')`, so it took every row whose name, group or industry holds the
  letters "ai": on the live data 60 real AI rows plus 90 others (all of SPAIN35, every "Retail" industry, railroads,
  airlines, Blockchain, Air Liquide, AIG) and none of NVDA, AMD, AVGO, MU, ARM, ASML and the other core names, which
  sit in index groups. Its alias `'us100 us100'` / `'nyse nyse'` terms match nothing since sectors were normalised.
- Now `WL_GROUP_MATCH.ai`: every row of the groups AI Theme, AI Semi, AI Infra and AI Energy, plus `AI_ALSO` (35
  names in other groups: chips and chip equipment, AI servers and networking, hyperscalers and PLTR, SOFTBANK,
  IREN/WULF/HUT/GALAXY, CEG, ETN, EQIX, AI_INDX). 119 rows. The typed search is unchanged.
- Added #863-886, section "AI SEMIS, SERVERS & NEOCLOUDS": AI Semi SKHYNIX (000660.KS), SAMSUNG (005930.KS), KIOXIA
  (285A.T), SNDK, MTSI, TSEM, AAOI, ASE_TW (ASX), ADVANTEST (6857.T), DISCO (6146.T), LASERTEC (6920.T), ASMI
  (ASM.AS), NVMI, KLIC, ACMR, UCTT; AI Infra QUANTA_TW (2382.TW), WIWYNN (6669.TW), HONHAI (2317.TW), NTAP, APLD,
  CIFR, CORZ, BTDR. First Korean (.KS) and Taiwanese (.TW) listings: `data_fetcher.fetch`, `fetch_hourly` and
  `fetch_5m` were run on all of them before merge (daily from 2014, 1H and 5m current to 4 Dec). KIOXIA (476 daily
  bars) and SNDK (455) have no MA500 until about Jan and Feb 2027. PSTG was left out: Yahoo returned no US data.
- The user's own list named AI is in the sync blob (KV), which this session's Cloudflare token cannot read; the user
  adds names to it in the app.
- Test: `tests/power_group_test.cjs` now checks the AI group too.

2026-12-06 (later) A SQUEEZED CHART MOVES ALL THE WAY DOWN (AND UP). app.js v713. User, with an NVDA Yearly screenshot
(40Y grid, price scale squeezed, candles about a fifth of the way up the panel): "Chart doesn't do lower than this
please fix and check other time frames"; asked what would not go lower: "Move chart down". `reelApplyYPan` capped the
price window's centre at three quarters of the bars' own high-to-low range past the highest high (and lowest low).
With the scale squeezed the window is many times taller than the bars, so that cap moved them only a little: on the
live app, twenty full drags down took NVDA Yearly's bars from 49% to 45% of the panel height. The limit is now the
larger of that and 45% of the window, so the highest high comes down to just above the bottom edge and the lowest low
up to just below the top. At the opening zoom the old limit is the larger and nothing changes. One function serves
every timeframe; checked by drag in a phone browser on Yearly, Monthly, Daily and 1H (bars reach the bottom on all
four). Smoke, saved-work, iPad and desktop browser checks pass.

2026-12-06 REC_IT (REC.MI, RECORDATI) REMOVED: DELISTED. Instruments.txt only. Issue #319 (auto-retired, last daily
bar 2026-11-24). Respighi BidCo (CVC) took Recordati over at EUR 53 a share, reached 91.9% and squeezed out the rest;
Borsa Italiana suspended the shares on 20 and 23 Nov and delisted them from Euronext Milan from the 24 Nov session.
There is no successor listing, so the row (#518) is deleted rather than re-tickered. Header counts updated: full list
856 -> 855, IT40 MIB — ADDITIONAL 14 -> 13. `tools/retired_issues.py` closes #319 on the next run ("removed from
Instruments.txt"). Golden snapshot identical.

2026-12-05 WATCHLIST ROWS: PERCENTAGE ONLY. app.js v712. User, with a Watchlist screenshot ("+28.4 +0.76%" underlined
under the price): "Let me have the percentage price only in that line. Only removing the number before the percentage
price and don't touch the above numbers either". The change cell under each row's price (`.wl2-chg`, in the row
template and `wlPaintLive`) now shows only `wlFmtPct(x.pct)`; the absolute change (`wlFmtChange`) is no longer shown
there. Price, colour (up/down) and every other place are unchanged. `wlFmtChange` stays in modules/format.js, unused.

2026-12-04 (later still) CHANNEL ARROWS: ONE DARK COLOUR, WITH OR WITHOUT A FILL. app.js v711, style.css v492.
User, with a BTCUSD screenshot of a faint pale fill: "What color you make them? Still whitr to me?" (the arrows
were white whenever there was a fill, so white on near-white), then "Has to be the same with or without
background". White cannot be seen on the white chart, so the arrows now always take the channel's line colour
at .7, thin (3.5), no halo; the `on-plain` switch is gone. Fills are capped at 50%, so the dark line shows on
every fill. tests/channel_layers_checks.cjs checks the colour is not white and stays the same at 50%, 5% and
with the fill switched.

2026-12-04 (later) CHANNEL ARROWS: THE CHANNEL'S COLOUR WHERE THERE IS NO FILL. app.js v709, style.css v490.
User: "The white it the white background is not visible". A channel with no fill has nothing behind its arrows
but the white chart, so white vanished there. Those arrows (`.reel-ch-arrow.on-plain`, set in
`reelChannelArrow` when `drawFillStyle(ch)` is empty) now take the channel's line colour at .7; the same thin
3.5 line, no halo. On a filled channel they stay white. tests/channel_layers_checks.cjs switches the fill off
and checks the arrow is no longer white.

2026-12-04 CHANNEL ARROWS: HALO REMOVED, A THIN WHITE LINE. app.js v708, style.css v489. User: "The thickness
on the arrows was not removed". The line was already back at 3.5; the dark 10-wide halo added on 2026-12-03 drew
a visible band round each arrow, which read as thickness. The halo path is no longer drawn
(`reelChannelArrow`, `.reel-ch-arrow-halo` gone); the arrow is the white line alone (.95, 3.5 wide).
White on a channel with no fill is close to invisible on the white chart. tests/channel_layers_checks.cjs now
checks for a white line and no halo.

2026-12-03 (latest) CHANNEL ARROWS BACK TO THEIR ORIGINAL THICKNESS, STILL WHITE. app.js v707 (comment only),
style.css v488. User: "I said remove the thickness and keep the white". The white arrows from the entry below
go back to 3.5 wide over a 10-wide halo (were 7 / 20). They stay white (.95) over the dark halo in the
channel's colour (.28).

2026-12-03 (later, price) NO OLD PRICE ON OPENING. app.js v706, style.css v487, new tests/quotes_waking_checks.cjs.
User: "When app opens it shows old price before it updates". Opening the app drew the Watchlist with the run's
price (quotes.json, up to an hour old) and only replaced it once the first /live poll answered (300ms after the
rows render, plus the relay's round trip); coming back to the app showed the price from when it was last seen
until the poll on return answered. Now `quotesWake` puts `quotes-waking` on the body on the first data load and
when the page comes back after being hidden for 30s (one poll interval) or more. CSS covers the price, change and
move cells, the chart header % and the desktop list's prices with a placeholder (and hides the row's age tag) until the first poll answers or
fails (then the known price shows with its age tag, as before), or after 8s if no poll runs. Not covered: the
chart's last candle, which still moves to the live price when it lands. User also: "Leave the thickness and keep
the white" (the arrows below stay as they are).

2026-12-03 (later, arrows) CHANNEL ARROWS WHITE AND TWICE AS THICK. app.js v705 (comment only), style.css v486. User:
"Make the arrows white and twice the thickness". The channel direction arrows (`.reel-ch-arrow`) were the
channel's ink at .32 over a white halo, 3.5 and 10 wide. Now a white chevron (.95) 7 wide over a 20-wide halo.
The halo turned dark (the channel's colour at .28): white over a white halo on the white chart would vanish
wherever the channel has no fill. Checked on a filled and an unfilled channel at 390px.

2026-12-03 (even later) EDIT AND DONE WITHIN REACH. app.js v704, style.css v485. User (screenshot of a list in
edit mode): "The edit button and done after editing are way out... sometimes i am at the bottom and have to edit
or done editing and I scroll up then sideways". Edit list / Done used to sit at the far end of the sideways list
row. Now: an "✎ Edit" button beside the Lists dropdown (`#wl2EditBtn`, reads Done while editing), an
"✎ Edit <list>" button at the end of the list (`.wl2-endedit`), and the bottom bar (`#wl2SelBar`) shows for the
whole edit with Done in it ("Editing <list>" until a row is ticked; then "N ✓", ▲ Up, ▼ Down, ✕ clear, Done).
The chips row keeps only the lists and + New list.

2026-12-03 (later still) TAP A POSITION, GET ITS ADJUSTMENTS. app.js v703, style.css v484. User: "make it
easy for me so that when i tap it it gives me the adjustments". Tapping a Position's line or any of its pills
selects it and opens the settings panel on its Position tab (it used to select it with the panel folded).
Each pill carries an invisible tap area (`reel-pos-tap`, the drawing's `data-di`) while the Position is not
selected; once selected the tap areas are left out so the pills never block a handle drag.

2026-12-03 (later) POSITION: TOTAL PILL, SIZES ON THE PILLS, FIGURES FOLLOW THE TYPING. app.js v702,
style.css v483. User: "I need to see when I put size for and see the rand value for thr whole trade change,
maning it's added up together". A dark TOTAL pill pinned to the top of the plot shows the whole trade's size
(first trade plus every add-on) and its result now; the TP pill was already the whole trade at the target.
The entry pill shows the first trade's size, each ADD pill its own. Typing in a Position field now redraws
the chart on every keystroke (`input`; only the chart, so the box keeps the cursor); the value is saved and
the Position tab rebuilt on `change`, as before.

2026-12-03 POSITION TEXT BIGGER, PILLS NEVER OVERLAP. app.js v701, style.css v481. User: "the infor is small to read",
then "Just fix the small letters", then (EURAUD screenshot, the TP and BUY pills on top of each other)
"Make letters bigger and fix the overlapping letters". Chart pills 40 units on a phone (was 26), 24 from
768px (was 20); a pill wider than the plot gets a smaller font. Pills are laid out after the lines: sorted
by height, pushed down so none overlaps the one above, then back up from the bottom edge.
Position tab: 15px text (was 13), field names 13px (was 11), inputs 16px (was 13px; 16px also stops
iPhone Safari zooming the page when a box is tapped), notes 13px.
The Position tab is capped at 42% of the screen (420px at most) and scrolls inside itself: at the bigger
size it pushed the drawing bar's Delete and Done up under the chart header on a phone (CI caught it).
style.css v482.

2026-12-02 (later) POSITION LABELS ON SOLID PILLS; ITS PANEL OPENS WHEN PLACED. app.js v700,
style.css v480. User (EURAUD screenshot, the labels smeared by their dark outline over the candles and
ribbon): "This is [not] clear I can't see info". Each Position line's label is now white text on a solid
pill in the line's colour (blue entry, green target, red stop), sized 26 units on a phone and 20 from
768px, just above its line (below it near the top edge). The entry label drops the amount (it is on the
Position tab). A newly placed Position opens the settings panel on its Position tab instead of folding it.

2026-12-02 POSITION DRAWING: ENTRY, TARGET AND STOP IN RAND, PYRAMID ADD-ONS, HIDE POSITIONS.
app.js v699, style.css v479, drawing-toolbar.js v19, drawing-icons.js v2, new modules/position-tool.js v1.
User (XM screenshots of open EURAUD, AUDCHF and CADCHF trades): "create me a drawing tool that shows
me what will the profit be with lot size and two markers for entry and target", then the stop loss,
swaps, open trades together and pyramiding in a standalone planner, then "Then apply to chart the tell me
how do i place and removed, and once placed can i hide and unhide to view this on my open trades", and
"Yes" to overriding the "nothing asks the user to type anything in" rule for this tool alone.
- Draw → Position (`kind: 'pos'`) drops on the latest bar: entry at the close, stop past the last 20
  bars' low, target twice as far (a buy; Flip makes a sell). Entry, target, stop and each add-on's entry
  and moved stop are separate lines with their own handles; labels show the price and the result in rand,
  the stop also as % of the balance, the entry the live result ("now").
- Its own Position tab: amount, entry, target, stop, balance (R), max loss %, hold days (typed; commit
  on change), the amount the risk limit allows (or why the smallest amount is too big), reward : risk,
  win rate to break even, swap per night and over the hold, the rand rate used, pyramid stages with the
  worst stop-out, and warnings (stop on the wrong side, add-on not at a better price, stop moved further
  away, a stage losing more than the first trade risked).
- Rand: `positionTool.zarRate` converts the quote currency with SwingPulse's own prices (wlQuote:
  live when polled, else quotes.json): a direct ZAR pair, else through USD and USDZAR. Stocks and
  indices outside the US have no rand figure (price units only).
- Sizes and swaps are the user's XM Standard account, read from their November statements: FX from
  1,000 units in steps of 100, GOLD 1 oz, BTC 0.01, ETH 0.02; swaps for EURAUD sell, AUDCHF buy,
  USDCHF buy, USDNOK buy, GOLD sell, BTC and ETH both ways. Others read "not known".
- "Hide positions" / "Show positions" (Position tab, and the full-screen chart's ··· menu) is a
  per-device switch (`sp-pos-hidden`); hidden Positions are not drawn or counted in the price range.
  Placing a new Position shows them again. Delete is the usual bin. Balance and risk % are remembered
  per device (`sp-pos-account`) and stored on each Position.
- Tests: tests/position_tool_test.cjs (maths, checked against the user's XM EURAUD trade: R73.88 at
  target, R69.16 at a 60-pip stop, 24.8% of R278.40) and tests/position_checks.cjs in app_smoke
  (place, Flip, typed amount saved, add-on lines, hide/show, delete). The drawing toolbar check lists
  the new tool.

2026-12-01 (later) CHANNEL GRAB CIRCLES WRITE r="42" AGAIN. app.js v698. The release after #304
stopped at the release-check preview: chart_readability_browser wants a full-size grab circle's
`r` to read exactly "42", and #304 wrote every radius with `toFixed(1)` ("42.0"). Radii are now
written as a number (`+r.toFixed(1)`): "42" at full size, one decimal only when cut down beside
another handle. Same size on screen either way.

2026-12-01 CHANNEL: BAND UNDER THE PRICE, MOVE SQUARE ALWAYS IN THE MIDDLE, DIRECTION ARROWS.
app.js v697, style.css v478, drawing-toolbar.js v18. User (VLO channel screenshot, the move square
circled): "In the glossy channel the bars and the MAs have to be on top. Then the middle ... has to
always be in the middle and the points on each side movable adjustable", then "add arrow in the
chanel for direction that can be switched on and off", then a EURAUD screenshot with an arrow
hand-drawn in each half of a falling channel: "Along these line but make the arrows complimentary nice",
then "Arrows too long", then "Yes put multiple and a shade to make them less visible as well then deploy".
- Layers: a channel's coloured band and its glass (`reelChannelGlass`) go into the chart's
  under-layer (`reelUnderSink`, collected by `reelChannelsSvgAll`, which now returns
  `{ svg, under }`), painted before the ribbon fill, the MAs and the candles, with the arrows.
  Edges, divisions and handles stay above the price. Other shapes' backgrounds are unchanged.
- Move square: exactly halfway between the two end dots as drawn, always. It used to step 130
  units aside when the ends were close or the channel thin. Now the width dots step aside in a
  thin channel instead, and every grab circle is cut to half the distance to its nearest handle
  (14 to 42 units), so an end dot beside the square still takes its own touch. Ends drawn on the
  same pixel still need a zoom-in to separate.
- Arrows: Style tab "Arrow" switch (`draw-arrow`), stores `arrow: true`, off stores nothing.
  Asked in steps: one arrow, then (EURAUD sketch) one in each half, "too long", then "put
  multiple and a shade to make them less visible", then a second sketch with arrows over the
  price history as well. `reelChannelArrow` now draws short arrows (110 units) down the middle
  of each half of the band (the midline when the band is under 90 units across), repeated
  every 4.5 lengths along everything on screen (2.2 first: "my arrows are not next to each
  other and also have space in between"), the second half offset by half a step so none sit
  side by side, the grid pinned to the channel's first anchor so a pan carries them, pointing
  forward in time so they follow the slope. Faint: ink at 32% over a white halo at 40%, and
  painted in the under-layer with the band, so candles and MAs stay above them. While the
  channel is edited they stay above the drawing panel (bottom 40% of the plot).
- Test: channel_layers_checks (run from app_smoke).
- Same PR, test fix: live_last_bar_checks waited for `forming` on ctx.b, the window on screen
  (reelSlice), which never carries it. The 1H opening view is last month plus this one, so on
  the 1st of a month it is shorter than the fixture's 46 days and ctx.b is a slice: the wait
  timed out on 2026-12-01 (also on unchanged main) while the chart showed the hour. It now reads
  `(b._src || b).forming`.

2026-11-30 (latest) EDIT LIST: TICK SEVERAL ROWS AND MOVE THEM; DRAG NO LONGER STICKS ON IPHONE.
app.js v696, style.css v477. User: "select multiple instruments and move up and down with an
option to move up or down that auto scrolls in the direction i am moving in", then a phone
screenshot of three rows left floating in Edit list: "Then how do i fit or put them in".
- Edit list: a tap on a row (not ✕, ✎ or the grip) ticks it (`wlSel`, in memory, cleared when
  Edit list closes). With any ticked, `#wl2SelBar` sits above the tab bar: "N ticked",
  ▲ Up, ▼ Down, Clear. `wlSelStep(dir)` moves every ticked row one place; a row stops at the
  list's end or against another ticked row, so a ticked block moves as one. Held, it repeats
  (380 ms, speeding to 70 ms). After each step the page scrolls so the leading ticked row
  stays at the same place on screen (instant scroll: html{} is smooth-scrolling, which fell
  behind). Saved once on release. Up/Down disable when the ticked rows fill that end.
- Drag fix (`wlDragStart`): move/up/cancel are listened for on the window, not the grip. The
  lifted row has pointer-events: none, and iPhone Safari then sent the finger's move and lift
  past the grip despite pointer capture, so a drag never ended and the row stayed up.

2026-11-30 (later) DELETE BUY / SELL MARKERS FROM THE WATCHLIST; LISTS AS A DROPDOWN. app.js v695, style.css v476.
User: "Some i am finding it difficult to find and delete. Can i have an option to delete them
from the list?"
- The row's sheet (`wlOpenSheet`) shows "Delete Buy / Sell markers" when the instrument has
  any, with where they are (`wlTradeMarks`: "Daily · 4H (old chart) ×2"). A timeframe the app
  no longer charts is named as an old chart: a marker there counts as a trade but cannot be
  reached from any chart, which is one reason some could not be found.
- Two taps: the first turns the button red ("Tap again to delete N markers"), the second
  runs `wlDeleteTradeMarks`. It removes every `side: buy|sell` drawing on every timeframe
  key, keeps all other drawings, and saves through `channelSave`, so each changed chart is
  stamped and the deletion syncs like one made on the chart.
- Same PR, user: "minimise the watchlist and make a dropdown submenu for them". The sheet's
  one-button-per-list "Add to / Remove from <list>" rows became one "Watchlists ▾" item
  naming the lists the instrument is in ("In Mine, Banks" / "Not in a list"). Tapping it
  opens `.wl2-sub`: each list with a tick, plus "New list…"; a tap adds or removes without
  closing the sheet, and the Watchlist behind redraws.

2026-11-30 WATCHLIST: WORKING CHART TINT, TRADES BUTTON, BACK TO TOP. app.js v694,
style.css v475. User (screenshot of a grey AUDCHF row): "the tint like this showing the chart i
am working on or last worked on and the way to move to the top if i was at the bottom of the
list", "if say I have a trade in an instrument I also need a way to locate them quickly".
The grey in the screenshot was a leftover tap highlight, not a feature; it is now a real one.
- Working chart: `wlWorking`, stored per user on the device (`sp-working-chart`), set by
  `noteWorkingChart()` wherever `reelLastSeen` moves (chart screen opened, reel scrolled,
  chart closed). Its Watchlist row gets `.wl2-working` (soft tint) and `aria-current`.
- Trades (the user chose: a trade is a Buy or Sell chart marker, any timeframe):
  `wlTradeSide()` reads the last-placed marker's side. Such rows get a green/red left edge
  (`.wl2-trade-buy|sell`) and a BUY/SELL tag after the symbol. The `#wl2Trades` button
  beside Sort ("Trades N", hidden with none) shows All markets with the "My Buy / Sell
  markers" scope, every other filter and the search cleared; a second tap restores the
  view it replaced (`wlTradesBack`).
- Back to top: `#wl2Top`, fixed bottom right above the tab bar, shown once the page is
  scrolled 1.5 screens down (`wlTopSync` on scroll).

2026-11-29 (later) LIVE BAR: PULSE ONLY, NO DOT. app.js v693, style.css v474. User: "On the
active bar remove the dot and leave the pulse".
- `reelChartSvg` live marker (`.reel-live-mark`) draws only the pulsing halo
  (`.reel-live-halo`, r 20, 1.6s); the solid 5px `.reel-live-dot` with its white ring is
  gone, and its CSS with it. With reduced motion the halo stays as a still faint disc.
- Test: live_last_bar_checks (the live bar has its pulse and no dot).

2026-11-29 (latest) HEADER TIMEFRAME BAR REMOVED. app.js v692, style.css v473. User
(screenshot of the 1H / Daily "Weekend · crypto" / Monthly / Yearly row under the header):
"this is no longer needed". It showed on Charts only, and the chart's own ‹ timeframe ›
pill already switches timeframes.
- Gone: `#tfSwitchBar` in index.html, the `tfBtn<code>` buttons and their click wiring,
  `TF_LOCKED_TABS` / `syncTfLock` / `body.tf-locked`, and the Daily button's data-session
  label (`SESSIONS_SAST`, `sessionNameAt`, `syncSessionLabel`); all `.tf-switch*` /
  `.tf-sess` CSS. The topbar stack is 57px on a phone; `--reel-top` is measured, so the
  chart pane and desktop nav follow it.
- `syncTfButtons` became `syncTfState`: it sets `body[data-tf]` to the active timeframe.
  `window.SP.setTimeframe` is exposed. The browser checks switch timeframes through those
  instead of clicking `#tfBtn…`; "no Weekly/4H" checks read `window.SP_TIMEFRAMES`.

2026-11-29 (later) DRAWING MENU REDESIGN: TABS, TOOLS ONLY WHILE ADDING. app.js v691,
drawing-toolbar.js v17, style.css v472. User (screenshot of the open menu over a BTCUSD
channel): "Redesign this menu for better functionality", then "Then deploy all when done"
after a mockup. Open questions were left unanswered, so the defaults: Delete still works on a
locked drawing, each drawing kind remembers its last tab, ladder switches get their own tab.
- Problems fixed: with More open the panel covered ~46% of the screen and hid the drawing
  being edited; the tool row stayed while editing and its highlighted button looked like a
  mode but added another drawing; Locked looked like a pressed button; two fold controls.
- Bar: the drawing's icon + chevron is the one fold control (`.reel-draw-current
  .reel-draw-fold`, the separate chevron is gone); Lock, Duplicate, Delete (now red), Undo,
  Redo, Done. Locked is amber (#fef3c7 / #92400e), not black.
- Tabs replace More (`draw-tab`): Style (weight, dotted/dashed, "10 steps" (was "÷10"),
  extend L/R) · Fill (fillable kinds: Background, colours, Strength) · Show on · Ladder
  (%, Move %, Alert, Glow, 0, %⇅, +▲ +▼ −▲ −▼, glow colours). One tab at a time. A ladder
  opens on Ladder, others on Style, then the last tab used for that kind (`drawTabByKind`).
- Tools: a labelled 5×2 grid, shown while adding: Draw opens on it (`startAdding`), "+" at
  the end of the tab row toggles it over a selected drawing, and it shows when nothing is
  selected. Add mode is tied to the drawing selected when it began (`drawAddOpen` Map), so
  picking another drawing leaves it. No tool is highlighted any more.
- Height at 390px with a ladder selected, Draw just opened: 239px before, 208px now; the
  Ladder / Fill / Show on tabs are about 185 / 240 / 150px against ~390px with More open.
- The chart click handler takes `.reel-draw-tab` (app.js `closest(...)` list); the Fill
  tab's live colour preview finds its slider through `.reel-tab-fill` (was
  `.reel-style-panel`). Dead More CSS removed.
- Tests: drawing_toolbar_checks (helpers expand / tab / addTool; Draw opens on the named
  tools; ladder opens on its tab; "+" swaps tools and settings; monochrome palette now one
  colour), chart_readability_browser, ladder_dash_checks, ladder_monthly_sub_checks
  (Style tab), ladder_zero_scale_checks (taps a ladder line above the panel: the old spot
  is now a tool button).

2026-11-29 (later) WEEKLY OVERLAY MA: MONTHLY'S WIDTH, BRIGHTER PURPLE. app.js v690,
style.css v471. User: "Make the week overlay ma same size as monthly and make the weekly a
brighter purple".
- `reelOverlaySvg`: the Weekly overlay MAs are drawn at the Monthly width (`wW * 1.6`,
  was `wW`); the dash pattern follows the width, so it matches Monthly's too. Monthly is
  still drawn first, so Weekly sits on top where they cross. Daily overlay unchanged.
- `--reel-ov-w` #9333ea -> #a855f7.

2026-11-29 (later) CHECK: SHADED GAPS ALTERNATE, WHITE GAPS PURE WHITE. Test only. User,
on LINKUSD Daily (Term grid, shading on): "This white is trumps term has a small tint and
it should be white", then "Just make sure the shades works properly while all white on
white".
- Measured their screenshots: the unshaded Trump II term read 255 (pure white) away
  from drawings and the shaded terms 241, alternating; where the term looked tinted it
  was covered by a channel's background fill (243-250) or by dense ladder lines
  (5.5% of that area, background still 255). No shading code changed.
- `tests/grid_shade_checks.cjs` (from app_smoke): Daily, Term grid, grey shading,
  pinched out over the time ahead; reads screenshot pixels per gap: each gap one colour
  top to bottom (>= 80% of samples; the rest are the price lines), neighbours
  alternate, the white gaps exactly 255, every shaded gap the same colour. A 3% grey
  wash over the chart (white gaps 247) makes it fail.

2026-11-29 (later) TIME GRID OVER THE TIME AHEAD; CROWDED GRIDS THIN. app.js v689,
grid-geometry.js v22. User, on BTCUSD Yearly pinched out (20Y grid; the lines stopped
past 2040 with blank chart beyond): "the time ahead is not projected and I am thinking
once you fix it the shading should also apply."
- `gridGeometry.timeGrid` took fixed horizons past the newest bar's year (20Y: +40,
  10Y: +20, terms: +8, others: +4), enough before Yearly could pinch out to 1000
  slots (v688). It now takes the window's width (`slots`: `_winBars` plus the
  right margin, from `reelChartSvg` via `reelTimeGrid`) and generates lines to the
  right edge (`reach`, at most 1000 years); the fixed horizons stay as minimums.
  The shading (bands between division lines) follows the lines, so it carries on too.
- Crowded grid (Yearly far out: 10Y lines ~9 units apart read as a grey hatch):
  `reelChartSvg` keeps every 2nd, 4th, ... division line when they are closer
  than 16 viewBox units, picked by the line's place in the whole series
  (`ord`, new on each division line) so the same lines stay while panning; the
  shading alternates over the kept lines; quarter thirds / term fourths are dropped
  while thinned. Admin and 1H year lines are untouched.
- Test: `time_grid_test.cjs` (lines and alternating shading to a 1000-slot edge;
  without a width, the old 2060 horizon for 20Y).
- Same PR, YEARLY 40Y / 80Y / 160Y GRIDS (chart-preferences.js v17). User, on the
  Yearly Time grid menu (10Y, 20Y): "Add 20, 80 and 160", then "For yearly"; 20Y
  already existed, so 40Y was taken as meant (10, 20, 40, 80, 160).
  `chartPreferences.choices` Y40/Y80/Y160; app.js `ONLY_GRID_CODES.Y` offers all
  five, `LONG_GRID_TFS` keeps the new three off every other timeframe;
  `gridGeometry` counts them from 2000 (2000 is a line on all five). The sync
  worker's grid list adds Y160 (it already kept Y40/Y80 from 2026-11-23). A Y40/Y80
  pick saved on 2026-11-23/24 and not replaced since becomes active again; Y50/Y100
  still read as 10Y. Tests: time_grid_test (lines, equal parts, alternating shading;
  not on Monthly/Daily/1H), yearly_chart_checks (menu), saved_work_test (sync).

2026-11-29 (later) YEARLY PINCHES AS FAR AS THE OTHERS. app.js v688. User: "Why did we
put a limit to the yearly chart in terms of pinching ... The others can be pinched
nicely, but when it gets to the yearly chart, it doesn't really pinch ... apply the same
pinch across all time frames."
- Measured on the fixture at 390px: Monthly (303 bars) pinched out to 990 slots,
  candles 0.8px; Yearly (26 bars) stopped at 87 slots, candles 9.5px, because the
  zoom-out cap was 3x the bars carried (`REEL_ZOOM_OUT_PAST_DATA`). Real Yearly
  charts carry ~26 bars (median of 294; BTCUSD 11, US500 99). Zooming in already
  stopped at the same candle size everywhere (10 bars, `REEL_MIN_WINDOW_BARS`).
- `reelMaxBars` now never returns less than `REEL_ZOOM_OUT_MIN_SLOTS` (1000),
  about where Monthly stops, on every timeframe. Only charts with fewer than
  ~330 bars change (Yearly in practice). Pinch, trackpad pinch, the time-axis drag
  and saved views all clamp to it.
- Unchanged: zooming back in from the limit keeps the right edge fixed, so it
  shows the newest bars with the blank future after them, as Monthly already did.
- Test: `yearly_chart_checks.cjs` pinches Yearly and Monthly out and compares.

2026-11-29 (later) STANDARD YEARLY LADDER: 1H IN TWELVE. app.js v687, sync-worker
ladder-alerts.js. User: "my yearly 10% is divided into 2 on the monthly chart ... 4
on a daily chart. And the same 10% from the yearly is divided into 10. So what I
want is that 10, instead of being 10, it must be 12" (standard set; "Not currency
ladder the other one").
- `LADDER_HOME_SUB.Y['1H']` 10 -> 12 (each Yearly 10% gap in 0.83% steps on 1H).
  Monthly (2) and Daily (4) unchanged; Monthly ladders unchanged; the currency
  set (`LADDER_HOME_SUB_CCY`, 1H 18) unchanged.
- Sync worker `HOME_SUB.Y` 10 -> 12, so a Yearly ladder's 1H alerts fire on the
  same twelve lines (121 per 100%). Tests: `ladder_yearly_checks.cjs`,
  `sync-worker/test/ladder_alerts_test.mjs`.
- Same PR: the second main deploy of the fold change stopped at the
  release-check preview on the 1366 run of `chart_readability_browser.cjs`:
  it opened the chart straight after a reload, and the saved place (the
  Watchlist, put back once the data is in) took it back. The check now waits
  for the Watchlist rows and settles first, as `resume_place_checks.cjs` does.

2026-11-29 WATCHLIST DIVISIONS FOLD; THE APP REOPENS ON THE LIST, NOT THE CHART. app.js v686,
style.css v470. User, circling the "DOLLA INDEX" and "CRYPTO" headings: "Let's have an
option to minimize these divisions lists. The open app on the last used list and not chart."
- Every Watchlist heading (a list's own division, and each group in All markets)
  is a button (`data-wl-divfold`): tap folds its rows away and shows a count and a
  turned chevron; tap again opens it. Kept on the device per list and heading
  (`swingpulse-wl-folded`, keys "<list id>|<heading>"); not synced. A search
  shows every match, folded or not. Folded rows stay in the Charts reel's set.
- Reopening (replaces the chart part of 2026-11-26 "Always where I left off"):
  a chart left open is no longer saved or put back. `resumeSave` saves the tab
  the chart was opened from (the Watchlist when not known) and that tab's scroll;
  the list is `wlUi.list`, already saved. An old save naming `charts` opens its
  `back` tab. Other tabs (Alerts, Market) still reopen where left.
  `tests/resume_place_checks.cjs` checks it.
- The first main deploy stopped at the release-check preview (production
  untouched): `tests/chart_readability_browser.cjs`, which only runs on a
  deployed page, still waited for the chart to reopen by itself after a
  reload. It now checks the phone reopens on the Watchlist with no chart, then
  opens the chart as the desktop branch does.

2026-11-28 (later) ACCOUNT MENU IN THE HEADER; WATCHLIST FILTERS FOLD AWAY. app.js v685,
style.css v469. User, on the header's moon, refresh, bell, cloud and "Zabs": "clean
that section there at the top. Let Zabs have a small menu, like a pop-up menu with
all those things, and let it be nice and clean". On the Watchlist filters: "a
hideaway thing ... push it up to hide and then push it down to show", then "leave
the search. The search must always be there", and redesign both to the app's clean look.
- Header right side is one chip, `#userMenuBtn`: the initial on a gold disc, the
  name (`#syncUserBadge`, now a span; "Sign in" when no user), a chevron. Today's
  alert count sits on the initial (`data-count`), so it shows with the menu closed.
- `#userMenu` drops from it: who is syncing (and "Synced just now" / "Offline ·
  sync pending" from `syncPull`), then Alerts (with its count) · Refresh data ·
  Dark mode (an on/off switch), then Saved work & backups · Switch user. The old
  ids (`#pushToggleBtn`, `#refreshBtn`, `#themeBtn`, `#savedWorkBtn`) are these
  rows, so their handlers are unchanged; `updatePushBadgeUI` now draws only the
  row's icon. Theme and Refresh leave the menu open; the others close it.
  Outside tap and Escape close it. Tests open the menu before tapping a row.
- Watchlist: the search row (search, Sort, reset) always shows. The Active line,
  the view dropdown with its chips and the count line sit on one card
  (`#wl2Fold`) that folds under a grab handle (`#wl2Grab`): tap it, or drag it
  up to hide and down to show (18px). Folded, the handle names what is on
  ("Forex · 57 instruments", plus "n filters" when more than one is set).
  Open on a new device; the device remembers (`sp-wl-filters-open`). Charts'
  filter bar is unchanged.

2026-11-28 DRAWING PANEL AND COLOURED CHANNELS IN THE GLASS FAMILY. app.js v684, style.css v468,
drawing-toolbar.js v16. User, pointing at where a channel's background is
switched on, coloured and made light or bright: "Make that classy, just like
the footer and the header". Phone full screen only, like the glass header and
footer; desktop and iPad keep their panel.
- The drawing panel takes the header/footer liquid glass (rim, corner shine,
  reflection streak, shadows: copied from that rule, keep them in step) with an
  88% frosted fill instead of the 6% tint: a panel of buttons over the candles
  was unreadable at 6%. No backdrop-filter, as on the header.
- Tool buttons keep their grey / black (drawing_toolbar_checks wants a
  monochrome palette) and gain a top highlight; the black ones a soft sheen.
- More is a recessed white glass well. Its divider over "Show on" is gone on a
  channel: nothing sat above it.
- Background: glossy colour beads, all nine on one row at 375px; the chosen
  one steps forward in its ring. Strength track shades from a pale wash of the
  chosen colour to the full colour (`--sw` on the slider, also set live when a
  colour is picked on the wheel) under a white glass knob; the input stays
  28px tall to take a thumb.
- Checked in White and Dark: identical (the full-screen chart is white in both).
- Then: "The channel should also have that classy look with those things that
  you have going across the header". `app.js reelChannelGlass`: a channel with
  Background on gets the header's glass over its colour: a gloss across the
  band (bright at the upper edge, gone by the middle; measured perpendicular to
  the slope so it follows the channel), the header's 135deg reflection streak
  repeated along the channel, and a white rim inside each edge. Only on a
  coloured band: white highlights over the white plot would not show. SVG
  gradients only (no filters), pointer-events off. Other shapes keep the flat
  background.

2026-11-27 WHITE THEME, WITH A WHITE / DARK SWITCH. app.js v683, style.css v467,
manifest v3. User: "Now give me a white theme for the app"; asked, chose "Switch,
white default". Replaces "single dark theme" (app.js removed the stored theme on
every load).
- `[data-theme="light"]` token set in style.css: off-white page (#f4f4f2), white
  cards and bars, ink #14140f. Green, red and amber are the darker ones the
  full-screen chart header already used on white (#047857 / #b91c1c / #b45309,
  accent #d97706): the dark-theme green (2.2:1) and gold (1.7:1) can't be read
  on white. Gold pills (active tab, All markets) keep their gold.
- The chart plot is the same in both themes: `[data-theme="light"] .reel-chart`
  pins the dark-theme marks (it was already white).
- Faint overlays outside the chart (38 hover washes, hairlines, chips) are
  `rgba(var(--wash-rgb), a)`: white on Dark exactly as before, black on White.
- WHITE THEME SURFACES block at the end of style.css: frosted top bar and
  bottom nav, the machined card, the filter menu, three Alerts card borders,
  the desktop chart workspace (fell back to #080909), Alerts rows, the logo.
- Switch: sun / moon button `#themeBtn` in the top bar; `swingpulse-theme` in
  localStorage ('dark' or 'light', default White). index.html's head script
  sets data-theme, theme-color and the iOS status bar before the first paint,
  so a Dark device never flashes white. Manifest splash/theme colour white.
- Dark checked against screenshots taken before the change: unchanged apart
  from the new button.
- Test: `tests/theme_checks.cjs` (app_smoke): fresh device on White; one tap
  to Dark, remembered, Dark at first paint after a reload; back to White; the
  chart's marks identical in both.

2026-11-27 CURRENCY LADDER 1H SPLIT 18. app.js v682, sync Worker. User: "Divide
currency ladder by 18 for the 1h chart and deploy". Currency set only (the
standard set is unchanged). `LADDER_HOME_SUB_CCY.Y['1H'] = [18]` (was 12): a
Yearly 10% gap on a currency shows every 0.56% on 1H; Monthly 3 and Daily 6
unchanged. Sync Worker `HOME_SUB_CCY.Y = [18]` (alert lines every 0.56%).
Tests: ladder_yearly_checks currency run (17 lines between Yearly lines on 1H;
each chart's test ladder is now sized so a 10% gap is 60% of the window, room
for eighteenths), ladder_alerts_test (181 levels a block).

2026-11-27 (evening) AUDIT CLEAN-UP. app.js v681, style.css v466. User: "do an
audit of the app and the code ... clean up the code with the intent of
unifying the app". No behaviour change intended anywhere below.
- style.css 452 KB -> 286 KB (10,371 -> ~5,900 lines). Removed every rule
  whose selector needs one of 981 classes that nothing in the app, its
  templates or the Python feeds ever writes (the Signals/Breadth/AI/heatmap
  cards and the rest of the removed screens), the comments over them, the
  @media blocks left empty and 14 @keyframes nothing animates with. A
  selector list keeps its live parts; a dead class inside :not()/:is()/
  :where() keeps the selector. Checked three ways: a static scan that
  allows for names built in code ('x-' + y, `${y}-x`, 'p' + n); a recording
  of every class the app put in the DOM through app_smoke,
  saved_work_browser, ipad_workspace and desktop_workspace (480 classes,
  none of them in the removed set); and the computed style of every
  element, old sheet against new, at phone, iPad and laptop widths on the
  Watchlist, Alerts and Market tabs and a chart on 1H, Daily, Monthly and
  Yearly.
- app.js: `isIntradayTf` read a hand-kept list of six timeframes, four of
  them removed; it now reads INTRADAY_TFS (the timeframe table).
  `reelDefaultBars` lost its 15m/30m/2H/10m branches (unreachable), and the
  1H branch calls `reelBarsInSpan(bundle, 2, 0)`, the same two-month span it
  computed by hand; REEL_15M_VIEW and reel15mIs24h went with 15m.
  `barsLabel`, OV_TF_MS and OV_PROJ_DIV dropped the removed timeframes'
  keys. Saved-settings migrations (30m -> 1H and the like) are kept.
- app.js escaping: the signal list showed `instrument_name` and
  `confirmation_status` raw (the same name was escaped in the attribute
  beside it); the detail sheet showed `group` and `sector` raw; the track
  record title showed `name` raw. All through escText now.
- Sync Worker: a wrong password wrote the `fail:<user>` flag on every
  guess, two KV writes per guess. MAX_FAILS an hour against both users,
  from anyone, could use 960 of the free tier's 1,000 daily writes and
  leave none for saves. The flag is now written only when missing (a read
  costs little). auth_test checks 5 wrong guesses cost 6 writes.
- server.py (local only): the chunk and /api/alerts routes still looped over
  15m and 30m. `_CHART_BUILDERS['15m']` raised KeyError inside a broad
  except, so those passes did nothing; they are gone.

2026-11-27 (later) TIME GRID LOST WITH A LIVE BAR. app.js v680. User, with a
US30 Daily screenshot (saved view, no time lines, no grid tag): "the grids
disappear". `reelBarTimes` cached a bundle's times on the bundle (`_bt`), and
the display copies that add a bar (`reelLiveNextBar`, today's Daily bar from
the live price before the run adds it; `reelDisplayBundle`'s forming candle;
`reelWithFeedForming`'s `prev`) were plain `{ ...src }` copies that carried
that cache one date short. The Daily MA overlay on 1H / Monthly
(`ovDailyLines`) caches the PUBLISHED Daily bundle's times, so after it the
Daily chart's copy read no newest date, `gridGeometry.yearFrame` returned
null and no time line was drawn until the app restarted.
- `reelBarTimes` is now valid only for the `t` array it was made from
  (`_btT`); the overlay's two inline `h._bt` caches use it.
- `reelCopyForAppend` drops the bar-derived caches (`_bt`, `_sv` opening
  view, `_defBars`, `_cma` rolled MAs) on those copies. It sits inside the
  stretch tests/chart_refresh_test.cjs runs.
- Test: `grid_live_bar_checks.cjs` (1H with the Daily overlay, then Daily
  with today's live bar: grid lines and tag on open, after a poll, closed
  and reopened; 0 lines on v679), run from app_smoke.

2026-11-27 (later) CHART SCREEN WAITS FOR THE DATA. app.js v679. The first
release of #280 stopped at "Verify the release-check preview": the live
readability check opens the chart screen straight after start-up, before the
instruments load, and `chartScreenEnsure` saw an empty list and closed back
to the Watchlist (phone and laptop). Production was not touched. Now an
empty list with no data loaded yet waits, and `renderAll` calls
`chartScreenEnsure` again once the data is in; the laptop / iPad workspace is
left to `desktopChartRender` (checked with `desktopChartEligible`, not
`desktopChart.active`, which is only set a frame later). A start-up chart
link could hit the same. Test: `chart_early_open_checks.cjs` (data held back
2s, phone and laptop; fails on v678), run from app_smoke.

2026-11-27 (later) CHARTS TAB REMOVED; CHARTS OPEN FROM THE LIST. app.js v678,
style.css v465. User: "It's time to get rid of the chart tab but not the
charts ... the minimized charts gone as well. So from the watchlist i should
be able to open the full screen chart and when i close the chart i should
land back in the watchlist i am working on." iPad / laptop: "we keep the side
by side".
- No Charts button in the bottom nav; no reel of small chart cards. 'charts'
  stays as an internal screen (`#pane-charts`, `currentTab === 'charts'`): it
  is entered only through `openChartFor` and friends (Watchlist "Open chart
  in app", Market, Alerts, Active sectors, details, notification links,
  resume) and shows the chart full screen on a phone (`#chartFull`) or in the
  laptop / iPad workspace (`desktopChart*`, unchanged layout).
- Close (`chart-full-close`, now also shown in the workspace) runs
  `chartExit`: back to the tab the chart was opened from (`chartReturn`,
  default Watchlist), on the same list and filters; the page scroll is put
  back exactly when closed on the chart it opened on, otherwise the row of
  the chart last looked at is centred. The resume save keeps that tab
  (`s.back`).
- `buildReel` builds only `reel.list` (what ‹ › step through). Removed:
  `reelCardHtml`, `reelTrendMini`, `reelFill`, `reelEmpty`, `reelPaint`,
  `reelObserve`, `reelPaintVisible`, `reelRepaintAll`, `EXPAND_ICON`,
  `#reelNav` / `#reelEmpty`. `navigateToTab` / `doTabSwitch` accept a tab
  name with no button. A timeframe change redraws the open full screen in
  `applyTimeframe`. `chartFullName` is declared at the top (start-up reads it).
- Fixed on the way (iPad test): rotating from Slide Over back to full width
  left the chart full screen over the workspace (`desktopChartSelect` now
  also checks `desktop-chart`).
- Tests: `tests/chart_open.cjs` opens a chart as the list does; every check
  that opened a card and pressed expand now opens the chart directly.
  charts_row_checks / search_all_checks check opening from a filtered list
  or search and closing back to it; ipad_workspace / desktop_workspace check
  the workspace opens from the Watchlist and its close returns there;
  resume_place_checks: closing after a resume returns to the Watchlist.
  Card-only assertions (card header, card vs full-screen framing) removed.

2026-11-27 CURRENCY LADDER SET. app.js v677, sync Worker. User: "I need a different
ladder for anything currency related. Fx and their indices ... 10% yearly - M/3,
D/6, H/12 ... when i ask you to adjust the ladder you must ask which one".
- Two ladder sets now: STANDARD (`LADDER_HOME_SUB`, unchanged) and CURRENCY
  (`LADDER_HOME_SUB_CCY = { Y: { M: [3], D: [6], '1H': [12] } }`): a Yearly
  ladder's 10% gap shows every 3.3% on Monthly, 1.67% on Daily, 0.83% on 1H.
  A home the currency set lacks takes the standard one, so Monthly and Daily
  ladders on currencies are unchanged.
- Currency = group Currency (pairs), group Currency Index, and USDX (also
  filed under Currency Index): `ladderIsCurrency(name)`. Worked out at draw
  time, so Yearly ladders already on currencies change with no migration.
  `reelChannelsSvg` now takes the instrument name (`reelDrawName`).
- Alerts: sync Worker `HOME_SUB_CCY = { Y: [12] }` and `isCurrencyQuote`
  (Yahoo `...=X`, `CCY_...`, or USDX); a test checks it picks out exactly the
  Currency and Currency Index groups of Instruments.txt.
- Tests: `ladder_yearly_checks.cjs` runs twice from app_smoke, the second
  with TEST served as a currency (2 / 5 / 11 lines between Yearly lines on
  M / D / 1H; fails on the old code); ladder_alerts_test (121 levels a block,
  0.83% steps, the currency rule).

2026-11-27 (later) SMALLER LIVE DOT, SAME PULSE; TIME-LEFT BOX REMOVED.
app.js v676, style.css v464. User: "need the dot to be smaller and i like the
pulse around it", then of the grey box under the price tag (BTCJPY Daily,
14:45:10): "This grey price can go".
- The live bar's dot goes from r 9 with a 3-unit white ring to r 5 with a
  2-unit ring; the pulsing halo (r 20, scale .45 to 1.25) is unchanged.
- The time-left box (option G) is gone on every timeframe, with its 1s ticker
  (`reelLiveLeftTick`), `reelLeftText`, `reelTradesAllDay` and its CSS.
  `bundle._live` is now just true. app_smoke's share check is back to a plain
  SVG comparison (its countdown blanking had nothing left to blank);
  live_last_bar_checks asserts there is no countdown.

2026-11-27 (later) SHARE CHECK IGNORES THE LIVE COUNTDOWN. The first main
release of the live-bar marker (#275) stopped at "Verify the release-check
preview": app_smoke's "#chartFull chart is unchanged by sharing it" compares
the chart's SVG before and after a share, and on live data the 1H bar's
countdown (`data-live-left`) had ticked in between. Production was not
touched. The check now blanks that text in both copies, so only a change the
share makes still fails it. Run locally against release-check before the
re-release: app_smoke (SMOKE_LIVE) and chart_readability_browser pass.

2026-11-27 LIVE BAR: NO FROZEN HALF-HOUR, AND A DOT + TIME LEFT. app.js v675,
style.css v463. User: "price is updating but charts not", "I think i also
need a way to see it"; picked A + G from mock-ups (pulsing dot on the live
bar, time left under the price tag).
- The gap: the hourly run is dispatched about :25 past (UTC) and lands about
  :31, so from the top of each hour the published 1H bundle's forming hour
  had already closed (closes_at passed) and nothing on screen took the live
  price for half an hour. Daily the same from 00:00 UTC (02:00 SAST) until
  the first run of the day. Measured on the live app 2026-11-27 08:14 UTC:
  forming 07:00, closes_at 08:00, header price moving, chart still.
- `reelLiveNextBar` (display only, like the rest of the live bar): when the
  newest bar has closed and a live price falls in the next period, that
  period's bar is drawn from it: open at the last close, close at the price,
  high/low widened by every price seen on this page (`reelLiveSeen`), MA
  points following. 1H after the forming hour; Daily after the UTC day turns.
  Only for a market that traded the same period a day earlier, so a stock's
  after-close print never opens a bar its session does not have. Monthly and
  Yearly forming candles are not extended this way.
- Marker: while the newest bar follows the price (`bundle._live`) and is on
  screen, a pulsing dot on its close (`.reel-live-mark`, still under
  prefers-reduced-motion) and, under the price tag, the time left until it
  closes (`[data-live-left]`, ticked every second by `reelLiveLeftTick`):
  "32:15", "13:45:10", "4d 13h". Daily shows the countdown only for a market
  with weekend bars (closes at UTC midnight); a stock's Daily bar gets the dot
  alone, since the chart does not know its session close.
- Tests: chart_refresh_test.cjs (next bar on 1H and Daily, high/low kept
  across repaints, none for a market that did not trade that hour, countdown
  text); live_last_bar_checks.cjs (dot on a live bar, none on a rejected
  price, time left on 1H; yesterday's closed Daily bar keeps its close and
  today's opens at it, replacing "the last bar stays yesterday's").

2026-11-27 (later) CHART GLASS GREY, NOT BLUE. style.css v462. User, after
the blue liquid glass went live: "Change from blue to grey"; shown the grey
beside the blue, then "Deploy". Same glass (corner shine, diagonal streak,
1.5px gradient rim, inner glow, drop shadow); every blue is now neutral
grey: tint rgba(200,203,210,.06), rim middle rgba(112,118,130,.32), inner
glow rgba(100,106,118,.12), drop shadow black at .14. No size changes.

2026-11-27 BTCEUR, BTCGBP AND BTCJPY ADDED (Crypto, 853 -> 856 instruments).
User: "Please add btcjpy btcgbp and btceur to the list".
- Instruments.txt #860-862 (Crypto / Layer 1), Yahoo tickers BTC-EUR,
  BTC-GBP, BTC-JPY; prices come from the exchange, as for every crypto
  (crypto_exchanges.py): BTCEUR and BTCGBP from Coinbase (BTC-EUR, BTC-GBP,
  daily history from 2015, like BTCUSD), BTCJPY from Binance (BTCJPY). Coinbase
  has no BTC-JPY, and Binance's BTCGBP stopped trading in Dec 2023, so each
  pair reads the venue still trading it. Binance's BTCJPY starts 2024-03-12:
  about 990 daily bars on 2026-11-27, enough for MA500 but a short Monthly and
  Yearly chart. Volume is in each pair's own quote currency (EUR, GBP, JPY).
- Full names in publish.py: Bitcoin / Euro, Bitcoin / Pound, Bitcoin / Yen.
  Search needs no alias: "btc" and "bitcoin" match the names already.
- Checked before merge: exchange_feed.download at 1d, 1h and 5m for all three
  (latest closes 56,151 EUR, 46,980 GBP, 9,837,478 JPY).

2026-11-27 BLUE LIQUID GLASS ON THE FULL-SCREEN CHART BARS. style.css v461.
User: "Make the header and footer to have a thick shiny glass look"; picked
the phone full-screen chart's header and footer (not the app bar and tabs).
- First try (not shipped): grey tint 6% -> 16%, stronger top shine and a
  bevel. User: "Nope doesn't look like glass". Over a white chart, tint and
  shine alone read as white plastic, and the blur that makes glass read as
  glass is ruled out (the 2026-11-14 Safari lag).
- Mock-ups: liquid glass, liquid glass with blur, glossy blue. User took the
  liquid glass, "making the first one blue and not grey and shiny", then
  "Too blue", then picked "G", the lightest of three blues.
- Now: a corner shine from the top left, a diagonal reflection streak, a
  1.5px rim drawn by a gradient (white at the corners, blue along the
  middle, border was 1px white), a blue inner glow along every edge, a 5%
  blue tint, and a blue-grey drop shadow. Still no backdrop-filter.
- The radius, inset, padding and every control size are unchanged; the rim
  is 0.5px wider each side.
- app_smoke.cjs's glass checks hold: tint alpha 0.05 (0 < alpha <= 0.25), no
  backdrop-filter, radius 22px, 8px inset.

2026-11-26 A NEW LADDER ALWAYS LANDS ON SCREEN. app.js v674. User: "Ladder not
able to be placed on us500 montly chart", then a screenshot of US500 Yearly:
ladder selected, only a dashed line on 0.000, drawing 20/45.
- Cause, reproduced with the live US500 Monthly data: `channelAdd` offsets a
  new drawing by 12% of the price scale for every drawing in the chart's
  list, and that list holds a copy of every linked drawing (Daily, Monthly,
  Yearly ladders) whether the chart shows it or not. With many of them the
  new ladder was saved wholly below zero, where no ladder line is drawn, so
  the tap seemed to do nothing; each retry saved another unseen ladder.
- Now the offset counts only drawings the chart shows (`drawShownOn`) and
  wraps after four steps (12 / 24 / 36 / 48% of the scale), for every tool.
- `ladderBelowZeroOnce` (key sp-ladder-subzero-2026-11-26, after the first
  sync pull with the other ladder passes): a ladder whose every line, stacks
  included, is below 0 is deleted with its linked copies. Any ladder with a
  line at or above 0 is kept.
- Test: `tests/ladder_offset_checks.cjs` (app_smoke): 25 unseen Daily ladder
  copies in the Monthly list, a new Monthly ladder draws its lines (the old
  code saved it at p1 -135, no line drawn); a below-zero ladder is removed
  on all three timeframes, the Daily ladders kept.

2026-11-26 BARS ON THE WRONG UNIT OR LEVEL. data_fetcher. User: "check that all bars
are updating ... check all and time frames". A sweep of every live chart file
(851 instruments x 1H/D/M/Y, 684 files) found:
- x100 unit slips: Yahoo prints some JSE bars in rand among cents. Daily EPS
  (11 runs since 2024), MCZ, WEZ (2025-06-10 to 2026-06-02), SBK, PAN, CPR;
  1H KP2. `fix_hundredfold` pairs each x1/100 close step with the next x100
  one and puts the run between on its neighbours' unit; a FIRST unpaired step
  moves the oldest bars onto the newer unit; any other unpaired step is left
  alone (one missed step must never rescale good history). Also moves an
  Open/High/Low left 100x off its own close (UK bars: BP, SHEL, NWG ...).
  Runs in `repair_daily` (every Daily reader) and `load_1h`. After it the
  sweep finds no x100 step left except QUBT 2018 (x1/200) and US03M 2020
  (yield near zero), both real.
- 1H on another level than Daily: IHG 10,420 -> 140 and CPG 2,073 -> 26.69.
  Yahoo moved those London listings from pence to US dollars (~2 Jan 2026);
  its hourly history keeps the old bars in pence. APH and MNST 1H halved on
  their 2:1 splits: the hourly cache only appends. `align_hourly_level`
  (in `load_1h`, own feed only, before fix_hundredfold, whose band would
  read x1/75 as pence-to-pounds) scales older hourly bars by Daily close /
  last hourly close (5-date rolling median) where the recent dates agree
  within 10% and a block of older dates is off by more than x1.45.
- Going forward, `fetch_hourly` runs `_history_mismatch` on the overlap it
  downloads (Yahoo re-adjusts it after a split) and re-downloads the full
  hourly history, as `fetch()` does for Daily.
- Not changed: MRNA (+177%) and JMAT (+33%) agree on 1H and Daily (real
  moves). REC_IT (1H since 19 Nov, Daily since 24 Nov) and EPS 1H (since
  24 Nov) are stale; not addressed here.
- Tests: hourly_test PriceUnitTests (EPS/WEZ/CPR runs, a missed step,
  a stray high, a 2:1 split and a pence-to-dollar switch on 1H, a normal
  stock untouched). Golden snapshot identical.

2026-11-26 MONTHLY SHOWS THE MONTH IN PROGRESS. app.js v673, chart_feed. User,
after Brent Monthly "does not look right": it ended on October's 117.64 close
while Brent traded near 91 (the data matched Yahoo). Asked whether Monthly
should show the month in progress: "Yes monthly can also show progress".
Replaces "Monthly shows closed months only".
- Monthly/Yearly chunks come only from publish_htf (3rd-5th of the month), so
  a forming candle built there would miss most of the month. Every hourly run
  now writes `chart/M/forming.json` and `chart/Y/forming.json`
  (`chart_feed.forming_feed`, from the Daily bundles it already built, today's
  open bar included): per instrument the period in progress in yearly_bundle's
  `forming` shape (`live`, `asof`) plus `prev`, the period before it.
- App: `reelLoadChunk` merges the feed into every M and Y bundle
  (`reelWithFeedForming`): `prev` as a closed bar while the chunk lacks it
  (the 1st until publish_htf runs), then `forming` with its MA points.
  Yearly takes the feed's copy only when it is newer than its own (its own
  was days old: asof 2026-11-20/23 on 26 Nov). `LIVE_CHART_TFS` gains M, so
  the open chart follows the live price as D/1H/Y do. Display only: no
  signal, alert or ledger reads it. Local `server.py` has no forming route
  (the chart then shows closed bars, as before).
- Tests: htf_feed_test FormingFeedTest (Brent's November: 111.84 / 112.38 /
  88.11 / 91.22, prev October); `tests/monthly_forming_checks.cjs` (from
  app_smoke): last month filled in, forming candle, live price moves close,
  high and MAs, full screen reads "Still forming".

2026-11-26 REOPENS WHERE YOU LEFT OFF. app.js v672. User: the installed app "opens
fresh and resets"; asked, chose "Always where I left off" (only the place was
lost, not saved work). Replaces 2026-09-26's "opens on the Watchlist".
- Causes: iOS closes a backgrounded home-screen app to free memory, and
  `checkForAppUpdate` reloads after every deploy (4–11 a day that week). The
  tab, chart and scroll lived only in memory, so both landed on the Watchlist.
- `resumeSave` writes `swingpulse-resume` (tab, page scroll; on Charts the chart
  on screen, its timeframe, full screen, and the list set it came from) on
  hide, pagehide and just before the update reload. `resumePlace` puts it back
  after the first data load. Start-up still switches to the Watchlist first
  (the Charts code needs the whole file run); a first visit stays there.
- Not put back: a chart link or notification in the URL wins; a touch, wheel
  or key before the data arrives cancels it. Nothing is saved over the old
  place until it has been put back. The pan/zoom of a chart is not restored
  (it goes back to its saved view, as on any return to Charts).
- Tests: `tests/resume_place_checks.cjs` (from app_smoke): first visit on
  Watchlist; Charts + Monthly + full screen survive a reload; closed full
  screen stays closed; Market tab and scroll; a chart link wins. Fails on the
  old code. `fixturePage` clears the saved place so its checks start fresh;
  chart_readability_browser's phone reload now expects full screen back.

2026-11-26 YEARLY LADDER 1H SPLIT 10. app.js v671, sync Worker. User: "Make 1h by
10". `LADDER_HOME_SUB.Y['1H'] = [10]` (was 8): a Yearly 10% gap shows every 1%
on 1H; Monthly 2 and Daily 4 unchanged. Sync Worker `HOME_SUB.Y = [10]`
(alert lines every 1%). Tests: ladder_yearly_checks (9 lines between Yearly
lines on 1H), ladder_alerts_test (101 levels a block).

2026-11-26 YEARLY LADDER SPLITS 2 / 4 / 8. app.js v670, sync Worker. User: "10%
yearly is divided by 2 on monthly and 4 on daily", then "8 on hour".
- `LADDER_HOME_SUB.Y = { M: [2], D: [4], '1H': [8] }` (was 3 / 3 / 10 from the
  same morning): a Yearly 10% gap shows every 5% on Monthly, 2.5% on Daily and
  1.25% on 1H; each halves the one above.
- Alerts: sync Worker `HOME_SUB.Y = [8]` (alert lines every 1.25%).
- Tests: `tests/ladder_yearly_checks.cjs` (1 / 3 / 7 lines between neighbouring
  Yearly lines), sync-worker ladder_alerts_test (81 levels a block).

2026-11-26 DELETE NEVER REMOVES A DRAWING THE CHART DOES NOT SHOW. app.js v669 (same
release as Yearly ladders below). User: "my Bitcoin percentage lines ... have
disappeared. I didn't delete them", drawn on Monthly, same device.
- Cause, reproduced: a linked drawing keeps a copy in EVERY timeframe's list,
  shown only where its chips say, so a Monthly ladder has an unseen copy in
  the Yearly list. `activeIdx` (what Delete, Lock, colour, weight act on)
  fell back to the LAST entry of the list when nothing was selected, as after
  a delete. Placing a ladder on Yearly, deleting it, then tapping Delete again
  removed the Monthly ladder's unseen copy, and channelLinkSync ("deleted
  here, gone there too") removed it from Monthly, Daily and 1H.
- Now the fallback is the newest drawing this chart SHOWS (drawShownOn). A
  drawing the reader selected stays selected; "Show on" pins its drawing so
  switching its own chip off and back on still works.
- Recovery for lost ladders: Saved work (cloud icon) keeps 5 copies per
  device and the server's previous copy (at most hourly).
- Test: `tests/draw_hidden_copy_checks.cjs` (app_smoke): place, delete, then
  Delete twice more on Yearly; the Monthly ladder survives on all four
  timeframes (fails on the old code: removed from all four).

2026-11-26 YEARLY LADDERS CHAIN DOWN TO MONTHLY, DAILY AND 1H. app.js v669, sw.js,
sync Worker. User: "I've just placed a yearly chart, which should show daily
and hourly. I can't see the divisions on the daily". Cause: the Yearly chart
(2026-11-24) never got a `LADDER_HOME_SUB` entry, so a ladder drawn on Yearly
was an ordinary unlinked drawing on the Yearly chart alone. Asked, the user
chose "Same as Monthly" and, for Monthly, "Yes, split in 3".
- `LADDER_HOME_SUB.Y = { M: [3], D: [3], '1H': [10] }`: a ladder drawn on
  Yearly is `home: 'Y'`, linked, shown on Yearly, Monthly, Daily and 1H; each
  Yearly 10% gap is split in three on Monthly and Daily, in ten on 1H. Its own
  10% labels are bold where split, as a Monthly ladder's are.
- `ladderYearlyLinkOnce` (key sp-ladder-yearly-2026-11-26, after the first
  sync pull with the other ladder passes): a Yearly ladder drawn before
  (unlinked, no home) becomes one, so the ladder already placed shows without
  being redrawn. Linked ones keep their chips.
- Alerts: sync Worker `HOME_SUB.Y = [10]` (1% steps like Monthly) and
  `alertTitle` / sw.js name its own lines "Yearly".
- Tests: `tests/ladder_yearly_checks.cjs` (app_smoke; old ladder linked, 2 /
  2 / 9 lines between neighbouring Yearly lines on Monthly / Daily / 1H, none
  on Yearly, a new Yearly ladder is home Y on the four); sync-worker
  ladder_alerts_test (Yearly levels and titles).

2026-11-26 SEARCH FINDS EVERY INSTRUMENT FROM ANY LIST. app.js v668. User: "make
the search work in finding all instruments any list i may be".
- Watchlist: typed text looks through All markets, whatever list is open and
  whatever filter is set (`wlSearchRows`), with the same `matchesSearch()` as
  Charts (name, full name, group, sector, industry, aliases; it used to match
  only name, full name and group). Results are laid out by group as All
  markets is; the "Searching <list> only" chip is hidden meanwhile; no match
  reads "No instrument matches". Clearing the search goes back to the list and
  its filters, which stay set. `wlApplyFilters` no longer applies the search,
  so the chip counts are the list's.
- Charts: `reelFiltered` searches every instrument whatever set is in view (a
  Watchlist list, lookalikes, a Market tap). It used to search the set first
  and fall back to everything only when nothing in the set matched.
- Test: `tests/search_all_checks.cjs` (in app_smoke): a list holding TEST with
  a Crypto filter finds TEST3 and all three TESTs; clearing restores the list
  and filter; the Charts reel opened from the list finds TEST2 and all three.

2026-11-25 (22:20 SAST) BUY / SELL MARKER LINES THICKER, NO TEXT. app.js v667,
style.css v460. User: "Make the thick of buy and sell line thicker and remove
any text on it".
- Thin / Medium / Thick for Buy and Sell markers are 5 / 9 / 16 chart units
  (were 1.3 / 3 / 7; about 1.9 / 3.4 / 6 CSS px on a phone). A new marker
  starts on Thin, which was half a pixel. `REEL_VIEW_W` in app.js holds the
  same numbers for markers with an old bold setting and sizes the anchor dot
  (`r` at least 0.8 x the line width).
- The BUY / SELL word under / over the anchor is gone (`.reel-view-lbl` and its
  CSS removed); the green or red line and dot carry the side.
- Test: `tests/chart_view_mark_checks.cjs` (in app_smoke) places a Buy and a
  Sell from full screen and checks no text, Thin = 5 units, dot drawn.

2026-11-25 (06:05 SAST) MAGNIFIER READING ON TOP OF THE GLASS, ALONG ITS CURVE;
LIGHT RIM. app.js v666, style.css v459. User: "Put the information on top of
thr glass and let the info follow the curve of the glass and go light again in
the border".
- The price · date pill under the glass is gone. `reelLoupeArcSvg` puts an SVG
  `.reel-loupe-arc` 30px (`REEL_LOUPE_ARC_M`) out round the glass with the
  reading as a `textPath` on an arc just outside the rim, over the top,
  13px bold with a white halo. When the lens sits at the top of the chart and
  that arc would be off it, the reading runs along the bottom arc instead.
- Rim: 1px ring at 22% black (was 70%), softer shadow.
- Test: `chart_loupe_checks.cjs` asserts the reading runs on the top arc and
  sits above the glass; the copy is found as `.reel-loupe-inner svg`.

2026-11-25 (later) "SAME FRAME" SWITCH REMOVED. app.js v665. User asked why
their saved chart "seem to be resetting on my other charts"; one cause found
in the code: with "Same frame" on, saving the chart the frame came from
(reelViewToggle) and every switch tap called reelResetPanExcept, which
cleared the zoom, scroll and price of EVERY chart on every market, not only
the framed market's (its comment said the market's). Asked whether the switch
was on, the user answered: "Remove the same view feature".
- Gone from the Grid menu: "Same frame on other <Market> <TF> charts" and
  "Also over saved charts" (data-act frame-lock / frame-over), with
  reelFrames, reelFrameOf, reelFrameLock, frameViewKey, saveKeyOf,
  reelFrameSeedBack/Seeded, reelFrameFromView, reelFrameCapture,
  reelResetPanExcept and the frame branch of reelStockView (its `lead`).
- Save is always the chart's own view (NAME|TF[|L]), as before 2026-11-16.
  A frame still stored on a device (tfOverlay.frame) is no longer loaded and
  drops on the next overlay save. NAME|TF[|L]|F views left in saved views are
  not read; they stay in the synced data, unused (deleting them would cost a
  sync write per key).
- Unchanged: saved views, coming back to a saved chart puts it back on its
  saved view (2026-11-03), the timeframes' opening frames, Chart range.
- Tests: app_smoke.cjs (no switch in the menu; a device with an old frame and
  an |F price opens on its own saved view), stock_view_test.cjs,
  time_grid_test.cjs.

2026-11-25 (05:35 SAST) READABILITY CHECK READS LINE WIDTHS RACE-FREE. Tests only.
The #258 release (magnifier) went live and passed "Verify the live app",
then "Verify released chart weights and exact production assets" failed at
`chart_readability_browser.cjs` "native preference restored": `NaN !== 2.45`
at 390px after the reload. The failure screenshot shows the chart drawn with
its MAs. Since the live last candle (2026-11-24) a live price repaints the
open chart (`reelRepaintLiveForming`), which replaces its lines; `widthOf`
found the line through a locator and read it in a second step, so a repaint
in between left a detached element (computed stroke width "", NaN). It passed
on the four releases before. `widthOf` now finds and reads the line in one
page task, waiting up to 15s for a finite width; the card-view read uses it
too. A missing line still fails (timeout).

2026-11-25 (05:05 SAST) MAGNIFIER SHOWS WHAT IS BEHIND IT; 280px, 1px RIM.
app.js v664, style.css v458. User: "The magnifying glass is misaligned i have
to go up a lot to see bars that are not even high and the circle is smaller
and border to thick".
- Measured first (390x844 and iPhone 13 emulation, touch): the old lens was
  exactly on the point under the fingertip (within 1px), but that point is
  154px BELOW the glass centre (`REEL_LOUPE_R` 120 + `REEL_LOUPE_GAP` 34), so
  the bars seen in the lens were not the bars behind it, and the finger had
  to go that far further up. `reelLoupeMove` now magnifies the point behind
  the lens centre; the cross-hair and the price/date readout read that point.
  The lens sits 190px above the finger (R 140 + gap 50, room for the readout
  pill between glass and fingertip). Near the top it stops at the chart's top
  edge (half the glass shows); at the sides it runs off screen instead of
  sliding sideways, so its centre never leaves its point.
- 280px across (`REEL_LOUPE_R` 140), zoom unchanged at 1.8x. The rim is a 1px
  ring (box-shadow) instead of a 2px border; under `box-sizing: border-box`
  that border had also put the cross-hair 2px off the magnified point.
- Test: `tests/chart_loupe_checks.cjs` asserts the lens is 280px and that the
  point at the copy's centre is the point behind the glass centre (the old
  code is 154px off).

2026-11-24 (19:30 SAST) HOURLY RUN MOVED FROM :05 TO :25. Cron Worker only
(webapp/cron-worker); no app or engine change. User: "1h bars not updating????"
Measured on the 18:05 SAST run (16:05 UTC): 851 1H charts, 513 with a forming
candle; every open instrument WITHOUT one was a Yahoo-delayed feed (futures
22, .DE 36, .PA 35, .MI 28, .MC 19, .SW 14, .AS 14, cash indices 8, .OL 3,
.CO 3), every one WITH one real-time (FX 57, crypto 55, US stocks, .ST).
Yahoo's regularMarketTime lagged by 10 minutes on CME/COMEX/NYMEX (GC=F,
ES=F, BZ=F) and 15 on LSE/Xetra. Fetching at ~:06 therefore:
- published the previous hour as closed with a close 10-15 minutes early
  (gold 15:00 UTC bar: published 3559.88 against Yahoo's final 3567.8 less
  the 11.82 level shift = 3555.98; open/high/low matched exactly). The next
  run heals it (incremental re-request, keep='last'), but 1H signals and
  alerts were computed on the short bar first;
- had no bar for the new hour, so _attach_forming had nothing to attach
  and the 30s live price (reelDisplayBundle) had no candle to move: those
  charts sat still for the whole hour.
Not the cause, checked: the fetch age gates (1H uses 0.15h), chart_cache
(digest of the parquet read), silent download failures (no WARN in the log).
- wrangler.toml crons "25 * * * *" (dispatch) and "55 * * * *" (backup, the
  same 45-minute rule); BACKUP_CRON follows. Data now lands ~:31 instead of
  ~:11 for every instrument, real-time feeds included (user chose this over
  a delay-aware closed-bar rule that would keep :05 but hold the delayed
  feeds' bars back an hour).
- Test: cron_worker_test now also asserts wrangler.toml's crons are the two
  the Worker tells apart (a backup cron the Worker did not recognise would
  dispatch every time).

2026-11-24 (05:27 SAST) SYNC RECOVERY COPY AT MOST HOURLY (KV WRITES HALVED). Sync
Worker only; no app change. User asked what Cloudflare's emails said: "KV
daily operation limit 50% reached" on 17 and 23 Nov. Cloudflare's GraphQL
analytics (kvOperationsAdaptiveGroups) showed writes are the limit: 1,000 a
day on the free tier, against 200-350 on a normal day and 616 (17 Nov) / 531
(23 Nov) on busy ones; reads ~1.5-3k of 100k. Every PUT /sync wrote twice,
`<user>:prev` and the blob. Offered: do nothing, take the copy hourly, or
Workers Paid ($5/month); the user chose the hourly copy.
- PUT /sync takes `<user>:prev` only when `<user>:prevAt` is an hour old or
  missing (PREV_EVERY_MS), and stamps it; otherwise it writes the blob alone.
  A save costs 1 write instead of 2, plus 2 once an hour per user.
- The copy (GET /sync/backup, the app's "Preview previous synced copy") is
  now the state before the latest hour of edits, not before the very last
  save. Still one generation; the app shows its date.
- Test: sync-worker saved_work_test (write counts with a mocked clock: 1, 3,
  1, 1, 1, then 3 an hour on; the backup endpoint serves the copy). Fails on
  the previous Worker.

2026-11-24 (02:04 SAST) YEARLY GRIDS 10Y AND 20Y ONLY. app.js v663,
chart-preferences.js v16, grid-geometry.js v21. User: "Make yealy time grid 10
and 20 only". Yearly's grid menu offers 10Y (default) and 20Y and nothing
else (ONLY_GRID_CODES); the 40/50/80/100-year choices of 2026-11-23 are gone
from chart-preferences and grid-geometry, and a saved one reads as the
default. The sync Worker still accepts those codes, so a device on the older
build cannot fail a sync. Monthly keeps all of its grids, 10Y and 20Y included.
Test: yearly_chart_checks (10Y on by default, 20Y saved, decade labels,
Monthly unchanged).

2026-11-24 (01:58 SAST) LIVE LAST CANDLE ON 1H AND DAILY. app.js v663. User: "price
feed changes must happen on open chart"; offered every timeframe with a
forming bar, a live price line, or Yearly only, they chose every timeframe;
told that was ~half a day and that 1H and Daily give nearly all of it, they
chose "Do the smaller version, 1H and Daily". App only; no data change.
- Daily: the published bundle's last bar is already today's bar in
  progress from the hourly run (build_daily reads the cache, which keeps the
  raw bar; checked on R2 2026-11-23). While it is open (final once the next
  UTC day begins, drop_unfinished_daily's rule) a live price dated that UTC
  day moves its close and widens its high/low; each MA's last ribbon point
  moves by (price - close) / period (reelLiveLastBar).
- 1H: the forming hour (chart_feed._attach_forming) takes a live price
  inside its window, from its start to closes_at (reelFormingWindow). Yearly
  keeps its own window (newer than `asof`).
- The same 25% band (LIVE_FORMING_BAND), shared in reelLivePrice. Display
  only: the published arrays, signals and alerts never see the live price.
- Every 30s poll on Charts repaints the charts in view on 1H, Daily and
  Yearly (reelRepaintLiveForming), except one a finger or the mouse is on
  (host._reelBusy, the gesture's pointer map): a pan or drag is not cut short.
- reelDisplayBundle(bundle, name, tf) now redoes from `_base` any bundle with
  a live candle; reelFormingWindow and LIVE_LAST_BAR_TFS sit between it and
  the SVG builder because tests/chart_refresh_test.cjs runs that stretch alone.
- Monthly unchanged (its last bar is the last closed month).
- Test: tests/live_last_bar_checks.cjs (app_smoke): Daily card and full
  screen, MA end points, off-level price ignored, 1H forming hour, a closed
  (yesterday) Daily bar untouched. Fails on the previous app.js.

2026-11-24 (01:29 SAST) YEARLY TIMEFRAME. app.js v662, chart-preferences.js v15,
freshness.js v8, grid-geometry.js v20, saved-work.js v3; sync Worker. User:
a Yearly timeframe; told only 48 of 798 instruments had the 50 years a yearly
MA50 needs, they chose "Build without ma", then: "must run monthly ...
showing where the candle or bar is month by month", "Maybe add 10ma" (asked:
yes), "the time grids are 40 50 80 and 100" (asked: years per line), "Price
changes live" (asked: the forming year follows the live price).
- config.TIMEFRAME_TABLE row Y (chart 'htf', builder build_yearly). Button,
  menu and ‹ › steps come from the table: 1H, Daily, Monthly, Yearly.
- Data: chart_feed.yearly_bundle (main._resample_yearly, 'YE' stamped
  1 Jan) from the whole Yahoo history. Closed years are the bars; the year in
  progress rides apart as `forming` (the 1H forming hour's shape) with
  `live: true` and `asof` (its newest daily bar). MA10 (YEARLY_MA) where ten
  closed years warm it, plus the forming point. Three years at least
  (YEARLY_MIN_BARS) or no chart. Published as chart/Y/<chunk>.json with its
  own chart/Y/index.json (OWN_INDEX_TFS, like Monthly).
- EXCEPTION to "finished bars only", Yearly only and by the user's ask: the
  forming year is shown. It is display-only (reelDisplayBundle), never in the
  closed arrays, and no signal reads Yearly.
- Schedule: no new cron. tools/publish_htf.py builds Y with every M run
  (RIDES_WITH, with_riders): the 3rd-5th, and the workflow's 'M' choice by
  hand. No activity/Y.json (ACTIVITY_TFS = W, M). Coverage floor 50%.
- Live: while a Yearly chart is on screen, each 30s poll (chartPaintLive ->
  reelRepaintLiveForming) redraws it; reelLiveForming moves the forming
  close to wlQuote's price, widens its high/low and redoes the MA10 point,
  once the price is newer than `asof` and within 25% of the published close
  (LIVE_FORMING_BAND; a futures print against a cash index is not used, the
  candle shows its published close). reelDisplayBundle keeps `_base` so a
  repaint redoes a live candle from the published bundle; a 1H forming
  candle is returned unchanged as before.
- Grids: Yearly offers 40Y, 50Y, 80Y and 100Y only, counted from 2000
  (2000, 2040...; 1950, 2000, 2050...); 40Y by default. Most Yearly charts
  start after 2000, so often no line is in view: the axis then names its two
  ends by year (reelEndStopLabel). Monthly's grids are unchanged.
- "Last completed yearly bar" / "Y candle · Still forming" read as the year
  (freshness.chartTime), not "1 Jan".
- Found while testing: four timeframe whitelists that would have dropped
  Yearly work. saved-work.js refused the whole backup ("Invalid drawing
  timeframe") once a Yearly drawing existed; the sync Worker's
  saved-work-store.js dropped Yearly drawings, views, overlay rows and grid
  choices (and did not know Y40-Y100); chart-preferences.js would not keep a
  Yearly grid choice; app.js ovTfOk refused Yearly overlay rows. All take Y.
- Tests: htf_feed_test (bundle, forming, MA10, schedule, riders, table),
  tests/yearly_chart_checks.cjs (app_smoke; live forming price, off-level
  price ignored, grids, saved choice, steps), sync-worker saved_work_test
  (Yearly survives the merge; fails on the old Worker).
- Data job: run publish-htf.yml with 'M' after the release (builds M and Y).

2026-11-24 (00:56 SAST) TODAY'S % CHANGE ON THE CHART HEADER, NOT THE PRICE. app.js
v661, style.css v457. User, after #250 went live: "That is not feed i wanted i
wahted price change in percentage green up red negative or down and also on the
right not left".
- The price #250 put after the ticker is gone. In its place, at the RIGHT end
  of the card's name line and of the full-screen line under the ticker (after
  the full name): today's % change on the previous close, `wlQuote().pct`, the
  Watchlist row's number, green up (--buy), red down (--sell). Full screen
  uses its own darker --buy/--sell for the white background, as elsewhere.
- Same live polling as #250 (30s while Charts is on screen; charts in view
  and the one open full screen).
- Not changed, told the user: the card's second line still shows the move
  from the published data (`reel-move`: the last finished Daily bar's %, or
  the Watchlist's sort period, e.g. 1W). Through a trading day it can differ
  from the live % above it.
- Test: tests/chart_head_change_checks.cjs (renamed from
  chart_head_price_checks.cjs): +2.50% green on the right, then -1.00% red
  on the right in full screen and on the card.

2026-11-23 (21:21 SAST) FULL-SCREEN ARROWS HIT THEIR OWN BUTTON. style.css
v456. User (phone screenshot of the full-screen footer): "the arrows on both
sides get mistaken for the middle button with the menu button".
- Measured at 390px: the timeframe arrows took taps on 19px and the chart
  arrows on 23px, 0-2px from the 92px Daily pill and the 62px counter, so a
  thumb aimed at an arrow often opened the menu. Seven 44px targets cannot
  fit the 373px row beside "Monthly ▾" (64px of text) and "842/850" (62px).
- Each arrow's tap area (::after, above the menu) now reaches 10px over its
  menu's near edge and 5px outward (4px over at <360px, where the counter is
  ~26px wide). The arrows are drawn the same size.
- Save | Draw side padding 5 -> 2px at 360px and up; the even spacing puts
  that room between the three groups (3px -> 6px at 390px).
- Tap widths at 390px, before -> after: arrows 19/23 -> 32/36px, Daily 92 ->
  74px, counter 62 -> 48px, Save 58 -> 52px, Draw 61 -> 55px. 320px: arrows
  18-23 -> 25-30px, counter 26 -> 25px.
- Trade-off: a tap on the outer 10px of the Daily pill or the counter now
  steps instead of opening the menu.
- Test: tests/footer_tap_checks.cjs (from app_smoke.cjs; fails on the old
  CSS at 390px with "takes taps on 19px").

2026-11-23 (21:14 SAST) PRICE BESIDE THE CHART'S NAME. app.js v660, style.css
v455. User: "have the price feed on the head next to the instrument name".
- The chart card header shows the price right after the ticker, on the same
  line. Full screen shows it on the line under the ticker, before the full
  name: the title line there sits beside the action buttons (178px wide on a
  390px phone, 108px at 320px), so a long ticker (BCHAIN_NFT) with a
  six-figure price clipped the price; on the card it fits even at 320px.
- The number is `wlQuote`'s, the same as the Watchlist row: the newest of
  `/live` and quotes.json. Its quote age is the tooltip; the card's % move
  is unchanged (still the last finished Daily bar's move, not the live one).
- The live poller (`modules/live-prices.js`, 30s) now also runs while Charts
  is on screen, for the charts in view (a screen either side, max 20) plus
  the one open full screen; it polls at once on entering Charts, 0.7s after
  the reel stops scrolling, and on opening a chart not yet priced. Leaving
  for Alerts or Market stops it, as before. Switching Charts -> Watchlist
  restarts the clock so the rows are priced at once.
- Test: tests/chart_head_price_checks.cjs (from app_smoke.cjs; serves its
  own quotes.json and /live reply, as the fixture has neither).

2026-11-22 (11:52 SAST) BIG-FUND 13F MOVES ON THE MONTHLY CHART. app.js v659,
style.css v454, modules/fund-moves.js v1 (new). User: show who of the big funds
buys and sells, as "red and green markers that show the information on a pop
up when I tap the marker", "a switch for on and off", per quarter, and on the
indices the stocks belong to.
- Data: webapp/holdings_feed.py reads each fund's SEC 13F filings from Q2 2013
  (amendments: restatement replaces, new holdings add; a fund whose filer ID
  changed is followed across IDs, Pershing Square and Greenlight so far),
  maps CUSIPs to tickers with OpenFIGI (map kept on R2 as
  holdings_cusips.json), adjusts for splits (yfinance) and keeps a move when
  the stock was >= 0.5% of the fund's book and the shares changed >= 25%, or
  the position is new or gone. Value units are read off each filing: some
  funds (Duquesne) still file thousands in 2026. Index charts (US100, US30,
  US500, SOX) get one marker per quarter, the net of the moves in the stocks
  Instruments.txt files under them. Output holdings.json on R2.
- Funds and the five rules they meet: config.SMART_MONEY_FUNDS;
  tools/holdings_report.py prints each fund's numbers against them.
- Built by tools/publish_htf.py on the Monthly run (and --holdings-only), when
  SEC_USER_AGENT is set (the SEC refuses a client with no contact address).
  A failure costs the markers' refresh, never the charts.
- App: on Monthly, a red marker above the quarter-end bar (funds that sold)
  and a green one below (bought), with the number of funds when over one.
  Tap one: a pop-up with each fund, its founder, the move, shares, rough
  dollar size, share of the fund, and the disclosure date; the quarter is
  shaded while it is open. Grid menu switch "Big-fund moves (13F)", on by
  default, device-only (tfOverlay.smart).
- Grid menu placement fixed: the menu hangs off the card, which makes
  `fixed` relative to the card, so on a phone it opened ~160px low and its
  bottom rows (the volume switch, now the 13F switch) were off the screen
  or under the tab bar. It is measured and corrected, and stops above the
  tab bar.
- Tests: tests/holdings_feed_test.py (offline, run from htf_feed_test.py),
  tests/fund_moves_checks.cjs (run from app_smoke.cjs; fixture in
  browser_fixture.py).

2026-11-21 (18:58 SAST) THIN CHANNEL A LITTLE DARKER GREY. style.css v453.
User, after the #245 revert: "Make channel a lil darker grey". Thin channel
edges 1.4 -> 1.9 units, midline 1 -> 1.4, both at full strength (edges were
95%, midline 90%). A small step: #245 had taken them to 2.6 / 2.4 and pure
black, which was reverted. Colour, Medium, Thick, dashes and the zero line
are unchanged.

2026-11-21 (15:25 SAST) PR #245 REVERTED. app.js v658, style.css v452. User:
"Revert back", then chose "Everything today". The three entries below
(14:55, 15:05, 15:15) are undone: channels, their Thin / Medium / Thick
widths and dashes, the dotted-channel dot rules and the price-zero line are
exactly as before #245 (zero line #111, 6 units, following Grid weight).
Versions moved FORWARD past the live #245 build, not back.

2026-11-21 (15:15 SAST) CHANNEL EDGES PURE BLACK. app.js v657, style.css v451.
User: "I wanted color black on channel then 0 level thin and black". Lines
were already forced to #14140f (`drawColor`), drawn at 95% on channel edges.
`reelChannelSvg` tags a channel's two edges `reel-ch-line`; CSS draws them
#000 at full strength on every weight; the midline (already #000) goes from 90% to full. Trend,
horizontal and vertical lines share `reel-ch-edge` and keep #14140f. The
drawing's Intensity still applies. The zero line is as in the 14:55 entry.

2026-11-21 (15:05 SAST) CHANNEL THIN AND MEDIUM NEVER ALIKE. style.css v450.
User, after the Thin channel went to 2.6 / 2.4: "Thin and medium line must
never be the same especially dash line". Medium channel edges 3.5 -> 4.5,
midline 2.5 -> 3.8 (Thin 2.6 / 2.4, Thick 7.5 / 5 unchanged: about 1.7x per
step). A dashed channel's dashes now lengthen with its weight as the older
`is-w2` / `is-w3` channels already did: Thin 18/11 (midline 10/10), Medium
22/12 (12/12), Thick 28/14 (15/14); before, all three drew 18/11.
Dotted channels: Medium edges now draw the --dd-m dot and Thick --dd-l, as
intended on 2026-11-07; the close-set rule's six :not()s outranked those
rules, so all three weights drew Thin's dot. Fixed for channels only (the
Daily ladder's bold 20s on 1H have the same latent issue, left alone).

2026-11-21 (14:55 SAST) THIN CHANNELS AND THE ZERO LINE DRAW BLACK. style.css v449.
User: "Make the thin channel line black. Currently grey. Then make the 0 level
thin and black" (asked: the channel on Thin, and the price-zero line on all
timeframes).
- Thin channel: edges 1.4 -> 2.6 units, midline 1 -> 2.4, opacity 1. The
  colour was already near-black (#14140f); the width (~0.5 CSS px on a phone)
  is what antialiased it to grey. A colour the user picked still applies.
  Medium (3.5 / 2.5) and Thick (7.5 / 5) are unchanged, so Thin and Medium
  midlines are now close (2.4 vs 2.5).
- Price-zero line (`.reel-zero`): #111 6 units -> #000 2.6 units, still
  dashed 22 / 12, and no longer follows Grid weight (it was 2 / 3.5 / 6).
  The "0" label is unchanged.

2026-11-21 (03:49 SAST) SAVE A PRICE UNDER THE SWITCH (user: "Leave the price but give me
an option to save under new conditions when the switch is on like if i open
a price or close it"; asked and confirmed: the price of a chart following the
frame, kept for while the switch is on, dates still the frame's). app.js v656,
style.css v448. Declined at the same time: a shared % scale across charts.
- On a chart a market's frame applies to (`reelFrameLock(name)`), Save reads
  and writes `NAME|TF[|L]|F` (`frameViewKey`, `saveKeyOf`): only its price is
  read back (`reelViewSeedPrice`), the dates stay the frame's
  (`reelViewSeedTime` returns early). Its normal saved view is never touched.
  Tap "Saved" again to go back to the auto-fitted price.
- Replaces the held (disabled) Save of the 03:21 entry: under "Also over
  saved charts" Save now saves this price instead, so it no longer risks the
  chart's own view. The `:disabled` style is gone.
- The `|F` views saved under the 2026-11-16 switch are read again, as these.
- The chart the frame came from is unchanged: its Save is its own view and
  moves the frame for the others.
- Checks: app_smoke.cjs (a chart following a frame taken on another stock,
  with "Also over saved charts" on: the frame's dates with the price saved
  under |F, its own view untouched by forget and save).

2026-11-21 (03:21 SAST) "ALSO OVER SAVED CHARTS" (user, after the per-market
frame went live: "Can I also get an opinion to overwrite"; asked, they chose
to override while it is on and keep the saved views, not replace them).
app.js v655, style.css v447.
- Under a market's "Same frame" switch, a second switch: "Also over saved
  charts" (`over` on `tfOverlay.frame[tf][scope]`). On, `reelFrameLock` frames
  the charts of that market that have their own saved view too; the chart the
  frame came from is still left alone.
- Those charts' saved views are not touched: `reelViewSeedTime` /
  `reelViewSeedPrice` skip them while overridden (`reelFrameOverrides`), and
  they are back when the switch is off.
- Their Save button is held (disabled, dimmed, with a title saying why): the
  view on screen is the frame, and a tap on "Saved" would have forgotten the
  chart's own view unseen.
- Checks: stock_view_test.cjs (override in its market only, source and other
  markets untouched, view kept), app_smoke.cjs (switch only under a frame,
  source's Save stays usable). The fixture has one instrument, so another
  chart taking the frame is covered by the unit test, not the browser.

2026-11-21 (00:30 SAST) "SAME FRAME" IS PER MARKET AND LEAVES THE SOURCE
CHART ALONE (user: "if i open an instrument and i analyze it and save it's
frame view, then once I switch it on then the saved view must then apply to
that sector or other instruments but not changing the one I am working on but
other similar to it"). app.js v654. Asked which group and what happens to
charts with their own saved view, they chose "Same market" and "Keep their
own". Replaces the 2026-11-16 design below, which framed EVERY chart on the
timeframe, all markets, paused every saved view (the one being worked on
included) and let Save on any chart re-frame all of them.
- One switch per timeframe AND market (`reelMarketScope`: Stocks, Indices,
  Energy, Commodities, Crypto, Currencies, Other), stored as
  `tfOverlay.frame[tf][scope]` (`reelFrames`, `reelFrameOf`). The old
  one-per-timeframe shape is read as the frame of the market it was taken on.
- Switching it on takes the chart's SAVED VIEW dates when it has one
  (`reelFrameFromView`), else the dates on screen, and keeps that chart where
  it is (`reelResetPanExcept`).
- `reelFrameLock(name)` frames a chart only if it is in that market, is not
  the chart the frame came from, and has no saved view of its own.
- Save is always the chart's own view (`NAME|TF`); the `|F` key is no longer
  written or read. Saving the source chart again moves the frame for the
  others. `|F` views already saved are left in the data, unread.
- A chart no longer reads another market's time grid under the switch
  (`reelGridScope` is the chart's own market).
- Menu line: "Same frame on other <Market> <TF> charts".
- Checks: stock_view_test.cjs (per-market rules, old shape), time_grid_test.cjs,
  app_smoke.cjs (source chart unchanged, own key, frame follows its save).

2026-11-20 (14:57 SAST) NEW LISTINGS NO LONGER FAIL THE HEALTH CHECK. User:
"Ran failed". The 14:05 and 14:35 SAST publish runs uploaded fine but went
red on `health_check.py`: "1 instrument(s) missing from the run —
['ANTHROPIC']", "total 851 != expected 852". ANT had 1 daily bar, so
`fetch_all` skipped it (MIN_ROWS_REQUIRED 10), while `load_instruments()`
still counted it as expected: every hourly run would have failed until about
3 Dec. `_fetch_all_parallel(short=)` now collects instruments that returned
SOME bars but too few; `main._retire_stale` writes them as `pending` in
`retired_instruments.json`; `load_instruments()` leaves pending tickers out
like retired ones (`instruments.pending_tickers`); `summary.json` names them
under `pending` and the health check prints them. An instrument that returns
NO data is still missing and still fails the check. Tests in
`tests/retired_instruments_test.py`.

2026-11-20 (13:14 SAST) ANTHROPIC ADDED (ANT). User: "Add anthropic to the list".
`../Instruments.txt` #859 `ANT | ANTHROPIC | AI Theme | Technology |
Software - Infrastructure`, in the AI pure plays beside CEREBRAS (853
instruments). Anthropic listed on the Nasdaq on 2026-11-19 (IPO priced
2026-11-18). With one or two daily bars it is skipped by
`data_fetcher._fetch_all_parallel` until it has MIN_ROWS_REQUIRED (10) daily
bars, about 3 Dec 2026, then lists with price only; MA50 and signals follow
at 50 bars, the 1H chart at 200 hourly bars, as for CEREBRAS. Not fetched
from the build machine (Yahoo is not reachable there).

2026-11-20 (13:07 SAST) 2H AND 4H REMOVED FOR GOOD. app.js v653, style.css v446,
chart-preferences.js v14, grid-geometry.js v19. User, the same day they went
live (12:35 SAST): "2 and 4h will never be used ever again", then "Remove now".
- The 2H/4H part of #236 is reverted: no table rows, no `build_2h` /
  `build_4h` / `_frame_nh`, no 1H drop-down (`TF_GROUPS`, `tfGroupMenu*`, its
  CSS), no 4H opening frame / grid default / year lines. 2H and 4H are back in
  `publish.RETIRED_CHART_TFS`, so the next hourly publish deletes their R2
  folders. A saved 2H / 4H chart choice opens on Daily; the app removes the
  `sp-tf-group-last` key.
- Kept from #236: ladder split lines drawn when zoomed in between 10% lines
  (`subDrawn`, `ladder_zoomed_in_checks.cjs`) and dashed ladders on Medium.
- Kept from #238: the live checks close full screen; `live_order_checks.cjs`
  now runs autoplay -> magnifier on one page and fails if full screen is left
  open.
- Release validator and `four_hour_test.py` assert 2H and 4H are gone.
- Versions moved FORWARD past the live 2H/4H build, not back.

2026-11-20 (12:16 SAST) LIVE CHECKS LEAVE FULL SCREEN; LIVE ORDER RUN LOCALLY. Tests only.
The #236 release (2H/4H, ladder fixes) stopped at "Verify the release-check
preview" (before production; the live app was unchanged, the 2H/4H data was
on R2 unread): `chart_tf_group_checks` could not click the Charts tab under
the full-screen chart `chart_loupe_checks` had left open. Live runs share one
page; locally each check opened its own, so it never showed. The magnifier
check now closes full screen in live mode, the drop-down check closes it
first, and `tests/live_order_checks.cjs` (in app_smoke) runs the three in the
live order on one local page. Run that way, the old checks fail with the same
timeout; the fixed ones pass.

2026-11-20 (11:55 SAST) LADDER SPLIT LINES ZOOMED IN; DASHED LADDERS ON MEDIUM.
app.js v652 (same release as 2H/4H below).
- User: "the ladder lines sometimes on the 1h they do not show then on
  pinching the price in that's when they show". `reelLadderSvg` counted only
  the 10% lines as drawn: zoomed in between two of them on 1H, with only the
  finer split lines on screen, the whole ladder gave way to the "ladder
  off-scale" tag. Split lines on screen now count (`subDrawn`). Test:
  `tests/ladder_zoomed_in_checks.cjs` (fails on the old code with "ladder ↓
  off-scale", passes now).
- User: "the standard dash lines should be on medium and not strong". New
  ladders (Daily and Monthly) start dashed on Medium (`strokeWeight: 2`, set
  in `channelAdd`), and switching a ladder to dashed puts it on Medium; Daily
  started Thin and Monthly Thick. Ladders already drawn keep their weight.
  Channels are unchanged (dashed, Thin).

2026-11-20 (11:45 SAST) 2H AND 4H CHARTS BACK, IN THE 1H DROP-DOWN. app.js v652,
style.css v445, chart-preferences.js v13, grid-geometry.js v18. User: "i want
charts only and make both under 1h button as a drop-down".
- `config.TIMEFRAME_TABLE` has 2H and 4H rows between 1H and Daily:
  `signals: False` (no columns, alerts, trend read or workflow), `chart:
  'run'`, `group: '1H'`. `derive_timeframes` passes `group` to the app.
- `chart_feed.build_2h` / `build_4h`: `load_1h` in bars counted from each
  session's open (`_frame_nh` -> `main._resample_4h(hours=N)`, so a US stock
  is 2 bars a session on 4H and 4 on 2H whatever the season), exact
  50/250/500, a forming bar (`_attach_forming`). 2H carries
  CARRY_MONTHS_2H (12); 4H everything the hourly cache holds past MA500's
  warm-up; both capped at 4,400 bars. 4H draws with MA50 alone on a young
  listing. No `context`, so they stay out of setup, alerts and workflow.
- `publish.RETIRED_CHART_TFS` no longer lists 2H / 4H (the prune guard
  would have refused a live timeframe on it).
- App: the header's 1H button is the group's button (`TF_GROUPS`,
  `tfGroupMenuOpen`). From another timeframe a tap opens the hourly chart
  last used (`sp-tf-group-last`, 1H the first time); while 1H / 2H / 4H is
  on, a tap opens the drop-down (1H, 2H, 4H). The button reads the one on,
  with a caret. 2H / 4H have no `#tfBtn` of their own. The full-screen
  timeframe menu and its ‹ › list all five.
- Opening frames: 2H the 1H month frame; 4H quarters (last quarter and
  this one), grid default Quarter, bold year lines as on 1H.
  `isIntradayTf` reads the table.
- Release validator: 2H / 4H in the live table, their chunk for the checked
  instrument, the 50/250/500 ribbon, no signals, typical bar spacing.
- Tests: `tests/chart_tf_group_checks.cjs` (app_smoke, local and live);
  `four_hour_test.py` checks session-anchored 2H/4H bars and the forming
  bar; the table / prune tests list 2H and 4H.

2026-11-20 (11:11 SAST) LIVE CHECKS VERIFY THE BROWSER'S OWN BUILD. Tests only.
#234's production check ("Verify the live app", 2026-11-17 16:35 SAST) went
red although `live_release_wait.cjs` had passed: the browser under test ran
the previous style.css (the new no-selection rule missing; `touch-action:
manipulation` was older). The deploy itself had gone out. Two releases in a
row (#233 old app.js, #234 old style.css) Cloudflare answered Node with the
new deployment and the browser opened next with the old one.
`tests/live_page_build.cjs` now runs INSIDE the page after it loads: it reads
every same-origin static script and stylesheet the page loaded from the
browser cache (the copies it used), compares SHA-256 with this build, and the
page's asset list with the built index.html; if anything differs it waits 5s
and reloads, up to 150s, then fails naming the files. Called after the first
load in the live runs of `app_smoke.cjs`, `desktop_workspace.cjs` and
`chart_readability_browser.cjs`. Checked locally against a served copy with
an altered style.css (reloads, then fails naming `style.css?v=444`) and
against the matching build (passes first time).

2026-11-17 (16:23 SAST) MAGNIFIER 240px AT 1.8x. app.js v651, style.css v444.
User: "Zoom out a lil on the magnifying glass and increase the size again".
`REEL_LOUPE_R` 95 -> 120 (240px across), `REEL_LOUPE_ZOOM` 2.2 -> 1.8; the
lens now spans about 1.5x as wide a patch of chart (133 vs 86px of
chart across). Readout at 246px.

2026-11-17 (16:19 SAST) NO TEXT SELECTION ON THE CHART SCREEN. style.css v443.
User, with a screenshot of iOS "Copy | Look Up | Translate" and selection
handles over the full-screen ‹ chart button: "This can't keep happening".
Holding or double-tapping a control selected its text. Now `#chartFull` and
everything in it, every `button` / `[role="button"]` and every `.reel-foot`
take `user-select: none` and `-webkit-touch-callout: none`; inputs and text
areas inside full screen keep selection. Buttons also take `touch-action:
manipulation` (no double-tap zoom on fast repeated ‹ › taps). Test: the
selection asserts at the start of `tests/chart_autoplay_checks.cjs`.
Same release: the bigger-magnifier release (#233) went red in "Verify the
live app" (production): its live check got the new style.css with the old
app.js, a 190px lens placed as a 140px one, seconds after the deploy, although
`tests/live_release_wait.cjs` had passed. That wait read every file at a fresh
`?releasewait=` address; the page loads `app.js?v=650`. It now also waits until
the exact `static/...?v=N` addresses the live index.html names serve this
build's bytes. `_headers` sets no Cache-Control for static files, so Pages'
default (revalidate on every load) applies and a phone should not keep the
mix; not checked from the build machine, which cannot reach the live site.

2026-11-17 (15:59 SAST) MAGNIFIER LENS BIGGER. app.js v650, style.css v442.
User: "make the circle for the magnifying bigger". The long-press lens is
190px across (`REEL_LOUPE_R` 95), up from 140; zoom unchanged at 2.2x, so it
shows more of the chart around the finger. Readout moved to 196px.

2026-11-17 (15:40 SAST) MAGNIFIER ON LONG PRESS. app.js v649, style.css
v441 (same release as auto-play below). User: "add a magnifying glass when i
long press on the chart that moves with my finger".
- Full screen only (`reelWireChart`, mode `'loupe'`): a finger held within
  TAP_SLOP_PX for `REEL_LOUPE_MS` (450ms) opens `.reel-loupe`, a 140px round
  lens 34px above the finger (below it near the top), showing a copy of the
  chart SVG at `REEL_LOUPE_ZOOM` (2.2x) with a red cross-hair, and the price
  and bar date under the fingertip. It follows the finger; the chart does not
  pan; release removes it and suppresses the click. Cards are left out: their
  vertical drag belongs to the feed scroll (touch-action pan-y).
- A handle grab in Draw mode and a second finger (pinch) never open it.
- `#chartFull .reel-chart` turns off the iOS long-press callout and selection.
- Test: `tests/chart_loupe_checks.cjs` (in app_smoke).

2026-11-17 (15:35 SAST) CHART AUTO-PLAY FROM THE COUNTER. app.js v649,
style.css v441. User, with a screenshot of the full-screen ‹ 31/37 › counter:
"press in the middle ... a menu pop that allows me to press play and have the
chart auto change by themselves. The menu should disappear if I tap on a chart
and I should have an option to continue after looking at the chart and making
changes. The auto play must have different speeds. And this must apply per
selected list or watchlist."
- `.cf-pos` is now a button (`chart-auto-menu`) that opens `.cf-auto-menu`
  above it: Play / Pause / Continue, speeds 3s 5s 10s 20s, Stop.
- `chartAuto` in app.js steps `reel.list` (the list selected on the
  Watchlist) with `chartFullStep(1)` from the chart on screen to the LAST one,
  then stops; Play on the last chart starts again from 1.
- Any pointerdown on the full-screen chart outside the counter and menu
  pauses it and closes the menu (`chartAutoInterrupt`); the counter dims with
  a small ▶ mark, and the menu then offers Continue. While playing, a bar under
  the counter fills over the wait.
- Continue picks up WHERE IT LEFT OFF (user, same day: "If I pause then
  replay it must continue from where it left off not start over"). The
  run's chart is remembered per list (`chartAutoListKey`: the Watchlist's
  list label, or "Charts like X") in localStorage `sp-chart-auto-at`, so
  Continue jumps back to it (`chartFullGo`) after browsing with ‹ ›, after
  leaving full screen (`chartAutoLeave` pauses, it does not end the run),
  after switching lists and back, or after reopening the app. Opening full
  screen on that list shows it paused there (`chartAutoAdopt`); the menu
  says "Paused at NAME (n/N)". Stop or reaching the last chart forgets it.
  Stepping (which closes and reopens full screen) is not leaving
  (`chartFullStepping`).
- Speed is per device: localStorage `sp-chart-auto-ms`.
- Test: `tests/chart_autoplay_checks.cjs` (in app_smoke, local and live).
  Locally it serves two copies of TEST so there is a list to play.

2026-11-17 (15:14 SAST) NEW LADDERS AND CHANNELS START DASHED. app.js v648,
drawing-toolbar.js v15. User: "mage the ladder default ddash line and the
trend or channel dash line as default", then "Just do the default on ladder
and channel only". `channelAdd` sets `dash: true` on every new ladder and
channel the user draws. Auto-fitted channels (`reelSeedChannels`) and drawings
already saved are unchanged. A Monthly ladder starts dashed and Thick, and a
Daily ladder starts dashed and Thin, so weight still tells them apart. The
Dotted button still switches either one back.
Considered and dropped at the user's request: tap bands on a ladder's split
lines (the thirds of a Monthly ladder on Daily have none, so a tap there
selects nothing; the user prefers it that way) and a dash option for trend
lines.

2026-11-17 (14:30 SAST) WATCHLIST DIVISIONS IN GOLD. style.css v440. User,
with a screenshot of the "EU" division in their list: "Make these to have a
complimenting color". `.wl2-udiv` (a division in one of the user's lists)
went from `--text-secondary` grey to `--accent` gold, with its underline in
`--accent-glow`, matching edit mode's `.wl2-divname`. The `.wl2-group`
headings of the All-markets view are unchanged (muted grey).

2026-11-16 (22:00 SAST) DORMANT WEEKLY CHART CODE DELETED (user: "it's time
to remove that weekly code that is dormant"). app.js v647. Follows the
15:35 entry below, which switched the Weekly chart off and left its code.
- `config.TIMEFRAME_TABLE` has no W row, and the `hidden` flag (built only
  for Weekly) is gone from the table, `derive_timeframes` and app.js
  (`tfHidden`, `chartNavTfs`).
- app.js: the Weekly chart's opening frame (`REEL_SLOW_VIEW.W`), its own
  chunk index, its Monthly overlay path (`OV_OWN_HTF.W`, `ovOwnHtf`), the
  `w` bar label, its cost line, its volume strip and blue-bar switch, its
  10Y/term grids, its ladder halves (`LADDER_HOME_SUB.M.W`) and its grid
  default (chart-preferences `W: 'T'`), and freshness's weekly bar word.
- chart_feed.weekly_bundle no longer carries the Monthly overlay (`mo`); it
  was there only for the Weekly chart.
- R2: W joins `RETIRED_CHART_TFS`, so the next hourly publish deletes the
  old chart/W files once (activity/W.json is a different folder and stays).
- What stays, unchanged: the Weekly MA lines on 1H, Daily and Monthly (from
  the Daily bundle's `w` block), the Watchlist strip's Week row and its
  Monday job (tools/publish_htf.py, `build_weekly` for the local server),
  and the Watchlist's "Near Weekly MA" filter.
- Not touched: Weekly views, grid choices and Weekly-only drawings already
  in saved work. Nothing reads them; they were left rather than deleted from
  the user's data.
- Tests: htf_feed_test (table, prune now takes chart/W but not activity/W,
  the chunk writer on M), stock_view_test (no Weekly frame), time_grid_test,
  freshness_test, browser fixture without a Weekly chart.

2026-11-16 (21:30 SAST) A SAVED FRAME THAT STARTS BEFORE THE DATA NO LONGER
JUMPS (user, FTSE China A50 Monthly framed 2000 to 2047, data from 2012:
"i want to save the 1st attachment view and when i save it jumps"). app.js
v646. Reproduced with "Same frame on every chart" on: Save took the dates on
screen, but `reelStockView` cut a frame's start to the first bar
(`Math.max(0, start)`), so the left edge jumped to 2012 and the window lost
half its width.
- Under the switch a frame keeps its start: `lead` blank slots before the
  data, put on the chart as a scrolled-back window (`reelFrameSeedBack`, the
  way a saved view that starts there is seeded). The price still fits the
  opening way until the chart is moved (`reelFrameSeeded`). The timeframes'
  own frames still start on the data.
- A price lock no longer keeps the dates off: Save sets one and repaints at
  once, which left the jump on screen until the chart was reopened.
- Not reproduced: the price scale changing too in the user's second
  screenshot. In every local run the saved prices held.
- Checks: stock_view_test.cjs (a frame before the data keeps its start),
  app_smoke.cjs (Save before the first bar holds, then and on return).

2026-11-16 (19:35 SAST) SAVE WORKS UNDER "SAME FRAME ON EVERY CHART" (user,
off a Monthly chart framed 1993 to 2045: "Monthly is like this but somehow
it's not saving"). app.js v645. Reproduced: with the switch on, Save lit up
and stored the view, but the switch paused saved views, so the chart reopened
on the switch's dates. With the switch off the same view saved and reopened
correctly, card and full screen, before and after a reload.
- Under the switch Save now sets the frame: the dates on screen become the
  dates for EVERY chart on that timeframe (`reelViewToggle`; only when the
  chart was moved by more than half a bar), and this chart keeps its own
  price scale.
- Those views live under their own key, `NAME|TF|F` (`VIEW_FRAME_SUFFIX`), so
  the views saved before the switch are untouched and return when it is
  switched off. Under the switch a view's dates are never read back, only its
  prices (`reelViewSeedTime` / `reelViewSeedPrice`).
- The Save button is re-read when the switch (or a Chart range) flips, since
  it now names a different view. Menu line: "Save on any chart sets the dates
  for all". research/read_views.py reads the new key (`shared_frame`).
- Check: app_smoke.cjs (save under the switch, reopen, own key).

2026-11-16 (15:35 SAST) WEEKLY CHART REMOVED (user: "Delete weekly no more
hiding"; asked which of the two it meant, they chose "Remove the Weekly
chart"). `config.TIMEFRAME_TABLE`: the W row is `enabled: False` and its
`hidden` flag is gone (no row uses `hidden` now). Weekly is out of
`SP_TIMEFRAMES`, so the app has no Weekly button, step, menu entry or grid
menu, a new Monthly ladder lists 1H, D and M, and server.py serves no W chart.
- What stays: the Weekly MA lines on 1H, Daily and Monthly charts (they are
  read from the Daily bundle's `w` block, never from chart/W), and the
  Watchlist strip's Week row. tools/publish_htf.py therefore still builds the
  weekly bundles every Monday for `activity/W.json`, but writes a chart only
  for the timeframes in `HTF_CHART_BUILDERS` (`CHART_TFS`).
- Not deleted: the Weekly code in app.js and chart_feed.py (dormant; switching
  the row back on restores the chart at the next Monday job), saved Weekly
  views and Weekly-only drawings in the user's saved work (no chart shows
  them), and the last chart/W files on R2 (nothing reads them; W is still a
  row of the table, so `prune_retired_chart_folders` leaves them).
- Checks: htf_feed_test.py (current table, the Monday job keeps the strip
  without a chart), app_smoke.cjs and the ladder checks (no Weekly button, a
  Monthly ladder's timeframes).

2026-11-16 (15:15 SAST) DAILY OPENS ON THE WHOLE TERM; "SAME FRAME ON EVERY
CHART" SWITCH (user, off their saved GOLD Daily: "Make all daily chart to
frame like this showing a full term and the gray on the left and right. And
how can i get a switch that i can turn on to control all charts per time frame
just to make sure they all open in the same frame giving me the same view").
app.js v644.
- Daily's opening frame (`REEL_FRAME_VIEW.D`) is the current term with room
  either side: a year and a half before its opening line to a year past its
  closing line (mid-2023 to 2030 now; measured off the screenshot's year
  lines). It was last year's line to two year lines ahead (2025 to 2028).
  Price is still 'all'. A chart with a saved view still opens on that view.
- Grid menu, under Chart range: "Same frame on every Daily chart" (named for
  the timeframe shown; one switch per timeframe, `tfOverlay.frame[tf]`).
  Switched on, it takes the dates on the chart the menu was opened on
  (`reelFrameCapture`, calendar years with a fraction) and every chart on that
  timeframe opens on them (`reelStockView`), each priced to fit its own
  candles, MAs and drawings. Every chart also reads that chart's market for
  its time grid, splits and swap (`reelGridScope` returns the switch's
  `scope`), which is what puts the same shaded gaps on all of them. Saved
  views on that timeframe are paused, not deleted. A Chart range and the
  switch replace one another. Device only, like the rest of the grid and
  shading settings, so phone and computer each have their own.
- Not the same on every chart, by design: the PRICE scale (each chart fits its
  own prices), and a chart whose history starts after the frame's first date
  (it starts at its first bar).
- `reelGridMenuPlace`: a menu too tall for the room under its button now
  scrolls there instead of sliding up over the button (the extra row made it
  cover the Grid button at 390 x 844, which then could not be tapped).
- Checks: stock_view_test.cjs (new Daily frame on every market, a new term
  moves it, the switch's dates, a frame in the past, off again), app_smoke.cjs
  (switch per timeframe, replaced by a range).

2026-11-16 (later) UNUSED CODE FAILS THE LINT (user, asked why clutter came
back after the 11 Nov cleanup, then: "Yes, set it up"). eslint.config.mjs:
no-unused-vars is an error, not a warning, for the app and the iOS widget.
As a warning it could never fail CI, because test.yml runs `eslint --quiet`,
which hides warnings; 77 unused names had built up unseen (removed in #219).
The code is at zero today, so nothing else changes; from now on a session
that leaves an unused name behind gets a red golden check and must remove
it (or rename an intentionally unused catch/argument, which stay exempt).

2026-11-16 (afternoon, review PR) RELEASE CHECKED ON A PREVIEW BEFORE
PRODUCTION; TOKEN OFF PR RUNS; FIVE TESTS WIRED IN (user, after the audit:
"Do all"). Workflows and CLAUDE.md, so a PR for the user to merge.
- deploy-app.yml on main deploys the UI to the Pages branch `release-check`
  and runs validate_hourly_release --live (new --url), app_smoke (SMOKE_LIVE)
  and chart_readability_browser against it. The Workers and the production
  Pages deploy follow only if those pass; the production check runs after as
  before. Three main deploys went red after going live in eight days
  (9, 11, 14 Nov). Data still uploads before the preview check: the preview
  reads production R2, so it needs the new data to test the new app.
- The Cloudflare token moved from job level to the seven steps that deploy
  or upload. PR runs execute the PR branch's engine, build and browser tests,
  and all of them had the token in their environment.
- Wired in: chart_cache_test.py, power_group_test.cjs, lock_widget_test.cjs
  (test.yml and deploy-app.yml), ipad_workspace.cjs and desktop_workspace.cjs
  (deploy-app.yml browser step). All passed when run by hand on 2026-11-16.
- desktop-review.yml deleted (it ran only for codex/chart-readability-20261031
  and was skipped on every PR); signal-release-preflight.yml is manual only;
  deploy-app no longer triggers on codex/restore-hourly-20261007.

2026-11-16 (afternoon) AUDIT FIXES: DEAD CODE, ESCAPING, SYNC WORKER, PAGE
HEADERS, utcnow (user, after the code and app audit: "Do all"). app.js v643,
drawing-toolbar.js v14, sync Worker, publish.py, config.py.
- Dead code: the 77 names ESLint flagged as unused are gone (ESLint now 0
  warnings). Among them the app no longer downloads ledger_summary.json and
  instrument_flavours.json on start: it stored them in variables nothing read.
  The R2 files still publish (health_check and validate_workflow_release read
  them). sectorMenuHtml went with its test assertions; sectorLists,
  sectorMatches and sectorDropValue are still tested. The shape audit's
  orphan count went UP by five (confidence_context, pct_1w/1m/1y): the only
  literal mentions it had found were in that dead code, so it is now more
  accurate, not worse. The pct_ ones are read by building the name.
- Hourly payload: eight Daily-only columns no longer ship with an h1_ prefix
  (config._DAILY_ONLY_COLUMNS): confidence_context, watch_flag,
  potential_turning_point_flag (blank on every row) and ribbon_slope_pct and
  the four rollover_* (read by nothing). Daily keeps them; CONTEXT_RULES
  reads rollover_stage. Golden snapshot identical.
- Escaping: 32 places put an instrument name, group or sector into HTML
  without escText; all now escape it. No current name contains a quote or
  bracket, so nothing visible changes.
- Sync Worker: /push/notify compares SYNC_SECRET with the same
  timing-independent sameSecret as the passwords; /push/inbox now requires
  the stored subscription's endpoint to equal the one asked for, since the
  KV key is only a 32-bit hash of it ('Aa'/'BB' collide; test added).
- Page headers: build_ui writes a Pages `_headers` file with a
  Content-Security-Policy (connect-src limited to R2 and the two Workers;
  script-src still allows inline because index.html uses onclick=),
  X-Frame-Options DENY, Referrer-Policy and Permissions-Policy.
  check_policy_hosts stops the build if any front-end file names an https
  host the policy would block. Checked: app_smoke, saved_work_browser,
  ipad_workspace and desktop_workspace run behind a server sending these
  headers with 0 policy violations (the same logger caught 120 with
  connect-src 'none').
- Local server binds 127.0.0.1 unless SWINGPULSE_HOST is set; the serveo
  tunnel scripts forward to localhost and are unaffected.
- datetime.utcnow / pd.Timestamp.utcnow (deprecated) replaced in 19 places.
- Not changed: signal_rule_version still reads 'daily500-4h-v1'. It is the
  ledger's rule identity (signal_ledger separates records by it and the app
  checks it), so renaming it would split the ledger's history.

2026-11-16 (12:29 SAST) FULL-SCREEN HEADER ICONS A STEP SMALLER (user,
screenshot of ▲ ▼ bookmark grid: "Make these slightly smaller. Not the old
small size maybe in between this and the old"). style.css v439, phone/tablet
full screen only (`#chartFull:not(.desktop-chart)`): glyphs 21 → 18px
(▲ ▼, bookmark, grid, ✕), ··· 30 → 27px, halfway back to the 15 / 24px
before 2026-11-13. Button boxes (30x38) and the row height are unchanged, so
tap targets and the ticker's room stay as they were. Desktop unchanged.

2026-11-16 (latest) OVERLAY MAs PER TIMEFRAME AGAIN, SYNCED PER TIMEFRAME
(user: "So daily must apply across all charts but never affect other times
frames. Same to monthly and hourly"). app.js v642, sync Worker.
- "Apply across" meant every instrument on that timeframe, not every
  timeframe: v640 (entry below) misread it. The D/W/M switches are again
  kept per chart timeframe in `tfOverlay.htf[tf]`, shared by every
  instrument on it; v640 had left `htf` untouched, so each timeframe's
  choices from before come back. The v640/v641 `htfOn` key is dropped on
  load (a switch changed while v640/v641 was live is not carried over).
- Sync: `overlayPrefs.htf[tf] = {on: {D, W, M}, at}`, one row per chart
  timeframe, stamped in `tfOverlay.htfMod[tf]` when its switch is tapped
  (`ovHtfStamp`); newest row wins on its own in the app (`ovMergeRemote`)
  and the Worker (`mergeOverlay`), so a Daily edit never touches 1H or
  Monthly on any device. Unstamped rows (choices made before the sync) are
  uploaded when the server has none; unstamped on both sides, the server's
  stays. MA set, width, Projected MAs and overlay lightness stay one record
  on `at`, as in v641.
- Menu heading: "Overlay MAs on every Daily chart" (the shown timeframe).
- Tests: app_smoke (on over Daily: every painted Daily chart, not 1H; on
  over 1H then off over Daily leaves 1H on), saved_work_browser (a Daily
  switch synced from the other device leaves 1H alone), sync-worker
  saved_work_test (rows merge independently).

2026-11-16 (later) OVERLAY MAs SYNC ACROSS DEVICES (user: "Yes, sync them
across devices too"). app.js v641, sync Worker.
- One record on the sync blob, `overlayPrefs` = {at, htfOn {D,W,M}, set,
  maW, proj {on, w}, ma {oD, oW, oM, oP}}: the switches, MA set, width,
  Projected MAs and the overlay lightness sliders. Grid, shading, fades and
  the other chart layer settings stay on the device.
- Newest edit wins whole: the app stamps `tfOverlay.syncAt` only when one of
  these fields changes (`ovSyncStamp`, from `ovSave`), sends it on every
  push, and takes the server's copy on pull/push when newer
  (`ovMergeRemote`). The Worker keeps the newer `at`
  (`saved-work-store.mergeSavedWork`); a save without the record (older app)
  keeps the stored one.
- Settings from before this carry stamp 1 when they differ from the
  defaults, so the first device to sync uploads them and any real edit wins.
- `sp-overlay` joins `migrateUserData`: settings saved before signing in
  move into the signed-in user's key instead of being left behind.
- A restore from saved work stamps the restored overlay as a new edit.
- Tests: sync-worker saved_work_test (newer wins, older/absent keeps),
  saved_work_browser (on on one device is on on the other, and off back).

2026-11-16 OVERLAY MAs: SWITCHED ON ONCE, ON EVERY CHART (user: "The
overlay MAs only have to be activated once and to apply across and now they
gone"). app.js v640.
- Cause: the Daily / Weekly / Monthly overlay switches were kept per chart
  timeframe (`tfOverlay.htf[tf]`). Monthly turned on over Daily stayed off
  on 1H, and a chart opened on another timeframe showed none (Weekly hidden
  on 2026-11-13 sends a saved Weekly choice to Daily, whose switches were
  separate). Width, MA set and Projected MAs were already one choice.
- Now one set of switches, `tfOverlay.htfOn` ({D, W, M}), for every chart;
  a chart still never overlays its own timeframe. The first read takes every
  switch that was on under ANY timeframe, so earlier choices come back.
  `htf` is left untouched (an older build still reads it). The menu heading
  reads "Overlay MAs on every chart".
- Still device-local like before (backed up with saved work, not synced).
- Test: app_smoke (Monthly on over Daily draws on 1H and shows on in its
  menu; off over 1H is off over Daily).

2026-11-15 POWER GROUP; ENERGY BY SECTOR, NOT BY THE WORD (user asked
whether electricity companies sit under Energy, then "Yes to both, build
Power and deploy"). app.js v639, Instruments.txt.
- The Watchlist Class › Groups "Energy" button matched the word "energy" in
  group/sector/industry, so it also held the whole "AI Energy" group (VST,
  NRG, TLN, OKLO, SMR, BE and the equipment makers HUBB, NVT, EME, BWXT, GEV)
  while leaving out every other power company (CEG included).
- `WL_GROUP_MATCH` in app.js: **Energy** = sector Energy plus commodities
  whose industry is Energy (32 on 2026-11-15); **Power** (new button after
  Energy) = industry Utilities - Regulated Electric / Independent Power
  Producers / Diversified (27). Gas, water and waste utilities are in
  neither. Other groups still use `matchesSearch()`. Free-text search
  "power" uses the same three industries (`CATEGORY_ALIASES.power`).
- BE (Bloom Energy) and SMR (NuScale) sector Utilities → Industrials: they
  make equipment and sell no power. The weekly Yahoo-industries job never
  changes a sector, so this holds.
- Tests: `tests/power_group_test.cjs` (not yet in test.yml; workflow
  changes go to the user for review), app_smoke group list gains "Power 0".

2026-11-13 (20:45 SAST) WEEKLY HIDDEN, NOT DELETED (user: "hide weekly,
don't delete just hide"). app.js v637. `config.TIMEFRAME_TABLE` gains an
optional `hidden` (Weekly: True), passed in `SP_TIMEFRAMES`. Weekly stays
`enabled`: publish_htf.py still builds it, R2 keeps it, its MAs still
overlay other charts, and drawings keep 'W' in their timeframes
(`tabTfs('charts')` unchanged). Only the ways to GO to it skip it
(`chartNavTfs()`): header button, full-screen ‹ › steps, the timeframe
menu, the drawing "Show on" chips, `openChartAt`, and a saved Weekly choice
(opens on Daily). The Market tab's Week activity still opens its sector's
charts, on the timeframe already shown. Un-hide: delete `'hidden': True`.
Tests: smoke's Weekly chart/range checks moved to Daily/Monthly, back-scroll
loops 1H/D/M, the Weekly ladder-halves check is skipped while hidden.

2026-11-13 (20:15 SAST) TIMEFRAME PILL: FULL NAME, NO BLUE OVERLAY LETTERS
(user, screenshot of the "1H +D·W·M" pill: "write full name and remove the
blue letters"). app.js v636, style.css v430. `config.TIMEFRAME_TABLE` rows
gain `name` (Hourly, Daily, Weekly, Monthly), passed to the app in
`SP_TIMEFRAMES`; `reelTfTagHtml` shows `name ▾` only. The `+D·W·M`
overlay part and `.reel-tf-plus` are gone: overlays still draw, and the menu
the pill opens still shows which are on. On phones (≤440px) the full-screen
footer gives back ~33px so "Monthly" fits beside "852/852" and "Saved" at
375px: footer gap 5 → 3px, pill padding 8 → 5px and font .95 → .88rem,
Save|Draw padding 8 → 5px, pager steps 28 → 26px.

2026-11-13 (19:45 SAST) FULL-SCREEN HEADER ICONS BIGGER, SAME LINE (user,
screenshot of ▲ ▼ bookmark grid ··· ✕: "Make these bigger and same line as
they are"). style.css v429, phone/tablet full screen only
(`#chartFull:not(.desktop-chart)`): buttons 32x34 → 36x38, glyphs ~15 →
21px (··· 24 → 30px), `.cf-main-row` min-height 36 → 40px. Ticker space
167 → 143px at 390px, 152 → 128px at 375px; a long name ellipsises, the
row does not wrap. Desktop header unchanged.

2026-11-13 (19:10 SAST) FULL-SCREEN FOOTER: PAGER LEFT, TIMEFRAME RIGHT
(user, screenshot of the phone full-screen footer: "Switch these buttons").
app.js v635, style.css v428. `chartFullHtml` footer order is now
‹ n/N › · Saved | Draw · ‹ 1H › (was the reverse). `.cf-steps` no longer
takes `margin-left: auto`; `#chartFull .cf-tf-steps` does, so the timeframe
group sits bottom-right. `#chartFull .reel-tf-menu` opens from the right
edge (`right: 0`) so it stays on screen. The card footer is unchanged (it has
no pager).

2026-11-13 (later) 29 JSE MINING / RESOURCES / METAL ETFS ADDED (#830-858)
(user asked which JSE mining and gold names could be added, "even ones
below R50 that might be on EasyEquities and also on Yahoo", then "Add").
Gold GFI HAR ANG SSW DRD PAN; PGM IMP NPH VAL ARI THA EPS WEZ; iron ore,
coal, chrome, diversified KIO EXX TGA S32 GLN AFT MRF MCZ; base metals ORN
CPR JBL_ZA (JBL is Jabil) HLM KP2; ETFs GLD_ZA NGPLT NGPLD. Yahoo was not
reachable from the dev sandbox: any ticker the first data run cannot fetch
shows as missing and must be removed. VAL (ex-AMS, renamed 2025-05-28) may
have short history on Yahoo. Total 823 -> 852.

2026-11-13 TWO JSE STOCKS ADDED: PURPLE GROUP (PPE.JO, #828) AND RAINBOW
CHICKEN (RBO.JO, #829) (user: "If we have purple group and rainbow chicken
in yahoo please add to list"). Instruments.txt only; JSE section 13 -> 15,
total 821 -> 823. Rainbow Chicken listed on the JSE in Oct 2024, so it has
only ~2 years of daily bars: MA500 has barely enough history.

2026-11-13 (08:05 SAST) MONTHLY LADDER ON 1H: TEN PARTS PER 10% (user:
"Let's do 1h by 10"; read as the Monthly ladder, told the user; Daily
ladders on 1H stay at five). app.js v634, sync Worker.
`LADDER_HOME_SUB.M['1H'] = [10]`, `HOME_SUB.M = [10]`: 1H lines and alerts
every 1% (101 a block). Tests: ladder_monthly_sub_checks (nine lines inside
each gap, at tenths), ladder_alerts_test.

2026-11-13 (06:30 SAST) FULL-SCREEN ‹ › TIMEFRAME STEPS (user: "the change
between time frames needs to have an option to screen through times by
clicking right or left like the instrument"). app.js v633, style.css v427.
On the full-screen chart the timeframe pill sits between ‹ and ›
(`data-act="chart-tf-step"`): previous / next chart timeframe in the switch's
order (1H, Daily, Weekly, Monthly), wrapping like the instrument steps, same
instrument, still full screen. The card footer is unchanged (no room). Pill
ellipsises before the footer wraps. Test: tests/chart_tf_step_checks.cjs
(from app_smoke): stepping, wrapping, one footer row at 375 and 390px.

2026-11-13 (06:05 SAST) MONTHLY LADDER: BOLD LABELS, NOT BOLD LINES (user:
"Not the lines bolder only labels"). app.js v632, style.css v426. The
Monthly ladder's own 10% lines go back to their normal weight on W / D / 1H;
their labels get `.reel-ladder-lbl-home` (font-weight 900, as the 0% / 100%
labels). Test: ladder_monthly_sub_checks.

2026-11-13 (05:45 SAST) MONTHLY LADDER ON WEEKLY, BOLD 10% LINES, ALL ON
(user: "make weekly by 2. Then make 10 20 40 bolder and make all active as a
default"). app.js v631.
- `LADDER_HOME_SUB.M.W = [2]`: on Weekly each Monthly 10% gap in two (5%).
- A new Monthly ladder shows on Monthly, Weekly, Daily and 1H;
  `ladderMonthlyAllOnce` (flag `sp-ladder-mw-2026-11-13`) adds the missing
  ones to Monthly ladders drawn before.
- Its own 10% lines are all `.reel-ladder-bold` wherever it is split (W, D,
  1H). "10 20 40" read as every 10% line (told the user).
- Alerts unchanged (1H eighths).
- Test: ladder_monthly_sub_checks (all four on, Weekly halves, bold 10% lines
  at least 1.5x the thirds on Daily).

2026-11-13 (morning, 05:00 SAST) MONTHLY LADDER ON 1H: EIGHT PARTS PER 10%
(user: "Make 1h 8 instead of 6"). app.js v630, sync Worker.
`LADDER_HOME_SUB.M['1H'] = [8]`: 1.25, 2.5, 3.75 ... 10%. Eight does not line
up with the Daily thirds, so 1H no longer shows them (told the user). Labels
and alert %s are exact to two decimals when they are (`ladderPctRound`,
`pctRound`): 1.25 not 1.3; thirds still read 3.3. Alerts `HOME_SUB.M = [8]`,
81 lines a block. Tests: ladder_monthly_sub_checks (seven lines inside each
gap, at eighths), ladder_alerts_test.

2026-11-13 (morning, later) OLD MONTHLY LADDERS DELETED (user, a BTC ladder
not split on 1H like GOLD's: "Has to be the same across", then "that why i
asked for all the old ladders to go"). app.js v629.
`ladderOldMonthlyDeleteOnce` (flag `sp-ladder-oldm-2026-11-13`), once per
device after the first sync pull: every ladder SHOWN on the Monthly chart without
`home` is deleted (shown, not stored: every linked drawing keeps a copy in
every timeframe's list, so a first version that read the M list alone
deleted every linked Daily ladder in the browser test, before release), with its linked copies on every chart. That includes a
Daily ladder whose Monthly chip was on (the user was told). A conversion
pass was built first and replaced before release. Cause on BTC not
confirmed (the sync store could not be read from the session). Test:
ladder_cleanup_checks.

2026-11-13 (morning) NEW LADDERS START WITH THEIR % LABELS (user: "as a
default include the % labels in"). app.js v628. `reelDefaultLadder` no
longer sets `hideLabels`; the % button still hides them; ladders already
drawn keep their setting. Reverses the 2026-11-01 default. In the same
message the user said "delete old ladder only"; asked which ladders, the
question was declined, so nothing was deleted automatically: a ladder on
Monthly and Daily drawn before `home` existed cannot be told from a Daily
ladder with its Monthly chip on. Tests: drawing_toolbar_checks (labels on
when placed, the button hides them), ladder_daily_sub / ladder_monthly_sub
(no longer click the button).

2026-11-13 (later still) MONTHLY LADDER ON 1H: SIX PARTS PER 10%, NOT 15
(user, shown GOLD 1H: "daily and monthly are right but 1h not. Make the 10%
month divided by 6 not 15"). app.js v627, sync Worker. On 1H each Daily
third of a Monthly ladder is halved, `LADDER_HOME_SUB.M['1H'] = [3, 2]`:
1.7, 3.3 (third), 5, 6.7 (third), 8.3, 10%. Alerts: `HOME_SUB.M = [3, 2]`,
61 lines a block. Daily (thirds) and Daily ladders on 1H (fives) unchanged.
Tests: ladder_monthly_sub_checks (one line inside each third on 1H),
ladder_alerts_test.

2026-11-13 (later) MONTHLY LADDER CHAINS DOWN TO 1H (user, after the first
build stopped at Daily: "You need to build on top of the original"). app.js
v626, style.css v425, sync Worker, sw.js.
- A ladder drawn on Monthly now shows on Monthly, Daily and 1H. On 1H it
  keeps its thirds (the Daily lines, `.reel-ladder-mid`, darker labels) and
  splits each third by the original Daily -> 1H five: 15 parts per Monthly
  10% gap, every 0.67%. `LADDER_HOME_SUB = { M: { D: [3], '1H': [3, 5] } }`
  holds tiers; `ladderSubTiers` replaces `ladderSubParts`. Each tier shows
  only while its own gaps are wide enough. Its Monthly 20% lines are not
  bold on 1H (that stays a Daily-ladder mark).
- `ladderMonthly1hOnce` (flag `sp-ladder-m1h-2026-11-13`): Monthly ladders
  drawn earlier the same day (Monthly + Daily only) get 1H added.
- Alerts follow the chain like a Daily ladder's (1H steps): 151 lines a
  block; titles "Monthly 10%", "Daily 3.3%", "1H 2.7%" by tier.
- The user was asked one-level vs all-the-way-down at the start and only
  answered the split; the first build chose one level without asking.
- Tests: ladder_monthly_sub_checks (fifths of each third on 1H),
  ladder_alerts_test (tiers, titles).

2026-11-13 MONTHLY LADDER SPLIT IN THREE ON DAILY (user, asked how to take
the Daily -> 1H ladder "up from daily to monthly", then: "Daily goes into
monthly 10% 3 times. Build it"). app.js v625, sync Worker, sw.js.
- A ladder drawn on Monthly is saved with `home: 'M'`, linked, and shown on
  Monthly and Daily (`channelAdd`). On Daily each Monthly 10% gap is split
  into three: small grey labels 3.3%, 6.7%, 13.3% ... under the big Monthly
  10% labels. `LADDER_HOME_SUB = { M: { D: 3 } }`; `ladderSubParts(d, tf)`
  replaces `ladderSubdivides` and still gives 5 for a Daily ladder on 1H.
- `home` is stored because "shows on Daily" is what makes a ladder a Daily
  one: `ladderIsDaily` is false for a ladder with a home, and the four
  once-per-device passes skip it (not deleted from 1H, not made Thick, not
  dashed). It keeps the new-ladder look (dotted, Thick), which tells it from
  the dashed Thin Daily ladders on the same Daily chart.
- Not on Weekly or 1H unless its chips turn them on; never split there.
  Weekly was asked about and not specified: nothing built for it.
- Ladders drawn on Monthly BEFORE this have no `home` and are unchanged.
- Alerts: `ladder-alerts.js` `HOME_SUB = { M: 3 }`; a Monthly ladder with its
  bell on alerts on its 10% lines ("Monthly 10%") and its thirds ("Daily
  3.3%"), still checked after every hourly run. sw.js opens M or D.
- Told the user beforehand, not acted on: 3 is finer than the sqrt-of-time
  rule of thumb would give (a month moves about 4.6x a day), their call.
- Tests: tests/ladder_monthly_sub_checks.cjs (from app_smoke),
  ladder_cleanup_checks (a Monthly ladder survives every pass),
  ladder_alerts_test (thirds, titles).

2026-11-12 (evening) IPHONE LOCK-SCREEN WIDGET (user: "iPhone widgets like
this on a lock screen ... option to load 8 instruments ... Just the % and
instrument symbol"). New `ios-widget/`: a Scriptable script, not part of the
web app or its deploy. Each lock-screen widget shows 4 instruments (its
Parameter) in a 2 x 2 grid of symbol + today's %; two widgets give 8. The %
is `app.js wlQuote`'s: newest of `/live` and `quotes.json` against `pc`.
Offline it shows the last figures for that Parameter. iOS sets the refresh
(often 15-60 min); it cannot refresh on lifting the phone, which the user
asked for and was told. Look chosen from mock-ups: "Before" (bold symbol,
regular %, frosted tile). Test: tests/lock_widget_test.cjs (not in CI).
ESLint now also lints `ios-widget/` with Scriptable's globals.

2026-11-14 (evening, later) GLASS OUTLINE BACK TO WHITE (user: "No take it back
the white"). The thin light grey outline (#213) is reverted to 1px white at 95%.
style.css v438.

2026-11-14 (evening) GLASS OUTLINE THIN LIGHT GREY (user: "Make the outline of
the capsules light gray and thin"). The header and footer glass bars' outline
goes from 1px white (95%) to 0.5px #c7c7cc, one device pixel on a 2x/3x
iPhone. The pills inside keep their own faint edges. style.css v437.

2026-11-14 (fix) FOOTER AT 320PX. The #211 deploy went red after going live
on "Verify released chart weights" (tests/chart_readability_browser.cjs, which
only runs against production): at 320px the fixed-width timeframe pill and
counter no longer fit, the row ran over and the timeframe › lay on top of
Save, so the check's tap on Save never landed. Below 360px the pill and the
counter shrink again as before (the word ellipsises) with space-between; 360px
and up keep the fixed widths. The check fails on #211's CSS and passes with
this, run locally on the browser fixture. style.css v436.

2026-11-14 (later still) FOOTER EVEN AND STATIONARY; TIMEFRAME MENU ON THE LEFT
(user: "place everything in the capsule evenly and make stationary ... and the
menu ... to the left"). Phone full screen: the three groups are spaced with
`space-evenly` (old `margin-left: auto` pushes on .reel-foot-actions and
.cf-tf-steps cleared, as auto margins beat justify-content), so the gap at each
rounded end matches the gaps between groups (~5px at 375, 3-4 at 390, 13-14 at
430). The timeframe pill is a fixed calc(5.4em + 8px) ("Monthly" plus a few px
for the phone's wider font) and the counter 4.4em ("842/850"), so switching
Hourly -> Monthly or 3/34 -> 31/34 moves nothing (measured: identical x of
every control). The timeframe menu opens from the left edge, over the pill.
At <=380px Save | Draw is 14px with 4px padding to leave the gaps. style.css
v435.

2026-11-14 (after) FOOTER GROUPS SWAPPED, PHONE FULL SCREEN (user, circling
"‹ 3/34 ›" and "‹ Daily ›": "swap only please"). The timeframe group is now on
the left and the chart counter on the right; Save | Draw stays in the middle.
Done with CSS `order` on #chartFull:not(.desktop-chart), so the markup,
desktop and the iPad workspace are unchanged; sizes unchanged. style.css v434.

2026-11-14 (last) GLASS BARS LOSE THEIR BLUR (user, on the phone: "there is
a lagg and misalignment with the capsule see through and background"). The
header and footer had `backdrop-filter: blur(2px) saturate(150%)`. Safari
draws a backdrop-filter as its own layer and refreshes it after the content
underneath moves, so while the chart panned the blurred copy trailed the
candles and sat a few pixels off them. At 2px the blur added little, so it is
gone: the 6% tint, shine, white outline and letter halo stay, and the chart
behind is the chart itself. app_smoke.cjs now asserts no backdrop-filter on
the two bars. style.css v433.

2026-11-14 (newest) EVERY INSTRUMENT HAS A FULL NAME; GLASS MORE SEE-THROUGH
(user, on the phone: "Check why some have name and some don't. All should have
names and make me see through and little darker outline"). 73 of 852 showed no
name under the ticker: (1) the 18 currency indices (CCY_xxx) are SwingPulse's
own, so Yahoo answered 404 for each on every hourly run; (2) the suffix
stripping in `publish.build_names` cut 55 names to the ticker itself ("ASML
Holding N.V." -> "ASML", "CSX Corporation" -> "CSX"), and app.js `instName`
hides a name equal to the ticker; GOLD/SILVER/COPPER/CORN/WHEAT/SOYBEANS/VIX/DAX
overrides were the ticker too. Now: currency indices are named from a currency
table ("South African Rand Index") and never looked up; those overrides got
real names ("Gold Futures (COMEX)", "CBOE Volatility Index"); a name equal to
the ticker falls back to Yahoo's fuller name (fetched once, cached as
"full:<ticker>" in names_cache.json), then to the instrument's industry /
sector / group from Instruments.txt. A failed lookup is not repeated in the
same run. Test: retired_instruments_test.py InstrumentNameTests. Glass: tint
16% -> 6%, blur 4 -> 2px, top shine .60 -> .28; outline briefly grey, then
(user: "make outline white") a 1px white outline at 95%. Footer filled out to match the header (user: "fill the
footer a bit, text must fill in nicely to complete the header"): buttons 28 ->
34px tall, words 13.6 -> 15.5px (14.5 at <=380px), counter 11.5 -> 14px,
arrows 22 -> 24px glyphs; the width comes from the bar's side padding (10 ->
6px), narrower arrow buttons (26/24 -> 22/18px) and the pill's padding. Measured
on Monthly with an 842/850 counter: nothing clipped at 375/390/430px (before,
"Monthly" already lost 10px to the ellipsis at 375px). style.css v432.

2026-11-14 (latest) GLASS HEADER AND FOOTER, PHONE FULL SCREEN (user: "one
thick header and one thick footer, with a glass like glossy ... light light
gray", then "glossy like glass and see through like"; picked "More see through
one" from mock-ups of frosted capsules, thin capsules and full bars). Each bar
is one floating rounded panel (22px radius, 8px in from the screen edges):
light grey tint at 16%, 4px backdrop blur, a white shine over the top half, a
white rim and a faint outer hairline. Supersedes the no-band look of
2026-11-10; the letter halo stays for readability over candles. The header's
icons and close go 36 -> 30px wide so CHINA50 fits at 390px (at 375 it
ellipsises as before). reelLayout already measures the panels' rects, so the
frame and date row clear them with no JS change. Desktop and the iPad Charts
workspace (in-flow header/footer) are unchanged. style.css v431. Test:
app_smoke.cjs now checks a see-through tint (alpha <= 0.25), a blur, the
rounded corners and the inset, in place of "no band and no border".

2026-11-14 (later) HOURLY PUBLISH NO LONGER DIES ON A SKIPPED LEDGER. The
07:05 SAST run (43559800125) built all its data and uploaded none of it: three
R2 read timeouts on `signal_ledger.json` made `update_ledger` skip on purpose
(saving without the remote copy would clobber it, the 2026-07-10 rule), and
`tools/validate_workflow_release.py` then read `ledger_summary.json`
unconditionally and died with FileNotFoundError. The upload sends only files
that exist, so R2 keeps the last ledger. `validate(..., require_ledger=False)`
from `publish.build_data` now warns and carries on when the summary is absent;
a present summary is still checked for the rule version. The CLI (deploy and
signal preflight) stays strict. Test: workflow_setup_test.py.

2026-11-14 SHARED CHART PICTURE FOLLOWS THE SCREEN'S ORIENTATION (user:
"The share button for the iPad if i am on land scape i should be able to share
it the landscape. Apply across"). `shareFrame(landscape)` replaces the fixed
`SHARE_FRAME`: upright stays 9:16 (2000 x 3556 PNG, unchanged); landscape
(`matchMedia('(orientation: landscape)')` at the tap) is 16:9, a 2000-unit
off-screen layout and a 4000 x 2250 PNG. Applies to the card and full-screen
share buttons on every device, so a laptop (window wider than tall) now shares
landscape too. Header and footer keep their unit size; the plot takes the extra
width. The Cancel / Save / Share preview is unchanged and shows in both
orientations. app.js v638. Checks: app_smoke.cjs (16:9 from the phone viewport
turned sideways, and Save offered).

2026-11-12 (later still) SHARED CHART PICTURE IS 9:16, NOT 4:5 (user: "Looks
small ... the actual size was fine just need to look pleasant to the eye";
chose 9:16 over 2:3 and the old shape from a mock-up of each opened on a
phone). Opened full screen on a phone, a 4:5 picture filled only about half
the screen. `SHARE_FRAME` now targets 1000 x 1778, a 2000 x 3556 PNG; the
off-screen redraw (`shareStage`) is unchanged. The 4:5 mock-up was judged at
equal widths side by side, which hid this: judge a share shape as it looks
opened on a phone. app.js v624. Checks: app_smoke.cjs (9:16 from full screen
and card).

2026-11-12 (later) LIVE SMOKE WAITS FOR THIS BUILD'S FILES. The #188 deploy
went red after going live: `app_smoke.cjs` ran 9 seconds after the Pages
upload and the new share check got the old 2000 x 4932 picture, although
`validate_hourly_release.py --live` had already seen `app.js?v=623` in the
live index.html. Pages can serve the new index.html while a script still
comes from the previous deployment. The same job passed on its one re-run,
which is also what confirmed the 4:5 picture on the live app. New
`tests/live_release_wait.cjs`: in live mode the smoke test first compares
every .js/.css under the built `webapp/publish/ui/static` with the live
copy, byte for byte, every 5 s for up to 2 minutes, and fails naming the
files if the site never catches up. Any future live check of new behaviour
is covered, not just the share one. Lesson (already in CLAUDE.md under
"Checks that only run AFTER a deploy"): a new assertion in `app_smoke.cjs`
that is not inside `if (!live)` runs against production.

2026-11-12 SHARED CHART PICTURE IS ALWAYS 4:5 (user: "When I share the chart
with somebody, the screen is too long ... make that a standard screen size";
chose portrait 4:5 over square and 16:9 from a mock-up). The picture used to
take the shape of the chart on screen: from a full-screen phone chart it was
about 1 : 2.5, from a card 1 : 1.7. `shareStage(host)` now redraws the chart
off screen in a fixed box (REEL_PHONE_CARD_PX wide, so the 1000-unit phone
layout on every device; height from `SHARE_FRAME` so header + plot + footer
come to 1000 x 1250, a 2000 x 2500 PNG) and `chartToPngBlob` renders that.
Same bars, drawings and price window as on screen: the window is held by a
one-draw `reel.lockY` entry that is put back straight after, and it carries the
live scale's clipped flags so the "ribbon off" tag still prints (`reelScale`
reads them from a lock; real locks never have them). The stage is removed
before the first await. Not being `#chartFullHost`, it has no see-through
header/footer overlap, so the picture no longer has blank plot behind them.
The same price range in a shorter box makes moves look flatter than on a
full-screen chart; that is the cost of the shape. app.js v623.
Checks: app_smoke.cjs (4:5 from full screen and card, live chart unchanged).

2026-11-11 (later) SCROLL BACK PAST THE START OF A CHART (user: "just as i am
able to go forward in time in the charts for all time frames i want to be able
to move back even if it mean going back beyond a start of a chart equally
so"). A sideways drag or trackpad scroll used to stop with the oldest bar on
the left edge. It now carries on by the same share of the window that the
forward scroll has (REEL_FUTURE_FRAC, 90%), on 1H, Daily, Weekly and Monthly,
with at least two bars left on screen. How: `reelSlice(b, bars, offset, lead)`
puts `lead` empty slots (null prices, projected dates) in front of the bars and
lets `_from` go negative, so a slot's index is still its x and every
date-to-x mapping is unchanged; `_bars` is the same slice without them, for
placing a new drawing on real bars. `reelPanLimits` holds the limits;
`reelSetPan(..., free)` lets a scroll (and a saved view) pass the old stop,
while a zoom re-clamps to it as before, so zooming out still squeezes the bars
into the left of the panel. `reel.back` marks a chart scrolled past its start;
only such a chart keeps the blank through a zoom or draws it at all, so a
short-history chart opens exactly as it did. The time grid
(grid-geometry.js) adds the years before the data. A saved view keeps the
position (its `start` is then a projected date before the first bar).
Checks: tests/back_scroll_checks.cjs (run by app_smoke.cjs), time_grid_test.

2026-11-11 (later) LIVE CHECK FOLLOWS THE TIMEFRAME TABLE. The #185 deploy
went live but its "Verify the live app" step failed: `validate_hourly_release.py
--live` recognised the new build by `id="tfBtn1H"` in the page's raw HTML, and
since the timeframe table the buttons are created by app.js, so the string was
never there ("Live UI is still the previous build"). The check now reads the
injected `window.SP_TIMEFRAMES` table: 1H present, 30m and 4H absent. Missed
before merge because `--live` only runs after a deploy.

2026-11-11 (later) LINTERS. `swing_generator/ruff.toml` (E9 + pyflakes, no
style) and `swing_generator/eslint.config.mjs` (eslint:recommended; unused
names warn). ESLint found three undefined names that threw a ReferenceError
when their path ran, all older than this change: loadAll's stale-banner
fallback read an undefined `dateStr` (now summary.json's `date`);
toggleAIFilter called a non-existent computeAndRenderSummary (its button was
gone: deleted); the 'draw-alpha-set' handler used a non-existent DRAW_ALPHAS
(nothing emits that action: deleted). CI wiring is in test.yml (setup PR).

2026-11-11 (later) FAILURES ARE REPORTED, NOT SWALLOWED. app.js reportFailure
/ storeWork / renderSection / spNotice. Saving the user's own work on the
device (watchlists, drawings, saved views, chart layers) shows a one-time
notice if storage refuses it; a failed data load shows a notice (its message
used to go into the hidden Scanner grid); the Market summary and movers say
"Couldn't draw ..." instead of going blank; repaints, sync pushes, the price
refresh and ladder cleanups log "[SwingPulse] <what> failed". Preference
saves stay silent on purpose. 43 empty catches remain, all storage or
pointer-capture guards.

2026-11-11 (later) MINIFIED BUILD + format.js. publish.build_ui minifies
app.js, the modules and style.css as its last step (esbuild 0.25.12 pinned,
--target=esnext: no syntax rewritten). Gzipped app.js ~225 -> ~98 KB,
style.css ~89 -> ~51 KB. Falls back to readable files with a WARN if
esbuild cannot run; SP_NO_MINIFY=1 forces readable. Screenshots of every tab
were pixel-identical to the readable build. Eleven pure formatters moved
verbatim to static/js/modules/format.js.

2026-11-11 (later) DEPENDENCIES PINNED to what production installed (publish
run 1597): yfinance 1.8.0, pandas 3.1.1, numpy 2.4.6, pyarrow 26.0.1, flask
3.1.3. They had been `>=`, so any new release could move the signals with no
commit.

2026-11-11 (later) ONE TIMEFRAME TABLE. `config.TIMEFRAME_TABLE` holds one row
per timeframe with an `enabled` switch; `derive_timeframes()` produces
config.TIMEFRAMES, the hourly chart builders, publish_htf's builders, the R2
prune guard, the local server's routes and the app's list (injected into
index.html as window.SP_TIMEFRAMES; app.js builds TIMEFRAMES, SIGNAL_TFS,
INTRADAY_TFS and the header buttons from it). Daily cannot be switched off.
A deleted timeframe still needs its code restored from git first.
Hourly-specific behaviour (1H events, validators, backtest) still names 1H.

2026-11-11 (later) HIDDEN SCANNER/DASHBOARD, CHART.JS AND RETIRED BUILDERS
DELETED. The old Scanner and Dashboard (hidden by CSS since 2026-09-27) were
still built on every data refresh; renderAll and the tab switch no longer
build them and renderDashboard draws only rotation and ranking. 69 app.js
functions and 35 wiring statements that nothing could reach were deleted
(found with an acorn call graph), with their markup and the CSS that hid it:
app.js 15,273 -> 13,058 lines. Chart.js is no longer loaded: it was used only
to set two defaults for the hidden gauge, and a CDN failure made
Chart.defaults throw inside renderDashboard. Engine side: the chart builders
of retired timeframes (2H, 12H, 3D, 10m, 15m, 30m), their server routes and
helpers, and five other functions nothing called. Kept: fetch_all_hourly
(/refresh-data uses it), the resamplers the golden test exercises,
sectorMenuHtml (stock_view_test exercises it), main.OUTPUT_COLUMNS
(hourly_test reads it). Four instrument names put into innerHTML unescaped
(trend detail, timeframe menu, share preview) now go through escText
(CodeQL). app.js v617, style.css v423. PR #184.
2026-11-11 (later) CLAUDE.md REWRITTEN TO CURRENT STATE. The system-context
part of `CLAUDE.md` had grown to 684 lines of mostly superseded history and
contradicted itself (app.js v481 and v489 against v615 served; "Daily is the
only signal timeframe" while 1H signals were live; three run schedules; 798
instruments against 821 in Instruments.txt). The old text is kept below
VERBATIM (headings demoted two levels so they nest under this entry); do not
treat any of it as current.

<details><summary>Old CLAUDE.md system context, as of commit f353e5e</summary>

#### What is SwingPulse?

**Current production update (2026-11-11):** **1H with B1/S1 signals** and
Daily are the only timeframes the data run computes; Weekly and Monthly are
charts on their own schedule. 30m and 4H were removed from the run on
2026-11-11 (user: "30m and 4h must go"): no `m30_`/`h4_` columns, no 30m
chart chunks, no 4H ledger fires. The 5m download stays for quotes.json and
the currency indices. Do not bring 30m or 4H back without the user asking
for it by name. Hourly uses the existing `_compute_1h_state` / `load_1h` path:
exact MA50/250/500, completed hours only, primary crosses without re-fires,
24-hour signal lifetime, standard confidence (not the retired `1H|` backtest
tiers), no hourly entries in the Daily performance ledger. Hourly currency
indices use the same baskets and daily base as the 5m indices. Daily
signal rules are unchanged. App data refreshes every 30 minutes while visible
and on foregrounding after that interval; a changed data timestamp invalidates
the chart index and chunks too. UI JavaScript is v481.

`.github/workflows/deploy-app.yml` validates the engine, hourly payload and mobile
browser, then on `main` generates/validates data, uploads R2 and deploys the
existing Direct Upload Pages project `swingpulse200`. It shares the data workflow's
concurrency lock. Pull-request runs validate only (no secrets, no deploy) under
their own per-PR lock; pushes to the other listed branch deploy an isolated
Pages preview only.
Existing Cron Worker schedules are unchanged; no paid service is introduced.
The historical timeframe removals and schedules below are superseded by this note.
A personal swing-trading signal dashboard that scans a watchlist of instruments (indices, commodities, crypto, currencies, US/global equities — the currency pairs were removed 2026-07-11 for worst-class backtest expectancy and RESTORED 2026-08-25 at the user's request, 57 pairs, #742-798). **Vocabulary: the asset class is called `Currency` everywhere** — group, sector, asset_class, Class chip and radar spoke all use that one word (renamed 2026-08-26; it had been a mix of Forex/FX/Currency/Currencies). The only `FX` left is TradingView's `FX:`/`FX_IDC:` exchange prefixes, which are their identifiers, not ours. using a Gann-inspired MA-ribbon system. Results are served as a mobile-first web app.

**Single active profile: MA500** (50, 250, 500 — 3 MAs)

| Item | Value |
|------|-------|
| Live URL | https://swingpulse200.pages.dev |
| R2 data prefix | `ma500/` |
| Instruments | **798** (parsed from `../Instruments.txt`) — 736 + 57 currency pairs (2026-08-25) + 5 Rates (2026-08-29) |
| MA ribbon | MA50 · MA250 · MA500 (3 MAs) |
| History years | 13 (`HISTORY_YEARS` in config.py — daily MA500 warmup + the backtest window since 2016; the 45 that used to be here only served the removed monthly timeframe) |

---

#### Stack at a Glance

| Layer | Technology |
|-------|------------|
| Signal engine | Python (`main.py`) |
| Web server (local dev) | Flask (`webapp/server.py`, port 5050) |
| Frontend | Vanilla JS + Chart.js 4.5.1 (exact pin + SRI hash). *Lightweight Charts is NOT used — see Important Rule 2.* |
| Frontend modules | `static/js/modules/` — bounded requests, quote freshness/polling, per-user preferences, equal grid geometry, drawing icons/toolbar, saved-work backup UI |
| Deploy | Cloudflare Pages (UI) + Cloudflare R2 (data files) |
| CI pipeline | Cloudflare Cron Worker dispatches GitHub Actions `publish.yml`. Schedule: **hourly at :05, 24/7**, including weekends, plus a :35 backup that dispatches when no run was created in the last 45 min (2026-10-20) or the recent run has finished without success (2026-10-28); the Worker keeps its logs (`[observability]`, Workers & Pages → swingpulse-cron → Logs); manual runs remain available. See `webapp/cron-worker/wrangler.toml`. |
| Repo | https://github.com/xabilon18-ctrl/SwingPulse — **the only one.** `xabilon18/SwingPulse` was the original prod repo until 2026-06-01 and is now retired: its publish workflow is disabled, it holds no commits this one lacks, and the local `prod` remote was removed 2026-08-27. Manual run: `gh workflow run publish.yml --repo xabilon18-ctrl/SwingPulse --ref main` |

---

#### Key Files

```
swing_generator/
├── main.py                    # Signal generator (always runs --profile ma500)
├── config.py                  # MA500 profile: MA50/250/500, thresholds, OUTPUT_COLUMNS
├── _active_config.py          # Thin re-export shim from config.py; ACTIVE_PROFILE='ma500'
├── instruments.py             # Parses ../Instruments.txt → list of {num,ticker,name,group,sector,industry}
├── output_ma500/              # CSV output files (gitignored)
├── cache_ma500/               # Parquet price cache (gitignored)
├── webapp/
│   ├── server.py              # Local Flask dev server → http://localhost:5050
│   │                          # MA_PERIODS imported from _active_config (MA50/250/500)
│   ├── publish.py             # Build + deploy to R2/Pages (PROFILE='ma500', PAGES_PROJECT='swingpulse200')
│   ├── templates/index.html   # SPA shell — bump BOTH ?v= strings on any UI change
│   └── static/
│       ├── js/app.js          # App coordinator and chart renderer (v489)
│       ├── js/modules/        # Price, grids, drawing toolbar, saved work
│       └── css/style.css      # App/component styles (v361)
└── .github/workflows/
    └── publish.yml            # CI: python3 main.py --profile ma500 → R2 upload → push notify
```

---

#### Config / Profile System

There is now **one profile** — `ma500`. The multi-profile system is gone.

- `config.py` — single source of truth for all constants
- `_active_config.py` — a thin shim that re-exports everything from `config.py`; `ACTIVE_PROFILE = 'ma500'`
- All Python modules do `from _active_config import ...` — never `from config import` directly

Key constants (from `config.py`):
```python
MA_PERIODS           = [50, 250, 500]            # fast (B2/S2) · mid (B3/S3) · anchor (B4/S4)
SMALL_MA_RANGE       = [p for p in MA_PERIODS if p <= 250]  # BP2/SP2 fast side
MA_MIDPOINT          = MA_PERIODS[10]              # MA275
HISTORY_YEARS        = 13
CACHE_DIR            = 'cache_ma500/'
OUTPUT_DIR           = 'output_ma500/'
RIBBON_COMPRESSION_THRESHOLD = 5.0                 # wider than MA200 (step 25 vs 10)
```

---

#### Signal System

##### Timeframes
`5m` (5-minute — CHART ONLY, day grid lines, opens on a week) · `D` (Daily — the only signal timeframe)

**2026-09-24 (later): 10m and 3D charts REPLACED by 5m** (user). `chart_feed.build_5m` reads the 5m cache
as-is (`main._frame_5m`, ribbon via `main._m5_ma_periods` = the 10m normalisation at 2x density), carries
one calendar month. `build_10m`/`build_3d` stay for research; their R2 chunks are orphaned.

**CURRENT STATE — 4H and Weekly REMOVED, 3D CHART-ONLY (2026-09-24, user decision).** The app is
Daily + the 10m and 3D charts. `config.TIMEFRAMES` is `(('D', ''),)`, OUTPUT_COLUMNS has no `d3_`/`w_`
columns (143 → 59), `tf_alignment` is gone (nothing left to vote against Daily), the 3D/W
sector radars and shape groupings are gone, the ledger stops recording W fires (old records
stay and keep grading), and hourly prices are no longer downloaded. Why: GitHub Free's
2,000 Actions minutes/month — 9 weekday runs cost ~2,550 at ~11 min/run. The resample
helpers, `build_4h/3d/weekly` and the `*_3D/*_WEEKLY` constants stay for backtest.py
research. Drawings saved on the removed charts are kept in the sync store, just not shown.
Everything below about 4H/3D/Weekly/alignment is HISTORY.

**Monthly is a CHART, not a timeframe (2026-09-12).** It exists only in the chart feed
(`chart_feed.build_monthly` → `chart/M/<chunk>.json`) and on the Charts switch. It is NOT in
`config.TIMEFRAMES`, writes no `m_` column, and must never enter `ALIGNMENT_PREFIXES`.
- **One MA, and it has to be one.** `MONTHLY_MA_PERIODS = [50]`. Measured over 200 sampled
  instruments: 98% hold the 50 monthly bars MA50 needs; **0%** hold 250 or 500 (that is ~21
  and ~42 YEARS, against a cache whose median is 244 monthly bars). MA250/MA500 would be
  blank on every instrument, so this is a data limit, not a style choice.
- **Published depth is the whole Yahoo history (since 2026-10-19).** `tools/publish_htf.py`
  (its own job, `publish-htf.yml`, the 3rd-5th of each month) downloads each instrument's
  `period='max'` daily history, not the 13-year Daily cache. Measured on R2 2026-10-28:
  783 of 805 instruments have a Monthly chart, median first bar 2000, 58% start in or
  before 2000, US500 from 1927, BTCUSD from 2015. The ~158-bar (from 2013-07) figure that
  stood here was the hourly feed's depth before that job existed.
- **It is the one builder that ignores `MIN_RIBBON_LINES`** — that floor rejects a ribbon too
  short to be worth drawing, and would reject a deliberately single-line chart instead. An
  instrument without 50 monthly bars still gets no monthly chart.
- **The in-progress month is dropped** (`main._resample_monthly`, Important Rule 10 again),
  so mid-month the monthly chart shows the last CLOSED month and does not move. Verified:
  every bundle ends 2026-08-31 when built on 2026-09-12.
- **No signals, ever.** With one MA `add_signals` collapses (`_ma500`/`_ma250`/`_ma25` all
  become 50) so B2/B3/B4 and S2/S3/S4 are structurally dead, and the monthly MA50 state
  measured CONTRARIAN per-instrument (12m −4.60pp, only 36% of instruments positive). See
  the Monthly MA50 memory.

**The 4H CHART is back (2026-09-17, user request) — chart only.** It is the 10m
arrangement exactly: `chart_feed.build_4h` → `chart/4H/<chunk>.json`, a `chartOnly: true`
row in app.js `TIMEFRAMES`, a button on the Charts switch (10m · 4H · Daily · 3D · Weekly),
and **no signals** — 4H is still out of `config.TIMEFRAMES`, writes no `h4_` column, and
must never enter `ALIGNMENT_PREFIXES`. The 2026-09-11 finding that removed its signals
still stands (71.7% agreement with Daily, 82% of its fires unconfirmed and worth ~0); what
came back is the picture, not the edge.
- **`main.py` downloads hourly prices again**, under the same `--no-intraday` flag as the
  5m pull, at data_fetcher's default freshness gate (1h in CI — a 4-hour bar cannot move
  more than a 1h-stale cache already shows). The fetch is incremental, so the gap since
  2026-09-11 fills itself on the first run.
- **NOT restored with it:** the daily-vs-hourly cross-check (`data_checks.json`, its route
  and its publish entries), the crypto daily-gap fill from the hourly feed, the 1H chart
  (`build_1h` is still in the file, still unwired), and 4H in `SHAPE_TIMEFRAMES`.
- **Its calendar grid is HALF-YEARS since 2026-09-19** (was quarters; `REEL_TIME_GRID`, which kept the 4H entry through the
  removal), against years on Daily and administrations on 3D/W. The card opens on
  `REEL_DEFAULT_WINDOW_BARS` (520) as it always did — ~1 year on a 2-bars-per-session
  equity, ~1 quarter on a 6-bars-per-day 24h contract, which is why the quarter line is the
  sparse one on both.
- **Ribbon periods are per-instrument** (`_h4_ma_periods`, `H4_SESSION_NORMALIZE`) and the
  hourly cache is keyed by the SOURCE ticker (`h4_ticker`, `H4_SOURCE`) — see §4H bar
  geometry below. Both survived the removal untouched.

**1H and 4H REMOVED ENTIRELY (2026-09-11, user decision).** Not in `config.TIMEFRAMES`,
not in the chart feed, not on the Charts switch (D · 3D · W), and `main.py` no longer
downloads hourly prices — which also retired the daily-vs-hourly price check and the
crypto daily-gap fill from the hourly feed. The signal log stopped recording 4H fires
(old records stay). `tf_alignment` is now Daily + Weekly, scored -2..+2. The hourly
parquet files still sit in the caches (local research, e.g. the queued wave study).
The paragraph below is the earlier same-day step.

**Signals on Daily and Weekly only (2026-09-11).** 1H no longer runs the signal
engine — it is gone from `config.TIMEFRAMES` and OUTPUT_COLUMNS (its signals scored
−0.006R against random entries taken the same day, n=13,309, on only ~2 years of
hourly data). The 1H CHART still ships, from `chart_feed.build_1h`. 4H and 3D still
compute signals (ledger, research), but the app treats 1H/4H/3D as CHART VIEWS:
`SIGNAL_TFS` / `TAB_TFS` in app.js give Dashboard/Signals/Analyzed a Daily|Weekly
switch, Charts all five, Trends Daily (it used to relabel itself "Daily" while every
badge and price stayed 4H). Charts and the signal tabs remember their timeframe
separately (`swingpulse-chart-tf` / `swingpulse-tf`); the app opens on Daily; a sheet
opened from a chart view renders on the signal timeframe via `withSignalTf()`, which
is only safe around SYNCHRONOUS code.

The table lives in ONE place — `config.TIMEFRAMES` (Python) and `TIMEFRAMES` at the top of
`app.js` (browser). Both are ordered fast to slow and carry every per-timeframe fact:
prefix, label, TradingView interval, the word for one bar. Before Weekly landed
(2026-09-02) the pair `('', 'h4_')` was hand-copied in four Python places and ~12 JS
ternaries of the shape `timeframe === '4H' ? a : b` — a shape that silently answers
"Daily" for any third timeframe. Loop the table; never restate the pair.

**3-Day bar geometry (2026-09-08).** Same MA50-MA500 ribbon on 3-day bars, unscaled —
three business days are three business days on every venue. It exists to fill the gap
between Daily and Weekly:
- **MA500 spans ~6.0 years** (Daily ~2.0, Weekly ~9.6). The app used to jump from a
  2-year view straight to a 9.6-year one with nothing in between. A 520-bar chart card
  shows ~6 years.
- **It is NOT an independent read, and must not be sold as one.** Measured over 183
  instruments / 270,371 bars: the 3D trend label agrees with Daily **66.5%** of the time
  and opposes it on 0.9% (Weekly 54.3% / 2.3%; 4H 71.7%). More distinct than 4H — which
  was demoted to confirmation for exactly this reason — and markedly less distinct than
  Weekly. Ship it for the 6-year middle view, not for disagreement.
- **A calmer feed**: 42 fires per instrument against Daily's 187 (Weekly 17).
- **Bars are 3 BUSINESS DAYS FROM A FIXED EPOCH** (`config.THREE_DAY_EPOCH`), not
  `resample('3D')` and not "every 3 rows". Calendar binning rotates the window through the
  week; row-grouping re-phases every historical bar the moment the cache start moves, and
  it does move. Epoch-anchored counting is stable under any refetch — verified: shifting
  the frame start left 1,710 shared bars byte-identical. **Never change the epoch.**
- **The in-progress bar is dropped** (`main._resample_3d`), Important Rule 10 again. Bars
  are labelled by their group's closing business day, as a weekly bar is by its Friday.
- **3D does NOT vote in `tf_alignment`** — same two reasons as 1H: it is the daily frame
  sampled twice (66.5% agreement), and adding it would silently widen the score from
  -3..+3 to -4..+4 under every consumer that draws a bar from it.
- `REFIRE_PCT_3D = 0.065` / `SIGNAL_LOOKBACK_3D = 10` are **UNTUNED** — interpolated
  between Daily and Weekly. Sweep them.
- Radar: 3D has its own (`sector_radar_3d.json`, 20-period baseline). Like Weekly it does
  **not** write `instrument_flavours.json` — that layer was validated on Daily only.

**Weekly bar geometry (2026-09-02).** Same MA50-MA500 ribbon, run on weekly bars, unscaled
— a week is a week on every venue, so the 4H session problem has no weekly analogue. What
that buys, and what it costs:
- **MA500 spans ~9.6 years** (Daily's spans ~24 months, an equity's 4H ~12 months), so
  Weekly is a genuinely different scale where 4H is a half-length Daily.
- **Warmup eats half the history.** 500 weekly bars must exist before MA500 does. Median
  instrument holds 1052 weekly bars → ~552 usable (≈11 years); 82.1% of 808 reach 500 at
  all. BTC-USD has 621 weekly bars → ~122 usable.
- **Fires are rare, deliberately** — 6-31 per instrument over ~11 usable years (AAPL 6,
  ^GSPC 7, GC=F 31). 13,146 weekly trades in the full backtest vs 92,879 Daily.
- **The in-progress week is dropped** (`main._resample_weekly`), so mid-week the weekly
  timeframe shows the LAST CLOSED week and does not move. Without it a weekly B2 fired on
  Tuesday could be gone by Friday — the signal would repaint four days in five. This is
  Important Rule 10 applied to a third timeframe. Weeks end Friday (`W-FRI`) and are
  labelled by that Friday; `w_date` names the week being shown.
- `REFIRE_PCT_WEEKLY = 0.08` is **UNTUNED** — Daily's 0.05 scaled by sqrt(5). Sweep it.
- **Measured against a random-entry control** (52,334 weekly control trades): weekly longs
  +0.187R vs random +0.174R → **edge +0.013R**, where Daily longs score −0.021R. So Weekly
  is the first timeframe whose entries beat a dart at all — but the margin is small, and
  the 13-week hold costs ~0.09-0.135R in financing that the backtest still does not model.
  Weekly SELLS are worse than random (−0.063R). Best cells: `W|B3|Equity` +0.061 over
  random (n=2,315) and `W|B4|Equity` +0.111 (n=586) — deep pullbacks again.

**4H bars are anchored to the SESSION OPEN, not to the clock (2026-09-17).**
`_resample_4h` groups four hours forward from each session's own first bar. It used to
bucket from midnight UTC, which made the bar count per session depend on where the session
fell against the UTC grid — and a US session moves against that grid twice a year, so
14:30-21:00 (winter) straddled THREE buckets and 13:30-20:00 (summer) two. Measured on the
AAPL/AVGO caches: **2026Q1 held 166 four-hour bars against 2026Q2's 124**, a 34% swing with
no market event behind it, which on a bar-indexed x-axis drew Q1 34% wider than Q2 and made
the chart's calendar lines impossible to space evenly. It stretched the ribbon too — MA500
covered fewer calendar days across a winter than across a summer.
- **After: 2.00 bars/session year-round** for a US equity (EU indices 3.00, Tokyo ~2, crypto
  6.00 — all exact integers now, which is the tell that the geometry is uniform). Quarters
  come out 126 / 122 / 124 bars instead of 121 / 166 / 124.
- **A 24h instrument is unaffected in principle** — its session opens at 00:00, so the
  groups land on the same clock buckets. In practice a handful of week-open sessions differ
  (futures and forex open Sunday 22:00/23:00 UTC, not midnight): BTC 3 sessions of 816,
  NQ=F 123 of 645 relabelled, and **zero** close-price changes on shared bars.
- **Bucketing is by ELAPSED TIME from the open, not by counting bars into the session.**
  Counting re-phases the whole rest of a day when one hourly bar is missing — the first cut
  did exactly that and silently changed BTC's contents while keeping its bar count.
- **The golden snapshot was refreshed for this** (35 frames, 909 → 884 fires). Only `4H`
  frames moved; every Daily and Weekly frame is byte-identical, which is the check that the
  signal engine itself did not change. 4H carries no signals in production, so nothing the
  app reads depends on those fires.

**4H bar geometry (2026-07-30).** A 4H bar is only as fast as its session. yfinance 1h is
regular-session only for a cash index, so `^NDX` gave 2 four-hour bars/session vs the 24h
contract's 6 — MA500 spanned ~305 days instead of ~83, and the 4H could not report a
breakdown until price gave up a year of average. All 20 cash indices carried a wrong 4H
trend label and 5 missed a fire (US100 S1 07-24, SOX S1 07-27, NI225 S1 07-28, NQTW S1
07-28, CHINAH B1). Fixed two ways, both in `config.py`:
- `H4_SOURCE` — US100/US500/US30/RUSSELL/NI225 take their **4H feed** from
  `NQ=F`/`ES=F`/`YM=F`/`RTY=F`/`NKD=F` (`data_fetcher.h4_ticker()`). Cache is keyed by the
  SOURCE ticker; `main.py` and `backtest.py` both resolve the mapping.
- `H4_SESSION_NORMALIZE` — the other 15 indices scale the ribbon by bars/session instead
  (`main._h4_ma_periods()`): MA25–MA250 for EU, MA17–MA167 for 2/session.
**Daily is untouched** and individual equities are deliberately left alone — a US stock
really does trade 6.5h, so its 4H is ~2 bars/session everywhere. See SIGNAL_RULES.md §1.

##### Column Prefix Convention
| Timeframe | Prefix |
|-----------|--------|
| Daily     | *(none)* — e.g. `primary_signal` |
| 1-Hour    | `h1_`  — e.g. `h1_primary_signal` |
| 4-Hour    | `h4_`  — e.g. `h4_primary_signal` |
| 3-Day     | `d3_`  — e.g. `d3_primary_signal` |
| Weekly    | `w_`   — e.g. `w_primary_signal` |

In `app.js` the `f(field)` helper applies the active prefix.  
**Exception (corrected 2026-08-17):** pass the UNPREFIXED name — `f('volume_spike_flag')` —
and let f() pick the timeframe, exactly as for any other column. Only an already-prefixed
name is forbidden: `f('h4_volume_spike_flag')` double-prefixes and silently reads
undefined. See Important Rule 1 for the measurement behind this.

##### Signal Types (B = buy, S = sell — see signals.py, full rules in SIGNAL_RULES.md)
- **B1/S1** — Trend reversal: price crosses above (B1) / below (S1) **all** MAs from a non-trending state (anchor-gated); re-fires near MA500 within `refire_pct` for 10 days
- **B2/S2** — Pullback recovery: dipped below MA50 in-trend, closed back above (mirror for S2)
- **B3/S3** — Mid-ribbon bounce/rejection: wick touched MA250, close confirmed
- **B4/S4** — Anchor bounce/rejection: wick touched MA500, close confirmed

##### Signal confidence — backtest-driven (2026-07-09)
`signal_confidence` (high/standard/low) is the measured backtest expectancy of that signal code
on that timeframe + asset class — looked up from `confidence_map.json` (generated by
`backtest.py --since 2016-01-01`). high = avg ≥ +0.05R, low = negative expectancy.
Re-run the backtest after any signal-rule change so the map stays honest.

**Context modifiers (edge-audit phase 3a, 2026-07-15):** after the base tier, `main.py
apply_context_confidence()` shifts it ±1 per matching `config.CONTEXT_RULES` entry (D B1
overbought/disordered −1, D B2 chasing −1 / weakness +1, D S3/S4 rollover-stage-2 +1).
Reason written to `confidence_context`. Rules mined by `edge_audit.py`; see `SIGNAL_RULES.md`
§4a and `EDGE_AUDIT_PHASE3.md`. Phase 3b (ATR/volatility rules, 4H alignment) deferred.

##### Key Computed Fields (per timeframe, via `_tf_signal_columns`)
`primary_signal`, `secondary_signal`, `confirmation_status`, `signal_confidence` (high/standard/low), `confidence_context`,  
`trend_direction` (UPTREND/DOWNTREND/NEUTRAL), `established_trend`, `trend_run_days`,  
`tf_alignment`, `tf_alignment_score`, `ma_order_score`,  
`ribbon_compression`, `ribbon_spread`, `ribbon_slope_pct`,  
`volume_spike_flag`, `roc`, `rsi`,  
`last_signal_type`, `last_signal_date`, `last_signal_days_ago`,  
`watch_flag`, `potential_turning_point_flag`,  
`rollover_score`, `rollover_max`, `rollover_dir`, `rollover_stage`

##### Intraday-only Fields
Gated on `config.INTRADAY_PREFIXES`, **not** on "does it have a prefix" — those meant the
same thing only while 4H was the sole prefixed timeframe. A weekly bar IS its week-ending
date, so Weekly carries no `datetime`, exactly like Daily.

`h4_datetime` — the exact 4H bar timestamp (2026-07-27). `h4_date` alone is ambiguous:
a date holds 2–6 four-hour bars, and the ledger resolved a 4H fire to the LAST bar of
that date, which (runs land midday) is typically 1–5 bars after the bar that fired — so
every graded 4H trade was entered up to a session late. Emitted only when a prefix is
set (`main.py _extract_row`); daily bars are unique by date.

##### Daily-only Fields
`ma_fast_cross_count`, `neutral_oscillation`, `new_trend_flag`,  
`pct_1d`, `pct_1y`,  
`key_level_price`, `key_level_type`, `key_level_date`, `key_level_touch_count`, `key_level_touched_today`, `key_levels_all` (live since 2026-07-09 — computed by key_levels.py on the last 1500 daily bars)

##### Dead columns (kept for payload compatibility, always empty)
`watch_flag`, `potential_turning_point_flag` — their UI (Analyzed alert tabs, counters) was removed 2026-07-09.

---

#### Frontend App Tabs

**CURRENT (2026-09-27): Watchlist · Charts · Alerts · Market.** The list below it is HISTORY.
- **Alerts** (pane `#pane-scanner`, container `#alertsPane`) — 1H and Daily B1-S1 and pullback
  alerts newest first (the Daily-MA touch/cross alerts were read from 30m and went with it on
  2026-11-11; see `alerts_feed._events_for`), the user's lists first, plus price at/through
  lines they DREW (client-side, from `instChannels` + `wlQuote`). Data: `alerts.json` from
  `webapp/alerts_feed.py`, built inside `chart_feed.build_chart_feed` off the finished bundles.
  Alerts are timed at the bar they could first be KNOWN (a cross confirms `XM_HOLD` bars later)
  — stamping on the crossing bar put the hold hour into the 1h result (77% vs 49% baseline).
  The old scanner markup stays in the pane, hidden by CSS, so nothing that references it breaks.
- **Market** (pane `#pane-dashboard`, container `#marketToday`) — Likely 10-day range + quiet/normal/wild (`market.json` from
  `webapp/market_feed.py`, constants `EXPECTED_MOVE_*` in config.py fitted by
  `research/expected_move_fit.py`), then the kept Dashboard cards: movers, sector rotation,
  market ranking (+ "Open all in Charts"). Other old cards hidden by CSS, not deleted.
- Nothing on either tab asks the user to enter anything (user, 2026-09-27: no journal).

##### History
1. **Dashboard** — Market gauge, stat cards, signal feed, alignment summary
2. **Scanner** — Instrument grid with filters: class (incl. **Rates**, see `browseClassOf`), group, sector, trend, alignment, confidence, signal codes, key levels, vol spikes, **scheduled events** (`#eventChip`)
3. **Analyzed** — Instruments the user has technically analyzed (star = "I analyzed this") + alert sub-tabs (turning points, watch flags, key levels, vol). Pane id is still `pane-watchlist` and storage key is still `swingpulse-starred` — only the UI label changed.
4. **Trends** — Trend history per instrument (timeline, stats, maturity)

> Note: **Portfolio** tab was in the old CLAUDE.md but is not present in the current `index.html` nav. The `/api/portfolio` endpoint this file used to describe **does not exist** — there is no such route in `server.py` and no such call in `app.js` (checked 2026-08-30). Nothing fetches XM positions.
> A **Flow** section (`window._renderFlow`) renders inside the Dashboard pane via `initFlowTab()` — it is not a top-level nav tab.

---

#### API Endpoints (served by `server.py` locally and as static JSON by `publish.py`)

| Endpoint | Returns |
|----------|---------|
| `/api/signals` | `{ date, data: [...] }` — full instrument data |
| `/api/summary` | Aggregate counts (buy/sell/watch/vol_spikes etc.) |
| `/api/trends` | `{ instrument_name: [{direction, start, end, days, pct_move}] }` |
| `/api/history/{name}` | `{ ticker, data: [{date, open, high, low, close, volume, ma_25...ma_500}] }` — 600 bars |
| `/api/tv-map` | `{ instrument_name: "EXCHANGE:SYMBOL" }` for TradingView links |
| `/api/ticker-map` | `{ display_name: ticker }` |
| `/api/names` | `{ display_name: full company name }` — keyed by display name since 2026-07-19 (was yf ticker, which never matched `instName()` lookups) |
| `/api/ai-instruments` | List of AI-sector instrument names |
| `/api/explanations` | Signal explanation text map |
| `/api/shape-similarity` | `{neighbours, families, family_of, window_bars}` — which charts look alike, from `shape_similarity.py`. Written GZIPPED under a plain `.json` name (43 KB vs 236 KB); `upload_to_r2` detects the magic bytes and sets `Content-Encoding` |
| `/api/flow` | Capital flow data for a group/region/period |
| `/api/backtest` | Latest backtest results (overall, by_signal, by_tf, by_class, by_instrument, equity_curve, params) |
| `/api/refresh` | POST — triggers a fresh data reload on the server |

---

#### Event Calendar — REMOVED (2026-10-21)

User decision: the earnings dates and the rest were not useful and went unused.
Removed end to end: `events.py` (~625 yfinance calls on EVERY hourly run),
`macro_events.py` (FOMC page scraper + FRED), `events.json` / `events.ics`,
the Calendar segment and subscribe link in the bell panel (now just Alerts,
with a bell icon again), the dashboard event banner, card/modal event chips,
the scanner Event filter, Market's "Coming up" card, the service worker's
evening-before warnings, the shape-audit "event feed" gate, the ledger's
`event` tag on new fires (older records keep the field; nothing reads it),
and their tests/fixture/tool. The `FRED_API_KEY` secret is no longer used.
The old `events.json`/`events.ics` objects are left on R2, unreferenced.
The original design notes are in git history (the commit before this one).

---

#### Auto-retired instruments (2026-10-17)

An instrument whose last finished daily bar is more than `STALE_INSTRUMENT_DAYS`
(10) behind the run's newest is dropped from that run — Yahoo has stopped
publishing it (EA, FERG.L, QRVO). `main._retire_stale` runs right after the
daily fetch, before the 5m/1h downloads, and writes
`output_ma500/retired_instruments.json` (`instruments`, `fresh`, `outage`).
`instruments.load_instruments()` leaves retired ones out by default, so the
board, summary `expected`, chart feed and sector series agree; `main.py`, the
signal ledger and `backtest.py` pass `include_retired=True`. Nothing is edited
and nothing persists: the file is rewritten every run, so recovered data
restores the instrument. Read it only through `instruments.load_retired()`.
- **Outage guard** (`find_stale`): more than `RETIRE_MAX_PER_RUN` crossing the
  limit within 3 days of each other, or more than `RETIRE_MAX_SHARE` of the
  board stale, is a feed outage — those stay on the board and `health_check`
  stays loud. Long-dead tickers are counted apart, so they never mask a new one.
- **Notification**: `tools/retired_issues.py` (publish.yml step, issues: write,
  continue-on-error) opens a GitHub issue per stoppage, keyed by ticker + last
  bar in a hidden marker, so a hand-closed issue stays closed. It closes an
  open issue only on evidence: the ticker is `fresh` again, or it is gone from
  Instruments.txt. A failed fetch proves nothing and leaves the issue open.

#### Cost line and price-feed check (2026-09-11)

- **`{p}atr_pct`** ships for every timeframe: ATR(14) as % of close from `main._atr_pct`, which
  is `backtest._add_atr`'s definition exactly (checked to within 0.0005pp on AAPL, GC=F,
  BTC-USD, VOD.L, ^GSPC). The card doubles it into the 2×ATR stop.
- **RETIRED the same day with hourly data.** `data_checks.json` (main.py step 2b) flagged an
  instrument when its daily close and the last hourly close of the same date differ by >3% on
  10+ of the last 60 shared dates. Skips crypto, SPAIN35, futures (`=F` — the daily bar is the
  settlement; the first run flagged six futures and nothing else) and H4_SOURCE redirects.
  It does NOT catch unadjusted splits — both caches carry them alike; `_history_mismatch` does.
  In `health_check.py` TIMESTAMPED.

#### Sector rotation wheel + market ranking (2026-09-11)

`rotation.py`, run by `main.py` step 5d-ter (isolated; a failure costs the card, not the
signals). Two files: **`rotation.json`** (rebuilt every run: wheel, ranking, thermometer)
and **`rotation_paper.json`** (ACCUMULATES; R2 is its source of truth — loaded from R2
first and NOT saved when R2 cannot be read, because a fresh file over an unreadable one
restarts the track record). Both are in `health_check.py` TIMESTAMPED.

- **Wheel** — 14 radar sectors (>=12 members, currencies/rates out), weekly on closed
  weeks: strength = relative line vs the average sector minus its 10-week average;
  direction = change in strength over 4 weeks; zones Leading/Weakening/Lagging/Improving.
  **Descriptive only — never labelled "next".** Tested before building: Improving reached
  Leading within 4 weeks 57% / 62% (before/after 2022) vs 38% / 42%, but the "next in
  line" pick trailed the average sector in 22 of 24 setting x period cells, and the order
  of leaders did not repeat (1 of 19).
- **Market ranking** — top 20 by 12-month-minus-last-month return / 1-year volatility,
  max 2 per radar sector; names with a >3x one-bar jump in the last year (unit changes,
  e.g. SBK.JO) sit out. The one ranking that beat an equal-weight basket before AND after
  2022 in testing (capped top 20: +23.5%/yr net vs +6.4% since 2022; lumpy).
- **Paper record** — those 20 at equal weight, re-ranked every 20 trading days, marked
  FORWARD only (never backfilled). Financing 0.02%/calendar day on it and the basket;
  spread on turnover. Idempotent per day: later runs recompute today's point.

#### Sync: the starred list can no longer be wiped (2026-08-29)

`syncPushNow()` used to send `starred: [...userStarred]` with no empty-guard and
the Worker did a blind `USER_DATA.put(user, body)` — one KV key, no history. Any
device that came up with an empty list (evicted iOS PWA, fresh install, a pull
that had not landed) destroyed the list for every device the moment the user
starred one thing or edited one note. Three guards now:

1. **Client omits the key.** `syncPushNow(intentional)` includes `starred` only
   when the list is non-empty OR the user just tapped a star. A note edit never
   carries the starred list as collateral.
2. **Worker merges, not replaces.** An absent `starred` key keeps what is stored.
   An empty one over a populated list returns **409** unless `?allowEmpty=1`,
   which only a deliberate unstar sends.
3. **One generation of history.** The previous blob is copied to `<user>:prev`
   before every write; `GET /sync/backup?user=` reads it back.

`syncApplyRemote()` also refuses to replace a populated local list with an empty
remote one.

> The Worker must be deployed for guards 2 and 3 to exist:
> `cd swing_generator/webapp/sync-worker && npx wrangler deploy`

---

#### Manual data run from the app — REMOVED (2026-10-21)

The **Run now** button (Alerts & calendar panel + stale banner) and the sync
Worker's `POST /run` / `GET /run/status` routes are gone. User: "remove this
button since we have the 35m thing". Its fine-grained token had expired on
2026-09-29 and the button failed silently for three weeks; the hourly :05
dispatch plus the :35 backup (cron-worker) cover what it was for. The sync
Worker no longer reads `GH_TOKEN`. To start a run by hand, use the Actions tab
(publish.yml → Run workflow). The original design notes are in git history
(commit before this one, and app.js v257–v259).

---

#### Cloudflare Config
- **R2 bucket public URL:** `https://pub-e74b1a3a64724b07a76b853093e21240.r2.dev`
- **R2 data path:** `https://pub-e74b1a3a64724b07a76b853093e21240.r2.dev/ma500/`
- **Pages URL:** `https://swingpulse200.pages.dev` (Cloudflare Pages project: `swingpulse200`)
- UI (index.html + static assets) deployed to Pages; data files uploaded to R2 `ma500/` prefix
- `signals.json`, `trends.json` and `backtest.json` are written **gzipped under their plain names** (2026-09-11: 4.59+1.47+1.81 MB → 0.61+0.26+0.26 MB); `upload_to_r2` sets `Content-Encoding: gzip`. Browsers and iOS decode it; a Python reader must gunzip (`tools/shape_audit.py` and `tools/health_check.py` do). `summary.json` is deliberately left plain — `publish-watchdog.yml` curls it. `summary.json` buy/sell counts and `explanations.json` are Daily-based since the same date (were 4H).

---

#### Current Versions

> Version numbers are NOT tracked here any more. This section drifted twice: 18
> versions behind once, and by 2026-10-21 it listed two conflicting app.js
> versions (v359, v325) while index.html served v514. The `?v=` strings in
> index.html are the only source of truth:

```bash
grep -oE '[a-z-]+\.(js|css)\?v=[0-9]+' swing_generator/webapp/templates/index.html
```

- `index.html` — bump the `?v=` query strings when deploying UI changes (see Common Tasks)
- `Instruments.txt` — **798 instruments** (736 + 57 Currency 2026-08-25 + 5 Rates 2026-08-29; the "793" that stood here was two additions out of date)
- Per-version history: `CHANGE_NOTES.md`

---

#### Deploy Commands

```bash
# Run signal generation
cd swing_generator && python3 main.py --profile ma500

# Deploy data only (uploads to R2 ma500/ prefix, ~740+ files)
cd swing_generator && python3 webapp/publish.py --profile ma500

# Deploy UI only (to swingpulse200.pages.dev)
cd swing_generator && python3 webapp/publish.py --profile ma500 --ui-only

# Local dev server
cd swing_generator/webapp && python3 server.py
# → http://localhost:5050
```

---

#### GitHub Actions Pipeline

| File | Profile | Cron | Cache |
|------|---------|------|-------|
| `publish.yml` | ma500 | `35 1/9/14 * * 1-5` + `0 8 * * 6,0` (weekday **3×**, weekend 1× UTC; :35 dodges GitHub's top-of-hour queue) + manual | `cache_ma500/` |

- Runs `python3 main.py --profile ma500` → uploads data to R2 → sends push notification with `X-Profile: ma500`
- No UI deploy in CI — deploy UI manually with `--ui-only`

---

#### Important Rules When Editing

1. **Never pass an ALREADY-PREFIXED name through `f()`** — `f('h4_volume_spike_flag')`
   resolves to `h4_h4_volume_spike_flag` on the 4H timeframe, which is undefined on every
   row and fails silently. **Corrected 2026-08-17:** this rule used to read "never pass
   cross-TF volume columns through `f()` — use `item.volume_spike_flag`", which is too
   broad and contradicts the code. `f('volume_spike_flag')` is CORRECT and is used 17
   times in app.js: both `volume_spike_flag` and `h4_volume_spike_flag` ship on every row
   and they genuinely differ (measured 2026-08-17: 208 daily spikes vs 138 4H, disagreeing
   on 224 of 736 rows), so f() picks the right one per timeframe. Following the old wording
   would have shown DAILY volume spikes while the user was looking at the 4H board.
   Deliberate daily-only readers are fine unprefixed — `notifItems()` /
   `renderNotifPanel()` read `item.primary_signal` directly because the whole panel is
   daily (it matches push, which is daily-only). **Since 2026-08-30 the panel SAYS so**
   on the 4H timeframe (`.notif-tf-note`): it was previously the one count on screen
   that silently did not move when you flipped timeframe, which is indistinguishable
   from a bug. The Trends tab solves the same problem the same way.
   NB `app.js:6034` still hand-rolls f()'s job as `timeframe === '4H' ? item.h4_… :
   item.…` — correct, but a second implementation of the prefix rule. (Line number
   re-checked 2026-08-30; it was cited as 5006, which is now inside the calendar block.)
2. ~~**Lightweight Charts is pinned to v4**~~ — **STALE, removed 2026-08-17.** The library
   is not in the codebase: `lightweight`/`LightweightCharts`/`createChart` return zero hits
   across every `.html`/`.js`/`.py` outside this file. The live rule is the one that
   replaced it — **chart.js is pinned to an EXACT version with an SRI hash**
   (`chart.js@4.5.1` + `integrity=` in index.html, since 2026-07-29). It was a floating
   `chart.js@4` before that, silently following every upstream release. Upgrading means
   changing the version AND regenerating the integrity hash in the same edit.
3. **Chart.js stays in `<head>`** — `rebuildCharts()` is called synchronously in `loadAll()` and needs `Chart` available immediately
4. ~~**Modal chart panels start hidden**~~ / 5. ~~**`autoSize: true`**~~ — **STALE, same cause
   as rule 2 (2026-08-17).** Both describe Lightweight Charts, which is no longer used.
   Nothing in the codebase calls `createChart()`. Left visible rather than deleted so the
   next person searching for why modal charts render blank finds the answer — that
   subsystem is gone — instead of a rule with no code behind it.
6. **`formatPrice(val)`** lives in `app.js:1243` (was `utils.js`/SP_UTILS until cfe4013 deleted that file — the tag, the file and every SP_UTILS reference are all gone) — ≥$1000 → 2dp+commas | $10–$999 → 2dp | $1–$9.99 → 4dp | <$1 → 6dp
7. **Search uses `matchesSearch(item, query)`** — checks instrument_name, display name, group, sector, industry — use this, not inline `.includes()`
8. **Profile imports:** all Python modules use `from _active_config import ...` — never `from config import` directly
9. **`<body data-profile="__APP_PROFILE__">`** is patched to `ma500` by `build_ui()` in publish.py — use CSS `body[data-profile="ma500"] #id { display:none }` to hide profile-irrelevant cards
10. **Finished sessions only (2026-08-04).** The pipeline never computes on a bar whose session is still open. `drop_unfinished_daily` (a daily bar is final once the UTC day after its date has begun) is applied in `main._process_worker` — the read that feeds the indicators, NOT in `fetch_all`. Its frames are not fed to the indicators, but `main._retire_stale` does read their last bars (through `drop_unfinished_daily` itself) to find instruments whose data stopped — so keep loading their contents. `drop_unfinished_4h` (a bucket is final 4h after it opens) is applied in `main._resample_4h`. One UTC rule, no per-exchange timetable: every venue closes before midnight UTC on its own bar date. **The cache deliberately keeps the raw bar** so a late-settling volume can still be healed. Why: the 20h freshness gate means only the FIRST of the three daily CI runs downloads, so the whole day is built from one 03:00 UTC snapshot — taken while Tokyo, Hong Kong, Sydney and crypto are mid-session (measured: ASX200 held 28% of its volume, Asian indices 0%, closes off 0.5–1.3%). **Since 2026-09-11 CI sets `FETCH_MAX_AGE_HOURS=1`, so every run downloads** — under the 20h gate later runs finalised a mid-session snapshot as a closed bar (the US bar ~4% complete). Local runs keep the 20h default.
11. **Volume baselines exclude unreported bars** — `indicators._reported_volume` masks zero-volume bars to NaN before the rolling mean. A zero drags the 25-bar average down so the NEXT ordinary bar reads as a spike (cocoa: 60 radar V-events/250d vs AAPL's 7). Never roll your own average off raw `df['Volume']`; read `volume_average`.
12. **`fetch()` re-requests the last cached date** rather than starting the day after it. A run landing mid-session used to freeze that bar forever (41% of cached last bars held short volume). `_append_new_bars` dedupes `keep='last'`, so the corrected bar overwrites the stale one.
13. **An unadjusted split forces a full re-download** (`data_fetcher._unadjusted_split`, 2026-09-11). Appending never rewrites history, but Yahoo re-adjusts it after a split, so MNST (08-11) and APH (09-01) kept pre-split prices and each fired a false S1. Only real splits count (factor ≥1.5 or ≤1/1.5, with a matching one-bar move): Yahoo's split column also carries small corporate-action ratios, and a looser test flagged 80 of 812 caches. **Second check, `_history_mismatch`:** each incremental fetch also re-requests `PROBE_DAYS` (21) of already-cached bars and compares closes; a >25% disagreement means Yahoo re-adjusted history, so the whole history is re-downloaded. Needed because CI's APH cache never received Yahoo's split row, so the first check missed it there. Only bars from the last cached date on are appended — rewriting older bars would step their dividend adjustment. Zero false alarms on 79 tickers across every class (incl. .L pence names and SBK.JO).

---

#### Common Tasks

**Add a new instrument:** Edit `../Instruments.txt` (pipe-delimited format), re-run `main.py --profile ma500`

**Add a new signal column:** Add to `config.py` OUTPUT_COLUMNS + `_tf_signal_columns()`, compute in `main.py` `process_instrument()`, handle in `app.js`

**Change signal thresholds:** Edit constants in `config.py`

**Audit the shape of a payload:** `python3 tools/shape_audit.py` — the layer above
`health_check.py`. health_check asks "did the file move?", the golden test asks "did the
engine change?"; this asks "does the payload have the shape of a working one?" Catches the
failure class that has cost the most here — a green run that publishes a wrong number.
Checks: no-data flood, phantom predicate (front end compares a field against a value that
never occurs), constant/dead column, orphan column, distribution drift.
- `--only data` runs in `publish.yml` and **gates the publish** (today's numbers can break
  at 03:00 with nobody touching the repo).
- `--only code` runs in `test.yml` on a code push. Deliberately NOT in publish.yml: these
  cannot change between two runs of the same commit, so gating the daily data publish on
  them would let a cosmetic front-end slip block a day of market data.
- `--snapshot output_ma500/signals_YYYY-MM-DD.csv [--baseline <older>]` audits a local
  snapshot; drift needs the baseline.
Thresholds are MEASURED, not picked — 'No data' is 0.0–1.9% on healthy days and was 51.6%
on the 2026-07-25 outage (fail at 5%); the largest legitimate one-day trend shift is
16.2pts (the 07-30 4H geometry fix) against 37/46pts on the outage (warn at 25pts).

**Re-prove the auditor after changing a check:** `python3 tools/shape_audit_replay.py` —
replays the checks against bugs that already happened (07-25 priceless bars, the gauge
pinned at 15, unread `pct_1w`) and asserts BOTH that each is caught AND that 7 healthy days
stay quiet. A monitor written while looking at the incidents it claims to catch is not
evidence until replayed. Local only — it needs `output_ma500/` (gitignored) and real git
history, so it cannot run in CI.

**Run/refresh the backtest:** `cd swing_generator && python3 backtest.py --since 2016-01-01` —
production-parity replay off the parquet cache (no network). Writes `output_ma500/backtest_<date>.json`
(published to R2 as `backtest.json` on the next data publish) and regenerates `confidence_map.json`.
Run it after ANY change to signals.py/config.py signal logic.

**Debug blank chart in modal:** ~~autoSize / requestAnimationFrame~~ — stale, see Important
Rules 2/4/5. Lightweight Charts is gone; modal charts are Chart.js now.

**Data not updating:** CI cron runs 9×/day weekdays (01:35/07:05/09:35/10:35/13:05/14:35/15:35/17:05/18:05 UTC, landing 2.8–4.9h later due to the GitHub queue → ~08:30/14:00/16:20/17:10/19:35/20:20/21:05/22:05/22:55 SAST) + 1×/day weekends (08 UTC → ~10:00 SAST); ad-hoc runs are manual from the GitHub Actions tab. Stale banner is schedule-agnostic since app.js v231 — it flags `now - summary.fetched_at > 32h`, so publish.yml cron changes need no front-end sync. A FAILED run flips `status.json` on R2 to `state:'failed'` and pushes a failure notification (sw.js checks status.json on every push).

**Update version numbers:** After any UI change, bump the `?v=NNN` of every file you changed in
`index.html` — app.js, style.css, each `modules/*.js`, icons, manifest (15 today). A Stop hook
(`.claude/hooks/check_version_bump.py`, which reads that list from index.html itself) warns when one is missed, because the query string is
the only cache-buster: installed phones keep serving the old file until it changes, so a
forgotten bump ships a fix nobody receives while looking deployed from this end.

</details>

2026-11-11 (later) RETIRED CHART FOLDERS DELETED FROM R2 (user: "Remove the
old chart folders on R2 too"). `publish.prune_retired_chart_folders` deletes
`ma500/chart/<tf>/` for every `RETIRED_CHART_TFS` (5m, 10m, 15m, 30m, 2H, 4H,
12H, 3D) after a successful hourly upload. It runs from the hourly publish
because that job holds the only Cloudflare token with R2 rights (the session
token answers "Authentication error" on R2). It refuses to touch 1H, D, W, M
or anything in `chart_feed.CHART_BUILDERS`; once every key is gone the R2
manifest records it (`retired_pruned`) and later runs make no R2 calls for
it. Never fatal: a failure leaves the files and retries next run. Saved
drawings are in the sync store, not on R2, so none are affected. Tests in
tests/htf_feed_test.py (RetiredChartPruneTests).

2026-11-11 (later) MOCKUPS AND THE OLD WIDGET SCRIPT DELETED (user: "Remove
the mockups and unused files too"). Removed `webapp/mockups/` (4 pages),
`webapp/v2-mockups.html`, `webapp/preview_charts.html` and
`webapp/SwingPulse_Widget.js` (a Scriptable home-screen widget that still
pointed at the retired swingpulse.pages.dev address): 4,291 lines. Nothing
in the build, the app, the local server, the tests or CI referenced any of
them; `publish.build_ui` copies only `static/` and `templates/index.html`.
KEPT: `proxy.js` at the repo root, which `.claude/launch.json` starts for the
local preview. Not touched: the hand-run scripts (`plot_*.py`,
`edge_audit.py`, `research/`, `tools/place_channels.py`, `tools/gen_icons.py`)
and the local-server shell scripts.

2026-11-11 30m AND 4H REMOVED FROM THE DATA RUN (user: "30m and 4h must
go"). The app had had no 30m or 4H button since 2026-11-07 and read none of
this; every hourly run still computed and uploaded it. Gone: `30m` and `4H`
from `config.TIMEFRAMES`; the `m30_` and `h4_` columns (signals.json 186 →
102 columns); the 30m chart chunks (`chart/30m/`, 164 files a run), their
markers, `events_by_tf['30m']` and `ev15` in chart/index.json; the `30m`
trend read and the `30m` currency-focus block in trend_channels.json;
`m30_fires.json`; 4H fires in the signal ledger (older 4H records stay and
open ones keep being graded). Deleted from main.py: `_compute_30m_state`,
`_compute_15m_state`, `_compute_4h_state`, `_h4_signal_frame`,
`_process_30m`, `_m4h_ma_periods`. The golden snapshot dropped its 12 4H
frames (36 → 24); every Daily and 1H frame is byte-identical. The stored
30m charts in the CI cache are deleted on the next run
(`Store.drop_other_timeframes`).
ALERTS: the Daily-MA cross / touch alerts (X / T) were read from the 30m
bundle and tagged `30m`. The Alerts tab has listed only 1H and Daily since
2026-11-04, so they were being built (783 of 1,439 events on 2026-11-11)
and never shown. They are no longer built; the visible Alerts tab is
unchanged. The 1H chart still draws its Daily-MA marks. alerts_feed.py
`_events_for` says how to list them from 1H if wanted.
KEPT: the 5m download (quotes.json and the currency indices read it);
`_frame_30m` / `build_30m` and `_frame_4h` / `_resample_4h` (local server,
backtest.py, ledger grading, research); the old `chart/30m/` and `chart/4H/`
objects on R2, unreferenced. The app is unchanged, so no `?v=` bump.
tools/validate_hourly_release.py and validate_workflow_release.py now fail
if a 30m trend read, 30m chart events or `m30_`/`h4_` columns come back.

2026-11-10 FULL-SCREEN HEADER AND FOOTER: NO BAND, BIGGER HEADER TEXT:
style.css v422. User: "Make the footer and the header not to have borders ...
let them be over the charts ... they must remain static and not move ...
they mustn't look like they have something holding them". On the phone's
full screen the 55% white strip behind the header and footer (2026-11-05) is
removed: its edge read as a line across the chart. The words, icons and
buttons sit straight on the chart with a stronger white halo (text-shadow on
letters, drop-shadow on icons) so they stay readable over candles and grid
lines. They were already fixed to the screen, outside the chart's pan layer;
nothing in reelLayout changed. Header text "a little bit bigger, but not out
of place": ticker 16 → 19px, timeframe 11 → 13px, full name 12.5 → 14.5px,
trend / Updated row 11 / 10 → 12.5 / 11.5px. Footer sizes unchanged (user:
"The footer is fine"); its button outlines are kept. Desktop unchanged.
app_smoke now asserts no background, no border and the 19px ticker.

2026-11-09 (later) LIVE CHECK: OVERLAY WIDTHS READ ONLY WHEN SETTLED.
tests/chart_readability_browser.cjs ("Verify released chart weights", main
only) failed "each overlay family changes width" on the #168 and #175
production releases, passing on a re-run. It clicked Thin/Medium/Thick and
read every overlay polyline's width at once, then compared by index: the
repaint could still be pending, or the Weekly/Monthly lines could land
between reads, so index i named different lines (the flaw the projection
check below it was already fixed for). It now waits for four identical reads
250 ms apart (and, after a width change, a read different from the last),
and asserts the three reads hold the same number of lines. The app is
unchanged.

2026-11-09 (later) BLUE BARS DEFAULT 2x: app.js v615. User, live on v614:
"Above average" made almost everything blue (39% of Daily bars, and on a
dense phone chart the blue drawn over black looks like more). Shown the
measured rates (2x: ~5% Daily, 3% Weekly, 2% Monthly; 1.5x: 12/10/7.5%), the
user picked "2x by default, 1.5x as the option". Above average is removed as
a choice; a stored 1 (or nothing) reads as 2.

2026-11-09 BLUE BARS ON HIGH VOLUME: app.js v614, style.css v421. User: "turning
the daily, weekly and monthly volume candles or bars blue whenever volume is
above average? But this must have switch for on and off".
- A price bar is drawn in --reel-bar-vol (blue; lighter blue on the dark
  theme) when its volume is above k x the mean of its own last 25 reported
  bars (VOLUME_LOOKBACK, the VOL SPIKE average; zero = unreported). Not the
  flat on-screen average the volume strip used: that marked most of BTC's
  last 5 years and all of GOLD's last month.
- Grid menu switch "Blue bars on high volume" on Daily/Weekly/Monthly, with
  Above average (k = 1, the user's spec, the default) or 1.5x average.
  Stored as tfOverlay.volBlue (0 off) with the other chart settings.
- Measured over every instrument's last 520 bars: above average marks ~39%
  of Daily bars (41% Weekly/Monthly); 1.5x marks ~12% Daily, 10% Weekly,
  7.5% Monthly. Shown to the user with both pictures.
- No blue on the `novol` futures (contract-switching volume) or on
  instruments without volume. The volume strip itself stays off.

2026-11-09 (latest) TREND MAs REMOVED: app.js v613, style.css v420. User:
"Remove it completely". The Trend MAs row and reelTrendBundle (v612, entry
below) are gone; 1H and Daily draw the published 50/250/500 again. app.js,
style.css and app_smoke.cjs are restored to their v610 content (only the
version strings move, so installed phones fetch them). A saved
`tfOverlay.trend` value is dropped on the next load (the loader no longer
keeps it). The overlay sets of v611 had already been removed in v612.

2026-11-09 (later still) LIVE CHECK: SHORT-CHANNEL TEST NO LONGER DRAGS ENDS
UNDER THE HEADER. "Verify the live app" failed on the #172 and #173 releases
at drawing_toolbar_checks "Short channel: end handle a can be touched"
(got ""). Reproduced locally against live R2 data: the first live chart
(SA40 1H) seeds its channel near the top of the plot, the CHANNEL ENDS step
dragged each end 40px UP, which put both ends under the chart header, so
the touch landed on the header. The ends are now dragged 40px toward the
middle of the plot. Test-only change; the app is unchanged.

2026-11-09 (later) TREND MAs 50/250/500, 200/400/600 OR 300/600/900: app.js
v612, style.css v419. The user's request was for the chart's OWN trend lines
("this feature is for the trend line MAs"), not the overlay, so the overlay
sets from v611 (entry below) are removed again and the overlay is back to
3 MA / 5 MA / 9 MA. A "Trend MAs" block under Overlay MAs sets the chart's
own three lines on 1H and Daily with one choice (user: "For daily and 1h.
Don't apply in weekly and monthly"; TREND_TFS), saved as `tfOverlay.trend`
with the overlay and the work backup. Weekly and Monthly keep 50/250/500.
- Lines only. Signals, trend labels, alerts, the ledger and the payload stay
  on the pipeline's 50/250/500; nothing in chart_feed changed.
- reelTrendBundle() swaps the bundle's ribbon at the top of reelChartSvg,
  so the ribbon, its shade and the price fit all follow it. The periods are
  rolled from the bundle's own closes at the ribbon's sample points (scaled
  by the bundle's fast period, so a normalised ribbon keeps its proportion),
  memoised per bundle in a WeakMap. A line starts once that many bars exist
  in the bundle: an MA900 covers the last ~400 Daily bars of 1,300. The forming bar carries the
  last value (its own MAs are for 50/250/500).
- v611's `trio` key was never kept by the overlay loader's whitelist; `trend`
  is added there.

2026-11-09 TWO MORE 3-LINE OVERLAY SETS: app.js v611, style.css v418.
User: "200, 400 and 600 and the second one is 300, 600 and 900 ... this
feature has to work across if i change it ... put them below the overlay
MAs". OV_SETS gains `t200` [200, 400, 600] and `t300` [300, 600, 900]. The
MA set row still reads 3 MA · 5 MA · 9 MA; a new "3 MA" row under it offers
50·250·500 · 200·400·600 · 300·600·900. A trio tap selects it (and lights
3 MA); the 3 MA button brings back the trio last chosen (`tfOverlay.trio`).
Like the other sets it is one choice for every chart timeframe and is saved
with the overlay (`sp-overlay`, work backup).
- Daily 600/900 are rolled from the Daily bundle's closes like 100/200/300
  (1,300 bars: a D900 covers the last ~400 days).
- No bundle ships W or M 600/900 (chart_feed.OVERLAY_MA_PERIODS stops at
  500, and a Weekly 900 is ~17 years, past the 13-year Daily cache). When
  the set needs one, the app loads the Weekly chart's chunk (~25 years) and
  rolls the Weekly lines from it, as it already did for Monthly from the
  Monthly chart (ovDeepMonthly generalised to ovDeepRoll; a week is labelled
  by its Friday). Monthly 600/900 (50/75 years) draw only where the Monthly
  history is that long (e.g. US500). No pipeline or data change; the Near MA
  filter still knows periods up to 500 only.

2026-11-08 (evening) SAVED VIEWS FOLLOW THE DEVICE, NOT THE WINDOW: app.js
v610. User: "the saved zoom for phone and laptop are independent... it
currently not working probably. Fix". v605 picked the phone or computer key
(NAME|TF vs NAME|TF|L) from desktopChartMedia, the WINDOW width, so a laptop
browser narrower than 1024 px read and wrote the PHONE's views, and resizing
across 1024 swapped the two sets mid-session. Reproduced on v609 in Chromium
(laptop screen 1470x956, window 900 wide: opened the phone's saved BTCUSD
frame). Now `viewOnComputer` is decided once from the SCREEN's short side
(< 600 px = phone; every iPad = computer), which no resize or rotation
changes; the same check on v610 opens the laptop's own frame, and the phone
still opens its own. Layout still follows the window. Views a narrow laptop
window saved before this are stored as the phone's and stay there.

2026-11-08 (evening) VOLUME STRIP OFF: app.js v609. User: "Let's turn it off
till I figure out a way to read it". REEL_VOLUME_ON = false: no strip is
drawn and no band is reserved (stripH 0), so the price plot gets the space
back on every timeframe. The trend strip is NOT restored (it was removed at
the user's request). All volume-strip code, the overflow cap and the `novol`
list in chart/index.json stay; set REEL_VOLUME_ON = true to bring it back.

2026-11-08 (later) NO VOLUME STRIP ON CONTRACT-SWITCHING FUTURES: app.js v608.
User, after the reason was shown: "Yes build it and deploy". chart_feed
volume_unreliable(): over the last 520 Daily bars, p90/p10 of reported
volume > 50 AND 10+ day-to-day swings of 10x either way. Measured on all 737
instruments with volume: median p90/p10 3.1; the ten metal/crop futures
126-2,848 with 15-94 swings; ZECUSDT 142 with 0 swings (real growth, kept);
everything else under 34. Live data lists exactly COCOA, COFFEE, CORN,
COTTON, GOLD, PALLADIUM, PLATINUM, SILVER, SOYBEANS, WHEAT; energy futures
(CL/BZ/NG/RB/HO, p90/p10 3-4) and copper (5) keep their strip.
- The list ships as `novol` in chart/index.json (built from the D bundles);
  the app leaves the strip empty for those names on D, W and M. Daily decides
  for all three because on 10-year Weekly bars fast-growing small caps (QUBT,
  WULF, OKLO...) trip the same rule on real growth.
- reelLoadChunk on W/M now also awaits the main index so `novol` is there.
- Self-healing: if a feed is fixed, the next hourly build drops the name.
- Tests: htf_feed_test VolumeQualityTest.

2026-11-08 (later) VOLUME OVERFLOW CAP: app.js v607. User on GOLD, live v606:
"Does not look ok... way to over". Bars may now rise at most REEL_VOL_OVER
(1) band height above the band, not to the frame top. Cause on GOLD (GC=F):
Yahoo reports the CURRENT front contract's volume, so the series swings from
~360 contracts/day (a thin delivery month; median over the last 1,400 bars)
to 120k-240k when the active month is front (every day since mid-Oct 2026).
Against the window's flat average, every recent bar was ~20x. The cap fixes
the drawing; the data itself is still not a real volume series for =F
futures (asked the user how to handle them).

2026-11-08 VOLUME STRIP REPLACES THE TREND STRIP: app.js v606, style.css v417.
User: "remove the trend line strip, then replace it with the volume at the
bottom ... daily volume, weekly volume, and monthly volume ... a dash ... in
black ... indicating the average for that instrument". reelTrendStripSvg is
gone; reelVolumeStripSvg draws in its band (reelLayout's stripY/stripH).
- One bar per price bar from the band floor; one dashed line across the band
  at the MEAN REPORTED VOLUME OF THE BARS ON SCREEN (zero = unreported, as in
  indicators._reported_volume), so it is straight, as asked, and moves with
  pan/zoom. It is NOT the 25-bar rolling average behind volume_spike_flag, so
  the two can disagree; on a 10-year Weekly the flat line mostly separates old
  low-volume years from recent ones (shown to the user, who chose it).
- Band top = REEL_VOL_CAP (3.2) x the average on every chart, so the line sits
  ~31% up with room above it ("give the volume room to breathe", then "a
  little bit of room of the average" on all of them). A bigger bar
  is not capped: it rises over the price chart (to the frame top at most), as
  the user asked, and the strip is drawn under bars/ribbon/drawings so it never
  covers a candle. Band height max(130, 14% of the viewBox height).
- Bars: --reel-bar at 80% opacity, width 45% of the bar slot (0.9-1.8 units);
  "not gray and not too black": on a 520-bar phone Daily a slot is under a
  pixel, so the tone is width x opacity and thinner/fainter reads grey.
- Daily, Weekly, Monthly only (REEL_VOL_TFS; their bundles already carry `v`).
  1H ships no volume and instruments without volume (currencies, some indices)
  leave the band empty; it stays reserved so the plot never jumps.
- reelSlice now carries `v`. The average's value sits in the price gutter.
- Today's still-open daily bar is drawn as is, so it reads short until close.

2026-11-08 SAVED VIEWS PER DEVICE: app.js v605. User: "make sure the computer
zooms do not affect the phone zooms and the other way round". A saved view
was one key per chart and timeframe (NAME|TF), synced to every device, so a
Save on the laptop replaced the phone's frame and the other way round.
- The laptop / iPad workspace (desktopChartMedia, the switch that picks that
  layout) now saves under NAME|TF|L; the phone layout keeps NAME|TF, so every
  view saved before this stays the phone's. Both still sync. New records carry
  `device: 'phone' | 'computer'`; research/read_views.py reads the suffix.
- Verified against live data: phone save SA40 Daily (403 bars from 21 May),
  laptop opened on its default view with Save off, laptop save went to
  SA40|D|L, phone reopened on its own 403-bar frame.
- The laptop starts with no saved views of its own; save once there.

2026-11-07 (evening) PHONE LINE WEIGHT EVERYWHERE, TRACKPAD GESTURES, ZOOM
OUT PAST THE DATA: app.js v604, style.css v416.
User: "this on the laptop and the tablet is not the same size line on the
phone please fix it"; "make my charts on the laptop responsive to the ...
mousepad gestures"; "compress ... all the way ... for all time frames" and
"allow me to compress further than what i am able to".
- Line weight: a viewBox unit is 0.36 CSS px on the user's iPhone 13 card
  (360 px) but 0.52 on every chart wider than REEL_PHONE_CARD_PX, so every
  line drew ~1.45x thicker on the iPad and laptop (measured live, SA40 Daily:
  MA 0.85 / 1.27 px, bars 0.52 / 0.78, grid 0.34 / 0.52). After each paint,
  reelMatchPhoneStrokes scales every visible stroke on a wide chart by 360/520,
  so the laptop now measures the phone's pixels (MA 0.88, bars 0.54, grid
  0.36, admin 0.72 at 1440 wide vs the 390-wide phone). Text, label halos,
  hit targets and the CSS-px dot spacing are untouched; phones (card and full
  screen) draw exactly as before. The desktop-only guide weights/opacities
  (`#chartFull.desktop-chart .reel-tgrid` etc.) are removed for the same reason.
- Trackpad / wheel, laptop workspace and full screen only (a phone-feed card
  keeps the wheel for scrolling): two fingers up (wheel down) compress time,
  down expand; sideways moves through history; pinch (ctrl+wheel, Safari
  gesture events) apart expands, together compresses; one axis per gesture.
  Press-and-hold then move was already the pointer pan; it now shows a grab
  cursor and stops on release (verified with a real mouse drag).
- Zoom out: reelMaxBars allows 3x the bars carried (REEL_ZOOM_OUT_PAST_DATA)
  on every timeframe; past the data the bars squeeze to the left with blank
  future after them. reelSetPan no longer has a dead zone there. The old 10m
  cap is gone with the 10m chart.
- Tests: chart_readability_browser expects Thick = 7 x 360/520 units at
  1366 wide (7 on phones); chart_refresh_test stubs the new helper.

2026-11-07 (later) DOTS: SPACING ONLY, THICKNESS BACK: app.js v603,
style.css v415. User, after #164: "I just asked for the spaces to be closed
in, and you just went and made them a little bit bigger and darker ... the
size is way too big on ours. Now you just went and made it even much more
bigger". #164 had also forced every dotted line to at least 1 CSS px thick,
solid black, and heavier still on Medium / Thick — not asked for.
- Removed: all thickness (`--dw-*`) and opacity overrides. Every dotted
  line is back to the exact thickness and colour it had before #164
  (measured, iPad 750: timeline 0.52 px, channel edge 0.73, midline 0.52,
  last-price 0.83 — the same as before #164).
- Kept: only the dot length and gap, in CSS px whatever the screen
  (`--dd-*`). The user then picked option C from four drawn side by side
  (original; 1.5 / 2.5 as TradingView; 1.2 / 2; 1 / 1.5): 1.2 / 2 on every
  dotted line, 1.6 / 2 for Medium channel edges, 2.4 / 2 for Thick channel
  edges and the 1H bold 20s (a heavy line with a short dot reads as bars).
  Square ends.
- Tests: dotted_lines_checks now asserts 1.2 / 2 AND the old thickness;
  ladder_dash_checks reads `--dd-s`; chart_readability_browser is back to
  its pre-#164 form.

2026-11-07 TRADINGVIEW-STYLE DOTS: app.js v602, style.css v414,
drawing-toolbar.js v13. User, TradingView and SwingPulse iPad screenshots
side by side: "The dots look properly close together and tiny ... mine ...
the spaces in between them is big ... Anything that's a dot, please make it
look like that" (percentage lines, channels, timelines ...).
- Measured on the screenshots (CSS px): TradingView dot 1 thick, 1.5 long,
  2.5 gap, solid black. Ours: 2 long, 5-5.5 gap, under 1 px thick (so it
  drew grey), and set in viewBox units, so the size changed with the screen
  (iPad 0.52 px per unit, phone 0.38).
- `reelLayout` returns `u` (viewBox units per CSS px); `reelDotVars` sets
  `--dw-<t>` / `--dd-<t>` on the chart svg for tiers (CSS px, thickness /
  dot / gap): x 0.75/1.5/2.5, s 1/1.5/2.5, m 1.5/2/2.5, l 2.25/2.5/3,
  b 3/3/3. Square dots (butt caps), solid.
- style.css "TradingView-style dots" (last, !important): timelines by Grid
  weight (s/m/l); dotted ladder 10% lines and channel edges by Thin / Medium
  / Thick (s/m/l; no weight saved: m); 1H bold 20s one up (m/l/b); 1H finer
  steps x (Thin) or s; channel midline s (Thick channel: m); last-price
  line s. Dashed lines (.is-dash, ladder ends, year / quarter / admin /
  month lines, zero line) are unchanged. MA ribbon dots unchanged.
- Measured after, iPad 750 and phone 390: fine dots 1 / 1.5 / 2.5 px on
  both. The toolbar's dotted icon follows.
- Tests: new `tests/dotted_lines_checks.cjs` (timeline and last-price line
  are 1 px / 1.5 / 2.5, square, solid, on the card and full screen);
  ladder_dash_checks reads the dotted pattern from `--dd-l`;
  chart_readability_browser compares the Thin ladder's VISIBLE width before
  and after the wide view (its viewBox width now changes with chart size).

2026-11-07 LADDER RESIZES AROUND ZERO: app.js v601. User: "I should be able
to take it down and take it up without it moving on the 0% level ... when I
try to make it big, it doesn't move because of the zero".
- Reproduced: a ladder with a block below 0% whose bottom line rests on price
  0 (how `ladderHoldZero` leaves it) would not grow from the 40% dot or the
  scale dot (step 5 -> 5: the bigger spacing pushed the block under zero and
  the hold refused it), and shrinking lifted it off zero (bottom 0 -> 35.9).
- Now, while the lowest line rests on zero, both dots resize around zero:
  zero stays, the dragged line follows the finger, every line (0% included)
  spreads out from zero or closes in on it. A ladder clear of zero still
  pivots on 0% until its bottom reaches zero, then on zero. Without a block
  below, 0% is the bottom line and nothing changes.
- Also seen, not changed: with the ladder on zero, the 0% and 40% dots can
  sit under the open drawing toolbar at the bottom of the screen; the scale
  dot near the price is the one to use there.
- Test: `tests/ladder_zero_scale_checks.cjs` (fails on the old code: "bigger
  works: 5 -> 5").

2026-11-07 (later) MA COLOUR READ OVER 10 BARS: app.js v600,
chart-readability.js v4. User: "the moving averages on all time frames, how
smooth can I make them? ... to avoid the small curves that are a little bit
insignificant", then "Do it". Each chart MA (MA50 / MA250 / MA500 on every
timeframe, and the slope-coloured Monthly overlay) is now red when it is
lower than 10 bars ago (`chartReadability.maFalling`, `MA_SLOPE_BARS`), not
when it is lower than the previous plotted point 3 bars back. 10 is the
engine's own trend lookback (`config.SLOPE_LOOKBACK`). The LINES are not
moved, and nothing the engine computes changes: only the colour.
Measured on the repo fixtures (11-12 instruments, 520-bar window): MA50
colour changes per chart about 16 -> 10 (NVDA Daily 25 -> 13, AAPL Daily
20 -> 10, gold 1H 13 -> 11); about half the old ones reversed within 15
bars. Cost: a genuine turn changes colour a median 3 bars later (75th pct
4). MA250 / MA500 barely change; they had 1-6 flips per chart. Smoothing
the line itself was measured and rejected: a 10-bar smoothing moves the
drawn MA50 up to 1.75% of price (95th pct, Daily) from the real one, so
price would sit on the wrong side of it on ~2% of bars and B2/S2 crosses
would be drawn where none fired.
- Test: chart_readability_test (dip inside a 10-bar rise stays the rising
  colour; a sustained fall turns red; no comparison across a gap).
2026-11-07 (later) 4H REMOVED PERMANENTLY: app.js v599, chart-preferences.js v11,
grid-geometry.js v15, trend-context.js v4, chart feed. User:
"Remove 4h permanently" (the 4H chart had come back on 2026-11-05, #152 /
#153). Reverses those two changes; do not bring 4H back unless the user asks
for it by name.
- Pipeline: `CHART_BUILDERS` has no '4H', so no `chart/4H/<chunk>.json` is
  written (old R2 chunks stay, unreferenced).
- Code deleted (user: "Even from the code"; chose "App + chart code", not the
  signal engine): `chart_feed.build_4h` / `build_4h_live` and their 4H bar
  ceilings, `tools/publish_four_hour.py`, the dev server's 4H builder and 4H
  fires, 4H in `alerts_feed`; in the app the 4H opening view, session-only
  frames and grid (`REEL_SESSION_*`, `reelSessionOnly`, `reelBarsPerDay`, the
  `M2` grid label), the 4H minute / overlay / projection entries, the 4H grid
  default, the 4H yearly-line case and the native 4H trend read. Kept: the
  one-time passes that strip saved 4H data, and the engine's `h4_` columns,
  `H4_SOURCE` (1H reads its hourly cache through it), `_resample_4h` (2H uses
  it) and backtest/ledger 4H history. `tests/four_hour_test.py` keeps its
  name (the workflows run it by name) but now checks the 1H forming bar and
  that the 4H builders are gone. The workflow's dead 4H restore step goes in a
  separate PR for review.
- App: no 4H row in `TIMEFRAMES` and no `#tfBtn4H`. A saved 4H chart choice
  opens on Daily; drawings saved on 4H stay in the store, not shown.
- Ladders: `LADDER_SUB_BY_TF = { '1H': 5 }` (4H's 5% steps gone), so new
  Daily ladders link Daily and 1H only. `ladderOn4hOnce` is deleted and
  `ladderNo4hOnce` is re-keyed (`sp-ladder-no4h-2026-11-07`) so it runs once
  more on every device and takes '4H' out of every Daily ladder, saved
  through `channelSave` for the other devices.
- Validators/tests: validate_hourly_release (no 4H chunk read; the live 4H
  button must be gone), app_smoke (no 4H button), ladder_daily_sub /
  ladder_moves / ladder_dash (1H only; no 4H in a new ladder),
  ladder_cleanup (no Daily ladder lists 4H after the passes).
  time_grid / stock_view / freshness / chart_framing checks moved from 4H to
  1H or Daily; browser_fixture and htf_feed_test no longer mock a 4H builder.

2026-11-07 (later) LADDER 0 / 100 / 200 / 300% LINES BOLDER: style.css v413.
User: "On the percentage line make 0 100 200 300 etc bolder". The block-edge
lines (`.reel-ladder-key`: 0%, 100%, every stack divider) are about 1.5-1.75x
heavier at every weight. Daily: Thin 2 -> 3.5, Medium 3.5 -> 5.5, Thick
6 -> 9, unweighted 6 -> 9. A Daily ladder on 1H / 4H: Thin 2.6 -> 4, Medium
4 -> 6, Thick 6 -> 9 (they shared one width with the bold 20s; now the ends
are heavier than the 20s, which keep 2.6 / 4 / 6). Desktop full screen
1.4px -> 2.2px. Dash, colour and labels unchanged. They no longer match the
quarter grid line's width (6), which they had copied since 2026-09-24.
- Test: ladder_dash_checks (Thin Daily ends 3.5; 1H / 4H Thin ends 4).

2026-11-07 (later) CHART MAs DOTTED AGAIN: app.js v598,
chart-readability.js v3. User, after #157 went live: "No the must not be
solid". The chart's MA ribbon is back to the exact pre-#157 rendering:
dotted, every key line 7 x `nativeScale` (Thin / Medium / Thick), the same
dash pattern and opacity. The weight-by-period widths (`nativeWidth`) went
with the solid lines. A code comment now says not to make them solid again.
Kept from #157: the green / red last-price tag and dotted line, bold round
levels, no strip caption, and the 28px full-screen footer.

2026-11-07 (later) FULL-SCREEN FOOTER ONE HEIGHT: style.css v412. User
(ETHUSD full-screen screenshot, footer circled): "Make the bottom same as
size as the one on the left daily one". On the phone's full screen, Saved |
Draw and the ‹ n/N › steps go from 36px to the timeframe pill's 28px, and the
pill is pinned at 28px so all three stay equal. Each button keeps a 36px tap
area through an invisible `::after` (inset -4px top and bottom). Desktop
(`.desktop-chart`) is unchanged.

2026-11-07 (later) CLEAN CHART, TRADINGVIEW-STYLE OPTION 1: app.js v597,
style.css v411, chart-readability.js v2. User sent a TradingView ETHUSD 1D
screenshot ("How clean is this look? Can we copy it? ... add a bit of our
touch"), saw three mock-ups and chose option 1.
- Chart MAs are SOLID (were dotted), still black rising / red falling. Weight
  rises with the period: MA50 3, MA250 4.5, MA500 6.5 viewBox units on Thin
  (the default); Medium x1.25, Thick x1.55 (`chartReadability.nativeWidth`).
  The weight order is "our touch": the lines are told apart without a legend.
  Overlay MAs from other timeframes keep their dashes, so they still read as
  overlays.
- Last-price tag and its line take the last bar's direction: green
  `--reel-last-up` #089981 when it closed at or above the bar before, red
  `--reel-last-dn` #e0262b below (were amber). The line is a 2/5 dotted 1.6
  stroke (was a 6/5 amber dash). The tag text is white; in full screen its
  halo takes the tag colour, because the white overlay halo smudged white text.
- Round price levels are bold (`majorStep` / `isMajor`: 5x a 1- or 2-step,
  2x a 2.5- or 5-step, so 90 / 100 / 110 bold between 95 / 105). Axis numbers
  are darker (#1a1a19).
- The trend-strip caption ("Uptrend since ... · lighter = below MA50") is no
  longer drawn on the plot; the strip itself stays.
- Unchanged: no horizontal price gridlines (removed on purpose 2026-09-11).
- Tests: chart_readability_test (weights rise MA50 < MA250 < MA500 and with
  Thin < Medium < Thick; bold levels), chart_readability_browser (Thick MA500
  width is `nativeWidth('anchor', 3)` instead of the dotted 7).

2026-11-07 EVERY DAILY LADDER DASHED AND THIN: app.js v596. User: "Replace
all daily chart percentages lines with dash lines"; then chose Thin for the
converted ladders and dashed for new Daily ladders too.
- `ladderDashOnce()` (flag `sp-ladder-dash-2026-11-07`, per user via `sk`),
  after `ladderThickOnce` on the first sync pull: every Daily ladder (on
  Daily and its linked 1H / 4H copies) that is not dashed turns dashed and
  Thin, saved through `channelSave` so other devices follow. Ladders drawn
  on their own on another timeframe are left alone.
- New ladders drawn on Daily open dashed and Thin (`channelAdd`). Ladders
  drawn on other charts keep the dotted / Thick default.
- Dotted stays available. Setting a ladder back to dotted stores `dashOff`,
  which `ladderDashOnce` skips, so a device that runs the pass later cannot
  re-dash it; tapping Dashed clears it.
- Tests: ladder_dash_checks (a new Daily ladder is dashed and Thin; dotted
  sets dashOff), ladder_cleanup_checks (every Daily ladder dashed and Thin
  after all passes; a dashOff ladder stays dotted; a 1H-only ladder is
  untouched).

2026-11-06 (later) DASHED LADDER OPTION: app.js v595, style.css v410,
drawing-toolbar.js v12. User: "add the dash lines as an option for the
percentage line with thin med and thick. With thin being default"; then
chose "Dashed starts Thin" and "1H / 4H follow my choice".
- The channel's dotted / dashed buttons now show on a ladder too (`d.dash`;
  the ÷10 switch stays channel-only). Dashed turns the 10% lines, the 1H bold
  20s and the 1H / 4H finer steps into dashes; the 0% / 100% ends keep their
  own longer dash and the drawing's colour.
- Tapping Dashed on a dotted ladder sets it to Thin (`strokeWeight: 1`);
  Medium / Thick work from there. Back to dotted keeps the weight. New
  ladders still open dotted and Thick (2026-11-05).
- 1H / 4H now follow Thin / Medium / Thick for every Daily ladder, in the
  same order (finer steps < 10% lines < bold 20s and ends): Thin 0.9 / 1.4 /
  2.6, Medium 1.4 / 2.2 / 4, Thick 2.2 / 3.2 / 6, so a Thick ladder looks as
  before. The old fixed widths remain only for a ladder saved without a
  weight.
- `ladderThickOnce` skips dashed ladders, so a device that has not run it yet
  cannot put a dashed Thin ladder back on Thick.
- Test: `tests/ladder_dash_checks.cjs` (from app_smoke).

2026-11-06 LADDER "MOVE %" SWITCH: app.js v594, style.css v409,
drawing-toolbar.js v11. User: "a switch on the percentage lines that measures
the equal ladders in actual percentage moves ... written in the middle of each
point 0-10 on daily all the way to over 100 and this must apply to the small
time frames".
- A ladder's lines are equal PRICE steps, so the real move per gap shrinks as
  price climbs (100 -> 110 is +10%, 200 -> 210 is +5%). New `Move %` button
  next to `%` (stored as `d.moves`, off by default): every gap between two
  Daily 10% lines, stacks above 100% and below 0% included, shows its actual
  % move in the middle of the gap at the right end of the plot, in teal with
  a white halo (`.reel-ladder-move`).
- Measured the way the ladder is numbered: up from the lower line ("+5.26%");
  on a reversed ladder (`%⇅`, 0% at the top) down from the upper line
  ("-5.00%").
- A linked Daily ladder carries the switch to 1H and 4H (`channelLinkSync`
  copies every field); there the same Daily gaps are labelled, not the finer
  2% / 5% steps. A gap starting at price 0 (no % move) and a gap thinner than
  `LADDER_MOVE_MIN` (34 units, zoomed far out) stay blank.
- Display only: alerts, storage of the lines and the sync Worker unchanged.
- Test: `tests/ladder_moves_checks.cjs` (from app_smoke): values match the
  saved anchors on D, 1H and 4H, shrink going up, sit mid-gap, run past 100%,
  and go negative when reversed.

2026-11-05 (later) 4H SPLITS EACH DAILY LADDER GAP IN TWO AGAIN: app.js v593.
User: "What would the division of 4h be since 1h is 5 per section", then
"2?" (two, every 5%, over three, every 3.33%). Square-root-of-time guide: a
4H bar moves about twice a 1H bar, so ~4% steps; 2.5 parts would miss the
10% lines, so 2 (5%) or 3 (3.33%), about equally off; 5% reads cleaner.
- `LADDER_SUB_BY_TF = { '1H': 5, '4H': 2 }`. A Daily ladder on 4H shows its
  Daily lines (big labels) plus 5, 15, 25% (small labels). The 4H steps do
  not nest in the 1H 2% steps (with five on 1H only 1 or 5 parts could);
  each timeframe shows only its own. Not bold on 4H (1H only).
- New Daily ladders link D, 1H and 4H again (`LADDER_SUB_TFS`).
- `ladderOn4hOnce()` (flag `sp-ladder-on4h-2026-11-05`), after
  `ladderNo4hOnce` on the first sync pull: every Daily ladder that shows on
  1H shows on 4H again, every copy, saved through `channelSave`. A Daily
  ladder on Daily alone is left alone.
- Alerts unchanged (sync-worker `LADDER_SUB` 5: Daily lines + 1H 2% steps);
  no 4H 5/15/25% line is a 1H step, so none alerts.
- Tests: ladder_daily_sub_checks (linked D + 1H + 4H; 4H small labels are
  the 5% steps), ladder_cleanup_checks (Daily ladders on 1H are on 4H again
  after all three passes; a Daily-only ladder stays Daily-only).

2026-11-05 4H CHART BACK, CHART ONLY: app.js v592, chart feed. User: "Bring
back the 4h chart" (the day after #145 removed 4H as a timeframe).
- Pipeline: `CHART_BUILDERS` has `'4H': 'build_4h_live'` again, so every
  publish writes `chart/4H/<chunk>.json` (chart cache applies as for 1H).
  Chart only, like Weekly/Monthly: no `sg` markers, no setup context, no
  `trend_channels.tf['4H']`, no `events_by_tf['4H']`.
- App: a `chartOnly` 4H row in `TIMEFRAMES` (prefix '' so a stale `h4_` CSV
  column is never read; the card shows the Daily main trend) and the
  `#tfBtn4H` button, shown on Charts only. A saved 4H chart choice opens on 4H
  again, and drawings saved on 4H show again.
- NOT changed: the 4H setup, workflow signals, MA clusters, filters and
  Alerts stay on 1H (#145). Daily ladders stay off 4H (`ladderNo4hOnce`); a
  ladder's 4H chip still turns it on there.
- Validators/tests: validate_hourly_release now requires the 4H chunk (no
  markers) and the live 4H button; app_smoke opens 4H and checks bars, no
  markers and no 4H relation; ladder_daily_sub_checks expects the button.

2026-11-05 FULL-SCREEN BARS MORE SEE-THROUGH: style.css v408. User: "A bit
more see through that shows the charts every[where] when I move them". The
header and footer go from 80% white with a 3px blur to 55% white with no
blur, so the chart stays sharp under them while panning; their words get a
soft white text-shadow so they stay readable over the lines.

2026-11-05 SEE-THROUGH HEADER AND FOOTER, FULL SCREEN: app.js v591,
style.css v407. User (BRENT Daily screenshot, header and footer circled):
"make these a little see through over the charts but not much that I am
unable to read. Just to give chart extra space".
- On the phone the full-screen chart now fills the screen, status bar to
  home bar; the header and footer float over it on 80% white with a 3px
  blur. Desktop keeps them in the flow (`:not(.desktop-chart)`).
- `reelLayout` measures how far the two bars overlap `#chartFullHost` and
  keeps the readable frame (py0..py1, so price fit, saved views and handles
  are unchanged), the date row (`L.dateY`) and the trend strip in the clear
  part between them. Candles, MAs, time grid, shading, the zero line, ladder
  lines and vertical lines carry on behind the bars (`gTop/gBot`,
  `clipTop/clipBot`). Cards overlap nothing and lay out as before.
- Dates and the strip note get a white halo (`.reel-svg.is-overlaid`), since
  lines now run behind them. Test: app_smoke (fills the screen, bars
  translucent, frame/dates clear), screenshot full-chart-see-through.png.

2026-11-05 DAILY PERCENTAGE LINES ON THICK: app.js v591. User: "As a
standard the daily percentage lines must always be on thick.... Apply it
across all charts where it's placed. And when I place a new one it must
always be on thick".
- A new ladder starts on Thick (`strokeWeight: 3` in `reelDefaultLadder`),
  on every timeframe. Thin / Medium still change it.
- `ladderThickOnce` (once per device, after the first sync pull, like the
  two ladder cleanups): every Daily ladder, on Daily and its linked copies,
  is set to Thick and saved, so other devices get it. Ladders drawn on their
  own on another timeframe are left alone. Tests: ladder_cleanup_checks,
  drawing_toolbar_checks.

2026-11-04 WEEKLY / MONTHLY OVERLAY: NO KINK AT THE RIGHT EDGE: app.js v590.
User (BTCUSD 1H screenshot, the Monthly MA bending up over the last day):
"The monthly 250ma has this funny bend on the one day overlap all chart have
it. Fix this".
- Cause: the overlay feed's last point is the week / month IN PROGRESS
  (`_htf_mas`, since 2026-09-28), valued as if it closed at today's price and
  dated today. Every other point sits at its period's close, so the whole
  period's MA step was drawn in the few days since the last close. Measured
  on live BTCUSD 1H: the Monthly's last segment sloped 8x its previous one
  (-1.73 vs -0.21 px/px); the Weekly lines 1.3-1.8x.
- Fix (client, no data change): that last point is drawn PRO RATA, the
  elapsed share of the period's step (4 Nov: 4/30 of November's), i.e. on
  the straight line to where the value belongs at the period's close. After:
  -0.23 vs -0.21 (Monthly), Weekly 1.0-1.3x. A closed last point (today is
  the period end) is drawn as it is. The projection starts from that same
  point and reaches the in-progress value at the period's close.
- The Daily overlay is not affected (its bundle ships closed days only).

2026-11-04 MONTHLY OVERLAY ALL ORANGE: app.js v589, style.css v406. User:
"The monthly make all orange". The Monthly MA overlay (on Daily, 1H and
Weekly) takes one colour, `--reel-ov-m` #ea580c, both directions, like the
Daily (blue) and Weekly (purple); it kept the slope colours (black up / red
down) until now. Its projection lines follow. The Monthly chart's own MA50
keeps black/red by slope. Note: Weekly was orange until 2026-10-28 and moved
to purple because orange read too close to the falling red; this orange is
darker (orange-600) and the overlay lines are dashed and thicker than the
native red ones.

2026-11-04 DAILY OVERLAY DRAWN LIKE THE WEEKLY, STILL BLUE: app.js v588.
User: "Make the daily over lay the same as the weekly but still blue". The
Daily MA overlay (on 1H) now uses the Weekly overlay's width (`wW`: 6 / 10 /
12.9 at Thin / Medium / Thick, was 2.5 / 4.2 / 7.1), its dash in proportion
to that width (`2.4w 1.1w`, was a fixed 14/9 or 18/10), the last closed value
carried flat to the newest bar (`hold`, was stopping at the last daily
close), and the Weekly projection width (10 x, was 4.2 x). Colour unchanged
(`--reel-ov-d`, blue); the Weekly stays purple. Tests: chart_readability
(each overlay family still widens with its weight), app_smoke.

2026-11-04 DAILY: SPLIT EACH TERM INTO 4: app.js v587, chart-preferences.js
v10, grid-geometry.js v14, sync Worker. User: "Just like we have a split for
a quarter by 3. Create one for daily by 4", then (asked what to split) "Each
term into 4".
- A switch in the Grid menu under the Term (T) grid, Daily only: three
  light, unlabelled lines in each four-year term, one on each year that is
  not a term year (2026, 2027, 2028 in the 2025 term). Outside the shading,
  like the quarter thirds; the term lines and their bold administration
  lines are unchanged.
- Stored as `fourths: true` on the grid row, per market, beside `thirds`;
  `chartPreferences.fourths` / `setFourths` (one `setSplit` behind both
  switches); both flags survive a division change. The sync Worker's
  saved-work-store keeps it (only `true`).
- Tests: time_grid_test (three lines a term on its years, no label or
  shading, off under Y, saved, Daily only, flag cleaning), saved_work_test.

2026-11-04 PHONE ALERTS BACK ON: sync Worker. User: "Turn phone alerts back
on". `wrangler.toml` `PUSH_PAUSED = "0"`: `/push/notify` checks the ladder
lines again (Daily 10% lines and the 1H 2% steps) and sends failed-run
pushes. The alert state was left untouched while paused, so the first run
compares with the last price checked BEFORE the pause: lines crossed during
the pause (about 13:15-14:00 UTC) can alert once then, capped at
MAX_PER_RUN (12) per user.

2026-11-04 4H REMOVED AS A TIMEFRAME; ITS SIGNALS MOVE TO 1H: app.js v586,
trend-context.js v3, chart feed. User: "Remove 4h as a time frame and take
all it's signals to 1h" (after the plan: Daily main trend, 1H setup + entry).
- Charts: no 4H button (`TIMEFRAMES`, index.html); a saved 4H choice opens on
  Daily. Drawings saved on 4H stay in the store, not shown.
- Pipeline (`chart_feed`): no 4H chart is built (`CHART_BUILDERS`); its chunks
  and `trend_channels.tf['4H']` are no longer written (old R2 chunks are left
  orphaned). `attach_setup_context` runs on the 1H bundle (1-hour bars):
  `setup` (levels, ATR, D50 crossings, interactions), `swingDirection`,
  `minorOpportunity`; `entries` = the same 1H interactions.
  `frame_context` runs the workflow signal engine on 1H (B1-S4, MA500 rule
  4H used); `workflow_context` / `workflow_alerts` are Daily + 1H, and 1H
  entries follow the 1H direction. `events_by_tf['1H'].s` is the latest
  workflow B1/S1 on the last two dates (was 4H's). The 1H chart's own `sg`
  markers (h1 fires) are unchanged.
- App: `SPTrendContext.context` returns `h1` / `h1Relation` only (no h4);
  1H's native direction includes `swingDirection`; clusters read the 1H
  setup. Everywhere "4H" was the setup it is 1H: Watchlist rows and Trend
  view, Signals "Minor 1H swings" and "1H B1 / S1 · 2 sessions", MA cluster
  labels, Market counts, Alerts (chips Daily / 1H setups, relation "1H",
  setup and level cards on 1H, entry cards follow the 1H direction).
  `SIGNAL_TFS = {1H, D}`; `workflowRowValues` writes the 1H workflow read to
  the `h1_` columns (as it did `h4_`). A saved Alerts 4H chip opens on 1H.
- NOT changed (step 2, its own PR when wanted): `main.py` still computes the
  `h4_` CSV columns and 4H ledger fires; `.github/workflows` still lists
  `publish_four_hour.py` / `four_hour_test.py` (workflow edits go to the user
  for review); the dev server keeps its 4H builder.
- Measured cost: frame_context on a 24h market's 1H history ~0.46 s vs 0.19 s
  on its 4H; equities less; unchanged markets come from the chart cache.
- Validators: validate_workflow_release (Daily/1H, no 4H context),
  validate_hourly_release (no 4H trend read, events or button live).
- Tests: trend_context_feed_test, workflow_setup_test, trend_context_test,
  ma_clusters_test, app_smoke (full-screen checks on 1H, Alerts without 4H;
  the 4H yearly-line check dropped: the fixture's 1H is under a year, and
  time_grid_test covers 1H years), saved_work_checks/browser, desktop_workspace,
  chart_framing_checks, ladder checks.

2026-11-04 1H SPLITS EACH DAILY LADDER GAP IN FIVE AGAIN: app.js v585, sync
Worker. User: "Bring back the old division of dividing daily ladder by 5 and
not 4". `LADDER_SUB_BY_TF = { '1H': 5 }`: small labels every 2% (2, 4, 6, 8,
12 ...) between the Daily 10% lines, as before #140. Alerts (still paused)
follow: `ladder-alerts.js` LADDER_SUB 5, 51 lines a block, every 2%. Tests:
ladder_daily_sub_checks (2% steps), ladder_alerts_test.

2026-11-04 DAILY LADDERS ON DAILY AND 1H ONLY (4H REMOVED): app.js v584.
User, after seeing a 12.5% version (never deployed): "Take it back to when it
was 1h and daily only with10 division and remove 4h". Ten divisions stay
(every 10%), 1H keeps its four parts (every 2.5%).
- `LADDER_SUB_BY_TF = { '1H': 4 }` (4H's two parts, every 5%, are gone), so
  a ladder drawn on Daily is linked to D and 1H only.
- `ladderNo4hOnce()` (flag `sp-ladder-no4h-2026-11-04`, per user), after the
  first sync pull of the visit, next to `ladderCleanupOnce`: takes '4H' out
  of every Daily ladder's `tfs` on every copy and saves through
  `channelSave`, so other devices follow. Ladders drawn on 4H itself are
  untouched; a Daily ladder's 4H chip still turns it back on there.
- `ladderCleanupOnce` (2026-11-03) keeps its own 1H/4H list for what it
  deletes, so a device that never ran it behaves as before.
- Alerts (paused since PR #142) unchanged: Daily 10% lines + 1H 2.5% steps.
- Tests: ladder_daily_sub_checks (linked D + 1H, nothing on 4H),
  ladder_cleanup_checks (no Daily ladder keeps 4H after both cleanups).

2026-11-04 PHONE ALERTS PAUSED: sync Worker. User: "Switch off all phone
alerts till we get this right" (while the ladder steps are reworked, 12.5%
Daily under discussion). `wrangler.toml` `[vars] PUSH_PAUSED = "1"`:
`/push/notify` answers `{paused: true}` after the secret check and does
nothing else, so no ladder line alert and no failed-run push reaches any
phone. Subscriptions, the ladders' bell settings and the alert state are
untouched. To resume: `PUSH_PAUSED = "0"` (or remove it) and redeploy; the
first run after that only alerts on lines crossed since the previous run.
Test: auth_test.mjs (paused notify still needs the secret, sends nothing).

2026-11-04 CHARTS FOLLOW THE WATCHLIST; CHART CARD MADE BIGGER: app.js
v583, style.css v405. User: remove the Charts drop-downs and lists, move the
ones the Watchlist lacks to it, keep only the instrument name, full name and
up/down on the chart card so the chart gets the room, make Charts work "hand
in hand" with the Watchlist (back to the sector or list you were in), an
option to reset to all instruments, and a count next to every list.
- Charts header is ONE row: the search (with its "N charts" count) and, when
  a set is in view, a bar naming it with its count and "Show all". The
  Show/Class/Sector/Trend/MA row, its view dropdown, Sort and reset are gone
  (`#reelMenus` too). `reel` keeps only gp/cls/trend (Market taps), search
  and the set.
- Moved to the Watchlist (only what it did not have): Class groups US100,
  US500, Banks, Energy, Tech, Semis, AI (`wlUi.grp`, a `matchesSearch` word as
  `reel.cat` was) after the classes; a Signals view (`wlUi.scope`: Everything,
  My Buy/Sell markers, Fired today, open signal, buys, sells, minor 4H, 4H
  B1/S1, 1H touched/crossed a Daily MA); the Clusters view is now MA:
  Clusters + Width, Order (`wlUi.stack`), Near MA + Within (`wlUi.near`,
  `wlUi.nearWithin`); Sort gains Signals first and Newest signal. All of them
  are list filters (off when another list opens). One pipeline,
  `wlApplyFilters`; Near MA and the intraday scopes wait for the chart index
  ("Loading…"). Ranked filters (markers newest, intraday newest, nearest MA)
  keep their order under By group.
- Counts: every chip in the row says how many the list in view would show
  with it picked (other filters as they are); All markets has its total; the
  line under the row starts "N instruments".
- Follow: the reel shows the Watchlist's view (`wlShownSet`, kind 'wl') when
  that view has changed since the reel last took it (`wlViewSig` vs
  `reelWlSig`): on opening a chart from it, or on tapping Charts in the tab
  bar. A set opened on purpose (Active sector, Market list, charts like X)
  holds until the Watchlist changes; a lone chart (alert, details) does not.
  "Show all" = every instrument, signals first, until the Watchlist changes.
  Charts never changes the Watchlist, and coming back from Charts scrolls the
  list to the chart last on screen (`reelLastSeen`).
- Search on Charts finds inside the set; with no hit there it searches every
  instrument (`reel.searchAll`, set bar hidden meanwhile).
- Card header: line 1 ticker + full name, line 2 `Main ▲ Up` (`reelTrendMini`)
  and the day's move (or the Watchlist's longer move period) with the chart
  buttons. Removed from the card: group, trend detail sentence, MA cluster
  badge, signal badge, "% alike", Near-MA badge and the bar/data time line.
  Full screen keeps all of it. On a 390x844 phone the plot went from ~330 to
  ~510 px tall.
- Desktop/iPad side panel: the set bar sits under the search.
- Tests: charts_row_checks.cjs rewritten for the above; app_smoke.cjs class
  chips with counts and groups, Active bar text, no bar-time line on cards.

2026-11-04 1H SPLITS EACH DAILY LADDER GAP IN FOUR: app.js v582, sync
Worker. User: the 1H steps (five per Daily gap, every 2%) look "too tight"
after drawing the Daily ladder; asked for four. `LADDER_SUB_BY_TF['1H']`
5 → 4: a Daily ladder on 1H now shows small labels at 2.5, 5, 7.5% (then
12.5, 15, 17.5…) between its Daily 10% lines. Daily (10% lines) and 4H (two
parts, every 5%) are unchanged.
- The steps now nest: every Daily line is a 4H line and every 4H line is a
  1H line (with five, the 4H 5/15/25% fell between the 1H 2% steps).
- Counting on 1H: two Daily gaps are 8 steps (0→20%, the bold lines), so
  10 steps end at Daily 25%, not on a Daily line. Discussed with the user
  before the change.
- Alerts follow: `sync-worker/src/ladder-alerts.js` `LADDER_SUB` 5 → 4, so
  the bell tests every 2.5% (41 lines a block, was 51) and never alerts on
  a 2/4/6% line the chart no longer draws. A 6-hour repeat key on an old 2%
  line simply expires.
- Tests: ladder_alerts_test.mjs (2.5% levels and crossings),
  ladder_daily_sub_checks.cjs (1H small labels on the 2.5% steps, at least
  one ".5%"; 4H still only the 5% ones).

2026-11-04 CIRCLE AND TOKENIZATION STOCKS: Instruments.txt 815 → 821. User:
"Add circle in the instrument list and other new add to xm tech and
tokenization related to the instrument list". New section after #821, group
`Blockchain` (so they sit with COIN/HOOD under the Crypto class and the
Blockchain filter; no app code change): #822 CIRCLE (CRCL), #823 GALAXY
(GLXY), #824 BULLISH (BLSH), #825 GEMINI (GEMI), #826 FIGURE (FIGR),
#827 ETORO (ETOR). XM's own list could not be read from the session (xm.com
outside the network allowlist), so the five besides Circle are the US-listed
stablecoin/tokenization names, NOT confirmed as XM symbols. All listed
2025 (May-Sep), so ~290-380 daily bars: MA50 and MA250 draw, MA500 does not
exist yet and B4/S4 cannot fire until it does (same as CEREBRAS). Industry
labels are placeholders; the weekly yahoo-industries job overwrites them.

2026-11-03 (late night) ONE-TIME LADDER CLEANUP: app.js v581. User: "I need
the old percentage that stood alone and not the 1h and the 4h divisions that
go together with the daily chart to be removed. The new ones remain", and
"Daily percentage lines must have 4 and 1 active, obviously with an option
to deactivate still available".
- `ladderCleanupOnce()`, once per device (flag
  `sp-ladder-cleanup-2026-11-03`, per user via `sk`), after the first sync
  pull of the visit (skipped if that pull fails, so an out-of-date copy is
  never stamped as the newer edit):
  - deletes every ladder on 1H/4H that is not a Daily ladder
    (`!ladderIsDaily`): drawn there alone, or linked 1H+4H only;
  - links every never-linked Daily ladder and shows it on D, 1H and 4H;
    a linked Daily ladder keeps its chips (a 1H/4H the user switched off
    stays off);
  - saves through `channelSave`, so the deletions sync to other devices as
    the newest edit of those charts.
- New ladders drawn on 1H/4H after this are left alone (it runs once), and
  new Daily ladders already open on D + 1H + 4H.
- Startup: `syncCatchUpDrawings` still starts alongside the pull; only the
  cleanup waits for it.
- Test: `tests/ladder_cleanup_checks.cjs` (run from app_smoke, own browser
  context with old drawings seeded).

2026-11-03 (night) LADDER SCALE DOT NEAR THE PRICE: app.js v580. User,
with USDX trading near its ladder's 200% line: "how can we move the
adjustable points ... only affecting the rest and not zero ... adjusting
from 0 it's a problem as candles look small" (to reach the 0% and 40% dots
they had to zoom far out).
- A third round dot (`data-h="ls:<k>"`, k = stored steps from 0%) on the
  ladder line nearest the last close, shown when that line is below 0% or at
  60% and up (the 40% dot already serves the lines near it). Dragging it
  sets the step so that line lands under the finger; 0% stays
  (`ladderHoldZero` treats it like the 40% dot). It refuses a drag through
  0% (the spacing would flip).
- `ladderScaleDrag` pins the dot to its line for the whole drag; without it
  the dot hopped to whichever line was now nearest the price. Cleared on
  release.
- Far from 0% it is also a fine control: the 200% line moved one point
  moves the 40% line a fifth of a point.
- Test: `tests/ladder_scale_dot_checks.cjs` (run from app_smoke): the dot
  shows, keeps its line mid-drag, 0% does not move, spacing widens, and the
  dragged line ends under the finger (within 2%).

2026-11-03 (latest) 4H SPLITS EACH DAILY LADDER GAP IN TWO: app.js v579.
User: on 4H, how should the Daily 0-10% sections be divided, "a little bit
bigger" than 1H's five; agreed on two after weighing 2.5 (a 4% step misses
the 10% lines; 2.5% is nearly 1H's 2%).
- `LADDER_SUB_BY_TF = { '1H': 5, '4H': 2 }` replaces `LADDER_SUB = 5`. A
  Daily ladder on 4H now shows its Daily lines (big labels) plus 5, 15, 25%
  (small labels); the 1H 2% steps no longer show on 4H, and 4H steps never
  show on 1H. Daily unchanged. Rough reasoning: typical move grows with the
  square root of time, so 24 one-hour bars a day ~ five parts, six 4-hour
  bars ~ two to 2.5.
- Alerts are unchanged: they still test every 2% (Daily lines + 1H steps),
  so a 4H 5/15/25% step alerts only where it is also a 1H step (never).
- Test: `ladder_daily_sub_checks.cjs` expects 5% small labels on 4H and none
  of the 2% ones, and now measures only the Daily ladder's own lines
  (`.reel-ladder-daily`): with wider 4H steps the sub-lines show before any
  zoom, and another test's thinner ladder on the same chart was being
  compared too.

2026-11-03 (later) LADDER LINE ALERTS ON THE PHONE: app.js v578,
drawing-toolbar.js v10, sw.js, sync Worker, chart_feed quotes. User: "I need
an option to set alerts on the percentage lines daily and hourly", then
chose phone notifications, on the Daily lines AND the 1H steps.
- **Switch**: a ladder's toolbar has a 🔔 Alert press/unpress button
  (`draw-alert`, stored `d.alert`, synced like any drawing). Turning it on
  also subscribes this phone to push if it is not yet (a note if that fails:
  sign in and allow notifications, on iPhone from the home-screen app).
- **Check**: CI already POSTs `/push/notify` after every data run. The Worker
  now reads quotes.json and each allowed user's blob, and for every ladder
  with `alert` (a linked copy once) tests its lines every 2% (Daily 10% lines
  + the 1H 2% steps, stacks included, none below 0) against the range since
  the previous run: [min(l, prev p, p), max(h, prev p, p)]. A market whose
  quote time did not change is skipped. The same line does not alert again
  for 6 hours; at most 12 alerts per user per run. State in KV
  `alerts:state` (one write per run), alerts in `inbox:<user>` (last 30).
  Pure logic in `sync-worker/src/ladder-alerts.js`.
- **Delivery**: an empty push to the OWNER's phones only. The service worker
  asks `/push/inbox?endpoint=` (the subscription endpoint is the credential)
  and shows the alerts from the last 20 minutes: "GOLD · 1H 22%", "Up to
  3,897, through your 1H 22% line at 3,896"; up to 4, the last saying
  "+N more". Tapping opens that chart on 1H or Daily (`OPEN_CHART` /
  `?chart=`). Every device of the owner gets them (nothing is cleared).
- **Behaviour change**: /push/notify used to push EVERY phone after EVERY
  run ("SwingPulse updated"). Now a phone hears only its owner's alerts, or
  a FAILED run (status.json `failed`), which still reaches everyone.
- **quotes.json** gains `h` / `l`: high and low of the finished 5m bars in
  the `QUOTE_RANGE_MIN` (70) minutes up to `p`, so a wick through a line
  between runs counts. Absent on a daily price.
- Known limit: alerts compare against the quote feed (`p`), which for
  futures-redirected indices (US100 etc.) is the futures contract; a ladder
  drawn on the cash Daily chart can be a basis away.
- Tests: sync-worker/test/ladder_alerts_test.mjs (run from
  saved_work_test.mjs, so CI runs it without a workflow change): levels,
  crossings, repeat guard, stale quotes, owner-only push, inbox for all of
  the owner's devices, failed-run fan-out. htf_feed_test.py QuoteRangeTests.
  ladder_daily_sub_checks.cjs: the bell toggles and is stored.

2026-11-03 (later) DAILY LADDER ON 1H/4H: DARKER FINER LINES: style.css v404.
User (US100 1H screenshot): "The lines too light". Cause: the line-weight
levels draw ladder lines 0.9 / 1.7 / 2.6 units wide, and under ~2.4 units
(1 CSS px on a phone) a line antialiases to grey whatever its colour (the
default level, 1, is 0.9). A Daily ladder on 1H/4H now gets FIXED widths
(`.reel-ladder-daily` on its main lines, selectors that outrank the weight
rules): finer steps 2.2 (opacity .9, was 1.4 @ .45) < Daily 10% lines 3.2 <
bold 20s and the 0%/100% ends 6. Daily itself still follows the drawing's
weight. Labels unchanged. app.js v577. Test: ladder_daily_sub_checks.cjs
(opacity >= .8, finer lines thinner than the Daily lines, bold thicker).

2026-11-03 (later) 1H: A DAILY LADDER'S 20/40/60/80% LINES ARE BOLD:
app.js v576, style.css v403. User: "On the 1h make 20, 40, 60 etc bold line
only on 1h… that is a nice touch". On 1H only (not 4H, not Daily), a Daily
ladder's lines on the 20% steps get `.reel-ladder-bold`: about twice the
ladder's own width at every line-weight level (own `!important` rules, since
the weight setting overrides plain ladder widths), black, dashed like the
other ladder lines so they do not read as the 0%/100% ends. Each main line
now carries `data-pct`. Test: ladder_daily_sub_checks.cjs (1H: bold exactly
on the 20% steps and thicker; 4H and Daily: none). The paused "black small
labels / bolder Daily" branch (feat/ladder-sub-contrast) is not in this.

2026-11-03 (later) DAILY LADDERS SUBDIVIDED ON 1H / 4H: app.js v575,
style.css v402. The user showed how they had built it by hand on PALLADIUM
(a Daily ladder, then on 1H a second ladder from Daily 20% to 40% splitting
each Daily gap into five, Daily labels still on top) and asked: "build it and
add the small labels for the small division but when i am on the 1h i should
be able to tell which are the daily one and which are the 1h from the labels".
- A ladder that shows on Daily (`ladderIsDaily`: linked, `tfs` includes D) is
  a Daily ladder. On 1H and 4H (`LADDER_SUB_TFS`) it keeps its Daily lines
  and their big black labels ("20%"; a "D " prefix was tried and dropped the
  same day: "the labels doesn't need to say D"), and each Daily gap gets
  `LADDER_SUB` = 5 parts: `.reel-ladder-sub` lines (finer, lighter) with
  `.reel-ladder-sublbl` labels ("22%", small grey). Drawing only: no tap
  target, glow or price alert on the sub-lines.
- Sub-lines are hidden when closer than `LADDER_SUB_LINE_MIN` (14 viewBox
  units) and their labels when closer than `LADDER_SUB_LBL_MIN` (30), so a
  zoomed-out chart is not a grey smear. The % button hides both label sets.
- A ladder drawn on Daily is now linked to D, 1H and 4H at creation
  (channelAdd); the timeframe chips still turn any of them off.
- Test: ladder_daily_sub_checks.cjs (from app_smoke): drawn on Daily it is
  linked to D/1H/4H, no sub-lines on Daily, on 1H and 4H the big labels are
  the Daily 10% lines, sub-lines present, small grey labels on the 2% steps,
  smaller and a different colour from the Daily ones. Fails on v574.
The user's hand-drawn 1H ladder on PALLADIUM now doubles the sub-lines; they
can delete it.

2026-11-03 (later) LADDER BACK TO 10 DIVISIONS EVERYWHERE: app.js v574.
User: "now i feel like the 10 divisions was better than the 8. Take
everything back to 10". `LADDER_DIVISIONS = 10` on every timeframe (v572 did
8 on 1H/4H, v573 on all). Resize dot back on the 40% line. Saved ladders
never moved through any of this: the block's 0% and 100% prices are stored.
`ladderLines` / `ladderDivs` stay, so another count is one edit.

2026-11-03 (later) LADDER: 8 DIVISIONS ON EVERY TIMEFRAME: app.js v573.
User: "Make all time frames 8 divisions instead of 10" (an hour after 1H/4H
only, v572). `LADDER_DIVISIONS = 8` for every timeframe: nine lines, 0, 12.5
... 100%; the resize dot sits on 37.5% everywhere. Storage is unchanged, so
ladders saved under ten divisions keep their 0% and 100% prices. Checked on
1H, 4H, D, W and M; drawing_toolbar_checks.cjs expects 9 lines everywhere.

2026-11-03 (later) LADDER: 8 DIVISIONS ON 1H AND 4H: app.js v572. User:
"make the percentage lines for the 1 hour to be 8 and not 10. Only for the
1h and 4h". On 1H and 4H a ladder block is cut into 8 (lines at 0, 12.5, 25
... 100%, nine lines); Daily, Weekly and Monthly keep 10 (eleven lines).
The block keeps its 0% and 100% prices, so one ladder reads the same range
on every timeframe. Storage is unchanged (p1 = 0%, p4 = 30% of the 10-step
block), as are stacks and the zero hold, which work in block edges.
`ladderLines(d, tf)` is the one place that lists a ladder's lines (drawing
and price alerts both use it; `ladderPct` is gone). The resize dot moves to
the 37.5% line on 1H/4H (`ladderDotSteps`: 3.75 stored steps; 40% = 4 on
ten divisions); the move handle stays on 50%. Tests:
drawing_toolbar_checks.cjs (9 lines and 0-12.5-...-100% labels on 1H/4H,
11 elsewhere; dot on its line). Checked by hand on 1H, 4H, D and W.

2026-11-03 (later) A SAVED VIEW NO LONGER "OPENS UP" WHEN MOVED: app.js
v571. User (GOLD 1H, then Daily, with screenshots): the saved view opened
right, but moving it left/right or up/down widened it to about the 1H
opening frame (previous + current quarter) while the price scale stayed as
saved. Reproduced on live data: full screen on a chart, save, a background
data refresh (every 30 min / on foregrounding), then a drag: 315 -> 399 bars
on 1H, 634 -> 802 on Daily.
- **Cause.** The refresh rebuilds the reel and re-observes every card, so
  `reel.backIo` (v568) ran reelBackToSaved for the chart open in full screen
  and cleared its reel.pan / tzoom / lockY without repainting full screen.
  The next touch-down wrote a provisional price lock, which blocks the
  saved-view seed, and the drag continued from the DEFAULT window.
- **Fix 1 (the guard).** `reelSyncGestureState` at every touch-down: when
  reel.tzoom / reel.pan are missing, restore the window and offset the chart
  was DRAWN with (`ctx.win` / `ctx.pan`, stored at paint). A gesture always
  starts from what is on screen, whatever reset ran in between. Alone it
  fixes the repro.
- **Fix 2.** `reel.backIo` never resets the chart open in full screen
  (`chartFullName`).
Test: chart_framing_checks.cjs (full screen, time zoom, save, 31-minute
clock jump, drag: window width unchanged). Fails on v570, passes on v571.

2026-11-03 (later) PROJECTION WEIGHT CHECK NO LONGER RANDOMLY RED: test
only (chart_readability_browser.cjs). "Verify released chart weights"
failed once on the #126 deploy at `projection[0]<projection[1]<projection[2]`
and passed on the re-run. The check read only the FIRST projection polyline
at each weight, and which line is first depends on which overlay families
are drawn at that instant: monthly (MA colours, 1.6x, thickest), weekly,
daily. A read with the monthly or weekly line missing compared a different
line, so the three numbers could go down. Now it waits until the set of
lines stops changing, keys widths by family (stroke), and asserts every
family present at all three weights grows. Simulated the race (monthly and
weekly lines removed at the second read): old check fails with the CI
error, new one passes; also passes normally on live data and the fixture.

2026-11-03 (later) LADDER GLOW STAYS ON, HALF AS THICK: app.js v570,
style.css v401. User: "The glow for the percentage lines must stay if turned
on and reduce the thickness by 1/2". The glow showed only while the ladder
was SELECTED in Draw mode (`has-glow` was gated on `sel`), and it was the
40-wide tap line (`.reel-ch-hit`) turned visible. Now each drawn % line gets
its own `.reel-ladder-glow` band under it, 20 wide (half), shown whenever
`d.glow` is on, selected or not, on the card and full screen. The tap lines
are transparent again for every drawing, so the tap target is unchanged.
Colour still from `--reel-glow` (`d.glowColor`, blue when unset). Tests:
drawing_toolbar_checks.cjs (glow width is half the tap line's, tap line stays
invisible, glow stays after the ladder is deselected, then reselected by a
tap); the glow checks now read `.reel-ladder-glow`. Passes on the fixture and
on live data; fails on v569.

2026-11-03 (later) SHORT CHANNEL: MOVE HANDLE NO LONGER COVERS THE ENDS;
LIVE TOOLBAR CHECK FIXED: app.js v569. Found when "Verify the live app"
failed on the v568 deploy (it failed the same way on v567: not that change).
- **App bug.** When a channel's two ends sat close together on screen, the
  move handle went halfway between them, on top of both, and took the touch
  meant for an end (live ALAB 4H: ends 76 units apart, grab radius 42). It
  only stepped aside when the channel was too NARROW (`tight`); it now also
  steps aside when it is within 90 of an end handle (`nearEnd`).
- **Test bug** (drawing_toolbar_checks.cjs). After "a block added below"
  the ladder's move handle (50% line) can sit above the price scale and is,
  correctly, not drawn (ALAB 4H: ~708 under a 519 top), so the next drag
  read a null box. The test now widens the price window with the axis grip
  until the handle is on screen, then turns "0" back on (a manual price zoom
  replaces the zero window) before the "0 again" check.
- New check: a SHORT channel (end b dragged next to end a) must have each
  end on top where it is drawn. Fails on v568 ("got m"), passes on v569.
Verified against live R2 data locally (app_smoke.cjs SMOKE_LIVE=1) and on
the fixture.

2026-11-03 COMING BACK TO A CHART SHOWS ITS SAVED VIEW: app.js v568. User:
"Why is it that the chart never stay on the saved view?", then "Yes fix it".
A saved view was applied only the FIRST time a chart opened in a session
(reelViewSeedTime skips any chart with pan / zoom / price lock in memory).
One drag or zoom and that in-memory position won until the app restarted,
which on an installed phone app is days. Reproduced in the browser: drag a
saved Daily chart, leave Charts and come back → still where it was dragged;
full screen the same; only a reload restored it. New candles did NOT move a
saved view (checked on 1H and Daily), so that was not the cause.
Now `reelBackToSaved(name)` drops the reader's in-session moves for a chart
WITH a saved view whenever they come back to it, and the next paint seeds
the saved view again: returning to the Charts tab (`reelAllBackToSaved` in
doTabSwitch), a card scrolled fully off screen (`reel.backIo`, no margin,
repainted while out of sight), full screen opening and closing. Moves still
hold while you stay on the chart. Charts without a saved view are unchanged.
Not changed: views stay per timeframe, and tapping Saved still forgets one.
Test: chart_framing_checks.cjs (drag a saved Daily chart, then tab away and
back, open full screen, close: each shows the saved first candle). It fails
on v567 at "back on Charts". The scroll-off path is not browser-tested: the
fixture has one instrument, so there is no second card to scroll to.

2026-11-02 QUARTER THIRDS SWITCH ON THE Q TIME GRID: app.js v567,
chart-preferences.js v9, grid-geometry.js v13, sync Worker. User: "just a
switch to turn on and off in the quarter time grid" (shown with screenshots
of a GOLD 1H Q chart with lines at the quarter's thirds). Grid menu → under
the Time grid row, only while Q is selected: "Split each quarter into 3".
On, each quarter gets two light unlabelled `reel-tgrid` lines at exactly 1/3
and 2/3 of the quarter on the same equal-year geometry (Q4 → ~1 Nov, ~1 Dec).
Nothing else changes: quarter lines, labels, bold year lines and the
alternating shading are identical (the thirds are `fixedOnly`, which the
shading skips). Saved as `thirds: true` on the market/timeframe grid row, so
it is per market and per timeframe like the division, survives switching to
M/H/Y and back, and syncs (the Worker's `grids()` now keeps the flag; it used
to drop unknown fields). Not drawn on a session-only 4H chart, which shows
half-years for Q (REEL_SESSION_GRID); the switch says so on 4H. The M grid
draws the same line positions with month shading and month labels; this
keeps Q's look.
2026-11-02 2H REMOVED AGAIN (same day): app.js v566, grid-geometry.js v12.
User: "remove 2h". Everything the morning's "2H CHART BACK, 4H KEPT" entry
(#119) added is taken out: the 2H button, its TIMEFRAMES row and
REEL_FRAME_VIEW entry, its yearly bold lines, `build_2h` in CHART_BUILDERS and
the 2H browser/unit tests. Kept from #119: the last-price line takes no
touches (`pointer-events="none"`), so a channel handle on the current price
stays grabbable. `build_2h` stays for research; the chart/2H R2 chunks are
orphaned as after the 2026-10-26 removal; a saved 2H chart choice opens on
Daily. 4H is unchanged.
2026-11-02 CASH INDICES READ "OPENS 10:00", NOT "NO RECENT QUOTE":
freshness.js v6. User, at 09:38 SAST: "The eu session is open and prices for
these not updating?" It was not open: since Europe's clocks went back on 25
Oct, the 09:00 CET / 08:00 GMT opens are 10:00 SAST. The Watchlist prices these
from the cash index, which prints only in regular hours, and `session()` knew
no index hours, so every one went red "No recent quote" an hour after the
close and stayed red all night. `INDEX_SESSIONS` now holds regular hours for
the 17 cash-priced indices (EU, SW20, UK100, SOX, CAN60, HK incl. its lunch
break, CHINA50's 2822.HK, NQTW, SG30SGD, AUS200, SA40). Outside them the tag is
grey "Opens 10:00" / "Opens Mon 10:00", in the device's time, DST-corrected
across a clock change; the tooltip says holidays are not known. Keyed by
ticker, not class (SOX is in the US100 group, class Equity). Futures-priced
indices (US500, US100, US30, RUSSELL, NI225) are deliberately absent: their
quote keeps printing out of cash hours. Why not futures for the rest: PR #120
(closed) listed every future Yahoo's lookup/search returns, 2,119 of them, and
found none for Eurex, ICE Europe, Euronext, HKFE, OSE or ASX; the SGX ones
trade 5-9 hours. Tests: freshness_test.cjs.

2026-11-02 2H CHART BACK, 4H KEPT: chart_feed.py + app.js v565,
grid-geometry.js v11. User: "Since the 4h is not used replace with 2h", then,
told that 4H also feeds the Watchlist's 4H aligned/minor tag, the relation
filter, MA clusters and the minor-opportunity alerts (the Daily → 4H → 1H
workflow, `daily500-4h-v1`): "Add 2h keep 4". Chart only, as on 2026-10-25:
no signals, markers, alerts, trend channels or setup context; header and
filters read the Daily row, as on Weekly/Monthly. 4H is unchanged.
- Data: `build_2h` is back in `CHART_BUILDERS` (chart/2H/<chunk>.json, a year
  of calendar, forming candle). No deep block. It goes through the chart cache
  like the others.
- App: a 2H button between 1H and 4H, its TIMEFRAMES row (chartOnly), and the
  opening frame REEL_FRAME_VIEW['2H'] restored: previous + current TWO-MONTH
  block round the clock, FOUR-MONTH blocks on session-only feeds, priced
  'centre' like 1H. Yearly bold lines as on 1H and 4H (new for 2H).
- Tests: stock_view_test.cjs (2H frames), time_grid_test.cjs (2H yearly
  lines), app_smoke.cjs (button order, 2H chunk drawn, no 2H markers or
  relation).
- Fixed with it: the last-price line takes no touches (`pointer-events`
  none). It is painted over the drawings, so a channel end handle sitting on
  the current price could not be grabbed through it. CI found it on
  2026-11-02, when the fixture's close fell exactly on the browser check's
  flat channel; main failed the same check that day.

2026-11-01 LADDER: GLOW COLOUR, ZERO HOLDS THE LADDER, "0" FRAMES FROM ZERO
(app.js v564, style.css v400, drawing-toolbar.js v9). User: "the glow can be
switched off and switched on only for the percentage lines, with also an
option to change color ... the percentage line not to go below [zero] ...
like that's a magnet ... on the US index I can't get to zero because price
is very high on 1 hour ... I also need to be able to get to zero."
- **Glow colour**: a colour row under the ladder bar while Glow is on
  (`draw-glow-color`, any-colour picker `draw-any-glow`, stored `d.glowColor`,
  drawn through `--reel-glow`). Blue when unset.
- **Zero holds the ladder** (`ladderHoldZero`): on a move, a 0% drag or a 40%
  drag, the lowest line (stacked blocks below included) stops on price 0 and
  snaps onto it from 18 viewBox units above. Lines under zero used to be
  dropped silently. **+▼ no longer refuses** a block that would sit under
  zero: the block is added and the ladder lifts so its bottom line is on 0.
- **"0" button** on the ladder bar (`chart-zero`): frames this chart's price
  scale from just below 0 to the top of the visible bars (`lockY._zero`);
  tap again for the normal fit. A view, not stored on the drawing.
- **Price zoom can always reach 0**: zoom-out limit is now the larger of 24x
  the visible range and 2.2x the visible high; a price pan may bring 0 just
  inside the bottom edge. Measured need: a 25,000 index with ~1,000 points of
  1H range stopped at 24x, well short of zero.
- Tests: drawing_toolbar_checks.cjs (glow colour, "0" on/off, move stops on
  0, +▼ lifts onto 0, drag keeps the bottom block on 0). The zero-stop check
  fails without `ladderHoldZero` (p1 -40.6).

2026-11-01 SELECTION SHOWS ON THE DOTS; GLOW IS A LADDER OPTION; LADDER
RESIZE DOT ON 40% (app.js v563, style.css v399, drawing-toolbar.js v8).
User: "that highlighted blue thing ... is a little bit too much ... don't take
it away ... add it as a feature that I can activate and deactivate, but only
for the percentage lines ... having their adjustment points highlighted in a
different color ... to adjust it, it's the third one. Maybe ... the fourth".
- A selected drawing's dots are solid blue with a white ring, whatever its
  colour. A LOCKED selected drawing now draws its dots too, hollow and with no
  `data-h` (`reelDrawLocked`, set around each render), so it shows it is
  selected without anything to grab.
- The blue glow (`.reel-ch-hit` halo) is off for every drawing; a selected
  ladder shows it, at half the strength, only when its **Glow** switch is on
  (`d.glow`, `draw-glow`, beside %).
- Ladder resize dot moved from the 30% line to the 40% line (the user counts
  10/20/30/40 up from 0%). `p4` is still the stored 30% anchor; the drag sets
  `p4 = p1 + (pointer - p1) * 3/4`.
- Tests: drawing_toolbar_checks.cjs (blue dots, hollow locked dots, no glow
  on a channel, ladder glow off/on/off, 40% dot position and drag).

2026-11-01 IPAD ALWAYS GETS THE LAPTOP WORKSPACE (app.js v562, style.css
v398). User: "make the iPad always use the laptop view". The Charts
workspace (chart left, Watchlist right) switched on at 1024px only, so an
iPad held portrait (744-834px wide on every model but the 13" Pro) got the
phone layout. app.js now detects an iPad (UA "iPad", or iPadOS's Mac UA with
navigator.maxTouchPoints > 1; real Macs report 0) and uses a 700px floor for
it; everything else keeps 1024px. The 700px floor leaves Slide Over and
narrow Split View (320-680px) on the phone layout, where the 260px+ list
would leave the chart almost no width. The style.css workspace block is
gated by classes app.js adds, so its media floor moved to 700px to match.
tests/ipad_workspace.cjs checks both UA kinds at 744/820/834/1024 portrait
and landscape, Slide Over/Split View switching back, and that a Mac window
and an iPhone below 1024px are unchanged. It is not wired into CI (that is a
workflow change for review). Seen while testing, NOT changed: an iPhone in
landscape (932x430) draws its chart card at 0 height, identically on v561.

2026-11-01 FOOTER CAPSULE: SAVE | DRAW, TWO EQUAL PRESS/UNPRESS SWITCHES
(app.js v561, style.css v397). User: "change the word edit to draw so that
they can equally be a pill that's split into two equal parts, and then make
both buttons pressable ... I don't want the long press to unpress. I just
want it press, unpress ... for press, saved, give it green. And maybe give
it an orange, but very light colors".
- The drawing half always reads **Draw** (was Drawing / Edit / Done); its
  pressed state is Draw mode open, shown by colour and `aria-pressed`.
- **Save toggles**: a tap saves, a tap on a saved view forgets it. The 700ms
  hold-to-forget (`VIEW_FORGET_HOLD_MS`) is removed. This reverses the
  2026-09 "a tap always saves" rule by the user's call; tapping Saved again
  "to make sure" now forgets the view, by design.
- Equal halves: `.reel-capsule` is a `1fr 1fr` grid; a hidden second label
  reserves "Saved"'s width so the pill never changes size.
- Colours: light green (Saved) and light orange (Draw on). The card footer is
  dark, so there they are faint tints with soft text; the full-screen footer
  is white, so there they are pale fills with darker text.
- Test: chart_framing_checks.cjs (second tap unsaves and forgets the stored
  view, third saves again).

2026-11-01 DRAWINGS: VISIBLE SELECTION, TAP-AWAY DESELECT, CHANNEL ENDS
ALWAYS GRABBABLE (app.js v561, style.css v397). User: "the channel to move
smoothly. Sometimes both ends, when I try to adjust the direction, it doesn't
move ... When I select, it doesn't give any indication that it has been
selected ... when I click away, I'd like for it not to be selected ... when I
click on the channel and it's locked, it doesn't even give an indication".
- **Selection shows.** `.reel-draw.is-sel .reel-ch-hit` turns the selected
  drawing's own tap lines into a soft blue halo. The old cue (a heavier edge
  stroke) was beaten by the `!important` line-weight levels, and a LOCKED
  drawing has no handles, so a selected locked drawing looked idle.
- **Tap away deselects.** A tap on empty chart in Draw mode stores -1 in
  `reel.activeCh` (`clearActiveIdx`); `activeIdx` returns -1 for it, so
  Lock/Duplicate/Delete grey out. Draw mode stays open. An absent entry still
  falls back to the newest drawing, and Delete still re-selects it.
- **Selected drawing painted last** (`reelChannelsSvg`). In list order a
  drawing added later (a ladder's eleven 40-unit tap lines) sat over the
  selected channel's end handles and took the touch, turning the drag into a
  pan. Every element carries its index, so the order is free.
- **End handles always on screen.** An end whose date was off the panel had
  no handle, so the direction could not be changed without panning to it.
  It now gets a handle at the panel edge on the midline (both on one edge:
  spread to 1/4 and 3/4); dragging it re-anchors that end there and the
  channel pivots on the other.
- Ends can no longer be dragged onto the same bar, and
  `reelDateForBarIndex` projects before the oldest bar (it clamped to bar 0,
  so an end dragged left of the data stuck).
- Tests: drawing_toolbar_checks.cjs (halo incl. locked, tap-away, ladder on
  top when selected, both ends drag, ends reachable zoomed past both). Each
  new check was run against the code without its fix and failed.

2026-11-01 PRICE LADDER STARTS WITHOUT % LABELS; 1H BOLD LINES ARE YEARS
(app.js v560, grid-geometry.js v10, drawing-toolbar.js v7). User: "As a
standard, let's make sure that the percentage lines on a default when you
place them do not have the percentage labels. Then on the 1 hour chart ...
the bolded vertical lines should be 1 year apart."
- A NEW price ladder is created with `hideLabels: true` (reelDefaultLadder),
  so its 0%-100% labels are off until the % button turns them on. Ladders
  already saved keep whatever they had: nothing rewrites stored drawings.
- 1H's permanent bold lines are now one per calendar year (the 4H branch,
  `annual`, labelled "2026"), replacing the bold quarter lines added
  2026-10-08. The selected M/Q/H/Y grid and its shading are unchanged.
  `.reel-tgrid-quarter` CSS is left in place, now unused.
- Tests: time_grid_test.cjs (1H yearly, equal, no quarters),
  drawing_toolbar_checks.cjs (a new ladder shows no % labels).

2026-11-01 CHART FEED CACHE + PROCESS POOL + UPLOAD ONLY CHANGED CHART FILES
(webapp/chart_cache.py, chart_feed.build_chart_feed, publish.upload_to_r2).
User: "it looks like will need more data in all time frames. how can we do this
without affecting the code run time?" Measured first, on 12 hourly runs: the
chart feed was 300-554s of 8-16 min runs (signals 10s, R2 upload ~75s), and it
rebuilt all 814 x 4 charts every run, including markets closed since the last
one. Profiled on 40 instruments: the builders are 64% of the feed and their
cost is frame_context re-running add_workflow_signals over the WHOLE history
(5.0 of 9.2s Daily, 2.3 of 5.4s 4H), not the bars shipped; the after-steps
(gzip, setup context, alerts, markers, channels) are the other 36%.
- A built chart is reused when the engine (every .py/.json in swing_generator/
  and webapp/), the UTC date, the resolved source tickers and every parquet the
  build read (or looked for and missed) are unchanged, AND every intraday bar it
  read had finished (4H from 1h files, 30m from 5m). The reads are recorded, not
  listed, so a builder that starts reading a new file is covered automatically.
  Entries: cache_ma500/chartcache/<tf>/<ticker>.pkl (zlib pickles, ~130 MB for
  the whole board), carried by actions/cache with the parquet files.
- Charts that do rebuild run in worker processes (the thread pool ran on one
  core: the builders hold the GIL). Builders are looked up by name so a test
  patching one is the one that runs; under 32 builds it stays in-process.
- Parity: old code, new cold cache and new warm cache produced byte-identical
  output on all 36 feed files (40 instruments). Warm run on a Sunday: 151 of 160
  charts reused, 15s -> 6s locally.
- R2: every chart chunk was re-uploaded every hour — ~500k of the free 1M
  Class A writes a month. publish.py's hourly upload now skips chart files whose
  bytes match cache_ma500/r2_manifest.json; every upload (deploy-app included)
  records what it sent; a full re-upload happens once 24h have passed since the
  last full one, which bounds any drift. Core data files always upload.
- tests/chart_cache_test.py covers reuse, invalidation (changed file, file that
  appears later, unfinished bar, new UTC day, new engine) and the manifest.
  NOT yet in the CI test lists — that is a workflow change for review.
DEEPER HISTORY, same change: builders return today's bundle UNCHANGED plus a
`deep` block of older bars (chart_feed.DEEP_BARS_BY_TF); _attach_deep stitches
it on in front only as the file is written, shifting mi/sg/xm. So the
after-steps (markers, alerts, setup context, activity, trend channels) see
exactly the window they always did — measured: deep vs current depth, all 36
feed files identical apart from the added prefix, alerts/trends/activity/index
byte for byte. Without the split, 2.5x the Daily bars cost the after-steps
+4s per 40 instruments and would have changed what alerts and the trend
channels compute.
- Daily: 1,300 bars (~5y) -> the whole 13-year cache (median +1,967 bars).
- 1H: 6 -> 12 months (median +974 bars).
- 4H: unchanged today (it already carries the whole ~2y hourly cache past
  MA500's warm-up); +2,200 bars of room as that never-trimmed cache grows.
- 30m: unchanged at 5 months — the 30m SIGNALS run over the whole 5m cache,
  so keeping more 5m history would slow every open-market run.
- `am` (full-precision Daily MAs) is no longer written: only cross_marks reads
  it, before the write; the app never did. That is why the Daily chunks grew
  only 32% (2,564 -> 3,376 KB on 40 instruments) for 2.5x the bars; 1H +89%.
- Opening views are calendar frames (Daily: 1 year back + 2 ahead), so every
  chart opens exactly as before; the extra history is behind it on zoom-out.
  Checked in the app on ADP: Daily zooms out past 2017 with the ribbon
  continuous across the join; 1H spans Q1-Q4.
- server.py (local dev) stitches the same way.
- A broken worker pool (worker killed, cannot start) falls back to building
  in-process instead of failing the feed.

2026-10-31 DAILY BARS REPAIRED FROM THE HOURLY FEED (data_fetcher.repair_daily,
applied inside scale_daily so signals, every chart, the ledger, the backtest and
Market all read the same bars). User, PALLADIUM Daily: "Why palladium platinum
and silver candles or bars look like they breaking up." Three causes, measured
on the live chart feed:
- Flat bars: Yahoo's PA=F / PL=F daily print open = high = low = close on 72% /
  59% of days since 2025 (USDCNH 73%, COCOA 25%, COTTON 17%, COFFEE 15%,
  OATMEAL 14%, SILVER 8%). A dot per day reads as a dashed line.
- Truncated metal futures: on their non-flat days the COMEX metals' daily bar
  is ~half the traded range (hourly/daily range 1.98x SILVER, 2.14x PALLADIUM,
  2.00x PLATINUM, 1.85x COPPER, 1.50x GC=F; median instrument 1.00x).
- Weekend stubs: 91 currency/futures instruments carry 5-19 Saturday/Sunday
  bars, all since 2026-08-29 (weekend runs capturing Yahoo's live snapshot).
Rule: weekend bars dropped unless they are >= 15% of the frame (crypto 29%);
flat bars get open/high/low from the instrument's OWN hourly file, grouped by
CME trade date (18:00 New York opens the next date) and scaled by the trailing
20-date median of daily/hourly close; futures whose hourly range is >= 1.3x the
daily (metals only) also get high/low widened to every hourly print. Closes are
never changed, bars are never narrowed, the cache on disk is not touched, and
bars older than the ~729-day hourly history stay as they were.
Simulated on the live feed since May: PALLADIUM flat bars 90 -> 2 and bars
that miss the previous close 88% -> 23%; PLATINUM 79 -> 3, 85% -> 26%; SILVER
66% -> 20%; COPPER 61% -> 24%. 25 instruments have a bar rebuilt; equities,
indices, CL=F, wheat and crypto unchanged apart from weekend stubs. Golden
snapshot identical (36 frames, 1,588 fires); new checks in golden_test
(_daily_repair_checks) fail if the repair is switched off or widens CL=F.
Daily signals on the affected instruments can change (B3/B4/S3/S4 need a wick).
The backtest/confidence map was NOT re-run: no CI job runs it and it needs
the local cache.

2026-10-31 UNIVERSAL READABILITY REVIEW: app.js v559, style.css v396.
Phone and laptop share Thin / Medium / Thick for native chart MAs, overlays,
projections, calendar guides and every drawing tool. Native Thick retains
7-unit dots; Thin and Medium use 35% and 60%. Explicit old channel weights,
bold drawings and overlay multipliers remain valid; new choices are saved
without changing drawing geometry, hit targets or saved chart frames.
The price axis uses actual plot height and nice 1/2/2.5/5/10 steps, omits
labels beneath the current-price badge, and preserves instrument precision.
No new horizontal grid lines or trading/data changes. The user approved
production release after implementation; both device suites and exact served
production assets are verified by the release workflow.

2026-10-31 DESKTOP WORKSPACE REVIEW: app.js v558, style.css v395. At widths
1024px and above, Charts embeds the existing white chart on the left and
moves its existing filters and instrument list to a collapsible right panel.
Expand uses the white viewing area; Restore/Escape returns to the prior panel
state. Chart rendering, data, saved views, drawing tools and timeframe rules
are reused. Guide strokes are thinner only in the desktop workspace. Below
1024px the existing phone/tablet UI is retained. A dedicated review workflow
checks phone regressions and desktop sizes/interactions, then publishes only
to a Pages preview branch with browser-local saves and production sync blocked.
This is a review build: production release requires the user's later approval.


2026-10-30 (later) 1H TWO-MONTH BLOCKS UNDONE: app.js v557. User: "Please
undo 108". The entry below is reverted in full: 1H opens on the previous +
current month and draws the market's grid choice on every chart again,
session-only or not (REEL_FRAME_VIEW['1H'] has no sessionUnit; reelTimeGrid
scales up on 4H only). It came after a screenshot of DAX 1H (2M grid,
candles in the left third, 21,000-32,000 price scale), which was a SAVED
VIEW, not the new opening frame: a saved view opens instead of the opening
frame, and that one's price range matched the old (pre-v553) card-saved view
opened full screen. v557, not back to v555, so phones fetch the reverted code.

2026-10-30 1H: SHORT-SESSION CHARTS IN TWO-MONTH BLOCKS: app.js v556. User:
"Separate the us indices from eu and other small ones ... we have us longer
than eu so month is good for 1h us but not good on eu and other small ones",
then "two months" for "all short-session charts". The US indices' 1H feed is
the futures (~23 bars a day), so a month held ~480 candles on US100 against
~190 on DAX, ~125 on an Asian index and ~140 on a US stock. A session-only 1H
chart (reelSessionOnly, under REEL_SESSION_HOURS of bars a day) now works as
session-only 4H already did: REEL_FRAME_VIEW['1H'].sessionUnit = 1/6 opens it
on the previous + current two-month block (1 Jul to 1 Nov on 30 Oct), and
reelTimeGrid draws one size up from the market's choice (Month -> two
months, Quarter -> half-year). Round-the-clock 1H charts (US indices, crypto,
forex, commodities) are unchanged. Tests: time_grid_test.cjs (its 1H
geometry checks moved to a 24h hourly feed; the old "session-only 1H keeps
the market's choice" check is now the reverse), stock_view_test.cjs.

2026-10-30 DRAWING BAR: DUPLICATE AND DELETE: drawing-toolbar.js v5,
style.css v394. User (screenshot of the drawing bar: Drawing · lock · undo ·
redo · ⌄ · Done): "put the delete and duplicate icon here". They moved out
of More (•••) into the bar, as icons after Lock, greyed out like Lock while
no drawing is selected; More keeps the ladder's remove-stack buttons, Show
on and the line intensity. The bar now holds up to seven buttons, so under
420px the tool's name gives way to its icon (the redo button already hides
while the panel is folded). Test: drawing_toolbar_checks.cjs (Duplicate and
Delete from the bar, not repeated in More; the 320px fit check passes).

2026-10-30 TRADINGVIEW REMOVED: app.js v555, style.css v393. User: "We no
longer need tradingview we can remove all connections to it". Gone: the
TradingView button on every chart card and its Web/App picker
(openTvPicker, tradingview:// deep links), "Open in TradingView" in the
Watchlist sheet, the link in the details modal, the TradingView line in a
shared card, the icon buttons on the old feed/trend cards, the per-user
layout ids (publish.py TV_LAYOUTS, app.js userTvLayout), the `tv` interval
on app.js TIMEFRAMES, tv-map.json (server /api/tv-map + build_tv_map,
publish, health_check PARSEABLE, the browser fixture) and the CSS for all
of it. The old tv-map.json object is left on R2, unreferenced. KEPT, under a
new name: the crypto exchange pairs (BINANCE:XRPUSDT, COINBASE:BTCUSD) that
set where crypto prices come from. They lived in tv_symbols.py; they are now
crypto_exchanges.py CRYPTO_EXCHANGE (the 55 crypto instruments, generated
from the old table, so identical), read by exchange_feed.py; the live
worker still reads them from quotes.json. tv_symbols.py is deleted. Comments
that cite TradingView as the reference a chart's geometry was matched to
are left as history. Test: app_smoke.cjs (no TradingView button, text or
request), exchange_feed_test.py (every crypto reads its exchange pair).
2026-10-30 CURRENCY INDICES FOR TEN MORE CURRENCIES: currency_index.py,
Instruments.txt (#812-821). User: "can we build currency index
for other currencies". ZAR, MXN, SGD, SEK, NOK, TRY, PLN, HUF, CZK and CNY
(CNY=X, the USD/CNH quote), as CCY_<X> / <X>_IDX in the Currency Index group.
Each is the currency against all 8 majors, equal weight, through its USD
pair: ln(M in Y) = ln(M in USD) + ln(USD in Y), the no-arbitrage cross, from
pairs already downloaded (no new download). 100 on the first bar on or after
BASE_DATE; that base is stored with the majors' in CCY_BASE.json so the 5m
and 1h frames match the daily level; a stored base without it skips the
minor rather than invent one. A missing or short USD pair costs that one
index, never the eight majors, which are byte-identical with or without the
minors. HKD is left out: pegged to the dollar, its index would be the
dollar's. The Market currency focus still ranks the 8 majors only. The
unused TV_SYMBOL table goes with the TradingView links (removed the same
day). Instruments: 805 -> 815. Test:
htf_feed_test.py CurrencyIndexTests (synthetic consistent prices).
2026-10-30 FILTERS BELONG TO THE LIST: app.js v554 (same release as the
Charts row below). User: "when switching between lists the filter must go
off and only work within the selected group and not from an old list", and
"keep the filter but works within the selected group or list and when I move
to another list it goes off". Watchlist: wlSetList() switches every filter
off (class, sector, industry, trend, 4H direction, MA clusters) whenever
another list opens: a list chip, the swipe, the "Mine ✕" chip, a new or
deleted list. Sort and search stay. "Search all markets" on an empty result
keeps them (data-wl-keep), since it asks for the same filters everywhere.
Charts: the filters work inside the set in view (a watchlist opened there,
"charts like X") and reelFiltersOff() runs when that set changes
(reelSetKey); opening another chart of the same set keeps them, and a
Market tap starts from none. Tests: app_smoke.cjs, charts_row_checks.cjs,
dollar_index_checks.cjs.

2026-10-30 CHARTS: ONE ROW, FIVE VIEWS: app.js v554, style.css v392. User:
"Can we apply this to the charts as well?", then chose the Watchlist row
layout. The Charts row of Show / Class / Sector / Trend / MA / Sort dropdown
buttons is gone. A dropdown (#reelDdMode) before the row picks what it holds
(Show, Class, Sector, Trend, MA) as chips scrolling sideways, drawn from
`reel` in reelSyncPills on every buildReel; taps go through one handler on
#reelRow (data-rk / data-rv), MA clusters through the shared cluster handler.
Sector opens its industries after the picked sector; Trend shows Daily then
4H; MA shows order, clusters, width, near MA and within. The view menu names
each filter's value and the dropdown counts them; the view is remembered
(swingpulse-reel-mode). Sort and reset moved beside the search (.reel-head2).
The Show / Class / Sector / Trend / MA menus are gone from #reelMenus; Sort's
stays. Fixed with it: the "Daily" / "4H" labels in the Trend view (Watchlist
too) ran into the first chip, because an old 1px-divider `.wl2-sep` rule set
their width. Test: charts_row_checks.cjs, run from app_smoke.cjs.

2026-10-29 (later) CHART SAVE KEEPS THE EXACT FRAME: app.js v553. User: "After
I click save, it must capture the frame, the way it is, where I put it, and it
should open right there." A saved view was relative: bars back from the newest
bar and price per PIXEL around the latest close (2026-09-25 design). So it
moved with every new candle and every close, and a frame saved on the card
opened in full screen with over twice the price range (Daily test chart:
73-142 on the card, 33-182 full screen; saved full screen 78-137, card
94-121). Now a save (`v: 2`) is the first candle in view (`start`), the window
width (`slots`, blank future included) and the price window (`lo`/`hi`), and
it opens on exactly that on the card and in full screen; new candles fill the
blank space. The held window is `_saved` in reel.lockY, which full screen no
longer rescales and hands back to the card on close. A tap on Save always
saves (it toggled, so a second tap "to make sure" forgot the view); hold Save
0.7s to forget. Views now SYNC (`views`/`viewsMod`, merged view by view in the
Worker's mergeViews like notes); they were on one device only, and an iPhone
home-screen app and Safari do not share storage. Old v1 views open the old way
until saved again. Each save also records context that is never read back
(close, newest bar, blank bars, card/full, plot height) so
research/read_views.py can report how the user frames each timeframe and
class (from the Saved work backup file or the synced copy). Not done: the
opening frames are unchanged until the user asks to set them from those
medians. Tests: chart_framing_checks.cjs (exact restore, second tap keeps),
sync-worker saved_work_test.mjs (views merge). Also checked by hand in the
browser: save on card or full screen, reload, both match on 1H/4H/D/W; a new
candle after the save keeps the same dates and prices.

2026-10-29 (later) ONE DOLLAR INDEX: app.js v552. User asked why the dollar
index had drawings in one list and none under Currency Index: they were two
instruments, USDX (ICE's DXY, Yahoo DX-Y.NYB, the one with the drawings) and
USD_IDX (currency_index.py's equal-weight USD basket). User: "Make the one
with drawing the only one", then chose to hide USD_IDX rather than delete it,
because the Market tab's Currency strength card ranks the 8 baskets and USDX
(57.6% EUR) cannot stand in for USD there. app.js HIDDEN_INSTRUMENTS leaves
USD_IDX off the board (allData), so the Watchlist, Charts, search, a list's
count and Alerts never show it. USDX shows in the Currency Index group AS
WELL AS its own US Index (user: "should appear in both"): app.js
ALSO_IN_GROUP adds a copy of its row under each extra heading in All
markets (a list holds it once), and the Ccy Index class, the Charts class
chip and search (matchesSearch's group haystack) find it under either. Live
prices repaint every row of a name, not just the first. Nothing
server side changed: USD_IDX is still built and published, and still ranks
USD in trend_channels.json `ccy`. Test: dollar_index_checks.cjs, run from
app_smoke.cjs.

2026-10-29 (later) WATCHLIST: FILTER VIEWS SAY WHICH LIST THEY SEARCH:
app.js v551, style.css v391. User screenshot: Sector · Basic Materials (34)
read "Nothing matches". The filter counted 1, so the cause was the open
list: a filter view searches the list that is open, and with one of the
reader's own lists open nothing on screen said so. Now a chip beside the
dropdown names that list ("Mine ✕"; a tap goes back to All markets), and an
empty result reads "Nothing in Mine matches" with a Search all markets
button. Same screenshot: the picked sector was cut off on the left, because
a new view centred its pick and "Basic Materials 34" is wider than the row
on a phone. The pick is now scrolled only when it is not wholly in view, a
too-wide one lines up with the row's left edge, and a new view starts from
the left. Test: app_smoke.cjs. Not merged with #99 (one Filters button),
which the user paused.

2026-10-29 WATCHLIST: ONE ROW, FIVE VIEWS: app.js v550, style.css v390.
User: "remove class, sector trend, clusters and put them in a dropdown menu
with all markets ... if i select class then i should have all the class in
the same line as all markets ... i can scroll left or right". The row of
Class / Sector / Trend / Clusters / Sort dropdown buttons is gone. The lists
row now starts with a dropdown (Lists · Class · Sector · Trend · Clusters)
that picks what the row holds; the chips scroll sideways and a new view opens
scrolled to its current pick. Sector opens its industries right after the
picked sector, in the row; tapping the sector again closes it. Trend shows
Daily then 4H; Clusters shows the modes then the width. Filters set in
another view still apply, so the menu names each one's value and the dropdown
carries a count of the filters set. The swipe on the list steps through what
the row holds (it switched lists only, which would change a hidden pick in
the other views). Sort and the reset button moved beside the search. The
view is remembered (wlUi.mode); reset clears the filters and keeps the view.
sectorLists() is shared by the Charts sector menu and the row. Tests:
app_smoke.cjs (views, swipe, count, menu value, industries, reset),
stock_view_test.cjs loads sectorLists.

2026-10-28 MONTHLY OVERLAY FROM THE WHOLE HISTORY: app.js v549. User: "Add the
500ma and where it shows it show and where it does not it doesn't really
matter", then "like on the monthly MAs". The Monthly overlay on Daily, 4H, 1H
(every chart but Weekly, whose own `mo` is already whole-history, and Monthly)
was rolled over the 13-year Daily cache, so only its 50 ever warmed. With the
Monthly overlay on, the app now also loads the instrument's Monthly chart
chunk (publish_htf, whole Yahoo history) and rolls the overlay's Monthly
lines from its closes (ovDeepMonthly / ovHtfView), appending the months the
Daily feed has that the Monthly job has not published yet, the one in
progress included, labelled as chart_feed._htf_mas labels them. Every set
(3/5/9 MA) draws each period the history warms: on R2, 104 instruments warm
the Monthly 500 and 550 the 250. The overlay menu lists the whole set for
Monthly (was cut at 200). Checked against the Monthly chart's own MAs on
US500, LLY, KO, AAPL: worst difference 0.0005% (rounding). The lines join the
opening view's capped price fit like the Weekly ones; a line beyond the cap
is named off-screen. The MA-clusters filter still counts only the Monthly 50
(server side, from the Daily feed). Test: app_smoke.cjs (Monthly overlay on
Daily draws an M250 the fixture's Daily bundle cannot; menu lists 500).

2026-10-28 FULL SCREEN NAMES ITS TIME GRID: app.js v548. User: "i just need
to see what time grid i am on when the app is on full screen", then chose
"beside the timeframe". The full-screen header reads e.g. "AAPL Monthly · 10Y":
the grid's button label (M Q H Y ½T T 10Y 20Y, 2M for a session-only 4H's
two-month blocks), titled with its full name. It is read off the lines just
drawn (reelSyncGridTag, from reelChartSvg), so it changes the moment another
grid is picked and names what is on screen when a session-only 4H draws one
size up from the market's choice. Test: app_smoke.cjs (tag present; follows
a change to Month).

2026-10-28 R2 READS GET A WHOLE-BODY DEADLINE: tools/health_check.py,
tools/validate_hourly_release.py. Same day as the health-check retry. A body
that keeps trickling in never trips urlopen's per-read timeout: the 10:05
health check spent 12 minutes reading before it failed, and at 14:23 SAST the
release's "Verify the live app" printed nothing for 13 minutes on its first
R2 read, holding the shared release lock (so blocking the next hourly run)
until it was cancelled by hand. health_check._read_all now stops a body
still arriving after 90 s with a TimeoutError, which the existing retry
(3 tries, 5 s then 10 s) treats like any other stall; validate_hourly_release
--live reads through the same helper and retry. A healthy read of the largest
file (~2 MB) takes under a second. Tests: shape_audit_test.py
(HealthCheckFetchRetryTests: trickling body, whole body).

2026-10-28 WEEKLY 10Y TIME GRID: app.js v547, chart-preferences.js v8. User:
"apply 10y time grid on weekly". The 10Y choice (a line on every decade,
2000, 2010, 2020, 2030) is offered on Weekly as well as Monthly, after T, so
Weekly's menu reads M Q H Y / ½T T 10Y. 20Y stays Monthly only. Same
geometry as Monthly's 10Y; app.js LONG_GRID_TFS names where each long
division is offered. Weekly opens on four terms (2013-2029), so the opening
view shows the 2020 line, with 2010 and 2030 just outside it. Test:
time_grid_test.cjs.

2026-10-28 MONTHLY 20Y REPLACES 5Y: app.js v546, chart-preferences.js v7,
grid-geometry.js v9, sync worker. User: "Replace the monthy time grid 5y for
Mothly with 20y". Monthly's menu now reads M Q H Y / ½T T 10Y 20Y. 20Y (code
Y20, "Twenty years") puts a line on 2000, 2020, 2040, the same equal-year
geometry as 10Y. Y5 is no longer a choice: a Monthly grid saved as 5Y falls
back to the default Term, and the sync worker no longer stores it. The
Monthly charts are deep enough for it: tools/publish_htf.py builds them from
each instrument's whole Yahoo history (measured on R2 2026-10-28: 783 of 805
instruments, median first bar 2000, 58% start in or before 2000, US500 from
1927), and Monthly opens on all of it. Tests: time_grid_test.cjs,
sync-worker saved_work_test.mjs.

2026-10-28 HOURLY RUNS: HEALTH CHECK RETRIES, :35 BACKUP RETRIES A FAILED
RUN. tools/health_check.py, cron-worker. User: "My hourly updates keep
breaking and the 30m back up fails please fix". The 10:05 and 11:05 publish
runs both uploaded every file ("App updated!") and then went red in "Verify
the publish moved the data": r2.dev read and TLS-handshake timeouts on 3 and
2 files (a different set each time), which also set status.json to failed
and sent a failure push for data that was fine. health_check._fetch now
tries a read that times out or loses its connection up to 3 times, waiting
5 s then 10 s; an HTTP error fails at once and a file still unreadable after
the last try fails as before (shape_audit got the same retry earlier today).
The :35 backup only asked whether a run had been CREATED in the last 45
minutes, so a :05 run that failed was never retried. It now also dispatches
when the recent run has finished without success (failure, timed_out,
cancelled ...); one still queued or running is left alone. Tests:
cron_worker_test.mjs, shape_audit_test.py (HealthCheckFetchRetryTests).

2026-10-28 MONTHLY 5Y AND 10Y TIME GRIDS: app.js v545, chart-preferences.js v6,
grid-geometry.js v8, sync worker. User: "Add 5 and 10 time grids for months
only". Two new Time grid choices, 5Y (code Y5, "Five years") and 10Y (Y10,
"Ten years"), offered on the Monthly chart only, after T, so Monthly's menu
reads M Q H Y / ½T T 5Y 10Y. Five years fall on 2010, 2015, 2020, 2025 ...
and ten on the decades (2000, 2010, 2020, 2030), labelled with the plain
year. Same equal-year geometry as Term, shading alternating part by part,
the next line projected. grid-geometry's term loop now takes any multi-year
span; T and T2 draw exactly as before. The sync worker accepts Y5/Y10.
Tests: time_grid_test.cjs (Monthly only, order, lines, labels, equal gaps,
shading, saved), sync-worker saved_work_test.mjs (Y5/Y10 sync).

2026-10-28 WEEKLY OVERLAY PURPLE: app.js v544 / style.css v389. User: "The
orange for the weekly MAs looks close to red… can we find another tone that
is far from red?" `--reel-ov-w` goes from orange #ea580c to purple #9333ea.
Red (falling), green, blue (Daily overlay) and black (this chart's own MAs)
were all taken; purple is the remaining hue that is far from red. Its nearest
neighbour is the Daily blue (#2563eb), told apart by hue and the dash. Only
the colour changed; app.js changed in a comment only.

2026-10-28 HALF-TERM TIME GRID: app.js v543, chart-preferences.js v5,
grid-geometry.js v7, sync worker. User: "add 1/2 a term under time grid". A
new Time grid choice, ½T (code T2, "Half term"), on Daily, Weekly and Monthly
only, like T: one equal division every two years from 2025 (2021, 2023, 2025,
2027 ...), labelled with the administration on a term year ("2025 · Trump
II") and "2027 · 2nd half" between. Shading alternates half by half. It
sits before T, so the menu's second row is the two term choices. Daily keeps
its bold term lines on top. The sync worker accepts T2, so the choice
syncs across devices. Test: time_grid_test.cjs (lines, labels, equal gaps,
alternating shading, offered on D/W/M only).
2026-10-28 SHAPE AUDIT RETRIES A SLOW R2 READ: tools/shape_audit._fetch_json.
User: "Yes do it". Twice today (#82, #83) the golden job's `shape_audit --only
code` went red on an R2 read TimeoutError with the code unchanged, and one
re-run passed both times. A read that times out or loses its connection is
now tried up to 3 times in all, waiting 5 s then 10 s; an HTTP error (404,
403) fails at once, and R2 still down after the last try fails the job as
before. Test only, the app is unchanged. Test: shape_audit_test.py
(FetchRetryTests).

2026-10-28 WATCHLIST SORT KEEPS THE SECTIONS: app.js v542. User: "Make sort in
All Markets keep the grouping only sorting the order in the group same as the
watchlist with divisions". Any sort but By group used to flatten the list into
one run with no headings, in All markets and in a list alike. Now All markets
keeps its groups (in their usual class/group order) and a list its divisions;
Top gainers / Top losers / A-Z order only the rows inside each section. By
group is each section's own order (A-Z in All markets, the list's order in a
list). The Charts reel steps through the rows in the screen's order. Checked
on live data: All markets by Top gainers keeps AFRICA INDEX / ASIA INDEX /
..., ASIA INDEX running +1.77% NQTW, +0.51%, +0.49%, +0.43%. Test:
app_smoke.cjs (a division and the All markets groups survive Top gainers).

2026-10-28 4H CHART FOR YOUNG LISTINGS: chart_feed.build_4h_live. User: "fix
cerebras 4h it shows no data". CEREBRAS (listed May 2026) holds ~230
four-hour bars, so only MA50 is warm, and build_4h_live dropped any chart with
fewer than MIN_RIBBON_LINES (2) MAs: no 4H bundle at all ("No chart data").
It now draws with MA50 alone, as build_daily already did (CEREBRAS Daily:
115 bars, MA50); only under 50 bars is there still no chart. MA250 joins
by itself once 250 bars exist. Other builders keep the floor. Golden
identical. Test: four_hour_test.py (young listing draws with [50] and runs
through setup context and channel_rule; under 50 bars none).

2026-10-28 FULL NAME IN THE FULL-SCREEN CHART HEADER: app.js v541 / style.css
v388. User, on MPWR 4H: "add the instrument full name here". The full-screen
header gets a line under the symbol with the instrument's full name
(instName, from names.json: "Monolithic Power Systems"), one line, ellipsis
when long; left out when the name is only the symbol again. Test:
app_smoke.cjs ("Test instrument" on the fixture).

2026-10-28 SELECTED WATCHLIST TAB AS A GOLD PILL: style.css v387. User: "put
a background that compliments the tab section", then, pointing at the bottom
bar, "Some like the selection at the bottom". The selected list tab (All
markets / your lists) is now the bottom bar's selected style: #fbbf24 pill,
dark bold text, the same gold glow (smaller), count at 70% opacity. It was an
underline on a ruled row; the rule is gone, the row pads its edges so the
glow is not clipped. (A first reading, a card behind the ACTIVE strip, went up
as PR #80 and was closed unmerged.)

2026-10-28 SWIPE BETWEEN WATCHLIST LISTS: app.js v540 / style.css v386. User:
"here i need an option to scroll left and right in between price lists". A
sideways swipe on the price list (#wl2Body) moves to the next list tab (swipe
left) or the previous one (swipe right), in tab order: All markets, then the
reader's lists (wlSwipeWire, wlStepList). The list follows the finger at half
speed, the new list slides in, the tab row scrolls its tab into view and the
page goes back to the top of the list. Past the first or last tab it gives
only a little and stays. Needs 60px and a mostly sideways move (|dx| > 1.5
|dy|), so vertical scrolling and the pull-to-refresh are unchanged
(touch-action: pan-y). Off while editing a list or on a drag grip. Test:
app_smoke.cjs (left, right, the ends, a vertical drag, a short nudge).

2026-10-28 ACTIVE: TAP FOR THE NUMBERS: app.js v539 / style.css v385. User,
on the one-line strip: "how do u check per time frame?", then "Yes add it and
deploy". The counts and dates had gone into hover titles, which a phone never
shows. Tapping ACTIVE (now a button with ▾) opens a plain panel under the
line: per timeframe its date, every busy sector (a market-wide timeframe is
listed in full, under a "Market-wide · N sectors" note) and what made it busy
("14 big moves", "7 signals · 6 vol"); each entry opens that sector on that
timeframe like the line's letters. Tap ACTIVE again to close; the state is not
remembered, so every visit opens on the one line. Test: app_smoke.cjs.

2026-10-28 ACTIVE STRIP DOWN TO ONE LINE: app.js v538 / style.css v384. User,
off the three-row version: "Is this the best you can do ? I hate clutter".
Three rows of boxed chips (sector, arrow, counts) took ~a third of the phone
above the lists. Now one line, plain words: "ACTIVE Industrials D W▼ ·
Currency W M▼ · Crypto M▲" — each SECTOR once, then the timeframes it is busy
on, each letter coloured by its own direction; counts and dates moved to the
tooltip. The name opens its shortest timeframe, a letter opens that one. Day's
radar part now uses the radar card's own display gate (z >= 2 or two days
running) instead of its 1.5 alert line: on 27 Oct that left Industrials of
the five. Moves keep z >= 1.5. Long sector names are shortened (Tech,
Financials, Staples, Cyclicals, Materials, Comms, Indices). Market-wide stays
one word per timeframe that opens into the names. Checked at 390px on live
data: fits on one line; Currency's W opens Weekly on the 57 pairs.

2026-10-28 ACTIVE AT LAST CLOSE (Day / Week / Month): webapp/activity_feed.py
+ app.js v537 / style.css v383. User: "I spend most of my time looking at my
... watch list, and then I miss the active markets", Forex above all ("the
daily price movements, those must count a lot"), then "build this thing for
monthly and weekly". A strip at the top of the Watchlist, one row per
timeframe, naming the radar sectors busy at the last close; a tap opens that
sector's markets on Charts at that timeframe, biggest movers first ("Active:
Currency · Week"). Six or more sectors at once collapse to one "Market-wide"
chip that opens into the list. A timeframe with nothing busy has no row.
- BIG MOVE: a closed bar whose close-to-close change is >= 2x the
  instrument's own typical change (sd of its previous 60 changes). Measured on
  the published bundles before choosing: 5.3-6.0% of Daily bars in every radar
  sector (Currency 5.7%), Weekly 5.3-6.5%, Monthly 5.3-6.9%. ATR was rejected:
  Forex reached 1.5x ATR on 1.9% of days against ~4.6% elsewhere.
- ACTIVE: the sector's share of big moves vs its own last 20 bars, z >= 1.5
  (sector_activity._z_series, the radar's formula). Each sector ~9-12% of
  days, ~10-12% of weeks, ~10-15% of months; Daily has none on 53% of days and
  6+ (market-wide) on 5% (e.g. 22 Oct, 11 sectors).
- Day also shows the radar's own hot sectors (signal fires, volume spikes,
  sector_radar.json); Week and Month have no signals, so moves only. Moves stay
  OUT of sector_radar.json's rate, which feeds instrument_flavours.json (card
  glow, verdict bar): that layer is unchanged.
- Closed bars only: a Daily bar dated today (UTC) is dropped, and Daily
  weekend bars count only for coins (Forex/gold/futures carry a Sunday stub,
  USDZAR a Saturday one). Weekly/Monthly keep every bar: months are labelled
  by their 1st (1 Aug 2026 is a Saturday), which the first cut wrongly dropped.
- Stateless: each run recomputes from the bundles (Daily ~5 years, W/M
  decades), so nothing is stored and nothing needs a backfill.
- activity/D.json from build_chart_feed (hourly); activity/W.json and
  activity/M.json from tools/publish_htf.py with their charts (Mondays, the
  3rd-5th). Each job uploads only its own (publish.upload_to_r2's list).
- Live readings at build: Week of 19 Oct Currency (6 big moves) and Industrials
  (14, mostly down); September Crypto (5, up) and Currency (6, mostly down);
  Day 27 Oct no move-active sector, five radar-hot ones.
Tests: htf_feed_test.py ActivityFeedTests (weekend stub, today's bar, own
yardstick, active + market-wide, small sector, weekend month starts, W/M file),
app_smoke.cjs (rows per timeframe, tap opens the sector on Weekly).

2026-10-28 CHART RANGE MOVED TO THE GRID MENU: app.js v536. User: "move these
buttons to the time grid window and put below time grid". The Chart range
buttons left the Charts Sort menu (#reelRangeOpts removed from index.html)
and are now a row in the chart's Grid menu directly under Time grid, laid out
like it (reelRangeSwitch, REEL_RANGE_STEPS): Full · 260 · 130 · 65 bars,
"Remembered · <TF> only". Same behaviour as v535: per timeframe, remembered.
The Sort pill no longer shows "N bars"; instead the Grid button is lit while
a range is set on the timeframe (gridBtnOn), so a zoom keeps a visible cause.
The menu is reachable from full screen too, which repaints on a change.
Test: app_smoke.cjs drives the range through the Grid menu.

2026-10-28 CHART RANGE PER TIMEFRAME: app.js v534. User, after the v533 fix:
"Keep it but the tab must apply only in monthly if i tab it or weekly if i do
weekly and so forth". `reel.range` (one number for every timeframe) is now
`reel.ranges` (timeframe → bars), read through reelRange(). A range tapped on
one chart timeframe replaces that timeframe's opening frame only; the others
keep theirs, and coming back to it finds the range still set. The Chart range
buttons show the current timeframe's choice and the heading names it ("4H
only", reelSyncPills). Reset clears every timeframe's. Checked on live data:
Quarter on 4H gave 130 bars on SOLUSDT and AAPL 4H, with 1H, Daily, Weekly and
Monthly on their frames.
REMEMBERED (v535, same PR, user: "it must always remember where it was last
saved"): the per-timeframe ranges are kept in localStorage
(`swingpulse-reel-ranges`, {timeframe: bars}) and restored on load, which
reverses v533's visit-only rule for the per-timeframe choice. The old single
`swingpulse-reel-range` is still dropped, not carried over, and only values
the buttons offer on known timeframes are restored. Live check: a stored 4H
130 reopened SOLUSDT 4H on 130 bars and every other timeframe on its frame.
Tests: app_smoke.cjs (Close up on Monthly leaves Weekly; reload restores it on
Monthly only), stock_view_test.cjs.

2026-10-27 CHART RANGE NO LONGER SAVED: app.js v533. User: "The zoom frames
for all instruments for the 1 hour, 4 hour, the daily, weekly, and the
monthly have been messed up ... Now there's a zoom". The Sort menu's Chart
range (Half 260 / Quarter 130 / Close up 65 bars) was kept in localStorage
(`swingpulse-reel-range`), and any set range switches off the opening frame
(reelStockView) on every timeframe, so one tap zoomed every chart in on its
last N bars, with no blank future, on every later visit. It sits just under
the "Move over" row added earlier the same day. Measured against live data
with the range at 130: AAPL 1H showed 1-27 Oct (frame 1 Sep-1 Nov), Daily
Apr-Oct 2026 (2025-2028), Monthly from 2015 (all). The range now lasts for
the visit only, and a stored one is removed on load. The frames themselves
were already correct on a clean device (1H, 4H, D, W, M, card and full
screen). Not confirmed on the user's phone: a per-chart saved view also wins
over a frame. Test: app_smoke.cjs.

2026-10-27 LADDER LINES AND CHANNEL MIDLINE THICKER: style.css v382. User:
"Nothing changed" after the 90% black. Measured at iPhone scale (DPR 3, 390px
card): `.reel-ladder` at 1.6 units drew 0.59 CSS px and `.reel-ch-mid` at 1.7
drew 0.63 px — too thin to show black, so every colour/opacity change looked the
same grey. Both now 2.6 units (0.95 px), the calendar line's weight
(`.reel-tgrid`), with its 3/8 dots on the ladder and 2.6/8 on the midline;
still black at 90%. The user-picked midline weights (is-w2 3.2, is-w3 5) are
unchanged.

2026-10-27 LADDER LINES AND CHANNEL MIDLINE BLACK AT 90%: style.css v381. User:
the 50% lines were "still grey", then "ladder and middle of channel", "not
solid, still dotted, but make them black ... 90%". `.reel-ladder` (ladder
10%-90% lines and channel divisions) 50% -> 90%; `.reel-ch-mid` was the
drawing's colour at .6 (.85 when selected) and is now #000 at .9 either way.
Width and dots unchanged on both.

2026-10-27 LADDER % LINES BLACK: style.css v380. User: "The percentage lines
are grey make black", then "make it 50". The ladder's in-between lines
(10%-90%) and a channel's ten divisions (`.reel-ladder`, which `.reel-ch-div`
shares) were the drawing's colour at .7 opacity, which read grey on the white
plot. Now #000 at 50% opacity, same width and dots, selected or not (a selected
drawing used to lift them to full). The 0%/100% lines (`.reel-ladder-key`) keep the
drawing's own colour; the labels were already black.

2026-10-27 SORT BY % MOVE (GAINERS / LOSERS, 1D-1Y): app.js v531 + style.css
v378. User: "an option to sort by price percentage movement", then "Yes do
that" to the proposal. Charts: Sort's "Biggest move" (size of the 1D move, up
and down mixed) is replaced by Top gainers and Top losers, with a "Move over"
row (1D / 1W / 1M / 1Y, `reel.movePeriod`) read from pct_1d/1w/1m/1y. Sorted
over 1W-1Y the card's % shows that period, labelled ("+22.55% 1W"), so the
order matches a number on screen. Watchlist: Top gainers / Top losers gain the
same period row (shown once one is picked, `wlUi.move`, cleared by Clear); 1D
stays today's live quote change, as each row shows, and longer periods add a
"1M −47.58%" line under it. One comparator (sortByMove) serves both; a market
with no figure for the period sorts last either way (the old Watchlist one
returned 1 for two blanks, an inconsistent comparator). Checked in a browser
against live data: top six 1W gainers on Charts (ZS, S, LMT, OKTA, RAND, ROP)
and 1M losers on Watchlist (CEREBRAS, ZILUSDT, MARA, RIOT, CLSK, ONEUSDT)
match signals.json exactly.
LIVE (same PR, user: "Can the live be add as well?"): every period is now
measured to the latest price, not the last closed bar. quotes.json gains `r`
per market (chart_feed._quote_one): the daily close 5, 21 and 252 sessions
before the price's session, so price / ref - 1 is the pipeline's 5/21/252-bar
return ending now; on a closed daily price it equals pct_1w/1m/1y exactly
(htf_feed_test QuoteRefTests). The app's liveMovePct uses it on both tabs (1D
is the quote's change on its previous close, as before) and falls back to the
closed-bar figure when a market has no quote or reference, including until the
first data run after deploy writes `r`. The Watchlist row's period line is
repainted with each live price. Checked in a browser with injected references:
order and figures follow `r` on both tabs. For the five futures-fed indices
and gold, whose live price is basis-shifted to the cash level, the reference is
the cash daily close, so their longer moves carry that small basis error.

2026-10-27 ALERT TAPS OPEN THE NORMAL CHART: app.js v530 + style.css v377.
User: the Alerts tab "bring[s] up charts with an orange vertical line. Remove
it and bring up the actual chart with divisions because these are plain".
openChartAt (alert rows and the ?chart= deep link) used to centre the window on
the alert time and draw an amber line with a SAST label there. For a recent
alert that pushed the window into blank future past the opening frame, where
the time grid draws nothing: measured on AUDNZD 4H, 0 division lines from the
alert against 3 (Q4) opened normally. Now it clears the instrument's pan, price
lock and time zoom and opens the chart exactly as the Charts tab does, so the
divisions, shading and drawings are those of the normal view (4H, 1H and Daily
checked identical). `at` still picks the timeframe: Daily when the intraday
chart does not reach back that far. The amber line, `reel.focusAt` and
`.reel-focus-lbl` are gone. An older alert can sit left of the opening view;
scroll back to it.

2026-10-26 2H CHART REMOVED AGAIN: chart_feed.py + app.js v529. User: "Remove
2 h", the day after it came back. Gone: the 2H button, its TIMEFRAMES row, its
opening frame (REEL_FRAME_VIEW['2H']) and its test, and build_2h from
build_chart_feed's loop, so chart/2H chunks stop updating (the old ones stay on
R2, unreferenced). Kept: build_2h/_frame_2h for research, the grid/overlay
table entries (as after the 10-03 removal), and the hours-a-day session test
(reelSessionOnly), which 4H uses. A saved 2H chart choice opens on Daily
(isTf check in the timeframe restore).

2026-10-25 2H CHART BACK: chart_feed.py + app.js v528. User: "Just 2h" (8H was
declined: on session-only markets it is one daily bar, or 8h plus a 30-min
stub on European hours). Chart only, as it was 2026-10-01 to 10-03: no
signals, markers, alerts or trend read; header and filters read the Daily
row, as on Weekly/Monthly. Data: build_2h is back in build_chart_feed's loop
(chart/2H/<chunk>.json) and now carries the forming candle like 1H/4H
(_attach_forming, hours=2). App: a 2H button between 1H and 4H, TIMEFRAMES
row with chartOnly. Opening frame REEL_FRAME_VIEW['2H']: previous + current
TWO-MONTH block (Jul-Aug, Sep-Oct to the 1 Nov line on 25 Oct), priced
'centre' like 1H; session-only feeds take FOUR-MONTH blocks (May-Aug,
Sep-Dec). The session test is now hours of bars a day (reelSessionOnly,
REEL_SESSION_HOURS 16) so it works on 2H and 4H alike: 24h feeds give 20-24h,
sessions 6.5-10h. Grids: 2H keeps the market's choice (default Month). Tests:
stock_view_test.cjs, time_grid_test.cjs.

2026-10-25 BITCOIN MINERS KEEP "Bitcoin Mining": Instruments.txt. User: "Keep
Bitcoin Mining as the label for the bitcoin miners" (Yahoo files them as
"Capital Markets"). MARA, RIOT, CLSK, HUT, WULF and IREN are "Bitcoin Mining"
again (IREN's old "Bitcoin Mining / AI HPC" is not restored), and
tools/yahoo_industries.py OWN_LABELS keeps them so on every future Yahoo run.
They are back in the Miners chip ('mining'): 19 stocks.

2026-10-25 STOCK INDUSTRIES FROM YAHOO: Instruments.txt + app.js v527. User:
"Do it", on cleaning the industry labels behind the Sector › Industry filter.
tools/yahoo_industries.py, run by hand in Actions (yahoo-industries.yml, run
40170454966 — Yahoo is unreachable from the Claude sandbox), replaced the
industry of 462 stock rows with Yahoo's own label. Only that column of stock
rows changed: every sector, group, name, ticker and non-stock row, and the
column widths, are as they were. Stock industries 243 → 109; single-stock
industries 149 → 25 (e.g. "Data Center REIT"/"Data Centre REIT" are one now).
A stock Yahoo gave no industry keeps its old label. Yahoo's own calls stand,
including the bitcoin miners (MARA/RIOT/CLSK/HUT/IREN/WULF) as "Capital
Markets". The Miners chip (CATEGORY_ALIASES) matched "... Mining"; Yahoo
names the metal ("Gold", "Copper"), so it now also matches gold, copper,
silver and uranium: 13 metal miners, all the old ones plus WPM. Other chips
moved by a stock or two (Semis gains CRDO/RMBS/SITM, loses MKSI to
"Scientific & Technical Instruments").

2026-10-25 SECTOR / INDUSTRY FILTER: app.js v526 / style.css v376. User: "If
I ... wanted to filter by sector and industry, I wouldn't be able to do that,
would I?", then "yes build it". The only sector dropdown lived on the Scanner
tab, hidden with it on 2026-09-27 and never carried over; search still matched
sector and industry text. Watchlist and Charts each get a Sector dropdown
(#wl2DdSector / #reelDdSector, sectorMenuHtml): the stock sectors with
counts (Crypto/Index/Commodities/Currency are the Class menu's), then, once a
sector is picked, that sector's industries. Exact matches (sectorMatches);
picking a sector clears the industry; Reset and Market taps clear both.
Watchlist choices persist with the other wlUi filters; Charts' do not, like
its other filters. Measured on the live data: Technology 168 Watchlist rows,
Semiconductors 24; Healthcare 54 charts. NB the industry labels are
inconsistent — 259 stock industries, 169 holding one stock, near-duplicates
such as "Data Center REIT" / "Data Centre REIT". Test: stock_view_test.cjs.

2026-10-24 4H GRID SCALES WITH THE SESSION FRAME: app.js v525 /
grid-geometry.js v6. User, after the session half-year frame: "And the time
grids for these how can we fix", then took the recommendation. Grid choices
are per market, but on 4H the indices (20 session-only, 14 round the clock),
crypto (9 crypto stocks, 55 coins) and commodities (4 softs, 14 others) mix
both frames, so one choice could not suit a quarter frame and a half-year
frame at once. A session-only 4H chart (reelBarsPerDay < 4) now draws the
next size up from its market's choice (REEL_SESSION_GRID in reelTimeGrid):
Q → H, H → Y, M → M2 (two-month blocks, named by their first month in
gridGeometry.partLabel); Y and T stay. 24h charts, 1H and Daily keep the
choice as set. Test: time_grid_test.cjs.

2026-10-24 4H HALF-YEAR ON SESSION-ONLY CHARTS: app.js v524. User: EU
indices and SOX on 4H "are smaller and doesn't fit well on the 2 qs", then
"do option 1". Their 4H feed is the exchange session only — measured on the
live bundles: 2.99 bars a day on DAX/FRA40/IT40/NETH25/SPAIN35/EU50/UK100/SW20,
1.98 on SOX and US stocks, against 5.07 on the futures-fed US100/US500/NI225,
5.08 on PLATINUM and 5.99 on crypto. Two quarters therefore held ~380 and ~250
candles against US100's ~780. A 4H chart with fewer than
REEL_SESSION_BARS_PER_DAY (4) bars per calendar day (reelBarsPerDay) now opens
on the previous + current HALF-YEAR (`sessionUnit`: 1 Jan to 1 Jan on 24 Oct),
~760 slots on the EU indices and ~500 on SOX; 24h feeds keep the two quarters.
Decided from the bundle, not a market list, so stocks follow too. Test:
stock_view_test.cjs.

2026-10-24 OPAQUE iOS STATUS BAR: index.html only. User, after updating iOS:
the header (main screen) and the full-screen chart's title row looked blurred
and dimmed under the clock. Nothing in the app blurs its own header; the
status-bar style was `black-translucent`, which draws the page under the
clock, and iOS lays its own blur band over that area. Now `black`: iOS draws
a solid black strip and the page starts below it (safe-area-inset-top goes
to 0, which the existing env() paddings already handle). Trade-off: the
white full-screen chart has a black strip above it. Untestable off-device.

2026-10-22 DAILY YEAR FRAME ON EVERY MARKET: app.js v523. User, off
CHINAH/CHINA50/CHINA_NET/SA40 Daily: "This is how we do daily". Every Daily
chart opens on last year's line to two year lines ahead (2025 to 2028 on 22
Oct), priced 'all' (candles, overlay MAs and drawings, each held to 2.5
bar-ranges). Was: stocks the 2025-2029 term with 0 at the bottom ('zero'),
indices the 2025-2029 term ('all'), crypto 2025-2028 with 0 forced on
('allzero'), forex/commodities 2025-2028 ('all'), rates no frame. 1H, 4H and
Daily now live in one table, REEL_FRAME_VIEW; reelOpenSpec no longer looks at
the market. 'zero', 'allzero' and REEL_ZERO_FIT_FOOT are gone. A saved view
still wins. Tests: stock_view_test.cjs, chart_framing_checks.cjs.

2026-10-22 1H PRICE SCALE CENTRED: app.js v522. User, off TXN/ANET/AMKR 1H
against their saved GOLD: "Look at the 1 h again and fix. Yours not right" —
the price scale. 1H's 'all' fit (v521) pulled W500/M50/D500 and drawings
into view, squashing the candles to ~1/4 of the height and pinning them to an
edge (TXN at the top). 1H now opens 'centre': the last close in the middle,
the bars' furthest edge at REEL_CENTRE_PRICE_FILL (0.6) of the way out, so
the candles take about a third of the height (GOLD 36%, ETHUSD 36% in the
user's saved views). Overlay MAs and drawings take no part in it and are not
named as off-screen. The month window and 4H ('all') are unchanged. Tests:
stock_view_test.cjs, chart_framing_checks.cjs.

2026-10-22 1H MONTH FRAME ON EVERY MARKET: app.js v521. User, off ETHUSD 1H:
"do the same to all 1h charts like this" (after the 4H quarter frame). Every
1H chart opens on the previous + current MONTH (REEL_INTRADAY_VIEW, which
now holds 1H and 4H): the previous month, the current one running into blank
future up to the next month line (1 Sep to 1 Nov on 22 Oct), price 'all'.
Replaced: stock 1H previous + current quarter ('ov' fit), index 1H ~3 weeks
before the quarter line (`lead`), crypto/forex/commodity 1H 30 days back /
35 ahead ('upper'). The `back`/`ahead`/`lead` frame options and the 'upper'
fit (REEL_UPPER_FILL/HEAD) went with them. A saved view still wins. Tests:
stock_view_test.cjs, chart_framing_checks.cjs.

2026-10-22 4H QUARTER FRAME ON EVERY MARKET: app.js v520. User, off
PLATINUM/ETHUSD/LINKUSD/USDX/US100/IT40/NETH25/FRA40/SPAIN35: "for the 4h
time frame for all instruments let the frame look like this". Every 4H chart
now opens on the previous + current QUARTER (REEL_4H_VIEW, checked first in
reelOpenSpec): the shaded previous quarter, the current one running into
blank future up to the next quarter line (1 Jul to 1 Jan on 22 Oct; 1 Oct to
1 Apr in January), price 'all'. That was already the crypto/forex/commodity
4H frame. Stocks opened on a half-year with bars at half height ('wide',
removed with REEL_WIDE_PRICE_FILL), indices on a half-year, and rates on
five months. A saved view still wins.
Test: stock_view_test.cjs.

2026-10-21 CHANNEL DIVISIONS UNLABELLED: app.js v519. User: "Remove the labels
on the channel". The ten divisions (`div`) draw their dotted lines only; the
0%..100% text from v518 is gone. Ladders keep their labels. Test:
drawing_toolbar_checks.cjs.

2026-10-21 CHANNEL TEN DIVISIONS + LADDER 0%..100%: app.js v518 / style.css
v375 / drawing-toolbar.js v4. User: "Make the channel the same way [as the
percentage lines] with the 10 divisions but have a switch to turn the divisions
on and off. When done fix the horizontal percentage lines to also have 10
divisions and not 9". Channel: a `÷10` switch in its props row stores `div:
true`; on, the band between the edges is cut into ten by dotted lines in the
ladder's style (`.reel-ladder.reel-ch-div`), labelled 0% (bottom edge) to 100%
(top), the 50% line being the existing midline. Off stores no field and is the
default, so seeded and saved channels are unchanged; divisions on are alert
levels like a ladder's lines. Ladder: eleven lines, 0%..100% (was ten,
10%..100%). It starts FROM 0 (user: "make sure they start from 0 and not
10%"): p1, the first line, is now 0% and p4 the 30% line, so a saved ladder's
first line reads 0% where it read 10%, every label drops by 10 and a 100% line
is added on top (reversed ladders read 0% at the top). A new ladder puts 0% on the lowest
low and 100% on the highest high; stacks are ten steps each
(`ladderKRange`/`ladderPct`). Tests: drawing_toolbar_checks.cjs,
stock_view_test.cjs.

2026-10-21 PR VALIDATION BEFORE MERGE: deploy-app.yml now also runs on pull
requests. User: "I like the idea of testing before merging". Golden on a PR
missed failures the deploy run's engine and mobile browser steps catch (e.g.
10-17 18:31 browser, 10-19 #34 engine): they surfaced only after merge, with
main broken. PR runs stop before every refs/heads/main step, skip the Pages
preview (no secrets) and use a per-PR lock, so they never queue behind or
block a data publish. Live-only failures (10-17 #14/#16 "Verify the live
app") are not caught by this; they need their own look.

2026-10-21 OTHER MARKETS SPLIT BY MARKET: app.js v517 / chart-preferences.js
v4 + sync Worker. User: "Why does the swap for oil affect crypto? Oil should
stand alone" and "Fx, crypto, commodities, stocks and brent as energy".
'other' held Brent, crypto, currencies and metals under one time grid and one
swap. It is now energy (WTI, BRENT, NGAS, HEATINGOIL, GASOLINE), commodities,
crypto and currency (`reelGridScope`), each with its own grid (`energyGrids`,
`commodityGrids`, `cryptoGrids`, `currencyGrids`) and swap (`flipBy[scope]`).
They read the 'other' choice until set (`chartPreferences.fromOther`), so
nothing moved. Stocks and indices are unchanged; rates stay in 'other'.
Release the sync Worker with this UI.

2026-10-20 CHANNEL LINE WEIGHT: app.js v514 / style.css v372 / drawing-toolbar.js
v3. User: "an option to make the channels thin, thick and thicker … channel
only", not the time grids. A channel's props row has a three-button weight
group beside Dotted/Dashed (`data-act="draw-weight"`, v 1/2/3). Thin is the
old weight and stores no field; thick/thicker store `weight: 2|3`, rendered as
`.is-w2`/`.is-w3` on the edges and midline (dots and dashes both scale, and the
selected weight stays heavier). Linked copies carry it like any other field.
Test: drawing_toolbar_checks.cjs. Also: chart_framing_checks.cjs retries the
grip bounding boxes — the grips are rebuilt on every repaint and a read right
after a drag could land on the swap (the null-box race that failed deploys).

2026-10-20 OVERLAY COLOURS: app.js v513 / style.css v371. User: the Daily MA
overlay and the chart's own three MAs were "hard to distinguish" — both took
black rising / red falling, and only dash vs dot told them apart on a phone.
Now the Daily overlay is one colour, BLUE (`--reel-ov-d` #2563eb), and Weekly
one colour, ORANGE (`--reel-ov-w` #ea580c), whichever way they slope, their
projections too (`OV_COLOUR` → ribbonSvg/projSvg `colour`). Dashes unchanged
(the user declined solid). Monthly and the chart's own lines keep black/red by
slope. Labels stay black.

2026-10-19 DRAWINGS: CHOOSE THE TIMEFRAMES (user: "choose where my drawing
tools show on which time frames"). app.js v512 / drawing-toolbar.js v2 /
style.css v370. The selected drawing's More panel has a "Show on" row, one
switch per chart timeframe (1H 4H D W M). Default: its own chart only — an
ordinary unlinked drawing, as before. Any other set makes it a LINKED drawing
(the 2026-09-26 `link` copies, kept in step by channelLinkSync) with `tfs`
naming where it is drawn; switching back to its own chart alone unlinks it and
removes the copies. At least one timeframe stays on. drawShownOn(d, tf) is the
one rule: unlinked → its chart; linked with `tfs` → those; an old link without
`tfs` → everywhere but Daily (unchanged). Hidden copies are kept, not drawn,
left out of the price fit and of line alerts. tests/drawing_toolbar_checks.cjs.

2026-10-19 CRYPTO PRICES FROM THE EXCHANGES (user: prices should match
TradingView; "indices, crypto for now"). Every crypto download — Daily, 1H,
5m and the whole-history Weekly/Monthly pull — comes from the exchange the
user's TradingView chart reads: Binance (52 USDT pairs) and Coinbase (BTC,
ETH, LINK), not Yahoo. exchange_feed.py; hooked in at
data_fetcher._full_download, so engine, caches and charts are unchanged.
- The pair comes from tv_symbols.TV_BY_NAME (moved out of webapp/server.py
  so the data layer can read it): MATIC reads BINANCE:POLUSDT, FTM
  BINANCE:SUSDT. tests/exchange_feed_test.py pins every crypto instrument to
  its TradingView pair.
- Binance through data-api.binance.vision: api.binance.com answers HTTP 451
  to the US GitHub runners (probed 2026-10-19). Volume is QUOTE volume
  (USDT/USD), like Yahoo's crypto volume.
- `<cache>.source` names the feed that wrote a cache; when it differs from
  the ticker's current feed the next fetch REPLACES the cache instead of
  appending (no Yahoo/exchange splice). Yahoo caches carry no file.
- Live quotes: quotes.json `y` is 'BINANCE:XRPUSDT' / 'COINBASE:BTCUSD' for
  crypto; the cron Worker's /live routes those to the exchange (one Binance
  request for all pairs) and the rest to Yahoo. tests/live_worker_test.mjs.
- tools/check_exchange_feed.py (deploy validation, live network) fails the
  release if any pair stops answering at 1d/1h/5m.
- INDICES next: OANDA (user's choice) once OANDA_API_TOKEN / OANDA_ACCOUNT_ID
  are repository secrets; TradingView index symbols then repoint to OANDA:.

2026-10-19 Weekly and Monthly charts back: app.js v510 (freshness v5,
trend-context v2, grid-geometry v3). User: "add back weekly and monthly chart
but weekly run every Monday and monthly between 3-5" (the 3rd-5th), then "go
back further ... these need not run with the daily and hourly runs" and "we
will need the monthly overlay on weekly". CHARTS ONLY — `chartOnly` rows W/M in
app.js `TIMEFRAMES`, buttons #tfBtnW/#tfBtnM; no signals, markers, alerts or
`w_`/`m_` columns; `config.TIMEFRAMES` untouched.
- OWN JOB, not the hourly publish: .github/workflows/publish-htf.yml (GitHub
  cron 00:35 UTC — Mondays for W, the 3rd-5th for M; workflow_dispatch for
  either) runs tools/publish_htf.py. It downloads each instrument's WHOLE Yahoo
  daily history (period='max', fresh every run so adjustments are current),
  falling back to the read-only-restored Daily cache, builds
  chart_feed.weekly_bundle / monthly_bundle and uploads chart/<W|M>/<cid>.json
  plus chart/<W|M>/index.json (its own name -> chunk map, no-cache). The hourly
  build_chart_feed never builds W/M and chart/index.json says nothing about
  them. Its own concurrency group: in swingpulse-publish a waiting run is
  dropped when an hourly one queues behind it. Refuses to publish below 60% (W)
  / 50% (M) coverage. Every chunk id is written, empty ones too, so the stale
  pre-removal W/M chunks on R2 are never served.
- Bundles: closed periods only (main._resample_weekly/_monthly), stamped on
  the period START (Monday / the 1st) because the app places bars, year lines
  and overlays by start time; scaled like Daily. W carries 1300 bars (~25y), M
  1200 (all). Weekly carries its own Monthly overlay MAs (`mo`, _htf_mas over
  the whole history); app.js ovOwnHtf/OV_OWN_HTF draw them from the Weekly
  bundle and ovOtherTf only loads the Daily chunk for Daily lines.
- App reads W/M only through their own index (reelLoadTfIndex/reel.tfIndex),
  never the shared map. Opening views (REEL_SLOW_VIEW, every market): Weekly
  four terms 2013-2029, Monthly all history to 2029, price 'all'. Grid:
  Weekly and Monthly are DIVIDED BY ADMINISTRATION TERM, every line equal
  and light — no year lines, no bold lines (user: "the divisions of the
  weekly and the monthly are divided by administration and not by year. All
  must be equal"). This is the grid division 'T' (chart-preferences choices,
  one part per four-year term from 2025; default for W and M; offered on
  D/W/M only; the sync worker accepts it). Daily keeps its year grid with
  bold term lines. chart-preferences v3, grid-geometry v5, app.js v511.
  Labels are now
  thinned by their width (LABEL_MIN_GAP still the minimum). Header context on
  W/M is the Daily main trend only.
- Tests: tests/htf_feed_test.py, plus W/M cases in time_grid, stock_view,
  freshness, trend_context, browser_fixture and app_smoke.

2026-10-18 filter dropdowns: app.js v509 / style.css v369. Watchlist and
Charts filters (user: "app friendly and beautiful, not clutter", then "neat
drop down designs that fit" after a bottom-sheet try felt clumsy) are ONE
row of small dropdown buttons (.fdrop-btn) under the search field. A set
button turns gold and shows its value in place of its name ("▲ Up", "+1" for
a second choice); × resets. Menus (.fdrop-menu) live at body level
(#wl2Menus / #reelMenus) so the scrolling row cannot clip them; app.js
places each under its button (fdropPlace). data-fdrop-autoclose menus close
on a pick. Charts option ids and handlers are unchanged (#reelScopeOpts
etc.), grouped as Show / Class / Trend (main + 4H) / MA (order, clusters,
near MA) / Sort (sort + range); #reelReset is the × and #reelCatChips gained
an "All classes" row. Watchlist: lists are tabs; Class, Trend, Clusters and
Sort are dropdowns (data-wl-cls/-trend/-relation/-sort; the old Sort select
is gone) and × resets them all. buildReel now syncs the buttons on an empty
result too.

2026-10-18 index 4H/Daily + forex/commodity views: app.js v508. Index 4H =
stock 4H half-year frame, index Daily = stock Daily 2025-2029 term, both price
'all' (off the user's US100/RUSSELL/NETH25/IT40). Forex and commodities
(assetClassOf Currency/Commodity, REEL_FXCOM_VIEW) were left to us: they take
the crypto frames (1H 30d/35d 'upper', 4H quarter 'all', Daily 2025-2028)
but Daily is 'all', not 'allzero' — a 0 line would flatten a currency. Rates
and anything else still open the old way.

2026-10-18 index 1H view: app.js v507. Indices (reelGridScope 'indices') on
1H open from ~3 weeks before the current quarter line to the next quarter
line (REEL_INDEX_VIEW lead 0.23 of a quarter; 10 Sep to 1 Jan on 18 Oct),
anchored to the lines. Price 'all' (candles + overlay MAs + drawings), as
crypto 4H/Daily. Off the user's US100/RUSSELL/BCHAIN_NFT/CHINA_NET/EV_INDX/
FAANGS_10 screenshots.

2026-10-17 saved-view fix: app.js v506. reelMaxBars(bundle, name) allows at
least the opening view's slots (its blank future): a stock 1H quarter frame
(~896 slots) is wider than the ~880 bars carried, and capping zoom and saved
views at the bar count shrank every restored 1H view. The browser framing
check now drags price AND time before Save and asserts both restore.

2026-10-17 crypto 4H/Daily views: app.js v505. Crypto 4H opens on the
previous + current quarter (as stock 1H); crypto Daily on last year's line to
two year lines ahead (2025-2028, REEL_CRYPTO_VIEW years [1, 2]). Price 'all'
(user's choice, off BTC/AVAX/BCH/BNB 4H and ETH/BNB/BTC Daily): candles +
switched-on overlay MAs + the chart's drawings across the window
(reelDrawingRange: channel/trend ends and edges, ladder stack, levels), each
side held to 2.5 bar-ranges beyond the candles, 5% margin; Daily ('allzero')
always includes 0.

2026-10-17 crypto 1H view: app.js v504. Crypto (assetClassOf 'Crypto') on
1H opens on the last 30 days of candles plus 35 days of blank future
(REEL_CRYPTO_VIEW, via reelOpenSpec/reelStockView). Price 'upper': candles and
switched-on overlay MAs fill the upper 45% with 8% headroom, the lower half
left empty; an MA counts only up to one bar-range beyond the candles. Measured
off the user's DOT/DOGE/DASH screenshots.

2026-10-17 stock 4H/Daily views: app.js v503. reelQuarterView became
reelStockView (REEL_STOCK_VIEW table). Stocks open on: 1H previous + current
quarter (overlay-MA fit, capped); 4H previous + current half-year, centred on
the close with bars at ~half the height (REEL_WIDE_PRICE_FILL 0.55, off the
user's RAND/PHIA/NN_NL screenshots); Daily the current four-year term
(2025-2029 admin lines), price from just below 0 to twice the highest high
(user's choice, off BE/WKL). Test: tests/stock_view_test.cjs (was
quarter_view_test.cjs).

2026-10-17 price-fit cap: app.js v502. The 1H stock opening fit to overlay
MAs may grow the price frame to at most REEL_OV_FIT_CAP (2) times what the
bars need, so candles keep at least half their height; a line left outside is
named at the plot edge ("M50 62 ↓ off-screen", reelChartSvg).

2026-10-17 1H stock quarter view: app.js v501 / grid-geometry.js v2. A 1H
STOCK chart (reelGridScope 'stocks') opens on the previous quarter's start to
the NEXT quarter line, the current quarter running into blank future
(reelQuarterView; the blank is a default pan in reelPanOf, so zoom/pan work
from it). Quarters come from gridGeometry.yearFrame, the same frame as the
permanent Q lines, so the frame lands on them and moves each quarter. Opening
price fit also includes the switched-on D/W/M overlay MAs in view
(reelOverlayRange) until the reader zooms or pans. A Range pill or saved view
overrides it. Test: tests/quarter_view_test.cjs (now stock_view_test.cjs).

2026-10-17 app review fixes: app.js v500 / freshness.js v4 / sw.js + sync
Worker. Push: turning notifications off removes only that device's
subscription (DELETE ?endpoint=); the app re-sends its subscription on every
start, renewing the Worker's 90-day TTL; subscribe validates JSON and only
accepts browser push-service HTTPS endpoints. Two macro events on one day get
separate notification tags. Auth: an account is claimed only at POST
/sync/auth and only while it holds no saved work; each wrong password writes
its own `fail:<user>:<id>` key (the old single counter lost parallel
guesses), with a `fail:<user>` flag so a correct request costs one read, not
a KV list. Forex open/closed follows New York time (Sun-Fri 17:00), not fixed
22:00 UTC. A forming 1H/4H candle whose hourly feed has gone quiet closes with
its last hourly bar (`chart_feed._attach_forming`), so a finished session no
longer reads "Still forming". Release the sync Worker with this UI.

2026-10-17 grid swap per market: app.js v499. "Swap shaded gaps" is kept per
market group (stocks / indices / other) on each timeframe, matching the time
grid it shades (`tfOverlay.shade[tf].flipBy[scope]`, read via `gridFlip`). The
old per-timeframe `flip` is what every market inherits until swapped. Shading
on/off, strength and colour stay per timeframe. Device-local, like overlays.

2026-10-17 sync fix: app.js v498 + sync Worker. Notes now sync note by note
on per-note timestamps (`notesMod`, deletion = stamp without text), merged on
every pull and before every push, like drawings. Before, the newest WHOLE
notes map won, so a device that had not pulled wiped another device's edit.
Unstamped notes from older data or a cached older app keep the old rule only
for themselves. Note edits set the unsent-work marker and are resent on start
and on reconnect (`online`); the local sync mark moves only on a confirmed save.
Release the sync Worker with this UI.

2026-10-16 prepared market-specific time grids: app.js v497 / style.css v368,
chart-preferences.js v2 / saved-work.js v2. Stocks (Equity), stock indices
(Index excluding Rates), and other markets independently remember M/Q/H/Y for
each timeframe. The chart's instrument selects the group in cards and full screen;
the grid menu names that group. Existing choices are copied once on upgrade.
Preference v2 keeps `grids` for other markets and adds `stockGrids`/`indexGrids`,
with independent timestamps, sync merges and backup restore. Old clients cannot
erase the new groups. Equal grid geometry and permanent reference lines remain.
The percentage price-axis control and formatting are removed; old enabled
settings are ignored. Numeric price labels remain. No market-data rebuild or
additional Yahoo requests are needed; release the sync Worker with the UI.
The grid menu uses a light chart-matching surface, subtle borders/shadow and
neutral readable captions; amber remains the selected-control colour.

2026-10-15 prepared chart cleanup: app.js v496. Automatic buy/sell triangles,
B/S labels and MA-cross annotations are no longer drawn over candles on chart
cards, full-screen charts or exported chart images. Signal data remains available
to Alerts and filters. User-placed drawings and buy/sell marks remain editable.

2026-10-15 prepared compact chart header: app.js v495 / style.css v366.
Full-screen charts use two short rows: ticker/timeframe and essential controls,
then Daily main trend, the selected timeframe's direction and data update age.
The information row opens the full instrument name, MA-cluster levels and exact
bar/quote/publication times over the chart without reducing the plot's height.
Overdue and failed update warnings remain visible when collapsed. Previous-chart
and sharing actions are under More; marking, bookmark, grids and Close stay direct.
Saved framing, drawings, chart data and the hourly update schedule are unchanged.

2026-10-15 prepared UI fix: app.js v494. Unsaved 1H/4H/Daily frames centre
the latest visible close and fit the visible swing, without stretching to
distant moving averages. Full-screen auto-fit uses its own plot; it no longer
multiplies the automatic price range by the card-to-screen height ratio.
For wholly nonnegative history, automatic framing stops at zero if centring
a large decline would otherwise add empty negative-price space (ETH Daily).
Saved and manually adjusted frames retain their chosen price-per-pixel and
position. Time windows, drawings, overlays, equal grids and signals are unchanged.

2026-10-11 prepared release (not yet published): app.js v493 / style.css v365.
The shared workflow is Daily main trend, 4H swing/setup, and linked 1H entry
context. Main trend uses the completed Daily close against Daily MA500 on
every tab; it does not follow the selected chart timeframe or MA order.
`workflow_signals.py` defines `daily500-4h-v1`: Daily and 4H B1/S1 crossings
plus compatible native pullbacks. Daily trend changes rank first. A confirmed
4H D50 crossing can identify a minor swing before the native 4H MA500 crosses;
an opposing Daily direction never automatically suppresses that setup.

`webapp/setup_context.py` supplies causal completed D50/250/500, W50/250/500,
and M50 references, distances and closed 4H/1H crossings or rejections.
Weekly and Monthly periods have equal standing as setup levels. A cluster
can consist of Weekly/Monthly levels without Daily. Cluster width is adjustable
at 0.25, 0.5 or 1 Daily ATR (14); the whole zone must fit that width. Missing
history is unavailable, never replaced with a shorter average. Display-only
forming/projection values cannot confirm a signal. Grids and drawn lines stay
available as context; no new automatic timing/line priority weights are implied.

`webapp/trend_context_feed.py` and `trend-context.js` share the context across
Watchlist, Charts, Alerts and Market. Prefer the latest full-precision Daily
chart context over an older row summary. Signal ledger IDs and statistics carry
the new rule version; legacy outcomes are excluded from new-rule performance.
`backtest.py` defaults to the production Daily/4H workflow and writes its own
confidence map. Run the workflow replay/tests when changing these rules.

Every full `publish.build_data()` now runs `tools/validate_workflow_release.py`
before upload. It requires new-version signal rows, matching completed context,
4H reference coverage and versioned ledger statistics. The app-release workflow
must rebuild/validate data before publishing the v493 screens. Hourly Yahoo
fetches, forming-candle display, drawing/grid persistence and data-update/calendar
push notifications remain as before; individual trade push alerts are not added.

2026-10-10 release: app.js v492 / style.css v364 / freshness.js v3.
1H and 4H bundles carry a separate `forming` OHLC/MA snapshot from the existing
hourly cache. The renderer appends it only for display and labels it Still forming
(Awaiting final update after its close time). Completed arrays remain unchanged
for signals, alerts and channel trends. No extra scheduled Yahoo fetches.
The user approved the working LINKUSD preview for deployment. Golden engine,
forming/closed-bar separation, refresh, local-time and equal-grid checks passed.

2026-10-10 UI update: app.js v491 / style.css v363 / freshness.js v2. Intraday
chart freshness and axis labels share the device's local timezone and say local.
Daily bar labels retain their market-session date. Full-screen footer controls
sit 18pt lower on an iPhone with a 34pt bottom inset, returning height to the
chart while retaining clearance above the home indicator. Grid geometry is unchanged.

2026-10-10 UI update: app.js v490 / style.css v362. The main header stays on one
row on phones. The compact publication timestamp opens full freshness details;
failed and overdue states remain visible. Screens with their own timeframe
filters no longer reserve a header row for static captions. Charts retain the
global 1H / 4H / Daily switch. Refresh, calendar, backups and user remain accessible.

2026-10-10 release: app.js v489 / style.css v361.
Quote timestamps, latest completed-bar timestamps (bar start), and successful
dataset publication timestamps are shown separately. Regular-session status is
only inferred for known equity/currency markets, never from an old quote alone.
The Cloudflare schedule runs at :05 every hour, 24/7 including weekends, with a
:35 backup that dispatches only if no run was created in the last 45 minutes.
Dataset warnings use a 90-minute limit at all times; failed updates show immediately.
These rules supersede the historical 32-hour notes below.

Per-user grid choices now use `sp-chart-prefs__<user>`, independently timestamped
per timeframe and merged with authenticated sync. Legacy browser-only choices
migrate with timestamp zero so they cannot overwrite newer work. Drawings batch
for five minutes (previously four hours); Done, Sync now, leaving Charts, or
backgrounding flush sooner. Existing local save and dirty-marker retries remain.
The Worker merges charts independently and retains its previous synced copy.

Saved work offers JSON download, import preview, explicit restore, and five local
recovery copies. Restore first saves the current work and writes local storage
transactionally. Backups exclude authentication credentials. Drawings, notes,
watchlists and grid choices sync; views and overlay settings are backed up but
remain device-local. Items 3 (timeframe feature consistency) and 4 (atomic market
dataset publication) have deliberately not been changed.

Frontend modules live in `webapp/static/js/modules/`: data-client, freshness,
live-prices, chart-preferences, grid-geometry, drawing-icons, drawing-toolbar and
saved-work. They are loaded in order by the template before app.js. Keep static
market-data URL strings in app.js for publish.py's existing rewrite. app.js still
coordinates the app and chart renderer; this is a focused extraction, not a full
rewrite. Sync merging is isolated in `sync-worker/src/saved-work-store.js`.
Tests cover real two-device browser syncing, offline recovery, backup restore,
toolbar interaction, equal grids, freshness rules and authenticated Worker routes.

2026-10-08 UI update: app.js v483 / style.css v357 remove W, keep ordinary
year lines uniform, add permanent equal quarter markers on 30m/1H and equal
four-year administration markers on Daily. The selected grid controls shading;
permanent references remain across M/Q/H/Y choices. UI-only pushes skip market
data regeneration while retaining code/browser and live validation.

2026-10-08 UI release: app.js v482 / style.css v356 add the saved
W/M/Q/H/Y switch inside the Grid menu of every chart and expanded chart. One selection per timeframe
applies across its instruments; 52/12/4/2/1 equal year parts use a uniform
whole-bundle bar spacing, including through year boundaries. Browser storage
key: `swingpulse-grid-divisions`. The same release bounds price/data/chart
requests and refreshes an expanded chart's bundle after a dataset reload.

2026-10-09 UI update: app.js v484 retires 30m across app controls, filters,
alerts and currency focus. Saved 30m selections migrate to 1H. Only 1H and
Daily are offered; historical market data and drawings remain stored.
Quarter references stay permanent on 1H and administration references on Daily.

2026-10-09 UI update: app.js v485 restores 4H as a chart timeframe from
completed hourly-source four-hour bars. Chart feed and channel trends now
include 4H on every regular publish; each timeframe saves its own equal grid.
Initial release publishes validated 4H-only data from the hourly cache before
exposing its controls. Active Charts timeframes: 1H / 4H / Daily.

2026-10-09 UI update: app.js v486 / style.css v358 make 4H yearly references
permanently bold dotted across every M/Q/H/Y grid choice. Year spacing remains
equal. 1H quarter and Daily administration references remain in place.

2026-10-09 UI update: app.js v487 / style.css v359 compact the drawing toolbar.
Choosing a tool collapses it; selected drawing handles remain active. The strip
keeps Undo, Expand and Done; More contains Background and less-used actions.
Browser smoke tests exercise collapse, handle dragging, history and Done.

2026-10-09 UI update: app.js v488 / style.css v360 add Lock/Unlock to the
selected-tool strip and make drawing toolbar buttons monochrome. Lock keeps
the panel collapsed and uses existing per-drawing save and history behavior.
Drawing icons share a 24-unit outline style with distinct SVG Buy/Sell markers.

## Per-version notes (was CLAUDE.md "Current Versions")

> **This section had drifted 18 versions behind the code** (it said v237/v214
> while index.html served v255/v226) and the Event Calendar section above
> described a state the previous commit had already replaced. If you change the
> front end, change the number here in the same edit — this file is loaded into
> context at the start of every session, so a stale line here is a wrong premise
> for everything that follows.

- `app.js` — **v359** (v359 — the drawing batch's clock goes **30s → 4 HOURS** (`SYNC_DRAW_HOLD_MS`), user's call: they work phone-only, where `visibilitychange`→hidden fires on every swipe-away, so the FLUSHES are what save and the clock is only a backstop for a session left open for hours. A reload throws the pending timer away, so `channelSave` now sets a dirty marker (`sp-draw-dirty`, namespaced) and `syncCatchUpDrawings()` sends one catch-up push at start when it is set; any push clears it. Measured: 2 edits → 0 writes, 1 on swipe-away with keepalive, and a killed session pushes once on restart. v358 — **drawing saves are BATCHED** (`syncPushDrawings`, `SYNC_DRAW_HOLD_MS = 30000`). Cloudflare blocked KV writes on 2026-09-19: the free tier is 1,000 puts/day and every sync save costs TWO (the blob + its `:prev` backup), while `channelSave` fired on every finished drag, colour tap, lock, bold, add and delete — hundreds in a chart session. Drawings now ride a 30s THROTTLE (not a debounce: a debounce keeps slipping while you draw), flushed on leaving the Charts tab (`doTabSwitch`), on `visibilitychange`→hidden and on `pagehide`, the last two with `keepalive` and skipping the merge-read (`syncPushNow(intentional, quick)`) because a closing page kills an in-flight read. Stars and notes are unchanged at 800ms. Measured: 6 edits → 0 writes, one save at exactly 30s, one on tab switch. Nothing is at risk while the clock runs — `channelSave` writes localStorage synchronously; only the OTHER device waits. **Data runs never write KV** (the push fan-out only lists and reads), so cutting a cron does nothing for this limit. v357 — **vertical line drawing tool** (`kind: 'vline'`, stored `{t}` — a DATE, so it lands on the same moment on every timeframe; date printed at the top, one handle drags it bar by bar) and a **Bold switch on horizontal and vertical lines** (`DRAW_BOLDABLE` = entry/hline/vline; `.reel-ch-edge.is-bold` in style.css v289). Tool row fits 390px. v356 — **10m OPENS on one calendar month and 4H on one calendar year, on every switch** (user, 2026-09-19), via `reelDefaultBars` / `reelBarsInSpan`, measured off each bundle's timestamps. Reverses the 120-bar 10m window (v344) by the user's explicit call — a month of 10m is sub-pixel candles on 24h instruments; zoom in to read them. 10m zoom-out cap stays a month + 10 days. v355 — **10m zooms out to exactly ONE MONTH AND TEN DAYS** (`reelMaxBars`, `REEL_TEN_MIN_MAX_SPAN`), measured off the bundle's timestamps, and the zoom override is cleared at the timeframe's OWN default (`reelDefaultBars`) — it compared against 520 everywhere, so zooming 10m out past 520 bars snapped it back to 120. **4H carries up to 2,190 bars** (`chart_feed.BARS_BY_TF['4H']`, was 520 = the window, so there was nothing to pan back into); opens on 520 as before; an equity ships its whole ~1,120-bar hourly cache and its oldest ~500 bars carry no MA500. Data change — lands on the next CI run. v354 — **10m grid is MONTH lines only** (user call 2026-09-19, over the day lines of v344): lines on the first bar of each month plus two projected months ahead (`REEL_FUTURE_MONTHS`); the 120-bar window stays, so a month line shows when you pan or zoom to the 1st, and the axis end-stops carry weekday, day, month and time ("Thu 17 Sept 14:30"). **4H grid is the year cut into TWO equal parts** (`REEL_YEAR_PARTS`, mode `'half'`), labelled "Jan 2026" / "Jul 2026" — same bar-measured construction as the v351 quarters. v351 — three fixes to the 4H grid and the seeded channels, all from the user's own chart. (1) **The quarter grid is A YEAR CUT INTO FOUR EQUAL PARTS**, not the calendar's quarters: `reelTimeGrid` takes the two 1-January boundaries around each year, measures the gap IN BARS and drops three lines at its exact quarter points. Calendar quarters cannot land evenly however the bars are fixed — Q1 is 90 days with three US holidays in it, Q4 is 92 with two — and the eye reads that as a mistake. Measured after: gaps of 249.1 and 249.1 viewBox units, against 206/200/203 before. A line now sits within a day or two of the calendar quarter, which is why the labels name the MONTH rather than claiming a Q. The separate future-quarter projection and `REEL_FUTURE_QUARTERS` are gone — the year division emits its own projected lines. (2) **Seeded channels are BOUNDED to their leg** (`clipL`/`clipR` on the drawing, honoured by `reelChannelSvg`): two auto channels at full panel width put six long dotted lines across the price in the ribbon's own ink. The developing one still runs to the right edge — where a trend projects is the point of it. Hand-drawn channels carry neither flag and are unchanged. (3) **The rails hold the RIBBON as well as the bars** — highs and lows alone left MA500 outside the channel (measured: rail at 63.85 while MA500 ran near 55). The cost is stated: on ALL_AX 4H the up channel is 29.75 wide against a 22.74 visible range, because MA500 lags ~15 points behind price in that rally. v349 — **the two seeded channels are fitted to the SWING LEGS**, not to slices of the window: one on the developing trend, one on the trend before it, which is how the user draws them (read off their own ALL_AX 4H chart, 2026-09-18). `reelSwingLegs` takes the window's highest high and lowest low as the boundary and then asks ONE question — has the move since that last extreme given back **half** of the leg before it (`RETRACE_NEW_LEG`)? Measured on the bundles the user had drawn on: ALL_AX 30%, GOLD 44%, BTCUSD 21% → pullback, the leg still stands; US100 60% → a new leg, and it is the one running. A ZIGZAG WAS TRIED FIRST AND WAS WRONG: at any threshold tight enough to be useful it broke ALL_AX's rise in two at the August high, which is exactly what the user had not done. The daily trend regime was wrong for the opposite reason — BTCUSD reads DOWNTREND since Nov 2025 while its 4H window is a 22k rally (the established_trend latch). `reelChannelForLeg` fits each leg a least-squares spine through its closes and pushes the edges out to the furthest high above and low below, so the leg sits inside its own channel; anchors are stored at the leg's own ends and the renderer extends the lines across the panel. Verified on ALL_AX 4H: developing UP 18 Mar 44.65 → 5 Aug 66.60, previous DOWN 11 Nov 60.06 → 18 Mar — the user's two channels. v348 — **every chart opens with TWO channels, on every timeframe** (user request). `reelSeedChannels` fits one to the whole window and one to its last third — two built the same way would sit exactly on top of each other, one drawing wearing two outlines. They are NOT in the store: a chart you merely scrolled past must not write drawings, because that store syncs to every device and every write to it is an undo step. `channelSeeds` (in memory) holds them, `channelsFor` falls back to it, and they are COMMITTED BY REFERENCE the moment the chart is edited — `setActiveIdx` covers every drag and tap, and the props-row dispatcher commits on `DRAW_MUTATING_ACTS` before running the action. That second path is not belt-and-braces: without it Delete silently did nothing (`clearChannelFor` returns early on a chart with no stored list), a colour or lock was written to an object nothing saves, and adding a drawing built the stored list from scratch and took both seeded channels off the chart. **An empty stored list now means "deliberately cleared"** and no longer seeds — `clearChannelFor` leaves the key behind, `expandChannelStore` keeps empty arrays it used to drop, and the sync merge applies an empty remote list instead of deleting the key. Verified: 2 channels on every painted card on D/4H/W, `sp-channels` absent after scrolling the reel, a drag committing both, delete stepping 2→1→0 and surviving a reload. v347 — quarter grid labels are MONTHS, not Q-names: `reelQuarterLabel` prints "Jan 2026" where it printed "Q1 2026". The line marks one of the four equal parts of the calendar year and the month it starts on is what a date is read against; "Q1" also reads as a FISCAL quarter, which these are not. **NB the lines are not equally spaced on screen, and the grid is not why.** Measured on the AAPL/AVGO 4H bundle: 2025Q4 121 bars, 2026Q1 **166**, 2026Q2 124 — a 34% swing, because 4H buckets are anchored to midnight UTC while a US session moves with DST. 14:30-21:00 UTC (winter) straddles THREE buckets and 13:30-20:00 (summer) straddles two, so the same 6.5h session is 3 bars or 2 depending on the month. Equal gaps need session-anchored bars (a 4H bar = half a session), which would also stop those candles matching TradingView's 4H — not done, see the h4-bar-geometry note. v346 — **the 4H quarter grid projects into the blank space, the way Daily's year grid does.** `REEL_FUTURE_QUARTERS` (2) puts the next quarter lines out past the last bar, so a channel drawn into the empty right-hand side has a date against it — Q4 2026 and Q1 2027 on today's AVGO. Projected the DAY branch's way, off the whole bundle's average ms/bar, NOT through `reelBarIndexForDate`: that extrapolates from the last ten bars, which on a 4H frame are four hours apart, so it would project as though the market traded around the clock (the AAPL 2,343-bar trap in the v344 note). A 4H bar is ~14.9h of calendar time on a session-bound equity against 4.0h on a 24h contract, which is why an equity reaches two future quarters and BTC one — `REEL_FUTURE_FRAC` allows 0.9 of a window of blank, ~290 days there and ~86 here, and the x-clamp drops the rest. Also: the two axis END-STOPS can no longer print through each other. Panning forward moves the last bar into the middle of the panel, so on a window carrying one grid label both end-stops landed in the same centimetre ("2026-08-05" through "2026-09-09"); the last bar's date is placed first and joins `drawnLabels`, so the window-start label is dropped by the same overlap test the grid labels get. v345 — **the 4H chart is back, chart only.** One row in the `TIMEFRAMES` table (`chartOnly: true`, prefix `h4_` that nothing reads, TradingView interval 240) and one button in the switch bar; the Charts tab offers 10m · 4H · Daily · 3D · Weekly again. No signal path changed — `SIGNAL_TFS` is still D/W and no `h4_` column exists, so the trend and stack filters borrow the signal timeframe through `withRowTf` exactly as they do on 10m. `REEL_TIME_GRID['4H']` was never removed, so the calendar grid is QUARTERS on it; the window is the standard `REEL_DEFAULT_WINDOW_BARS` (520), NOT a calendar quarter — the 10m lesson in v344 was that holding calendar time constant across instruments is what makes a chart unreadable. v344 — **the 10m chart opens on 120 bars, not one calendar month.** `REEL_TEN_MIN_WINDOW_BARS` replaces `reelMonthWindowBars`. A month of ten-minute bars is 1,172 bars on A2A and 4,300 on BTCUSD against a ~345px plot — 0.29px and 0.08px per bar, which is not a candle, and a whole new session was 11px of change at the right edge of an otherwise identical picture. That is what "the 10m candles never change" was: the data was live to within 12 minutes of the publish the whole time. Now 2.88px/bar. The grid follows the window — `REEL_TIME_GRID['10m']` is `'day'`, not `'month'` (which reversed the user's 2026-09-14 call, made when the window really was a month and a month line really was the sparse one); `reelDayLabel` prints "Tue 16", `reelTradesWeekends` keeps projected lines off days an instrument does not trade, and `reelEndStopLabel` gives the axis end-stops a TIME on 10m, where a 120-bar window on a 24h instrument sits inside one date and both ends read "2026-09-16". The month grid path, `reelMonthLabel` and `REEL_FUTURE_MONTHS` went with it — no timeframe reached them. The bundle still carries two months for panning, and the Range pill still overrides. v322 — the footer button is **Drawing**, and it no longer places anything. `channelToggleEdit` used to drop a default CHANNEL on the chart on the first tap (`if (!channelsFor(name).length) addChannelFor(name, reelDefaultChannel(ctx.b))`), so asking to see the tools left you with a channel to delete — and the button picked one of the four tools for you. It now only opens the tool row (`[data-tools]`, which `reelSyncChannelButtons` shows while `reel.editing` is that card); a drawing is created when you tap the tool you want, which is `channelAdd`'s job. `reelDefaultChannel` is still live — `reelDefaultDrawing` calls it for the channel tool. v321 — **Monthly chart view (`M`, prefix `m_`), one MA: MA50.** Chart-only and marked `chartOnly: true` in the TIMEFRAMES table, which is the first timeframe carrying NO prefixed columns at all (3D and W both have their own). That flag is load-bearing: `effectiveTrend` ends in `item[f('trend_direction')] || ''`, so on Monthly every row would answer NEUTRAL and picking "Uptrend" would empty the reel — `reelFiltered` now runs the trend and stack filters through `withRowTf`, which borrows the signal timeframe on a chartOnly view exactly as the signal scopes already did. Measured after the fix: Monthly Uptrend 425 / Downtrend 212 / Neutral 161, identical to Daily and summing to 798. Why MA50 alone — over 200 sampled instruments, 98% hold the 50 monthly bars MA50 needs and **0%** hold the 250 or 500 MA250/MA500 would need (~21 and ~42 years against a cache whose median is 244 months), so those two would be blank lines on every instrument. `REEL_TIME_GRID` gives M the 'admin' grid like W. v320 — the full-screen chart list **WRAPS**: `chartFullStep` takes the index modulo the list length, so ‹ on chart 1 lands on chart 798 and counts down, and › on the last returns to 1. Both ‹ › buttons lost their `disabled` states with it — a dead button at each end read as broken rather than as "that is the end". The reel behind is now positioned BY CARD (`host.scrollTop = el.offsetTop - host.offsetTop`, the same idiom as `reelRebuildKeepingPlace`/`openChartFor`) instead of `reelStepBy(dir)`, which scrolls exactly one screen and would have scrolled off the top on a wrap, leaving the reel on the wrong instrument once full screen closed. v319 — **drawing tools you can point at.** The footer button is **Draw**, not Channel — it opens four tools and named one of them. Every drawing now carries an invisible fat tap line (`reelHitLine` → `.reel-ch-hit`, `data-di`), so TAPPING any part of a line makes it the active drawing and opens editing: Lock, Unlock and Clear act on the line you just touched instead of on whichever was added last, which is what they silently meant on a chart carrying three drawings. Selecting deliberately does not claim the gesture — no capture, no preventDefault — so a drag that starts on a line still pans. The tool strip is a **white horizontal bar above the trend strip and date row** (it was a dark vertical strip pinned over the price action at mid-height); it is a SIBLING of the chart, so its `bottom` is measured against the whole card and no CSS constant fits both a phone card and a wide desktop one — `reelChartSvg()` sets the exact offset from `L.stripY`, one viewBox unit being `clientWidth/1000` px. Drawings render **white** (`--reel-ch-color: #ffffff` on `.reel-chart`, so the full-screen chart inherits it from the same line; the 10-line ladder included). **Horizontal price gridlines removed** at the user's request: `reelTicks` re-picks its levels whenever the price window changes, so panning or zooming made lines appear and disappear under the price — movement that reads as the chart doing something when nothing happened. The numbers stay in the gutter, which is where a level is read. v318 — full-screen ‹ › and the n/total counter moved to the bottom-right of the footer (`.cf-steps`). v317 — deleted the hidden confidence breakdown and the confidence points in the unshown radar score: their comparisons against 'standard' failed the shape audit whenever a day's fires carried no standard tier, which turned test.yml red on a330e0b. v316 — full-screen chart keeps the trend sentence (`reelTrendlineHtml`, shared with the card) and steps to the previous/next chart in place (`chartFullStep`: ‹ › buttons with an n/total counter, Up/Down keys; the reel behind steps too). New drawing tool **10 price lines** (`kind: 'ladder'`, stored `{p1, p4}`): dotted like the calendar lines, always evenly spaced at p1 + k·(p4−p1)/3, handles on lines 1 and 4 (`l1`/`l4`), refuses a drag that collapses them. v315 — 1H and 4H removed from the timeframe table and the Charts switch; the price-feed warning retired with hourly data. v314 — the trend sentence moved onto chart cards (footer word gone) and a Daily-only **trend strip** under the price (`reelTrendStripSvg`: green/red by the Trends segments, lighter below MA50; `reelLayout` reserves `stripH`). v313 — **Phase 1 finished.** One trend sentence via `trendSentence()` on signal cards, Analyzed rows, the sheet and Trends cards ("▲ Uptrend 1,378 days · now below MA50"; on Daily the regime comes from the Trends segments so card and tab agree; amber when price is against the regime) — it replaced the "REACTION · watch B2/B3/B4" hint. "Worth the cost?" line (`costLineHtml`) on cards with a current signal: stop = 2×`atr_pct`; under 3.0% (D) / 6.8% (W) it reads tight with the measured −0.22R / −0.21R and dims the card. Price-feed warning (`dataWarnHtml`) on the sheet from `data_checks.json`. Modal price row wraps so TradingView is no longer clipped. Charts deliberately untouched — the user wants to see chart ideas first. v312 — **Sector Rotation card above the Radar and Market Ranking card below it**, both from `rotation.json` / `rotation_paper.json` (see the Rotation section); `srGoToSector` moved to top level so the wheel's chips reuse it. v311 — **truth pass.** Signal cards describe what fired (`verdictOf` → "B3 · touched MA250, closed above") instead of grading it; sells read as an amber WARNING for longs. Removed from view: STRONG/HIGH-CONVICTION/LOW-EDGE/AVOID verdicts, confidence chips/sorts/legend, MA ORDER gauges, the TF Alignment card + filter + Market Pulse row + Best chip, the Radar chip + Ranked tiers + modal radar score, the Mood pill + conviction sort + card glow/dim + market-state banner (`convictionOf` returns null), the red pulsing Extended (now "Long-running"), and the hard-coded "2% stop". Controls JS still reads are `hidden`, not deleted. A standing note on Signals says entries tested no better than random. v310 — 1H/4H/3D become chart views, signal tabs Daily/Weekly, Trends really Daily, opens on Daily; see Timeframes. v271 — **the lookalikes are charts now, not a list.** The modal's
  Looks-like block could only NAME the similar instruments, which is the wrong half of
  the idea: knowing SA40 looks like GOLD is worth nothing until the two charts are in
  front of you. `showSimilarCharts(name)` opens the Charts tab holding that instrument
  plus its lookalikes in similarity order, so the reel's up/down controls flick straight
  through the comparison; each card carries `95% alike` and the anchor says `this one`.
  `reel.similarTo` REPLACES the list rather than narrowing it — it is an explicit set in
  a deliberate order — so it gets its own `.reel-simbar` instead of a pill, and search,
  pills and sort are bypassed while it is on. Two fixes alongside: stepping now repaints
  on settle (`reelPaintVisible`) instead of trusting the IntersectionObserver alone, an
  unpainted chart being the one failure a reader cannot work around; and **Reset was
  clearing neither `reel.stack` nor the compare mode**, so pressing it left the list
  filtered. v269 — **step through the reel one chart at a time.** The Charts
  tab has always snap-scrolled on a flick (`scroll-snap-type: y mandatory`, cards at 100%
  height) and had nothing else to drive it: no buttons, no keyboard, so on a desktop the
  only way through 798 charts was a wheel fighting the snap. `.reel-nav` adds up/down
  buttons with an `n/total` counter, plus ArrowUp/Down, PageUp/Down and j/k. Stepping is
  done by SCROLLING one `clientHeight`, never by a tracked index — the scroll position is
  the single source of truth, so a flick, a wheel, a key and a tap all move the same
  thing and nothing can drift. Two bugs found while verifying: the keydown guard called
  `e.target.matches(...)` unguarded, but a key delivered with nothing focused targets
  `document`, which has no `.matches` — TypeError killed the whole handler silently; and
  the nav state was refreshed ONLY from the scroll event, which left `prev` stuck
  disabled after stepping down (one step forward, no way back) wherever those events are
  throttled, so `reelStepBy` now also syncs on a settle timer. v267 — concentration note reads "21 of these 64 move together"; it was "21 of these match move together", a template arg used as a noun. v266 — **chart lookalikes + a concentration warning.**
  `shape_similarity.py` measures which charts have MOVED ALIKE over 520 daily bars once
  the market's common drift is removed; the app reads it for two things. A **Looks like**
  block in the instrument modal lists the 6 closest charts (tap to open), and a
  **concentration note** above the Signals cards says when several of the things on screen
  are one bet wearing different tickers. Measured motivation: SA40 and GOLD run at +0.976
  raw / +0.94 de-drifted, because the JSE Top 40 is mining-heavy — hold GOLD, SA40 and
  FRES and you hold one position three times. The note's threshold is a SHARE of what is
  on screen (>=3 members AND >=20%), not a headcount: a headcount rule (>=6) fired on the
  full 798-instrument list where the biggest family is 26 names, i.e. 3.3%. Verified
  against real screens — everything/today's-fires stay silent, Crypto (32.8%) and
  Commodity (22.2%) fire. **Descriptive, never predictive**, and it never uses
  `--buy`/`--sell`: "these two look the same" says nothing about direction. v265 — the Charts Stack pill shows its selected value in `.fp-val` and counts toward the reel reset button, like every other pill. v264 — **1H timeframe + the MA stack strip.** Fourth
  timeframe `1H`/`h1_`, run on the hourly parquet cache 4H is resampled from — no new
  download, and it inherits both 4H geometry fixes (`H4_SOURCE` redirects the same file;
  `_h1_ma_periods` scales the ribbon for `H1_SESSION_NORMALIZE` against a 24-bar target).
  The scale gap is WIDER at 1H than 4H: an equity gives 7 hourly bars a session and a
  24h contract 23-24, so an unscaled MA500 would span 71 sessions on one and 21 on the
  other. **1H deliberately does NOT vote in `tf_alignment`** (`config.ALIGNMENT_PREFIXES`)
  — it would double-count the intraday read (1H and 4H come off one feed) and silently
  widen the score from -3..+3 to -4..+4, which every consumer drawing a bar from it would
  under-fill invisibly. NEW `.sc-stack` strip on the shared `setupPanelHtml()` (Signals
  cards, Analyzed rows, modal): a 3-rung glyph placed at the real heights of the fast/mid/
  anchor lines, the BULL/BEAR/MIXED order, the closest pair and its gap, and bars since
  that pair flipped. **Display only, and measured that way** — 40,476 cross events and
  29,479 matched signal trades on 2026-09-03: the 50x250 cross wins 47-53% as an entry
  and trails buy-and-hold on every timeframe, and as an exit a control that merely held
  longer with no cross in it matched it (+0.229R vs +0.236R on 4H), with financing
  turning every variant negative. So it never renders in --buy/--sell as a background or
  border. Filter `#scannerStackFilter` (Signals sheet) and `#reelStackOpts` (Charts pill)
  share ONE predicate, `matchesStackFilter()`. Also: the radar's tab-match test now reads
  `INTRADAY_TFS` rather than `timeframe !== '4H'`, a literal that silently answered
  "matches" for 1H. v263 — **the radar has a weekly twin, and says which one you
  are looking at.** `sectorRadarByTf` holds both payloads (3.4 KB each, both fetched at
  boot); `syncRadarTf()` re-points `sectorRadarData` on the timeframe switch and writes a
  `.sr-period` tag on the card — "Today" / "This week", amber when it cannot match. That
  tag is the point: the radar is the ONE dashboard card that does not follow the switch,
  4H has no radar at all (too little hourly history for a baseline), and before this the
  daily radar rendered unchanged on every tab — so on Weekly every number around it showed
  last Friday while the radar showed today, with nothing on screen saying so. The info-modal
  sparkline is cached per timeframe for the same reason: one shared slot would have drawn
  daily bars under a weekly z-score. **Weekly radar URLs are distinct PATHS
  (`/api/sector-radar-w`), never `?tf=W`** — publish.py rewrites API paths by literal
  string match, so a query-string variant matched nothing, shipped unrewritten and fetched
  a path that does not exist on a static host. It failed SOFT (null radar, silent fallback
  to daily), which is the worst way for it to fail; caught only by checking the deployed
  site rather than localhost. v261 — **Weekly, and one timeframe table instead of twelve
  ternaries.** Third timeframe `W`/`w_` alongside 4H and Daily, live on all five tabs.
  The per-timeframe facts (prefix, label, TradingView interval, the word for one bar) now
  sit in ONE `TIMEFRAMES` array at the top of the file, mirroring `config.TIMEFRAMES`;
  `f()` reads its prefix from there. They were ~12 separate `timeframe === '4H' ? a : b`
  ternaries — a shape that silently answers "Daily" for any third timeframe, so every one
  of them was a latent wrong-answer the moment Weekly existed. Also in v261:
  `effectiveTrend()` **gates `neutral_oscillation` to Daily**, which is the only timeframe
  it is computed on (`ma_fast_cross_count` over 30 DAILY bars + a flat daily MA250 slope —
  there is no `h4_`/`w_` counterpart). It was applied on every timeframe, so a fortnight of
  day-to-day chop overruled the ribbon read on the slower ones: measured on the 2026-09-02
  payload, 36 instruments carry the flag and it was forcing **23 Weekly rows and 25 4H
  rows** to NEUTRAL on top of its 16 legitimate Daily ones — the dashboard read 486 weekly
  uptrends against the payload's 508. On a ribbon whose anchor spans 9.6 years that is
  exactly backwards. Same discipline as `moodApplies()`: a read applies only on the
  timeframe it was measured on. Verified live at 375px and 320px — three 94.7px buttons,
  no clipping, no page-level horizontal scroll, and every element past the viewport edge
  sits inside an `overflow-x` scroller. v259 — **the run says whether it worked.** `renderRunStatus()`
  paints a persistent outcome line from the same /run/status payload the button polls:
  succeeded/failed/cancelled with a relative time, manual vs scheduled, plus queued and
  running states; "Sign in to see run status" and "Run status unavailable" are
  distinguished, because a blank line reads as "nothing has run". Verified against all
  eight shapes. v258 — **signed out, Run now opens the sign-in** instead of printing
  "Sign in first" and doing nothing; it lands on the password step when a user is already
  chosen. v257 — **Run now: start the pipeline from the app.** `#refreshBtn`
  re-downloads what CI last published, which when the stale banner is up fetches the same
  stale file and looks like it worked. `triggerRun()` dispatches `publish.yml` through the
  sync Worker (no token in this public bundle — see the Manual data run section) and
  `watchRun(since)` polls queued → running → done, then calls `loadAll()`. Every branch
  verified against stubbed responses: 501 names the missing secret, 429 shows the wait, 409
  watches the run already in flight, 502 fails visibly, and the full lifecycle
  old-run → ours-running → ours-done reloads the data exactly once. v256 — **the calendar stopped being an island.** It shipped
  reading 700-odd scheduled dates that only the dropdown and one banner could
  see; `eventsData` appeared 7 times in a 325 KB file and 6 of those were in one
  block. Now: `eventChipHtml()` on every card surface (scanner/Analyzed via
  `cardIdentityHtml`, Trends via its own header — it does NOT use the shared
  helper, contrary to the v237 note below), `modalEventHtml()` on the screen the
  decision is actually made on, an `#eventChip` scanner filter cycling
  Event ≤7d / No event, and `openRatesBoard()` so an FOMC banner can reach the
  five Rates instruments that landed the same week. Verified live: 121 chips on
  the Trends tab against 121 instruments independently computed to have an event
  inside 14 sessions. Also — `downloadIcs()` now SLICES the published feed
  instead of rebuilding it (it emitted `FOMC decision — macro` where
  `build_ics` emits `FOMC decision`; two builders, one fixed); the bell shows two
  counts instead of their sum; `tradingDaysUntil()` replaces calendar days so a
  Monday event reads "in 1 session" on a Friday; the delegated `data-act`
  dispatcher answers Enter/Space, so `role="button"` divs (the event banner, the
  day rows, the modal event rows) stop being focusable and dead; `browseClassOf()`
  gives Rates the Class chip Instruments.txt has claimed since the group was
  added, while `assetClassOf()` keeps mapping it to Index so the confidence map
  still resolves; the day sheet opens an instrument like every other place a name
  appears; a month past the feed horizon is dimmed and says so; the notif segment
  is remembered; two O(n) scans per row replaced with built-once indexes. v237 — **one card vocabulary, three densities.** The Signals card, Analyzed row and Trends card describe the same instrument and each said it differently: three spellings of the identity block (`.scanner-name`/`.wl-card-name` etc.), two hand-copies of the action buttons, and `verdictOf()` — the app's headline judgement — rendered on exactly ONE of the three. New shared `cardIdentityHtml()` / `cardActionsHtml()` / `verdictChipHtml()`; the four old per-card classes collapse to `.card-name`/`.card-group` (css v215) — **NB the Trends card does not actually call `cardIdentityHtml()`; it still builds `.tc-name`/`.tc-group` itself (verified 2026-08-30), so a fact added to the shared helper has to be added there too** and their dead rules are deleted. **Deliberately NOT one identical card** — the tabs answer different questions (what to look at / what I've studied / how long this has run), so density SHOULD differ; what must not differ is that a given fact renders as the same element everywhere. Trends KEEPS its run-days hero for that reason. Analyzed and Trends gain the verdict at chip density (same `verdictOf()`, same `.sc-v-*` tone classes — the tone selectors were widened rather than restated, so 'a buy verdict looks like this' has one definition). Verified: scanner 100/100 cards on the shared classes with zero old-class hits, Analyzed 33 cards / 28 chips, Trends 717 cards / 366 chips / 717 run-day heroes intact; no horizontal scroll and 0 overflowing elements at 390px on all three tabs. v236 — **Trends cards show their signal again.** `buildTrendsCards()` read `d[f('signal_type')] || d[f('signal')]` — NEITHER is a column, and never has been (the payload carries `primary_signal` and `last_signal_type`). Both reads returned undefined on every row, so every Trends card's badge printed a muted **"No signal" for all 736 instruments** regardless of what fired. The badge then tested that empty value for the words 'buy'/'sell'/'watch', which could never have matched even once populated, since the field holds CODES. Now `d[f('primary_signal')]` + a B/S prefix test, matching publish.py/server.py's buy_mask — verified live: 38 badges (B1x5 B2x14 B3x1 B4x2 S1x1 S2x3 S3x8 S4x4), exactly the 38 signalled rows in the payload. The 'watch' branch is gone (no such code; watch_flag is dead). THIRD instance of this family after the gauge (v225) and shareCard (v235) — **found by the reinstated ghost-read check in tools/shape_audit.py**. v235 — **share card shows its direction again.** `shareCard()` built its buy/sell label with `conf.toLowerCase().includes('buy')` where `conf` is `confirmation_status` — a field whose 18 phrasings ("Uptrend — above all MAs", "Trend breakout — B1: …") contain neither 'buy' nor 'sell'. `dirLabel` was therefore `''` on every instrument that has ever fired, so `if (sig && dirLabel)` could never fire: the shared card lost its direction + signal-code line AND printed the trend line twice (once from the `else if (trend)` branch, once from the later `if (sig && trend)`). This is the SAME bug v225 fixed in `computeSummary()` — there were two call sites and only one was fixed. Now `sig.startsWith('B')/('S')`, matching publish.py/server.py's `buy_mask` exactly, so there is one definition of buy/sell rather than three. Measured on the live payload: all 38 signalled instruments produced an empty label before, all 38 resolve after; verified in-app via `window.SP.shareCard` (GOOGL B3 → "🟢 Buy · B3", CDNS S1 → "🔴 Sell · S1", trend line once). Dead local `conf` removed with it. **Found by `tools/shape_audit.py`, not by hand** — see that file and the Common Tasks entry below. v234 — **week and month returns surfaced; Move filter added to the Signals tab.** `pct_1w`/`pct_1m` have shipped from the pipeline since the performance columns were added (indicators.add_performance_pct → config.OUTPUT_COLUMNS → signals.json) and were present in every published payload — nothing read them. The scanner card's stat row goes 1D/1Y/VOL → **1D/1W/1M/1Y/VOL**, and the Sort pill and advanced-sheet `<select>` gain Week/Month in both directions; the four `pct_*` sort branches collapsed into one regex branch rather than becoming eight hand-copies. NEW **Move pill** (`scannerMovePeriod`/`scannerMoveDir`/`scannerMoveMin`) filters by period return on three independent axes — period 1D/1W/1M/1Y × direction Either/Up/Down × size Any/2/5/10/25/50% — which is 9 chips instead of the 12+ a flat up2/up5/down2/… list would have needed for the same reach. Applied OUTSIDE the `if (!search)` chip block, alongside Class and Mood, so typing a name narrows the move filter instead of silently switching it off (the v229 class-chip collision). Rows with no return for the chosen period are excluded, not passed through. Verified against the raw payload: 1M ▲ 10%+ → 166, matching a direct count over `/api/signals`; composes with search (crypto + 1W ▲ 5%+ → 3, min 6.1%). Note the returns are DAILY-close based on both timeframes — there is no `h4_pct_*`, so they never go through `f()`. v231 — **stale banner stopped reconstructing the CI schedule.** It held `RUN_HOURS_WEEKDAY=[11,15]` as expected LANDING hours + 2.5h grace and warned whenever data predated the run that 'should' have finished — a number that had to be hand-synced with publish.yml and that assumed a queue delay GitHub does not honour. Crons are queued 1.5-3h: on 2026-07-27 the 10:35 run started 13:26 and landed ~13:32, two minutes past the 13:30 cutoff, so a healthy pipeline was reported late; the weekend margin was 25 min (cron 08:00, observed start 10:00). Now freshness is just `now - summary.fetched_at` (stamped on every SUCCESSFUL publish) against `STALE_AFTER_H = 32`, set from MEASURED gaps — largest real gap over 30 runs was 27.4h (Sun 10:00 -> Mon 13:26); a first cut at 26h would have false-alarmed every Monday. No schedule knowledge, nothing to keep in sync. A FAILED run is now surfaced immediately via NEW `/api/status` -> status.json (`state:'failed'`), which only sw.js used to read. Banner also **clears itself**: `scheduleStaleRetry()` re-loads every 10 min while it is showing instead of leaving the warning up until the next 4-hourly refresh. v230 — **trend_direction is now authoritative for the trend badge.** `effectiveTrend()` had a `confirmation_status` keyword fallback written for the old "Neutral — transitioning (rising/declining ribbon)" statuses, which signals.py no longer emits. The only strings it still caught were "Pullback below MA500 — uptrend intact" and "Rally above MA500 — downtrend intact" — 57 rows on the 07-28 run — both produced by the in_uptrend/in_downtrend LATCH, which clears only on a full-ribbon B1/S1 cross. So the fallback was overriding the corrected ribbon-position read with a regime flag that can be months stale. Removed; the pipeline-side fix is in indicators.add_trend + main._compute_tf_alignment (see SIGNAL_RULES.md §1). v229 — audit items 5/7/8 + 22/24 + CDN pin: **one definition of "today"** (`firedOnLatestBar()`, shared with `moodApplies`) — the Today chip compared the fire date against the DEVICE's midnight while the cards compared against the data's newest bar, so on a weekend or any lagging feed the chip returned 0 while the cards below it read "Today" (verified: local data dated the 28th on a device set to the 29th → chip 0 before, 114 after, every card reading "Latest bar"). Per-instrument on purpose — feeds lag at different rates. **`asset_class` now ships from the pipeline** (`main.py` row build + OUTPUT_COLUMNS) and `assetClassOf()` reads it, keeping its old body only as a fallback for pre-column payloads — app.js had a hand-copy of `instruments.py asset_class_of()`, and two implementations of one rule in two languages is exactly how the buy/sell bug survived a year. **User picker is dismissible** — `hideUserPicker()` + a "Not now — just browsing" button, backdrop tap and Escape; it opened on first load with no way out, so a new device was stuck on it before seeing a single signal. Also removed five full passes over the filtered list computing buy/sell/squeeze/keylvl/today tallies for the `#scannerSummary` pills that v226 deleted. v228: **live Track Record now counts only MATURED fires.** `signal_ledger.py` writes a trade the moment it resolves, and a 1R stop resolves far sooner than a 2R target — so averaging every resolved fire samples the fast losers. On Daily (30-bar window, ledger 4 weeks old) NOT ONE fire had matured, yet the card printed B1 −1.078R / 7.9% win beside the backtest's +0.066R as if comparable; D|B4 read 0% off 1 of 69 fires while its unbiased +20-bar mark was strongly positive. Grading now sets `matured` once the fire's full window (`TIME_STOP_BARS` D 30 / 4H 60 bars) has elapsed — `grade_open_records` revisits resolved-but-immature records so they can become eligible — and `_bucket_stats` averages `counted` (resolved AND matured) only, reporting `counted`/`maturing`/`approx` + an unbiased `h20_avg_pct`/`h20_n` alongside. A code needs 10 counted fires before the card shows a row at all; the rest render as a plain "still maturing B1 2/10 · …" line. On the 801-fire ledger: 348 resolved → **40 counted**, and the only code with a shippable sample is S2 (25/164, 32% win, −0.274R vs BT −0.098R). A pre-gate payload (`totals.counted === undefined`) renders "grades are being recomputed" rather than the old biased numbers. ALSO in v226 (front-end consistency pass, audit items 14-18): **confidence tier stated once per card** — `setupPanelHtml(item, {showConf:false})` on the scanner card, where `.sc-verdict` right above already says "standard edge"; the modal (no verdict bar) still passes the default `true`. **`#scannerSummary` strip emptied** — it repeated the header's own count one line below it; its delegated `[data-sum-filter]` handler removed with it ("clear filters" is the All button in the pill row). **Timeframe switch no longer sits dead on Trends** — `TF_LOCKED_TABS` + `syncTfLock()` swap the two buttons for `#tfSwitchNote` ("Daily · trend history is daily-only") inside the same `.tf-switch` box; the note's 12px/14px box is deliberately identical to `.tf-switch-btn` so the topbar-stack stays exactly 119px on desktop and `.bottom-nav{top:119px}` still lines up (verified 119/119 on both tabs). v225: **Market Pulse gauge signal component un-frozen** — `computeSummary()` counted buys/sells with `confirmation_status.includes('buy'/'sell')`, but that field's vocabulary is "Uptrend — above all MAs" / "Above MA500 — watching for pullback entry" and contains neither word, so `buy_count`/`sell_count` were structurally 0 on every run. `computeStrengthScore()`'s signal-direction term (`buy/(buy+sell)*30`) therefore always hit its no-signals fallback of **15**, pinning a third of the gauge formula to a constant since it shipped. Now counted by code prefix, matching publish.py/server.py's `buy_mask = primary_signal.startswith('B')` exactly (verified: client 13/11 == server 13/11). Effect: Daily 71→72, 4H 69→63 — the term now actually tracks buy/sell balance and differs per timeframe. NB deliberately NOT `isBuy()/isSell()`, which fall back to trend when no signal fired and would count every uptrending instrument as a buy. This was audit backlog item (f) "two buy/sell definitions"; the note undersold it as cosmetic. The `#buyCount`/`#sellCount`/`#gbBuy`/`#gbSell` spans are `display:none` — the gauge was the only live consumer. v224 — review fixes on the v222 conviction layer: (1) **age is measured against the DATA's latest bar, not the wall clock** — new `daysBetween()` (UTC-parsed, timezone-proof) feeds `signalAge(dateStr, asOfStr)` + `signalPerf`; a fire on the newest bar reads "Today" (or "Latest bar" when the feed is behind) instead of "1d ago", and the structurally-meaningless "+0.0% since" is suppressed at 0 days. Was: 35 of 76 cards read "1d · +0.0%" when zero bars had closed. (2) **mood terms removed from free-text search** (`MOOD_SEARCH`/`matchesMoodSearch` deleted) — prefix matching meant "cal"→calm returned 661 of 741 instruments, "act"→active 102; search must narrow, the Mood pill is the way to filter by mood. (3) **verdict scoring is now ADDITIVE, not override** — base confidence tier ±1 sector delta, clamped 0–4 (`VERDICT_TIERS`); a high-tier buy in a fighting sector lands at BUY SETUP (3−1) instead of erasing the tier to a bare "⚠ FIGHTING SECTOR"; new floor tier `⚠ AVOID`. Phase 0 measured mood as a delta vs baseline, so it must adjust the base, not replace it. (4) **mood layer gated to what was tested** — `moodApplies()`: daily only (Phase 0 ran TF='D') AND only for a fire on the item's latest bar (the flavours file carries one mood — today's; Phase 0 scored each fire against its OWN fire-day mood). (5) **card decluttered** — `.sc-mood-chip` + `.sc-conv` pip row removed (on a normal day they said "calm/no opinion" 60+ times a screen); the sector now speaks only via `.sc-v-note` inside the verdict bar, which renders only when the mood actually moved the score. (6) new `unknown` flavour + "No sector read" Mood option — an unjudgeable sector no longer reads as a calm all-clear. NOTE: ★ HIGH-CONVICTION remains reachable via the sector-confirmed bump only, which today exists for SELLs — no buy-side promotion has cleared the evidence bar (buy_thrust t=+1.5; market-wide buy +0.24R held back as regime-suspect). v222: top-of-card `.sc-verdict` bar — `verdictOf()` fuses signal + backtest confidence tier + sector mood into one plain-language call [★ HIGH-CONVICTION / STRONG / SETUP / ⚠ LOW-EDGE / ⚠ FIGHTING SECTOR / ⚠ LIKELY TRAP]; the 18 flat Signals chips consolidated into 3 `<details>` dropdown pills [Class/Mood/Filters] in `.sig-filter-pills` (existing `#scannerCatChips` + `.sig-ctx-row` moved inside, handlers untouched; `updateFilterPills()` syncs `.has-active`); NEW Mood filter (`scannerMoodFilter` + `#scannerMoodOpts`) and mood terms added to `matchesSearch` via `matchesMoodSearch`. v221: banner copy fix. v220: sector-mood conviction layer, Phase 0 VALIDATED on real R 2026-07-22: scanner cards get a `.sc-mood-chip` (sector flavour today) + a `.sc-conv` grade row (pips + label); SELL+sell_thrust = confirmed/glow, BUY into sinking/churn or SELL on a market-wide day = fighting/dim; `convictionOf()`/`moodChipHtml()` read `instrument_flavours.json` (per-instrument, keyed by name). New "Conviction ↓" scanner sort + Dashboard `#marketStateBanner` (sit-out day on market-wide churn). Grade is DISPLAY-ONLY — does NOT touch `signal_confidence`. Real-R backtest (research/flavour_phase0_R.py, 14.5k trades) confirmed all 3 rules [SELL+sell_thrust +0.15R, BUY-into-fighting −0.16R, SELL+market_wide −0.23R] → "provisional" label dropped (caveat: one up-market regime). v217: sector radar interactive; clickable `.sr-spoke`/`.sr-chip`s → `srGoToSector()`)
- `app.js` — **v325** (v325: **the share button stopped emitting plain black charts.** `chartToPngBlob` filled its canvas with `--bg-card` (#121211) and captioned in `--text-primary`, which was right while the plot was dark. Since the white plot ground (v271) the ground is a CSS `background` on the `.reel-chart` DIV — **not on the SVG** — so the serialized clone is transparent, while `inlineSvgStyles` correctly resolves the bars to the #14140f ink chosen FOR a white panel. Near-black ink painted onto a near-black canvas: the shared PNG was a black rectangle. Ground and ink now come from `getComputedStyle(host)` — the chart box's OWN computed `backgroundColor`, `--reel-bar`, `--text-secondary`, `--text-muted` — so the picture cannot drift from the chart again; whatever `.reel-chart` is set to is what gets shared. `cssVar()` had no callers left and is deleted. Verified by intercepting the real canvas: 2000x2586, ground rgb(255,255,255) across caption/plot/footer, 19 distinct colours in a plot row, 4.32% ink coverage. v324: (v324: **the 10m ribbon is normalised for round-the-clock markets, and the 10m chart carries two months.** Measured one instrument per group across all 37 groups, 10m bars per CALENDAR day is sharply bimodal — exchange-traded 23.3–36.7, round-the-clock 95.5–144.0, a gap 58.8 wide. So the SAME MA500 averaged over 18.5 days on a US equity and **3.5 days on BTC / 5.0 on forex / 3.9 on commodities**: the ribbon stopped being a trend reference and lay on the price. New `_m10_ma_periods` scales periods by measured bars/day above `TEN_MIN_NORMALIZE_ABOVE` (45.0 — just above the densest equity venue, which also catches ^VIX's 55.6 on its ~15h session; a mid-gap threshold would have left it the one chart reaching 9.0 days). After: every instrument reaches 13.7–21.5 days and **no exchange-traded chart is touched**, so those still match TradingView. Crypto ships [266,1328,2656], forex [187,936,1872], commodities [178,889,1778]. **Cost, stated:** a normalised crypto 10m chart no longer matches a stock TradingView MA500 — accepted, because a ribbon meaning a different length of market per instrument is not one ribbon. Also: `CARRY_MONTHS = 2` so panning left reaches the previous month, capped by a WARM-UP GUARD (`len(ten) - max(periods)`) — without it BTC's two months swallowed its entire 8,599-bar history and shipped 167 null MA500 points, a ribbon visibly starting partway into the window. The future month line does NOT use `reelBarIndexForDate`: that extrapolates from the last ten bars' spacing, which intraday is 10 minutes, putting 1 Oct **2,343 bars** past AAPL's last bar against a reachable 702 — a line that existed and could never be scrolled to. Whole-bundle average spacing (53.3 min/bar on AAPL, 10.0 on BTC) lands it at 440. v323: (v323: **10m chart timeframe added; Monthly removed.** Yahoo has NO 10m interval (verified: *"interval=10m is not supported"*), so the frame is resampled from **5m** — new `fetch_5m`/`fetch_all_5m` in data_fetcher, `_resample_10m` in main, `build_10m` in chart_feed. CHART ONLY (`chartOnly: true`, the flag Monthly used to hold): no m10_ columns, no signals, no alignment vote — intraday signals were measured worthless and removed on 2026-09-11 and nothing here reverses that. **Cut by CALENDAR, not bar count** — the only timeframe that is, at the user's request ("one month for all"): a ten-minute bar is 38.8/session on an equity and 143.3 on a 24h instrument, so a flat 1300 bars was 34 sessions of AAPL against 10 days of BTC. Now both read 2026-08-14 → 2026-09-14 at 780 and 4,461 bars. `reelWindowBars` OPENS 10m on its whole bundle for the same reason — a 520-bar default would undo the calendar cut unevenly. Grid is **month boundaries** (`REEL_TIME_GRID['10m']`), one line in the window; a session line (21 vs 31 lines) and a week line (4) were both tried first. Axis end-stops now survive a single grid label (`gridLabelCount >= 2`) — with one month line the old test blanked the axis down to "Sept". Coverage measured across all 37 instrument groups: 37/37. **Monthly is gone** — its chart/M R2 chunks are orphaned, not deleted, since the publisher has no sweep step; `main._resample_monthly` stays for backtest/research.)
- `style.css` — **v274** (v274: **the full-screen footer stopped reserving the home-bar inset twice.** `#chartFull` pads itself with `env(safe-area-inset-bottom)` and `#chartFull .reel-foot` then added `calc(6px + env(safe-area-inset-bottom))` on top of it, so on a 34pt-inset iPhone the 3D / Drawing / ‹ › row sat **34pt higher than it should** — 75px of dead white below the controls. Now a plain `6px`: the row drops to the safe-area edge (41px above the screen bottom, 7px clear of the inset) and `.reel-chart`, which is `flex: 1`, takes the 34pt back as chart height. **This is invisible on a desktop browser** — both `env()` terms compute to 0 there, so it was measured against a simulated 34px inset, the way every safe-area bug on this app has to be. v273: **the full-screen chart is white edge to edge, and the dashboard announcement card takes the `.card` geometry.** `#chartFull` drops `--bg-base` black for `#ffffff` — the plot ground went white in v271 but the overlay behind it did not, so the full-screen chart read as a white box on a black sheet, header, footer and safe-area inset all dark; `background` paints the padding box, so the notch and home-bar insets go white with it. The chrome's tokens are re-pointed on `#chartFull > .cf-head` and `#chartFull > .reel-foot` **only, never on the overlay** — `.reel-chart` is a child of it and every mark the chart draws reads `--buy`/`--sell`/`--accent`, so a higher override would repaint the chart itself and a falling MA must be the same red full screen as on the card (verified: inside `.reel-chart` the tokens still compute to #10b981/#ef4444/#fbbf24). Gold is 1.7:1 on white and the buy green 2.2:1, so the chrome takes the darker members of the same hues (#a16207/#047857/#b91c1c/#b45309). `.event-banner` goes radius-sm → **radius-lg**, 11px/12px → **18px** padding, `margin-bottom: 0` → **16px** and gains `.card`'s box-shadow: it is a card in the dashboard stack and at the old numbers it read as a strip welded to the Market Pulse card below it. Only the gold colour stays — that is what marks it as the thing coming up. v272: the vertical calendar lines go **black** — `.reel-tgrid` and `.reel-tgrid-admin` drop `var(--text-muted)`/`var(--text-secondary)` for a literal `#14140f`. Their old comment justified mid-grey against "a #121211 panel", which stopped existing in v271; that reasoning is deleted with it. The year line stays lighter than the administration line through **opacity, width and dash** (.75/1.6px/`3 9` vs 1/2px/`7 6`), never hue, so the hierarchy survives the colour change. The labels are deliberately NOT changed — they stay `--text-secondary` dark grey. v271: **white plot ground on the charts.** `.reel-chart` gets `background: #ffffff` plus a scoped token override, which is the whole re-colouring — every mark the SVG makes reads a token, descendants inherit, and the tool bar / header / footer sit OUTSIDE the box so the app's dark chrome is untouched. `--reel-bar` #f2f2f4 → **#14140f** and `--reel-ma-up` #b6bac6 → **#14140f** (near-white and pale grey were chosen for a dark panel and are invisible on a white one); a FALLING MA still takes `--sell` red, so the slope read is unchanged. `--reel-ch-color` #ffffff → **#14140f** — drawings were deliberately white on 2026-09-11 and white-on-white cannot be seen. `--text-secondary`/`--text-muted`/`--border` re-pointed inside the box for axis numbers, calendar lines, clip tags and strip labels; the grips' white drag-wash inverted to black. The horizontal price gridlines do NOT come back with it — they were removed on purpose. v270: the timeframe label sized up — `.reel-tf-tag` .62rem → **.82rem** (and **.95rem** under `#chartFull`, where there is room). At .62rem it was the smallest text in the footer, which is the wrong rank for the label that says what every other number on the chart means. v269: **chart text amber and bold** — `.reel-tf-tag`, `.tf-switch-btn` (D/3D/W), `.reel-nav-pos`, `.reel-nav-btn`, `.cf-step` and `.cf-pos` all take `--accent`, the three text items at weight 800. `.tf-switch-btn.active` deliberately KEEPS its dark ink on the amber pill — amber on amber is unreadable — and because the switch is one shared control this also amber-ises the Daily|Weekly buttons on the other tabs. v268: `.reel-ch-hit` — the invisible fat tap target over a drawing's own lines (`pointer-events: stroke` is what makes a transparent stroke clickable). `.reel-toolbar` turned white, horizontal and bottom-anchored, with `.reel-tool` ink darkened to `#1a1a19` — the amber accent was picked to read on a dark translucent panel and is close to invisible on white; the `bottom` in the file is a fallback that app.js overwrites with the measured gap. `--reel-ch-color: #ffffff` on `.reel-chart`, and `.reel-ladder`/`.reel-ladder-key` take it too. v267: `.cf-steps` + wrapping full-screen footer; bigger `.cf-step`. v266: `.reel-ladder*`, `.cf-step`, `.cf-pos`. v265: `.mh-data-warn` removed. v264: `.reel-trendline*`, `.reel-strip-lbl`. v263: `.sc-state-pull`, `.sc-cost*`, `.tc-now*`, `.mh-data-warn`; `.mh-price-row`/`.mh-price-meta` wrap. v262: `.rot-*` wheel and `.lead-*` ranking styles; zone colours avoid --buy/--sell. v261: `[hidden]` rules for retired controls, `.sig-honesty-note`, amber `.sc-sig-warn`. v260: `.tf-switch-btn[hidden]` for per-tab timeframe buttons. v234: `.reel-nav` — up/down controls anchored to the right edge
  of `#pane-charts` (already `position: fixed`, so it is the containing block). Held at
  .42 opacity and lifted on hover/focus: the chart is the point, these are controls. An
  end-of-list button stays PRESENT but spent rather than disappearing, which would shift
  the other one out from under the pointer. v233: `.shape-conc` concentration note (`--watch`, the caution
  axis, not a direction) and `.mh-shape`/`.ms-row` for the modal's Looks-like list.
  v232: `.sc-stack` — the MA stack strip. Context palette only
  (border, muted greys, `--watch` on a sub-0.5% gap and on a fresh-flip border); the one-
  word state is the only thing that takes `--buy`/`--sell`, at text weight, because on
  this card those colours mean "a signal fired" and the cross measurably is not one.
  A `@container (max-width:250px)` step drops the gap value and the age first — card
  width, not viewport, for the reason the v214 `.sc-stats` note gives. v231: `.sr-period` — the Sector Radar's period tag. Neutral
  when it matches the tab, `--accent` when it cannot (4H). `:empty` hides it, so a radar
  that failed to load shows no tag rather than an empty pill. v230: the timeframe switch
  takes a third button —
  `.tf-switch-btn` gains `min-width:0` so "Weekly" cannot push the row wider than its bar,
  and a `@media (max-width:360px)` step drops the label to 13px/.02em letter-spacing.
  Measured, not guessed: 320px leaves 94.7px per button against a ~60px label, so the
  narrow rule is headroom rather than a fix for an overflow that already happens.
  v229: `.nrr-status` + `.is-ok`/`.is-bad`/`.is-running` for the
  run outcome — `--buy`/`--sell`, semantic rather than the accent, since good/bad is a
  different axis from "selected". v228: `.stale-run` + `.notif-run-row`/`.notif-run-btn` for the
  manual data run, with `[data-run-btn].is-busy`/`.is-error` shared so a run started
  from one button reads the same on the other. v227: event-awareness styles — `.card-event`/`.card-event-near`
  (the chip, one definition for all three card surfaces), `.mh-events`/`.mh-ev-row`
  (the modal block), `.eb-act` (the Rates board action), `.sig-chip-event`,
  `.cal-ev-open` (day rows that open an instrument), `.cal-grid-out`/`.cal-out-note`
  (past the feed horizon), `.notif-tf-note`, and the bell badge split into
  `[data-count]::before` (gold, fired today) + `[data-events]::after` (violet pip,
  scheduled soon) — attribute-driven so each mark appears only when its own count
  is non-zero. Uses the existing `--volume-soft`/`--volume-glow`/`--border` tokens;
  a first cut invented `--border-subtle`, which does not exist. v214: five-tile `.sc-stats` + Move pill. The stats row went flex→**grid** (`repeat(5,1fr)`): five `flex:1` children left ~24px of text per tile and wrapped every value. Tile width tracks the CARD, not the viewport — 1280px lays the scanner out in 4 columns of 297px (44px per tile), TIGHTER than a 375px phone's one full-width card (52px), and 320px is tighter still — so the narrow case is a **`@container (max-width:290px)`** query on `.scanner-card` reclaiming gap/padding, not a media query, which would have tightened the wrong case in both directions. Verified 0 clipped tiles at 320/375/768/1280; app.js drops the decimal past ±100% to match. **Move pop is anchored to the pill ROW** (`.sig-filter-pills{position:relative}` + `#pillMove{position:static}`) — it is wider than the other pops and its pill sits mid-row, so left-anchored it ran ~30px off a 375px screen, and the `:last-of-type` right-anchor trick only moves the overflow to the left edge when the pill wraps to the start of a row. v213: `.up-skip` user-picker escape; v212: sector radar sized up for phones — see v228 note; v211: **one selected-state colour across every toggle** — `.sig-dir-btn.active` was a leftover blue `rgba(79,158,255,.15)`, `.gp-view-toggle.gp-view-active` indigo, `.vp-mode-btn.vp-active` violet; all three are now `--accent-glow` bg + `--accent` text (+ `--accent` border on the two card-header toggles, which also now share one box: 4/10 padding, 8px radius). `--volume` violet stays on Volume Pulse's DATA, where it means volume rather than "selected"; `.sig-dir-buy/-sell` keep green/red, which carry meaning. `.sig-view-btn.active` ink `#fff`→`#0a0a0b` to match `.tf-switch-btn.active` (white on amber was barely legible). **Sector Radar de-monospaced** — `#sectorRadarBody`/`.sr-badge` dropped `ui-monospace` (kept `font-variant-numeric: tabular-nums` so the z-scores don't jitter); same for the `.ms-prov` chip in the market-state banner. It was the one card that read like a different application. NEW `.tf-switch-note` + `body.tf-locked` rules, and a desktop `.tf-switch{max-width:460px;margin:0 auto}` — the toggle previously spanned the full 1600px window, the largest element on screen. v210: **all three filter pills present identically** — Class and Filters were wrapped chip clouds, Mood was a vertical option list; now one shared rule set styles `.mood-opt`, `.filter-pop .s-cat-chip` and `.filter-pop .sig-ctx-chip` as the same full-width row (9px radius, 8/11 padding, .8rem/600, 190px wide) in a single column. Presentation only and scoped to `.filter-pop` — `#scannerCatChips`/`.sig-ctx-row` keep their markup, ids and handlers, and keep the old chip-row look anywhere outside a pill. Per-category `[data-cat]` colour tints are overridden at rest; selection is the same amber in all three (Mood's own `.mo-confirmed`/`.mo-fighting` reds, `.sig-chip-best.active` violet and the radar `.prime`/`.strong` tier colours are re-asserted so stateful feedback survives). `.filter-pop` gained `max-height:min(58vh,430px)` + `overflow-y:auto` so a long list can't run off-screen, and `.filter-pill:last-of-type .filter-pop` right-aligns — left-anchored the Filters list ended at x=396 on a 390px viewport. v209: `.sc-v-note` sector line inside the verdict bar; dead rules removed — `.sig-dir-row` (wrapper div gone since v222), all `.sc-mood-chip`/`.mood-dot`/`.m-*` and `.sc-conv`/`.sc-pip*` rules. `.scanner-card.sc-confirmed`/`.sc-fighting` glow+dim KEPT.) (v208: `.sc-verdict` top-of-card bar + `.sig-filter-pills`/`.filter-pill` `<details>` dropdowns + `.filter-pop`/`.mood-opts`; v207 `.sc-mood-chip`/`.sc-conv`/`.sc-pip` + `.scanner-card.sc-confirmed`/`.sc-fighting` + `.market-state` banner)
- `index.html` — bump all three `?v=` query strings when deploying UI changes
- `Instruments.txt` — **798 instruments** (736 + 57 Currency 2026-08-25 + 5 Rates 2026-08-29; the "793" that stood here was two additions out of date)
