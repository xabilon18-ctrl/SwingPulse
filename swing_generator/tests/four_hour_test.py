"""Regression checks for the 1H chart's forming (still-open) bar, and the
2H chart.

4H was removed permanently on 2026-11-07 (user: "Remove 4h permanently",
then "Even from the code"); 2H and 4H were back for a day on 2026-11-20 and
removed again. 2H is back on 2026-12-11 as a CHART ONLY (user: "Chart
only", "Drop-down under 1H"): built from the 1H feed in bars counted from
each session's open, with a forming bar, and no signals; its signals (B1/S1,
trend context, setups) came on 2026-12-12, when 1H was hidden, and moved to
3H on 2026-12-16 (user: "give the privileges of 2h to 3h"), 2H a chart only
again. 4H stays gone. This file keeps its old name only because the CI workflows run it by
name.
"""
import sys
from pathlib import Path
import unittest
from unittest.mock import patch
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'webapp'), str(ROOT / 'tests')]
from hourly_test import hourly_frame
import main
import chart_feed
import data_fetcher


class HourlyFormingBarTests(unittest.TestCase):
    def test_forming_snapshots_do_not_enter_completed_analysis(self):
        now = pd.Timestamp('2026-10-10 15:05')
        hourly = hourly_frame(2600)
        hourly.index = pd.date_range(end=now.floor('h'), periods=len(hourly), freq='h', tz='UTC')
        changed = hourly.copy()
        changed.iloc[-1, changed.columns.get_loc('Close')] = 999
        changed.iloc[-1, changed.columns.get_loc('High')] = 1000
        with patch.object(data_fetcher, '_utc_now', return_value=now), \
             patch.object(chart_feed, '_utc_now', return_value=now):
            with patch.object(chart_feed, 'load_1h', return_value=hourly):
                first = chart_feed.build_1h('', 'TEST')
            with patch.object(chart_feed, 'load_1h', return_value=changed):
                second = chart_feed.build_1h('', 'TEST')
            self.assertEqual(first['forming']['t'], '2026-10-10 15:00')
            self.assertEqual(second['forming']['c'], 999)
            for key in ('t', 'o', 'h', 'l', 'c', 'p', 'mi', 'm'):
                self.assertEqual(first[key], second[key], key + ' must remain completed-only')
            from channel_rule import read
            self.assertEqual(read(first, '1H'), read(second, '1H'))
            self.assertEqual(main._compute_1h_state(hourly, 'Crypto', now.date()),
                             main._compute_1h_state(changed, 'Crypto', now.date()))

    def test_closed_market_does_not_invent_a_candle(self):
        hourly = hourly_frame(2600)
        hourly.index = pd.date_range(end='2026-10-09 20:00', periods=len(hourly), freq='h', tz='UTC')
        now = pd.Timestamp('2026-10-10 15:05')
        with patch.object(data_fetcher, '_utc_now', return_value=now), \
             patch.object(chart_feed, '_utc_now', return_value=now), \
             patch.object(chart_feed, 'load_1h', return_value=hourly):
            self.assertNotIn('forming', chart_feed.build_1h('', 'TEST'))

    def test_two_hour_chart_only_and_no_four_hour(self):
        self.assertEqual(chart_feed.CHART_BUILDERS['2H'], 'build_2h')
        self.assertNotIn('2H', chart_feed.SIGNAL_CHART_TFS, '2H signals moved to 3H on 2026-12-16')
        self.assertNotIn('1H', chart_feed.SIGNAL_CHART_TFS, '1H is hidden since 2026-12-12')
        self.assertNotIn('4H', chart_feed.CHART_BUILDERS)
        self.assertFalse(hasattr(chart_feed, 'build_4h'))
        self.assertFalse(hasattr(chart_feed, 'build_4h_live'))
        self.assertFalse((ROOT / 'tools' / 'publish_four_hour.py').exists())

    @staticmethod
    def _us_session_hours(days=400, end='2026-11-19'):
        """A US cash session in hourly bars: 14:30 .. 20:30 UTC (7 bars, the
        last a half hour to the 21:00 close), weekdays only."""
        stamps = [d + pd.Timedelta(hours=14, minutes=30) + pd.Timedelta(hours=h)
                  for d in pd.bdate_range(end=end, periods=days) for h in range(7)]
        idx = pd.DatetimeIndex(stamps, tz='UTC')
        close = pd.Series(range(len(idx)), index=idx, dtype=float) / 10 + 100
        return pd.DataFrame({'Open': close, 'High': close + 1, 'Low': close - 1,
                             'Close': close, 'Volume': 1000.0}, index=idx)

    def test_bars_count_from_the_session_open(self):
        hourly = self._us_session_hours()
        now = pd.Timestamp('2026-11-20 12:00')
        with patch.object(data_fetcher, '_utc_now', return_value=now), \
             patch.object(chart_feed, '_utc_now', return_value=now), \
             patch.object(chart_feed, 'load_1h', return_value=hourly), \
             patch.object(main.pd.Timestamp, 'now', return_value=pd.Timestamp('2026-11-20 12:00', tz='UTC')):
            two = chart_feed.build_2h('', 'TEST')
        self.assertEqual([t for t in two['t'] if t.startswith('2026-11-19')],
                         ['2026-11-19 14:30', '2026-11-19 16:30', '2026-11-19 18:30', '2026-11-19 20:30'],
                         'four 2H bars a US session, from its open')
        self.assertEqual(two['p'], [50, 250, 500])
        # No trend context since 2026-12-16: it moved to 3H with the signals.
        self.assertNotIn('context', two)
        for key in ('sg', 'xm'):
            self.assertNotIn(key, two)

    def test_forming_bar_stays_out_of_completed_bars(self):
        now = pd.Timestamp('2026-10-10 15:05')
        hourly = hourly_frame(2600)
        hourly.index = pd.date_range(end=now.floor('h'), periods=len(hourly), freq='h', tz='UTC')
        with patch.object(data_fetcher, '_utc_now', return_value=now), \
             patch.object(chart_feed, '_utc_now', return_value=now), \
             patch.object(chart_feed, 'load_1h', return_value=hourly), \
             patch.object(main.pd.Timestamp, 'now', return_value=pd.Timestamp(now, tz='UTC')):
            two = chart_feed.build_2h('', 'TEST')
        self.assertEqual(two['forming']['t'], '2026-10-10 14:00')
        self.assertLess(two['t'][-1], '2026-10-10 14:00', 'the open 2H bar is not a completed bar')


