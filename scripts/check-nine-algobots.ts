import assert from 'node:assert/strict';
import {NextRequest} from 'next/server';
import {addBotContext,clearBotContext} from '../src/lib/chart/algobot-context';
import {botInput} from '../src/lib/chart/algobots';
import {STRATEGY_BOTS} from '../src/lib/algobots-policy';
import {getIndicatorDef,defaultParams} from '../src/lib/chart/indicators/registry';
import {botSessions} from '../src/lib/algobot-sessions';
import {runWithMoexKeys} from '../src/lib/data/moex-keys';
import {compatibleBotContext,handleSignalRequest} from '../src/lib/algobots-server';

async function main(){
  assert.equal(STRATEGY_BOTS.length,9);assert.equal(new Set(STRATEGY_BOTS.map(v=>v.id)).size,9);
  const clock=Date.now,now=1796386080000;Date.now=()=>now;
  try{
    const row={t:now-3600000,o:100,h:101,l:99,c:100,v:100};
    const input=botInput([row],900,0,.01,'intraday',true,'scope',now,{source:'moex',ticker:'TEST',adjusted:true});input.ids=['test10'];
    let calls=0;
    const load:typeof fetch=async(url)=>{
      calls++;assert.ok(String(url).startsWith('/api/klines?'));assert.ok(String(url).includes('backadjust=1'));
      return Response.json({serverTzOffsetMin:0,candles:[
        {timestamp:now-20000000+10800000,open:100,high:101,low:99,close:100,volume:100},
        {timestamp:now+10800000,open:100,high:101,low:99,close:100,volume:100}]});
    };
    const body=await addBotContext(input,new AbortController().signal,load);
    assert.equal(calls,2);assert.equal(body.contexts?.fourHour.length,1);assert.equal(body.contexts?.hourly.length,1);
    assert.equal(body.contexts?.fourHour[0].t,(now-20000000)/1000,'Moscow wall time becomes UTC');
    await addBotContext(input,new AbortController().signal,load);assert.equal(calls,2,'share native context cache');
    clearBotContext();await addBotContext(input,new AbortController().signal,load);assert.equal(calls,4,'new viewer cannot reuse former provider context');
    const native={hourly:[{...row,t:100}],fourHour:[{...row,t:50}]};
    assert.ok(compatibleBotContext(native,{hourly:[...native.hourly,{...row,t:200}],fourHour:native.fourHour}));
    assert.ok(!compatibleBotContext(native,{hourly:[{...native.hourly[0],v:300}],fourHour:native.fourHour}));
    for(const meta of STRATEGY_BOTS){
      const def=getIndicatorDef(meta.id)!;const params=defaultParams(def);
      const bot={active:{entry:100.21,stop:99.39,side:1,t:row.t/1000,at:row.t/1000+900,exitAt:now/1000+300},
        events:[],rule:'Выход по условию',status:'',dynamicLevel:null,exitKind:'condition' as const};
      const result=def.compute([row],params,{flow:null,intervalMs:meta.id==='test9'?3600000:900000,pricePrecision:2,
        bot:{allowed:true,offsetMs:0,response:{version:'test',evaluatedAt:now/1000,bots:{[meta.id]:bot}}}});
      assert.equal(result.levels?.length,2,'no invented take price');
      assert.ok(result.levels?.[0].label?.includes('100,21'));assert.ok(result.levels?.[1].label?.includes('99,39'));
      assert.ok(!result.levels?.some(l=>l.label?.includes('ТЕЙК')));
    }
    const apiBody={seconds:900,tick:.01,horizon:'intraday',moex:false,bots:['test10'],bars:[{...row,t:row.t/1000}],
      contexts:{hourly:[{...row,t:now/1000}],fourHour:[{...row,t:now/1000}]}};
    let captured:any;
    const response=await handleSignalRequest(new NextRequest('http://localhost/api/algobots/signals',{method:'POST',body:JSON.stringify(apiBody)}),
      async()=>({id:'native-context-test',role:'OWNER'}),async data=>{captured=data;return {bots:{}};},async()=>({}));
    assert.equal(response.status,200);assert.equal(captured.contexts.hourly.length,0);assert.equal(captured.contexts.fourHour.length,0);
  }finally{Date.now=clock;clearBotContext();}
  let methods:string[]=[];
  const transport:typeof fetch=async(url)=>{
    const method=String(url).split('/').at(-1)!;methods.push(method);
    assert.ok(['Futures','TradingSchedules'].includes(method),'no trading methods');
    return Response.json(method==='Futures'?{instruments:[{ticker:'FIXTURE_ONLY',exchange:'MOEX'}]}:
      {exchanges:[{exchange:'MOEX',days:[{date:'2026-12-04T00:00:00Z',isTradingDay:true,startTime:'2026-12-04T04:00:00Z',endTime:'2026-12-04T20:50:00Z'}]}]});
  };
  const days=await runWithMoexKeys({tinkoff:'fixture-never-real',algopack:''},()=>botSessions({source:'moex',ticker:'FIXTURE_ONLY',bots:['test7'],bars:[{t:1796370000}]},transport));
  assert.equal(days['2026-12-04'].isTradingDay,true);assert.deepEqual(methods,['Futures','TradingSchedules']);
  console.log('PASS: nine named bots, native TF fetch/cache/isolation, causal context, precision, no fake take, read-only calendar');
}
void main().catch(e=>{console.error(e);process.exitCode=1;});
