"""Configurable versions of the eight closed-bar strategies; reference vendor stays unchanged."""
from collections import defaultdict
from decimal import Decimal, ROUND_FLOOR, ROUND_CEILING
from pathlib import Path
from statistics import mean, pstdev
from datetime import datetime
import json, math
from vendor import quant_strategies as reference, quant_momentum as momentum
from vendor.entry_indicators import _rma
SCHEMA=json.loads((Path(__file__).resolve().parents[2]/'src/lib/chart/strategy-config.json').read_text(encoding='utf-8'))
FAMILIES=dict(zip(['test'+str(i) for i in range(2,10)],reference.PRIORITY[:8]))

def fields(id):return SCHEMA['bots'][id]['fields']+SCHEMA['common']
def defaults(id):return dict({f['key']:f['default'] for f in fields(id)},**SCHEMA['bots'][id]['overrides'])
def settings(id,value=None):
 if id not in FAMILIES:raise ValueError('Неизвестная стратегия')
 c=dict(defaults(id),**(value or {}));allowed={f['key'] for f in fields(id)}
 if set(c)!=allowed:raise ValueError('Неизвестный параметр стратегии')
 for f in fields(id):
  v=c[f['key']]
  if (f['type']=='boolean' and type(v) is not bool or f['type']=='select' and v not in [o['value'] for o in f['options']] or
      f['type']=='number' and (type(v) not in (int,float) or not math.isfinite(v) or not f['min']<=v<=f['max'] or f['step']==1 and int(v)!=v)):
   raise ValueError('Некорректный параметр '+f['key'])
 if not c['allowLong'] and not c['allowShort']:raise ValueError('Выберите направление')
 if c['stopMode']!='structure' and c['stopAtr']<=0:raise ValueError('Множитель ATR должен быть положительным')
 if id=='test9' and c['momentumExitAtr']>=c['momentumEntryAtr']:raise ValueError('Порог выхода должен быть меньше входа')
 if id=='test8' and c['signalMinutes']<=c['sessionExitMinutes']+c['minMinutesLeft']:raise ValueError('Сигнал слишком поздний')
 return c

def minimum(id,c):
 values=[c['warmupBars']+1,c['atrPeriod']+2,c['trendPeriod'] if c['trendEnabled'] else 1]
 if c['stopMode']!='atr':values.append(c['stopLookback'])
 for key in ['rsiPeriod','rsiExitPeriod','bbPeriod','extremeEntryPeriod','extremeExitPeriod','momentumPeriod']:
  if key in c:values.append(c[key]+2)
 if c['qualityEnabled']:
  for key in ['volumePeriod','willrPeriod','priorExtremePeriod','noiseMoveBars']:
   if key in c:values.append(c[key]+2)
  if 'widthPeriod' in c:values.append(c['widthPeriod']+c['widthBbPeriod']-1)
 return max(values)

