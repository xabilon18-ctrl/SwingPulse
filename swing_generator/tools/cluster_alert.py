#!/usr/bin/env python3
"""3H cluster email alert (user, 2026-12-18: "build the cluster email alert on
live 3H data").

Runs after main.py in every hourly publish. It reads THIS run's 3H B1/S1 chart
markers (output_ma500/h3_fires.json: the fires chart_feed draws as `sg` on the
3H chart) and groups them by (bar, code). config.CLUSTER_ALERT_MIN or more
instruments with the same code on the same closed 3H bar is a cluster. Every
cluster not alerted before goes into ONE email for the run, with:

  * the instruments, each with its group, the bar's close and its move;
  * the reason from the data: the currency every pair has in common and which
    way it went, and the groups and sectors the instruments share;
  * the reason from the news: a Claude web search for what moved those markets
    during that bar, with its sources. It says so when it finds nothing.

Signals only exist on finished bars (main._frame_3h), so an alert goes out at
the first hourly run after the bar closes. Bar times in h3_fires.json are UTC;
the email gives SAST (UTC+2, user's time zone).

Which clusters were already sent is kept on R2 (cluster_alerts.json); only
bars opened in the last config.CLUSTER_ALERT_LOOKBACK_HOURS are considered, so
a first run or a lost state file cannot replay old clusters.

Environment (GitHub secrets; a missing one skips that part, never the run):
  GMAIL_USER, GMAIL_APP_PASSWORD  send from this Gmail account (app password)
  ALERT_EMAIL_TO                  recipient; defaults to GMAIL_USER
  ANTHROPIC_API_KEY               the news lookup
  CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID   saving the sent-state to R2

  python3 tools/cluster_alert.py              # the hourly step
  python3 tools/cluster_alert.py --dry-run    # print the email, send nothing
"""
from __future__ import annotations

import argparse
import json
import os
import smtplib
import ssl
import statistics
import sys
import time
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from _active_config import (  # noqa: E402
    CLUSTER_ALERT_GROUPS, CLUSTER_ALERT_LOOKBACK_HOURS, CLUSTER_ALERT_MIN,
    CLUSTER_ALERT_MODEL, OUTPUT_DIR,
)

FIRES_PATH = os.path.join(OUTPUT_DIR, 'h3_fires.json')
STATE_PATH = os.path.join(OUTPUT_DIR, 'cluster_alerts.json')
STATE_KEY = 'ma500/cluster_alerts.json'
STATE_URL = 'https://pub-e74b1a3a64724b07a76b853093e21240.r2.dev/' + STATE_KEY
R2_USER_AGENT = 'SwingPulse-pipeline/1.0'   # r2.dev 403s the default urllib agent
STATE_KEEP_DAYS = 14
SAST = timedelta(hours=2)
BAR_FMT = '%Y-%m-%d %H:%M'
APP_URL = 'https://swingpulse200.pages.dev'


# ── Finding clusters ────────────────────────────────────────────────────────

def find_clusters(fires: dict, since: str, min_size: int = CLUSTER_ALERT_MIN,
                  group_of: dict | None = None, groups=CLUSTER_ALERT_GROUPS,
                  until: str | None = None) -> list[dict]:
    """Clusters on bars opened at or after `since` and, given `until`, at or
    before it ('YYYY-MM-DD HH:MM', UTC).

    fires: {instrument: [[bar, code], ...]} as main.py writes h3_fires.json.
    groups: a set of Instruments.txt groups to keep, or None for every one.
    """
    by_bar = defaultdict(set)
    for name, rows in fires.items():
        if groups is not None and (group_of or {}).get(name) not in groups:
            continue
        for row in rows or []:
            bar, code = str(row[0])[:16], row[1]
            if code in ('B1', 'S1') and bar >= since and (until is None or bar <= until):
                by_bar[(bar, code)].add(name)
    out = [{'bar': bar, 'code': code, 'names': sorted(names)}
           for (bar, code), names in by_bar.items() if len(names) >= min_size]
    return sorted(out, key=lambda c: (c['bar'], c['code']))


def cluster_key(cluster: dict) -> str:
    return f"{cluster['bar']}|{cluster['code']}"


def sast(bar: str) -> str:
    """'2026-09-28 00:00' (UTC) -> 'Mon 28 Sep 2026 02:00 SAST'."""
    return (datetime.strptime(bar, BAR_FMT) + SAST).strftime('%a %d %b %Y %H:%M SAST')


