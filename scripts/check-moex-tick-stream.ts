import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import {MOEX_STREAM_TICKER,SecondBook,parseTrade,moexSecondsOn,windowSince,WINDOW_MS} from "../src/lib/moex-seconds";

function moduleCode(file:string):string {
  const source=readFileSync(file,"utf8"),ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true);
  let out="",end=0;
  for(const n of ast.statements) if(ts.isImportDeclaration(n)) {out+=source.slice(end,n.getFullStart());end=n.end;}
  out+=source.slice(end);
  return ts.transpileModule(out.replace(/^export /gm,""),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
}
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
async function main(){
  for(const ticker of ["PLD1!","GOLD1!","SILV2!","BR1!","NG1!","NG2!","Si1!","PDZ6","SBER"]) assert.ok(MOEX_STREAM_TICKER.test(ticker),ticker);
  for(const ticker of ["PLD3!","PLD1!<script>","","A".repeat(40)]) assert.equal(MOEX_STREAM_TICKER.test(ticker),false,ticker);
  let historyLoads=0,historyRequests=0;
  const emitted:{rooms:string[];event:string;data:any}[]=[],timers:(()=>void)[]=[];
  const families:Record<string,string>={"PLD1!":"PDZ6","NG1!":"NGZ6","BR1!":"BRZ6","GOLD1!":"GDZ6","SILV1!":"SVZ6","MIX1!":"MXZ6"};
  const ctx=vm.createContext({MOEX_STREAM_TICKER,SecondBook,parseTrade,moexSecondsOn,windowSince,WINDOW_MS,Date,
    process:{env:{TINKOFF_TOKEN:"test-token"}},
    resolveMoex:async(ticker:string)=>({secid:families[ticker]??ticker,classCode:"SPBFUT",group:"future"}),
    setTimeout:(f:()=>void)=>{timers.push(f);return 1;},clearTimeout:()=>{},console,
  });
  vm.runInContext(moduleCode("server/moex-trades.ts")+'\nglobalThis.testManager=new MoexSeconds();',ctx);
  const manager=ctx.testManager as any;
  manager.syncStream=()=>{};
  manager.instrument=async(secid:string)=>({uid:secid,figi:"",lot:1});
  manager.load=async(inst:any)=>{historyLoads++;inst.ok=true;return true;};
  manager.call=async()=>{historyRequests++;return {status:200,data:{trades:[]}};};
  manager.attach({to:(room:string)=>{const rooms=[room];const target={to:(next:string)=>{rooms.push(next);return target;},emit:(event:string,data:any)=>emitted.push({rooms,event,data})};return target;}});
  const socket=(id:string)=>({id,connected:true,join:()=>{},leave:()=>{}});
  const chart=socket("chart"),list=socket("list");
  const snapshot=await manager.subscribe(chart,"PLD1!");
  assert.equal(snapshot.ok,true,"PLD1! must reach the exchange subscription, not fall back to REST");
  assert.equal(snapshot.key,"PDZ6_SPBFUT");
  const tickers=["PLD1!","PDZ6","NG1!","BR1!","GOLD1!","SILV1!","MIX1!"];
  const watch=await manager.watchQuotes(list,tickers);
  assert.equal(watch.items.length,7);
  assert.ok(watch.items.every((x:any)=>x.key),"the whole list is subscribed beyond the three chart-history limit");
  assert.equal(historyLoads,1,"watching seven rows must not download seven hours of historical tape");
  const quoteOnly=manager.insts.get("NGZ6_SPBFUT");
  await manager.fill(quoteOnly);
  assert.equal(historyRequests,0,"quote-only subscriptions never request tape history");
  const at=Date.now()-10;
  const trade=(ms:number,p:number)=>({instrumentUid:"PDZ6",time:new Date(ms).toISOString(),price:{units:String(p),nano:0},quantity:"1",direction:"TRADE_DIRECTION_BUY"});
  manager.onTrade(trade(at,100));manager.onTrade(trade(at+1,101));manager.onTrade(trade(at+2,102));
  const ticks=emitted.filter(x=>x.event==="moex_quote");
  assert.deepEqual(ticks.map(x=>x.data.price),[100,101,102],"every trade is sent before the 250 ms candle timer fires");
  assert.ok(ticks.every(x=>x.rooms.includes("sec_PDZ6_SPBFUT")&&x.rooms.includes("moex_quote_PDZ6_SPBFUT")),"the chart and list receive the same trade");
  assert.equal(emitted.filter(x=>x.event==="seconds_bars").length,0);
  manager.onTrade(trade(at+2,102));manager.onTrade(trade(at-1,99));
  assert.equal(emitted.filter(x=>x.event==="moex_quote").length,3,"duplicates and out-of-order historical trades cannot move last price backwards");
  (ctx.process as any).env.TINKOFF_TOKEN="";
  await manager.watchQuotes(list,[]);
  assert.equal(manager.insts.get("PDZ6_SPBFUT").subs.has("chart"),true,"unwatching the list leaves the chart subscribed");
  assert.equal(manager.insts.get("PDZ6_SPBFUT").quoteSubs.size,0,"cleanup works even while the data token is unavailable");
  manager.dropSocket(chart.id);
  assert.equal(manager.insts.get("PDZ6_SPBFUT").subs.size,0);

  const handlers=new Map<string,Set<Function>>(),requests:string[][]=[],published:any[]=[],docEvents=new Map<string,Function>();
  const fakeSocket={connected:true,
    on:(event:string,f:Function)=>{if(!handlers.has(event))handlers.set(event,new Set());handlers.get(event)!.add(f);},
    off:(event:string,f:Function)=>handlers.get(event)?.delete(f),
    timeout:()=>({emit:(_event:string,payload:any,ack:Function)=>{requests.push(payload.tickers);ack(null,{ok:true,items:payload.tickers.map((ticker:string)=>({ticker,key:`${families[ticker]??ticker}_SPBFUT`}))});}}),
  };
  const client=vm.createContext({getSocket:()=>fakeSocket,MOEX_STREAM_TICKER,publishLiveQuote:(q:any)=>published.push(q),
    document:{hidden:false,addEventListener:(e:string,f:Function)=>docEvents.set(e,f),removeEventListener:(e:string)=>docEvents.delete(e)},
    setTimeout:()=>1,clearTimeout:()=>{},console,
  });
  vm.runInContext(moduleCode("src/lib/chart/moex-quotes-client.ts")+'\nglobalThis.watch=watchMoexQuotes;',client);
  const stopA=(client.watch as Function)(["PLD1!","PDZ6"],"u");
  const stopB=(client.watch as Function)(["NG1!"],"u");
  assert.deepEqual([...requests.at(-1)!],["PLD1!","PDZ6","NG1!"],"independent list components share one union subscription");
  for(const fn of handlers.get("moex_quote")??[])fn({key:"PDZ6_SPBFUT",price:102,time:at});
  assert.deepEqual(published.map(q=>q.ticker),["PLD1!","PDZ6"],"a raw trade updates every alias without waiting for a quote poll");
  stopA();assert.deepEqual([...requests.at(-1)!],["NG1!"],"closing one list cannot unsubscribe another");
  stopB();assert.equal(requests.at(-1)!.length,0);assert.equal(handlers.get("moex_quote")!.size,0);assert.equal(docEvents.size,0);
  const chartText=readFileSync("src/components/chart/TradingChart.tsx","utf8");
  const chartAst=ts.createSourceFile("chart.tsx",chartText,ts.ScriptTarget.Latest,true);
  let tickCode="";
  const find=(n:ts.Node)=>{if(ts.isVariableDeclaration(n)&&n.name.getText(chartAst)==="tick"&&n.initializer)tickCode=n.initializer.getText(chartAst);ts.forEachChild(n,find);};find(chartAst);
  assert.ok(tickCode);
  let frames=0;
  const frameCtx=vm.createContext({acc:null,frame:undefined,latestTradeAt:0,latestPrice:0,flush:()=>{},Date,requestAnimationFrame:()=>{frames++;return 1;}});
  vm.runInContext(ts.transpileModule('globalThis.tick='+tickCode,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,frameCtx);
  (frameCtx.tick as Function)(100,100,100,0,10000);(frameCtx.tick as Function)(101,101,101,0,10001);
  (frameCtx.tick as Function)(99,101,99,5,9000);
  assert.equal((frameCtx.acc as any).price,101,"batched candle data cannot overwrite a later individual trade");
  assert.equal((frameCtx.acc as any).at,10001);assert.equal((frameCtx.acc as any).vol,5);
  assert.equal(frames,1,"all incoming trades are processed; drawing waits only for the next display frame");
  await flush();
  console.log("PASS MOEX ticks: all continuous symbols, per-trade delivery, list/chart sharing, no quote history, alias updates and cleanup.");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
