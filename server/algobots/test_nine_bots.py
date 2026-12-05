"""Independent new strategies, native multi-TF evidence and dynamic exits."""
import copy
from datetime import datetime,timedelta,timezone
import json
import socket
import unittest
from unittest.mock import patch
from replay import replay,engine,elder,momentum,packets,windows,IDS
from test_replay import fixture

END=datetime(2026,12,4,12,tzinfo=timezone.utc).timestamp()


def elder_data(side=1):
    def bars(seconds,n=240):
        end=END//seconds*seconds;out=[]
        for i in range(n):
            c=(100+.0000001*(i**3-(n-1)**3) if seconds==14400 else
               100+.02*(n-1-i) if seconds==3600 else 100)
            out.append(dict(t=end-(n-i)*seconds,o=c,c=c,h=c+.2,l=c-.2,v=100,isComplete=True))
        if side==-1:out=[dict(b,o=200-b['o'],h=200-b['l'],l=200-b['h'],c=200-b['c']) for b in out]
        return out
    return dict(bars=bars(900),contexts=dict(fourHour=bars(14400),hourly=bars(3600)),
                seconds=900,tick=.01,horizon='intraday',moex=True,now=END+480,
                live=dict(price=100+side*.21,time=END+480))


def calendar_fixture():
    data=fixture(900,68*22)
    # Full sessions in the fixture, including the late momentum confirmation.
    day=datetime(2026,9,1,7,tzinfo=engine.MSK);rows=[];schedule={}
    for n in range(22):
        while day.weekday()>=5:day+=timedelta(days=1)
        end=day.replace(hour=23,minute=50)
        schedule[day.date().isoformat()]=dict(isTradingDay=True,startTime=day.isoformat(),endTime=end.isoformat())
        for slot in range(68):
            price=100+slot*.02
            rows.append(dict(t=(day+timedelta(minutes=slot*15)).timestamp(),o=price,c=price+.01,
                             h=price+.2,l=price-.2,v=1000,isComplete=True))
        day+=timedelta(days=1)
    data.update(bars=rows,now=rows[-1]['t']+900,session_days=schedule)
    return data


class NineBots(unittest.TestCase):
    def setUp(self):
        guard=patch.object(socket,'create_connection',side_effect=AssertionError('NO NETWORK OR ORDERS'))
        guard.start();self.addCleanup(guard.stop)

    def test_nine_stable_ids_no_fixed_take_and_timeframe_scope(self):
        data=fixture(n=250);result=replay(data)
        self.assertEqual(list(result['bots']),['test'+str(i) for i in range(2,11)])
        self.assertIn('1H',result['bots']['test9']['status'])
        for out in result['bots'].values():
            self.assertNotIn('take',out);self.assertNotIn('target',out)
            self.assertIn(out['exitKind'],('price','time','condition'))
        self.assertIn('календарь',result['bots']['test7']['status'])

    def test_prepared_matches_engine_with_real_session_windows_and_hourly_momentum(self):
        for data in (calendar_fixture(),fixture(3600,340)):
            rows=engine.closed_bars(data['bars'],data['seconds'],data['now'])
            for i,p in packets(rows,data['seconds'],data=data):
                if i%61:continue
                day=datetime.fromtimestamp(rows[i]['t'],engine.MSK).date()
                direct=engine.evaluate(data['bars'][:i+1],data['seconds'],rows[i]['end'],session_windows=windows(data,day))
                self.assertEqual(p,direct)

    def test_orb_and_timed_momentum_produce_independent_entries(self):
        data=calendar_fixture();rows=data['bars'];index=20*68+2
        for slot in (0,1):rows[20*68+slot].update(o=100,c=100,h=101,l=99)
        rows[index].update(o=100,c=101.3,h=101.5,l=100,v=2000)
        out=replay(data)['bots']
        self.assertTrue(any(e['kind']=='entry' for e in out['test7']['events']))
        self.assertTrue(any(e['kind']=='entry' for e in out['test8']['events']))
        self.assertEqual(out['test8']['exitKind'],'time')
        self.assertFalse(out['test9']['events'])

    def test_live_elder_both_sides_buffer_once_dedup_and_quote_disappearance(self):
        for side in (1,-1):
            data=elder_data(side);original=copy.deepcopy(data)
            first=replay(data);out=first['bots']['test10'];a=out['active']
            self.assertIsNotNone(a);self.assertTrue(a['live']);self.assertEqual(a['side'],side)
            e=elder.screens(data['contexts']['fourHour'],data['contexts']['hourly'],data['bars'],data['now'])
            self.assertEqual(a['stop'],elder.stop_price(e,.01,side))
            self.assertIsNone(out['dynamicLevel']);self.assertEqual(out['exitKind'],'condition')
            again=replay(dict(data,_resume=first,_start=len(data['bars'])))
            self.assertEqual(out,again['bots']['test10'])
            quiet=dict(data,_resume=again,_start=len(data['bars']));quiet.pop('live')
            self.assertEqual(replay(quiet)['bots']['test10']['active'],a)
            self.assertEqual(data,original)

    def test_elder_future_forming_and_stale_quote_never_create_entry(self):
        data=elder_data();data['live']['time']-=31
        self.assertIsNone(replay(data)['bots']['test10']['active'])
        data=elder_data();baseline=replay(data)['bots']['test10']
        for key,seconds in (('fourHour',14400),('hourly',3600)):
            data['contexts'][key].append(dict(t=END,o=400,c=400,h=500,l=300,v=999,isComplete=False))
        self.assertEqual(replay(data)['bots']['test10'],baseline)
        data['live']['time']=data['now']+10000
        self.assertLessEqual(replay(data)['evaluatedAt'],data['now'])

    def test_live_elder_stop_is_event_not_fixed_take_and_cannot_reenter_same_15m(self):
        data=elder_data();first=replay(data);a=first['bots']['test10']['active']
        data.update(now=data['now']+2,live=dict(price=a['stop']-.02,time=data['now']+2))
        second=replay(dict(data,_resume=first,_start=len(data['bars'])))
        out=second['bots']['test10'];self.assertIsNone(out['active']);self.assertEqual(out['events'][-1]['kind'],'stop')
        data.update(now=data['now']+2,live=dict(price=100.22,time=data['now']+2))
        third=replay(dict(data,_resume=second,_start=len(data['bars'])))
        self.assertIsNone(third['bots']['test10']['active'])
        self.assertEqual(len(out['events']),len(third['bots']['test10']['events']))

    def test_serializable_immutable_results_with_separate_histories(self):
        data=calendar_fixture();before=copy.deepcopy(data);result=replay(data)
        json.dumps(result,allow_nan=False)
        self.assertEqual(data,before)
        self.assertEqual(len({id(o['events']) for o in result['bots'].values()}),9)
        self.assertTrue(all(len(o['trades'])<=30 for o in result['bots'].values()))


if __name__=='__main__':unittest.main()
