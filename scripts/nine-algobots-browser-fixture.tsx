import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ChartEngine} from '../src/lib/chart/engine';
import {IndicatorsController} from '../src/lib/chart/indicators/controller';
import IndicatorsDialog from '../src/components/chart/IndicatorsDialog';
import AlgoBotMonitor from '../src/components/chart/AlgoBotMonitor';
import {I18nProvider} from '../src/lib/i18n/client';
import {DICTIONARIES} from '../src/lib/i18n/dictionaries';
import {STRATEGY_BOTS} from '../src/lib/algobots-policy';
import {publishLiveQuote} from '../src/lib/chart/live-quotes';
import {DARK_THEME,LIGHT_THEME} from '../src/lib/chart/types';

function Fixture(){
  const host=useRef<HTMLDivElement>(null),engine=useRef<ChartEngine|null>(null);
  const [controller]=useState(()=>new IndicatorsController());
  const [role,setRole]=useState('USER'),[open,setOpen]=useState(false),[ready,setReady]=useState(false);
  useEffect(()=>{
    const e=engine.current=new ChartEngine(host.current!,{symbolLabel:'FIXTURE',scaleSymbol:'FIXTURE',intervalMs:900000,intervalLabel:'15m',pricePrecision:2});
    e.flow.sourceName='test';e.flow.nativeTick=.01;
    const start=Math.floor(Date.now()/900000)*900000-240*900000;
    e.setData(Array.from({length:240},(_,i)=>{const o=+(i>220?100+(i-220)*.04:100+Math.sin(i/5)*.35).toFixed(2),c=+(o+.04).toFixed(2);
      return {t:start+i*900000,o,c,h:+(c+.06).toFixed(2),l:+(o-.06).toFixed(2),v:1000};}));
    controller.attach(e);setReady(true);
    const painted=new Set<string>(),original=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,...rest){painted.add(String(text));return original.call(this,text,...rest);};
    (window as any).botsFixture={controller,engine:e,painted,bots:STRATEGY_BOTS,
      enable:()=>{for(const bot of STRATEGY_BOTS)if(!controller.list().some(i=>i.id===bot.id))controller.add(bot.id);},
      quote:()=>publishLiveQuote({source:'test',ticker:'FIXTURE',price:100.21,time:Date.now()})};
    const timer=setInterval(()=>publishLiveQuote({source:'test',ticker:'FIXTURE',price:100.21,time:Date.now()}),100);
    return()=>{clearInterval(timer);CanvasRenderingContext2D.prototype.fillText=original;controller.detach();e.destroy();};
  },[controller]);
  return <I18nProvider locale="ru" messages={DICTIONARIES.ru}>
    <div style={{padding:12,display:'flex',gap:8,flexWrap:'wrap'}}>
      {['USER','ADMIN','OWNER'].map(r=><button key={r} onClick={()=>setRole(r)}>{r}</button>)}
      <button onClick={()=>setOpen(true)}>Каталог</button>
      <button onClick={()=>{for(const b of STRATEGY_BOTS)controller.add(b.id);}}>Включить 9</button>
      <button onClick={()=>engine.current?.setOptions({theme:DARK_THEME})}>Тёмная</button>
      <button onClick={()=>engine.current?.setOptions({theme:LIGHT_THEME})}>Светлая</button>
      <button onClick={()=>{const e=engine.current!;e.setOptions({intervalMs:3600000,intervalLabel:'1H'});
        const start=Math.floor(Date.now()/3600000)*3600000-240*3600000;
        e.setData(Array.from({length:240},(_,i)=>({t:start+i*3600000,o:100,c:100.2,h:101.5,l:98.5,v:1000})));controller.refresh();}}>Часовой</button>
    </div>
    <div ref={host} style={{width:'100%',height:'calc(100vh - 100px)',minHeight:450}}/>
    <AlgoBotMonitor controller={controller} role={role} user="fixture" active={ready}/>
    <IndicatorsDialog controller={controller} open={open} onClose={()=>setOpen(false)}/>
  </I18nProvider>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
