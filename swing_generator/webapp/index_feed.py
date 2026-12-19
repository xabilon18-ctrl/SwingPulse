"""Which index each stock is part of, for the chart header's index tags.

User, 2026-12-19: "need to see part of an index". The Index/Group column of
Instruments.txt cannot say it (one group per stock, and groups mix indices
with themes), so membership is read from published constituent lists, matched
by Yahoo ticker. Lists and labels: config.INDEX_MEMBER_SOURCES. Indices with no
published list are named from the stock's group (config.INDEX_GROUP_LABELS).

Built with every Monthly run (tools/publish_htf.py). A failure there costs the
tags' refresh, never the charts: the live indices.json stays as it was.

Output, indices.json (gzipped, plain name, like the other feeds):
  {built, source, indices: [label, ...] in display order,
   members: {instrument name: [label, ...]}}

    python3 webapp/index_feed.py --output /tmp/idx     # build, no upload
"""
from __future__ import annotations

import argparse
import gzip
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from _active_config import (INDEX_MEMBERS_URL, INDEX_MEMBER_SOURCES,   # noqa: E402
                            INDEX_MEMBERS_MIN, INDEX_GROUP_LABELS)

# The Yahoo exchange suffix each list's stocks carry. The US lists have none.
# Matching only within a market keeps a US ticker from colliding with a
# foreign one that reads the same once the suffix and punctuation are gone.
MARKET_SUFFIX = {'sp500': '', 'nasdaq100': '', 'dowjones': '', 'dax': '.DE',
                 'ftse100': '.L', 'ftsemib': '.MI'}


def _key(base: str) -> str:
    """Share classes are spelled BRK.B / BP/.L / BT/A.L in the lists and
    BRK-B / BP.L / BT-A.L on Yahoo: compare without the punctuation."""
    return re.sub(r'[./\-\s]', '', base.upper())


def _list_key(symbol: str, suffix: str) -> str | None:
    """The comparable part of a symbol from a constituent list."""
    s = str(symbol or '').strip().upper()
    if suffix:
        return _key(s[:-len(suffix)]) if s.endswith(suffix.upper()) else None
    return _key(s) or None


def _market_key(ticker: str, suffix: str) -> str | None:
    """The comparable part of a Yahoo ticker when it trades on that market."""
    t = str(ticker or '').strip().upper()
    if not t or any(c in t for c in '=^') or t.startswith('CCY_'):
        return None
    if suffix:
        return _key(t[:-len(suffix)]) if t.endswith(suffix.upper()) else None
    # US: no exchange suffix. A dot in a Yahoo ticker always starts one.
    return None if '.' in t else _key(t)


def fetch_list(code: str, retries: int = 3) -> list[str]:
    """The list's Yahoo-style symbols."""
    url = INDEX_MEMBERS_URL.format(code=code)
    err = None
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                rows = json.loads(r.read())
            return [str(row['Symbol']) for row in rows if row.get('Symbol')]
        except Exception as exc:   # retried, then raised
            err = exc
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f'{code}: {err}')


def build(instruments: list[dict], fetch=None, built_on: str = '') -> dict:
    """Raises when a list cannot be read or is too short, so a broken source
    never publishes over good tags."""
    fetch = fetch or fetch_list
    members: dict[str, list[str]] = {}
    for code, label in INDEX_MEMBER_SOURCES.items():
        symbols = fetch(code)
        need = INDEX_MEMBERS_MIN.get(code, 1)
        if len(symbols) < need:
            raise RuntimeError(f'{code}: only {len(symbols)} members (need {need})')
        suffix = MARKET_SUFFIX[code]
        wanted = {_list_key(s, suffix) for s in symbols} - {None}
        for it in instruments:
            k = _market_key(it.get('ticker'), suffix)
            if k and k in wanted:
                members.setdefault(it['name'], []).append(label)
    for it in instruments:
        label = INDEX_GROUP_LABELS.get(str(it.get('group') or '').strip())
        if label and label not in members.get(it['name'], []):
            members.setdefault(it['name'], []).append(label)
    order = list(INDEX_MEMBER_SOURCES.values()) + list(INDEX_GROUP_LABELS.values())
    return {'built': built_on, 'source': INDEX_MEMBERS_URL.split('/main/')[0],
            'indices': order, 'members': dict(sorted(members.items()))}


def write(output: Path, payload: dict) -> Path:
    output.mkdir(parents=True, exist_ok=True)
    path = output / 'indices.json'
    raw = json.dumps(payload, separators=(',', ':')).encode()
    with gzip.GzipFile(str(path), 'wb', compresslevel=9, mtime=0) as f:
        f.write(raw)
    return path


def main():
    from instruments import load_instruments
    ap = argparse.ArgumentParser()
    ap.add_argument('--output', required=True)
    args = ap.parse_args()
    payload = build(load_instruments(), built_on=time.strftime('%Y-%m-%d'))
    path = write(Path(args.output), payload)
    counts: dict[str, int] = {}
    for labels in payload['members'].values():
        for lab in labels:
            counts[lab] = counts.get(lab, 0) + 1
    print(f'{path}: {len(payload["members"])} instruments tagged')
    for lab in payload['indices']:
        print(f'  {lab}: {counts.get(lab, 0)}')


if __name__ == '__main__':
    main()
