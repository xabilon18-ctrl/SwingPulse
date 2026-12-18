"""3H cluster email alert (tools/cluster_alert.py, 2026-12-18)."""
from datetime import datetime
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace as NS
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'tools')]
import cluster_alert as ca

META = {
    'GOLD':     {'ticker': 'GC=F', 'group': 'Commodity', 'sector': 'Commodities'},
    'SILVER':   {'ticker': 'SI=F', 'group': 'Commodity', 'sector': 'Commodities'},
    'USDJPY':   {'ticker': 'USDJPY=X', 'group': 'Currency', 'sector': 'Currency'},
    'EURUSD':   {'ticker': 'EURUSD=X', 'group': 'Currency', 'sector': 'Currency'},
    'USDCHF':   {'ticker': 'USDCHF=X', 'group': 'Currency', 'sector': 'Currency'},
    'USD_IDX':  {'ticker': 'CCY_USD', 'group': 'Currency Index', 'sector': 'Currency'},
    'USDX':     {'ticker': 'DX-Y.NYB', 'group': 'US Index', 'sector': 'Index'},
    'AAPL':     {'ticker': 'AAPL', 'group': 'US100', 'sector': 'Technology'},
}


class FindClustersTests(unittest.TestCase):
    FIRES = {
        'GOLD':   [['2026-09-28 00:00', 'S1'], ['2026-09-20 00:00', 'S1']],
        'SILVER': [['2026-09-28 00:00', 'S1']],
        'USDJPY': [['2026-09-28 00:00', 'S1']],
        'EURUSD': [['2026-09-28 00:00', 'S1'], ['2026-09-28 03:00', 'B1']],
        'AAPL':   [['2026-09-28 00:00', 'B1']],
    }

    def test_same_code_same_bar_at_threshold(self):
        got = ca.find_clusters(self.FIRES, '2026-09-27 15:00', min_size=4)
        self.assertEqual(got, [{'bar': '2026-09-28 00:00', 'code': 'S1',
                                'names': ['EURUSD', 'GOLD', 'SILVER', 'USDJPY']}])

    def test_below_threshold_and_other_code_are_not_clusters(self):
        self.assertEqual(ca.find_clusters(self.FIRES, '2026-09-27 15:00', min_size=5), [])

    def test_bars_before_the_window_are_ignored(self):
        self.assertEqual(ca.find_clusters(self.FIRES, '2026-09-28 01:00', min_size=1),
                         [{'bar': '2026-09-28 03:00', 'code': 'B1', 'names': ['EURUSD']}])

    def test_bars_after_until_are_ignored(self):
        got = ca.find_clusters(self.FIRES, '2026-09-27 15:00', min_size=1, until='2026-09-28 02:59')
        self.assertEqual({c['bar'] for c in got}, {'2026-09-28 00:00'})

    def test_group_filter(self):
        got = ca.find_clusters(self.FIRES, '2026-09-27 15:00', min_size=2,
                               group_of={n: m['group'] for n, m in META.items()},
                               groups={'Commodity'})
        self.assertEqual([c['names'] for c in got], [['GOLD', 'SILVER']])

    def test_bar_times_shown_in_sast(self):
        self.assertEqual(ca.sast('2026-09-28 00:00'), 'Mon 28 Sep 2026 02:00 SAST')


class DataReasonTests(unittest.TestCase):
    def test_currency_legs(self):
        self.assertEqual(ca.currency_legs('EURUSD', 'Currency'), [('EUR', 1), ('USD', -1)])
        self.assertEqual(ca.currency_legs('USD_IDX', 'Currency Index'), [('USD', 1)])
        self.assertEqual(ca.currency_legs('USDX', 'US Index'), [('USD', 1)])
        self.assertEqual(ca.currency_legs('GOLD', 'Commodity'), [])

    def test_shared_currency_and_direction(self):
        # S1 on USDJPY, USDCHF, USD_IDX and USDX: USD weaker on all four.
        c = {'bar': '2026-09-28 00:00', 'code': 'S1',
             'names': ['USDJPY', 'USDCHF', 'USD_IDX', 'USDX']}
        lines = ca.data_reason(c, META)
        self.assertEqual(lines[0], 'USD weaker in 4 of the 4 instruments that carry it '
                                   '(USDJPY, USDCHF, USD_IDX, USDX).')

    def test_mixed_directions_are_not_called_a_common_move(self):
        c = {'bar': '2026-09-28 00:00', 'code': 'S1', 'names': ['USDJPY', 'EURUSD']}
        # S1 on USDJPY is USD weaker, S1 on EURUSD is USD stronger.
        lines = ca.data_reason(c, META)
        self.assertEqual(lines[0], 'The currency instruments share no currency moving one way.')
        self.assertIn('Groups: Currency x2.', lines)

    def test_groups_and_sector(self):
        c = {'bar': '2026-09-28 00:00', 'code': 'S1', 'names': ['GOLD', 'SILVER', 'AAPL']}
        lines = ca.data_reason(c, META)
        self.assertIn('Groups: Commodity x2, US100 x1.', lines)
        self.assertIn('Sector: 2 of 3 are Commodities.', lines)


def _response(stop, content, container=None):
    return NS(stop_reason=stop, content=content, container=container)


