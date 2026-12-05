'use client';
import {useEffect,useId,useState} from 'react';
import type {IndicatorsController} from '@/lib/chart/indicators/controller';
import type {BotStatus} from '@/lib/chart/algobot-status';
import BotStatusRows from './AlgoBotStatusRows';
import IndicatorSettingsDialog from './IndicatorSettingsDialog';
import AlgoBotRiskDialog from './AlgoBotRiskDialog';

export default function AlgoBotStatusPanel({controller,active,user=''}:{controller:IndicatorsController;active:boolean;user?:string}) {
  const [rows,setRows]=useState<BotStatus[]>([]),[open,setOpen]=useState(true);
  const [settings,setSettings]=useState<string|null>(null),listId=useId();
  const [risk,setRisk]=useState(false);
  useEffect(()=>{setRisk(false);},[user]);
  useEffect(()=>{
    setRows([]);if(!active)return;
    let previous='';
    const refresh=()=>{
      const next=controller.botStatuses(),snapshot=JSON.stringify(next);
      if(snapshot!==previous){previous=snapshot;setRows(next);}
    };
    refresh();return controller.subscribeData(refresh);
  },[controller,active]);
  if(!active||!rows.length)return null;
  const activeCount=rows.filter(r=>r.state==='active').length,blocked=rows.filter(r=>r.state==='blocked').length;
  return <section data-algobot-status className="relative z-[65] shrink-0 border-b border-[var(--tv3-hair)] bg-[var(--tv3-card)] text-xs text-[var(--tv3-text)]">
    <button type="button" aria-expanded={open} aria-controls={listId} onClick={()=>setOpen(v=>!v)}
      className="flex min-h-11 sm:min-h-9 w-full items-center gap-2 px-3 py-2 text-left hover:bg-[var(--tv3-fill)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tv3-accent)]">
      <span className="font-semibold">Алгоботы · {rows.length}</span>
      <span className="min-w-0 flex-1 break-words text-[var(--tv3-text2)]">{rows.length===1?rows[0].message:activeCount?`Активных сигналов: ${activeCount}`:blocked?`Требуют внимания: ${blocked}`:'Ожидание сигналов'}</span>
      <span aria-hidden="true">{open?'▴':'▾'}</span>
    </button>
    {open&&<div id={listId} className="absolute left-0 right-0 top-full max-h-[min(280px,40vh)] overflow-y-auto rounded-b-xl border border-[var(--tv3-hair)] bg-[var(--tv3-card)] p-3 shadow-lg">
      <p className="mb-2 text-[var(--tv3-muted)]">Сигнал на графике: оранжевый вход ▲/▼, красный стоп, синий выход. До входа линии не строятся.</p>
      {user&&<button type="button" onClick={()=>setRisk(true)} className="mb-3 min-h-9 rounded-lg border border-[var(--tv3-hair)] bg-[var(--tv3-fill)] px-3 font-semibold hover:text-[var(--tv3-accent)]">Риск-менеджмент</button>}
      <BotStatusRows rows={rows} onSettings={setSettings} />
    </div>}
    <IndicatorSettingsDialog controller={controller} uid={settings} onClose={()=>setSettings(null)} />
    {risk&&user&&<AlgoBotRiskDialog key={user} user={user} rows={rows} onClose={()=>setRisk(false)} />}
  </section>;
}

