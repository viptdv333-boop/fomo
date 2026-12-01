import assert from 'node:assert/strict';
import { getFortsFamilies, resolveFuturesTicker, mskDate } from '../src/lib/moex-contracts';
import { chainSegments, nextDay } from '../src/lib/continuous-futures';
import { resolveMoex } from '../src/lib/moex-resolve';
async function main(){
 if(!process.argv.includes('--live')){console.log('Use --live to audit all current MOEX futures rollovers');return;}
 const families=await getFortsFamilies();assert.ok(families.length>50);
 const state=(globalThis as any).__fomoForts, saved=state.cache, realNow=Date.now;
 let pairs=0,boundaries=0;const current=[];
 try{
 for(const f of families){
  const dated=f.contracts.filter(c=>c.expiry).sort((a,b)=>a.expiry!.localeCompare(b.expiry!));
  if(dated.length<2)continue;
  const contracts=dated.map(c=>({secid:c.secid,first:'2020-01-01',expiry:c.expiry!}));
  const dates=[mskDate(realNow()),...dated.slice(0,-1).flatMap(c=>[nextDay(c.expiry!,-1),c.expiry!,nextDay(c.expiry!,1)])];
  for(const day of new Set(dates)){
   Date.now=()=>Date.parse(day+'T00:00:00+03:00');state.cache={...saved,at:Date.now()};
   const active=dated.filter(c=>f.asset==='BR'?c.expiry!>day:c.expiry!>=day);
   for(const rank of [1,2] as const){
    const symbol=f.asset+rank+'!';const q=await resolveFuturesTicker(symbol);
    assert.equal(q?.secid,active[rank-1]?.secid,symbol+' quote at '+day);
    if(active[rank-1]){
     const segment=chainSegments(contracts,rank,day).at(-1);
     assert.equal(segment?.contract.secid,q?.secid,symbol+' chart/quote agreement at '+day);
     assert.ok(segment!.from<=day&&segment!.till===day,symbol+' current segment covers rollover date');
    }
    boundaries++;
   }
  }
  Date.now=realNow;state.cache=saved;
  const q=await resolveFuturesTicker(f.asset+'1!');
  current.push({asset:f.asset,front:q?.secid,next:(await resolveFuturesTicker(f.asset+'2!'))?.secid});pairs++;
 }
 console.log(JSON.stringify({families:families.length,continuousFamilies:pairs,symbols:pairs*2,rolloverAssertions:boundaries,sample:current.filter(x=>['BR','NG','GL','GOLD','SILV','Si','SBRF','COCOA','NASD','MIX'].includes(x.asset))}));
 }finally{Date.now=realNow;state.cache=saved;}
}
main().catch(e=>{console.error(e);process.exitCode=1});
