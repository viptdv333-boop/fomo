import assert from 'node:assert/strict';
import {NextRequest} from 'next/server';
import {ELDER_DEFAULTS,ELDER_PARAMS,elderConfig,elderConfigError,elderSeconds} from '../src/lib/chart/elder-config';
import {getIndicatorDef,defaultParams} from '../src/lib/chart/indicators/registry';
import {botInput} from '../src/lib/chart/algobots';
import {addBotContext,clearBotContext} from '../src/lib/chart/algobot-context';
import {handleSignalRequest} from '../src/lib/algobots-server';

async function main(){
  const def=getIndicatorDef('test10')!,params=defaultParams(def);
  assert.deepEqual(elderConfig(params),ELDER_DEFAULTS);
  assert.equal(ELDER_PARAMS.length,13);
  for(const p of ELDER_PARAMS)assert.ok(def.params.some(x=>x.key===p.key),'missing settings control '+p.key);
  assert.match(def.title({...params,elderTrendTf:'W',elderPullbackTf:'D',elderEntryTf:'240'}),/1Н.*1Д.*4ч/);
  assert.ok(elderConfigError({...ELDER_DEFAULTS,macdFast:26}));
  assert.ok(elderConfigError({...ELDER_DEFAULTS,entryTf:'60'}));
  assert.equal(elderConfigError({...ELDER_DEFAULTS,trendTf:'W',pullbackTf:'D',entryTf:'240'}),'');

  const originalClock=Date.now;let now=1796386080000;Date.now=()=>now;
  try{
    const chart=[{t:now-900000,o:100,h:101,l:99,c:100,v:100}];
    const config={...ELDER_DEFAULTS,trendTf:'D',pullbackTf:'240',entryTf:'60',macdFast:7,macdSlow:20,macdSignal:6,forcePeriod:4,atrPeriod:7,atrMultiplier:2,stopTicks:3} as const;
    const input=botInput(chart,900,0,.01,'swing',false,'fixture',now,{source:'bybit',ticker:'BTCUSDT',elder:config});input.ids=['test10'];
    const intervals:string[]=[];
    const load:typeof fetch=async url=>{
      const tf=new URL(String(url),'http://localhost').searchParams.get('interval')!;intervals.push(tf);
      const seconds=elderSeconds(tf as typeof config.trendTf);
      return Response.json({candles:[{timestamp:now-seconds*1000-1000,open:100,high:102,low:99,close:tf==='60'?101:100,volume:100},
        {timestamp:now,open:100,high:101,low:99,close:100,volume:100}]});
    };
    clearBotContext();const native=await addBotContext(input,new AbortController().signal,load);
    assert.deepEqual(intervals.sort(),['240','60','D']);assert.equal(native.seconds,3600);
    assert.equal(native.bars.length,1);assert.equal(native.bars[0].c,101,'use native entry TF candles rather than the open chart bars');
    assert.deepEqual(native.elder,config);assert.equal(native.contexts?.fourHour.length,1);
    await addBotContext(input,new AbortController().signal,load);assert.equal(intervals.length,3,'all three screens share bounded native data cache');
    for(const [key,value] of Object.entries(config)){
      const altered={...config,[key]:typeof value==='number'?value+1:String(value)+'changed'};
      assert.notEqual(botInput(chart,900,0,.01,'swing',false,'fixture',now,{source:'bybit',ticker:'BTCUSDT',elder:altered as typeof config}).fingerprint,input.fingerprint,key+' must affect the calculation identity');
    }
    const events=[{t:now/1000-600,at:now/1000-600,side:1,price:100,kind:'entry' as const}];
    const result=def.compute(chart,params,{flow:null,intervalMs:900000,bot:{allowed:true,offsetMs:0,response:{version:'test',evaluatedAt:0,bots:{test10:{active:null,events,rule:'exit',status:'',dynamicLevel:null}}}}});
    assert.deepEqual((result.extra as {indices:number[]}).indices,[0],'cross-TF event belongs to its containing chart candle');
    const gap=def.compute([{...chart[0],t:chart[0].t-86400000}],params,{flow:null,intervalMs:900000,bot:{allowed:true,offsetMs:0,response:{version:'test',evaluatedAt:0,bots:{test10:{active:null,events,rule:'exit',status:'',dynamicLevel:null}}}}});
    assert.deepEqual((gap.extra as {indices:number[]}).indices,[-1],'do not map a signal across a session gap');

    const bars=Array.from({length:250},(_,i)=>({t:now/1000-(250-i)*900,o:100,h:101,l:99,c:100,v:100}));
    const body={seconds:900,tick:.01,horizon:'intraday',moex:false,bots:['test10'],bars,elder:{...ELDER_DEFAULTS},contexts:{fourHour:[],hourly:[]}};
    const request=(data:unknown)=>new NextRequest('http://localhost/api/algobots/signals',{method:'POST',body:JSON.stringify(data)});
    const captured:any[]=[];
    const run=async(value:unknown)=>{captured.push(value);return {bots:{},evaluatedAt:now/1000};};
    const user=async()=>({id:'elder-config-check',role:'OWNER'});
    assert.equal((await handleSignalRequest(request(body),user,run,async()=>({}))).status,200);
    now+=3000;
    assert.equal((await handleSignalRequest(request({...body,elder:{...body.elder,atrMultiplier:2}}),user,run,async()=>({}))).status,200);
    assert.equal(captured[1].elder.atrMultiplier,2);
    assert.equal(captured[1]._resume,undefined,'changed stop parameters cannot resume the previous virtual trade');
    for(const patch of [{macdFast:30},{forcePeriod:1.5},{trendTf:'60'},{atrMultiplier:0}]){
      now+=3000;assert.equal((await handleSignalRequest(request({...body,elder:{...body.elder,...patch}}),user,run,async()=>({}))).status,400);
    }
    now+=3000;assert.equal((await handleSignalRequest(request({...body,seconds:3600}),user,run,async()=>({}))).status,422);
    now+=3000;
    const weekly={...ELDER_DEFAULTS,trendTf:'W',pullbackTf:'D',entryTf:'240'};
    assert.equal((await handleSignalRequest(request({...body,seconds:14400,elder:weekly,contexts:{
      fourHour:[{...bars[0],t:now/1000-100000}],hourly:[{...bars[0],t:now/1000-10000}]}}),user,run,async()=>({}))).status,200);
    const filtered=captured.at(-1);assert.equal(filtered.contexts.fourHour.length,0);assert.equal(filtered.contexts.hourly.length,0,'filter forming context using the selected periods');
  }finally{Date.now=originalClock;clearBotContext();}
  console.log('PASS configurable Elder: all controls, custom native 3-TF loading/cache, fingerprints, cross-TF drawing, API validation, causal weekly contexts and no stale trade resume');
}
void main().catch(error=>{console.error(error);process.exitCode=1});
