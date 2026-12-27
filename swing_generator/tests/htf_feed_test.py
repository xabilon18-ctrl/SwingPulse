"""Weekly, Monthly and Yearly charts (tools/publish_htf.py), offline on the daily fixtures.

Checks the schedule (Mondays, the 3rd-5th, SAST), the fallback from Yahoo's
whole history to the Daily cache, that the bundles hold closed periods stamped
on their start, that Weekly carries its own Monthly overlay MAs, and that each
timeframe ships its own index — never the hourly one.
"""
import gzip
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'webapp'), str(ROOT / 'tools')]
import chart_feed
import data_fetcher
import publish_htf

FIXTURES = ROOT / 'tests' / 'fixtures'
TICKERS = {'Apple': 'AAPL', 'Bitcoin': 'BTC-USD', 'Gone': 'NOPE'}


def sast(day):
    return pd.Timestamp(day + ' 02:35', tz=publish_htf.SCHEDULE_TZ)


def fixture(ticker):
    path = FIXTURES / f'{ticker}_D.parquet'
    return pd.read_parquet(path) if path.exists() else None


def read_gz(path):
    with gzip.open(path, 'rt') as fh:
        return json.load(fh)


class ScheduleTests(unittest.TestCase):
    def test_weekly_on_mondays_monthly_on_the_3rd_to_5th(self):
        self.assertEqual(publish_htf.due(sast('2026-10-19')), ['W'])       # a Monday
        self.assertEqual(publish_htf.due(sast('2026-10-20')), [])
        # Yearly rides with Monthly (2026-11-23): same days, same download.
        for day in ('2026-11-03', '2026-11-04', '2026-11-05'):
            self.assertEqual(publish_htf.due(sast(day)), ['M', 'Y'], day)
        for day in ('2026-11-01', '2026-11-06', '2026-11-07'):
            self.assertEqual(publish_htf.due(sast(day)), [], day)
        self.assertEqual(publish_htf.due(sast('2027-05-03')), ['W', 'M', 'Y'])  # Monday the 3rd

    def test_yearly_rides_with_a_monthly_run_by_hand(self):
        # The workflow's 'M' choice runs `--tf M`: Yearly is published with it.
        self.assertEqual(publish_htf.with_riders(['M']), ['M', 'Y'])
        self.assertEqual(publish_htf.with_riders(['W']), ['W'])
        self.assertEqual(publish_htf.with_riders(['Y', 'M']), ['Y', 'M'])

    def test_schedule_is_read_in_sast(self):
        # 23:30 UTC on a Sunday is already Monday in SAST.
        self.assertEqual(publish_htf.due(pd.Timestamp('2026-10-18 23:30', tz='UTC')), ['W'])

    def test_workflow_crons_match_the_schedule(self):
        text = (ROOT.parent / '.github' / 'workflows' / 'publish-htf.yml').read_text()
        for cron, tf in (("'35 0 * * 1'", 'W'), ("'35 0 3-5 * *'", 'M')):
            self.assertIn(f'cron: {cron}', text)
            self.assertIn(f"{cron}{')' if tf == 'W' else ''}", text)
        self.assertNotIn('group: swingpulse-publish', text, 'an hourly run would drop a waiting one')

    def test_cache_restore_paths_match_the_publisher(self):
        # The path list is part of the actions cache version: any difference
        # and the restore finds nothing (the first run, 2026-10-19).
        import re
        workflows = ROOT.parent / '.github' / 'workflows'
        def paths(name):
            text = (workflows / name).read_text()
            block = re.search(r'path: \|\n((?:\s+swing_generator/\S+\n)+)\s+key: parquet-ma500', text)
            return block.group(1).split()
        self.assertEqual(paths('publish-htf.yml'), paths('publish.yml'))


class FetchTests(unittest.TestCase):
    def test_whole_history_first_then_the_daily_cache(self):
        with tempfile.TemporaryDirectory() as cache:
            shutil.copy(FIXTURES / 'AAPL_D.parquet', os.path.join(cache, chart_feed._cache_name('AAPL')))
            deep = fixture('AAPL')
            with patch.object(publish_htf, '_full_download', return_value=deep) as dl:
                df, source = publish_htf.fetch_deep('AAPL', cache)
            self.assertEqual(source, 'max')
            self.assertEqual(dl.call_args.kwargs, {'period': 'max'})
            with patch.object(publish_htf, '_full_download', side_effect=ValueError('429')):
                df, source = publish_htf.fetch_deep('AAPL', cache)
                self.assertEqual((source, len(df)), ('cache', len(deep)))
                self.assertEqual(publish_htf.fetch_deep('NOPE', cache), (None, 'none'))
            # Synthetic currency indices are never asked of Yahoo.
            shutil.copy(FIXTURES / 'AAPL_D.parquet', os.path.join(cache, chart_feed._cache_name('CCY_USD')))
            with patch.object(publish_htf, '_full_download') as dl:
                self.assertEqual(publish_htf.fetch_deep('CCY_USD', cache)[1], 'cache')
                dl.assert_not_called()


class BuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.built, cls.sources = publish_htf.build(
            TICKERS, ['W', 'M'], lambda t: (fixture(t), 'max' if fixture(t) is not None else 'none'), workers=2)

    def test_every_instrument_with_history_gets_both(self):
        self.assertEqual(set(self.built['W']), {'Apple', 'Bitcoin'})
        self.assertEqual(set(self.built['M']), {'Apple', 'Bitcoin'})
        self.assertEqual(self.sources, {'max': 2, 'none': 1})

    def test_closed_periods_stamped_on_their_start(self):
        weekly, monthly = self.built['W']['Apple'], self.built['M']['Apple']
        # The fixture ends Friday 2026-07-10: that week is closed, July is not.
        self.assertEqual(weekly['t'][-1], '2026-07-06')
        self.assertEqual(monthly['t'][-1], '2026-06-01')
        self.assertTrue(all(pd.Timestamp(t).weekday() == 0 for t in weekly['t']))
        self.assertTrue(all(pd.Timestamp(t).day == 1 for t in monthly['t']))
        self.assertEqual(weekly['p'], [50, 250, 500])
        self.assertEqual(monthly['p'], [50])

    def test_no_overlay_rides_in_the_weekly_or_monthly_bundles(self):
        # The Weekly bundle carried a Monthly overlay for the Weekly chart; the
        # chart and the overlay went on 2026-11-16 (the activity strip reads
        # bars and ribbon only).
        self.assertNotIn('mo', self.built['W']['Apple'])
        self.assertNotIn('mo', self.built['M']['Apple'])


