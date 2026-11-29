/** Isolated browser check: real chart/controller/dialog; no production login or orders. */
import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ChartEngine} from '../src/lib/chart/engine';
import {IndicatorsController} from '../src/lib/chart/indicators/controller';
import IndicatorsDialog from '../src/components/chart/IndicatorsDialog';
import AlgoBotMonitor from '../src/components/chart/AlgoBotMonitor';
import {I18nProvider} from '../src/lib/i18n/client';
import {DICTIONARIES} from '../src/lib/i18n/dictionaries';

function Fixture(){
  const host=useRef<HTMLDivElement>(null),engine=useRef<ChartEngine|null>(null);
  const [controller]=useState(()=>new IndicatorsController());
  const [role,setRole]=useState('USER'),[open,setOpen]=useState(true),[ready,setReady]=useState(false);
  useEffect(()=>{
    const e=engine.current=new ChartEngine(host.current!,{symbolLabel:'FIXTURE',scaleSymbol:'FIXTURE',intervalMs:900000,intervalLabel:'15m'});
    e.flow.sourceName='test';e.flow.nativeTick=.01;
    const start=Math.floor(Date.now()/900000)*900000-220*900000;
    e.setData(Array.from({length:220},(_,i)=>({t:start+i*900000,o:100+Math.sin(i/5),c:100+Math.sin((i+1)/5),h:101.5,l:98.5,v:1000})));
    controller.attach(e);setReady(true);
    (window as unknown as {fixture:unknown}).fixture={controller,engine:e};
    return()=>{controller.detach();e.destroy();};
  },[controller]);
  return <I18nProvider locale="ru" messages={DICTIONARIES.ru}>
    <div style={{padding:12,display:'flex',gap:12}}>
      {['USER','ADMIN','OWNER'].map(r=><button key={r} onClick={()=>setRole(r)}>{r}</button>)}
      <button onClick={()=>setOpen(true)}>Каталог</button>
      <button onClick={()=>{engine.current?.setOptions({intervalMs:3600000,intervalLabel:'1h'});controller.refresh();}}>1h</button>
    </div>
    <div ref={host} style={{width:'100%',height:580}}/>
    <AlgoBotMonitor controller={controller} role={role} user="fixture" active={ready}/>
    <IndicatorsDialog controller={controller} open={open} onClose={()=>setOpen(false)}/>
  </I18nProvider>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