class ThreeHourChartTests(unittest.TestCase):
    """3H (user, 2026-12-16: "at a 3-hour time frame"): the 1H feed in 3-hour
    bars from each session's open, with a forming bar. The app's intraday
    signal chart since later that day ("give the privileges of 2h to 3h
    signals and all"): B1/S1, trend context, setups."""

    def test_three_hour_is_the_signal_chart(self):
        self.assertEqual(chart_feed.CHART_BUILDERS['3H'], 'build_3h')
        self.assertIn('3H', chart_feed.SIGNAL_CHART_TFS)
        self.assertNotIn('1H', chart_feed.SIGNAL_CHART_TFS, '1H is hidden since 2026-12-12')

    def test_bars_count_from_the_session_open(self):
        hourly = HourlyFormingBarTests._us_session_hours()
        now = pd.Timestamp('2026-11-20 12:00')
        with patch.object(data_fetcher, '_utc_now', return_value=now), \
             patch.object(chart_feed, '_utc_now', return_value=now), \
             patch.object(chart_feed, 'load_1h', return_value=hourly), \
             patch.object(main.pd.Timestamp, 'now', return_value=pd.Timestamp('2026-11-20 12:00', tz='UTC')):
            three = chart_feed.build_3h('', 'TEST')
        self.assertEqual([t for t in three['t'] if t.startswith('2026-11-19')],
                         ['2026-11-19 14:30', '2026-11-19 17:30', '2026-11-19 20:30'],
                         'three 3H bars a US session, from its open (the last a half hour)')
        self.assertEqual(three['p'], [50, 250, 500])
        # Its trend context reads completed 3H bars only.
        self.assertEqual(three['context']['asOf'], '2026-11-19 20:30')
        # The markers (`sg`, `xm`) are put on by build_chart_feed, not here.
        for key in ('sg', 'xm'):
            self.assertNotIn(key, three)

    def test_forming_bar_stays_out_of_completed_bars(self):
        now = pd.Timestamp('2026-10-10 15:05')
        hourly = hourly_frame(2600)
        hourly.index = pd.date_range(end=now.floor('h'), periods=len(hourly), freq='h', tz='UTC')
        with patch.object(data_fetcher, '_utc_now', return_value=now), \
             patch.object(chart_feed, '_utc_now', return_value=now), \
             patch.object(chart_feed, 'load_1h', return_value=hourly), \
             patch.object(main.pd.Timestamp, 'now', return_value=pd.Timestamp(now, tz='UTC')):
            three = chart_feed.build_3h('', 'TEST')
        self.assertEqual(three['forming']['t'], '2026-10-10 15:00')
        self.assertEqual(three['forming']['closes_at'], '2026-10-10T18:00:00Z')
        self.assertLess(three['t'][-1], '2026-10-10 15:00', 'the open 3H bar is not a completed bar')
        self.assertEqual(three['t'][-1], '2026-10-10 12:00')


if __name__ == '__main__':
    unittest.main()