class ThreeDayTests(unittest.TestCase):
    """3D (user, 2026-12-27): finished Daily bars in groups of three business
    days from a fixed epoch, stamped on their first day."""

    @staticmethod
    def build(daily, now):
        with patch.object(chart_feed, '_read_daily', return_value=daily), \
             patch.object(data_fetcher, '_utc_now', return_value=pd.Timestamp(now)):
            return chart_feed.build_3d('', 'TEST')

    def test_bars_group_three_finished_days(self):
        daily = YearlyTests.daily('2016-01-04', '2026-12-25')
        b = self.build(daily, '2026-12-27')
        self.assertEqual(b['p'], [50, 250, 500])
        for key in ('context', 'sg', 'xm', 'v'):
            self.assertNotIn(key, b)
        days = pd.bdate_range(b['t'][-1], periods=3)
        part = daily.loc[days]
        self.assertAlmostEqual(b['o'][-1], part['Open'].iloc[0], places=3)
        self.assertAlmostEqual(b['c'][-1], part['Close'].iloc[-1], places=3)
        self.assertAlmostEqual(b['h'][-1], part['High'].max(), places=3)
        self.assertAlmostEqual(b['l'][-1], part['Low'].min(), places=3)

    def test_a_group_is_a_bar_only_once_its_last_day_has_ended(self):
        daily = YearlyTests.daily('2016-01-04', '2026-12-25')
        last = pd.Timestamp(self.build(daily, '2026-12-27')['t'][-1])
        closing = last + pd.offsets.BDay(2)
        upto = daily.loc[:closing]
        # The closing day is in the cache but still trading, then ended.
        self.assertLess(pd.Timestamp(self.build(upto, closing + pd.Timedelta(hours=15))['t'][-1]), last)
        self.assertEqual(pd.Timestamp(self.build(upto, closing + pd.Timedelta(days=1))['t'][-1]), last)

    def test_the_days_in_progress_are_a_live_forming_candle(self):
        daily = YearlyTests.daily('2016-01-04', '2026-12-25')
        start = pd.Timestamp(self.build(daily, '2026-12-27')['t'][-1])
        for n in (1, 2, 3):   # days of the group so far, the last one still trading
            days = pd.bdate_range(start, periods=n)
            b = self.build(daily.loc[:days[-1]], days[-1] + pd.Timedelta(hours=15))
            f, part = b['forming'], daily.loc[days]
            self.assertLess(b['t'][-1], f['t'])
            self.assertEqual((f['t'], f['asof'], f['live']), (str(start.date()), str(days[-1].date()), True))
            closing = start + pd.offsets.BDay(2) + pd.Timedelta(days=1)
            self.assertEqual(f['closes_at'], f'{closing.date()}T00:00:00Z')
            self.assertAlmostEqual(f['o'], part['Open'].iloc[0], places=3)
            self.assertAlmostEqual(f['h'], part['High'].max(), places=3)
            self.assertAlmostEqual(f['c'], part['Close'].iloc[-1], places=3)
            self.assertEqual(len(f['m']), 3)
        self.assertNotIn('forming', self.build(daily.loc[:start + pd.offsets.BDay(2)], closing), 'ended: a closed bar')

    def test_a_holiday_closing_day_leaves_the_candle_forming(self):
        daily = YearlyTests.daily('2016-01-04', '2026-12-25')
        start = pd.Timestamp(self.build(daily, '2026-12-27')['t'][-1])
        two = daily.loc[:start + pd.offsets.BDay(1)]
        b = self.build(two, start + pd.offsets.BDay(4))
        self.assertAlmostEqual(b['forming']['c'], two['Close'].iloc[-1], places=3)

    def test_older_history_never_moves_a_bar(self):
        daily = YearlyTests.daily('2016-01-04', '2026-12-25')
        whole, cut = self.build(daily, '2026-12-27'), self.build(daily.iloc[100:], '2026-12-27')
        at = dict(zip(whole['t'], zip(whole['o'], whole['h'], whole['l'], whole['c'])))
        for row in list(zip(cut['t'], cut['o'], cut['h'], cut['l'], cut['c']))[1:]:
            self.assertEqual(at[row[0]], row[1:], row[0])


class YearlyTests(unittest.TestCase):
    """Yearly (user, 2026-11-23): closed calendar years stamped on 1 January,
    the 10-year MA where ten closed years warm it, and the year in progress
    carried apart as a live forming candle."""

    @staticmethod
    def daily(start, end):
        import numpy as np
        idx = pd.bdate_range(start, end)
        v = np.linspace(10, 50, len(idx))
        return pd.DataFrame({'Open': v, 'High': v + 1, 'Low': v - 1, 'Close': v + 0.5, 'Volume': 1000}, index=idx)

    def test_closed_years_are_the_bars_and_this_year_is_forming(self):
        b = chart_feed.yearly_bundle('TEST', self.daily('2001-03-05', '2026-11-20'))
        # 2001 is a first, partial year, as Monthly's first month is.
        self.assertEqual(b['t'], [f'{y}-01-01' for y in range(2001, 2026)])
        f = b['forming']
        self.assertEqual((f['t'], f['closes_at'], f['asof'], f['live']),
                         ('2026-01-01', '2027-01-01T00:00:00Z', '2026-11-20', True))
        self.assertEqual(f['c'], 50.5)
        self.assertGreater(f['h'], f['o'])

    def test_ten_year_ma_with_the_forming_point(self):
        b = chart_feed.yearly_bundle('TEST', self.daily('2001-03-05', '2026-11-20'))
        self.assertEqual(b['p'], [10])
        closes = b['c']
        self.assertAlmostEqual(b['m'][0][-1], sum(closes[-10:]) / 10, places=3)
        self.assertAlmostEqual(b['forming']['m'][0], (sum(closes[-9:]) + b['forming']['c']) / 10, places=3)

    def test_no_ma_under_ten_closed_years(self):
        b = chart_feed.yearly_bundle('TEST', self.daily('2019-06-03', '2026-11-20'))
        self.assertEqual((b['p'], b['m'], b['forming']['m']), ([], [], []))

    def test_a_closed_year_is_not_forming(self):
        b = chart_feed.yearly_bundle('TEST', self.daily('2019-01-01', '2025-12-31'))
        self.assertEqual(b['t'][-1], '2025-01-01')
        self.assertNotIn('forming', b)

    def test_too_short_is_no_chart(self):
        # 2025 closed and 2026 forming: two years, under the three a chart needs.
        self.assertIsNone(chart_feed.yearly_bundle('TEST', self.daily('2025-02-03', '2026-11-20')))

    def test_built_with_the_htf_job_and_no_strip_row(self):
        built, _ = publish_htf.build({'Apple': 'AAPL'}, ['M', 'Y'], lambda t: (fixture(t), 'max'), workers=1)
        self.assertIn('Apple', built['Y'])
        self.assertIn('Y', publish_htf.CHART_TFS)
        self.assertNotIn('Y', publish_htf.ACTIVITY_TFS)


