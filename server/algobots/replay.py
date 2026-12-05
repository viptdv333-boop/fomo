"""Nine independent chart bots; no accounts, orders or publications.

Pure terminal-3 engine, provenance in vendor/manifest.json. Historical OHLCV
fills are reconstructions, never broker executions. Dynamic exits stay intact.
"""
from bisect import bisect_right
from collections import defaultdict
from datetime import datetime
import json
import sys
from vendor import quant_strategies as engine, quant_entry_filters as filters
from vendor import quant_momentum as momentum
import elder_strategy as elder
import configured_strategies as configured
from elder_status import explain as explain_elder

IDS=dict(zip(engine.PRIORITY,('test2','test3','test4','test5','test6','test7','test8','test9','test10')))
RULES={
 'noise_area':'Закрытие обратно за границу Noise Area / VWAP',
 'connors_rsi2':'Закрытие за SMA(5) по направлению сделки',
 'bb20_reentry':'Закрытие за средней Bollinger(20)',
 'double_seven':'Новый экстремум закрытий 7 свечей по направлению сделки',
 'ibs_one_bar':'Закрытие следующей свечи',
 'opening_range_breakout':'Закрытие обратно за пробитую границу открытия',
 'intraday_momentum':'Выход за 5 минут до конца торгового окна',
 'time_series_momentum':'48-часовое движение больше не поддерживает направление сделки',
 elder.FAMILY:'Разворот наклона MACD-гистограммы закрытой 4H против позиции',
}
VERSION='terminal-3:4005dfff/'+filters.VERSION+'/nine-bots-v3-strategy-config'


def windows(data,day):
    return momentum.session_windows(data.get('session_days',{}).get(day.isoformat(),{}),day,engine.timestamp,engine.MSK)


def packets(rows,seconds,start=200,data=None):
    """Causal batch inputs for the same evaluator, with no future-bar access."""
    c=[b['c'] for b in rows]
    gain=engine._rma([None]+[max(b-a,0) for a,b in zip(c,c[1:])],2)
    loss=engine._rma([None]+[max(a-b,0) for a,b in zip(c,c[1:])],2)
    atr=engine._rma([None]+[max(b['h']-b['l'],abs(b['h']-p['c']),abs(b['l']-p['c'])) for p,b in zip(rows,rows[1:])],14)
    bars,closes,sessions,widths=[],[],defaultdict(list),[]
    slots=defaultdict(dict)
    for i,b in enumerate(rows):
        bars.append(b);closes.append(b['c'])
        if i>=19:widths.append(4*engine.pstdev(closes[-20:])/engine.mean(closes[-20:]))
        local=datetime.fromtimestamp(b['t'],engine.MSK);day=local.date()
        sessions[day].append(b);slots[day][local.time()]=b
        if i<max(200,start):continue
        yield i,engine.evaluate([],seconds,b['end'],session_windows=windows(data or {},day),
          _prepared=dict(bars=bars,closes=closes,sessions=sessions,gain=gain[i],loss=loss[i],atr=atr[i],
                         previous_atr=atr[i-1],widths=widths,slots=slots))


def permitted_family(name,data):
    if name==elder.FAMILY:
        return data['seconds']==elder.TIMEFRAMES[elder.settings(data.get('elder'))['entryTf']]
    if name in momentum.SESSION_FAMILIES:
        return data['seconds']==900 and data['horizon']=='intraday'
    if name==momentum.SWING_FAMILY:return data['seconds']==3600 and data['horizon']=='swing'
    return True


def finish(out,bar,price,kind,reason,at=None):
    a=out['active']
    out['events'].append(dict(at=bar['end'] if at is None else at,t=bar['t'],side=a['side'],price=price,kind=kind,reason=reason))
    out.setdefault('trades',[]).append(dict(t=a['t'],endT=bar['t'],entry=a['entry'],stop=a['stop'],exit=price,side=a['side'],kind=kind))
    out['active']=None


