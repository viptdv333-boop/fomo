'use client';
import { useEffect, useState } from 'react';
import type { IndicatorsController } from '@/lib/chart/indicators/controller';
import { freshBotEvents, type BotResponse } from '@/lib/chart/algobots';
import { canUseTestBots, strategyBotName } from '@/lib/algobots-policy';
import { addBotContext, clearBotContext } from '@/lib/chart/algobot-context';
import { useTerminalNotifyDefaults } from '@/lib/terminal-alert-defaults-client';

export default function AlgoBotMonitor({controller,user,role,active}:{controller:IndicatorsController;user:string;role:unknown;active:boolean}) {
  const [notices,setNotices]=useState<{id:string;text:string}[]>([]);
  const {sound}=useTerminalNotifyDefaults();
  useEffect(()=>{clearBotContext();controller.setBotAccess(user,role);},[controller,user,role]);
  useEffect(()=>{
    if(!active||!canUseTestBots(role))return;
    let dead=false;
    const seen=new Map<string,{fingerprint:string;basis:string;at:number}>();
    const watermarks=new Map<string,number>();
    const running=new Map<string,AbortController>();
    const tick=()=>{
      if(running.size)return;
      for(const input of controller.botInputs().sort((a,b)=>(seen.get(a.key)?.at||0)-(seen.get(b.key)?.at||0))){
        if(!input.body.bars.length)continue;
        const prior=seen.get(input.key);
        if(running.has(input.key)||prior?.fingerprint===input.fingerprint&&Date.now()-prior.at<60000)continue;
        const cancel=new AbortController();running.set(input.key,cancel);
        const basis=input.basisFingerprint||input.fingerprint;
        if(prior?.basis!==basis)controller.setBotResult(input.key,{});
        void (async()=>{
          try{
            const body=await addBotContext(input,cancel.signal);
            const response=await fetch('/api/algobots/signals',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:cancel.signal});
            const value=await response.json();if(dead)return;
            if(response.status===403||response.status===401){controller.setBotAccess('',null);setNotices([]);return;}
            // A newer trade tick schedules the next calculation; it does not
            // erase a valid decision/event on the same closed-bar context.
            const current=controller.botInputs().find(v=>v.key===input.key&&(v.basisFingerprint||v.fingerprint)===basis);
            if(!current)return; // symbol/TF/role/data changed while awaiting the server
            if(!response.ok)throw new Error(value.error||'Расчёт недоступен');
            const packet=value as BotResponse;
            controller.setBotResult(input.key,{response:packet});
            if(seen.size>20)seen.clear();seen.set(input.key,{fingerprint:input.fingerprint,basis,at:Date.now()});
            const parts=JSON.parse(input.key) as unknown[];parts.pop();const scope=JSON.stringify(parts);
            for(const id of current.ids){
              const key=scope+id;
              const bot=packet.bots[id];if(!bot)continue;
              for(const event of freshBotEvents(watermarks.get(key),bot.events)){
                const eventId=`${key}:${event.at}:${event.kind}:${event.side}`;
                try{if(localStorage.getItem('fomo-bot-alert:'+key)===eventId)continue;localStorage.setItem('fomo-bot-alert:'+key,eventId);}catch{}
                const text=`${input.label} · ${strategyBotName(id)} · ${event.kind==='entry'?(event.side===1?'ЛОНГ':'ШОРТ'):event.kind==='stop'?'СТОП':'ВЫХОД'} ${event.price} ${event.stop?`· стоп ${event.stop}`:''}`;
                setNotices(items=>[{id:eventId,text},...items].slice(0,5));
                if(sound){try{const audio=new AudioContext(),osc=audio.createOscillator(),gain=audio.createGain();osc.connect(gain);gain.connect(audio.destination);gain.gain.value=.05;osc.frequency.value=880;osc.start();setTimeout(()=>{osc.stop();void audio.close();},250);}catch{}}
                try{if(typeof Notification!=='undefined'&&Notification.permission==='granted')new Notification('FOMO · Алгоботы',{body:text,tag:eventId});}catch{}
              }
              watermarks.set(key,Math.max(watermarks.get(key)||0,packet.evaluatedAt||0));
            }
          }catch(error){if(!dead && !cancel.signal.aborted){controller.setBotResult(input.key,{error:error instanceof Error?error.message:'Ошибка расчёта'});seen.set(input.key,{fingerprint:input.fingerprint,basis,at:Date.now()-45000});}}
          finally{running.delete(input.key);}
        })();
        break;
      }
    };
    tick();const timer=setInterval(tick,2000);
    return()=>{dead=true;clearInterval(timer);for(const c of running.values())c.abort();};
  },[controller,user,role,active,sound]);
  useEffect(()=>{if(!notices.length)return;const timer=setTimeout(()=>setNotices([]),15000);return()=>clearTimeout(timer);},[notices]);
  if(!active||!canUseTestBots(role))return null;
  return <div className="fixed right-3 bottom-4 z-[300] flex max-w-sm flex-col gap-2" role="status" aria-live="polite">
    {notices.map(n=><button key={n.id} onClick={()=>setNotices(items=>items.filter(v=>v.id!==n.id))} className="rounded-xl border border-amber-500 bg-[var(--tv3-card)] p-3 text-left text-sm text-[var(--tv3-text)] shadow-lg">{n.text}</button>)}
  </div>;
}
