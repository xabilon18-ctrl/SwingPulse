# Signal rules decided in December 2026

Decided by the user in the rules sessions of 14–15 and 20 Dec 2026 (SAST). The engine does **not**
work this way yet: `SIGNAL_RULES.md` and `CLAUDE.md` describe the code that runs now. When a
rule below is coded, move it into `SIGNAL_RULES.md` and mark it here as coded.

MAs: 50 / 250 / 500. Daily is the main trend; 2H is read the same way.

## B1 / S1 — change in trend

1. **B1** = a Daily close crosses above MA500. No all-MA check. **S1** is the mirror (a close
   crosses below MA500). Same on 2H.
2. **Every MA500 cross is a change in trend.** S1 ends an open B1, and B1 ends an open S1.
   Only one of the two is on at a time. (User, 2026-12-15: "B1 and S1 are changes in trend";
   "Copper is S1 since 11 Dec": its 27 Nov cross up was a real B1, ended by the 11 Dec S1.)
3. **B1 also ends at the first B2**: the trend is still up, but B1's job is done. S1 ends at
   the first S2. (User, 2026-12-15, with the US100 chart of May–Aug 2023.)
4. **No separate failure exit and no 60-candle limit for B1/S1.** The opposite cross is the
   exit. A 3 ATR and a 10% exit were tested and not needed under rule 2
   (`research/b1_exit_results.txt`).
5. Expect quick B1/S1 flips while price sits near MA500: in the study
   450 of 611 B1s were ended by an S1 before any B2. The user accepted this knowingly; the
   chart signal labels show these flips too.

## B2 – B4 / S2 – S4 — pullbacks

6. Codes keep the app's numbering (no renumber): **B2** = MA50 recovery, **B3** = MA250 touch,
   **B4** = MA500 touch; S2–S4 mirror. The MA is shown next to the code ("B3 · MA250").
   *Shipped in #357.*
7. B2 (as the engine has it): a close below MA50, then a close back above MA50 that is also
   above MA500. A candle that crosses back above MA500 is a B1, not a B2 (B1 comes first).
   **B2 lifecycle (user, 2026-12-15):** B2 can fire many times while the trend continues. A B2
   ends at a B3, a B4, a close below MA250, or S1. It has **no target and no time limit**. After
   it ends, B2 can fire again at the next recovery above MA50 while the trend is still up.
   S2 mirrors (ends at S3, S4, a close above MA250, or B1). B2 is a "trend still healthy"
   marker, not a better entry: as a buy it did no better than a random day in the same
   uptrend (`research/b2_lifecycle_results.txt`).
8. B3/B4 count only when the MAs are in trend order at the touch (buys 50 > 250 > 500; sells
   the reverse).
9. **Touch** = within 0.25 × ATR(14) of the MA (working value, still to be tested). Replaces
   the fixed 0.1%.
10. **Sharp point** is judged on the touch candle itself: it touches and closes in the top half
    of its range (sells: bottom half).
11. **B3** on at a sharp MA250 touch → target a close above MA50, stop a close below MA250.
    **B4** on at a sharp MA500 touch → target a close above MA250, stop a close below MA500
    (= S1).
12. B4 hands over **automatically** to B3 at the close above MA250; B3's stop is then a close
    below MA250.
13. B3 and B4 end after 60 candles if neither target nor stop is hit (B2 has no limit, rule 7).

## Display

14. Alerts and Watchlist each have one Daily | 2H switch; the "All" view is dropped.
    *Shipped in #357.*
15. Chart signal labels are available, OFF by default (switch in the chart grid menu).
    *Shipped in #357.*

## Reaction definition (used by the studies)

Start = first touch of MA250 (buys from above, sells from below), MAs in trend order.
End = success: a close back above MA50 · failure: a close below MA500 (= S1) · timeout:
60 candles.

## Still open

- **B3 and B4 do not yet beat a random day near the same MA** on average
  (`research/b3_b4_results.txt`): the sharp close lifts the hit rate (B3: 45% vs 36%), but
  the small target and close stop turn it into about zero, and most B3s are decided within 2
  candles. On all 867 instruments (`research/b3_b4_all_results.txt`, 9,481 B3s, 3,082 B4s)
  the same holds with every target and stop tried: a higher hit rate (B3 49% vs 43%), no
  better average (B3 -0.00% vs +0.10%; B4 -0.09% vs +0.38%). To decide: keep B3/B4 as
  markers of where pullbacks hold (like B2), or look for an entry rule that does beat a
  random day before coding them as trades.
- **B4 → B3 handover and B3's stop use the same line** (MA250), so price chopping around
  MA250 can hand over and stop out on consecutive candles. Needs a gap or two closes.
