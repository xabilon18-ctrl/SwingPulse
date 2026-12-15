# Signal rules decided in December 2026 — NOT CODED YET

Decided by the user in the rules sessions of 14–15 Dec 2026 (SAST). The engine does **not**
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
