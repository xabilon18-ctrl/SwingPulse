"""EU index CFDs from Capital.com (capital_feed.py), offline.

Capital.com's replies are canned here. Checked: its bars come out shaped like
Yahoo's (mid prices, UTC); the redirect is off without the CAPITAL_* secrets,
so the engine and its golden files are untouched by default; a session error
names no credential; windows are paged and empty windows skipped; and a
'CAPITAL:' source gets a cache file name and a download route of its own.
"""
import os
from pathlib import Path
import sys
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pandas as pd


ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'webapp')]
import capital_feed
import data_fetcher
from config import CAPITAL_SOURCE, H4_SOURCE

SECRETS = {'CAPITAL_API_KEY': 'k-123', 'CAPITAL_API_PASSWORD': 'p-456', 'CAPITAL_IDENTIFIER': 'me@example.com'}
NO_SECRETS = {k: '' for k in SECRETS}


def bar(utc, o, h, low, c, spread=2.0):
    side = lambda m: {'bid': m - spread / 2, 'ask': m + spread / 2}   # noqa: E731
    return {'snapshotTime': utc, 'snapshotTimeUTC': utc, 'openPrice': side(o), 'highPrice': side(h),
            'lowPrice': side(low), 'closePrice': side(c), 'lastTradedVolume': 42}


class FrameTests(unittest.TestCase):
    def test_mid_prices_on_utc_instants(self):
        df = capital_feed.frame([bar('2026-12-18T08:00:00', 10, 12, 9, 11),
                                 bar('2026-12-18T07:00:00', 9, 10, 8, 10)], '1h')
        self.assertEqual(list(df.columns), ['Open', 'High', 'Low', 'Close', 'Volume'])
        self.assertEqual(str(df.index.tz), 'UTC')
        self.assertTrue(df.index.is_monotonic_increasing)
        self.assertEqual(df['Close'].tolist(), [10.0, 11.0])
        self.assertEqual(df.index.name, 'date')

    def test_daily_bars_on_naive_dates(self):
        df = capital_feed.frame([bar('2026-12-18T00:00:00', 10, 12, 9, 11)], '1d')
        self.assertIsNone(df.index.tz)
        self.assertEqual(str(df.index[0].date()), '2026-12-18')

    def test_incomplete_bar_is_dropped(self):
        broken = bar('2026-12-18T08:00:00', 10, 12, 9, 11)
        broken['closePrice'] = None
        self.assertTrue(capital_feed.frame([broken], '1h').empty)


class RedirectTests(unittest.TestCase):
    def test_off_without_secrets(self):
        with patch.dict(os.environ, NO_SECRETS):
            for ticker in CAPITAL_SOURCE:
                if ticker in data_fetcher.SGX_FRONT:      # CHINA50 falls back to its SGX future
                    self.assertTrue(data_fetcher.h4_ticker(ticker).endswith('.SI'))
                elif ticker in H4_SOURCE:                 # US500 ... to its CME future
                    self.assertEqual(data_fetcher.h4_ticker(ticker), H4_SOURCE[ticker])
                else:
                    self.assertEqual(data_fetcher.h4_ticker(ticker), ticker)

    def test_on_with_secrets(self):
        with patch.dict(os.environ, SECRETS):
            self.assertEqual(data_fetcher.h4_ticker('^GDAXI'), 'CAPITAL:DE40')
            self.assertEqual(data_fetcher.h4_ticker('^NDX'), 'CAPITAL:US100')
            self.assertEqual(data_fetcher.h4_ticker('SB=F'), 'SB=F')      # sugar stays on Yahoo
            self.assertEqual(data_fetcher.h4_ticker('AAPL'), 'AAPL')

    def test_cache_file_name(self):
        name = os.path.basename(data_fetcher._cache_path('CAPITAL:DE40', suffix='1h'))
        self.assertEqual(name, 'CAPITAL_C_DE40_1h.parquet')

    def test_full_download_routes_capital(self):
        canned = capital_feed.frame([bar('2026-12-18T08:00:00', 10, 12, 9, 11)], '1h')
        with patch.object(capital_feed, 'download', return_value=canned) as dl, \
             patch.object(data_fetcher.yf, 'Ticker') as yahoo:
            out = data_fetcher._full_download('CAPITAL:DE40', datetime(2026, 12, 1), datetime(2026, 12, 19), '1h')
        dl.assert_called_once()
        yahoo.assert_not_called()
        self.assertEqual(out['Close'].tolist(), [11.0])


