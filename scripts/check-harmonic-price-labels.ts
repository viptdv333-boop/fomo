import assert from 'node:assert/strict';
import { harmonicDef } from '../src/lib/chart/indicators/harmonic-def';
import { defaultParams } from '../src/lib/chart/indicators/registry';
import type { HarmonicPattern } from '../src/lib/chart/analysis/harmonics';
import type { SeriesContext } from '../src/lib/chart/types';
import { IndicatorSeries } from '../src/lib/chart/indicators/series';
const params={...defaultParams(harmonicDef),hmRatios:false,hmLabels:false,hmPrz:false,hmFill:false,hmStop:false};
const pattern:HarmonicPattern={id:'close-targets',type:'deep_crab',dir:1,status:'target',confidence:85,
 pts:[{label:'X',i:10,p:459.4,confirmed:true},{label:'A',i:20,p:459.95,confirmed:true},{label:'B',i:30,p:459.3,confirmed:true},{label:'C',i:40,p:459.6,confirmed:true},{label:'D',i:50,p:458.75,confirmed:true}],
 ratios:[],prz:{lo:458.7,hi:458.8,i0:48,i1:52},d:458.75,t1:459.2,t2:459.5,stop:458.5,t1Idx:60,t2Idx:65,failIdx:-1,startIdx:10,endIdx:50};
const labels:{text:string;x:number;y:number}[]=[];
const segments:number[][]=[];let origin=[0,0];
const ctx=new Proxy({measureText:(s:string)=>({width:s.length*6}),fillText:(text:string,x:number,y:number)=>labels.push({text,x,y}),moveTo:(x:number,y:number)=>{origin=[x,y];},lineTo:(x:number,y:number)=>segments.push([...origin,x,y])},{get:(o,k)=>Reflect.get(o,k)??(()=>{}),set:(o,k,v)=>Reflect.set(o,k,v)});
const sc={ctx,candles:[],from:0,to:100,x:(i:number)=>i*7,y:(p:number)=>300-(p-459)*20,paneWidth:850,paneHeight:600,barSpacing:7,options:{locale:'ru-RU',fontFamily:'Arial',pricePrecision:2},theme:{bg:'#ffffff',text:'#111111'}} as unknown as SeriesContext;
harmonicDef.drawExtra!(sc,params,{plots:[],extra:{patterns:[pattern],prec:1,lastIdx:100}});
const targets=labels.filter(l=>l.text.includes('Цель №'));
assert.equal(targets.length,2);
assert.deepEqual(targets.map(l=>l.text),['✓ Цель №1: 459,20','✓ Цель №2: 459,50'],'target number must be explicitly separated from its price');
const problems:string[]=[];
for(const [i,target] of targets.entries()){
 const value=i===0?pattern.t1:pattern.t2;
 if(!target.text.includes(value.toFixed(2).replace('.',',')))problems.push('precision: '+target.text);
 if(Math.abs(target.y-(sc.y(value)+.5))>1)problems.push(`vertical drift ${target.text}: ${target.y-sc.y(value)}`);
}
assert.deepEqual(problems,[]);
assert.ok(Math.abs(targets[0].x-targets[1].x)>60,'nearby target labels must use separate horizontal slots');
labels.length=0;segments.length=0;
harmonicDef.drawExtra!({...sc,labelBoxes:[{x:0,y:275,w:850,h:40}]},params,{plots:[],extra:{patterns:[pattern],prec:1,lastIdx:100}});
for(const label of labels.filter(l=>l.text.includes('Цель №'))){
 const second=label.text.includes('Цель №2:'),price=second?pattern.t2:pattern.t1,idx=second?pattern.t2Idx:pattern.t1Idx;
 assert.ok(segments.some(([x,y,_edge,cy])=>x===sc.x(idx)&&y===sc.y(price)&&Math.abs(cy-(label.y-.5))<.01),'crowded fallback must connect the displaced tag to its real line endpoint');
}
labels.length=0;harmonicDef.drawExtra!({...sc,y:()=>-20},params,{plots:[],extra:{patterns:[pattern],prec:1,lastIdx:100}});
assert.equal(labels.filter(l=>l.text.includes('Цель №')).length,0,'offscreen prices must not get clamped into visible prices');
// Recent closes may be coarse, but wick prices and instrument metadata carry
// the true chart precision. Changing that metadata invalidates only this result.
const candles=Array.from({length:50},(_,i)=>({t:i*60000,o:459.1,c:459.1,h:459.13,l:459.07,v:1}));
let precision=2;
const series=new IndicatorSeries('precision',harmonicDef,params,{getCandles:()=>candles,getPrecision:()=>precision});
assert.equal(series.ensure(candles),true);assert.equal((series.getRaw()!.extra as any).prec,2);
assert.equal(series.ensure(candles),false);precision=3;
assert.equal(series.ensure(candles),true);assert.equal((series.getRaw()!.extra as any).prec,3);assert.equal(series.ensure(candles),false);
assert.equal((harmonicDef.compute(candles,params).extra as any).prec,2,'fallback must consider OHLC, not just closes');
console.log('PASS close harmonic prices: chart precision, exact price Y and separate horizontal labels');
