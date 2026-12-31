"""modules/minute-signals.js (the 2m alerts) fires exactly the B3/B4/S3/S4 that
workflow_signals.py does, bar by bar, on the frozen fixtures."""
import json
import subprocess
import sys
import unittest
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'webapp')]
from trend_context_feed import MINUTE_CODES  # noqa: E402
from workflow_signals import add_workflow_signals  # noqa: E402

JS = """const m=require('./webapp/static/js/modules/minute-signals.js');
const sets=JSON.parse(require('fs').readFileSync(0));
console.log(JSON.stringify(sets.map(r=>m.events(r).map(e=>[e.t,e.code,e.price]))));"""


def noisy(seed, n=4000, step=0.0004):
    c = 100 * np.exp(np.cumsum(np.random.default_rng(seed).normal(0, step, n)))
    o = np.r_[c[0], c[:-1]]
    return pd.DataFrame({'Open': o, 'High': np.maximum(o, c) * 1.0002, 'Low': np.minimum(o, c) * 0.9998, 'Close': c, 'Volume': 1.0},
                        index=pd.date_range('2026-01-01', periods=n, freq='2min'))


class MinuteSignals(unittest.TestCase):
    def test_same_as_python(self):
        frames = [noisy(s) for s in range(4)]
        for f in sorted((ROOT / 'tests' / 'fixtures').glob('*_1h.parquet')):
            x = pd.read_parquet(f).dropna(subset=['Open', 'High', 'Low', 'Close']).tail(3000)
            x.index = pd.to_datetime(x.index, utc=True).tz_localize(None)
            frames.append(x)
        sets, want = [], []
        for f in frames:
            secs = [int(t.timestamp()) for t in f.index.tz_localize('UTC')]
            sets.append([[t, *map(float, v)] for t, v in zip(secs, f[['Open', 'High', 'Low', 'Close']].to_numpy())])
            sig = add_workflow_signals(f, tf='2m').primary_signal
            want.append([[t, c, float(p)] for t, c, p in zip(secs, sig, f.Close) if c in MINUTE_CODES])
        run = subprocess.run(['node', '-e', JS], input=json.dumps(sets), capture_output=True, text=True, cwd=ROOT, check=True)
        got = json.loads(run.stdout)
        self.assertGreater(len(frames), 8)
        for g, w in zip(got, want):
            self.assertTrue(w)
            self.assertEqual(g, w)
        self.assertEqual({e[1] for w in want for e in w}, set(MINUTE_CODES))


if __name__ == '__main__':
    unittest.main()
