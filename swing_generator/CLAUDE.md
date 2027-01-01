# SwingPulse — System Context

> Auto-generated from codebase — reflects actual current file state.
> Update this file whenever the architecture, profile, rules or instruments count changes.
> History (dated feature notes, per-version notes) goes in `CHANGE_NOTES.md`, not here.

**TIME ZONE: SAST (user, 2026-10-28: "Please always use my time zone").** Give every
time in SAST (Africa/Johannesburg, UTC+2, no daylight saving). GitHub, Actions logs,
R2 and cron are UTC: add 2 hours before saying a time, and label UTC wherever it
has to be quoted as the code's own value.

**ALWAYS DEPLOY (user, 2026-10-19: "when we make changes just deploy always").**
Every change goes all the way to production without asking: push the branch,
open the PR, merge it once CI is green on the PR (golden AND "Validate and
deploy SwingPulse app", which runs the engine and mobile browser checks before
merge since 2026-10-21; it is skipped when the PR touches no
`swing_generator/` or deploy-app file), then follow the main
deploy-app run to green including "Verify the live app". If a change needs a
data job (e.g. tools/publish_htf.py), run it after the merge. Fix anything
that goes red. Report what is live when done.

**Except Claude's own setup and CI (2026-10-21).** A change to `CLAUDE.md`,
`.claude/` or `.github/workflows/` goes up as a PR for the user to review;
Claude does not merge it. Nothing in CI checks these files, and a wrong rule
here silently changes every later session.

