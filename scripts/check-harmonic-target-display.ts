import assert from 'node:assert/strict';
import { harmonicDef } from '../src/lib/chart/indicators/harmonic-def';
import { defaultParams } from '../src/lib/chart/indicators/registry';
import type { Candle, SeriesContext } from '../src/lib/chart/types';
const anchors=[[0,116],[20,100],[40,120],[55,102.28],[68,112.91],[85,87.64],[110,113.528]];
const bars:Candle[]=[];
for(let k=1;k<anchors.length;k++)for(let i=k===1?anchors[k-1][0]:anchors[k-1][0]+1;i<=anchors[k][0];i++){
 const [a,av]=anchors[k-1],[b,bv]=anchors[k],value=av+(bv-av)*(i-a)/(b-a),c=436.4+(120-value)*1.58;
 bars.push({t:1700000000000+i*60000,o:c,h:c,l:c,c,v:10});
}
const params={...defaultParams(harmonicDef),hmMinConf:0,hmMax:10,hmMaxAge:1000,hmRatios:false,hmLabels:false,hmFill:false,hmPrz:false,hmStop:false};
const texts:string[]=[];
const ctx=new Proxy({measureText:(s:string)=>({width:s.length*6}),fillText:(s:string)=>texts.push(s)},{get:(o,k)=>Reflect.get(o,k)??(()=>{}),set:(o,k,v)=>Reflect.set(o,k,v)});
const sc={ctx,candles:bars,from:0,to:110,x:(i:number)=>i*7,y:(p:number)=>600-(p-430)*7,paneWidth:850,paneHeight:600,barSpacing:7,options:{locale:'ru-RU',fontFamily:'Arial'},theme:{bg:'#ffffff',text:'#111111'}} as unknown as SeriesContext;
for(const flip of [false,true])for(const [length,stage] of [[79,'forming'],[86,'prz'],[91,'complete'],[111,'target']] as const){
 const input=bars.slice(0,length).map(c=>flip?{...c,o:920-c.o,h:920-c.l,l:920-c.h,c:920-c.c}:c);
 const result=harmonicDef.compute(input,params),pattern=(result.extra as any).patterns.find((p:any)=>p.type==='deep_crab'&&p.dir===(flip?1:-1));
 assert.ok(pattern&&pattern.status===stage,stage);
 // Screenshot prices are the existing AD retracements from hypothetical D.
 if(stage==='forming'&&!flip){assert.ok(Math.abs(pattern.d-487.5288)<1e-8);assert.equal(pattern.t1.toFixed(1),'468.0');assert.equal(pattern.t2.toFixed(1),'455.9');}
 const isolated={...result,extra:{...(result.extra as object),patterns:[pattern]}};
 texts.length=0;harmonicDef.drawExtra!(sc,params,isolated);
 const targetTags=texts.filter(t=>t.includes('цель 1')||t.includes('цель 2'));
 assert.equal(targetTags.length,stage==='target'||stage==='complete'?2:0,`${stage}: incorrect target painting stage`);
 const legend=harmonicDef.legendItems!(isolated,params,'ru-RU').map(v=>v.text).join(' ');
 if(stage==='forming'||stage==='prz'){assert.ok(!legend.includes('цель 1')&&!legend.includes('цель 2'));assert.ok(legend.includes('подтверждения D'));}
 if(stage==='complete'){assert.ok(legend.includes('цель 1')&&legend.includes('цель 2'));assert.deepEqual(harmonicDef.alertLevels!(isolated,params),[pattern.t1]);}
 if(stage==='prz')assert.deepEqual(harmonicDef.alertLevels!(isolated,params),[pattern.d]);
}
console.log('PASS harmonic target display: screenshot D/T1/T2 reproduced; no active targets before D confirmation; actual target labels and alert stage verified');