- **B3's real stop rate is unmeasured.** The reaction study failed a reaction at a close below
  MA500; B3's stop is a close below MA250.
- **2H gets B2–B4** (agreed in principle). MA500 on 2H is about 6 months on US100 but about
  6 weeks on BTC: (a) accept, (b) futures feed for indices, (c) decide after a 2H reaction study
  (recommended).
- **Signals when the MAs are out of order** (Gold and Copper on 2026-12-14: MA250 > MA50 >
  MA500). With MA50 far above MA500, an S2 needs a full trip above MA50 and back below MA500.
- Test whether 0.25 × ATR is the right touch size.
- Make `signals.py` use the same B1 as `workflow_signals.py`, so ratings and backtest measure
  the B1 that is traded; then re-run the backtest / `confidence_map.json` and re-test context
  rules R2a, R3a, R3b, R4 (measured on the old 20-MA ribbon).
- Anticipation levels (Watch → Pending → Confirmed, with 2H as early warning for Daily):
  proposed, not decided.
- Update `SIGNAL_RULES.md` (and `CLAUDE.md`, via a review PR) once the rules are coded.

## Rules session 20 Dec 2026 — trend structure and B5 / S5

Source: voice call of 20 Dec 2026, about 21:09–21:48 SAST, with the user's marked-up BTCUSD
Daily chart (Aug 2023 – Dec 2026). The call was speech-to-text, and prices and dates below were
read off a phone screenshot (about ±$3k, ±2 weeks): check them against the data before using
them as test cases.

### How the user reads a trend (context, not coded rules yet)

16. Price is read **together with** MA50 / 250 / 500, never alone. MAs rising with price above
    them is an uptrend, pullbacks included; the mirror is a downtrend. The weekly MA50 overlaid
    on Daily runs close to the Daily MA250 and is used as a support/resistance level too.
17. A trend runs: indication (B1 / S1) → first top → reaction → continuation → second top →
    reaction → third top, after which the trend can end. Downtrends mirror it with bottoms and
    rallies.
18. Shapes at the MAs: in an uptrend a **V** (one sharp point) or **W** (double bottom), where
    price dips into or through an MA and snaps back; in a downtrend an **inverted V** or **M**
    (double top). A deep, fast drop and fast recovery leaves a "needle". **Flags** (a sideways
    range drifting against the trend, e.g. BTC Mar–Sep 2024) are pauses inside a trend, and all
    of these form within the MA band.
19. Reaction **length** matters too. BTC: about 6 months after the first top (2024), about 4
    after the second, about 6 weeks from the third top to the break. One trend only so far.
20. **Presidential terms** (the term shading on the chart): used to see whether an instrument
    runs, for example, 2 years up and 2 down within a term. Context only. On BTC the 4-year term
    overlaps the halving cycle and there are only 3–4 terms of data: test it on US100 first.

### B3 / B4 as restated on 20 Dec

21. **B3**: after a first top, price touches MA250 and closes above the touch, or pierces it and
    closes back above. **B4**: the same at MA500, where the pierce can look like a "fake S1"
    before the close back above. Consistent with rules 10–11, apart from the open item on the
    fake S1 below.

### B5 / S5 — break of the previous top / bottom (new codes)