class Features:
 def __init__(self,rows,seconds,data):
  self.rows,self.seconds,self.data=rows,seconds,data;self.close=[b['c'] for b in rows];self.cache={};self.sessions=defaultdict(list);self.slots=defaultdict(dict);self.starts=[];self.days=[]
  current=None;start=0
  for i,b in enumerate(rows):
   local=datetime.fromtimestamp(b['t'],reference.MSK);day=local.date()
   if day!=current:current=day;start=i
   self.starts.append(start);self.days.append(day);self.sessions[day].append(i);self.slots[day][local.time()]=i
 def atr(self,p):
  key=('atr',p)
  if key not in self.cache:self.cache[key]=_rma([None]+[max(b['h']-b['l'],abs(b['h']-a['c']),abs(b['l']-a['c'])) for a,b in zip(self.rows,self.rows[1:])],p)
  return self.cache[key]
 def rsi(self,p):
  key=('rsi',p)
  if key not in self.cache:
   gain=_rma([None]+[max(b-a,0) for a,b in zip(self.close,self.close[1:])],p);loss=_rma([None]+[max(a-b,0) for a,b in zip(self.close,self.close[1:])],p)
   self.cache[key]=[None if a is None or b is None else 0 if a==b==0 else 100 if b==0 else 100-100/(1+a/b) for a,b in zip(gain,loss)]
  return self.cache[key]
 def width(self,p):
  key=('width',p)
  if key not in self.cache:
   averages,deviations=self.stats(p);self.cache[key]=[None if a is None else 4*d/a for a,d in zip(averages,deviations)]
  return self.cache[key]
 def stats(self,p):
  if p==1:return self.close,[0]*len(self.close)
  key=('stats',p)
  if key not in self.cache:
   averages=[None]*len(self.close);deviations=[None]*len(self.close);average=m2=0
   for i,value in enumerate(self.close):
    if i<p:
     delta=value-average;average+=delta/(i+1);m2+=delta*(value-average)
    else:
     old=self.close[i-p];removed=(p*average-old)/(p-1);m2-=(old-average)*(old-removed);average=removed
     delta=value-average;average+=delta/p;m2+=delta*(value-average)
    if i>=p-1:
     # Periodic rebasing bounds roundoff on long, high-price histories.
     if i%2048==0:
      part=self.close[i-p+1:i+1];average=mean(part);m2=p*pstdev(part)**2
     averages[i]=average;deviations[i]=math.sqrt(max(0,m2)/p)
   self.cache[key]=averages,deviations
  return self.cache[key]
 def quality(self,id,c,i,side,atr):
  if not c['qualityEnabled']:return True
  rows,close=self.rows,self.close;price=close[i]
  if id=='test2':return side*(price-close[i-c['noiseMoveBars']])/atr>=c['noiseMinMoveAtr']
  if id=='test3':
   average=mean(b['v'] for b in rows[i-c['volumePeriod']:i]);return average>0 and rows[i]['v']/average<=c['maxRelativeVolume']
  if id=='test4':return 100*atr/price>=c['minAtrPercent']
  if id in ('test5','test6'):
   widths=self.width(c['widthBbPeriod'])[i-c['widthPeriod']+1:i+1]
   if any(v is None for v in widths) or mean(widths)<=0 or widths[-1]/mean(widths)<c['minWidthRatio']:return False
   if id=='test5':
    part=rows[i-c['willrPeriod']+1:i+1];hi=max(b['h'] for b in part);lo=min(b['l'] for b in part)
    return hi>lo and -50+side*(-100*(hi-price)/(hi-lo)+50)>=c['minWillr']
   part=rows[i-c['priorExtremePeriod']:i];edge=max(b['h'] for b in part) if side==1 else min(b['l'] for b in part)
   return side*(price-edge)/atr>=c['minPriorExtremeAtr']
  return True
 def noise(self,c,i):
  day=self.days[i];prior=[d for d in sorted(self.sessions) if d<day][-c['noiseDays']:];clock=datetime.fromtimestamp(self.rows[i]['t'],reference.MSK).time();moves=[]
  for d in prior:
   j=self.slots[d].get(clock)
   if j is not None:moves.append(abs(self.rows[j]['c']/self.rows[self.sessions[d][0]]['o']-1))
  today=self.rows[self.starts[i]:i+1];volume=sum(b['v'] for b in today)
  if len(moves)!=c['noiseDays'] or volume<=0:return None
  opening=today[0]['o'];prev=self.rows[self.starts[i]-1]['c'];sigma=mean(moves)*c['noiseMultiplier'];vwap=sum((b['h']+b['l']+b['c'])/3*b['v'] for b in today)/volume
  return max(opening,prev)*(1+sigma),min(opening,prev)*(1-sigma),vwap
 def session(self,c,i):
  day=self.days[i];today=self.rows[self.starts[i]:i+1];last=today[-1]
  windows=momentum.session_windows(self.data.get('session_days',{}).get(day.isoformat(),{}),day,reference.timestamp,reference.MSK)
  window=next(((s,e) for s,e in windows if s<=last['t']<last['end']<=e),None)
  if not window:return {}
  start,end=window;first=math.ceil(start/900)*900;openingBars=c.get('openingBars',2);bars={b['t']:b for b in today if b['end']-b['t']==900};opening=[bars.get(first+k*900) for k in range(openingBars)]
  cap=datetime.fromtimestamp(last['t'],reference.MSK).replace(hour=23,minute=35,second=0,microsecond=0).timestamp();exitAt=min(end-c['sessionExitMinutes']*60,cap)
  f=dict(exitAt=exitAt,left=(exitAt-last['end'])/60,signalAt=(int(end)-c.get('signalMinutes',30)*60)//900*900)
  if opening[0] is not None:f['move']=last['c']-opening[0]['o']
  if not all(opening) or last['t']<first+openingBars*900 or last['t']-900 not in bars:return f
  clock=datetime.fromtimestamp(last['t'],reference.MSK).time();volumes=[];n=c.get('volumeDays',10)
  for d in [d for d in sorted(self.sessions) if d<day][-max(20,n*2):][::-1]:
   j=self.slots[d].get(clock)
   if j is not None and self.rows[j]['end']-self.rows[j]['t']==900:volumes.append(self.rows[j]['v'])
   if len(volumes)==n:break
  f.update(hi=max(b['h'] for b in opening),lo=min(b['l'] for b in opening),previous=bars[last['t']-900]['c'],rvol=last['v']/mean(volumes) if len(volumes)==n and mean(volumes)>0 else None)
  return f
 def evaluate(self,id,c,i,active=None):
  close=self.close;bar=self.rows[i];atr=self.atr(c['atrPeriod'])[i]
  if not atr or atr<=0:return None
  f={'atr':atr};entries={};exits={};levels={};deadline=None
  noise=self.noise(c,i) if id=='test2' else None
  session=self.session(c,i) if id in ('test7','test8') else {}
  for side in (1,-1):
   enter=leave=False;level=None
   if id=='test2' and noise:
    edge=max(noise[0],noise[2]) if side==1 else min(noise[1],noise[2]);edge=edge if c['noiseUseVwap'] else noise[0 if side==1 else 1]
    level=noise[2] if c['noiseExit']=='vwap' else edge;enter=side*(bar['c']-edge)>0;leave=side*(bar['c']-level)<0
   elif id=='test3':
    rsi=self.rsi(c['rsiPeriod']);value=rsi[i] if side==1 else 100-rsi[i];previous=rsi[i-1] if side==1 else 100-rsi[i-1]
    enter=value<c['rsiThreshold'] and (c['rsiEntry']=='below' or previous>=c['rsiThreshold']);level=self.stats(c['rsiExitPeriod'])[0][i];leave=side*(bar['c']-level)>0
   elif id=='test4':
    p=c['bbPeriod'];averages,deviations=self.stats(p);mid=averages[i];sd=deviations[i];old=averages[i-1]-side*c['bbDeviation']*deviations[i-1];edge=mid-side*c['bbDeviation']*sd
    enter=side*(bar['c']-edge)<=0 if c['bbEntry']=='outside' else side*(close[i-1]-old)<=0<side*(bar['c']-edge)
    level=mid if c['bbExit']=='middle' else mid+side*c['bbDeviation']*sd;leave=side*(bar['c']-level)>0
   elif id=='test5':
    enter=side*bar['c']==min(side*v for v in close[i-c['extremeEntryPeriod']+1:i+1]);level=max(close[i-c['extremeExitPeriod']+1:i+1]) if side==1 else min(close[i-c['extremeExitPeriod']+1:i+1]);leave=side*bar['c']==side*level
   elif id=='test6':
    ibs=(bar['c']-bar['l'])/(bar['h']-bar['l']) if bar['h']>bar['l'] else .5;enter=(ibs if side==1 else 1-ibs)<c['ibsThreshold'];leave=bool(active and bar['end']>=active['at']+c['ibsHoldBars']*self.seconds)
   elif id=='test7' and 'hi' in session and session.get('rvol') is not None:
    edge=session['hi']+c['orbTicks']*self.data['tick'] if side==1 else session['lo']-c['orbTicks']*self.data['tick'];enter=side*(bar['c']-edge)>0 and (c['orbEntry']=='beyond' or side*(session['previous']-edge)<=0) and session['rvol']>=c['minRvol'] and session['left']>c['minMinutesLeft']
    level=active.get('exitLevel') if active else edge;leave=bool(c['orbExitReturn'] and level is not None and side*(bar['c']-level)<=0)
    if not c['orbExitReturn']:level=None
   elif id=='test8' and 'move' in session:
    enter=bar['end']==session['signalAt'] and side*session['move']>c['minSessionMoveAtr']*atr and session['left']>c['minMinutesLeft']
   elif id=='test9':
    p=c['momentumPeriod'];value=side*(bar['c']-close[i-p])/atr;previousAtr=self.atr(c['atrPeriod'])[i-1];previous=side*(close[i-1]-close[i-1-p])/previousAtr if previousAtr else None
    enter=value>=c['momentumEntryAtr'] and (not c['momentumCross'] or previous is not None and previous<c['momentumEntryAtr']);leave=value<=c['momentumExitAtr'];level=close[i-p]+side*c['momentumExitAtr']*atr
   if id=='test7' and active:
    level=active.get('exitLevel') if c['orbExitReturn'] else None;leave=bool(level is not None and side*(bar['c']-level)<=0)
   if c['trendEnabled']:enter=enter and side*(bar['c']-self.stats(c['trendPeriod'])[0][i])>0
   entries[side]=bool(enter and c['allowLong' if side==1 else 'allowShort'] and self.quality(id,c,i,side,atr));exits[side]=bool(leave);levels[side]=level
  f.update(entries=entries,exits=exits,levels=levels,session=session,noise=noise)
  return f

def stop_price(rows,i,entry,side,tick,c,atr):
 part=rows[max(0,i-c['stopLookback']+1):i+1];base=entry if c['stopMode']=='atr' else min(b['l'] for b in part) if side==1 else max(b['h'] for b in part)
 distance=0 if c['stopMode']=='structure' else c['stopAtr']*atr
 raw=Decimal(str(base))-side*(Decimal(str(distance))+Decimal(str(tick))*c['stopTicks']);step=Decimal(str(tick));stop=float((raw/step).to_integral_value(rounding=ROUND_FLOOR if side==1 else ROUND_CEILING)*step)
 if stop<=0 or side*(entry-stop)<=0:raise ValueError('Недопустимый стоп')
 return stop

def rule(id,c):
 return {'test2':'Возврат за '+('VWAP' if c.get('noiseExit')=='vwap' else 'границу Noise Area / VWAP'),'test3':f"Пересечение SMA ({c.get('rsiExitPeriod')})",'test4':'Выход за '+('среднюю' if c.get('bbExit')=='middle' else 'противоположную')+' Bollinger','test5':f"Экстремум {c.get('extremeExitPeriod')} закрытий",'test6':f"Выход через {c.get('ibsHoldBars')} свечей",'test7':'Возврат за границу ORB / конец сессии' if c.get('orbExitReturn') else 'Конец сессии','test8':f"Выход за {c.get('sessionExitMinutes')} минут до конца сессии",'test9':f"Движение за {c.get('momentumPeriod')} свечей ≤ {c.get('momentumExitAtr')} ATR"}[id]

def run(data,rows,result,start,resume,entry,finish,expire,permitted):
 features=Features(rows,data['seconds'],data)
 for id,provided in (data.get('strategies') or {}).items():
  c=settings(id,provided)
  if c==defaults(id):continue
  name=FAMILIES[id];out=result[id];out['rule']=rule(id,c);out['context']='Индивидуальные параметры стратегии';out['dynamicLevel']=None;out['exitKind']='condition';required=minimum(id,c)
  if not permitted(name,data):
   out['status']='Нужен график 1H и горизонт «Свинг»' if id=='test9' else 'Нужен график 15m и горизонт «Интрадей»';continue
  for i in range(max(required-1,start if resume else 0),len(rows)):
   bar=rows[i];a=out['active'];p=features.evaluate(id,c,i,a)
   if not p:continue
   if a:
    side=a['side'];hit=bar['l']<=a['stop'] if side==1 else bar['h']>=a['stop'];deadline=expire(a,bar,data,name);held=a.get('barsHeld',0)+1;a['barsHeld']=held
    if hit or deadline or p['exits'][side] or c['maxHoldingBars'] and held>=c['maxHoldingBars']:
     price=(min(bar['o'],a['stop']) if side==1 else max(bar['o'],a['stop'])) if hit else bar['c'];finish(out,bar,price,'stop' if hit else 'exit',out['rule']);continue
    risk=abs(a['entry']-a.get('initialStop',a['stop']));new=a['stop']
    if c['breakEvenR'] and side*(bar['c']-a['entry'])>=c['breakEvenR']*risk:new=max(new,a['entry']) if side==1 else min(new,a['entry'])
    if c['trailingAtr']:
     trail=bar['c']-side*c['trailingAtr']*p['atr'];new=max(new,trail) if side==1 else min(new,trail)
    step=Decimal(str(data['tick']));new=float((Decimal(str(new))/step).to_integral_value(rounding=ROUND_FLOOR if side==1 else ROUND_CEILING)*step)
    a['stop']=new;continue
   local=datetime.fromtimestamp(bar['end'],reference.MSK)
   if data['moex'] and (local.weekday()>=5 or not (7,6)<=(local.hour,local.minute)<(23,30)):continue
   sides=[side for side in (1,-1) if p['entries'][side]]
   if len(sides)!=1:continue
   side=sides[0]
   try:stop=stop_price(rows,i,bar['c'],side,data['tick'],c,p['atr'])
   except ValueError:continue
   extra=dict(initialStop=stop,barsHeld=0)
   if id=='test6':extra['exitAt']=bar['end']+c['ibsHoldBars']*data['seconds']
   if id in ('test7','test8'):
    if 'exitAt' not in p['session']:continue
    extra['exitAt']=p['session']['exitAt']
    if id=='test7':extra['exitLevel']=p['session']['hi']+c['orbTicks']*data['tick'] if side==1 else p['session']['lo']-c['orbTicks']*data['tick']
   entry(out,bar,side,stop,**extra)
  p=features.evaluate(id,c,len(rows)-1,out['active']) if len(rows)>=required else None
  out['status']=''
  if len(rows)<required:out['status']=f'Нужно минимум {required} закрытых свечей'
  elif id=='test2' and (not p or not p['noise']):out['status']=f"Нужны {c['noiseDays']} прошлых сессий и объём"
  elif id in ('test7','test8') and (not p or 'exitAt' not in p['session']):out['status']='Нужен подтверждённый календарь торгов'
  if out['active'] and p:
   out['dynamicLevel']=p['levels'][out['active']['side']];out['exitKind']='price' if out['dynamicLevel'] is not None else 'time' if out['active'].get('exitAt') else 'condition'
  out['configuration']=c
 return result
