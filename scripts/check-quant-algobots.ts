import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { handleSignalRequest } from '../src/lib/algobots-server';
import { TEST_BOTS,canUseTestBots } from '../src/lib/algobots-policy';
import { botInput,freshBotEvents } from '../src/lib/chart/algobots';
import { getIndicatorDef,defaultParams } from '../src/lib/chart/indicators/registry';

async function main(){
  let calls=0;const run=async()=>{calls++;return {bots:{},evaluatedAt:1};};
  const body={seconds:900,tick:.01,horizon:'intraday',moex:true,bars:[{t:1764586800,o:100,h:101,l:99,c:100,v:1000}]};
  const request=(value:unknown=body)=>new NextRequest('http://localhost/api/algobots/signals',{method:'POST',body:JSON.stringify(value)});
  assert.equal((await handleSignalRequest(request(),async()=>null,run)).status,401);
  for(const role of ['USER','AUTHOR','MODERATOR','admin',undefined]){
    assert.equal(canUseTestBots(role),false);
    assert.equal((await handleSignalRequest(request(),async()=>({id:'user',role}),run)).status,403);
  }
  assert.equal(calls,0);
  for(const role of ['ADMIN','OWNER'])assert.equal((await handleSignalRequest(request(),async()=>({id:role,role}),run)).status,200);
  assert.equal(calls,2,'calculation state is isolated by viewer');
  await handleSignalRequest(request(),async()=>({id:'OWNER',role:'OWNER'}),run);
  assert.equal(calls,2,'same viewer reuses identical closed candles');
  assert.equal((await handleSignalRequest(request(),async()=>({id:'ADMIN',role:'USER'}),run)).status,403,'cached result cannot bypass role revocation');
  assert.equal((await handleSignalRequest(request({...body,seconds:1}),async()=>({id:'OWNER',role:'OWNER'}),run)).status,400);
  const rows=[{t:1764586800000,o:100,h:101,l:99,c:100,v:1000},{t:1764587700000,o:100,h:102,l:99,c:101,v:1200}];
  const input=botInput(rows,900,10800000,.01,'intraday',true,'fixture',rows[1].t-10800000+5000);
  assert.equal(input.body.bars.length,1,'forming candle excluded');
  assert.equal(input.body.bars[0].t,rows[0].t/1000-10800,'MOEX wall clock converted to UTC');
  const changed=botInput([{...rows[0],v:1400},rows[1]],900,10800000,.01,'intraday',true,'fixture',rows[1].t-10800000+5000);
  assert.notEqual(input.fingerprint,changed.fingerprint,'historical corrections invalidate calculation');
  const event={at:100,t:90,side:1,price:100,kind:'entry' as const};
  assert.deepEqual(freshBotEvents(undefined,[event],105),[]);
  assert.equal(freshBotEvents(99,[event],105).length,1);
  assert.deepEqual(freshBotEvents(100,[event],105),[]);
  assert.deepEqual(freshBotEvents(99,[event],300),[]);
  for(const id of TEST_BOTS){
    const def=getIndicatorDef(id)!;assert.equal(def.category,'algobots');
    assert.ok(def.compute(rows,defaultParams(def)).error?.includes('ADMIN'));
    const packet=def.compute(rows,defaultParams(def),{flow:null,intervalMs:id==='test9'?3600000:900000,bot:{allowed:true,offsetMs:0,response:{evaluatedAt:1,version:'test',bots:{[id]:{events:[],active:{entry:100,stop:98,side:1,t:rows[0].t/1000,at:1},rule:'exit',status:'',dynamicLevel:101}}}}});
    assert.equal(packet.levels?.length,3);assert.equal(packet.levels?.[1].value,98);
    assert.ok(packet.levels?.[2].label?.includes('ВЫХОД'));
  }
  // Exercise the actual isolated Python transport, not just a mocked calculator.
  const realBars=Array.from({length:280},(_,i)=>({t:1764586800+i*900,o:100+Math.sin(i/5),c:100+Math.sin((i+1)/5),h:102,l:98,v:1000}));
  const response=await handleSignalRequest(request({...body,bars:realBars}),async()=>({id:'transport',role:'OWNER'}));
  assert.equal(response.status,200,await response.clone().text());
  const payload=await response.json();assert.deepEqual(Object.keys(payload.bots),[...TEST_BOTS]);
  assert.ok(payload.version.includes('4005dfff'));
  console.log('PASS: roles/API/cache revocation, live bars, timestamps, correction, alerts, nine chart overlays');
}
void main().catch(e=>{console.error(e);process.exitCode=1;});