22. **B5**: in an uptrend, a **Daily close above the highest wick of the previous top** (for a
    double top, the higher of the two wicks). *Changed later on 20 Dec* (user: "let's go with
    the close"); it first fired on the intraday cross. The live cross only shows the caution.
23. **Caution** ("watch for B5") while price is within **3%** below that wick. 3% is a working
    value from the BTC screenshot: in 2025 price poked about 2–3% above the ~$108k top and
    pulled back before going on.
24. B5 is **cancelled by a Daily close back below** the wick. The caution stays on, because
    price may try again.
25. **S5** mirrors it in a downtrend: a Daily close below the lowest wick of the previous bottom,
    caution within 3% above it, cancelled by a Daily close back above.
26. Example: BTC broke above its Dec 2024 / Jan 2025 top (~$108k) around May–June 2025, after
    the W on MA250 in Mar–Apr 2025 and together with a B2. It ran to about $125k (Oct 2025)
    and was back below $110k by late Nov 2025.

### Still open from 20 Dec

- *Decided later on 20 Dec:* B5 fires on a Daily close above the wick (rule 22).
- **"Previous top" has no coded definition yet** (a swing high over N bars? the highest high
  before the last reaction?). B5 / S5 cannot be coded without one.
- **Fake S1 vs rule 2.** A wick through MA500 with no close below is not an S1 under rule 1, so
  that B4 fits. A close below MA500 and then back above is S1 then B1 under rule 2, not a B4.
  Confirm which the user means.
- *Resolved later on 20 Dec (rule 34):* **MA names on the BTC chart disagree.** The same thick purple dashed line was called the 250
  (Apr 2025 bounce) and the 500 (Nov 2025 cross, Jan 2026 indication). Pin which line is which
  before these dates become test cases.
- **B5 late in a trend**: the 2025 example gave +13–15% and then a full reversal. *Tested on
  20 Dec:* pooled, later B5s did no worse than early ones (see "Tested on 20 Dec").
- **V / W / inverted V / M span several candles**, while rule 10 judges one candle. They need a
  rule, e.g. a close beyond the MA and back within N days.
- **Next examples** per the call: a downtrending market on Daily, then three examples on 3H.

### Later on 20 Dec — "top" defined, B5 scrapped at MA50 (US100 Daily)

27. **Top** = a level price reaches and fails to get through, then reacts away from. Single,
    double or triple top is the number of **wicks** testing that level: a double top is still
    **one** top in the count. (User, 2026-12-20.)
28. No fixed percentage for the reaction that makes a top: the user rejected it because a fixed
    size would clash with B2–B4 (a small dip that never reaches MA250 would count as a top
    while B2 fires past it). Proposed instead, **not yet agreed**: a high counts as a top once
    the pullback after it reaches the MAs (a close below MA50, a touch of MA250 or MA500).
29. **B5 is scrapped** (the caution with it) at a **Daily close below MA50**. Working value
    (user: "let's work with that for now"); the user also considered halfway between MA50 and
    MA250.
30. **The mirror holds in a downtrend** (user, 2026-12-20): a **bottom** is a level price falls
    to and fails to break, then rallies away from (single / double / triple bottom = the
    wicks), and **S5 is scrapped** at a **Daily close above MA50**.

US100 checks against Yahoo `^NDX` daily data (SAST date of the US close):

- **Last circle:** top 31,361 on 6 Oct 2026; first close below MA250 on 5 Nov; low 24,910 on
  20 Nov (66 points above MA500, closed near the low); 25 Nov low 24,971, 94 points above
  MA500 (about 0.1 × ATR), closed near the high: a B4 under rules 9–10, but not under the
  engine's current 0.1% touch. Close above MA250 on 3 Dec by 12 points, back below on 4 Dec
  (the B4 → B3 chop listed above, on real data); close above again on 18 Dec (27,827 vs
  27,653): the B4 → B3 handover of rule 12. MA50 (27,869) was falling and 216 points above
  MA250.
- **Weekly MA50 ≈ Daily MA250** on US100: 27,664 vs 27,653 on 18 Dec, as the user said.
- **April 2025 is not a B4 under rules 1–2:** closes below MA500 on 4, 7 and 8 Apr (down to
  3.9% below), back above on 9 Apr. That is S1 then B1. The user read it as a B4, so this is
  the "fake S1" open item with numbers: a B4 would need a limit such as N closes or X% below
  MA500.
- **B5 against the June 2026 double top (30,762 / 30,643):** fired 22 Sep (cancelled the same
  day, close 30,732), 2 Oct (cancelled 8 Oct), 9 Oct (cancelled 12 Oct); scrapped under rule 29
  on 16 Oct (close 29,188 below MA50). On closes only it would have fired twice; both failed.
  Same late-trend weakness as the BTC 2025 example.
- **Top count:** the user counted about 6 tops from the 2022 low, an 8% swing count gives 7.
  Either way more than three, with the trend still up, so "third top = end of trend" (BTC)
  does not hold here as stated. If the April 2025 S1 → B1 restarts the count, Oct 2026 is the
  third top; the level that decided BTC was a close below MA500 (US100: about 25,050 on 18 Dec).

### Trend change confirmed at MA500, not by counting tops (user, 2026-12-20)

31. **Same level:** wicks within **3%** of each other are one top (bottoms the same). US100's
    June 2026 (30,762) and Oct 2026 (31,361, +2%) are one double top.
32. **S1 is provisional.** A Daily close below MA500 fires S1 as a warning. If price makes
    **two Daily closes in a row** back above MA500 within **10 days**, the S1 is cancelled and
    the second close counts as a **B4** (two closes: user, later on 20 Dec, to stop one-day
    fakes like BTC 17–18 Nov 2025)
    (the trend never changed). Mirror: a B1 cancelled by two closes in a row back below MA500
    within 10 days counts as an **S4**. This replaces "every MA500 cross is a change in trend" (rule 2).
    US100 April 2025: closes below on 4, 7, 8 Apr, back above on 9 Apr = cancelled S1, B4 on
    9 Apr; the uptrend and its top count run on from 2022.
33. **The top count does not end a trend** (user: "we don't count the tops"). A trend change is
    confirmed when price **closes below MA500, stays below for more than 10 days, then rallies
    and touches MA500 from below**. Downtrend → uptrend mirrors it. "Third top = end" (from
    BTC) is dropped.

BTC checked against Yahoo `BTC-USD` daily data (crypto trades every day, so 10 days = 10
calendar days): top 126,198 on 6 Oct 2025 (red circle). Close below MA500 on 17 Nov, back above
18 Nov (one close only, so under rule 32 the S1 is not cancelled), below again 19 Nov and
stayed below 14 days
(S1 stands). Touches of MA500 from below from 28 Nov; 3 Dec and 14 Jan 2026 closed above for one
day and fell back (cancelled B1 = S4 under rule 32). Confirmation came at about 92k–97k, 25%
below the top.

34. **Signals use the Daily MA50 / 250 / 500 only.** B3 always uses the Daily MA250, never the
    weekly MA50 overlay (W50), even where they run close. Rules for the weekly and monthly
    overlays (W50, W250, W500, M50, M250) come later; until then they are chart context only
    (rule 16). (User, 2026-12-20.)

**BTC line names resolved:** the thick purple dashed line on the BTC chart is the W50 overlay
(user, 2026-12-20). The break in the red circle that changed the trend was the **Daily MA500**
(user, later on 20 Dec: "that's the 500"), at about 92k–96k from Nov 2025 to Jan 2026: closes
below on 17 and 19 Nov 2025, the retests from below up to 14 Jan 2026.

### Tested on 20 Dec (`research/trend_b5_results.txt`)

The 20 Dec rules run on 13 instruments from 2008 (US500, Gold and ETH asked for by the user;
BTC and US100 for comparison). Small per-instrument samples (8–22 trend changes each), so read
the pooled "all 13" row first. The top rule used for B5 is rule 28, which is not agreed yet.

- **Trend change (rules 32–33, 10 days, two closes):** of 1,224 closes past MA500, 279 stood
  and 316 were cancelled (B4/S4). Under the old rule 2 (every cross) a close past MA500 was a
  coin flip: wrong 60 days later 47% of the time, about 0% on average. The 10-day rule cuts
  "wrong at 60" to 36%, but **the move is in the first 10 days**: from the first close past
  MA500 it averages +2.4% at 60 days, from the day it is known to stand −0.6%. Rule 33's
  retest happened after 92% of the S1s that stood, so it confirms almost everything; selling at
  the retest averaged +0.8% at 60 days, +1.6% at 120 (US500 −1.0%, US100 −3.0%).
- **10 days vs other windows, two closes vs one:** 20 days lowers "wrong at 60" to 28%; one or
  three closes instead of two changes little (32–37%). The two-close choice is not hurt by the
  data; nothing here says it helps much either.
- **B5 (close, 3% band):** 993 B5s, +2.0% at 60 days against +1.4% for any day in the same
  trend above MA50: +0.6 points, with a standard error of about 0.6, so **not distinguishable
  from chance**. 51% are cancelled within 10 days. The close beats the intraday cross (+2.0% vs
  +1.6%, 51% vs 59% cancelled), which supports the 20 Dec choice of the close. The 3% band
  beats no band (+2.0% vs +1.6%).
- **"Late B5 is weak" is not supported:** pooled, the 1st, 2nd, 3rd and 4th+ B5 of a trend
  averaged +1.4%, +1.7%, +2.4% and +2.1% at 60 days. US100's own 1st and 2nd were negative.

### 3H, later on 20 Dec (gold downtrend, USDX uptrend)

35. **The same rules on 3H**, on the 3H chart's own MA50 / 250 / 500 (the blue Daily overlays on
    the 3H chart are left for later, rule 34). The S1 / B1 window is **2 days** on 3H (about 16
    candles; user: "it has to be shorter"), two closes to cancel as on Daily. The same-top band
    must be **smaller than 3%** on 3H; 1% was suggested, not decided.