def expire(active,bar,data,name):
    local=datetime.fromtimestamp(bar['end'],engine.MSK);opened=datetime.fromtimestamp(active['at'],engine.MSK)
    intraday=data['horizon']=='intraday' or name=='noise_area'
    return ((active.get('exitAt') is not None and bar['end']>=active['exitAt']) or
      intraday and local.date()>opened.date() or local.isocalendar()[:2]!=opened.isocalendar()[:2] or
      (local.hour,local.minute)>=(23,35) and (intraday or local.weekday()==4))


def entry(out,bar,side,stop,price=None,at=None,**extra):
    a=dict(at=bar['end'] if at is None else at,t=bar['t'],side=side,entry=bar['c'] if price is None else price,stop=stop,**extra)
    out['active']=a;out['events'].append(dict(a,kind='entry',price=a['entry']))


def elder_replay(data,rows,out,start):
    context=data.get('contexts') or {}
    cfg=elder.settings(data.get('elder'));entry_seconds=elder.TIMEFRAMES[cfg['entryTf']];history=elder.history(cfg)
    raw=lambda bars:[dict(b,isComplete=True,close_time=b['end']) for b in bars]
    slow=raw(elder.closed_bars(context.get('fourHour',[]),elder.TIMEFRAMES[cfg['trendTf']],data['now']))
    hourly=raw(elder.closed_bars(context.get('hourly',[]),elder.TIMEFRAMES[cfg['pullbackTf']],data['now']))
    slow_ends=[b['end'] for b in slow];hour_ends=[b['end'] for b in hourly];cache={}
    def screens(prior,at):
        a,b=bisect_right(slow_ends,prior['end']),bisect_right(hour_ends,prior['end']);key=(a,b)
        if key not in cache:
            cache[key]=elder.screens(slow[max(0,a-history):a],hourly[max(0,b-history):b],raw([prior]),prior['end'],cfg)
        value=cache[key]
        if not value or not 0<=at-prior['end']<entry_seconds:return None
        value=dict(value,high=prior['h'],low=prior['l'],entry_bar_end=prior['end'],valid_until=prior['end']+entry_seconds)
        value['trigger']={str(s):elder.boundary(prior['h'] if s==1 else prior['l'],data['tick'],s,cfg) for s in (1,-1)}
        return value
    out.setdefault('used',[])
    for i in range(max(1,start),len(rows)):
        bar,prior=rows[i],rows[i-1];active=out['active']
        if active:
            s=active['side']
            # A live entry may follow this bar's earlier wick: do not claim an earlier stop.
            stop_hit=(not active.get('live') or active['at']<bar['t']) and (bar['l']<=active['stop'] if s==1 else bar['h']>=active['stop'])
            leave=elder.exit_signal(slow,active['at'],bar['end'],s,cfg)
            if stop_hit or leave or expire(active,bar,data,elder.FAMILY):
                price=(min(bar['o'],active['stop']) if s==1 else max(bar['o'],active['stop'])) if stop_hit else bar['c']
                finish(out,bar,price,'stop' if stop_hit else 'exit',out['rule'])
            continue
        local=datetime.fromtimestamp(bar['t'],engine.MSK)
        if data['moex'] and (local.weekday()>=5 or not (7,6)<=(local.hour,local.minute)<(23,30)):continue
        e=screens(prior,bar['t'])
        if not e:continue
        s=1 if e['macd_slope']>0 else -1;trigger=e['trigger'][str(s)]
        if s*e['macd_slope']<=0 or s*e['force2']>=0 or not (bar['h']>=trigger if s==1 else bar['l']<=trigger):continue
        price=max(bar['o'],trigger) if s==1 else min(bar['o'],trigger)
        try:stop=elder.stop_price(e,data['tick'],s,cfg,price)
        except ValueError:continue
        if s*(price-stop)<=0:continue
        entry(out,bar,s,stop,price,bar['t'],historical=True);out['used'].append([prior['end'],s])
        if bar['l']<=stop if s==1 else bar['h']>=stop:
            finish(out,bar,stop,'stop','OHLCV: порядок пробоя и стопа неизвестен; консервативный исход')
    quote=data.get('live');now=data['now']
    if not rows or not quote or not 0<=now-quote['time']<=30:return
    prior=rows[-1];e=screens(prior,now)
    if out['active']:
        a=out['active'];s=a['side']
        if s*(quote['price']-a['stop'])<=0:finish(out,dict(prior,t=prior['end']),quote['price'],'stop','Свежая котировка за стопом',now)
        elif elder.exit_signal(slow,a['at'],now,s,cfg) or expire(a,dict(prior,end=now),data,elder.FAMILY):
            finish(out,dict(prior,t=prior['end']),quote['price'],'exit',out['rule'],now)
        return
    if not e:return
    local=datetime.fromtimestamp(now,engine.MSK)
    if data['moex'] and (local.weekday()>=5 or not (7,6)<=(local.hour,local.minute)<(23,30)):return
    e['quote_at']=quote['time']
    for s in (1,-1):
        if [prior['end'],s] in out['used'] or (prior['end'],s) in out['used']:continue
        if not elder.permits(e,s,quote['price'],now):continue
        try:stop=elder.stop_price(e,data['tick'],s,cfg,quote['price'])
        except ValueError:continue
        if s*(quote['price']-stop)<=0:continue
        entry(out,dict(prior,t=prior['end']),s,stop,quote['price'],now,live=True)
        out['used'].append([prior['end'],s]);break
    out['used']=out['used'][-300:]