class QuoteRefTests(unittest.TestCase):
    """quotes.json `r` (2026-10-27): the closes the app's live 1W/1M/1Y moves
    are measured from. On a closed daily price they must give exactly the
    pipeline's 5/21/252-bar returns; on a newer session's price the window
    ends at that price, so it starts one session later."""

    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.mkdtemp()
        shutil.copy(FIXTURES / 'AAPL_D.parquet', os.path.join(cls.dir, chart_feed._cache_name('AAPL')))
        daily = chart_feed.scale_daily('AAPL', pd.read_parquet(FIXTURES / 'AAPL_D.parquet'))
        cls.close = daily['Close'].dropna()

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.dir, ignore_errors=True)

    def test_closed_price_matches_the_pipeline_returns(self):
        with patch.object(chart_feed, 'load_5m', return_value=None):
            q = chart_feed._quote_one(self.dir, 'AAPL')
        c = self.close
        for ref, n in zip(q['r'], (5, 21, 252)):
            self.assertAlmostEqual(q['p'] / ref - 1, c.iloc[-1] / c.iloc[-1 - n] - 1, places=4)

    def test_newer_session_window_ends_at_the_live_price(self):
        c = self.close
        when = c.index[-1].normalize() + pd.offsets.BDay(1) + pd.Timedelta(hours=15)
        five = pd.DataFrame({'Close': [float(c.iloc[-1]) * 1.01]}, index=[when])
        with patch.object(chart_feed, 'load_5m', return_value=five), \
             patch.object(chart_feed, '_frame_5m', side_effect=lambda raw: raw):
            q = chart_feed._quote_one(self.dir, 'AAPL')
        self.assertEqual(q['s'], '5m')
        self.assertAlmostEqual(q['pc'], float(c.iloc[-1]), places=2)
        self.assertEqual(q['r'], [chart_feed._round(float(c.iloc[-n])) for n in (5, 21, 252)])


class QuoteRangeTests(unittest.TestCase):
    """quotes.json `h` / `l` (2026-11-03): the high and low of the finished
    5m bars in the QUOTE_RANGE_MIN minutes up to the price, for the ladder
    line alerts. Absent on a daily price."""

    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.mkdtemp()
        shutil.copy(FIXTURES / 'AAPL_D.parquet', os.path.join(cls.dir, chart_feed._cache_name('AAPL')))
        daily = chart_feed.scale_daily('AAPL', pd.read_parquet(FIXTURES / 'AAPL_D.parquet'))
        cls.last = daily['Close'].dropna().index[-1]

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.dir, ignore_errors=True)

    def test_last_hour_high_and_low(self):
        end = self.last.normalize() + pd.offsets.BDay(1) + pd.Timedelta(hours=15)
        idx = pd.date_range(end=end, periods=30, freq='5min')     # 2.5 hours
        five = pd.DataFrame({'Close': 100.0, 'High': 101.0, 'Low': 99.0}, index=idx)
        five.loc[idx[2], ['High', 'Low']] = [150.0, 50.0]          # 2h+ ago: outside the window
        five.loc[idx[-3], 'High'] = 104.0
        five.loc[idx[-10], 'Low'] = 96.5
        with patch.object(chart_feed, 'load_5m', return_value=five), \
             patch.object(chart_feed, '_frame_5m', side_effect=lambda raw: raw):
            q = chart_feed._quote_one(self.dir, 'AAPL')
        self.assertEqual((q['h'], q['l']), (104.0, 96.5))

    def test_no_range_on_a_daily_price(self):
        with patch.object(chart_feed, 'load_5m', return_value=None):
            q = chart_feed._quote_one(self.dir, 'AAPL')
        self.assertNotIn('h', q)
        self.assertNotIn('l', q)


