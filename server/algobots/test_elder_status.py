import copy
import unittest
from elder_status import explain
from test_nine_bots import elder_data
from replay import replay


class ElderStatus(unittest.TestCase):
    def test_ready_both_sides_uses_actual_strategy_evidence(self):
        for side in (1, -1):
            data = elder_data(side)
            before = copy.deepcopy(data)
            result = replay(data)['bots']['test10']
            self.assertIsNotNone(result['active'])
            self.assertEqual([s['state'] for s in result['screens']], ['ready'] * 3)
            self.assertIn('лонг' if side == 1 else 'шорт', result['screens'][0]['detail'])
            self.assertEqual(data, before)

    def test_no_quote_and_no_pullback_explain_waiting_without_an_entry(self):
        data = elder_data()
        data.pop('live')
        rows = explain(data)
        self.assertEqual(rows[2]['state'], 'waiting')
        self.assertIn('котировки', rows[2]['detail'])
        data = elder_data()
        for i, b in enumerate(data['contexts']['hourly']):
            b.update(c=100+i*.01, o=100+i*.01, h=101+i*.01, l=99+i*.01)
        self.assertEqual(explain(data)[1]['state'], 'waiting')
        self.assertIsNone(replay(data)['bots']['test10']['active'])

    def test_missing_history_and_stale_quote_are_explicit(self):
        data = elder_data()
        data['contexts']['fourHour'] = data['contexts']['fourHour'][-20:]
        bot = replay(data)['bots']['test10']
        self.assertIn('Экраны не готовы', bot['status'])
        self.assertIn('20; нужно от 35', bot['screens'][0]['detail'])
        self.assertTrue(all(s['state'] == 'unavailable' for s in bot['screens']))
        data = elder_data()
        data['live']['time'] -= 31
        self.assertEqual(explain(data)[2]['state'], 'waiting')


if __name__ == '__main__':
    unittest.main()