def replay(data):
    cfg=elder.settings(data.get('elder'));data=dict(data,elder=cfg)
    custom={key for key,value in (data.get('strategies') or {}).items() if configured.settings(key,value)!=configured.defaults(key)}
    seconds,now,tick=data['seconds'],data['now'],data['tick'];rows=engine.closed_bars(data['bars'],seconds,now)
    resume=data.get('_resume')
    result=json.loads(json.dumps(resume['bots'])) if resume else {key:dict(events=[],trades=[],active=None,rule=RULES[name]) for name,key in IDS.items()}
    start=data.get('_start',200);packet=None
    for i,packet in packets(rows,seconds,start,data):
        bar=rows[i]
        if not packet:continue
        local=datetime.fromtimestamp(bar['end'],engine.MSK)
        for name,key in IDS.items():
            if key in custom or name==elder.FAMILY or not permitted_family(name,data):continue
            out=result[key];a=out['active']
            if a:
                s=a['side'];stop_hit=bar['l']<=a['stop'] if s==1 else bar['h']>=a['stop']
                leave=momentum.orb_lost(s,bar['c'],a.get('exitLevel')) if name=='opening_range_breakout' else packet['decisions'][(name,s)]['exit']
                deadline=expire(a,bar,data,name)
                if stop_hit or deadline or leave:
                    price=(min(bar['o'],a['stop']) if s==1 else max(bar['o'],a['stop'])) if stop_hit else bar['c']
                    finish(out,bar,price,'stop' if stop_hit else 'exit','Срок удержания' if deadline else RULES[name])
                continue
            if data['moex'] and (local.weekday()>=5 or not (7,6)<=(local.hour,local.minute)<(23,30)):continue
            sides=[s for s in (1,-1) if packet['decisions'][(name,s)]['enter']]
            if len(sides)!=1 or not filters.allowed(name,sides[0],packet):continue
            s=sides[0]
            try:stop=engine.stop_price(bar['c'],packet['atr'],tick,s)
            except ValueError:continue
            extra={}
            if name in momentum.SESSION_FAMILIES:
                if packet['facts'].get('session_exit_at') is None:continue
                extra['exitAt']=packet['facts']['session_exit_at']
                if name=='opening_range_breakout':extra['exitLevel']=packet['facts']['orb_high' if s==1 else 'orb_low']
            entry(out,bar,s,stop,**extra)
    if rows and packet is None:packet=next((p for _,p in packets(rows,seconds,len(rows)-1,data)),None)
    result[IDS[elder.FAMILY]]['rule']=f"Разворот наклона MACD ({cfg['macdFast']},{cfg['macdSlow']},{cfg['macdSignal']}) закрытой {elder.label(cfg['trendTf'])} против позиции"
    if permitted_family(elder.FAMILY,data):elder_replay(data,rows,result[IDS[elder.FAMILY]],start if resume else 1)
    for name,key in IDS.items():
        if key in custom:continue
        out=result[key];visible_from=rows[max(0,len(rows)-300)]['t'] if rows else 0
        out['events']=[e for e in out['events'] if e['t']>=visible_from]
        out['trades']=[t for t in out.get('trades',[]) if t['endT']>=visible_from][-30:]
        out['status']=''
        if not permitted_family(name,data):out['status']=f"Нужны свечи экрана входа {elder.label(cfg['entryTf'])}" if name==elder.FAMILY else 'Нужен график 1H и горизонт «Свинг»' if name==momentum.SWING_FAMILY else 'Нужен график 15m и горизонт «Интрадей»'
        elif name==elder.FAMILY:
            context=data.get('contexts') or {}
            if not context.get('fourHour') or not context.get('hourly'):out['status']=f"Ожидаются старшие экраны {elder.label(cfg['trendTf'])} и {elder.label(cfg['pullbackTf'])}"
            out['context']=f"{elder.label(cfg['trendTf'])} MACD ({cfg['macdFast']},{cfg['macdSlow']},{cfg['macdSignal']}) → {elder.label(cfg['pullbackTf'])} Force Index ({cfg['forcePeriod']}) → {elder.label(cfg['entryTf'])} пробой + {cfg['entryTicks']} тиков"
            out['screens']=explain_elder(data)
            if not out['status'] and all(screen['state']=='unavailable' for screen in out['screens']):
                out['status']=f"Экраны не готовы: нужна история {elder.label(cfg['trendTf'])}/{elder.label(cfg['pullbackTf'])} и свежая закрытая {elder.label(cfg['entryTf'])} свеча"
        elif not packet:out['status']='Нужно минимум 201 закрытая свеча'
        elif name=='noise_area' and not packet['noise_ready']:out['status']='Noise Area: нужны 14 прошлых сессий с этим временем свечи и объём'
        elif name in momentum.SESSION_FAMILIES and not packet['facts'].get('session_exit_at'):out['status']='Нужен подтверждённый календарь торгов этого инструмента'
        out['dynamicLevel']=None;out['exitKind']='time' if name in ('ibs_one_bar','intraday_momentum') else 'condition'
        if packet and out['active']:
            s=out['active']['side'];f=packet['facts']
            out['dynamicLevel']=((max(f['noise_upper'],f['vwap']) if s==1 else min(f['noise_lower'],f['vwap'])) if name=='noise_area' and packet['noise_ready'] else
              f['sma5'] if name=='connors_rsi2' else f['bb_mid'] if name=='bb20_reentry' else
              f['max7'] if name=='double_seven' and s==1 else f['min7'] if name=='double_seven' else
              out['active'].get('exitLevel') if name=='opening_range_breakout' else rows[-49]['c'] if name==momentum.SWING_FAMILY and len(rows)>=49 else None)
            if name=='ibs_one_bar':out['active']['exitAt']=out['active']['at']+seconds
            if out['dynamicLevel'] is not None:out['exitKind']='price'
    configured.run(data,rows,result,start,resume,entry,finish,expire,permitted_family)
    for out in result.values():
        visible_from=rows[max(0,len(rows)-300)]['t'] if rows else 0
        out['events']=[e for e in out['events'] if e['t']>=visible_from]
        out['trades']=[t for t in out.get('trades',[]) if t['endT']>=visible_from][-30:]
    quote_at=data.get('live',{}).get('time',0)
    evaluated=max(rows[-1]['end'] if rows else 0,quote_at if 0<=now-quote_at<=30 else 0)
    return dict(bots=result,evaluatedAt=evaluated,version=VERSION,window=300)


if __name__=='__main__':print(json.dumps(replay(json.load(sys.stdin)),ensure_ascii=False,allow_nan=False))
