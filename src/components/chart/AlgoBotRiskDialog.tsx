'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import ModalPortal from './ModalPortal';
import {DEFAULT_RISK,RISK_FIELDS,riskProfileError,sizeRisk,type RiskProfile,type RiskIntent,type RiskInstrument} from '@/lib/chart/algobot-risk';
import type {BotStatus} from '@/lib/chart/algobot-status';

const field='min-h-9 w-full rounded-lg border border-[var(--tv3-hair)] bg-[var(--tv3-card)] px-2 text-sm text-[var(--tv3-text)] focus:outline-none focus:ring-2 focus:ring-[var(--tv3-accent)]';
export default function AlgoBotRiskDialog({user,rows,onClose}:{user:string;rows:BotStatus[];onClose:()=>void}){
  const [profile,setProfile]=useState<RiskProfile>({...DEFAULT_RISK}),[loaded,setLoaded]=useState(false),[saving,setSaving]=useState(false),[message,setMessage]=useState('');
  const [selected,setSelected]=useState(rows.find(r=>r.bot?.active)?.uid||'manual');
  const [manual,setManual]=useState<RiskIntent>({entry:0,stop:0,side:1,riskScalePercent:100});
  const [instrument,setInstrument]=useState<RiskInstrument>({model:'linear',currency:'RUB',pointValue:0,quantityStep:1,minQuantity:1,tick:.01,marginPerUnit:0});
  const panel=useRef<HTMLDivElement>(null),cancelSave=useRef<AbortController|null>(null);
  const focusPanel=useCallback((node:HTMLDivElement|null)=>{panel.current=node;node?.focus();},[]);
  useEffect(()=>{
    const cancel=new AbortController(),previous=document.activeElement as HTMLElement|null;
    panel.current?.focus();
    void fetch('/api/algobots/risk?owner='+encodeURIComponent(user),{cache:'no-store',signal:cancel.signal}).then(async r=>{
      const value=await r.json();if(!r.ok)throw new Error(value.error||'Не удалось загрузить профиль');
      if(value.uid!==user||riskProfileError(value.profile))throw new Error('Аккаунт или профиль изменился');
      if(cancel.signal.aborted)return;setProfile(value.profile);setInstrument(i=>({...i,currency:value.profile.currency}));setLoaded(true);
    }).catch(e=>{if(!cancel.signal.aborted)setMessage(e instanceof Error?e.message:'Ошибка загрузки');});
    return()=>{cancel.abort();cancelSave.current?.abort();previous?.focus();};
  },[user]);
  const chosen=rows.find(r=>r.uid===selected),signal=chosen?.bot?.active;
  const manualPlan=selected==='manual'||!chosen;
  const intent:RiskIntent=manualPlan?manual:{entry:signal?.entry??0,stop:signal?.initialStop??signal?.stop??0,side:signal?.side===-1?-1:1,riskScalePercent:chosen?.riskScalePercent??100};
  const meta={...instrument,tick:manualPlan?instrument.tick:chosen?.tick??instrument.tick};
  const sizing=sizeRisk(profile,intent,meta),error=riskProfileError(profile);
  const set=(key:keyof RiskProfile,value:unknown)=>{setProfile(p=>({...p,[key]:value}));setMessage('');};
  const save=async()=>{
    if(!loaded||error||saving)return;setSaving(true);setMessage('');
    const c=new AbortController();cancelSave.current=c;
    try{const r=await fetch('/api/algobots/risk',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({owner:user,profile}),signal:c.signal});const value=await r.json();
      if(!r.ok||value.uid!==user)throw new Error(value.error||'Не удалось сохранить профиль');if(!c.signal.aborted)setMessage('Профиль сохранён в аккаунте');
    }catch(e){if(!c.signal.aborted)setMessage(e instanceof Error?e.message:'Ошибка сохранения');}finally{if(!c.signal.aborted)setSaving(false);}
  };
  const num=(id:string,label:string,value:number,onChange:(n:number)=>void,min=0,max=1e12,step=.01)=><label className="grid grid-cols-[minmax(0,1fr)_minmax(100px,1fr)] items-center gap-3" key={id}>
    <span>{label}</span><input aria-label={label} className={field} type="number" min={min} max={max} step={step} value={Number.isFinite(value)?value:''} onChange={e=>onChange(e.target.value===''?NaN:Number(e.target.value))} />
  </label>;
  return <ModalPortal><div className="fixed inset-0 z-[310] flex items-center justify-center bg-black/40 p-3" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}} onKeyDown={e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}
    if(e.key==='Tab'){
      const nodes=Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),summary')??[]),first=nodes[0],last=nodes.at(-1);
      if(e.shiftKey&&(document.activeElement===first||document.activeElement===panel.current)){e.preventDefault();last?.focus();}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
    }
  }}><div ref={focusPanel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Риск-менеджмент алгоботов" className="flex max-h-[92vh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl bg-[var(--tv3-card)] text-[var(--tv3-text)] shadow-xl outline-none">
    <header className="flex items-center gap-3 border-b border-[var(--tv3-hair)] px-4 py-3"><h2 className="flex-1 font-semibold">Риск-менеджмент</h2><button className="min-h-11 min-w-11 rounded-lg hover:bg-[var(--tv3-fill)]" aria-label="Закрыть риск-менеджмент" onClick={onClose}>×</button></header>
    <div className="overflow-y-auto p-4 text-sm leading-relaxed">
      <p className="mb-4 rounded-xl bg-[var(--tv3-fill)] p-3">Общий профиль аккаунта для алгоботов. Сейчас — расчёт объёма по введённым данным. Брокерский счёт не подключён. После подключения лимиты должны проверяться сервером по реальному счёту перед каждой заявкой.</p>
      {!loaded?<p role="status">{message||'Загрузка риск-профиля…'}</p>:<fieldset disabled={saving} className="space-y-3">
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={profile.enabled} onChange={e=>set('enabled',e.target.checked)} />Использовать риск-профиль</label>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={profile.paused} onChange={e=>set('paused',e.target.checked)} />Приостановить новые входы</label>
        <label className="grid grid-cols-2 items-center gap-3">Валюта счёта<select className={field} value={profile.currency} onChange={e=>{set('currency',e.target.value);setInstrument(i=>({...i,pointValue:0,marginPerUnit:0,currency:e.target.value}));}}>{['RUB','USD','USDT','EUR','CNY','BTC'].map(c=><option key={c}>{c}</option>)}</select></label>
        <label className="grid grid-cols-2 items-center gap-3">Бюджет сделки<select className={field} value={profile.riskMode} onChange={e=>set('riskMode',e.target.value)}><option value="percent">Процент капитала</option><option value="fixed">Фиксированная сумма</option></select></label>
        {RISK_FIELDS.filter(([k])=>k!==(profile.riskMode==='percent'?'fixedRisk':'riskPercent')).map(([k,label,min,max,step])=>num(k,label,profile[k],n=>set(k,n),min,max,step))}
        <p className="text-xs text-[var(--tv3-muted)]">Все суммы в {profile.currency}. В ограничениях значение 0 отключает конкретный лимит. Проскальзывание — общий запас на сделку; комиссия — суммарно за вход и выход. При нулевой длительности паузы серия убытков блокирует входы до сброса серии.</p>
        <div className="flex gap-5"><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={profile.allowLong} onChange={e=>set('allowLong',e.target.checked)} />Лонг</label><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={profile.allowShort} onChange={e=>set('allowShort',e.target.checked)} />Шорт</label></div>
        <section className="space-y-3 border-t border-[var(--tv3-hair)] pt-4"><h3 className="font-semibold">Расчёт объёма</h3>
          <p className="text-xs text-[var(--tv3-muted)]">Параметры инструмента ниже — только для этого расчёта. Для фьючерса нужна стоимость изменения цены на 1 пункт на контракт в валюте счёта. Инверсные контракты и опционы не поддерживаются.</p>
          <label className="grid grid-cols-2 items-center gap-3">План сделки<select className={field} value={chosen?selected:'manual'} onChange={e=>{setSelected(e.target.value);setInstrument(v=>({...v,pointValue:0,marginPerUnit:0}));}}><option value="manual">Ввести вручную</option>{rows.map(r=><option key={r.uid} value={r.uid}>{r.name} · {r.chart}{r.bot?.active?'':' · нет входа'}</option>)}</select></label>
          {manualPlan?<>
            <label className="grid grid-cols-2 items-center gap-3">Направление<select className={field} value={manual.side} onChange={e=>setManual(v=>({...v,side:Number(e.target.value) as 1|-1}))}><option value="1">Лонг</option><option value="-1">Шорт</option></select></label>
            {num('entry','Цена входа',manual.entry,n=>setManual(v=>({...v,entry:n})))}{num('stop','Начальный стоп',manual.stop,n=>setManual(v=>({...v,stop:n})))}
            {num('scale','Доля риска бота, %',manual.riskScalePercent,n=>setManual(v=>({...v,riskScalePercent:n})),0,100,1)}
            {num('tick','Шаг цены',instrument.tick,n=>setInstrument(v=>({...v,tick:n})),0,1e9,.00000001)}
          </>:<p>{signal?`Вход ${intent.entry} · начальный стоп ${intent.stop} · доля риска ${intent.riskScalePercent}%`:'У выбранного бота пока нет активного сигнала'}</p>}
          {num('point','Стоимость пункта на единицу объёма, '+profile.currency,instrument.pointValue,n=>setInstrument(v=>({...v,pointValue:n})),0,1e12,.00000001)}
          {num('qtyStep','Шаг объёма (контракт / лот / монета)',instrument.quantityStep,n=>setInstrument(v=>({...v,quantityStep:n})),0,1e12,.00000001)}
          {num('qtyMin','Минимальный объём',instrument.minQuantity,n=>setInstrument(v=>({...v,minQuantity:n})),0,1e12,.00000001)}
          {num('margin','Обеспечение на единицу (0 — полная стоимость)',instrument.marginPerUnit,n=>setInstrument(v=>({...v,marginPerUnit:n})),0,1e12,.01)}
          <div role="status" className="rounded-xl border border-[var(--tv3-hair)] bg-[var(--tv3-fill)] p-3">{sizing.reason?sizing.reason:<><strong>Объём: {sizing.quantity}</strong><p>Риск с расходами: {sizing.risk.toLocaleString('ru-RU')} {profile.currency} · бюджет {sizing.budget.toLocaleString('ru-RU')}</p><p>Экспозиция: {sizing.notional.toLocaleString('ru-RU')} · обеспечение: {sizing.margin.toLocaleString('ru-RU')}</p><p className="mt-2 text-xs">Без данных счёта не учитываются текущие позиции, дневные потери и уже занятые лимиты. Это предварительный расчёт.</p></>}</div>
        </section>
        {error&&<p role="alert" className="text-red-600">{error}</p>}
      </fieldset>}
    </div>
    <footer className="flex flex-wrap items-center gap-3 border-t border-[var(--tv3-hair)] p-3"><p role="status" className="min-w-0 flex-1 text-xs">{loaded?message:''}</p><button className="min-h-11 rounded-lg border border-[var(--tv3-hair)] px-3" onClick={onClose}>Закрыть</button><button disabled={!loaded||saving||!!error} className="min-h-11 rounded-lg bg-[var(--tv3-accent)] px-4 font-semibold text-white disabled:opacity-50" onClick={()=>void save()}>{saving?'Сохранение…':'Сохранить профиль'}</button></footer>
  </div></div></ModalPortal>;
}