**ASK WHICH LADDER (user, 2026-11-27: "when i ask you to adjust the ladder
you must ask which one").** There are two ladder sets: STANDARD
(`app.js LADDER_HOME_SUB`) and CURRENCY (`LADDER_HOME_SUB_CCY`, used on
currency pairs, the currency indices and USDX: `ladderIsCurrency`). Before
changing any ladder split or ladder behaviour, ask whether it is for the
standard set, the currency set or both, unless the user has already said.
Keep sync-worker `ladder-alerts.js` (`HOME_SUB`, `HOME_SUB_CCY`) equal to
the 1H tiers of each set.

**TELL A CHART STORY BY ITS TREND STRUCTURE (user, 2026-12-20).** When the
user asks for the story of an instrument, tell it in time order the way the
user reads a chart: when B1 (or S1) fired, with the date; then "first top
around <date>", the reaction after it, "second top around <date>", and so on
(first bottom, rally, second bottom... in a downtrend). Lead with the
structure and the date; a price may follow, but never describe a turn by its
price alone. The terms (top, reaction, the 3% same-top band, provisional S1)
are defined in `HOW_I_READ_THE_MARKET.md`.

**THE STRATEGY IS THE USER'S: FOLLOW THE INSTRUCTIONS (user, 2027-01-01: "I'm just
working on a strategy. You just need to follow instructions and do what I tell
you").** It is visual, and the user is still teaching it. When they give a rule or a
story, write it down as they said it and do what they ask. Do not test it unless they
ask for a test. Do not bring up test results, or whether a rule did better or worse
than anything ("I don't want to hear that"), including results already saved in
`research/`. If they ask for a result, give it straight.

**JSE SHARES ARE ALWAYS IN RAND (user, 2027-01-01: "In future, all JSE must be in
rands").** Every price shown, typed or said for a JSE share is in rand (R707.78),
never in cents: in the app, in notifications and in replies to the user. The data,
saved drawings and alert checks stay in cents. In `app.js` use `listPrice`,
`showPrice` or `axisPrice` for a price shown and `quoteUnit` for one typed. They go
by the JSE group, so a new JSE share goes in that group. SA40 is an index, in points.

**Change history lives in `CHANGE_NOTES.md`**, newest first: the dated feature
notes that used to open this file, and the per-version notes for app.js and
style.css. Read the entry for a feature before changing it, and add new entries
there. This file holds only what is true now. The entry goes in the SAME PR as
the change it describes and merges with it under ALWAYS DEPLOY (user,
2026-10-21): it is history, not a rule, so it needs no separate review PR.

**This file holds only what is true now.** If something here disagrees with
the code, the code wins: fix this file in the same PR. The previous 684-line
version (mostly superseded history) is kept verbatim in `CHANGE_NOTES.md`,
entry "2026-11-11 (later) CLAUDE.md REWRITTEN TO CURRENT STATE".
Do not quote version numbers or counts here that a command can give you;
give the command instead.

## What SwingPulse is

A personal swing-trading dashboard. It scans the instruments in
`../Instruments.txt` (indices, commodities, crypto, Currency pairs and
indices, Rates, US/global equities) with a Gann-inspired MA ribbon and serves
the result as a mobile-first web app at https://swingpulse200.pages.dev.

- **One profile, `ma500`**: MA50 · MA250 · MA500. `config.py` is the single
  source of constants; Python modules import them through `_active_config.py`
  (`from _active_config import ...`, never `from config import ...`).
- **Vocabulary:** the asset class is `Currency` everywhere. The only `FX` left
  is TradingView's own `FX:`/`FX_IDC:` exchange prefixes.
- Instrument count: `python3 -c "import instruments as i; print(len(i.load_instruments(include_retired=True)))"`
  (821 on 2026-11-11).

## Timeframes (current)

| Code | Signals | Prefix | Where it is built |
|------|---------|--------|-------------------|
| `2m` | B1-B4 and S1-S4 in Alerts only (2026-12-31), for the instruments on the user's lists, worked out in the app while Alerts shows 2m (`modules/minute-signals.js`; keep it equal to `workflow_signals.py`) | — | the app, from the cron worker's `/hist` |
| `15m` | B1-B4 and S1-S4 in Alerts only (2026-12-31, `alerts_15m.json`), no labels on the chart (chart 2026-12-22, user asked by name): the run's 5m download in 15-minute bars, 50/250/500, up to two months; on the open chart the bars since the last run come from the cron worker's `/bars` | — | `chart_feed.build_15m`, every hourly run |
| `1H` | B1/S1, primary crosses, 24-hour signal lifetime, standard confidence; **hidden in the app since 2026-12-12** (still computed: `h1_` columns, `h1_fires.json`, its chart is built) | `h1_` | `main._compute_1h_state` / `data_fetcher.load_1h`; chart `chart_feed.build_1h` |
| `2H` | none (chart only again since 2026-12-16; it held the signals 2026-12-12 to 2026-12-16): the 1H feed in 2-hour bars counted from each session's open, 50/250/500, a live forming bar | — | `chart_feed.build_2h`, every hourly run |
| `3H` | B1/S1, **the app's intraday signal timeframe** since 2026-12-16 (`config.SIGNAL_TF_INTRADAY`): alerts, setups, trend read, chart markers; 72-hour signal lifetime. The 1H feed in 3-hour bars counted from each session's open, 50/250/500, a live forming bar. Listed after 2H | `h3_` | `main._compute_3h_state`; chart `chart_feed.build_3h`, every hourly run |
| `D`  | full B1–S4 set | *(none)* | `main.py`; chart `chart_feed.build_daily` |
| `W`  | none; no chart and no table row (removed 2026-11-16). Built only for the Watchlist strip's Week row (`activity/W.json`) | — | `tools/publish_htf.py` (`publish-htf.yml`, Mondays) |
| `M`  | none (chart only): closed months, plus the month in progress as a live forming candle (2026-11-26) | — | `tools/publish_htf.py` (`publish-htf.yml`, 3rd–5th of the month); the month in progress from every hourly run (`chart_feed.forming_feed` → `chart/M/forming.json`) |
| `Y`  | none (chart only): candles, MA10 where 10 closed years exist, the year in progress as a live forming candle, 10- and 20-year grids (2026-11-24) | — | `chart_feed.yearly_bundle`, built with every `M` run (`publish_htf.RIDES_WITH`); the year in progress refreshed every hourly run (`chart/Y/forming.json`) |

- **One table: `config.TIMEFRAME_TABLE`**, one row per timeframe with an
  `enabled` switch. `derive_timeframes()` produces everything else from it:
  `config.TIMEFRAMES` (signal timeframes), the hourly chart builders, the
  Weekly/Monthly builders, the R2 prune guard, the local server's routes and
  the app's list (injected into `index.html` as `window.SP_TIMEFRAMES`; the
  header buttons are built from it). Switching an existing timeframe off is
  one edit; Daily cannot be switched off. A deleted timeframe needs its code
  restored from git first. Never write `timeframe === 'X' ? a : b`: loop the
  table.
- Hourly entries are NOT added to the Daily performance ledger.
- **Removed, and not to be brought back unless the user asks by name:**
  5m/10m/30m/4H/6H/12H/3D charts and 15m/30m/4H signals. 15m came back as a
  chart only on 2026-12-22 (user asked by name). 2H came back as a
  chart only on 2026-12-11 (user asked by name; it had been removed on
  2026-11-02 and 2026-11-20) and took 1H's signals on 2026-12-12. 3H was
  added as a chart only on 2026-12-16 and took 2H's signals the same day
  (2H a chart only since). 6H (a chart only from 2026-12-26) and
  3D (back for a few hours) were both removed on 2026-12-27 at the user's word. The 5m download
  stays for `quotes.json`, the currency indices and the 15m chart. Their old R2 folders are
  deleted by `publish.prune_retired_chart_folders`.
- **Finished bars only.** No timeframe is computed on a bar whose session is
  still open: `data_fetcher.drop_unfinished_daily` / `drop_unfinished_1h`
  and the resamplers drop the bar in progress (a daily bar is final once the
  UTC day after its date has begun). The cache keeps the raw bar so a late volume can still heal.
  **Display exceptions (charts only; no signal, alert or ledger reads them):**
  the Daily chart's last bar is today's bar in progress (`build_daily` reads
  the cache, which keeps the raw bar); 1H carries the forming hour
  (`chart_feed._attach_forming`), and so do 2H and 3H; Monthly and Yearly the month and year in
  progress (user, 2026-11-26: "Yes monthly can also show progress"):
  `chart_feed.forming_feed` writes them, with the period before (`prev`), to
  `chart/M|Y/forming.json` every hourly run from the Daily bundles, and
  `app.js reelWithFeedForming` puts them on the M/Y chunks (Yearly keeps its
  own `yearly_bundle` copy when that is newer). On screen, they all follow
  the live price every 30s (`LIVE_CHART_TFS`: 15m, 1H, 2H, 3H, D, M, Y) (user, 2026-11-23: "price feed changes must happen
  on open chart"; `app.js reelDisplayBundle`, `reelLiveLastBar`,
  `LIVE_CHART_TFS`, 25% band). 15m also adds whole new bars between runs
  (`LIVE_BARS_TFS`, `reelWithLiveBars`; no signal reads them). Do not extend this to another timeframe
  without the user asking.

## Signals

- **One rules file: `HOW_I_READ_THE_MARKET.md`** (user, 2026-12-23): the rules as
  the app runs them, in plain words. A signal change updates it in the same PR
  and deletes the old wording; do not start a second rules file.
- **B1/S1** trend change: a close past MA500 that stands for 20 Daily / 16
  intraday candles · **B2/S2** recovery through MA50 · **B3/S3** wick at MA250 ·
  **B4/S4** hold at MA500 · **B5/S5** close past the last top/bottom (Daily chart only).
  Engine: `workflow_signals.py`, with B2-B4 from `signals.py`.
- `signal_confidence` (high/standard/low) is the backtest expectancy of that
  code × timeframe × asset class from `confidence_map.json`, written by
  `python3 backtest.py --since 2016-01-01`, then shifted ±1 by
  `config.CONTEXT_RULES` in `main.apply_context_confidence` (reason in
  `confidence_context`). **Re-run the backtest after any signal-rule change.**
- Column prefix: Daily has none, 1H is `h1_`, 3H is `h3_` (2H has none since 2026-12-16). In `app.js`, `f(field)` adds the
  active prefix: pass the UNPREFIXED name (`f('volume_spike_flag')`); an
  already-prefixed name double-prefixes and silently reads `undefined`.

## Pipeline and schedule (times UTC as in code; SAST = UTC+2)

- **Hourly data run:** the Cloudflare Cron Worker (`webapp/cron-worker`,
  crons `25 * * * *` and `55 * * * *`) dispatches `publish.yml` at :25 every
  hour, 24/7. The :55 run is a backup that dispatches only when no run was
  created in the last 45 minutes or the latest one finished without success.
  `publish.yml` has no cron of its own. It runs `main.py --profile ma500`
  (with `FETCH_MAX_AGE_HOURS=1`), publishes to R2, then runs `health_check.py`
  and the shape audit.
- **App release:** `deploy-app.yml` on PRs validates only; the Cloudflare
  token is set on the deploy/upload steps alone, so no PR step sees it. On
  `main` it validates, generates data, uploads R2, deploys the UI to the
  `release-check` preview (https://release-check.swingpulse200.pages.dev) and
  runs the live checks against it; only if they pass does it deploy the sync
  and cron Workers and the production Pages project, then checks the live app
  again. The preview reads the same R2 data and Workers as production.
- **Weekly/Monthly charts:** `publish-htf.yml`. **Watchdog:** `publish-watchdog.yml`.
- **Non-US index intraday prices (2026-12-21):** the indices in
  `config.CAPITAL_SOURCE` (DAX, EU50EUR, UK100, FRA40, SPAIN35, NETH25, IT40,
  SW20, HANGSENG, AUS200, CHINA50) take their 1H/2H/3H bars and 5m quotes from the
  user's Capital.com DEMO account (`capital_feed.py`), as the US indices take
  theirs from futures. Daily stays Yahoo. It is on only when the
  `CAPITAL_API_KEY`, `CAPITAL_API_PASSWORD` and `CAPITAL_IDENTIFIER` secrets
  reach the job (`publish.yml` and `deploy-app.yml`'s data steps); without them
  the cash index is used. The key expires after one year (made 2026-12-21).
  Never print a credential or account detail: the repo and its Actions logs
  are public. Check the feed with `tools/check_capital_feed.py`.
  quotes.json `oh` carries Capital.com's hours this week, which the
  Watchlist's "Opens" label follows (`freshness.js publishedSession`).
  Capital.com has no CAN60, SA40, NQTW or CHINAH; those stay on Yahoo.
  SING25 (Singapore 25, ticker `CAPITAL:SG25`) has no Yahoo listing at all:
  every feed of it, Daily included, is Capital.com. Time grid and shading: the Capital.com indices
  and NI225 share the US indices' scope (`app.js ROUND_THE_CLOCK_INDICES`, kept
  equal to config.CAPITAL_SOURCE by tests/capital_feed_test.py); the five on
  exchange hours share the EU scope.
- Stale banner: the app flags `now - summary.fetched_at > 32h`.
- A failed run sets `status.json` on R2 to `state: 'failed'` and pushes a
  failure notification.

## Cloudflare

- R2 data: `https://pub-e74b1a3a64724b07a76b853093e21240.r2.dev/ma500/`
- `signals.json`, `trends.json`, `backtest.json`, `shape_similarity.json` and
  the chart feed are gzipped under plain `.json` names; `upload_to_r2` sets
  `Content-Encoding`. Python readers must gunzip. `summary.json` stays plain
  (`publish-watchdog.yml` curls it).
- **Page headers:** `publish.build_ui` writes a Pages `_headers` file
  (`publish.pages_headers`: Content-Security-Policy, X-Frame-Options DENY,
  Referrer-Policy, Permissions-Policy). A new host the front end fetches from
  must be added to `publish.content_security_policy`; the build stops
  (`check_policy_hosts`) when a front-end file names one that is missing.
- Sync Worker (`webapp/sync-worker`): `/sync`, `/sync/auth`, `/sync/backup`,
  `/push/*`. A per-user password token (trust on first use); a blob is merged,
  not replaced; an empty starred list over a populated one is refused (409)
  unless `?allowEmpty=1`; a recovery copy is kept at `<user>:prev`, taken at
  most once an hour (`PREV_EVERY_MS`): KV's free tier allows 1,000 writes a day.

## App

- Tabs: **Watchlist · Charts · Alerts · Market** (`index.html` nav).
  - Alerts = pane `#pane-scanner`, container `#alertsPane`, data `alerts.json`
    from `webapp/alerts_feed.py`.
  - Market = pane `#pane-dashboard`, container `#marketToday`, data
    `market.json` (`webapp/market_feed.py`) plus movers, sector rotation
    (`rotation.py`) and market ranking.
  - Nothing asks the user to type anything in (no journal; user, 2026-09-27),
    except the **Position** drawing (user, 2026-12-02: "Yes" to overriding the
    rule for it): Draw → Buy pos. or Sell pos. (`kind: 'pos'`; Flip changes side
    later), with entry, target, stop, amount, balance,
    max loss % and hold days typed in its own tab. Maths in
    `modules/position-tool.js`; sizes and swaps are the user's XM Standard
    statements (Nov 2026). "Hide positions" is a per-device switch
    (`sp-pos-hidden`). History: CHANGE_NOTES 2026-12-02.
- Front end: vanilla JS. `static/js/app.js` is the coordinator and chart
  renderer; `static/js/modules/` holds the extracted pieces. `index.html` is
  the shell.
- **No chart library.** Charts are hand-built SVG in `app.js`. Chart.js was
  removed on 2026-11-11 (it only styled a hidden gauge). If a CDN script is
  ever added again, pin an exact version with an SRI `integrity=` hash.
- **The build minifies** `app.js`, the modules and `style.css`
  (`publish._minify_assets`, esbuild pinned). `SP_NO_MINIFY=1` ships readable
  files. Literal rewrites in `build_ui` must stay BEFORE the minify step.
- **Failures:** use `reportFailure(where, err, notice?)`, `storeWork()` for
  saving the user's work to the device, and `renderSection()` for a card.
  Never add an empty `catch` except around storage/preference or pointer
  capture.
- **Cache-busting:** after any UI change, bump the `?v=` of every changed
  file in `index.html`. The Stop hook `.claude/hooks/check_version_bump.py`
  warns about a missed one. Current versions:
  `grep -oE '[a-z-]+\.(js|css)\?v=[0-9]+' webapp/templates/index.html`
- Helpers to reuse: `formatPrice`, `escText` and the other formatters in
  `modules/format.js`; `matchesSearch(item, query)` in `app.js`. Escape any
  data put into `innerHTML` with `escText`.
- `<body data-profile="__APP_PROFILE__">` is patched to `ma500` by
  `publish.build_ui()`.

## Data rules that have been bitten before

1. **Volume baselines exclude unreported bars:** read `volume_average`
   (`indicators._reported_volume` masks zeros). Never average raw `Volume`.
2. **`fetch()` re-requests the last cached date** and `_append_new_bars`
   dedupes `keep='last'`, so a bar fetched mid-session gets corrected.
3. **Split protection:** `data_fetcher._unadjusted_split` and
   `_history_mismatch` (re-checks `PROBE_DAYS` of cached closes) force a full
   re-download when Yahoo re-adjusts history.
4. **Auto-retired instruments:** an instrument whose last daily bar is more
   than `STALE_INSTRUMENT_DAYS` behind is dropped from that run
   (`main._retire_stale` → `output_ma500/retired_instruments.json`, read only
   via `instruments.load_retired()`), with an outage guard, and
   `tools/retired_issues.py` opens a GitHub issue per stoppage.
5. **`rotation_paper.json` accumulates**: R2 is its source of truth; it is
   not saved when R2 cannot be read.

## Before you push

- Lint: `ruff check .` and ESLint (`npm install --no-save eslint@9.39.1
  @eslint/js@9.39.1 globals@16.5.0 && npx --no-install eslint --quiet`), both
  from `swing_generator/`. Real bugs only, no style rules.
- Unit and engine checks: the command list in `.github/workflows/test.yml`
  (golden snapshot first: `python3 tests/golden_test.py`).
- Dependencies are pinned exactly in `requirements.txt`; change one pin at a
  time and let the golden test say whether signals moved.
- Browser checks: `python3 webapp/publish.py --ui-only --build-only &&
  python3 tests/browser_fixture.py`, serve `webapp/publish/ui` on port 8000,
  then `node tests/app_smoke.cjs`, `node tests/saved_work_browser.cjs`,
  `node tests/ipad_workspace.cjs` and `node tests/desktop_workspace.cjs`
  (the last two need `@playwright/test`).
- **Checks that only run on a deployed page** cannot be caught by the steps
  above: `tools/validate_hourly_release.py --live [--url]` and
  `tests/chart_readability_browser.cjs` read a deployed page. On `main` they
  run against the `release-check` preview first, so a failure stops the
  release before production. Before changing
  `index.html`'s structure, ids or injected tokens, grep `tools/` and `tests/`
  for what they look for (2026-11-11: the live check looked for a button id
  that had moved into JavaScript, and the deploy went red after going live).
- Payload shape: `python3 tools/shape_audit.py` (`--only code` for front-end
  vocabulary). `tools/shape_audit_replay.py` re-proves the auditor locally.

## Common tasks

- **Add an instrument:** edit `../Instruments.txt` (pipe-delimited).
- **Add a signal column:** `config.py` `OUTPUT_COLUMNS` +
  `_tf_signal_columns()`, compute in `main.py`, read in `app.js`.
- **Change thresholds:** constants in `config.py`, then re-run the backtest.
- **Local run:** `python3 main.py --profile ma500`; local server
  `cd webapp && python3 server.py` → http://localhost:5050 (this machine only;
  `SWINGPULSE_HOST=0.0.0.0` opens it to the local network).
- **Manual data run:** Actions → `publish.yml` → Run workflow.
