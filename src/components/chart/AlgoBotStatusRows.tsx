import React from 'react';
import type {BotStatus} from '@/lib/chart/algobot-status';
import {formatPrice} from '@/lib/chart/format';

/** Present the same status snapshot in the chart and server-rendered UI checks. */
export default function BotStatusRows({rows,onSettings}:{rows:BotStatus[];onSettings:(uid:string)=>void}) {
  return (
      <div className="grid gap-2 lg:grid-cols-2">
        {rows.map(row=>{
          const bot=row.bot,price=(v:number)=>formatPrice(v,row.precision,'ru-RU');
          const entries=row.entryCount??0;
          return <article key={row.uid} data-bot-status={row.id} className="rounded-lg border border-[var(--tv3-hair)] p-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0"><h3 className="font-semibold">{row.name}</h3><p className="text-[var(--tv3-muted)]">{row.chart}</p></div>
              <button type="button" onClick={()=>onSettings(row.uid)} className="min-h-11 sm:min-h-8 shrink-0 rounded-md border border-[var(--tv3-hair)] px-2 py-1 hover:bg-[var(--tv3-fill)] focus-visible:ring-2 focus-visible:ring-[var(--tv3-accent)]">Настройки</button>
            </div>
            <p role="status" className={`mt-1 font-medium ${row.state==='blocked'?'text-[var(--tv3-text)]':row.state==='active'?'text-[var(--tv3-accent)]':'text-[var(--tv3-text2)]'}`}>{row.message}</p>
            {bot?.active&&<p className="mt-1">Вход {price(bot.active.entry)} · стоп {price(bot.active.stop)}</p>}
            {bot?.screens&&<ol className="mt-2 space-y-1">{bot.screens.map(screen=><li key={screen.label}>
              <span className="font-medium">{screen.state==='ready'?'✓':screen.state==='unavailable'?'—':'○'} {screen.label}: </span>{screen.detail}
            </li>)}</ol>}
            {bot&&<>
              <p className="mt-1 text-[var(--tv3-text2)]">Выход: {bot.rule}</p>
              <p className="mt-1 text-[var(--tv3-muted)]">Входов в истории сигналов: {entries}.{!entries?' Исторических отметок пока нет.':''}{!row.history?' Показ истории выключен в настройках.':''} История отметок ограничена последними 300 свечами.</p>
            </>}
          </article>;
        })}
      </div>
  );
}
