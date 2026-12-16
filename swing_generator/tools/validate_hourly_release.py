"""Check the complete hourly payload before publishing, and optionally on R2."""
import argparse
from datetime import datetime
import gzip
import json
import re
from pathlib import Path
import sys
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'webapp')]
from publish import R2_BASE_URL
# The same slow-R2 handling as the publish health check (2026-10-28: this
# check's first live read hung for 13 minutes and held the release lock).
from tools.health_check import FETCH_TRIES, FETCH_WAIT, _read_all

parser = argparse.ArgumentParser()
parser.add_argument('--live', action='store_true')
# The page --live checks. deploy-app.yml checks the release-check preview
# before production, then production after it.
parser.add_argument('--url', default='https://swingpulse200.pages.dev')
args = parser.parse_args()

def live_timeframes(html):
    """Timeframe codes in the page's injected table, or None when the page has none."""
    m = re.search(r'window\.SP_TIMEFRAMES = (\[.*?\]);</script>', html, re.S)
    if not m:
        return None
    try:
        return [t['code'] for t in json.loads(m.group(1))]
    except (ValueError, KeyError, TypeError):
        return None


def read_live(relative):
    """A slow or stalled R2 read is retried; an HTTP error fails at once."""
    wait = FETCH_WAIT
    for n in range(1, FETCH_TRIES + 1):
        req = urllib.request.Request(f'{R2_BASE_URL}/{relative}?releasecheck={time.time_ns()}',
                                     headers={'User-Agent': 'SwingPulse-releasecheck/1.0'})
        try:
            with urllib.request.urlopen(req, timeout=60) as response:
                return _read_all(response)
        except urllib.error.HTTPError:
            raise
        except (TimeoutError, urllib.error.URLError, ConnectionError) as exc:
            if n == FETCH_TRIES:
                raise
            print(f'{relative}: read failed ({exc}), try {n + 1} of {FETCH_TRIES} in {wait}s', flush=True)
            time.sleep(wait)
            wait *= 2

def read(relative):
    if args.live:
        raw = read_live(relative)
    else:
        raw = (ROOT / 'webapp' / 'publish' / 'data_ma500' / relative).read_bytes()
    if raw[:2] == b'\x1f\x8b':
        raw = gzip.decompress(raw)
    return json.loads(raw)

rows = read('signals.json')['data']
# 1H keeps computing its B1/S1 columns, hidden in the app; 2H's are the app's
# intraday signals since 2026-12-12.
for pre in ('h1_', 'h2_'):
    assert rows and all(f'{pre}primary_signal' in r and f'{pre}close' in r for r in rows), f'{pre} columns missing'
    assert all(r[f'{pre}primary_signal'] in ('', 'B1', 'S1') for r in rows), f'{pre} signal other than B1/S1'