class HoursTests(unittest.TestCase):
    WEEK = {'mon': ['00:00 - 22:00', '22:05 - 00:00'], 'tue': ['00:00 - 22:00', '22:05 - 00:00'],
            'wed': ['00:00 - 22:00', '22:05 - 00:00'], 'thu': ['00:00 - 18:15'], 'fri': [], 'sat': [],
            'sun': ['23:00 - 00:00'], 'zone': 'UTC'}     # DE40 as returned on 2026-12-21

    def test_spans_in_utc_minutes_from_sunday(self):
        spans = capital_feed.session_spans(self.WEEK)
        self.assertEqual(spans[0], [[1380, 1440]])
        self.assertEqual(spans[1], [[0, 1320], [1325, 1440]])
        self.assertEqual(spans[4], [[0, 1095]])
        self.assertEqual(spans[5], [])
        self.assertEqual(len(spans), 7)

    def test_other_zones_and_garbage_are_refused(self):
        self.assertIsNone(capital_feed.session_spans({**self.WEEK, 'zone': 'Europe/Berlin'}))
        self.assertIsNone(capital_feed.session_spans({'mon': ['nonsense'], 'zone': 'UTC'}))
        self.assertIsNone(capital_feed.session_spans(None))


class Sing25Tests(unittest.TestCase):
    """SING25's own ticker is CAPITAL:SG25: every feed, Daily included, is Capital.com."""
    def test_daily_downloads_route_to_capital(self):
        canned = capital_feed.frame([bar('2026-12-18T00:00:00', 430, 432, 429, 431)], '1d')
        with patch.object(capital_feed, 'download', return_value=canned) as dl, \
             patch.object(data_fetcher.yf, 'Ticker') as yahoo:
            out = data_fetcher._full_download('CAPITAL:SG25', datetime(2012, 1, 1), datetime(2026, 12, 19))
        yahoo.assert_not_called()
        self.assertEqual(dl.call_args.args[:2], ('CAPITAL:SG25', '1d'))
        self.assertEqual(str(out.index[0].date()), '2026-12-18')

    def test_whole_history_is_25_years_daily(self):
        seen = {}

        class Fake:
            def download(self, epic, interval, start, end):
                seen[interval] = (end - start).days
                return capital_feed.frame([bar('2026-12-18T00:00:00', 1, 2, 0.5, 1.5)], interval)
        with patch.object(capital_feed, '_session', Fake()):
            capital_feed.download('CAPITAL:SG25', '1d', period='max')
            capital_feed.download('CAPITAL:SG25', '1h', period='max')
        self.assertEqual(seen, {'1d': 9131, '1h': 729})

    def test_listed_and_not_redirected(self):
        from instruments import load_instruments
        row = [i for i in load_instruments(include_retired=True) if i['name'] == 'SING25']
        self.assertEqual([r['ticker'] for r in row], ['CAPITAL:SG25'])
        with patch.dict(os.environ, SECRETS):
            self.assertEqual(data_fetcher.h4_ticker('CAPITAL:SG25'), 'CAPITAL:SG25')


class OwnTickerQuoteTests(unittest.TestCase):
    def test_chart_feed_finds_the_same_cache_files(self):
        import chart_feed
        for t in ('CAPITAL:SG25', '^GDAXI', 'NQ=F', 'BRK-B'):
            self.assertEqual(chart_feed._cache_name(t, 'x'), os.path.basename(data_fetcher._cache_path(t, suffix='x')))

    def test_quote_for_a_capital_only_ticker(self):
        """SING25 had signals but no quote on 2026-12-22: chart_feed looked for
        'CAPITAL:SG25.parquet' while data_fetcher wrote CAPITAL_C_SG25.parquet."""
        import tempfile
        import chart_feed
        days = pd.bdate_range(end=pd.Timestamp('2026-12-21'), periods=30)
        daily = pd.DataFrame({'Open': 430.0, 'High': 432.0, 'Low': 428.0, 'Close': [430.0 + i * 0.1 for i in range(30)],
                              'Volume': 0.0}, index=days)
        five = pd.DataFrame({'Open': 433.0, 'High': 434.0, 'Low': 432.0, 'Close': 433.5, 'Volume': 0.0},
                            index=pd.date_range('2026-12-22 01:00', periods=24, freq='5min', tz='UTC'))
        with tempfile.TemporaryDirectory() as tmp:
            daily.to_parquet(os.path.join(tmp, chart_feed._cache_name('CAPITAL:SG25')))
            five.to_parquet(os.path.join(tmp, chart_feed._cache_name('CAPITAL:SG25', '5m')))
            with patch.object(data_fetcher, 'CACHE_DIR', tmp), patch.dict(os.environ, SECRETS), \
                 patch.object(capital_feed, 'opening_hours', return_value=None):
                q = chart_feed._quote_one(tmp, 'CAPITAL:SG25')
        self.assertIsNotNone(q)
        self.assertEqual(q['p'], 433.5)
        self.assertNotIn('y', q, 'no Yahoo symbol to poll')


