"""Offline regression checks for the restored hourly production path."""
import gzip
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'webapp')]
import main
import data_fetcher
import chart_feed
import config


def hourly_frame(periods=1600, jump=1):
    end = pd.Timestamp.now('UTC').tz_localize(None).floor('h') - pd.Timedelta(hours=1)
    t = pd.date_range(end=end, periods=periods, freq='h', tz='UTC')
    c = 100 + 15 * np.sin(np.arange(len(t)) / 70)
    # A fresh full-ribbon cross for liveness and alert checks. `jump` hours of
    # it: on 3H the last 0-2 hours sit in the unfinished bar, which is
    # dropped, so 5 make sure a FINISHED 3H bar closes on it at any hour.
    c[-jump:] = 130
    return pd.DataFrame({'Open': c, 'High': c + 1, 'Low': c - 1,
                         'Close': c, 'Volume': 1000}, index=t)


class HourlyTests(unittest.TestCase):
    def test_unfinished_hour_does_not_change_signals(self):
        f = hourly_frame()
        now = f.index[-1].tz_localize(None) + pd.Timedelta(hours=1)
        extra = f.iloc[[-1]].copy()
        extra.index = pd.DatetimeIndex([now.tz_localize('UTC')])
        extra['Close'] = 99999
        with patch.object(data_fetcher, '_utc_now', return_value=now):
            before = main._compute_1h_state(f, 'Equity', now.date())
            after = main._compute_1h_state(pd.concat([f, extra]), 'Equity', now.date())
        self.assertEqual(before, after)
        self.assertEqual(main._m1h_ma_periods(f), [50, 250, 500])

    def test_only_primary_codes_and_no_retired_confidence(self):
        f = hourly_frame()
        state = main._compute_1h_state(f, 'Equity', f.index[-1].date())
        self.assertTrue(state[2])
        self.assertEqual({code for _, code in state[2]}, {'B1', 'S1'})
        self.assertTrue(all(conf == 'standard' for _, _, conf, _ in state[1]))
        self.assertEqual(main._live_intraday(None, prefix='h1_'), {})
        self.assertIn(('1H', 'h1_'), config.TIMEFRAMES)
        self.assertIn('h1_primary_signal', config.OUTPUT_COLUMNS)
        # The 24-hour lifetime uses wall time, including when a market is closed.
        live = main._live_intraday(state, state[1][-1][0], prefix='h1_')
        self.assertIn(live['h1_primary_signal'], ('B1', 'S1'))
        expired = main._live_intraday(state, state[1][-1][0] + pd.Timedelta(hours=25), prefix='h1_')
        self.assertEqual(expired['h1_primary_signal'], '')

    def test_three_hour_signals_live_72_hours(self):
        # 3H (user, 2026-12-16: "give the privileges of 2h to 3h signals and
        # all"; asked, "Move to 3H" and "72 hours"): the same B1/S1 engine on
        # session-anchored 3-hour bars, live 72 hours. 2H is a chart only.
        # 2,000 hours: 1,600 make 533 3-hour bars, too few for a B1 after
        # MA500 warms up on this sine.
        f = hourly_frame(2000, jump=5)
        state = main._compute_3h_state(f, 'Equity', f.index[-1].date())
        self.assertTrue(state[2])
        self.assertEqual({code for _, code in state[2]}, {'B1', 'S1'})
        stamps = [pd.Timestamp(t) for t, _ in state[2]]
        self.assertTrue(all(t.hour % 3 == 0 and t.minute == 0 for t in stamps), 'fires on 3-hour bars: ' + str(stamps[:3]))
        self.assertIn(('3H', 'h3_'), config.TIMEFRAMES)
        self.assertIn('h3_primary_signal', config.OUTPUT_COLUMNS)
        self.assertIn('h3_datetime', config.OUTPUT_COLUMNS)
        self.assertEqual(config.SIGNAL_LIVE_HOURS['h3_'], 72)
        fire = state[2][-1]
        at = pd.Timestamp(fire[0])
        fires = [(at, fire[1], 'standard', '')]
        live = main._live_intraday((state[0], fires), at + pd.Timedelta(hours=71), prefix='h3_')
        self.assertEqual(live['h3_primary_signal'], fire[1], 'still live after 71 hours')
        self.assertEqual(live['h3_datetime'], str(at))
        expired = main._live_intraday((state[0], fires), at + pd.Timedelta(hours=73), prefix='h3_')
        self.assertEqual(expired['h3_primary_signal'], '', 'gone after 72 hours')
        # 1H stays computed, hidden from the app; 3H is the app's intraday tf;
        # 2H has no signal columns left.
        self.assertEqual(config.SIGNAL_TF_INTRADAY, '3H')
        self.assertEqual(config.SHOWN_SIGNAL_TFS, ('3H', 'D'))
        self.assertNotIn('1H', [t['code'] for t in config.app_timeframes()])
        self.assertNotIn('2H', dict(config.TIMEFRAMES))
        self.assertFalse([c for c in config.OUTPUT_COLUMNS if c.startswith('h2_')])
        self.assertFalse(hasattr(main, '_compute_2h_state'))

    def test_worker_merges_hourly_without_discarding_daily(self):
        f = hourly_frame()
        daily_row = {'instrument_name': 'TEST', 'primary_signal': 'B2', 'close': '123'}
        with patch.object(pd, 'read_parquet', return_value=f), \
             patch.object(main.os.path, 'exists', return_value=True), \
             patch.object(data_fetcher, 'load_5m', return_value=None), \
             patch.object(data_fetcher, 'load_1h', return_value=f), \
             patch.object(main, 'process_instrument', return_value=(daily_row, [])), \
             patch.object(main, '_rowcache_load', return_value={}), \
             patch.object(main, '_rowcache_save'):
            _, row, _, status = main._process_worker(('TEST', {'name': 'TEST', 'group': 'US Equity'}, f.index[-1].date()))
        self.assertEqual(row['primary_signal'], 'B2')
        self.assertEqual(row['close'], '123')
        self.assertIn('h1_close', row)
        self.assertIn('h3_close', row)
        self.assertNotIn('h2_close', row)
        self.assertTrue(row['_h1_fires'])
        self.assertTrue(row['_h3_fires'])
        self.assertNotIn('_h2_fires', row)
        self.assertTrue(status.startswith('OK'))

    def test_published_hourly_markers_alerts_and_trends(self):
        # The markers, alerts, trend read and chart events are on 3H since
        # 2026-12-16 (SIGNAL_TF_INTRADAY; 2H's from 2026-12-12); the 1H and 2H
        # charts are still built, without them.
        f = hourly_frame(2000, jump=5)   # a B1 on the last finished 3H bar
        state = main._compute_3h_state(f, 'Equity', f.index[-1].date())
        with tempfile.TemporaryDirectory() as tmp, \
             patch.object(chart_feed, 'load_1h', return_value=f), \
             patch.object(chart_feed, 'build_daily', return_value=None):
            fires = Path(tmp) / 'fires.json'
            fires.write_text(json.dumps({'TEST': state[2]}))
            stats = chart_feed.build_chart_feed(tmp, tmp, {'TEST': 'TEST'}, h3_fires_path=str(fires))
            self.assertEqual(stats['3H'], 1)
            self.assertEqual(stats['2H'], 1)
            self.assertEqual(stats['1H'], 1)
            def read(p):
                return json.loads(gzip.decompress((Path(tmp) / p).read_bytes()))
            b = read('chart/3H/0.json')['data']['TEST']
            expected = [[b['t'].index(t), code] for t, code in state[2] if t in b['t']]
            self.assertEqual(b['sg'], expected)
            self.assertTrue(expected)
            self.assertIn('context', b)
            h1 = read('chart/1H/0.json')['data']['TEST']
            self.assertNotIn('sg', h1)
            self.assertNotIn('context', h1)
            h2 = read('chart/2H/0.json')['data']['TEST']
            self.assertNotIn('sg', h2)
            self.assertNotIn('context', h2)
            self.assertIn('TEST', read('trend_channels.json')['tf']['3H'])
            self.assertTrue(any(e[1] == '3H' for e in read('alerts.json')['ev']))
            # 30m and 4H removed 2026-11-11: nothing of either is published.
            self.assertNotIn('30m', chart_feed.CHART_BUILDERS)
            self.assertFalse((Path(tmp) / 'chart' / '30m').exists())
            self.assertEqual(list(read('chart/index.json')['events_by_tf']), ['3H'])
            self.assertEqual(set(read('trend_channels.json')['tf']), {'3H', 'D'})
            self.assertTrue(all(e[1] in ('3H', 'D') for e in read('alerts.json')['ev']))
            self.assertFalse([c for c in main.OUTPUT_COLUMNS if c.startswith(('m30_', 'h4_'))])

    def test_new_listing_gets_candles_without_mas(self):
        # User, 2026-12-21: "Show new listings with candles and no MAs".
        # NEWCO has 21 daily bars and 147 hourly ones (ANTHROPIC a month after
        # its 2026-11-19 listing): below every ribbon floor, so it had no chart
        # at all. It now gets candles on D, 1H, 2H and 3H with only the MAs its
        # history warms, flagged candles_only, and every after-step publishes
        # exactly what it published without it.
        mature, young = hourly_frame(2000, jump=5), hourly_frame(147)
        state = main._compute_3h_state(mature, 'Equity', mature.index[-1].date())
        days = lambda n: pd.bdate_range(end=pd.Timestamp.now('UTC').tz_localize(None).normalize()
                                        - pd.Timedelta(days=1), periods=n)

        def publish(tmp, names):
            for ticker, n in (('TEST', 600), ('NEWCO', 21)):
                c = 100 + 10 * np.sin(np.arange(n) / 30)
                _bars(c, days(n)).to_parquet(Path(tmp) / chart_feed._cache_name(ticker))
            fires = Path(tmp) / 'fires.json'
            fires.write_text(json.dumps({'TEST': state[2]}))
            with patch.object(data_fetcher, 'CACHE_DIR', tmp), \
                 patch.object(chart_feed, 'load_1h', side_effect=lambda t: mature if t == 'TEST' else young):
                stats = chart_feed.build_chart_feed(tmp, tmp, {n: n for n in names}, h3_fires_path=str(fires))
            def read(p):
                return json.loads(gzip.decompress((Path(tmp) / p).read_bytes()))
            return stats, read

        with tempfile.TemporaryDirectory() as before_dir, tempfile.TemporaryDirectory() as after_dir:
            _, before = publish(before_dir, ['TEST'])
            stats, after = publish(after_dir, ['TEST', 'NEWCO'])
            self.assertEqual(stats['candles_only'], 4)
            for tf in ('D', '1H', '2H', '3H'):
                self.assertEqual(stats[tf], 1, f'{tf}: the signal charts are TEST alone')
                chunk = after(f'chart/{tf}/0.json')['data']
                new = chunk['NEWCO']
                self.assertTrue(new['candles_only'], tf)
                self.assertGreater(len(new['c']), 1, tf)
                self.assertTrue(all(len(new[k]) == len(new['c']) for k in 'tohl'), tf)
                self.assertFalse(any(k in new for k in ('context', 'sg', 'xm', 'references', 'w', 'mo')), tf)
                self.assertEqual(len(new['m']), len(new['p']), tf)
                self.assertNotIn('candles_only', chunk['TEST'], tf)
                self.assertEqual(chunk['TEST'], before(f'chart/{tf}/0.json')['data']['TEST'], f'{tf}: TEST unchanged')
            # No MA under 50 bars: Daily (21) and 3H (49 bars); the MA50 where
            # it is warm, on 1H (147) and 2H (74).
            self.assertEqual(after('chart/D/0.json')['data']['NEWCO']['p'], [])
            self.assertEqual(len(after('chart/D/0.json')['data']['NEWCO']['c']), 21)
            self.assertEqual(after('chart/3H/0.json')['data']['NEWCO']['p'], [])
            self.assertEqual(after('chart/1H/0.json')['data']['NEWCO']['p'], [50])
            self.assertEqual(after('chart/2H/0.json')['data']['NEWCO']['p'], [50])
            # Display only: nothing an after-step publishes moved.
            # Less the build time: the two builds may straddle a second.
            for path in ('alerts.json', 'alerts_15m.json', 'signal_clusters.json'):
                a, b = after(path), before(path)
                a.pop('generated_at', None), b.pop('generated_at', None)
                self.assertEqual(a, b, path)
            trends_after, trends_before = after('trend_channels.json'), before('trend_channels.json')
            for key in ('tf', 'since', 'workflow'):
                self.assertEqual(trends_after[key], trends_before[key], key)
            index_after, index_before = after('chart/index.json'), before('chart/index.json')
            for key in ('events_by_tf', 'near', 'novol'):
                self.assertEqual(index_after[key], index_before[key], key)
            self.assertIn('NEWCO', index_after['chunks'])


