"""The Market ranking: steady climbs that are still climbing (user, 2026-12-31).

Run directly, or through retired_instruments_test.py, which CI runs.
"""
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import rotation  # noqa: E402


def panel_of():
    n = 300
    idx = pd.bdate_range('2025-01-01', periods=n)
    wobble = np.where(np.arange(n) % 2, 0.004, -0.004)
    x = np.arange(n) / n

    def series(log):
        return pd.Series(100 * np.exp(log + wobble), index=idx)
    return pd.DataFrame({
        'STEADY': series(0.4 * x),                                        # a straight climb
        'JUMP': series(np.where(x < 0.6, 0.0, 0.4) + 0.02 * x),           # flat, one leap, flat
        'FELL': series(np.where(x < 0.85, 1.4 * x, 1.19 - 2.6 * (x - 0.85))),  # Dell: up, then a third off
        'STALLED': series(np.where(x < 0.7, 0.8 * x, 0.56 - 0.05 * (x - 0.7))),  # Target: no higher in 3 months
        'DOWN': series(-0.4 * x),
    })


def test_ranking():
    panel = panel_of()
    meta = {n: {'sector': n, 'cls': 'Equity', 'industry': ''} for n in panel.columns}
    out, basket = rotation.compute_leaders(panel, meta, panel.index[-1])
    names = [r['name'] for r in out['list']]
    assert names[0] == 'STEADY', names
    assert not {'FELL', 'STALLED', 'DOWN'} & set(names), names
    assert len(basket) == 5, 'every market is still in the average'
    top = out['list'][0]
    assert top['steady'] >= 99 and top['mom_12m'] > 30 and top['below_high'] < 2, top


def test_paper_record_starts_afresh():
    panel = panel_of()
    meta = {n: {'sector': n, 'cls': 'Equity', 'industry': ''} for n in panel.columns}
    old = {'started': '2025-09-10', 'rule': 'the old one', 'nav': [{'date': '2025-12-01', 'port': 92.5, 'basket': 94.5}],
           'rebalances': [{'date': '2025-09-10', 'holdings': ['FELL']}]}
    first = rotation.update_paper(old, panel, meta, panel.index[-2], ['STEADY'], list(panel.columns))
    assert first['nav'][0]['basket'] == 100 and first['started'] == str(panel.index[-2].date())
    assert first['retired'][0]['nav'][-1]['port'] == 92.5, 'the old record is kept'
    again = rotation.update_paper(first, panel, meta, panel.index[-1], ['STEADY'], list(panel.columns))
    assert len(again['nav']) == 2 and len(again['retired']) == 1, 'and closed once'


def main():
    test_ranking()
    test_paper_record_starts_afresh()
    print('steady_ranking_test: ok')


if __name__ == '__main__':
    main()
