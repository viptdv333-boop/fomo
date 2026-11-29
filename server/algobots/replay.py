"""Read-only chart adapter. No broker, credentials, accounts or order imports.

Vendored engine: terminal-3 7f488e63. Only the timeframe whitelist is widened
for chart indicators; formulae, filters and stop rounding remain identical.
Each family is monitored independently (not portfolio priority arbitration).
"""
import json
import sys
from collections import defaultdict
from datetime import datetime
from vendor import quant_strategies as engine
from vendor import quant_entry_filters as filters

IDS = dict(zip(engine.PRIORITY, ('test2', 'test3', 'test4', 'test5', 'test6')))
RULES = {
    'noise_area': 'Закрытие обратно за границу Noise Area / VWAP',
    'connors_rsi2': 'Закрытие за SMA(5) по направлению сделки',
    'bb20_reentry': 'Закрытие за средней Bollinger(20)',
    'double_seven': 'Новый экстремум закрытий 7 свечей по направлению сделки',
    'ibs_one_bar': 'Закрытие следующей свечи',
}


def packets(rows, seconds, start=200):
    """Causal batch inputs for the same evaluate(); no repeated history scans."""
    c = [b['c'] for b in rows]
    gain = engine._rma([None]+[max(b-a, 0) for a,b in zip(c,c[1:])], 2)
    loss = engine._rma([None]+[max(a-b, 0) for a,b in zip(c,c[1:])], 2)
    atr = engine._rma([None]+[max(b['h']-b['l'],abs(b['h']-p['c']),abs(b['l']-p['c'])) for p,b in zip(rows,rows[1:])],14)
    bars, closes, sessions, widths = [], [], defaultdict(list), []
    slots = defaultdict(dict)
    for i, b in enumerate(rows):
        bars.append(b);closes.append(b['c'])
        if i>=19:
            widths.append(4*engine.pstdev(closes[-20:])/engine.mean(closes[-20:]))
        local=datetime.fromtimestamp(b['t'],engine.MSK);day=local.date()
        sessions[day].append(b);slots[day][local.time()]=b
        if i < max(200,start):
            continue
        yield i, engine.evaluate([],seconds,b['end'],_prepared=dict(bars=bars,closes=closes,
            sessions=sessions,gain=gain[i],loss=loss[i],atr=atr[i],widths=widths,
            slots=slots))


def replay(data):
    seconds, now, tick = data['seconds'], data['now'], data['tick']
    rows = engine.closed_bars(data['bars'], seconds, now)
    resume = data.get('_resume')
    result = json.loads(json.dumps(resume['bots'])) if resume else {key: dict(events=[], active=None, rule=RULES[name]) for name, key in IDS.items()}
    # Replay every closed bar. A moving start would fabricate new entries when
    # an earlier still-open signal falls outside the visible window.
    packet = None
    for i, packet in packets(rows, seconds, data.get('_start',200)):
        bar = rows[i]
        if not packet:
            continue
        local = datetime.fromtimestamp(bar['end'], engine.MSK)
        for name, key in IDS.items():
            out = result[key]
            active = out['active']
            if active:
                side = active['side']
                stop_hit = bar['l'] <= active['stop'] if side == 1 else bar['h'] >= active['stop']
                opened = datetime.fromtimestamp(active['at'], engine.MSK)
                intraday = data['horizon'] == 'intraday' or name == 'noise_area'
                deadline = ((intraday and local.date() > opened.date()) or
                            (local.isocalendar()[:2] != opened.isocalendar()[:2]) or
                            (local.hour, local.minute) >= (23, 35) and (intraday or local.weekday() == 4))
                if stop_hit or deadline or packet['decisions'][(name, side)]['exit']:
                    # A gap through the stop cannot be filled at the stop price.
                    price = (min(bar['o'], active['stop']) if side == 1 else max(bar['o'], active['stop'])) if stop_hit else bar['c']
                    out['events'].append(dict(at=bar['end'], t=bar['t'], side=side, price=price,
                        kind='stop' if stop_hit else 'exit', reason='Срок удержания' if deadline else RULES[name]))
                    out['active'] = None
                # Never exit and open on the same close.
                continue
            if data['moex'] and (local.weekday() >= 5 or not (7, 6) <= (local.hour, local.minute) < (23, 30)):
                continue
            sides = [side for side in (1, -1) if packet['decisions'][(name, side)]['enter']]
            if len(sides) != 1 or not filters.allowed(name, sides[0], packet):
                continue
            side = sides[0]
            try:
                stop = engine.stop_price(bar['c'], packet['atr'], tick, side)
            except ValueError:
                continue
            active = dict(at=bar['end'], t=bar['t'], side=side, entry=bar['c'], stop=stop)
            out['active'] = active
            out['events'].append(dict(active, kind='entry', price=bar['c']))
    for name, key in IDS.items():
        out = result[key]
        visible_from = rows[max(0, len(rows)-300)]['t'] if rows else 0
        out['events'] = [e for e in out['events'] if e['t'] >= visible_from]
        out['status'] = ('Нужно минимум 201 закрытая свеча' if not packet else
                         'Noise Area: нужны 14 прошлых сессий с этим временем свечи и объём' if name == 'noise_area' and not packet['noise_ready'] else '')
        out['dynamicLevel'] = None
        if packet and out['active']:
            side = out['active']['side']; facts = packet['facts']
            out['dynamicLevel'] = (max(facts['noise_upper'], facts['vwap']) if side == 1 else min(facts['noise_lower'], facts['vwap'])) if name == 'noise_area' and packet['noise_ready'] else (
                facts['sma5'] if name == 'connors_rsi2' else facts['bb_mid'] if name == 'bb20_reentry' else
                facts['max7'] if name == 'double_seven' and side == 1 else facts['min7'] if name == 'double_seven' else None)
    return dict(bots=result, evaluatedAt=rows[-1]['end'] if rows else None,
                version='terminal-3:7f488e63/'+filters.VERSION, window=300)


if __name__ == '__main__':
    print(json.dumps(replay(json.load(sys.stdin)), ensure_ascii=False, allow_nan=False))