Checked on Yahoo 1H data in 3H candles counted from the 18:00 New York session open (SAST below):

- **Gold 3H (down):** S1 28 Sep 2026 (the user's "end of Q3"). Bottoms, as the user counts
  them: **first 7 Oct** (retested 14 Oct), **second 30 Oct**, **third 20 Nov**, made a double
  bottom by 25 Nov (the lowest wick, about 3,455; Yahoo runs about 1% above the app). The rally
  after the second bottom touched MA250 on 9 Nov (S3); the rally from 30 Nov touched MA250 on
  9 Dec (S3) and closed back below MA50 on 11 Dec (S2). On 18 Dec price was about 6% above the
  25 Nov wick, so S5 is not near yet. **No retest of the 3H MA500 after the S1**, yet price
  fell about 19%: a real case for the open item "if price never comes back to MA500".
  Daily: closed below the Daily MA500 on 16 Nov 2026 and stayed below (Daily S1 stands).
- **USDX 3H (up), prices match the app:** S1 31 Jul; double bottom 20 Aug and 9 Sep (W). B1 on
  16 Sep was cancelled the next morning (S4), then **B1 17 Sep 2026** stood. **First top 14 Oct**
  (retested 28 Oct, one top), reaction to 4 Nov below MA250, not MA500, under the M50 / W250
  overlays; **B5 12 Nov**. **Second top 23 Nov**, B5 30 Nov. **Third top 4 Dec**, B5 10 Dec.
  New highs since 16 Dec. The user first called the 27 Nov and 10 Dec signals B2s and agreed
  they are the B5s. Reactions got shorter and shallower (a month to MA250, then days to MA50).
- On 3H the 2-day / two-close rule still flips: USDX B1 → S4 → B1 within a day in Sep 2026,
  gold 11 cancelled S1s from late Jun to Aug 2025.

### Counting and chart labels, end of 20 Dec

36. **Windows count candles, not days** (user, 2026-12-20, on the utilities 3H chart): Daily
    S1 / B1 window = 10 candles; 3H = 16 candles (2 days of a 24-hour market; on a US stock
    with 3 candles a day it is about 5 days). Utilities 3H Nov–Dec 2026: with 16 candles the B1s
    of 12 Nov, 16 Nov and 2 Dec are all cancelled (S4s) and the downtrend since 29 Jul stands;
    with 6 candles the 2 Dec B1 and 8 Dec S1 still stand. The app's 3H engine today fires on every
    full-ribbon cross, which is why that chart shows S1 / B1 / S1 / B1.
37. **Chart labels (to build; mock-up for the user's review first):** the **active** (latest)
    signal circled **green**, no fill; each **coming** signal as a **light grey** label circled
    **orange**, no fill, at its trigger level, **both** shown when two can come next (gold 3H:
    S5 below the 3rd bottom's wick, B1 above MA500). Daily and 3H. A second switch **Swings**
    next to **Signals**, either or both on, labelling turns "Bottom (1st)", "Bottom (2nd)"…
    / "Top (1st)"…, no labels on reactions. Must stay light (computed from candles the app
    already loads; no new requests or storage): to check.

### Coded on 21 Dec 2026 (user: "use your defaults")

Rules 22-37 are in `workflow_signals.py` (see `SIGNAL_RULES.md`, "Trend rules of 20 Dec 2026") with
these answers to the open items: window **20 candles on Daily** (16 on 3H), two closes to
cancel, **no retest of MA500 required**, a top is the highest high while closes are above MA50,
fixed at the second close in a row below MA50 (rule 28 with two closes, to keep 3H from counting
every wobble), band 3% Daily / 1% 3H. B5/S5 are on the chart only (not Alerts or the table yet).
Still to do: Alerts for B5/S5; the 3H `h3_` table columns (legacy engine); re-run the backtest
for `confidence_map.json`.

### Still open from later on 20 Dec

- *Decided later on 20 Dec:* the 17–18 Nov 2025 BTC chop is handled by the two-close rule
  (rule 32).
- **10 days = 10 bars or 10 calendar days?** On BTC they are the same; on US100, 10 bars is two
  weeks. (Decided: candles, rule 36.)
- **If price never comes back to touch MA500** after an S1 that stays below more than 10 days,
  is the trend change confirmed anyway (at day 10), or never?
- **"Touch from below"** needs the same touch size as rule 9 (0.25 × ATR).
- *Answered 20 Dec:* circle 1 (2021–22) closed **below** MA250 before the downtrend (data:
  first close below 21 Jan 2022; the retest closed above on 28 Mar – 1 Apr, back below 5 Apr;
  below MA500 from 26 Apr 2022). Circle 3 (2023): the B2 was a cross of **MA50**, not MA500, as
  corrected by the user (data: price never reached MA250 or MA500 in Jul 2023 – Jan 2024;
  the close back above MA50 that held was 3 Nov 2023).
- The user counted 8 circles on the US100 screenshot; 7 are visible.
- The "fake S1" open item from the first 20 Dec session is answered by rule 32.