index = read('chart/index.json')
trends = read('trend_channels.json')['tf']
assert all(tf in trends for tf in ('2H', 'D'))
# 30m removed 2026-11-11: no trend read, chart events, alerts or columns.
assert '30m' not in trends, '30m trend read is back'
assert '30m' not in index.get('events_by_tf', {}), '30m chart events are back'
assert not any(k.startswith(('m30_', 'h4_')) for k in rows[0]), '30m/4H columns are back'
# 4H removed for good on 2026-11-20. 1H is hidden since 2026-12-12: no trend
# read, chart events or alerts (its chart is still built).
assert '4H' not in trends and '1H' not in trends, '1H/4H trend read: 1H is hidden, 4H removed'
assert not {'1H', '4H'} & set(index.get('events_by_tf', {})), '1H/4H chart events: 1H is hidden, 4H removed'
assert len(trends['2H']) >= len(rows) * 0.8, '2-hour chart coverage below 80%; stopping release'
alerts = read('alerts.json')
assert all(e[1] in ('2H', 'D') for e in alerts['ev']), 'An alert on a timeframe other than 2H / Daily'
name = next(iter(trends['2H']))
cid = index['chunks'][name]
bundle = read(f'chart/2H/{cid}.json')['data'][name]
assert bundle['p'] in ([50], [50, 250], [50, 250, 500]), '2H ribbon is not 50/250/500'
assert bundle['t'] and 'sg' in bundle and 'xm' in bundle and 'context' in bundle, '2H chart without its signals'
assert all(code in ('B1', 'S1') for _, code in bundle['sg'])
# Session-anchored bars counted from the 1H feed: the TYPICAL spacing is 2
# hours (a bar starts at its first hourly bar, so a hole in the hourly feed
# can put one start closer to the last).
stamps = [datetime.strptime(t, '%Y-%m-%d %H:%M') for t in bundle['t'][-60:]]
gaps = sorted((b - a).total_seconds() / 3600 for a, b in zip(stamps, stamps[1:]))
assert gaps and gaps[len(gaps) // 2] >= 2 - 1e-9, f'2H bars typically under 2h apart: {gaps[:5]}'
# 3H (2026-12-16, chart only): the same chunk carries 3H charts for most of
# the instruments its 2H covers (a 3H bar needs 1.5x the hourly history of a
# 2H one, so a young listing may have 2H and no 3H). No signals;
# session-anchored bars typically 3 hours apart.
h2_chunk = read(f'chart/2H/{cid}.json')['data']
h3_chunk = read(f'chart/3H/{cid}.json')['data']
assert len(h3_chunk) >= len(h2_chunk) * 0.8, f'3-hour chart coverage below 80% in chunk {cid}: {len(h3_chunk)} of {len(h2_chunk)}'
h3 = h3_chunk.get(name) or next(iter(h3_chunk.values()))
assert h3 and h3['t'] and h3['p'] in ([50], [50, 250], [50, 250, 500]), '3H chart missing or without its ribbon'
assert not any(k in h3 for k in ('sg', 'xm', 'context')), '3H chart carries signals; it is a chart only'
stamps3 = [datetime.strptime(t, '%Y-%m-%d %H:%M') for t in h3['t'][-60:]]
gaps3 = sorted((b - a).total_seconds() / 3600 for a, b in zip(stamps3, stamps3[1:]))
assert gaps3 and gaps3[len(gaps3) // 2] >= 3 - 1e-9, f'3H bars typically under 3h apart: {gaps3[:5]}'
# The hidden 1H chart is still built.
h1 = read(f'chart/1H/{cid}.json')['data'].get(name)
assert h1 and h1['t'] and 'context' not in h1, '1H chart missing, or still carrying signal context'
if args.live:
    template = (ROOT / 'webapp' / 'templates' / 'index.html').read_text()
    expected_asset = re.search(r'app\.js\?v=\d+', template).group(0)
    # Pages publication can finish before its production alias updates.
    deadline = time.monotonic() + 60
    while True:
        # Pages can answer 500 for a few seconds right after a deploy (release
        # of 2026-12-12 06:35 and 06:43 UTC: both checks failed on their first
        # request, 3 s after the deploy, while the same page passed seconds
        # later). A server error or a dropped connection is retried until the
        # deadline like an old build; a 4xx still fails at once.
        try:
            with urllib.request.urlopen(urllib.request.Request(
                    f'{args.url.rstrip("/")}/?releasecheck={time.time_ns()}',
                    headers={'User-Agent': 'SwingPulse-releasecheck/1.0'}), timeout=20) as response:
                html = response.read().decode()
        except urllib.error.HTTPError as error:
            if error.code < 500 or time.monotonic() >= deadline:
                raise
            print(f'Pages answered HTTP {error.code}; retrying', flush=True)
            time.sleep(5)
            continue
        except (urllib.error.URLError, TimeoutError) as error:
            if time.monotonic() >= deadline:
                raise
            print(f'Pages request failed ({error}); retrying', flush=True)
            time.sleep(5)
            continue
        # The timeframe buttons are built by app.js from the table the build
        # injects (config.TIMEFRAME_TABLE -> window.SP_TIMEFRAMES, 2026-11-11),
        # so the released page is recognised by that table, not by button markup.
        codes = live_timeframes(html)
        if codes is not None and '2H' in codes and expected_asset in html:
            assert '30m' not in codes, 'Retired 30m control remains live'
            assert '4H' not in codes, 'Retired 4H control remains live'
            assert '1H' not in codes, 'Hidden 1H is in the live timeframe table'
            assert '3H' in codes, '3H is missing from the live timeframe table'
            break
        assert time.monotonic() < deadline, 'Live UI is still the previous build'
        print('Waiting for the new Pages assets to reach the production URL', flush=True)
        time.sleep(5)
print(f'PASS: {len(rows)} instruments, {len(trends["2H"])} 2-hour charts with signals, 3H chart only, 1H hidden, no 4H, B1/S1 markers, alerts and trend payloads')
