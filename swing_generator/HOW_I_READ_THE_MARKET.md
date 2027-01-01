# How I read the market

This file stands alone, and it is the only signal-rules file. It holds the rules **as the app runs them now** (user,
2026-12-23: the rules now on the app "are the right ones"; rules that are not active "must actually not be here").
When a rule in the app changes, change it here in the same PR and delete the old wording.

Every rule is written for an uptrend (buy side, B). The downtrend (sell side, S) is the exact mirror.

## 1. What I look at

- **Price together with the three trend moving averages: MA50, MA250 and MA500.** They are averages of the close on the
  chart being read, and they move with price. Never price alone. A plain "MA" in this file means one of these three.
- **Daily is the main trend.** The **3H** chart is read by the same rules on its own MA50, MA250 and MA500, and its
  direction can differ from Daily: a 3H downtrend can be a small move inside a Daily uptrend.
- **15m and 2m** show B1 to B4 (S1 to S4) in Alerts, by the 3H rules on their own moving averages.
- **Finished candles only.** A signal needs a close, not a price passing through during the candle.
- **The overlay moving averages** are a separate set: the weekly and monthly MAs drawn over the Daily chart (W50, W250,
  W500, M50, M250). They are context. No signal uses them.
  How I read them is still being written down, story by story: `research/OVERLAY_MA_STORIES.md` (not rules yet).

## 2. The order I read a chart in

1. **Which trend?** Which side of MA500 is price on, and did the last cross stand? (B1 or S1, with its date.)
2. **First top**, with its date.
3. **The reaction** after it: how deep (MA50, MA250 or MA500) and how long.
4. **Continuation**: did price close above that top? (B5)
5. **Second top**, reaction, third top, and so on.

In a downtrend: first bottom, rally, second bottom, and so on. Tell the story by structure and date first; a price
may follow. The number of tops does **not** end a trend. Only MA500 does.

## 3. The words

| Word | Meaning |
|---|---|
| **Top** | The highest wick reached while closes are above MA50. It counts once two closes in a row land below MA50. |
| **Bottom** | The mirror: the lowest wick while closes are below MA50, counted after two closes in a row above it. |
| **Retest** | A new high within 3% (Daily) or 1% (3H) of the last top, when B5 has not broken that top. It is the same top (a double or triple top), not a new number. The higher wick becomes the level. |
| **Reaction** | The move against the trend after a top. In a downtrend it is a rally. |
| **Provisional** | Price has closed past MA500 but the cross has not stood long enough yet. |
| **Active signal** | The most recent B1, B3, B4 or B5 (or S), circled green just right of the last candle. A tap on it shows how old it is. B2 and S2 never take the circle. |
| **Coming signal** | One that has not fired yet, in grey circled orange, at the price that would trigger it. |

## 4. The signals

### B1 / S1: the trend has changed

- A close above MA500 in a downtrend starts a **provisional** B1. The trend has not changed yet.
- It becomes a **B1** if it stands for **20 candles on Daily** or **16 candles on 3H**. Then the trend is up.
- **Cancelled** by **two closes in a row** back below MA500 inside that window. The downtrend never ended, and the
  second close is an **S4**.
- Price does not have to come back and touch MA500 for the change to count.
- The label sits on the candle that crossed, but it is only known 20 (or 16) candles later. When looking back, do not
  read it as a signal that could have been traded on the crossing candle.

### B4 / S4: the trend held at MA500

A B4 fires in an uptrend in either of two ways:
- the wick reaches MA500 (within 0.1%) and the candle closes above it; or
- a provisional S1 is cancelled by two closes in a row back above MA500.

### B3 / S3: a bounce at MA250

In an uptrend, with price above MA500, the wick reaches MA250 (within 0.1%) and the candle closes above MA250.

### B2 / S2: recovery through MA50

In an uptrend, with price above MA500, price closes below MA50 and later closes back above it. It fires many times while a
trend runs, about 6 times a year (B2 and S2 together) on a Daily chart. Read it as "the trend is still healthy", not as an entry. On the
chart, B2s bunched together share one label with a count: **B2 ×4** means it fired four times in that area. Any other
signal in between starts a new count, and a B2 just after the active signal shows once zoomed in.

### B5 / S5: the trend continues past its last top

- A close above the last top.
- **Cancelled** by a close back below that top. It can fire again.
- **Over** at a close below MA50.
- On the **Daily** chart only: not on 3H, 15m or 2m, and not in Alerts or the Watchlist table.

### When several could fire

- On one candle B4 comes before B3, and B3 before B2: the deepest wins. B5 is judged separately.
- B3 and B4 do not fire on a candle that closes above all three MAs, except a B4 from a cancelled S1.
- The same code does not repeat within 5 candles (a B4 from a cancelled S1 is exempt). A B2 that comes sooner waits, and
  fires once the 5 candles are up if price is still above MA50.
- B2, B3 and B4 also need price to have closed above all three MAs at some point since it last closed below all three.

## 5. What I read by eye (the app does not check these)

- **Shapes at the MAs.** Uptrend: a **V** (one sharp point) or **W** (double bottom) where price dips to or through an
  MA and snaps back. Downtrend: an inverted V or an **M** (double top). A fast drop and fast recovery leaves a needle.
- **Flags**: a sideways range drifting against the trend is a pause, not a change.
- **Length of reactions.** Whether they are getting shorter or longer matters, as well as how deep they go.
- **MA order.** MA50 above MA250 above MA500, all rising, is a clean uptrend. Mixed order means less clarity.
- **Presidential terms.** Whether an instrument tends to run part of a term up and part down. Few terms of data exist,
  so this is context only.

## 6. Known limits (as of 2026-12-26)

- **B3 misses the strongest bounces.** A candle that touches MA250 and closes above all three MAs gets no B3 (it is a B2
  if price had closed below MA50 before it). S3 mirrors this.
- **These are markers, not proven entries.** In the December 2026 tests, B2, B3 and B4 did not beat a random day in
  similar conditions, and B5's small advantage could not be told from chance. Those tests used slightly
  different definitions from the ones above. The app sets no targets or stops for them.
- **B1 and S1 are known late.** In the tests most of the move after an MA500 cross came in the first 10 days, before the
  cross is confirmed.
- **Futures change contract month.** The 3H and 1H charts are held on the same contract as Daily, and their averages and
  signals ignore the price step between contracts. The **Daily** chart still shows that step, as Yahoo publishes it, so a
  Daily MA cross or signal on a future within days of a contract change needs a second look.