class FuturesTests(unittest.TestCase):
    """The US indices, metals, energy and grains (user, 2026-12-31: "Let's switch to capital")."""
    def test_no_yahoo_future_or_level_reference_while_on(self):
        with patch.dict(os.environ, SECRETS):
            self.assertEqual(data_fetcher.five_min_fetch_list(['^GSPC', 'GC=F', 'HG=F']),
                             ['CAPITAL:US500', 'CAPITAL:GOLD', 'CAPITAL:COPPER'])
        with patch.dict(os.environ, NO_SECRETS):
            self.assertEqual(data_fetcher.five_min_fetch_list(['^GSPC', 'GC=F', 'HG=F']),
                             ['ES=F', '^GSPC', 'GC=F', 'XAUT-USD', 'HG=F'])

    def test_cotton_in_cents(self):
        class Fake:
            def download(self, epic, interval, start, end):
                return capital_feed.frame([bar('2026-12-18T00:00:00', 0.84, 0.86, 0.83, 0.85, 0.0)], interval)
        with patch.object(capital_feed, '_session', Fake()):
            self.assertAlmostEqual(capital_feed.download('CAPITAL:USCOTTON', '5m', period='2d')['Close'].iloc[0], 85)
            self.assertAlmostEqual(capital_feed.download('CAPITAL:COPPER', '5m', period='2d')['Close'].iloc[0], 0.85)

    def test_first_5m_download_is_all_the_cache_keeps(self):
        import tempfile
        from config import FIVE_MIN_KEEP_DAYS, FIVE_MIN_PERIOD
        for ticker, period in (('CAPITAL:GOLD', f'{FIVE_MIN_KEEP_DAYS}d'), ('SB=F', FIVE_MIN_PERIOD)):
            with tempfile.TemporaryDirectory() as tmp, patch.object(data_fetcher, 'CACHE_DIR', tmp), \
                 patch.object(data_fetcher, '_full_download', side_effect=ValueError('stop')) as dl:
                data_fetcher.fetch_5m(ticker)
            self.assertEqual(dl.call_args.kwargs['period'], period)

    def _quote(self, ticker, source, five_close):
        import tempfile
        import chart_feed
        days = pd.bdate_range(end=pd.Timestamp('2026-12-30'), periods=30)
        daily = pd.DataFrame({'Open': 99.9, 'High': 101.0, 'Low': 99.0, 'Close': 100.0, 'Volume': 0.0}, index=days)
        at = pd.date_range('2026-12-30 18:00', periods=len(five_close), freq='5min', tz='UTC')
        five = pd.DataFrame({k: five_close for k in ('Open', 'High', 'Low', 'Close')}, index=at, dtype=float)
        with tempfile.TemporaryDirectory() as tmp:
            daily.to_parquet(os.path.join(tmp, chart_feed._cache_name(ticker)))
            five.to_parquet(os.path.join(tmp, chart_feed._cache_name(source, '5m')))
            with patch.object(data_fetcher, 'CACHE_DIR', tmp), patch.dict(os.environ, SECRETS), \
                 patch.object(capital_feed, 'opening_hours', return_value=((),) * 7):
                return chart_feed._quote_one(tmp, ticker)

    def test_quotes(self):
        up = [100 + i * 0.01 for i in range(80)]       # past the 22:00 UTC break
        q = self._quote('HG=F', 'CAPITAL:COPPER', up)
        self.assertEqual(q['p'], up[-1])
        self.assertEqual(q['pc'], up[47])              # its own price at the break, not another contract's
        self.assertNotIn('y', q, 'the Yahoo future is another contract: not polled')
        self.assertIn('oh', q)
        gold = self._quote('GC=F', 'CAPITAL:GOLD', up)
        self.assertEqual((gold.get('y'), gold.get('yc'), 'oh' in gold, 'b' in gold), (None, 'XAUT-USD', False, False))
        us = self._quote('^GSPC', 'CAPITAL:US500', up)
        self.assertEqual((us['y'], 'yc' in us, 'b' in us), ('^GSPC', False, False))