# ── The reason from the data ────────────────────────────────────────────────

def currency_legs(name: str, group: str) -> list[tuple[str, int]]:
    """The currencies an instrument carries, with +1 where it RISES when the
    instrument rises and -1 where it falls. EURUSD up = EUR up, USD down."""
    if group == 'Currency' and len(name) == 6 and name.isalpha():
        return [(name[:3], 1), (name[3:], -1)]
    if group == 'Currency Index' and name.endswith('_IDX'):
        return [(name[:-4], 1)]
    if name == 'USDX':
        return [('USD', 1)]
    return []


def data_reason(cluster: dict, meta: dict) -> list[str]:
    """Facts the instrument list itself shows: the currency the pairs share
    and which way it went, then the groups and sectors in common."""
    d = 1 if cluster['code'] == 'B1' else -1
    names = cluster['names']
    tally = defaultdict(lambda: {'up': [], 'down': []})
    n_ccy = 0
    for n in names:
        legs = currency_legs(n, meta.get(n, {}).get('group', ''))
        n_ccy += bool(legs)
        for ccy, sign in legs:
            tally[ccy]['up' if sign * d > 0 else 'down'].append(n)
    lines = []
    for ccy, t in sorted(tally.items(), key=lambda kv: -len(kv[1]['up']) - len(kv[1]['down'])):
        total = len(t['up']) + len(t['down'])
        if total < 2:
            continue
        side, same = ('stronger', t['up']) if len(t['up']) >= len(t['down']) else ('weaker', t['down'])
        if len(same) * 4 < total * 3:        # under 75% one way: no common move
            continue
        lines.append(f"{ccy} {side} in {len(same)} of the {total} instruments that carry it "
                     f"({', '.join(same)}).")
    if n_ccy and not lines:
        lines.append('The currency instruments share no currency moving one way.')
    groups = Counter(meta.get(n, {}).get('group', '?') for n in names)
    lines.append('Groups: ' + ', '.join(f'{g} x{c}' for g, c in groups.most_common()) + '.')
    sectors = Counter(meta.get(n, {}).get('sector', '?') for n in names)
    top, cnt = sectors.most_common(1)[0]
    if cnt >= 2 and cnt * 2 >= len(names):
        lines.append(f'Sector: {cnt} of {len(names)} are {top}.')
    return lines


def bar_moves(cluster: dict, meta: dict, load_frame) -> dict:
    """{name: (close, pct)} of the cluster's bar: its close and its change from
    the bar before. load_frame(ticker) gives the 3H frame the signal read; an
    instrument it cannot load is left out."""
    out = {}
    ts = datetime.strptime(cluster['bar'], BAR_FMT)
    for n in cluster['names']:
        try:
            frame = load_frame(meta[n]['ticker'])
            idx = [i for i, t in enumerate(frame.index) if t.to_pydatetime().replace(tzinfo=None) == ts]
            if not idx or idx[0] == 0:
                continue
            i = idx[0]
            close, prev = float(frame['Close'].iloc[i]), float(frame['Close'].iloc[i - 1])
            out[n] = (close, (close - prev) / prev * 100 if prev else 0.0)
        except Exception as exc:              # one instrument never costs the alert
            print(f'  cluster_alert: no bar data for {n} ({exc})')
    return out


def _load_frame_3h(ticker: str):
    from data_fetcher import load_1h
    from main import _frame_3h
    return _frame_3h(load_1h(ticker))


# ── The reason from the news (Claude web search) ────────────────────────────

NEWS_PROMPT = """You are helping a swing trader understand why several markets gave the same \
signal at the same time on a 3-hour chart. For each cluster below, find the news or \
scheduled event (central bank decision, economic data release, election, intervention, \
geopolitical news, earnings) that moved these instruments during that 3-hour bar or \
just before it. Times are SAST (UTC+2).

Rules:
- Only report a cause you found in a source dated that day, and say which source.
- If you find nothing specific to that time, write exactly "No cause found" for that \
cluster. Do not guess or give a general market summary instead.
- Plain text for an email: for each cluster one heading line, then at most 4 short lines.

Clusters:
{clusters}"""


