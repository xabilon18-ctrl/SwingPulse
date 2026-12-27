"""Make a deterministic market fixture for the real app browser smoke test."""
import json
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'webapp'), str(ROOT / 'tests'), str(ROOT / 'tools')]
from hourly_test import hourly_frame
import main
import chart_feed
import data_fetcher
import publish
import publish_htf

out = ROOT / 'webapp' / 'publish' / 'browser-data'
out.mkdir(parents=True, exist_ok=True)
h1 = hourly_frame()
d = h1.copy()
d.index = pd.bdate_range(end=pd.Timestamp.now('UTC').tz_localize(None).normalize() - pd.Timedelta(days=1), periods=len(d))
meta = {'name': 'TEST', 'group': 'US Equity', 'sector': 'Technology', 'industry': 'Software'}
row, trends = main.process_instrument('TEST', d, meta, d.index[-1].date())
h_state = main._compute_1h_state(h1, 'Equity', h1.index[-1].date())
row.update(main._live_intraday(h_state, prefix='h1_'))
fires = out / 'h1-fires.json'
fires.write_text(json.dumps({'TEST': h_state[2]}))
# The 3H chart (the app's intraday chart since 2026-12-16, 2H hidden) needs
# more hours than 1H: 1,600 make only 33 3H bars once MA500 is warm. It reads
# the same hourly line carried 1,600 hours further back, so its newest bars are
# exactly h1's and every other chart keeps its own fixture.
_ext_idx = pd.date_range(end=h1.index[0] - pd.Timedelta(hours=1), periods=1600, freq='h', tz='UTC')
_ext_c = 100 + 15 * np.sin(np.arange(-len(_ext_idx), 0) / 70)
h3_src = pd.concat([pd.DataFrame({'Open': _ext_c, 'High': _ext_c + 1, 'Low': _ext_c - 1, 'Close': _ext_c,
                                  'Volume': 1000}, index=_ext_idx), h1])
_build_3h = chart_feed.build_3h
def _fixture_build_3h(cache_dir, ticker):
    with patch.object(chart_feed, 'load_1h', return_value=h3_src):
        return _build_3h(cache_dir, ticker)
# 6H (chart only, 2026-12-26) needs twice 3H's hours: the same line, further back.
_ext6_idx = pd.date_range(end=h3_src.index[0] - pd.Timedelta(hours=1), periods=3200, freq='h', tz='UTC')
_ext6_c = 100 + 15 * np.sin(np.arange(-1600 - len(_ext6_idx), -1600) / 70)
h6_src = pd.concat([pd.DataFrame({'Open': _ext6_c, 'High': _ext6_c + 1, 'Low': _ext6_c - 1, 'Close': _ext6_c,
                                  'Volume': 1000}, index=_ext6_idx), h3_src])
_build_6h = chart_feed.build_6h
def _fixture_build_6h(cache_dir, ticker):
    with patch.object(chart_feed, 'load_1h', return_value=h6_src):
        return _build_6h(cache_dir, ticker)
# 15m (chart only, 2026-12-22): its own finished 5m line, up to the last quarter.
_five_idx = pd.date_range(end=pd.Timestamp.now('UTC').floor('15min') - pd.Timedelta(minutes=5), periods=9000, freq='5min').tz_localize(None)
_five_c = 100 + 15 * np.sin(np.arange(len(_five_idx)) / 400)
m5_src = pd.DataFrame({'Open': _five_c, 'High': _five_c + 0.2, 'Low': _five_c - 0.2, 'Close': _five_c, 'Volume': 1000}, index=_five_idx)
# 3D (chart only, 2026-12-27) needs three times Daily's days: the same line, further back.
_d3_idx = pd.bdate_range(end=d.index[0] - pd.Timedelta(days=1), periods=2400)
_d3_c = 100 + 15 * np.sin(np.arange(-len(_d3_idx), 0) / 70)
d3_src = pd.concat([pd.DataFrame({'Open': _d3_c, 'High': _d3_c + 1, 'Low': _d3_c - 1, 'Close': _d3_c,
                                  'Volume': 1000}, index=_d3_idx), d])
