import assert from 'node:assert/strict';
import {NextRequest} from 'next/server';
import {strategyDefaults,strategyConfig,strategyConfigError,strategyFields,strategyParamKey,unusedStrategyParams,type StrategyId} from '../src/lib/chart/strategy-config';
import {getIndicatorDef,defaultParams} from '../src/lib/chart/indicators/registry';
import {handleSignalRequest} from '../src/lib/algobots-server';
import {botInput} from '../src/lib/chart/algobots';
async function main(){
  const ids=Array.from({length:8},(_,i)=>'test'+(i+2)) as StrategyId[];
  for(const id of ids){const def=getIndicatorDef(id)!,p=defaultParams(def);assert.deepEqual(strategyConfig(id,p),strategyDefaults(id));
    for(const f of strategyFields(id)){const key=strategyParamKey(f.key);assert.ok(def.params.some(x=>x.key===key),id+':'+key);assert.equal(def.paramLabels?.[key],f.label);}
    assert.equal(strategyConfigError(id,strategyDefaults(id)),'');
    assert.ok(strategyConfigError(id,{...strategyDefaults(id),unknown:1}));
    assert.ok(unusedStrategyParams(id,{...p,strategyStopMode:'atr'}).includes('strategyStopLookback'));
  }
  const nowOriginal=Date.now;let now=1796386080000;Date.now=()=>now;
  try{
    const bars=Array.from({length:250},(_,i)=>({t:now/1000-(250-i)*900,o:100,h:101,l:99,c:100,v:100}));
    const strategies=Object.fromEntries(ids.map(id=>[id,strategyDefaults(id)]));
    const body={bars,strategies,seconds:900,tick:.01,horizon:'intraday',moex:false,bots:ids};
    const request=(data:unknown)=>new NextRequest('http://localhost/api/algobots/signals',{method:'POST',body:JSON.stringify(data)});
    const captured:any[]=[];const run=async(value:unknown)=>{captured.push(value);return {bots:{},evaluatedAt:now/1000};};
    const user=async()=>({id:'strategy-config-check',role:'OWNER'});
    assert.equal((await handleSignalRequest(request(body),user,run,async()=>({}))).status,200);
    const altered={...strategies,test3:{...strategies.test3,rsiPeriod:5}};now+=3000;
    assert.equal((await handleSignalRequest(request({...body,strategies:altered}),user,run,async()=>({}))).status,200);
    assert.equal(captured.at(-1)._resume,undefined,'parameter change must discard old virtual trade');
    assert.equal(captured.at(-1).strategies.test3.rsiPeriod,5);
    for(const value of [{test3:{rsiPeriod:1.5}},{test4:{bbPeriod:0}},{test9:{momentumExitAtr:2}},{test7:{unknown:true}},{test11:{}}]){
      now+=3000;assert.equal((await handleSignalRequest(request({...body,strategies:value}),user,run,async()=>({}))).status,400);
    }
    const a=botInput(bars.map(b=>({...b,t:b.t*1000})),900,0,.01,'intraday',false,'identity',now,{strategies});
    const b=botInput(bars.map(b=>({...b,t:b.t*1000})),900,0,.01,'intraday',false,'identity',now,{strategies:altered});
    assert.notEqual(a.fingerprint,b.fingerprint);
    assert.equal((await handleSignalRequest(request(body),async()=>({id:'other',role:'USER'}),run,async()=>({}))).status,403);
  }finally{Date.now=nowOriginal;}
  console.log('PASS eight strategies: real controls/labels/defaults, conditional fields, strict validation, request fingerprints and parameter-specific API/cache/resume isolation');
}
void main().catch(e=>{console.error(e);process.exitCode=1});
