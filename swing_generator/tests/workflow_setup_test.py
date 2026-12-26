"""Closed-bar workflow parity, causal higher-timeframe references and ledger isolation."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import pandas as pd
ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT),str(ROOT/'webapp')]
from workflow_signals import add_workflow_signals,RULE_VERSION
from trend_context_feed import frame_context
from setup_context import reference_history,attach_setup_context
import signal_ledger

class WorkflowTests(unittest.TestCase):
    def frame(self, values, frequency='D'):
        return pd.DataFrame({'Close':values,'Open':values,'High':[v+1 for v in values],
            'Low':[v-1 for v in values],'Volume':100},index=pd.date_range('2000-01-01',periods=len(values),freq=frequency))
    def test_new_anchor_crosses_even_when_ribbon_not_ordered(self):
        f=self.frame([100]*500+[110]*12+[90]*25+[110]*25+[90]*25)
        for tf in ('D','4H'):
            signal=add_workflow_signals(f,tf)
            trend=signal.primary_signal[signal.primary_signal.isin(['B1','S1'])].tolist()
            self.assertEqual(trend[-3:],['S1','B1','S1'])
            feed=frame_context(f,tf,now='2030-01-01')
            self.assertEqual([e['code'] for e in feed['events'] if e['code'] in ('B1','S1')][-3:],['S1','B1','S1'])
            self.assertEqual(signal.established_trend.iloc[-1],feed['direction'])
    def test_a_flip_inside_the_window_is_cancelled(self):
        f=self.frame([100]*500+[110]*12+[90,110,110,90])
        for tf in ('D','4H'):
            signal=add_workflow_signals(f,tf)
            self.assertEqual(signal.primary_signal.iloc[-4:].tolist()[:3],['','','B4'])
            self.assertEqual(signal.established_trend.iloc[-1],'UPTREND')
    def test_b2_s2_fire_with_the_mas_in_order(self):
        up=[100+.1*i for i in range(700)]
        for values,code in ((up,'B2'),([200-v+100 for v in up],'S2')):
            sign=1 if code=='B2' else -1
            dip=[values[-1]-sign*6]*3
            f=self.frame(values+dip+[values[-1]+sign]*8)
            for tf in ('D','3H'):
                s=add_workflow_signals(f,tf)
                last=s.iloc[703]
                self.assertTrue(sign*(last.ma_50-last.ma_250)>0 and sign*(last.ma_250-last.ma_500)>0)
                self.assertEqual(s.primary_signal.iloc[700:].tolist(),['','','',code]+['']*7)
    def test_frequent_b2s_do_not_push_out_older_signals(self):
        from trend_context_feed import _recent
        ev=[{'at':i,'code':'B1' if i==0 else 'B2'} for i in range(200)]
        out=_recent(ev,10)
        self.assertEqual((out[0]['code'],len(out),out[-1]['at']),('B1',11,199))
    def test_prefix_replay_does_not_read_future_bars(self):
        f=self.frame([100]*500+[110]*12+[90]*10+[110]*10)
        full=add_workflow_signals(f,'4H')
        for end in (501,512,513,522):
            part=add_workflow_signals(f.iloc[:end],'4H')
            self.assertEqual(full.primary_signal.iloc[end-1],part.primary_signal.iloc[-1])
    def test_short_history_never_substitutes_ma250_for_main(self):
        out=add_workflow_signals(self.frame([100]*299+[110]),'D')
        self.assertTrue(out.primary_signal.eq('').all())
        self.assertEqual(out.trend_direction.iloc[-1],'NEUTRAL')
    def test_forming_periods_do_not_enter_references(self):
        f=self.frame([100]*11000)
        now=f.index[-1]+pd.Timedelta(hours=12)
        a=reference_history(f,now)
        altered=f.copy();altered.iloc[-1,altered.columns.get_loc('Close')]=100000
        self.assertEqual(a,reference_history(altered,now))
        self.assertTrue(a['W500']); self.assertTrue(a['M50'])
        for points in a.values(): self.assertTrue(all(t<=pd.Timestamp(now,tz='UTC').timestamp() for t,v in points))
        # All references, including W and M, are made from this instrument's own history.
        self.assertTrue(all(v==100 for name,points in a.items() if name!='ATR' for t,v in points))
    def test_minor_cross_before_native_500_in_both_directions(self):
        for main, native, prices, expected in [('UPTREND','UPTREND',[101,99],'DOWNTREND'),('DOWNTREND','DOWNTREND',[99,101],'UPTREND')]:
            t=int(pd.Timestamp('2026-10-01',tz='UTC').timestamp())
            daily={'context':{'direction':main},'references':{'D50':[[t,100]],'ATR':[[t,2]],'W250':[[t,95]],'M50':[[t,95.1]]}}
            # The setup runs on 3H since 2026-12-16 (2H from 2026-12-12, 1H
            # from 2026-11-04, 4H before): a 3H bar is complete three hours
            # after it starts.
            hourly={'t':['2026-10-09 00:00','2026-10-09 03:00','2026-10-09 06:00'],
                    'c':prices+[0], 'h':[102]*3,'l':[98]*3,'context':{'direction':native}}
            other=lambda: {'t':['2026-10-09 03:00'],'c':[0],'h':[0],'l':[0],'context':{}}
            built={'D':{'X':daily},'3H':{'X':hourly},'2H':{'X':other()},'1H':{'X':other()}}
            attach_setup_context(built,now='2026-10-09 08:30')
            self.assertNotIn('setup',built['1H']['X']['context'],'the hidden 1H gets no setup')
            self.assertNotIn('setup',built['2H']['X']['context'],'2H, a chart only, gets no setup')
            self.assertEqual(hourly['context']['swingDirection'],expected)
            self.assertEqual(hourly['context']['setup']['price'],prices[-1])
            self.assertEqual(daily['context']['direction'],main)
            self.assertEqual(hourly['context']['setup']['minorOpportunity']['at'],'2026-10-09 03:00')
            self.assertEqual(hourly['context']['entries'],hourly['context']['setup']['interactions'])
    def test_ledger_separates_rules_and_records_daily_only(self):
        # 4H fires stopped being recorded 2026-11-11 (h4_ columns removed): a
        # row that still carried them must add the Daily fire and nothing else.
        records={'old':{'id':'old','instrument':'X','fire_date':'2026-10-01','tf':'D','code':'B1','trade':None}}
        row={'instrument_name':'X','group':'Crypto','signal_rule_version':RULE_VERSION,
             'primary_signal':'B1','date':'2026-10-10','h4_primary_signal':'S1','h4_date':'2026-10-10','h4_datetime':'2026-10-10 04:00'}
        self.assertEqual(signal_ledger.record_fires_from_row(records,row,'X'),1)
        self.assertEqual(signal_ledger.record_fires_from_row(records,row,'X'),0)
        row['h4_datetime']='2026-10-10 12:00'
        self.assertEqual(signal_ledger.record_fires_from_row(records,row,'X'),0)
        self.assertFalse([r for r in records.values() if r.get('tf')=='4H'])
        with tempfile.TemporaryDirectory() as temp,patch.object(signal_ledger,'SUMMARY_PATH',str(Path(temp)/'summary.json')),patch.object(signal_ledger,'OUTPUT_DIR',temp):
            summary=signal_ledger.write_summary(records)
        self.assertEqual(summary['totals']['fires'],1)
        self.assertEqual(summary['legacy_fires'],1)
        self.assertIn('old',records)
    def test_new_ledger_never_guesses_missing_fire_time(self):
        f=self.frame([100,101,102],'4h')
        record={'rule_version':RULE_VERSION,'tf':'4H','fire_time':'2000-01-01 06:00','fire_date':'2000-01-01'}
        self.assertEqual(signal_ledger._fire_index(f,record),(None,False))

    def test_release_check_tolerates_a_skipped_ledger_only_when_hourly(self):
        # 2026-11-14: the ledger skipped on an R2 timeout and the release
        # check killed the whole hourly upload over the missing summary.
        import gzip,json
        from tools.validate_workflow_release import validate
        ctx={'asOf':'t','setup':{'asOf':'t','levels':[{'id':'D50'}]}}
        files={'signals.json':{'data':[{'signal_rule_version':RULE_VERSION}]},
               'trend_channels.json':{'workflow_version':1,'workflow':{
                   'D':{'X':{'close':None,'mas':{},'direction':'NEUTRAL'}},'3H':{'X':ctx}}},
               'alerts.json':{'workflow_version':1,'workflow_ev':[]}}
        with tempfile.TemporaryDirectory() as d:
            for name,body in files.items():
                Path(d,name).write_bytes(gzip.compress(json.dumps(body).encode()))
            validate(d,require_ledger=False)
            with self.assertRaises(AssertionError):
                validate(d)
            Path(d,'ledger_summary.json').write_text(json.dumps({'rule_version':'old'}))
            for strict in (True,False):
                with self.assertRaises(AssertionError):
                    validate(d,require_ledger=strict)
            Path(d,'ledger_summary.json').write_text(json.dumps({'rule_version':RULE_VERSION}))
            validate(d)
            # NGAS, 24 Dec 2026: the 20th candle confirmed the B1 and itself
            # closed back below MA500. Valid on that candle only.
            def daily(at):
                body=json.loads(json.dumps(files['trend_channels.json']))
                body['workflow']['D']['X']={'close':3.125,'mas':{'500':3.379},'direction':'UPTREND','asOf':'2026-12-24',
                    'provisional':False,'events':[{'at':at,'code':'B1','price':3.125}]}
                Path(d,'trend_channels.json').write_bytes(gzip.compress(json.dumps(body).encode()))
            daily('2026-12-24'); validate(d)
            daily('2026-12-23')
            with self.assertRaises(AssertionError):
                validate(d)

    def test_track_record_is_kept_for_its_rules_only(self):
        import json
        from datetime import datetime, timedelta, timezone
        import backtest
        old=lambda days,engine:{'overall':{'total_trades':5},'params':{'engine':engine},
            'generated_at':(datetime.now(timezone.utc)-timedelta(days=days)).strftime('%Y-%m-%d %H:%M UTC')}
        with tempfile.TemporaryDirectory() as d, patch.object(backtest,'CACHE_DIR',d), \
                patch.object(backtest,'_cache_path',lambda t:str(Path(d,'none'))):
            keep=Path(d,backtest.REPORT_FILE)
            keep.write_text(json.dumps(old(1,RULE_VERSION)))
            self.assertEqual(backtest.track_record()['params']['engine'],RULE_VERSION)
            for days,engine in ((1,'daily500-4h-v1'),(8,RULE_VERSION)):
                keep.write_text(json.dumps(old(days,engine)))
                self.assertIsNone(backtest.track_record(),'old rules or old age: rebuilt, and with no prices none')

    def test_a_frozen_price_is_not_a_trade(self):
        from backtest import simulate_trade
        f=self.frame([100.0]*40).assign(High=100.0,Low=100.0,atr=0.0001)
        self.assertIsNone(simulate_trade(f,5,'long','D'))
        self.assertIsNotNone(simulate_trade(f.assign(atr=1.0),5,'long','D'))

if __name__=='__main__':unittest.main()
