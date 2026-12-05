import copy
import math
import random
import unittest
from datetime import datetime, timedelta
from unittest.mock import patch
from replay import engine, filters, packets, replay, IDS


def fixture(seconds=900,n=1100):
    rng=random.Random(138);rows=[];day=datetime(2026,9,1,7,tzinfo=engine.MSK);price=100
    count=(16*3600)//seconds
    for i in range(n):
        if i and i%count==0:
            day+=timedelta(days=1)
            while day.weekday()>=5:day+=timedelta(days=1)
        opened=price
        price=max(10,price+math.sin(i/23)*.3+rng.uniform(-.7,.7)+(2 if i%117==0 else -2 if i%139==0 else 0))
        rows.append(dict(t=(day+timedelta(seconds=(i%count)*seconds)).timestamp(),o=opened,c=price,
                         h=max(opened,price)+rng.uniform(.01,.4),l=min(opened,price)-rng.uniform(.01,.4),v=rng.randrange(100,4000),isComplete=True))
    return dict(bars=rows,seconds=seconds,now=rows[-1]['t']+seconds,tick=.01,horizon='intraday' if seconds<3600 else 'swing',moex=True)


class ReplayTests(unittest.TestCase):
    def test_batch_matches_unmodified_evaluation_both_horizons(self):
        for seconds in (900,3600):
            data=fixture(seconds);rows=engine.closed_bars(data['bars'],seconds,data['now'])
            for i,fast in packets(rows,seconds):
                if i%31==0 or i==len(rows)-1:
                    slow=engine.evaluate(data['bars'][:i+1],seconds,rows[i]['end'])
                    self.assertEqual(fast,slow,(seconds,i))
                    for family in IDS:
                        for side in (1,-1):self.assertEqual(filters.allowed(family,side,fast),filters.allowed(family,side,slow))

    def test_incremental_replay_matches_full_and_ignores_live(self):
        for seconds in (900,3600):
            data=fixture(seconds,700)
            prefix=dict(data,bars=data['bars'][:-1],now=data['now']-seconds)
            before=replay(prefix)
            resumed=replay(dict(data,_resume=before,_start=699))
            full=replay(data)
            self.assertEqual(resumed,full)
            live=dict(data['bars'][-1],t=data['now'],c=data['bars'][-1]['c']+20,h=data['bars'][-1]['h']+20,isComplete=False)
            self.assertEqual(replay(dict(data,bars=data['bars']+[live])),full)
            # The supplied state is not mutated by later calls.
            self.assertEqual(before,replay(prefix))

    def test_stop_rounding_both_sides(self):
        for side in (1,-1):
            stop=engine.stop_price(100,1.123,.05,side)
            self.assertAlmostEqual(stop,97.75 if side==1 else 102.25)

    def test_all_families_stop_gap_and_dynamic_exit_both_sides(self):
        for seconds in (900,3600):
          for side in (1,-1):
           for stop_hit in (False,True):
            data=fixture(seconds,203)
            # An entry is known only at first close; its candle's wick cannot stop it.
            a,b=data['bars'][201:]
            a.update(o=100,c=100,h=110,l=90)
            b.update(o=97 if side==1 else 103,c=100,h=104,l=96) if stop_hit else b.update(o=100,c=100.5,h=101,l=99)
            def packet(i):
                return dict(atr=1,noise_ready=True,facts=dict(sma5=101,bb_mid=101,max7=102,min7=98,noise_upper=101,noise_lower=99,vwap=100),
                    decisions={(name,s):dict(enter=i==201 and s==side,exit=i==202) for name in IDS for s in (1,-1)})
            with patch('replay.packets',return_value=iter([(201,packet(201)),(202,packet(202))])),patch.object(filters,'allowed',return_value=True):
                result=replay(data)
            for value in (result['bots'][IDS[name]] for name in engine.BASE_STRATEGIES):
                self.assertEqual([e['kind'] for e in value['events']],['entry','stop' if stop_hit else 'exit'])
                self.assertIsNone(value['active'])
                self.assertEqual(value['events'][-1]['price'],b['o'] if stop_hit else b['c'])

    def test_current_chart_timeframes_and_invalid_data(self):
        for seconds in (60,300,1800,14400,86400):
            data=fixture(900,220);data['seconds']=seconds
            # Same regular chart intervals, no resampling to a robot's 15m/1h.
            for i,b in enumerate(data['bars']):b['t']=1764586800+i*seconds
            data['now']=data['bars'][-1]['t']+seconds
            self.assertEqual(replay(data)['evaluatedAt'],data['now'])
        data=fixture(n=220);data['bars'][10]['c']=float('nan')
        with self.assertRaises(ValueError):replay(data)


if __name__=='__main__':unittest.main()
