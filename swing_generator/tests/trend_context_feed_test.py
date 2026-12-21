"""Regression checks for the completed-candle, MA500 direction rule."""
from pathlib import Path
import sys, unittest
import pandas as pd
ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT),str(ROOT/'webapp')]
from trend_context_feed import frame_context, workflow_context, workflow_alerts

class ContextTests(unittest.TestCase):
    def frame(self, values, freq='D'):
        return pd.DataFrame({'Close':values},index=pd.date_range('2020-01-01',periods=len(values),freq=freq))
    def test_crosses_both_ways_and_no_first_observation_signal(self):
        # 20 Dec 2026 rules: a cross is a B1/S1 once 20 Daily closes stayed
        # past MA500; the label sits on the crossing candle (`from`).
        out=frame_context(self.frame([100]*500+[101]*5+[90]*30+[120]*30),'D',now='2030-01-01')
        self.assertEqual(out['direction'],'UPTREND')
        trend=[e for e in out['events'] if e['code'] in ('B1','S1')]
        self.assertEqual([e['code'] for e in trend],['S1','B1'])
        self.assertEqual(trend[0]['from'],'2021-05-20')
        self.assertEqual(trend[0]['at'],'2021-06-09')
    def test_two_closes_back_cancel_a_provisional_cross(self):
        out=frame_context(self.frame([100]*500+[101]*5+[99]*3+[101,101]),'D',now='2030-01-01')
        self.assertEqual(out['direction'],'UPTREND')
        self.assertEqual([e['code'] for e in out['events'] if e['code'] in ('B1','S1','B4','S4')],['B4'])
        pend=frame_context(self.frame([100]*500+[101]*5+[99]*3),'D',now='2030-01-01')
        self.assertEqual(pend['direction'],'UPTREND')
        self.assertEqual(pend['coming'][0],{'code':'S1','level':pend['mas']['500'],'pending':True,'candles':18})
    def test_unfinished_daily_cannot_reverse_main(self):
        f=self.frame([100]*500+[110,1]); now=f.index[-1]+pd.Timedelta(hours=12)
        out=frame_context(f,'D',now=now)
        self.assertEqual(out['direction'],'UPTREND')
        self.assertEqual(out['close'],110)
        self.assertEqual(out['events'],[])
    def test_forming_hour_and_four_hour_ignored(self):
        for tf,freq,duration in [('1H','h',1),('2H','2h',2),('3H','3h',3),('4H','4h',4)]:
            f=self.frame([100]*500+[110,1],freq)
            before=frame_context(f,tf,now=f.index[-1]+pd.Timedelta(minutes=30))
            self.assertEqual(before['direction'],'UPTREND')
            self.assertFalse(any(c.get('pending') for c in before.get('coming',[])))
            after=frame_context(f,tf,now=f.index[-1]+pd.Timedelta(hours=duration))
            # The closed cross is provisional (20 Dec 2026 rules): the trend
            # holds until 16 candles have passed.
            self.assertEqual(after['direction'],'UPTREND')
            self.assertEqual(after['coming'][0]['code'],'S1')
            self.assertTrue(after['coming'][0]['pending'])
    def test_missing_history_is_unavailable(self):
        out=frame_context(self.frame([100]*499),'4H',now='2030-01-01')
        self.assertEqual(out['direction'],'NEUTRAL')
        self.assertNotIn('500',out['mas'])
        self.assertEqual(out['events'],[])
    def test_equal_close_retains_confirmed_side(self):
        values=[100]*500+[110]
        # Solve next close = next rolling mean exactly.
        values.append(sum(values[-499:])/499)
        out=frame_context(self.frame(values),'D',now='2030-01-01')
        self.assertEqual(out['direction'],'UPTREND')
    def test_all_instruments_use_same_rule_without_channel_fallback(self):
        up=frame_context(self.frame([100]*500+[110]),'3H',now='2030-01-01')
        down=frame_context(self.frame([100]*500+[90]),'3H',now='2030-01-01')
        result=workflow_context({'3H':{'A':{'context':up},'B':{'context':down},'C':{}},'2H':{'A':{'context':up}},'1H':{'A':{'context':up}},'4H':{'A':{'context':up}}})
        self.assertEqual(result['3H']['A']['direction'],'UPTREND')
        self.assertEqual(result['3H']['B']['direction'],'DOWNTREND')
        self.assertNotIn('C',result['3H'])
        self.assertNotIn('2H',result,'2H is a chart only since 2026-12-16')
        self.assertNotIn('4H',result,'4H was removed (2026-11-04)')
        self.assertNotIn('1H',result,'1H is hidden since 2026-12-12')
    def test_daily_reversal_priority_and_no_independent_hourly_stream(self):
        daily={'context':{'events':[{'at':'2026-10-08','code':'S1','price':90}]}}
        # 3H carries the setup signals since 2026-12-16 (2H from 2026-12-12,
        # 1H from 2026-11-04, 4H before); a 1H, 2H or 4H bundle, if one
        # turned up, is ignored.
        h4={'context':{'direction':'DOWNTREND','events':[{'at':'2026-10-10 04:00','code':'S1','price':99}]}}
        h1={'context':{'direction':'DOWNTREND','events':[{'at':'2026-10-10 05:00','code':'S1','price':98}]}}
        h2={'context':{'direction':'DOWNTREND','events':[{'at':'2026-10-10 06:00','code':'S1','price':97}]}}
        h3={'t':['2026-10-10 01:00','2026-10-10 04:00','2026-10-10 07:00'],
            'c':[99,101,102],'sg':[[1,'B1']],'xm':[[1,'after',50,'up',100]],
            'context':{'direction':'UPTREND','events':[{'at':'2026-10-10 04:00','code':'B1','price':101}]}}
        out=workflow_alerts({'D':{'A':daily},'4H':{'A':h4},'1H':{'A':h1},'2H':{'A':h2},'3H':{'A':h3}},now='2026-10-11')
        self.assertEqual([e[1] for e in out['workflow_ev']],['D','3H'])
        self.assertEqual(out['linked_entries']['A'][0]['at'],'2026-10-10 07:00')
        self.assertEqual(out['linked_entries']['A'][0]['kind'],'cross')
    def test_current_bar_cannot_be_a_confirmed_entry(self):
        # A 3H bar is confirmed three hours after it starts.
        h3={'t':['2026-10-10 04:00','2026-10-10 07:00'],'c':[101,102],
            'xm':[[0,'after',50,'up',100]],'context':{'direction':'UPTREND'}}
        out=workflow_alerts({'3H':{'A':h3}},now='2026-10-10 09:30')
        self.assertEqual(out['linked_entries'],{})
        out=workflow_alerts({'3H':{'A':h3}},now='2026-10-10 10:00')
        self.assertEqual(out['linked_entries']['A'][0]['at'],'2026-10-10 07:00')
    def test_daily_analytic_levels_do_not_read_future_ribbon_points(self):
        from chart_feed import cross_marks
        daily={'t':['2026-10-01','2026-10-02','2026-10-03'],
               'c':[100,100,100],'h':[102,102,102],'l':[98,98,98],
               'p':[500],'mi':[0,2],'m':[[100,110]],'am':[[100,100,110]]}
        hourly={'t':['2026-10-03 01:00','2026-10-03 02:00','2026-10-03 03:00'],
                'c':[99,101,102],'h':[99.5,101.5,102.5],'l':[98.5,100.5,101.5]}
        before=cross_marks(hourly,daily,1)
        daily['m'][0][-1]=5000
        after=cross_marks(hourly,daily,1)
        self.assertEqual(before,after)
        self.assertTrue(any(e['kind']=='after' and e['v']==100 for e in after))