class FakeClient:
    def __init__(self, responses):
        self.calls, self._responses = [], list(responses)
        self.beta = NS(messages=NS(create=self._create))

    def _create(self, **kw):
        self.calls.append(kw)
        return self._responses.pop(0)


CLUSTER = [{'bar': '2026-09-28 00:00', 'code': 'S1', 'names': ['GOLD', 'SILVER']}]


class NewsLookupTests(unittest.TestCase):
    def test_no_key_turns_the_lookup_off(self):
        text, sources = ca.news_lookup(CLUSTER, {}, None)
        self.assertIn('ANTHROPIC_API_KEY', text)
        self.assertEqual(sources, [])

    def test_text_and_cited_sources(self):
        cit = NS(url='https://example.com/gold', title='Gold falls')
        client = FakeClient([_response('end_turn', [
            NS(type='server_tool_use'),
            NS(type='text', text='Gold fell on oil.', citations=[cit, cit])])])
        text, sources = ca.news_lookup(CLUSTER, {}, None, client=client)
        self.assertEqual(text, 'Gold fell on oil.')
        self.assertEqual(sources, [('Gold falls', 'https://example.com/gold')])
        kw = client.calls[0]
        self.assertEqual(kw['model'], ca.CLUSTER_ALERT_MODEL)
        self.assertEqual(kw['tools'][0]['type'], 'web_search_20260318')
        self.assertEqual(kw['fallbacks'], 'default')
        self.assertIn('Mon 28 Sep 2026 02:00 SAST', kw['messages'][0]['content'])

    def test_pause_turn_is_resumed_with_its_container(self):
        paused = [NS(type='server_tool_use')]
        client = FakeClient([_response('pause_turn', paused, NS(id='c1')),
                             _response('end_turn', [NS(type='text', text='Done.', citations=None)])])
        text, _ = ca.news_lookup(CLUSTER, {}, None, client=client)
        self.assertEqual(text, 'Done.')
        self.assertEqual(client.calls[1]['container'], 'c1')
        self.assertEqual(client.calls[1]['messages'][-1], {'role': 'assistant', 'content': paused})

    def test_refusal_and_errors_never_raise(self):
        client = FakeClient([_response('refusal', [])])
        self.assertIn('declined', ca.news_lookup(CLUSTER, {}, None, client=client)[0])

        class Broken:
            beta = NS(messages=NS(create=lambda **kw: (_ for _ in ()).throw(RuntimeError('down'))))
        self.assertIn('News lookup failed: RuntimeError: down',
                      ca.news_lookup(CLUSTER, {}, None, client=Broken())[0])


class EmailTests(unittest.TestCase):
    def test_compose(self):
        key = ca.cluster_key(CLUSTER[0])
        subject, body = ca.compose_email(
            CLUSTER, META, {key: {'GOLD': (4150.0, -1.5), 'SILVER': (61.6, -2.5)}},
            {key: ['Groups: Commodity x2.']}, 'Oil rose.', [('Gold falls', 'https://example.com/g')])
        self.assertEqual(subject, 'SwingPulse 3H cluster: S1 x2 at Mon 28 Sep 2026 02:00 SAST')
        self.assertIn('GOLD', body)
        self.assertIn('bar -1.50%', body)
        self.assertIn('Median bar move: -2.00%', body)
        self.assertIn('Groups: Commodity x2.', body)
        self.assertIn('Oil rose.', body)
        self.assertIn('https://example.com/g', body)

    def test_unconfigured_email_is_skipped(self):
        with patch.dict('os.environ', {}, clear=True):
            self.assertFalse(ca.send_email('s', 'b'))


class RunTests(unittest.TestCase):
    def _run(self, fires, now, state, send_ok=True):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'h3_fires.json'
            path.write_text(json.dumps(fires))
            with patch.object(ca, '_meta', return_value=META), \
                 patch.object(ca, 'load_state', return_value=state), \
                 patch.object(ca, 'bar_moves', return_value={}), \
                 patch.object(ca, 'news_lookup', return_value=('n', [])), \
                 patch.object(ca, 'send_email', return_value=send_ok) as send, \
                 patch.object(ca, 'save_state') as save:
                ca.run(now, fires_path=str(path))
            return send, save

    FIRES = {n: [['2026-09-28 00:00', 'S1']] for n in ('GOLD', 'SILVER', 'USDJPY', 'EURUSD')}

    def test_new_cluster_is_sent_and_recorded(self):
        state = {'sent': {}}
        send, save = self._run(self.FIRES, datetime(2026, 9, 28, 3, 5), state)
        send.assert_called_once()
        save.assert_called_once()
        self.assertIn('2026-09-28 00:00|S1', state['sent'])

    def test_already_sent_cluster_is_not_repeated(self):
        state = {'sent': {'2026-09-28 00:00|S1': '2026-09-28T03:05:00'}}
        send, save = self._run(self.FIRES, datetime(2026, 9, 28, 4, 5), state)
        send.assert_not_called()

    def test_old_bar_is_not_replayed(self):
        send, _ = self._run(self.FIRES, datetime(2026, 9, 29, 3, 5), {'sent': {}})
        send.assert_not_called()

    def test_failed_email_is_not_recorded(self):
        state = {'sent': {}}
        _, save = self._run(self.FIRES, datetime(2026, 9, 28, 3, 5), state, send_ok=False)
        save.assert_not_called()
        self.assertEqual(state['sent'], {})


if __name__ == '__main__':
    unittest.main()
