import copy
import unittest
import elder_strategy as strategy
from vendor import quant_elder as reference
from replay import replay
from test_nine_bots import elder_data, END


def custom_data(config, side=1):
    data=elder_data(side)
    for key, tf in [('fourHour','trendTf'),('hourly','pullbackTf'),('bars','entryTf')]:
        rows=data['bars'] if key=='bars' else data['contexts'][key]
        seconds=strategy.TIMEFRAMES[config[tf]]
        end=END//seconds*seconds
        for i, bar in enumerate(rows):
            bar['t']=end-(len(rows)-i)*seconds
    data.update(elder=config,seconds=strategy.TIMEFRAMES[config['entryTf']],horizon='swing')
    data['now']=END+min(data['seconds']/2,480)
    data['live']['time']=data['now']
    return data


class ElderConfiguration(unittest.TestCase):
    def test_default_adapter_matches_unchanged_vendor(self):
        for side in (1,-1):
            data=elder_data(side)
            args=(data['contexts']['fourHour'],data['contexts']['hourly'],data['bars'],data['now'])
            actual,expected=strategy.screens(*args),reference.screens(*args)
            self.assertEqual(actual,expected)
            for direction in (1,-1):
                self.assertEqual(strategy.stop_price(actual,.01,direction),reference.stop_price(expected,.01,direction))
                self.assertEqual(strategy.boundary(actual['high'],.01,direction),reference.boundary(actual['high'],.01,direction))
                self.assertEqual(strategy.exit_signal(args[0],END-86400,data['now'],direction),reference.exit_signal(args[0],END-86400,data['now'],direction))
            self.assertEqual(replay(data),replay(dict(data,elder=dict(strategy.DEFAULTS))))

    def test_day_and_weekly_screens_work_on_custom_entry_timeframes(self):
        for tfs in [('D','240','60'),('W','D','240'),('60','15','5')]:
            config=dict(strategy.DEFAULTS,trendTf=tfs[0],pullbackTf=tfs[1],entryTf=tfs[2])
            for side in (1,-1):
                data=custom_data(config,side);before=copy.deepcopy(data)
                bot=replay(data)['bots']['test10']
                self.assertIsNotNone(bot['active'],(tfs,side,bot['status']))
                self.assertEqual(bot['active']['side'],side)
                self.assertTrue(all(s['state']=='ready' for s in bot['screens']))
                self.assertIn(strategy.label(tfs[0]),bot['rule'])
                self.assertEqual(data,before)

    def test_periods_use_actual_values_and_stop_lookback_changes_anchor(self):
        data=elder_data();mid=data['contexts']['hourly']
        for i,b in enumerate(mid[-8:]):
            c=100+(i%3)*.12
            b.update(o=c,c=c,h=c+(i+1)*.1,l=c-(i+1)*.1)
        mid[-10]['l']=90
        args=(data['contexts']['fourHour'],mid,data['bars'],data['now'])
        baseline=strategy.screens(*args)
        cfg=dict(strategy.DEFAULTS,macdFast=6,macdSlow=19,macdSignal=4,forcePeriod=7,atrPeriod=3,stopLookback=3)
        changed=strategy.screens(*args,cfg)
        self.assertNotAlmostEqual(baseline['macd_slope'],changed['macd_slope'])
        self.assertNotAlmostEqual(baseline['force2'],changed['force2'])
        self.assertNotAlmostEqual(baseline['atr1h'],changed['atr1h'])
        self.assertEqual(changed['anchor']['1'],min(b['l'] for b in mid[-3:]))
        clean=elder_data();clean['contexts']['hourly'][-10]['l']=90
        args=(clean['contexts']['fourHour'],clean['contexts']['hourly'],clean['bars'],clean['now'])
        auto=strategy.screens(*args)
        limited=strategy.screens(*args,dict(strategy.DEFAULTS,stopLookback=3))
        self.assertEqual(auto['anchor']['1'],90)
        self.assertGreater(limited['anchor']['1'],90)

    def test_entry_offset_changes_real_entry_decision(self):
        data=elder_data()
        self.assertIsNotNone(replay(data)['bots']['test10']['active'])
        blocked=replay(dict(data,elder=dict(strategy.DEFAULTS,entryTicks=30)))['bots']['test10']
        self.assertIsNone(blocked['active'])
        self.assertEqual(blocked['screens'][2]['state'],'waiting')

    def test_stop_modes_multiplier_and_tick_buffer_are_exact_both_sides(self):
        e=dict(anchor={'1':90,'-1':110},atr1h=2)
        for side in (1,-1):
            for mode,expected in [('structure_atr',100-side*12),('structure',100-side*10),('atr',100-side*2)]:
                c=dict(strategy.DEFAULTS,stopMode=mode)
                self.assertEqual(strategy.stop_price(e,.25,side,c,100),expected)
                c['stopTicks']=2
                self.assertEqual(strategy.stop_price(e,.25,side,c,100),expected-side*.5)
            c=dict(strategy.DEFAULTS,atrMultiplier=2)
            self.assertEqual(strategy.stop_price(e,.25,side,c,100),100-side*14)
        self.assertEqual(strategy.boundary(100.01,.01,1,dict(strategy.DEFAULTS,entryTicks=3)),100.04)
        self.assertEqual(strategy.boundary(100.01,.01,-1,dict(strategy.DEFAULTS,entryTicks=3)),99.98)

    def test_custom_context_is_causal_and_future_bars_do_not_change_signals(self):
        cfg=dict(strategy.DEFAULTS,trendTf='W',pullbackTf='D',entryTf='240',macdFast=5,macdSlow=13,macdSignal=4)
        data=custom_data(cfg);baseline=replay(data)
        for key,tf in [('fourHour','trendTf'),('hourly','pullbackTf')]:
            seconds=strategy.TIMEFRAMES[cfg[tf]]
            data['contexts'][key].append(dict(t=END,o=500,c=500,h=600,l=400,v=999,isComplete=False))
        self.assertEqual(baseline,replay(data))
        partial=dict(cfg,stopMode='structure',atrMultiplier=0)
        self.assertEqual(strategy.settings(partial),partial)
        for change in [dict(macdFast=26),dict(trendTf='60'),dict(forcePeriod=1.5),dict(atrMultiplier=0),dict(stopMode='other')]:
            with self.assertRaises(ValueError):strategy.settings(dict(strategy.DEFAULTS,**change))

    def test_excessive_stop_does_not_crash_other_bot_calculations(self):
        data=elder_data();data['elder']=dict(strategy.DEFAULTS,atrMultiplier=10)
        for bar in data['contexts']['hourly']:
            bar.update(h=200,l=.01)
        result=replay(data)
        bot=result['bots']['test10']
        self.assertIsNone(bot['active'])
        self.assertIn('стоп недопустим',bot['screens'][2]['detail'])
        self.assertEqual(bot['screens'][2]['state'],'waiting')
        self.assertEqual(len(result['bots']),9)


if __name__=='__main__':unittest.main()