def news_lookup(clusters: list[dict], data_lines: dict, api_key: str | None,
                client=None) -> tuple[str, list[tuple[str, str]]]:
    """(text, [(title, url), ...]). Never raises: a failure is reported in
    the text so the email still goes out with the data reason."""
    if client is None:
        if not api_key:
            return 'News lookup off: ANTHROPIC_API_KEY is not set.', []
        import anthropic
        client = anthropic.Anthropic(api_key=api_key, timeout=180.0, max_retries=2)
    listing = '\n'.join(
        f"- {c['code']} on the 3H bar opening {sast(c['bar'])}: {', '.join(c['names'])}. "
        + ' '.join(data_lines.get(cluster_key(c), []))
        for c in clusters)
    messages = [{'role': 'user', 'content': NEWS_PROMPT.format(clusters=listing)}]
    params = dict(
        model=CLUSTER_ALERT_MODEL,
        max_tokens=16000,
        output_config={'effort': 'medium'},
        tools=[{'type': 'web_search_20260318', 'name': 'web_search', 'max_uses': 6}],
        betas=['server-side-fallback-2026-07-01'],
        fallbacks='default',
    )
    try:
        response = client.beta.messages.create(messages=messages, **params)
        container = None
        for _ in range(5):                   # a long server-tool turn can pause
            if response.stop_reason != 'pause_turn':
                break
            container = getattr(response, 'container', None) or container
            messages.append({'role': 'assistant', 'content': response.content})
            extra = {'container': container.id} if container else {}
            response = client.beta.messages.create(messages=messages, **params, **extra)
    except Exception as exc:
        return f'News lookup failed: {type(exc).__name__}: {exc}', []
    if response.stop_reason == 'refusal':
        return 'News lookup declined by the model; no news reason this time.', []
    text, sources, seen = [], [], set()
    for block in response.content:
        if getattr(block, 'type', '') != 'text':
            continue
        text.append(block.text)
        for cit in getattr(block, 'citations', None) or []:
            url = getattr(cit, 'url', None)
            if url and url not in seen:
                seen.add(url)
                sources.append((getattr(cit, 'title', '') or url, url))
    body = ''.join(text).strip() or 'News lookup returned no text.'
    if response.stop_reason == 'pause_turn':
        body += '\n(The search was still running after 5 resumes; this may be incomplete.)'
    return body, sources[:12]


# ── The email ───────────────────────────────────────────────────────────────

def compose_email(clusters: list[dict], meta: dict, moves: dict, data_lines: dict,
                  news: str, sources: list) -> tuple[str, str]:
    first = clusters[0]
    subject = (f"SwingPulse 3H cluster: {first['code']} x{len(first['names'])} "
               f"at {sast(first['bar'])}")
    if len(clusters) > 1:
        subject += f' (+{len(clusters) - 1} more)'
    out = [f'{len(clusters)} new 3H cluster(s): {CLUSTER_ALERT_MIN} or more instruments with the '
           'same B1/S1 chart marker on the same closed 3H bar. Times are the bar\'s opening, '
           'SAST; the signal is confirmed at the bar\'s close.', '']
    for c in clusters:
        key = cluster_key(c)
        out.append(f"== {c['code']} x{len(c['names'])} on the 3H bar opening {sast(c['bar'])}")
        for n in c['names']:
            m = moves.get(key, {}).get(n)
            grp = meta.get(n, {}).get('group', '?')
            out.append(f'  {n:<12} {grp:<15} ' + (f'close {m[0]:.6g}  bar {m[1]:+.2f}%' if m else ''))
        pcts = [m[1] for m in moves.get(key, {}).values()]
        if pcts:
            out.append(f'  Median bar move: {statistics.median(pcts):+.2f}%')
        out.append('  From the data:')
        out += [f'    {line}' for line in data_lines.get(key, [])]
        out.append('')
    out += ['== Why (news, from a Claude web search; check the sources before relying on it)',
            news, '']
    if sources:
        out.append('Sources:')
        out += [f'  {title}: {url}' for title, url in sources]
        out.append('')
    out.append(f'Charts: {APP_URL}')
    return subject, '\n'.join(out)


def send_email(subject: str, body: str) -> bool:
    user, password = os.environ.get('GMAIL_USER'), os.environ.get('GMAIL_APP_PASSWORD')
    to = os.environ.get('ALERT_EMAIL_TO') or user
    if not user or not password:
        print('  cluster_alert: GMAIL_USER / GMAIL_APP_PASSWORD not set; email not sent.')
        return False
    msg = EmailMessage()
    msg['Subject'], msg['From'], msg['To'] = subject, user, to
    msg.set_content(body)
    try:
        with smtplib.SMTP_SSL('smtp.gmail.com', 465, context=ssl.create_default_context(),
                              timeout=60) as smtp:
            smtp.login(user, password)
            smtp.send_message(msg)
        return True
    except Exception as exc:
        print(f'  cluster_alert: email failed ({type(exc).__name__}: {exc})')
        return False