class SignalClusterTests(unittest.TestCase):
    """Alerts Filter's Signal clusters (webapp/signal_clusters.py, 2026-12-18)."""
    def bundles(self):
        t=['2026-09-28 00:00','2026-09-28 03:00','2026-09-29 00:00','2026-10-01 00:00']
        return {'GOLD':{'t':t,'sg':[[0,'S1'],[2,'B1']]},'SILVER':{'t':t,'sg':[[0,'S1'],[3,'B1']]},
                'EURUSD':{'t':t,'sg':[[0,'S1']]},'USDJPY':{'t':t,'sg':[[0,'S1'],[1,'S1']]},'AAPL':{'t':t,'sg':[[0,'B1']]}}
    def test_same_code_same_bar_with_days_to_opposite(self):
        from datetime import datetime
        from signal_clusters import build_signal_clusters
        meta={'EURUSD':{'group':'Currency'},'USDJPY':{'group':'Currency'},'GOLD':{'group':'Commodity'},'SILVER':{'group':'Commodity'}}
        out=build_signal_clusters({'3H':self.bundles()},{'3H':4},meta,datetime(2026,10,2,0,0))
        self.assertEqual(out['min'],{'3H':4})
        [[bar,code,why,members]]=out['tf']['3H']
        self.assertEqual((bar,code),('2026-09-28 00:00','S1'))
        # GOLD's next B1 one day on, SILVER's three; EURUSD and USDJPY still open (4 days so far).
        self.assertEqual(members,[['EURUSD',4.0,1],['GOLD',1.0,0],['SILVER',3.0,0],['USDJPY',4.0,1]])
        self.assertIn('Commodity 2',why)
    def test_buys_run_to_next_s1_and_daily_groups_by_date(self):
        from datetime import datetime
        from signal_clusters import clusters_for, opposite
        self.assertEqual([opposite(c) for c in ('B1','B3','S2','S4')],['S1','S1','B1','B1'])
        t=['2026-01-05','2026-01-06','2026-01-09']
        b={f'X{i}':{'t':t,'sg':[[0,'B3'],[1,'S2'],[2,'S1']]} for i in range(6)}
        out=clusters_for(b,6,datetime(2026,1,10),True,{})
        self.assertEqual([(c[0],c[1]) for c in out],[('2026-01-09','S1'),('2026-01-06','S2'),('2026-01-05','B3')])
        bar,code,_,members=out[-1]
        self.assertEqual(members[0],['X0',4.0,0])   # S2 does not end a buy's run; the S1 does
        self.assertEqual(clusters_for(b,7,datetime(2026,1,10),True,{}),[])
    def test_shared_currency_reason(self):
        from signal_clusters import reason
        meta={n:{'group':'Currency'} for n in ('USDJPY','EURJPY','GBPJPY')}
        self.assertTrue(reason('S1',['USDJPY','EURJPY','GBPJPY'],meta).startswith('JPY stronger in 3 of 3'))

if __name__=='__main__':unittest.main()