class LiveTests(unittest.TestCase):
    def test_worker_lists_the_same_markets(self):
        import re
        from config import CAPITAL_SCALE
        js = (ROOT / 'webapp/cron-worker/src/index.js').read_text()
        body = re.search(r'const CAPITAL = \{([^}]*)\}', js).group(1)
        listed = {k: int(v) for k, v in re.findall(r'(\w+): (\d+)', body)}
        epics = {'SG25', *(s.split(':')[1] for s in CAPITAL_SOURCE.values())}
        self.assertEqual(listed, {e: CAPITAL_SCALE.get(e, 1) for e in epics})

    def test_the_app_polls_capital_only_when_the_worker_can(self):
        up = [100 + i * 0.01 for i in range(80)]
        ask = lambda t: FuturesTests._quote(self, t, CAPITAL_SOURCE[t], up)   # noqa: E731
        with patch.dict(os.environ, {'CAPITAL_LIVE': '1'}):
            self.assertEqual([(q['y'], q.get('yc')) for q in map(ask, ('HG=F', '^GSPC', 'GC=F', '^GDAXI'))],
                             [('CAPITAL:COPPER', None), ('CAPITAL:US500', '^GSPC'), ('CAPITAL:GOLD', 'XAUT-USD'), ('CAPITAL:DE40', '^GDAXI')])


class China50Tests(unittest.TestCase):
    def test_capital_replaces_the_sgx_future_only_when_on(self):
        with patch.dict(os.environ, SECRETS):
            self.assertEqual(data_fetcher.h4_ticker('2822.HK'), 'CAPITAL:CN50')
            self.assertEqual(data_fetcher.five_min_fetch_list(['2822.HK']), ['CAPITAL:CN50'])
        with patch.dict(os.environ, NO_SECRETS):
            self.assertTrue(data_fetcher.h4_ticker('2822.HK').startswith('CN-'))
            self.assertEqual(len(data_fetcher.five_min_fetch_list(['2822.HK'])), 3)


class GridScopeTests(unittest.TestCase):
    def test_every_capital_index_shares_the_us_time_grid(self):
        """app.js ROUND_THE_CLOCK_INDICES = NI225 + every config.CAPITAL_SOURCE index
        (user, 2026-12-22: round-the-clock indices adjust with the US)."""
        import re
        from instruments import load_instruments
        names = {i['ticker']: i['name'] for i in load_instruments(include_retired=True)}
        js = (ROOT / 'webapp/static/js/app.js').read_text()
        block = re.search(r'ROUND_THE_CLOCK_INDICES = \[([^\]]*)\]', js).group(1)
        listed = set(re.findall(r"'([^']+)'", block))
        own = {n for t, n in names.items() if t.startswith('CAPITAL:')}     # SING25
        us = {'^GSPC', '^NDX', '^DJI', '^RUT'}                              # that grid's own
        self.assertEqual(listed, {*own, *(names[t] for t in CAPITAL_SOURCE if not t.endswith('=F') and t not in us)})