with patch.object(chart_feed, 'load_1h', return_value=h1), \
     patch.object(chart_feed, '_read_daily', return_value=d3_src), \
     patch.object(chart_feed, 'load_5m', return_value=m5_src), \
     patch.object(chart_feed, 'build_3h', _fixture_build_3h), \
     patch.object(chart_feed, 'build_6h', _fixture_build_6h), \
     patch.object(chart_feed, 'build_daily', return_value={**chart_feed._bundle(d, [50, 250, 500], '%Y-%m-%d', bars=1000, context_tf='D'), 'references': chart_feed.reference_history(d)}):
    chart_feed.build_chart_feed(str(out), str(out), {'TEST': 'TEST'}, h1_fires_path=str(fires))
# A new listing's charts (user, 2026-12-21: "Show new listings with candles and
# no MAs"): 21 daily bars and 147 hours, built by the real builders, written
# apart. new_listing_checks.cjs serves them in TEST's place on its own page.
(out / 'new-listing').mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as _tmp, patch.object(data_fetcher, 'CACHE_DIR', _tmp), \
     patch.object(chart_feed, 'load_1h', return_value=h1.tail(147)):
    d.tail(21).to_parquet(Path(_tmp) / chart_feed._cache_name('TEST'))
    for _tf, _build in (('D', chart_feed.build_daily), ('3H', chart_feed.build_3h)):
        _young = _build(_tmp, 'TEST')
        assert _young and _young.get(chart_feed.CANDLES_ONLY) and _young['p'] == [], _tf
        (out / 'new-listing' / f'{_tf}.json').write_text(json.dumps(_young))
# Monthly as tools/publish_htf.py publishes it, from a deeper history than the
# Daily bundle carries (~25 years). There is no Weekly chart (removed
# 2026-11-16).
back = 1 + 0.3 * np.sin((np.arange(5000) - 5000) / 300)   # meets the fixture's first close
pc = float(d['Close'].iloc[0]) * back
deep = pd.concat([pd.DataFrame({'Open': pc, 'High': pc * 1.01, 'Low': pc * 0.99, 'Close': pc, 'Volume': 1000},
                               index=pd.bdate_range(end=d.index[0] - pd.Timedelta(days=1), periods=len(pc))), d])
# Yearly (2026-11-23) rides with it, from the same history: candles only.
built, _ = publish_htf.build({'TEST': 'TEST'}, ['M', 'Y'], lambda t: (deep, 'max'), workers=1)
publish_htf.write(out, 'M', built['M'], ['TEST'], str(d.index[-1].date()))
publish_htf.write(out, 'Y', built['Y'], ['TEST'], str(d.index[-1].date()))
# Active at last close (activity_feed): TEST's sector busy on Day and Week,
# quiet on Month, so the strip shows two rows.
for tf, period, hot in (('D', str(d.index[-1].date()), True), ('W', '2026-10-19', True), ('M', '2026-09-01', False)):
    (out / 'activity').mkdir(exist_ok=True)
    (out / 'activity' / f'{tf}.json').write_text(json.dumps({
        'tf': tf, 'period': period, 'active': int(hot), 'market_wide': False,
        'sectors': [{'sector': 'Technology', 'date': period, 'members': 9, 'counted': 9, 'big': 4,
                     'up': 4, 'down': 0, 'z': 2.4 if hot else 0.1, 'hot': hot, 'tilt': 'up',
                     'top': [['TEST', 3.1, 2.6]], 'order': ['TEST'], 'history_bars': 300}]}))
# Index tags (index_feed.py) under the full-screen chart's sector line.
(out / 'indices.json').write_text(json.dumps({
    'built': '2026-12-19', 'indices': ['S&P 500', 'Nasdaq 100'],
    'members': {'TEST': ['S&P 500', 'Nasdaq 100']}}))
stamp = pd.Timestamp.now('UTC').strftime('%Y-%m-%dT%H:%M:%SZ')
summary = publish.build_summary(pd.DataFrame([row]), str(d.index[-1].date()))
summary['fetched_at'] = stamp
for filename, payload in {
    'signals.json': {'data': [row], 'date': str(d.index[-1].date())},
    'summary.json': summary, 'status.json': {'state': 'ok', 'at': stamp},
    'ai-instruments.json': [],
    'trends.json': {'TEST': trends}, 'names.json': {'TEST': 'Test instrument'},
}.items():
    (out / filename).write_text(json.dumps(payload))
