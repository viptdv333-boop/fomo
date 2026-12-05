'use client';
import {useEffect,useState} from 'react';
import type {IndicatorsController} from '@/lib/chart/indicators/controller';
import type {MathInput,MathPacket,MathHistoryItem} from '@/lib/chart/math-forecast';
import {canUseTestBots} from '@/lib/algobots-policy';

interface Watch {latest:number;queue:MathInput[];running:boolean;abort?:AbortController;retry?:ReturnType<typeof setTimeout>;packet?:MathPacket}
export default function MathForecastMonitor({controller,user,role,active,adjusted=false}:{controller:IndicatorsController;user:string;role:unknown;active:boolean;adjusted?:boolean}) {
  const [views,setViews]=useState<{scope:string;label:string;packet?:MathPacket;error?:string;queued:number}[]>([]);
  const [open,setOpen]=useState(false);
  const [older,setOlder]=useState<Record<string,MathHistoryItem[]>>({});
  useEffect(()=>{controller.setBotAccess(user,role);controller.setMathAdjusted(adjusted);controller.setMathActive(active);},[controller,user,role,adjusted,active]);
  useEffect(()=>{
    setViews([]);setOlder({});if(!active||!canUseTestBots(role))return;
    let dead=false;
    const watches=new Map<string,Watch>();
    const show=(input:MathInput,w:Watch,error?:string)=>{
      if(dead||!controller.mathInputs().some(v=>v.scope===input.scope))return;
      controller.setMathResult(input.scope,{packet:w.packet,error});
      setViews(items=>[...items.filter(v=>v.scope!==input.scope),{scope:input.scope,label:input.label,packet:w.packet,error,queued:w.queue.length}]);
    };
    const drain=(scope:string)=>{
      const w=watches.get(scope);if(!w||w.running||w.retry||!w.queue.length||dead||!controller.mathInputs().some(v=>v.scope===scope))return;
      const input=w.queue[0];w.running=true;const abort=w.abort=new AbortController();
      void (async()=>{
        try {
          const response=await fetch('/api/algobots/math',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input.body),signal:abort.signal});
          const value=await response.json();if(dead||!controller.mathInputs().some(v=>v.scope===scope))return;
          if(response.status===401||response.status===403){controller.setBotAccess('',null);setViews([]);return;}
          if(!response.ok){
            if(response.status===400||response.status===422){w.queue.shift();show(input,w,value.error||'Модель не рассчитана');return;}
            throw new Error(value.error||'Модель недоступна');
          }
          const packet=value as MathPacket;
          w.packet={...packet,forecast:packet.forecast||w.packet?.forecast};show(input,w);
          if(packet.state==='ready')w.queue.shift();
          else w.retry=setTimeout(()=>{w.retry=undefined;drain(scope);},2000);
        }catch(e){if(!dead&&!abort.signal.aborted){show(input,w,e instanceof Error?e.message:'Ошибка модели');w.retry=setTimeout(()=>{w.retry=undefined;drain(scope);},15000);}}
        finally{w.running=false;if(!w.retry)drain(scope);}
      })();
    };
    const tick=()=>{
      const inputs=controller.mathInputs(),scopes=new Set(inputs.map(v=>v.scope));
      for(const [scope,w] of watches)if(!scopes.has(scope)){w.abort?.abort();clearTimeout(w.retry);watches.delete(scope);}
      setViews(items=>items.some(v=>!scopes.has(v.scope))?items.filter(v=>scopes.has(v.scope)):items);
      for(const input of inputs){
        let w=watches.get(input.scope);
        if(!w){w={latest:0,queue:[],running:false};watches.set(input.scope,w);}
        if(input.body.bars.length<250){show(input,w,'Нужно минимум 250 закрытых свечей; рекомендуется от 300');continue;}
        const bars=input.body.bars;
        // Only the latest bar on attachment; subsequent closes queue in order, never a historical repaint.
        const newBars=w.latest?bars.filter(b=>b.t>w!.latest):[bars.at(-1)!];
        for(const bar of newBars){
          if(w.queue.length>=32){show(input,w,'Модель не успевает за этим ТФ: очередь 32 свечи. Выберите более крупный ТФ.');break;}
          const prefix=bars.filter(b=>b.t<=bar.t);if(prefix.length<250)continue;
          w.queue.push({...input,key:JSON.stringify([input.scope,bar.t]),body:{...input.body,bars:prefix}});w.latest=bar.t;
        }
        drain(input.scope);
      }
    };
    tick();const timer=setInterval(tick,1000);
    return()=>{dead=true;clearInterval(timer);for(const w of watches.values()){w.abort?.abort();clearTimeout(w.retry);}};
  },[controller,user,role,active,adjusted]);
  if(!active||!canUseTestBots(role)||!views.length)return null;
  return <div className="absolute bottom-9 left-3 z-30 max-w-[min(390px,90%)] rounded-xl border border-[var(--tv3-line)] bg-[var(--tv3-card)] p-2 text-xs text-[var(--tv3-text)] shadow-lg" data-math-forecast-panel>
    <div className="flex flex-wrap items-center gap-2">
      <button onClick={()=>setOpen(v=>!v)} className="rounded-lg bg-[var(--tv3-fill2)] px-2 py-1 font-semibold">Математик · Архив {views[0].packet?.archived||0}</button>
      <button onClick={()=>controller.showMathRoute(views[0].scope)} className="rounded-lg bg-[var(--tv3-fill2)] px-2 py-1">Маршрут целиком</button>
    </div>
    {views.map(v=><div key={v.scope}>
      <div className="mt-1 text-[var(--tv3-muted)]">{v.label} · {v.error||(!v.packet?.forecast?'Расчёт…':v.packet.state==='ready'?'Прогноз сохранён':`Обновление · в очереди ${v.queued}`)}</div>
      {open&&<div className="mt-2 max-h-64 overflow-auto" data-math-history>
        <button onClick={()=>controller.setMathResult(v.scope,{selected:''})} className="mb-2 rounded-lg bg-[var(--tv3-fill2)] px-2 py-1">Последний прогноз</button>
        {[...(v.packet?.history||[]),...(older[v.scope]||[]).filter(x=>!v.packet?.history.some(y=>y.forecast.id===x.forecast.id))].map(({forecast:f,score:s})=><button key={f.id} onClick={()=>controller.setMathResult(v.scope,{selected:f.id,selectedForecast:f})} className="mb-2 block w-full rounded-lg bg-[var(--tv3-fill2)] p-2 text-left" data-forecast-id={f.id}>
          <span className="block font-semibold">{new Date(f.origin).toLocaleString()} · {f.horizon} свечей</span>
          <span className="block">Выдан {new Date(f.issuedAt).toLocaleTimeString()} · проверено {s.eligible}/{f.horizon}</span>
          <span className="block">Ошибка цены: {s.maePercent===null?'—':s.maePercent.toFixed(2)+'%'} · внутри P10–P90: {s.corridorCoverage===null?'—':(s.corridorCoverage*100).toFixed(0)+'%'}</span>
          {!!s.lateBars&&<span className="block">{s.lateBars} свечей закрылись до выдачи и исключены</span>}
        </button>)}
        <button className="mb-2 rounded-lg bg-[var(--tv3-fill2)] px-2 py-1" onClick={async()=>{
          const record=v.packet?.forecast;if(!record)return;
          const rows=[...(v.packet?.history||[]),...(older[v.scope]||[])],before=Math.min(...rows.map(r=>r.forecast.origin));
          try{const r=await fetch(`/api/algobots/math/history?scope=${record.scope}&before=${before}`);if(!r.ok)return;const j=await r.json();setOlder(old=>({...old,[v.scope]:[...(old[v.scope]||[]),...j.history]}));}catch{}
        }}>Более ранние прогнозы</button>
        <div className="text-[var(--tv3-muted)]">Последние и завершённые снимки. Коридор оценивается по закрытиям отдельных свечей.</div>
      </div>}
    </div>)}
  </div>;
}