class SessionTests(unittest.TestCase):
    def test_login_tries_demo_then_live_and_hides_credentials(self):
        s = capital_feed.Session()
        calls = []

        def refuse(method, url, body=None, headers=None, attempts=4):
            calls.append(url)
            raise capital_feed.CapitalError('HTTP 401 error.invalid.api.key from /session')
        with patch.dict(os.environ, SECRETS), patch.object(s, '_request', side_effect=refuse):
            with self.assertRaises(capital_feed.CapitalError) as ctx:
                s.login()
        self.assertEqual([u.split('/api')[0] for u in calls],
                         [capital_feed.DEMO_URL.split('/api')[0], capital_feed.LIVE_URL.split('/api')[0]])
        for secret in SECRETS.values():
            self.assertNotIn(secret, str(ctx.exception))

    def test_requests_overlap_but_start_apart(self):
        import concurrent.futures
        import time
        s, starts = capital_feed.Session(base=capital_feed.DEMO_URL), []
        s._headers = {'CST': 'x'}

        def slow(method, url, body=None, headers=None, attempts=4):
            starts.append(time.monotonic())
            time.sleep(0.3)
            return {}, {}
        t0 = time.monotonic()
        with patch.object(s, '_request', side_effect=slow), patch.object(capital_feed, 'PAUSE', 0.02), \
             concurrent.futures.ThreadPoolExecutor(5) as ex:
            list(ex.map(lambda i: s.get('markets'), range(5)))
        self.assertLess(time.monotonic() - t0, 0.9)
        self.assertTrue(all(b - a >= 0.015 for a, b in zip(starts, starts[1:])))

    def test_one_new_login_for_an_expired_session(self):
        s = capital_feed.Session(base=capital_feed.DEMO_URL)
        s._headers = {'CST': 'old'}

        def answer(method, url, body=None, headers=None, attempts=4):
            if headers['CST'] == 'old':
                raise capital_feed.CapitalError('HTTP 401 from /markets')
            return {'ok': 1}, {}

        def login():
            s._headers = {'CST': 'new'}
        with patch.object(s, '_request', side_effect=answer), patch.object(s, 'login', side_effect=login) as again:
            self.assertEqual([s.get('markets'), s.get('markets')], [{'ok': 1}, {'ok': 1}])
        again.assert_called_once()

    def test_no_secrets_no_request(self):
        s = capital_feed.Session()
        with patch.dict(os.environ, NO_SECRETS), patch.object(s, '_request') as req:
            with self.assertRaises(capital_feed.CapitalError):
                s.login()
        req.assert_not_called()

    def test_download_pages_windows_and_skips_empty_ones(self):
        s = capital_feed.Session(base=capital_feed.DEMO_URL)
        s._headers = {'CST': 'x', 'X-SECURITY-TOKEN': 'y'}
        asked = []

        def prices(epic, interval, start, end, count=capital_feed.PRICES_MAX):
            asked.append((start, end))
            if len(asked) == 1:
                raise capital_feed.CapitalError('HTTP 404 error.prices.not-found from /prices/DE40')
            return [bar(start.strftime('%Y-%m-%dT%H:00:00'), 1, 2, 0.5, 1.5)]
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        end = start + timedelta(hours=capital_feed.WINDOW_BARS * 2 + 5)
        with patch.object(s, 'raw_prices', side_effect=prices):
            df = s.download('DE40', '1h', start, end)
        self.assertEqual(len(asked), 3)
        self.assertEqual(asked[0][0], start)
        self.assertEqual(asked[-1][1], end)
        self.assertEqual(len(df), 2)

    def test_too_long_window_is_split(self):
        s = capital_feed.Session(base=capital_feed.DEMO_URL)
        spans = []

        def prices(epic, interval, start, end, count=capital_feed.PRICES_MAX):
            spans.append(end - start)
            if end - start > timedelta(hours=200):
                raise capital_feed.CapitalError('HTTP 400 error.invalid.max.daterange from /prices/DE40')
            return [bar(start.strftime('%Y-%m-%dT%H:00:00'), 1, 2, 0.5, 1.5)]
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        with patch.object(s, 'raw_prices', side_effect=prices), patch.object(capital_feed, 'WINDOW_BARS', 500):
            df = s.download('DE40', '1h', start, start + timedelta(hours=500))
        # 500h refused -> 250h refused -> 125h, 125h; then the second 250h the same way
        self.assertEqual([sp // timedelta(hours=1) for sp in spans], [500, 250, 125, 125, 250, 125, 125])
        self.assertEqual(len(df), 4)

    def test_other_errors_are_not_swallowed(self):
        s = capital_feed.Session(base=capital_feed.DEMO_URL)
        with patch.object(s, 'raw_prices', side_effect=capital_feed.CapitalError('HTTP 403 error.forbidden')):
            with self.assertRaises(capital_feed.CapitalError):
                s.download('DE40', '1h', datetime(2026, 1, 1, tzinfo=timezone.utc),
                           datetime(2026, 1, 2, tzinfo=timezone.utc))

    def test_expired_session_logs_in_again_once(self):
        s = capital_feed.Session(base=capital_feed.DEMO_URL)
        s._headers = {'CST': 'old', 'X-SECURITY-TOKEN': 'old'}
        replies = [capital_feed.CapitalError('HTTP 401 error.invalid.session.token from /markets'),
                   ({'markets': [{'epic': 'DE40'}]}, {})]

        def request(method, url, body=None, headers=None, attempts=4):
            r = replies.pop(0)
            if isinstance(r, Exception):
                raise r
            return r
        with patch.object(s, '_request', side_effect=request), \
             patch.object(s, 'login') as login, patch.object(capital_feed, 'PAUSE', 0):
            self.assertEqual(s.search('Germany 40'), [{'epic': 'DE40'}])
        login.assert_called_once()

    def test_period_replaces_start(self):
        seen = {}

        class Fake:
            def download(self, epic, interval, start, end):
                seen.update(epic=epic, days=(end - start).days)
                return capital_feed.frame([bar('2026-12-18T08:00:00', 1, 2, 0.5, 1.5)], '5m')
        with patch.object(capital_feed, '_session', Fake()):
            capital_feed.download('CAPITAL:FR40', '5m', period='60d')
        self.assertEqual(seen, {'epic': 'FR40', 'days': 60})


if __name__ == '__main__':
    unittest.main(verbosity=1)