# ── Sent-state on R2 ────────────────────────────────────────────────────────

def load_state() -> dict:
    """{'sent': {key: sent_at_iso}}. 404 = first run. Any other failure gives
    an empty state; the lookback window bounds what could be sent twice."""
    req = urllib.request.Request(f'{STATE_URL}?t={int(time.time())}',
                                 headers={'Cache-Control': 'no-cache', 'User-Agent': R2_USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            state = json.loads(resp.read())
            return state if isinstance(state.get('sent'), dict) else {'sent': {}}
    except urllib.error.HTTPError as exc:
        if exc.code != 404:
            print(f'  cluster_alert: state read failed (HTTP {exc.code}); a cluster may repeat')
    except Exception as exc:
        print(f'  cluster_alert: state read failed ({exc}); a cluster may repeat')
    return {'sent': {}}


def save_state(state: dict, now: datetime) -> None:
    cutoff = (now - timedelta(days=STATE_KEEP_DAYS)).isoformat()
    state['sent'] = {k: v for k, v in state['sent'].items() if v >= cutoff}
    with open(STATE_PATH, 'w') as fh:
        json.dump(state, fh, separators=(',', ':'), sort_keys=True)
    token, account = os.environ.get('CLOUDFLARE_API_TOKEN'), os.environ.get('CLOUDFLARE_ACCOUNT_ID')
    if not token or not account:
        print('  cluster_alert: no Cloudflare credentials; sent-state kept locally only')
        return
    sys.path.insert(0, os.path.join(ROOT, 'webapp'))
    from publish import _r2_put_api
    ok, _ = _r2_put_api(STATE_PATH, STATE_KEY, token, account)
    if not ok:
        print('  cluster_alert: sent-state upload failed; a cluster may repeat next run')


# ── Run ─────────────────────────────────────────────────────────────────────

def _meta() -> dict:
    from instruments import load_instruments
    return {i['name']: i for i in load_instruments(include_retired=True)}


def run(now: datetime, dry_run: bool = False, fires_path: str = FIRES_PATH) -> int:
    if not os.path.exists(fires_path):
        print(f'  cluster_alert: {fires_path} missing; nothing to check')
        return 0
    with open(fires_path) as fh:
        fires = json.load(fh)
    meta = _meta()
    since = (now - timedelta(hours=CLUSTER_ALERT_LOOKBACK_HOURS)).strftime(BAR_FMT)
    group_of = {n: m['group'] for n, m in meta.items()}
    clusters = find_clusters(fires, since, group_of=group_of, until=now.strftime(BAR_FMT))
    state = {'sent': {}} if dry_run else load_state()
    new = [c for c in clusters if cluster_key(c) not in state['sent']]
    print(f'  cluster_alert: {len(clusters)} cluster(s) on bars since {since} UTC, {len(new)} new')
    if not new:
        return 0
    data_lines = {cluster_key(c): data_reason(c, meta) for c in new}
    moves = {cluster_key(c): bar_moves(c, meta, _load_frame_3h) for c in new}
    news, sources = news_lookup(new, data_lines, os.environ.get('ANTHROPIC_API_KEY'))
    subject, body = compose_email(new, meta, moves, data_lines, news, sources)
    if dry_run:
        print(subject, body, sep='\n\n')
        return 0
    if send_email(subject, body):
        for c in new:
            state['sent'][cluster_key(c)] = now.isoformat()
        save_state(state, now)
        print(f'  cluster_alert: emailed {len(new)} cluster(s)')
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--dry-run', action='store_true', help='print the email, send and save nothing')
    ap.add_argument('--fires', default=FIRES_PATH, help='h3_fires.json to read')
    ap.add_argument('--now', help="pretend it is this UTC time, 'YYYY-MM-DD HH:MM' (testing)")
    a = ap.parse_args()
    now = (datetime.strptime(a.now, BAR_FMT) if a.now
           else datetime.now(timezone.utc).replace(tzinfo=None))
    return run(now, dry_run=a.dry_run, fires_path=a.fires)


if __name__ == '__main__':
    sys.exit(main())