class WriteTests(unittest.TestCase):
    def test_own_index_and_every_chunk_written(self):
        names = [f'N{i:02d}' for i in range(12)]   # three chunks of five
        bundles = {'N00': {'t': ['2026-06-01']}, 'N11': {'t': ['2026-06-01']}}
        with tempfile.TemporaryDirectory() as out:
            out = Path(out)
            (out / 'chart' / 'M').mkdir(parents=True)
            (out / 'chart' / 'M' / '9.json').write_text('stale')
            self.assertEqual(publish_htf.write(out, 'M', bundles, names, '2026-10-19'), 3)
            files = sorted(p.name for p in (out / 'chart' / 'M').iterdir())
            self.assertEqual(files, ['0.json', '1.json', '2.json', 'index.json'])
            index = read_gz(out / 'chart' / 'M' / 'index.json')
            self.assertEqual(index['chunks']['N11'], 2)
            self.assertEqual(index['built'], '2026-10-19')
            self.assertEqual(read_gz(out / 'chart' / 'M' / '1.json')['data'], {})
            self.assertEqual(set(read_gz(out / 'chart' / 'M' / '2.json')['data']), {'N11'})
            self.assertFalse((out / 'chart' / 'index.json').exists())

    def test_hourly_feed_no_longer_builds_them(self):
        with tempfile.TemporaryDirectory() as tmp, \
             patch.object(chart_feed, 'build_weekly', side_effect=AssertionError('hourly W')), \
             patch.object(chart_feed, 'build_monthly', side_effect=AssertionError('hourly M')):
            for name in ('build_1h', 'build_daily'):
                patch.object(chart_feed, name, return_value=None).start()
            try:
                chart_feed.build_chart_feed(tmp, tmp, {'Apple': 'AAPL'})
            finally:
                patch.stopall()
            self.assertFalse(os.path.exists(os.path.join(tmp, 'chart', 'W')))
            self.assertNotIn('chunks_by_tf', read_gz(os.path.join(tmp, 'chart', 'index.json')))

    def test_index_files_are_never_cached(self):
        import publish
        self.assertEqual(publish._cache_control_for('ma500/chart/M/index.json'), 'no-cache, max-age=0')
        self.assertEqual(publish._cache_control_for('ma500/chart/M/3.json'), 'public, max-age=900')



class ActivityFeedTests(unittest.TestCase):
    """Active sectors at the last close (webapp/activity_feed.py, 2026-10-28)."""

    @staticmethod
    def bars(days, closes):
        return {'t': [str(d.date()) for d in days], 'c': list(closes)}

    def quiet(self, seed, days, last=None):
        """Closes moving ~0.5% a bar; `last` replaces the final bar's change."""
        import numpy as np
        ch = np.random.default_rng(seed).normal(0, 0.005, len(days))
        if last is not None:
            ch[-1] = last
        return self.bars(days, 100 * np.cumprod(1 + ch))

    def test_closed_weekday_bars_only_except_coins(self):
        import activity_feed as af
        days = pd.date_range('2026-06-01', '2026-10-28', freq='D')
        b = self.quiet(1, days)
        fx = af.instrument_moves(b, keep_weekends=False, cutoff='2026-10-28')
        coin = af.instrument_moves(b, keep_weekends=True, cutoff='2026-10-28')
        self.assertFalse(any(pd.Timestamp(d).weekday() >= 5 for d in fx))   # Sunday stub out
        self.assertTrue(any(pd.Timestamp(d).weekday() >= 5 for d in coin))  # coins trade weekends
        self.assertNotIn('2026-10-28', fx)                                 # still trading
        self.assertNotIn('2026-10-28', coin)
        # Monday is measured from Friday, not from the Sunday stub.
        mon, fri = '2026-10-26', '2026-10-23'
        i = {d: k for k, d in enumerate(b['t'])}
        self.assertAlmostEqual(fx[mon][0], b['c'][i[mon]] / b['c'][i[fri]] - 1)

    def test_monthly_bars_on_a_weekend_first_are_kept(self):
        import activity_feed as af
        months = pd.date_range(end='2026-09-01', periods=80, freq='MS')   # 1 Aug 2026 = Saturday
        b = self.quiet(3, months)
        insts = [{'name': 'Apple', 'group': 'US Equity', 'sector': 'Technology'}]
        s = af.build_activity({'Apple': b}, insts, 'M')['sectors'][0]
        self.assertEqual(s['date'], '2026-09-01')
        self.assertEqual(s['history_bars'], 80 - 1 - af.SD_MIN)   # no month dropped

    def test_own_yardstick_flags_a_big_move(self):
        import activity_feed as af
        days = pd.bdate_range(end='2026-10-27', periods=120)
        calm = af.instrument_moves(self.quiet(2, days), False, None)
        jump = af.instrument_moves(self.quiet(2, days, last=-0.03), False, None)
        self.assertLess(calm['2026-10-27'][1], af.MOVE_K)
        self.assertGreaterEqual(jump['2026-10-27'][1], af.MOVE_K)   # ~6x its typical bar
        self.assertLess(jump['2026-10-27'][0], 0)

    def test_sector_active_down_and_market_wide(self):
        import activity_feed as af
        days = pd.bdate_range(end='2026-10-27', periods=150)
        sectors = ['Currency', 'Technology', 'Energy', 'Utilities', 'Healthcare', 'Industrials', 'Real Estate']
        bundles, insts, seed = {}, [], 10
        for k, sec in enumerate(sectors):
            for j in range(10):
                name = f'{sec[:3]}{j}'
                # Every sector but Real Estate: six of ten fall hard on the last bar.
                big = sec != 'Real Estate' and j < 6
                bundles[name] = self.quiet(seed, days, last=-0.04 if big else None)
                insts.append({'name': name, 'group': sec, 'sector': sec})
                seed += 1
        out = af.build_activity(bundles, insts, 'D', now=pd.Timestamp('2026-10-28 06:00', tz='UTC').to_pydatetime())
        by = {s['sector']: s for s in out['sectors']}
        self.assertEqual(out['period'], '2026-10-27')
        cur = by['Currency']
        self.assertTrue(cur['hot'])
        self.assertEqual((cur['big'], cur['down'], cur['tilt']), (6, 6, 'down'))
        self.assertEqual(len(cur['top']), 6)
        self.assertEqual(sorted(cur['order'][:6]), [f'Cur{j}' for j in range(6)])   # movers first
        self.assertFalse(by['Real Estate']['hot'])
        self.assertEqual(out['active'], 6)
        self.assertTrue(out['market_wide'])

    def test_small_sector_is_listed_never_active(self):
        import activity_feed as af
        days = pd.bdate_range(end='2026-10-27', periods=150)
        bundles = {f'S{j}': self.quiet(40 + j, days, last=-0.05) for j in range(af.MIN_MEMBERS - 1)}
        insts = [{'name': n, 'group': 'Utilities', 'sector': 'Utilities'} for n in bundles]
        s = af.build_activity(bundles, insts, 'W')['sectors'][0]
        self.assertEqual(s['big'], af.MIN_MEMBERS - 1)
        self.assertFalse(s['hot'])

    def test_weekly_and_monthly_jobs_write_their_own_file(self):
        days = pd.bdate_range(end='2026-10-23', periods=150, freq='W-MON')
        with tempfile.TemporaryDirectory() as out:
            out = Path(out)
            act = publish_htf.write_activity(out, 'W', {'Apple': self.quiet(5, days)})
            self.assertEqual(act['tf'], 'W')
            self.assertEqual(read_gz(out / 'activity' / 'W.json')['tf'], 'W')
            self.assertFalse((out / 'activity' / 'D.json').exists())



