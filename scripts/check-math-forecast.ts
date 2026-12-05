import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {NextRequest} from 'next/server';
import {MathForecastService,handleMathForecastRequest,validateMathCalculation} from '../src/lib/math-forecast-server';
import {mathClosedBars,scoreMathForecast,type MathRequest,type MathCalculation,type MathForecast} from '../src/lib/chart/math-forecast';
import {IndicatorsController} from '../src/lib/chart/indicators/controller';
import {MATH_ROUTE_DEF} from '../src/lib/chart/indicators/math-route-def';
import {routeAllowed} from '../src/lib/site-mode';

const pause=()=>new Promise(r=>setTimeout(r,10));
async function main(){
  assert.equal(routeAllowed('terminal','/api/algobots/math',true),true);
  assert.equal(routeAllowed('terminal','/api/algobots/math/history',true),true);
  assert.equal(routeAllowed('terminal','/api/algobots/math/private/extra',true),false);
  const root=await mkdtemp(path.join(tmpdir(),'fomo-math-check-'));
  try{
    const seconds=900,end=Math.floor(Date.now()/900000)*900000-10*900000;
    const bars=Array.from({length:300},(_,i)=>({t:end-(299-i)*900000,o:100,h:102,l:98,c:100,v:1000+i}));
    const input:MathRequest={source:'test',ticker:'TEST',seconds,horizon:5,history:300,adjusted:false,bars};
    let calls=0,release:()=>void=()=>{};
    const blocked=new Promise<void>(r=>{release=r;});
    const value:MathCalculation={modelVersion:'test',points:Array.from({length:6},(_,step)=>({step,median:100+step,low:95,high:110})),direction:'UP',probabilities:{p_up:.7,p_down:.2,p_flat:.1},observations:300,trajectoryCount:10000,probabilityKind:'model distribution',warnings:[],elapsedSeconds:1};
    const issued=end+900000+50;
    const service=new MathForecastService(root,async()=>{calls++;await blocked;return value;},'test-revision',()=>issued);
    const owner=async()=>({id:'owner',role:'OWNER'});
    const req=(body:unknown)=>new NextRequest('http://localhost/api/algobots/math',{method:'POST',body:JSON.stringify(body)});
    assert.equal((await handleMathForecastRequest(req(input),async()=>null,service)).status,401);
    assert.equal((await handleMathForecastRequest(req(input),async()=>({id:'u',role:'USER'}),service)).status,403);
    assert.equal(calls,0);
    const bad={...input,bars:[...bars].reverse()};
    assert.equal((await handleMathForecastRequest(req(bad),owner,service)).status,400);
    const opened={...bars.at(-1)!,t:Date.now()};
    assert.deepEqual(mathClosedBars([...bars,opened],seconds,0),bars);
    assert.deepEqual(mathClosedBars([...bars.map(b=>({...b,t:b.t+10800000})),{...opened,t:opened.t+10800000}],seconds,10800000),bars);
    const first=await handleMathForecastRequest(req({...input,bars:[...bars,opened]}),owner,service);
    assert.equal(first.status,202);
    await Promise.all([service.request(input),service.request(input)]);assert.equal(calls,1,'one job for identical chart/bar from multiple viewers');
    release();let ready=await service.request(input);
    for(let i=0;i<100&&ready.state!=='ready';i++){await pause();ready=await service.request(input);}
    assert.equal(ready.state,'ready');const f=ready.forecast!;assert.equal(f.origin,end);assert.equal(f.issuedAt,issued);assert.equal(f.observations,300);
    const location=path.join(root,f.scope,f.id+'.json'),original=await readFile(location,'utf8');
    const changed={...input,bars:bars.map((b,i)=>i?b:{...b,v:9999})};
    const restarted=new MathForecastService(root,async()=>{throw new Error('must not run');},'test-revision',()=>issued);
    assert.equal((await restarted.request(changed)).forecast?.inputHash,f.inputHash);
    assert.equal(await readFile(location,'utf8'),original,'restart/corrected history never overwrites published forecast');
    assert.equal((await handleMathForecastRequest(req(input),async()=>({id:'owner',role:'USER'}),service)).status,403,'role revocation enforced on disk hit');
    const actual=[...bars,...Array.from({length:5},(_,i)=>({...bars[0],t:end+(i+1)*900000,c:101+i,h:110,l:95}))];
    const score=scoreMathForecast(f,actual,end+7*900000);assert.equal(score.complete,true);assert.equal(score.eligible,5);assert.equal(score.maePercent,0);assert.equal(score.corridorCoverage,1);assert.equal(score.terminalDirectionCorrect,true);
    const late=scoreMathForecast({...f,issuedAt:end+3*900000+50},actual,end+7*900000);assert.equal(late.lateBars,2);assert.equal(late.eligible,3,'already closed future bars cannot inflate accuracy');
    const noFuture=scoreMathForecast(f,bars,end+7*900000);assert.equal(noFuture.eligible,0);assert.equal(noFuture.maePercent,null);
    const scoring=new MathForecastService(root,async next=>({...value,points:value.points.map((p,i)=>({...p,median:next.bars.at(-1)!.c+i}))}),'test-revision',()=>end+7*900000);
    await scoring.request({...input,bars:actual});
    const evidence=await readFile(location+'.score','utf8');
    assert.equal(JSON.parse(evidence).score.eligible,5,'completed accuracy and actual candles are persisted separately');
    const corrected=actual.map((b,i)=>i>=300?{...b,c:99,h:110,l:95}:b);
    await scoring.request({...input,bars:corrected});
    assert.equal(await readFile(location+'.score','utf8'),evidence,'later data correction cannot rewrite the published final accuracy evidence');
    assert.equal(await readFile(location,'utf8'),original,'scoring never alters the original forecast');
    const nextInput={...input,bars:[...bars.slice(1),actual[300]]};
    const second=await service.request(nextInput);assert.notEqual(second.forecast?.id,f.id);
    await pause();assert.equal(await readFile(location,'utf8'),original);
    assert.throws(()=>validateMathCalculation({...value,points:value.points.map((p,i)=>i===2?{...p,low:200}:p)},input));
    const controller=new IndicatorsController();controller.setBotAccess('owner','USER');assert.equal(controller.canOpen('math_route'),false);controller.setBotAccess('owner','OWNER');assert.equal(controller.canOpen('math_route'),true);
    const res=MATH_ROUTE_DEF.compute([...bars,opened],{showPastForecasts:false},{flow:null,intervalMs:900000,math:{allowed:true,offsetMs:0,packet:ready}});
    assert(res.extra);assert.equal((res.extra as {origin:number}).origin,299);
    const paints:string[]=[];const ctx=new Proxy({measureText:()=>({width:10})},{get:(t,k)=>k in t?(t as any)[k]:(..._args:unknown[])=>{paints.push(String(k));},set:()=>true});
    MATH_ROUTE_DEF.drawExtra!({ctx:ctx as any,from:0,to:300,x:i=>i*2,y:v=>v,barSpacing:2,paneWidth:800,paneHeight:400,candles:[...bars,opened],dpr:1,theme:{} as any,options:{} as any},{routeColor:'#8b5cf6',corridorColor:'#0ea5e9'},res);
    assert(paints.includes('fill')&&paints.includes('stroke'),'both corridor fill and future route are drawn');
    assert((await readdir(path.join(root,f.scope))).filter(n=>n.endsWith('.json')).length>=1);
    assert((await restarted.history(f.scope)).history.some(v=>v.forecast.id===f.id&&v.score.complete),'forecast and completed accuracy can be browsed after process restart');
    await assert.rejects(()=>restarted.history('../escape'));
    if(process.argv.includes('--real-model')){
      let seed=42;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed+.5)/4294967296;};
      let price=100;const start=end-600*900000;
      const realBars=Array.from({length:600},(_,i)=>{const o=price;price*=Math.exp(.003*Math.sqrt(-2*Math.log(random()))*Math.cos(2*Math.PI*random()));return {t:start+i*900000,o,c:price,h:Math.max(o,price)*(1+random()*.002),l:Math.min(o,price)*(1-random()*.002),v:1000+Math.floor(random()*2000)};});
      const realInput={...input,horizon:30,history:600,bars:realBars};
      const real=new MathForecastService(path.join(root,'real'));
      const begin=Date.now();let response=await handleMathForecastRequest(req(realInput),owner,real);
      assert.equal(response.status,202);
      while(response.status===202&&Date.now()-begin<180000){await new Promise(r=>setTimeout(r,1000));response=await handleMathForecastRequest(req(realInput),owner,real);}
      assert.equal(response.status,200,await response.clone().text());
      const packet=await response.json();assert.equal(packet.forecast.points.length,31);assert.equal(packet.forecast.observations,600);assert.equal(packet.forecast.trajectoryCount>0,true);
      console.log(`PASS actual Python transport + model + immutable archive: ${packet.forecast.modelVersion}, 600 candles, 30 future bars, ${((Date.now()-begin)/1000).toFixed(1)}s.`);
    }
    console.log('PASS closed-bar filtering, UTC/MSK, queued coalescing, role checks, immutable disk restart, corrections, causal accuracy, route/corridor drawing.');
  }finally{await rm(root,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
