import assert from "node:assert/strict";
import { buildContinuous, chainSegments, chainRolls, contractRollDay, continuousSymbol, isDatedFortsContract, rollDelta, wallDay, type ChainBar, type ChainContract } from "../src/lib/continuous-futures";
import { continuousLiveLoader } from "../src/lib/continuous-live";
import { resolveMoex } from "../src/lib/moex-resolve";
import { parseQuoteRequests } from "../src/lib/quote-requests";
import { resolveFuturesTicker, buildFamilies, refreshDays, contractBadge, type FortsRaw } from "../src/lib/moex-contracts";
const day="2026-12-01";
const contracts: ChainContract[]=[
 {secid:"BRX6",first:"2026-01-01",expiry:"2026-11-02"},
 {secid:"BRZ6",first:"2026-02-01",expiry:day},
 {secid:"BRF7",first:"2026-03-01",expiry:"2027-01-04"},
 {secid:"BRG7",first:"2026-04-01",expiry:"2027-02-01"},
];
const bar=(d:string,close:number,volume=10):ChainBar=>({timestamp:new Date(d+"T12:00:00").getTime(),open:close,high:close+.1,low:close-.1,close,volume});
async function main(){
 for(const asset of ['AI92','AI95','DJ30','R2000','X5']) for(const rank of [1,2]) assert.deepEqual(continuousSymbol(asset+rank+'!'),{asset,rank});
 assert.equal(parseQuoteRequests('moex:AI921!,moex:AI951!,moex:DJ301!,moex:R20001!,moex:X51!').length,5);
 assert.equal(isDatedFortsContract('92Z6'),true,'Numeric-prefix gasoline contracts are genuine dated futures');
 assert.equal(contractRollDay(contracts[1]),day);
 assert.equal(contractRollDay({secid:"NGZ6",expiry:day}),"2026-12-02","Other futures retain their roll convention");
 assert.equal(contractRollDay({secid:"BRMZ6",expiry:day}),"2026-12-02","Brent mini is a different family");
 assert.equal(chainSegments(contracts,1,"2026-11-30").at(-1)?.contract.secid,"BRZ6");
 assert.equal(chainSegments(contracts,1,day).at(-1)?.contract.secid,"BRF7");
 assert.equal(chainSegments(contracts,2,day).at(-1)?.contract.secid,"BRG7");
 assert.equal(chainRolls(contracts,1,day).at(-1)?.to,"BRF7");
 const prices:Record<string,ChainBar[]>={BRX6:[],BRZ6:[bar("2026-11-30",95.59),bar(day,95.62)],BRF7:[bar("2026-11-30",94),bar(day,94.75)],BRG7:[bar(day,94.2)]};
 const load=async(id:string,_iv:number,from:string,till:string)=>prices[id].filter(b=>wallDay(b.timestamp)>=from&&wallDay(b.timestamp)<=till);
 const req={ticker:"BR1!",interval:"D",limit:2,adjusted:false,today:day};
 const raw=await buildContinuous(contracts,req,load,async(a,b,d)=>rollDelta(prices[a],prices[b],d));
 assert.deepEqual(raw.map(b=>b.close),[95.59,94.75],"Expiry day uses incoming active Brent, not the nearly settled outgoing month");
 const adjusted=await buildContinuous(contracts,{...req,adjusted:true},load,async(a,b,d)=>rollDelta(prices[a],prices[b],d));
 assert.deepEqual(adjusted.map(b=>b.close),[94,94.75]);
 const page=await buildContinuous(contracts,{...req,adjusted:true,to:new Date("2026-11-30T23:59:59").getTime(),limit:1},load,async(a,b,d)=>rollDelta(prices[a],prices[b],d));
 assert.deepEqual(page,adjusted.slice(0,1),"Scroll-back uses the identical adjustment anchor");
 // Native intraday live rows must enter before aggregateChain, so OHLCV is real and not duplicated.
 const native=[{...bar(day,94),timestamp:new Date(day+"T12:00:00").getTime(),volume:2}];
 const fresh={...bar(day,95),timestamp:new Date(day+"T12:01:00").getTime(),volume:3};
 let calls=0;
 const withLive=continuousLiveLoader(async()=>native,{today:day,realtime:true},async(id,iv,rows)=>{calls++;assert.equal(id,"BRF7");assert.equal(iv,1);return [...rows,fresh];});
 const live=await buildContinuous(contracts,{...req,interval:"15",limit:1},withLive,async()=>0);
 assert.equal(live.at(-1)?.close,95);assert.equal(live.at(-1)?.volume,5);assert.equal(calls,1);
 for(const r of [{today:day,realtime:false},{today:day,realtime:true,to:fresh.timestamp}]){
  const loader=continuousLiveLoader(async()=>native,r,async()=>{throw Error("Should not fetch live for guests/history");});
  assert.deepEqual(await loader("BRF7",1,day,day),native);
 }
 const historical=continuousLiveLoader(async()=>native,{today:day,realtime:true},async()=>{throw Error("Must not patch outgoing segments");});
 assert.deepEqual(await historical("BRZ6",1,"2026-11-01","2026-11-30"),native);
 const globalState=globalThis as any;
 const old=globalState.__fomoForts;
 // Exercise the real quote resolver against a warm cached expiry-day catalogue.
 const rows:FortsRaw[]=contracts.slice(1).map(c=>({secid:c.secid,board:"RFUD",shortname:c.secid,secname:c.secid,asset:"BR",lastTrade:c.expiry,sectype:"BR",lot:10,decimals:2,minstep:.01}));
 const families=buildFamilies(rows,day);
 globalState.__fomoForts=old; // module already captured its state; use the initialized cache object below
 const state=globalState.__fomoForts;
 const saved=state.cache;
 const savedNow=Date.now;
 Date.now=()=>Date.parse(day+"T12:00:00Z");
 state.cache={at:Date.now(),families,bySecid:new Map(families.flatMap((f:any)=>f.contracts.map((c:any)=>[c.secid,c])))};
 try {
  const refreshed=refreshDays(families[0]);
  assert.equal(refreshed.contracts.find(c=>c.secid==="BRF7")?.order,1);
  assert.equal(contractBadge(refreshed.contracts.find(c=>c.secid==="BRZ6")!),"экспирация");
  assert.equal((await resolveFuturesTicker("BR1!"))?.secid,"BRF7");
  assert.equal((await resolveFuturesTicker("BR2!"))?.secid,"BRG7");
  assert.equal((await resolveFuturesTicker("BR"))?.secid,"BRF7");
  assert.equal((await resolveFuturesTicker("BRZ6"))?.secid,"BRZ6","Explicit dated contracts are never silently changed");
  const cache=(globalThis as any).__fomoMoexRes.cache;
  const previous=cache.get("BR");
  Date.now=()=>Date.parse(day+"T00:00:01+03:00");state.cache.at=Date.now();
  cache.set("BR",{at:Date.parse("2026-11-30T23:59:59+03:00"),r:{secid:"BRZ6",requested:"BR",engine:"futures",market:"forts",board:"RFUD",classCode:"SPBFUT",group:"future",auto:true}});
  try{assert.equal((await resolveMoex("BR"))?.secid,"BRF7","A warm generic-symbol cache must roll at Moscow midnight");}
  finally{if(previous)cache.set("BR",previous);else cache.delete("BR");}
 }finally{state.cache=saved;Date.now=savedNow;}
 console.log("PASS: Brent expiry-day ranks, quote/chain agreement, B-ADJ paging, native live OHLCV, guest/history isolation, exact contracts");
}
main().catch(e=>{console.error(e);process.exitCode=1});
