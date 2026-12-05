/** Real chart/controller/monitor. Tests inject forecast HTTP responses, never trading accounts. */
import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ChartEngine} from '../src/lib/chart/engine';
import {IndicatorsController} from '../src/lib/chart/indicators/controller';
import MathForecastMonitor from '../src/components/chart/MathForecastMonitor';
function Fixture(){
  const host=useRef<HTMLDivElement>(null);const [controller]=useState(()=>new IndicatorsController());
  const [role,setRole]=useState('USER'),[ready,setReady]=useState(false);
  useEffect(()=>{
    const e=new ChartEngine(host.current!,{symbolLabel:'MATH FIXTURE',scaleSymbol:'FIXTURE',intervalMs:60000,intervalLabel:'1м'});
    e.flow.sourceName='test';const end=Math.floor(Date.now()/60000)*60000;
    e.setData(Array.from({length:601},(_,i)=>{const c=100+Math.sin(i/13);return {t:end+(i-600)*60000,o:c-.1,c,h:c+.5,l:c-.5,v:1000+i};}));
    controller.attach(e);setReady(true);
    (window as unknown as {mathFixture:unknown}).mathFixture={controller,engine:e,setRole};
    return()=>{controller.detach();e.destroy();};
  },[controller]);
  return <div style={{position:'relative',height:650}}>
    <div>{['USER','OWNER'].map(r=><button key={r} onClick={()=>setRole(r)}>{r}</button>)}
      <button onClick={()=>controller.add('math_route')}>Включить модель</button></div>
    <div ref={host} style={{height:600,width:'100%'}}/>
    <MathForecastMonitor controller={controller} role={role} user="fixture" active={ready}/>
  </div>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