def _bars(closes, index):
    c = np.asarray(closes, dtype=float)
    return pd.DataFrame({'Open': c, 'High': c * 1.01, 'Low': c * 0.99, 'Close': c, 'Volume': 1}, index=index)


class PriceUnitTests(unittest.TestCase):
    """Bars on the wrong price unit or level (2026-11-26 sweep of every live chart)."""

    def closes(self, c):
        return data_fetcher.fix_hundredfold(_bars(c, pd.bdate_range('2024-01-01', periods=len(c))))['Close'].round(3).tolist()

    def test_hundredfold_runs_are_put_back(self):
        self.assertEqual(self.closes([134, 135, 1.36, 137, 138, 1.38, 1.40, 140]), [134, 135, 136, 137, 138, 138, 140, 140])  # EPS
        self.assertEqual(self.closes([45, 46, 0.45, 0.46, 0.44, 45, 46]), [45, 46, 45, 46, 44, 45, 46])                       # WEZ
        self.assertEqual(self.closes([0.48, 0.49, 50, 51]), [48, 49, 50, 51])                                                 # CPR: oldest bars

    def test_one_missed_step_never_rescales_good_history(self):
        self.assertEqual(self.closes([134, 135, 1.36, 137, 138, 0.45, 0.46, 46]), [134, 135, 136, 137, 138, 0.45, 0.46, 46])

    def test_ordinary_moves_and_a_stray_high_are_handled(self):
        frame = _bars([10, 12, 11, 13], pd.bdate_range('2024-01-01', periods=4))
        self.assertIs(data_fetcher.fix_hundredfold(frame), frame)
        frame.loc[frame.index[1], 'High'] = 1212.0        # a UK bar's high left in pence
        self.assertAlmostEqual(data_fetcher.fix_hundredfold(frame)['High'].iloc[1], 12.12)

    def _hourly(self, ticker, daily_closes, hourly_closes):
        days = pd.bdate_range('2026-07-01', periods=len(daily_closes))
        _bars(daily_closes, days).to_parquet(data_fetcher._cache_path(ticker))
        stamps = pd.DatetimeIndex([d + pd.Timedelta(hours=h) for d in days for h in (14, 16, 19)]).tz_localize('UTC')
        _bars(np.repeat(hourly_closes, 3), stamps).to_parquet(data_fetcher._cache_path(ticker, suffix='1h'))
        return data_fetcher.load_1h(ticker)['Close'].to_numpy()

    def test_1h_is_brought_onto_the_daily_level(self):
        px = np.linspace(78, 82, 60)
        fx = np.linspace(1.33, 1.35, 60)
        with tempfile.TemporaryDirectory() as tmp, patch.object(data_fetcher, 'CACHE_DIR', tmp):
            split = self._hourly('APH', px, np.where(np.arange(60) < 45, px * 2, px))         # 2:1 split not adjusted
            self.assertLess(np.abs(np.diff(np.log(split))).max(), 0.01)
            pence = self._hourly('IHG.L', px, np.where(np.arange(60) < 40, px / fx * 100, px))  # pence, then dollars
            self.assertLess(np.abs(np.diff(np.log(pence))).max(), 0.01)
            self.assertAlmostEqual(pence[0], px[0], delta=px[0] * 0.01)
            same = self._hourly('MSFT', px, px)
            self.assertTrue(np.allclose(same, np.repeat(px, 3)))

    # ── Zero prices (2026-12-26) ──────────────────────────────────────────
    def test_a_zero_price_is_a_missing_print(self):
        f = _bars([10.0, 11.0, 12.0], pd.bdate_range('2026-12-21', periods=3))
        f.loc[f.index[1], ['Open', 'High', 'Low']] = 0.0         # EU50EUR, 24 Dec 2026
        f.loc[f.index[2], 'Close'] = 0.0
        out = data_fetcher._drop_priceless(f)
        self.assertEqual(out[['Open', 'High', 'Low', 'Close']].iloc[1].tolist(), [11.0] * 4)
        self.assertEqual(len(out), 2)
        clean = _bars([10.0, 11.0], pd.bdate_range('2026-12-21', periods=2))
        self.assertIs(data_fetcher.fill_zero_prices(clean), clean)

    def test_a_real_negative_price_is_kept(self):
        f = _bars([18.27, -37.63, 10.01], pd.bdate_range('2020-04-17', periods=3))   # WTI
        self.assertEqual(data_fetcher._drop_priceless(f)['Close'].tolist(), [18.27, -37.63, 10.01])

    # ── Futures contract months (2026-12-26) ──────────────────────────────
    def _future(self, tmp, swaps, daily_swap=10**9, ticker='NG=F', gap=0.9, days=60):
        """A wandering market whose next contract trades at `gap` times the first;
        the hourly is on the next one inside `swaps` (hour ranges), the Daily from
        `daily_swap` (a day) on. Returns (loaded, true first-contract closes)."""
        idx = pd.DatetimeIndex([d + pd.Timedelta(hours=h) for d in pd.bdate_range('2026-06-01', periods=days)
                                for h in range(6, 20)])
        px = 100 * np.exp(np.cumsum(np.random.default_rng(7).normal(0, 0.003, len(idx))))
        h = pd.DataFrame({'Open': np.r_[px[0], px[:-1]], 'Close': px}, index=idx)
        h['High'], h['Low'] = h.max(axis=1) * 1.001, h.min(axis=1) * 0.999
        h['Volume'] = 1000.0
        day = np.repeat(np.arange(days), 14)
        d = h.groupby(idx.normalize()).agg({'Open': 'first', 'High': 'max', 'Low': 'min', 'Close': 'last'})
        d.loc[np.arange(days) >= daily_swap] *= gap
        d['Volume'] = 1000.0
        on = np.zeros(len(idx), bool)
        for a, b in swaps:
            on[a:b] = True
        raw = h.copy()
        raw.loc[on, ['Open', 'High', 'Low', 'Close']] *= gap
        raw.index = raw.index.tz_localize('UTC')
        d.to_parquet(data_fetcher._cache_path(ticker))
        raw.to_parquet(data_fetcher._cache_path(ticker, suffix='1h'))
        return data_fetcher.load_1h(ticker), px, day

    def test_the_hourly_follows_the_dailys_contract(self):
        n = 60 * 14
        with tempfile.TemporaryDirectory() as tmp, patch.object(data_fetcher, 'CACHE_DIR', tmp):
            # Hourly already on the next month at the end, after flipping for a
            # few hours four days earlier; the Daily has not moved.
            got, px, _ = self._future(tmp, [(n - 60, n - 55), (n - 18, n)])
            np.testing.assert_allclose(got['Close'], px, rtol=0.01)
            np.testing.assert_allclose(data_fetcher.continuous(got)['Close'], px, rtol=0.01)
            # The Daily has moved too: both step, the average does not.
            got, px, day = self._future(tmp, [(500, n)], daily_swap=40)
            np.testing.assert_allclose(got['Close'], np.where(day >= 40, px * 0.9, px), rtol=0.01)
            np.testing.assert_allclose(data_fetcher.continuous(got)['Close'], px * 0.9, rtol=0.01)
            import main
            bars = main._frame_3h(got)
            self.assertLess(np.abs(np.diff(np.log(data_fetcher.continuous(bars)['Close']))).max(), 0.03)
            self.assertTrue((bars['High'] >= bars[['Open', 'Close']].max(axis=1) - 1e-9).all())

    def test_the_days_change_is_measured_on_one_contract(self):
        # BRENT, 30 Dec 2026: -4.25% on the day its Daily changed month, -1.9% traded.
        # The feed is on the next month some days before the Daily, as Yahoo's is.
        for daily_swap, moved in ((59, True), (40, False), (10**9, False)):
            with tempfile.TemporaryDirectory() as tmp, patch.object(data_fetcher, 'CACHE_DIR', tmp):
                n = 60 * 14
                got, px, _ = self._future(tmp, [((daily_swap - 4) * 14, n)] if daily_swap < 60 else [], daily_swap=daily_swap)
                with patch.object(chart_feed, 'load_5m', return_value=got), \
                     patch.object(chart_feed, '_frame_5m', side_effect=lambda raw: raw.tz_localize(None)):
                    q = chart_feed._quote_one(tmp, 'NG=F')
                real = px[-1] / px[-15] - 1
                self.assertEqual('ps' in q, moved, daily_swap)
                self.assertAlmostEqual(q['p'] / q.get('ps', q['pc']) - 1, real, delta=0.001 if moved else 0.008)
                if moved:
                    self.assertLess(q['p'] / q['pc'] - 1, real - 0.08)

    def test_one_contract_and_other_markets_are_left_alone(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(data_fetcher, 'CACHE_DIR', tmp):
            for ticker, swaps in (('NG=F', []), ('SI=F', [(700, 840)]), ('MSFT', [(700, 840)])):
                got, _, _ = self._future(tmp, swaps, ticker=ticker)
                self.assertNotIn('Roll', got, ticker)

    def test_the_apps_live_average_matches_the_published_one(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(data_fetcher, 'CACHE_DIR', tmp):
            got, _, _ = self._future(tmp, [(500, 840)], daily_swap=40)
            b = chart_feed._bundle(got.tz_localize(None), [50, 250], '%Y-%m-%d %H:%M', bars=600)
            c = np.array(b['c']) * np.array(b['rf'])
            self.assertAlmostEqual(c[-250:].mean(), b['m'][1][-1], places=2)


if __name__ == '__main__':
    unittest.main()