class CurrencyIndexTests(unittest.TestCase):
    """currency_index.py: the 8 majors and, since 2026-10-30, the other
    currencies (MINORS) built through their USD pair. Synthetic prices: every
    major and minor has a fixed value in dollars that drifts day by day, and
    each pair is the ratio of the two, so every cross is consistent."""

    @staticmethod
    def _pairs(minors=True, drop=()):
        import currency_index as ci
        import numpy as np
        idx = pd.bdate_range('2014-12-01', periods=120)
        rng = np.random.default_rng(7)
        usd_val = {c: np.exp(np.cumsum(rng.normal(0, 0.004, len(idx)))) * (1 + k)
                   for k, c in enumerate(ci.MAJORS + list(ci.MINORS))}
        usd_val['USD'] = np.ones(len(idx))
        frame = lambda v: pd.DataFrame({'Open': v, 'High': v * 1.001, 'Low': v / 1.001, 'Close': v}, index=idx)
        out = {}
        for a in ci.MAJORS:
            for b in ci.MAJORS:
                if a != b:
                    t, inv = ci._pair(a, b)
                    x, y = (b, a) if inv else (a, b)       # the pair quotes x in y
                    out[t] = frame(usd_val[x] / usd_val[y])
        if minors:
            for m, t in ci.MINORS.items():
                if t not in drop:
                    out[t] = frame(1 / usd_val[m])          # USD/M: M per dollar
        return out, usd_val, idx

    def test_majors_unchanged_by_minors(self):
        import currency_index as ci
        with_m, _, _ = self._pairs(True)
        without, _, _ = self._pairs(False)
        a, _ = ci._build(with_m.get)
        b, _ = ci._build(without.get)
        for c in ci.MAJORS:
            pd.testing.assert_frame_equal(a[c], b[c])
        self.assertEqual(set(b), set(ci.MAJORS))
        self.assertEqual(set(a), set(ci.MAJORS) | set(ci.MINORS))

    def test_minor_is_its_value_against_the_eight_majors(self):
        import currency_index as ci
        import numpy as np
        pairs, usd_val, idx = self._pairs()
        out, _ = ci._build(pairs.get)
        b0 = list(idx).index(idx[idx >= pd.Timestamp(ci.BASE_DATE)][0])
        for m in ('ZAR', 'TRY', 'CNY'):
            # M in Y = value(M) / value(Y); equal-weight geometric mean over the 8.
            logs = sum(np.log(usd_val[m] / usd_val[y]) - np.log(usd_val[m][b0] / usd_val[y][b0]) for y in ci.MAJORS) / 8
            self.assertEqual(len(out[m]), len(idx))
            np.testing.assert_allclose(out[m]['Close'].values, 100 * np.exp(logs), rtol=1e-9)
            self.assertAlmostEqual(out[m]['Close'].loc[idx[b0]], 100.0)
            self.assertTrue((out[m]['High'] >= out[m][['Open', 'Close']].max(axis=1)).all())

    def test_missing_minor_pair_costs_only_that_index(self):
        import currency_index as ci
        pairs, _, _ = self._pairs(drop=('USDZAR=X',))
        out, base = ci._build(pairs.get)
        self.assertNotIn('ZAR', out)
        self.assertIn('MXN', out)
        self.assertEqual(set(ci.MAJORS) - set(out), set())

    def test_intraday_uses_the_daily_base(self):
        import currency_index as ci
        pairs, _, idx = self._pairs()
        daily, base = ci._build(pairs.get)
        later = {t: f.iloc[-30:] for t, f in pairs.items()}     # an intraday window, no base date in it
        intra, _ = ci._build(later.get, base=base)
        pd.testing.assert_series_equal(intra['ZAR']['Close'], daily['ZAR']['Close'].iloc[-30:])
        # A stored base from before the minors existed skips them, never invents one.
        old = {k: v for k, v in base.items() if k[1] != 'USD' or k[0] in ci.MAJORS}
        intra_old, _ = ci._build(later.get, base=old)
        self.assertNotIn('ZAR', intra_old)
        self.assertIn('USD', intra_old)



