import copy
import unittest
from unittest.mock import patch
from configured_strategies import Features,defaults,settings,stop_price,FAMILIES
from replay import replay,engine,filters,packets
from test_replay import fixture
from test_nine_bots import calendar_fixture

class ConfiguredStrategies(unittest.TestCase):
 def test_defaults_and_shared_evaluator_match_vendor(self):
  for data in (calendar_fixture(),fixture(3600,600)):
   rows=engine.closed_bars(data['bars'],data['seconds'],data['now']);features=Features(rows,data['seconds'],data)
   original=replay(data)
   self.assertEqual(replay(dict(data,strategies={id:defaults(id) for id in FAMILIES})),original)
   for i,p in packets(rows,data['seconds'],data=data):
    if i%67:continue
    for id,family in FAMILIES.items():
     if id in ('test7','test8') and data['seconds']!=900 or id=='test9' and data['seconds']!=3600:continue
     c=defaults(id);got=features.evaluate(id,c,i)
     for side in (1,-1):
      expected=p['decisions'][(family,side)]
      self.assertEqual(got['entries'][side],bool(expected['enter'] and filters.allowed(family,side,p)),(id,i,side))
      if id not in ('test6','test7'):self.assertEqual(got['exits'][side],bool(expected['exit']),(id,i,side))

 def test_custom_all_eight_resume_causal_and_input_immutable(self):
  patches={'test2':{'noiseDays':3,'noiseMultiplier':.5,'noiseUseVwap':False},'test3':{'rsiPeriod':5,'rsiThreshold':25,'rsiExitPeriod':8},
   'test4':{'bbPeriod':10,'bbDeviation':1,'bbEntry':'outside','bbExit':'opposite'},'test5':{'extremeEntryPeriod':3,'extremeExitPeriod':12},
   'test6':{'ibsThreshold':.4,'ibsHoldBars':4},'test7':{'openingBars':3,'volumeDays':2,'minRvol':0,'orbTicks':2},
   'test8':{'signalMinutes':60,'minSessionMoveAtr':.1,'sessionExitMinutes':15},'test9':{'momentumPeriod':12,'momentumEntryAtr':.3,'momentumCross':False}}
  for id,patchesForBot in patches.items():
   data=calendar_fixture() if id in ('test2','test7','test8') else fixture(3600 if id=='test9' else 900,420)
   if id=='test2':
    data['bars'][-40].update(o=102,c=104,h=104.2,l=101.8)
   data['strategies']={id:settings(id,dict(patchesForBot,qualityEnabled=False,trendEnabled=False,atrPeriod=8,stopAtr=3,stopTicks=2,breakEvenR=1,trailingAtr=2))}
   original=copy.deepcopy(data);full=replay(data);bot=full['bots'][id]
   self.assertEqual(bot['configuration'],data['strategies'][id]);self.assertTrue(bot['events'],id+' must produce actual custom entries')
   prefix=dict(data,bars=data['bars'][:-1],now=data['now']-data['seconds']);before=replay(prefix)
   self.assertEqual(replay(dict(data,_resume=before,_start=len(data['bars'])-1)),full,id+' resume')
   live=dict(data['bars'][-1],t=data['now'],c=10000,h=10001,isComplete=False)
   self.assertEqual(replay(dict(data,bars=data['bars']+[live])),full,id+' no future wick')
   self.assertEqual(data,original)

 def test_each_strategy_parameters_change_actual_decisions(self):
  data=fixture(900,500);rows=engine.closed_bars(data['bars'],900,data['now']);features=Features(rows,900,data)
  changes={'test3':{'rsiPeriod':10,'rsiThreshold':30},'test4':{'bbPeriod':8,'bbDeviation':.5,'bbEntry':'outside'},
    'test5':{'extremeEntryPeriod':20,'extremeExitPeriod':2},'test6':{'ibsThreshold':.45}}
  for id,patches in changes.items():
   a=settings(id,{'qualityEnabled':False,'trendEnabled':False});b=settings(id,dict(a,**patches))
   self.assertTrue(any(features.evaluate(id,a,i)!=features.evaluate(id,b,i) for i in range(201,500)),id)
  # Noise/session/momentum controls are exercised against independent session fixtures.
  data=calendar_fixture();rows=engine.closed_bars(data['bars'],900,data['now']);features=Features(rows,900,data)
  self.assertNotEqual(features.noise(settings('test2',{'noiseDays':3,'noiseMultiplier':.2}),1000),features.noise(defaults('test2'),1000))
  self.assertNotEqual(features.session(settings('test8',{'signalMinutes':60,'sessionExitMinutes':15}),1000),features.session(defaults('test8'),1000))
  j=20*68+2;rows[j].update(c=103,h=104,v=3000);features=Features(rows,900,data)
  self.assertNotEqual(features.evaluate('test7',settings('test7',{'minRvol':0}),j)['entries'],features.evaluate('test7',settings('test7',{'minRvol':100}),j)['entries'])
  data=fixture(3600,500);rows=engine.closed_bars(data['bars'],3600,data['now']);features=Features(rows,3600,data)
  self.assertTrue(any(features.evaluate('test9',defaults('test9'),i)!=features.evaluate('test9',settings('test9',{'momentumPeriod':5}),i) for i in range(201,500)))

 def test_stop_modes_and_tick_rounding_both_sides(self):
  rows=[dict(h=102,l=98)]*4
  for side in (1,-1):
   for mode,distance in [('atr',2.25),('structure',2.05),('structure_atr',4.25)]:
    c=settings('test3',{'stopMode':mode,'stopAtr':2,'stopTicks':1})
    stop=stop_price(rows,3,100,side,.05,c,1.1)
    self.assertAlmostEqual(stop,100-side*distance)

 def test_bad_config_and_directions(self):
  for patchValue in [{'rsiPeriod':1.5},{'stopAtr':0},{'allowLong':False,'allowShort':False},{'typo':1}]:
   with self.assertRaises(ValueError):settings('test3',patchValue)
  data=fixture(n=500);data['strategies']={'test3':settings('test3',{'allowLong':False,'rsiThreshold':35,'qualityEnabled':False,'trendEnabled':False})}
  events=replay(data)['bots']['test3']['events'];self.assertTrue(events);self.assertTrue(all(e['side']==-1 for e in events))

 def test_trailing_begins_next_bar_and_gap_fill_is_conservative(self):
  data=fixture(n=5);data['moex']=False
  for b in data['bars']:b.update(o=100,c=100,h=100.5,l=99.5)
  data['bars'][3].update(o=100,c=102,h=103,l=99.5)
  data['bars'][4].update(o=100,c=100,h=100.5,l=99)
  data['strategies']={'test3':settings('test3',{'qualityEnabled':False,'trendEnabled':False,'warmupBars':0,'rsiPeriod':1,'rsiExitPeriod':1,'atrPeriod':1,'stopAtr':1,'breakEvenR':1,'trailingAtr':1})}
  def evaluate(self,id,c,i,active=None):
   return dict(atr=1,entries={1:i==2,-1:False},exits={1:False,-1:False},levels={1:None,-1:None},session={},noise=None)
  with patch.object(Features,'evaluate',evaluate):out=replay(data)['bots']['test3']
  self.assertEqual([e['kind'] for e in out['events']],['entry','stop'])
  self.assertEqual(out['events'][1]['t'],data['bars'][4]['t'],'new trailing stop cannot hit an earlier wick in the same bar')
  self.assertEqual(out['events'][1]['price'],100,'gap through 101 fills at open 100')
  self.assertEqual(out['trades'][0]['stop'],101)

if __name__=='__main__':unittest.main()