class VolumeQualityTest(unittest.TestCase):
    """chart_feed.volume_unreliable: a contract switch is hidden, real volume is not."""

    def test_contract_switching_is_unreliable(self):
        import chart_feed as cf
        import numpy as np
        rng = np.random.default_rng(1)
        v, thin = [], True
        for i in range(520):
            if i % 40 == 0:
                thin = not thin
            v.append(int(rng.integers(100, 600)) if thin else int(rng.integers(100_000, 250_000)))
        self.assertTrue(cf.volume_unreliable(v))

    def test_normal_and_growing_volume_is_kept(self):
        import chart_feed as cf
        import numpy as np
        rng = np.random.default_rng(2)
        normal = [int(rng.integers(800_000, 3_000_000)) for _ in range(520)]
        self.assertFalse(cf.volume_unreliable(normal))
        # Real growth (ZECUSDT-like): a huge spread, but it climbs, never jumps 10x overnight.
        growth = [int(1000 * 1.012 ** i * rng.uniform(0.7, 1.3)) for i in range(520)]
        self.assertFalse(cf.volume_unreliable(growth))
        self.assertFalse(cf.volume_unreliable([]))
        self.assertFalse(cf.volume_unreliable([0] * 520))

    def test_index_lists_only_unreliable_names(self):
        import chart_feed as cf
        import numpy as np
        rng = np.random.default_rng(3)
        bad = [int(rng.integers(100, 600)) if (i // 30) % 2 else int(rng.integers(100_000, 250_000)) for i in range(520)]
        good = [int(rng.integers(800_000, 3_000_000)) for _ in range(520)]
        self.assertEqual(cf.unreliable_volume_names({'GOLD': {'v': bad}, 'AAPL': {'v': good}, 'EURUSD': {}}), ['GOLD'])


class RetiredChartPruneTests(unittest.TestCase):
    """publish.prune_retired_chart_folders: deletes only retired chart folders
    on R2, once, and never a live timeframe's (2026-11-11)."""

    def setUp(self):
        import publish
        self.p = publish
        self.tmp = tempfile.TemporaryDirectory()
        self.bucket = {f'ma500/chart/{tf}/{i}.json' for tf in ('30m', '4H', '5m', '1H', 'D', 'W', 'M') for i in range(3)}
        self.bucket |= {'ma500/chart/index.json', 'ma500/signals.json'}
        self.calls = []

    def tearDown(self):
        self.tmp.cleanup()

    def fake_api(self, method, path, token, **_):
        import urllib.parse
        self.calls.append(method)
        if method == 'GET':
            prefix = urllib.parse.parse_qs(path.split('?', 1)[1])['prefix'][0]
            return {'success': True, 'result': [{'key': k} for k in sorted(self.bucket) if k.startswith(prefix)],
                    'result_info': {'is_truncated': False}}
        self.bucket.discard(urllib.parse.unquote(path[len('/objects/'):]))
        return {'success': True}

    def run_prune(self):
        with patch.object(self.p, '_r2_api', side_effect=self.fake_api), \
             patch.object(self.p, 'R2_MANIFEST', os.path.join(self.tmp.name, 'm.json')), \
             patch.dict(os.environ, {'CLOUDFLARE_API_TOKEN': 'x'}):
            return self.p.prune_retired_chart_folders()

    def test_only_retired_folders_go_and_only_once(self):
        self.bucket.add('ma500/activity/W.json')   # the Week strip row is not a chart folder
        self.assertEqual(self.run_prune(), 12)
        left = {k.split('/')[2] for k in self.bucket if k.count('/') == 3}
        self.assertEqual(left, {'1H', 'D', 'M'})
        self.assertIn('ma500/activity/W.json', self.bucket)
        self.assertIn('ma500/chart/index.json', self.bucket)
        self.calls.clear()
        self.assertEqual(self.run_prune(), 0)
        self.assertEqual(self.calls, [], 'a finished prune makes no further R2 calls')

    def test_never_touches_a_live_timeframe(self):
        with patch.object(self.p, 'RETIRED_CHART_TFS', ('30m', 'D')):
            self.assertEqual(self.run_prune(), 0)
        self.assertEqual(self.calls, [])

    def test_no_token_does_nothing(self):
        with patch.dict(os.environ, {'CLOUDFLARE_API_TOKEN': ''}), \
             patch.object(self.p, '_r2_api', side_effect=AssertionError('called')):
            self.assertEqual(self.p.prune_retired_chart_folders(), 0)



class TimeframeTableTests(unittest.TestCase):
    """config.TIMEFRAME_TABLE is the one place a timeframe is switched on or off."""

    @staticmethod
    def _without(*codes):
        import config
        return tuple({**t, 'enabled': t['enabled'] and t['code'] not in codes}
                     for t in config.TIMEFRAME_TABLE)

    def test_current_table(self):
        import config
        self.assertEqual(config.TIMEFRAMES, (('1H', 'h1_'), ('3H', 'h3_'), ('D', '')))
        self.assertEqual(config.RUN_CHART_BUILDERS,
                         {'15m': 'build_15m', '1H': 'build_1h', '2H': 'build_2h', '3H': 'build_3h', '6H': 'build_6h', 'D': 'build_daily', '3D': 'build_3d'})
        # Weekly's chart was removed on 2026-11-16, and its row on the same day.
        # Yearly added 2026-11-23. 2H back as a chart only on 2026-12-11.
        # 3H added as a chart only on 2026-12-16, and given 2H's signals the
        # same day (2H a chart only since).
        self.assertEqual([t['code'] for t in config.TIMEFRAME_TABLE], ['15m', '1H', '2H', '3H', '6H', 'D', '3D', 'M', 'Y'])
        self.assertEqual(list(config.HTF_CHART_BUILDERS), ['M', 'Y'])
        # 1H hidden on 2026-12-12, 2H on 2026-12-16: built, not in the app's list.
        self.assertEqual([t['code'] for t in config.app_timeframes()], ['15m', '3H', '6H', 'D', '3D', 'M', 'Y'])
        for t in config.TIMEFRAME_TABLE:
            self.assertTrue(hasattr(chart_feed, t['builder']), t['builder'])

    def test_switching_a_row_off_removes_it_everywhere(self):
        import config
        d = config.derive_timeframes(self._without('M'))
        self.assertNotIn('M', d['htf_charts'])
        self.assertNotIn('M', [t['code'] for t in d['app']])
        d = config.derive_timeframes(self._without('1H'))
        self.assertEqual(d['signal'], (('3H', 'h3_'), ('D', '')))
        self.assertEqual(d['run_charts'], {'15m': 'build_15m', '2H': 'build_2h', '3H': 'build_3h', '6H': 'build_6h', 'D': 'build_daily', '3D': 'build_3d'})
        self.assertNotIn('1H', [t['code'] for t in d['app']])
        d = config.derive_timeframes(self._without('2H'))
        self.assertEqual(d['run_charts'], {'15m': 'build_15m', '1H': 'build_1h', '3H': 'build_3h', '6H': 'build_6h', 'D': 'build_daily', '3D': 'build_3d'})
        self.assertEqual(d['shown_signal'], ('3H', 'D'))
        d = config.derive_timeframes(self._without('3H'))
        self.assertEqual(d['run_charts'], {'15m': 'build_15m', '1H': 'build_1h', '2H': 'build_2h', '6H': 'build_6h', 'D': 'build_daily', '3D': 'build_3d'})
        self.assertEqual(d['shown_signal'], ('D',))
        self.assertNotIn('3H', [t['code'] for t in d['app']])
        # Un-hiding 1H puts it back in the app's list and its shown signals.
        d = config.derive_timeframes(tuple({**t, 'hidden': False} for t in config.TIMEFRAME_TABLE))
        self.assertEqual([t['code'] for t in d['app']][:3], ['15m', '1H', '2H'])
        self.assertEqual(d['shown_signal'], ('1H', '3H', 'D'))

    def test_three_hour_signals_and_hidden_one_hour(self):
        # User, 2026-12-12: "hide 1h on the app ... the signals move to 2h"
        # (1H "Keep hidden": still computed); 2026-12-16: "give the privileges
        # of 2h to 3h signals and all" (asked: "Move to 3H").
        import config
        app = [t['code'] for t in config.app_timeframes()]
        three = next(t for t in config.app_timeframes() if t['code'] == '3H')
        self.assertNotIn('chartOnly', three)
        self.assertTrue(three['signals'])
        self.assertTrue(three['intraday'])
        self.assertEqual(three['prefix'], 'h3_')
        self.assertEqual(dict(config.TIMEFRAMES)['3H'], 'h3_')
        self.assertEqual(dict(config.TIMEFRAMES)['1H'], 'h1_')
        self.assertEqual(config.SIGNAL_TF_INTRADAY, '3H')
        self.assertEqual(config.SIGNAL_TF_HOURS, 3)
        self.assertEqual(chart_feed.SIGNAL_CHART_TFS, ('3H', 'D'))
        self.assertNotIn('1H', app)
        self.assertNotIn('4H', app)

    def test_two_hour_is_a_hidden_chart(self):
        # User, 2026-12-16 ("Keep 2H as chart"), then "hide the 2-hour ... but
        # don't delete it": no signals, not in the app's list, its chart still
        # built every run. Un-hiding puts it back first, before 3H.
        import config
        app = [t['code'] for t in config.app_timeframes()]
        self.assertNotIn('2H', app)
        self.assertEqual(app[:2], ['15m', '3H'])
        two = next(t for t in config.TIMEFRAME_TABLE if t['code'] == '2H')
        self.assertTrue(two['hidden'])
        self.assertTrue(two['enabled'])
        self.assertFalse(two['signals'])
        self.assertEqual(config.RUN_CHART_BUILDERS['2H'], 'build_2h')
        self.assertNotIn('2H', dict(config.TIMEFRAMES))
        self.assertNotIn('2H', chart_feed.SIGNAL_CHART_TFS)
        shown = config.derive_timeframes(tuple({**t, 'hidden': False} if t['code'] == '2H' else t
                                               for t in config.TIMEFRAME_TABLE))['app']
        self.assertEqual([t['code'] for t in shown][:3], ['15m', '2H', '3H'])
        self.assertTrue(next(t for t in shown if t['code'] == '2H')['chartOnly'])

    def test_six_hours_is_a_chart_only(self):
        # User, 2026-12-26: the 3H chart copied to 6H; signals stay on 3H.
        import config
        import publish
        row = next(t for t in config.app_timeframes() if t['code'] == '6H')
        self.assertTrue(row['chartOnly'])
        self.assertTrue(row['intraday'])
        self.assertNotIn('6H', dict(config.TIMEFRAMES))
        self.assertNotIn('6H', chart_feed.SIGNAL_CHART_TFS)
        self.assertEqual(config.SIGNAL_TF_INTRADAY, '3H')
        self.assertNotIn('6H', publish.RETIRED_CHART_TFS)

    def test_three_days_is_a_chart_only(self):
        # User, 2026-12-27: a 3-day chart to look at for some time; no signals.
        import config
        import publish
        row = next(t for t in config.app_timeframes() if t['code'] == '3D')
        self.assertTrue(row['chartOnly'])
        self.assertFalse(row['intraday'])
        self.assertNotIn('3D', dict(config.TIMEFRAMES))
        self.assertNotIn('3D', chart_feed.SIGNAL_CHART_TFS)
        self.assertNotIn('3D', publish.RETIRED_CHART_TFS)

    def test_fifteen_minutes_is_a_chart_only(self):
        # User, 2026-12-22, asked by name: a chart with live candles, no signals.
        import config
        import publish
        row = next(t for t in config.app_timeframes() if t['code'] == '15m')
        self.assertTrue(row['chartOnly'])
        self.assertTrue(row['intraday'])
        self.assertNotIn('15m', dict(config.TIMEFRAMES))
        self.assertNotIn('15m', chart_feed.SIGNAL_CHART_TFS)
        self.assertEqual(config.SIGNAL_TF_INTRADAY, '3H')
        self.assertNotIn('15m', publish.RETIRED_CHART_TFS)

    def test_weekly_job_keeps_the_activity_strip_without_a_chart(self):
        # The chart is off, the Monday job still runs: the Watchlist strip's
        # Weekly row is built from the same bundles (2026-11-16).
        self.assertIn('W', publish_htf.BUILDERS)
        self.assertNotIn('W', publish_htf.CHART_TFS)
        self.assertIn('M', publish_htf.CHART_TFS)

    def test_daily_cannot_be_switched_off(self):
        import config
        with self.assertRaises(ValueError):
            config.derive_timeframes(self._without('D'))

    def test_app_and_server_read_the_table(self):
        import publish
        import server
        self.assertEqual(sorted(server._CHART_BUILDERS), ['15m', '1H', '2H', '3D', '3H', '6H', 'D', 'M', 'Y'])
        self.assertEqual(set(publish._LIVE_CHART_TFS), {'15m', '1H', '2H', '3H', '6H', 'D', '3D', 'M', 'Y'})
        self.assertNotIn('Y', publish.RETIRED_CHART_TFS)
        self.assertNotIn('2H', publish.RETIRED_CHART_TFS)
        self.assertNotIn('3H', publish.RETIRED_CHART_TFS)
        self.assertIn('4H', publish.RETIRED_CHART_TFS)
        self.assertIn('W', publish.RETIRED_CHART_TFS)
        template = (Path(__file__).resolve().parents[1] / 'webapp' / 'templates' / 'index.html').read_text()
        self.assertIn('window.SP_TIMEFRAMES = __SP_TIMEFRAMES__;', template)
        self.assertNotIn('data-tf="', template)  # the buttons come from the table



class FormingFeedTest(unittest.TestCase):
    """chart_feed.forming_feed: the month and year in progress from a Daily
    bundle, every hourly run (user, 2026-11-26)."""

    def test_month_and_year_in_progress(self):
        import chart_feed
        t = ['2025-12-30', '2025-12-31', '2026-10-29', '2026-10-30', '2026-11-02', '2026-11-03', '2026-11-26']
        b = {'t': t, 'o': [1, 2, 97.96, 115.0, 111.84, 100.0, 90.57],
             'h': [3, 4, 118.0, 117.9, 112.38, 101.0, 92.04],
             'l': [1, 1, 96.56, 114.0, 95.0, 88.11, 89.77],
             'c': [2, 60.85, 116.0, 117.64, 100.5, 95.0, 91.22], 'v': [1, 1, 5, 6, 7, 8, 9]}
        feed = chart_feed.forming_feed({'BRENT': b})
        m = feed['M']['BRENT']
        self.assertEqual((m['t'], m['closes_at'], m['asof'], m['live']), ('2026-11-01', '2026-12-01T00:00:00Z', '2026-11-26', True))
        self.assertEqual((m['o'], m['h'], m['l'], m['c']), (111.84, 112.38, 88.11, 91.22))
        self.assertEqual(m['prev'], {'t': '2026-10-01', 'o': 97.96, 'h': 118.0, 'l': 96.56, 'c': 117.64, 'v': 11})
        y = feed['Y']['BRENT']
        self.assertEqual((y['t'], y['closes_at'], y['o'], y['h'], y['l'], y['c']),
                         ('2026-01-01', '2027-01-01T00:00:00Z', 97.96, 118.0, 88.11, 91.22))
        self.assertEqual(y['prev']['t'], '2025-01-01')
        self.assertEqual(y['prev']['c'], 60.85)

    def test_december_rolls_the_year(self):
        import chart_feed
        self.assertEqual(chart_feed._period_bounds('M', '2026-12'), ('2026-12-01', '2027-01-01T00:00:00Z'))

    def test_a_priceless_period_is_left_out(self):
        import chart_feed
        b = {'t': ['2026-11-25', '2026-11-26'], 'o': [None, None], 'h': [None, None], 'l': [None, None], 'c': [None, None]}
        self.assertEqual(chart_feed.forming_feed({'X': b}), {'M': {}, 'Y': {}})


class IndexFeedTest(unittest.TestCase):
    """The index tags builder publish_htf.py runs on the Monthly run
    (webapp/index_feed.py), offline: the lists are given, not fetched."""

    LISTS = {
        'sp500': ['AAPL', 'BRK.B', 'JBL', 'AB'] + [f'S{i}' for i in range(500)],
        'nasdaq100': ['AAPL'] + [f'N{i}' for i in range(100)],
        'dowjones': ['AAPL'] + [f'D{i}' for i in range(30)],
        'dax': ['SAP.DE'] + [f'X{i}.DE' for i in range(40)],
        'ftse100': ['BP/.L', 'BT/A.L'] + [f'L{i}.L' for i in range(100)],
        'ftsemib': [f'M{i}.MI' for i in range(40)],
    }
    INSTRUMENTS = [
        {'name': 'AAPL', 'ticker': 'AAPL', 'group': 'US30/US100'},
        {'name': 'BRKB', 'ticker': 'BRK-B', 'group': 'US500'},
        {'name': 'JBL', 'ticker': 'JBL', 'group': 'AI Infra'},
        {'name': 'SAP', 'ticker': 'SAP.DE', 'group': 'GER40'},
        {'name': 'BP', 'ticker': 'BP.L', 'group': 'UK100'},
        {'name': 'BT_A', 'ticker': 'BT-A.L', 'group': 'UK100'},
        {'name': 'AB_UK', 'ticker': 'AB.L', 'group': 'UK100'},   # not the S&P's AB
        {'name': 'TTE', 'ticker': 'TTE.PA', 'group': 'FRA40'},
        {'name': 'NPN', 'ticker': 'NPN.JO', 'group': 'JSE'},
        {'name': 'US500', 'ticker': '^GSPC', 'group': 'US Index'},
        {'name': 'GOLD', 'ticker': 'GC=F', 'group': 'Commodity'},
    ]

    def build(self, lists=None):
        import index_feed
        lists = lists or self.LISTS
        return index_feed.build(self.INSTRUMENTS, fetch=lambda code: lists[code], built_on='2026-12-19')

    def test_members(self):
        m = self.build()['members']
        self.assertEqual(m['AAPL'], ['S&P 500', 'Nasdaq 100', 'Dow 30'])
        self.assertEqual(m['BRKB'], ['S&P 500'], 'BRK.B in the list is BRK-B on Yahoo')
        self.assertEqual(m['JBL'], ['S&P 500'], 'a theme group still gets its index')
        self.assertEqual(m['SAP'], ['DAX'])
        self.assertEqual(m['BP'], ['FTSE 100'], 'BP/.L in the list is BP.L on Yahoo')
        self.assertEqual(m['BT_A'], ['FTSE 100'], 'BT/A.L in the list is BT-A.L on Yahoo')
        self.assertEqual(m['TTE'], ['CAC 40'], 'no list: named from its group')
        for name in ('AB_UK', 'NPN', 'US500', 'GOLD'):
            self.assertNotIn(name, m)

    def test_short_list_is_refused(self):
        lists = dict(self.LISTS, dowjones=['AAPL'])
        with self.assertRaises(RuntimeError):
            self.build(lists)

    def test_write_indices_keeps_live_file_on_failure(self):
        import index_feed
        with tempfile.TemporaryDirectory() as tmp, \
                patch.object(index_feed, 'fetch_list', side_effect=RuntimeError('offline')):
            self.assertFalse(publish_htf.write_indices(Path(tmp), '2026-12-19'))
            self.assertFalse((Path(tmp) / 'indices.json').exists())


if __name__ == '__main__':
    unittest.main()
