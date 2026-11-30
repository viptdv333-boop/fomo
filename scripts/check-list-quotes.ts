import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import {parseQuoteRequests,quoteRequestBatches,LIST_QUOTE_POLL_MS} from "../src/lib/quote-requests";
import {publishLiveQuote,subscribeLiveQuotes,liveQuoteKey,currentLiveQuote,withLiveQuote,listQuoteTime,newerListQuote,sameListQuote,type ListQuote} from "../src/lib/chart/live-quotes";
import {delayedNow} from "../src/lib/chart/algopack/delayed";
import {quoteDay,withDailyChange} from "../src/lib/moex-daily-reference";

assert.deepEqual(parseQuoteRequests("yahoo:NG=F,yahoo:GC=F,moex:PLD1!,moex:PDZ6,forex:EURUSD,yahoo:^GSPC"),[
  {source:"yahoo",ticker:"NG=F"},{source:"yahoo",ticker:"GC=F"},{source:"moex",ticker:"PLD1!"},{source:"moex",ticker:"PDZ6"},{source:"forex",ticker:"EURUSD"},{source:"yahoo",ticker:"^GSPC"},
]);
assert.equal(parseQuoteRequests("fmp:NGUSD,yahoo:<script>,moex:PDZ6:extra,constructor:X").length,0);
assert.equal(parseQuoteRequests("moex:PDZ6,moex:PDZ6").length,1);
assert.deepEqual(quoteRequestBatches("moex:PDZ6,instaforex:XAUUSD,yahoo:NG=F,moex:PLD1!"),["moex:PDZ6,moex:PLD1!","instaforex:XAUUSD","yahoo:NG=F"]);
assert.deepEqual(quoteRequestBatches(Array.from({length:81},(_,i)=>`moex:T${i}`).join(",")).map(x=>x.split(",").length),[80,1]);

const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function declaration(file:string,name:string):string {
  const source=readFileSync(file,"utf8"),ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const node=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name)!;
  assert.ok(node,name);
  return ts.transpileModule(node.getText(ast).replace(/^export /,""),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
}
function chartTickProducer(name="flush"):string {
  const source=readFileSync("src/components/chart/TradingChart.tsx","utf8"),ast=ts.createSourceFile("chart.tsx",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  let producer:ts.Expression|undefined;
  const visit=(n:ts.Node)=> {
    if(ts.isVariableDeclaration(n) && n.name.getText(ast)===name && n.initializer?.getText(ast).includes("publishLiveQuote")) producer=n.initializer;
    ts.forEachChild(n,visit);
  };
  visit(ast);assert.ok(producer,"the accepted chart tick must be wired to the list");
  return ts.transpileModule(`(${producer.getText(ast)})()`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
}

async function main(){
  let state:Record<string,ListQuote>={},cleanup:()=>void=()=>{},poll:()=>void=()=>{};
  const requests:{url:string;signal:AbortSignal;resolve:(r:unknown)=>void}[]=[];
  const listeners=new Map<string,()=>void>();
  const ctx=vm.createContext({
    useSession:()=>({data:null}),watchMoexQuotes:()=>()=>{},
    useState:()=>[state,(fn:(p:typeof state)=>typeof state)=>{state=fn(state);}],
    useMemo:(fn:()=>unknown)=>fn(),useEffect:(fn:()=>()=>void)=>{cleanup=fn();},
    quoteRequestBatches,LIST_QUOTE_POLL_MS,subscribeLiveQuotes,liveQuoteKey,currentLiveQuote,withLiveQuote,listQuoteTime,newerListQuote,sameListQuote,
    qKey:(i:{source:string;dataTicker:string})=>`${i.source}:${i.dataTicker}`,
    AbortController,Date,document:{hidden:false,addEventListener:(k:string,f:()=>void)=>listeners.set(k,f),removeEventListener:(k:string)=>listeners.delete(k)},
    setInterval:(f:()=>void,ms:number)=>{assert.equal(ms,2000);poll=f;return 1;},clearInterval:()=>{},
    setTimeout:()=>2,clearTimeout:()=>{},
    fetch:(url:string,opts:{signal:AbortSignal})=>new Promise(resolve=>requests.push({url,signal:opts.signal,resolve})),
  });
  vm.runInContext(declaration("src/components/chart/RightPanel.tsx","useBatchQuotes")+'\nglobalThis.hook=useBatchQuotes;',ctx);
  (ctx.hook as Function)([{source:"moex",dataTicker:"PDZ6"},{source:"instaforex",dataTicker:"XAUUSD"}],true);
  assert.equal(requests.length,2,"provider requests start independently");
  const reply=(i:number,data:unknown)=>requests[i].resolve({ok:true,json:async()=>data});
  reply(0,{"moex:PDZ6":{price:100,change:5,changePercent:5/95*100,time:new Date(Date.now()-2000).toISOString()}});
  await flush();
  assert.equal(state["moex:PDZ6"].price,100,"MOEX is displayed while the other provider is still waiting");
  const tickAt=Date.now();
  let historyDelayed=true,quoteDelayed=true;
  // Exercise the actual chart producer, including the continuous/exact-contract aliases.
  const chartContext=vm.createContext({
    frame:undefined,acc:{price:102,hi:102,lo:102,vol:1,at:tickAt},stopped:false,
    engineRef:{current:{getCandles:()=>[{t:1,c:100,h:100,l:100,v:0}],upsertCandle:()=>{}}},
    dataKeyRef:{current:"PDZ6"},dataKey:"PDZ6",badQuoteRef:{current:0},
    gateQuote:()=>({accept:true,pending:0}),shiftRef:{current:{tzMs:0,offsetMs:0}},
    liveTarget:()=>({kind:"same",t:1}),mergeQuote:(_last:unknown,t:number,c:number)=>({t,c,h:c,l:c,v:0}),
    liveMemoRef:{current:null},remember:()=>null,tickAtRef:{current:0},
    realtimeTailRef:{current:{key:"",at:0}},setCandlesDelayed:(v:boolean)=>{historyDelayed=v;},setQuoteDelayedMark:(v:boolean)=>{quoteDelayed=v;},
    liveTickers:new Set(["PLD1!","PDZ6"]),source:"moex",ticker:"PLD1!",iv:"15",
    publishLiveQuote,tabQuoteRef:{current:()=>{}},lastInd:0,refreshInd:()=>{},Date,
  });
  vm.runInContext(chartTickProducer(),chartContext);
  assert.equal(historyDelayed,false,"a real-time trade clears a delayed history badge");
  assert.equal(quoteDelayed,false,"a real-time trade clears a stale ISS quote badge");
  const delayedBar=tickAt-16*60000,offset=3*3600000;
  assert.equal(delayedNow("moex",true,delayedBar+offset,offset,"15",tickAt),true,"ISS alone remains honestly labelled delayed");
  assert.equal(delayedNow("moex",true,delayedBar+offset,offset,"15",tickAt,tickAt-1000),false,"an old history refresh does not restore the badge over live trades");
  assert.equal(delayedNow("moex",true,delayedBar+offset,offset,"15",tickAt,tickAt-30*60000),true,"newer delayed data after a real-time outage still shows the badge");
  let staleBadgeWrites=0;
  const stalePollContext=vm.createContext({
    stopped:false,quoteBusy:false,engineRef:{current:{}},document:{hidden:false},dataKeyRef:{current:"PDZ6"},dataKey:"PDZ6",continuous:false,
    tickAtRef:{current:0},refCloseRef:{current:0},source:"moex",ticker:"PLD1!",Date,
    realtimeTailRef:{current:{key:"PDZ6",at:tickAt}},quoteMoment:(trade:number)=>trade,
    fetch:async()=>({ok:true,json:async()=>({price:99,delayed:true,lagSec:900,tradeTime:new Date(tickAt-900000).toISOString()})}),
    setQuoteDelayedMark:()=>{staleBadgeWrites++;},
  });
  await vm.runInContext(chartTickProducer("pollQuote"),stalePollContext);
  assert.equal(staleBadgeWrites,0,"a rejected stale ISS response must not turn on the delayed badge");
  assert.equal(stalePollContext.quoteBusy,false);
  assert.equal(state["moex:PDZ6"].price,102,"the accepted chart tick updates the list synchronously");
  assert.equal(state["moex:PDZ6"].change,7,"session change follows the same previous close");
  publishLiveQuote({source:"yahoo",ticker:"PDZ6",price:1,time:tickAt});
  assert.equal(state["moex:PDZ6"].price,102,"equal labels on different venues never overwrite each other");
  publishLiveQuote({source:"moex",ticker:"PDZ6",price:101,time:tickAt-1000});
  assert.equal(state["moex:PDZ6"].price,102,"older ticks are ignored");
  poll();
  assert.equal(requests.length,3,"a stuck provider does not prevent MOEX's next refresh or duplicate its own request");
  reply(2,{"moex:PDZ6":{price:101,change:6,changePercent:0,time:new Date(tickAt-1000).toISOString()}});
  await flush();
  assert.equal(state["moex:PDZ6"].price,102,"a slower REST answer cannot roll back the chart's newer price");
  assert.equal(currentLiveQuote("moex:PDZ6",tickAt+7000),undefined,"REST can resume after a stream outage");
  // The observed production failure: ISS reports today's SYSTIME with a 15-minute-old trade.
  // Reproduce a quiet stream beyond the six-second freshness window, not only a busy stream.
  ctx.currentLiveQuote=()=>undefined;
  poll();
  reply(3,{"moex:PDZ6":{price:99,change:4,changePercent:0,time:new Date(tickAt+8000).toISOString(),tradeTime:new Date(tickAt-900000).toISOString(),lagSec:908,delayed:true}});
  await flush();
  assert.equal(state["moex:PDZ6"].price,102,"a newer response clock cannot overwrite the latest trade, even after stream freshness expires");
  poll();
  reply(4,{"moex:PDZ6":{price:103,change:8,changePercent:0,time:new Date(tickAt+9000).toISOString(),delayed:false}});
  await flush();
  assert.equal(state["moex:PDZ6"].price,103,"a genuinely newer REST trade heals the quiet stream");
  cleanup();
  assert.ok(requests[1].signal.aborted,"unmount cancels pending requests");
  assert.equal(listeners.size,0);
  reply(1,{"instaforex:XAUUSD":{price:2000,change:1,changePercent:0}});
  await flush();
  assert.equal(state["instaforex:XAUUSD"],undefined,"late answers cannot update an unmounted list");
  publishLiveQuote({source:"moex",ticker:"PDZ6",price:105,time:tickAt+1000});
  assert.equal(state["moex:PDZ6"].price,103,"the live listener is removed too");

  const fallback={price:99,change:4,changePercent:0,volume:1,time:new Date(tickAt+8000).toISOString(),tradeTime:new Date(tickAt-900000).toISOString(),lagSec:908};
  const fallbackContext=vm.createContext({quoteScope:()=>"test",cache:new Map(),cachedDailyReference:()=>null,loadDailyReference:async()=>null,quoteDay:()=>"2026-11-30",withDailyChange:(q:unknown)=>q,getShareTickers:async()=>new Set(),continuousSymbol:()=>false,resolveMoex:async()=>({secid:"PDZ6",classCode:"SPBFUT"}),resolveUid:async()=>"uid",fillFromTinkoff:async()=>{},issQuote:async()=>fallback});
  const moexCode=declaration("src/lib/quotes.ts","normalizeMoexQuote")+declaration("src/lib/quotes.ts","fetchMoex")+'\nglobalThis.load=fetchMoex;';
  vm.runInContext(moexCode,fallbackContext);
  const delayed=(await (fallbackContext.load as Function)(["PDZ6"],true)).get("PDZ6");
  assert.equal(delayed.delayed,true,"the batch API must mark the ISS fallback as delayed");
  assert.equal(delayed.tradeTime,fallback.tradeTime,"the last trade's time must survive the batch API");
  assert.equal(listQuoteTime(delayed),tickAt-900000);
  const referenceContext=vm.createContext({
    quoteScope:()=>"test",cache:new Map(),cachedDailyReference:()=>({previousClose:159.9,previousCloseDay:"2026-11-27",changeDay:"2026-11-30"}),
    getShareTickers:async()=>new Set(["SPBE"]),resolveMoex:async()=>({secid:"SPBE",classCode:"TQBR"}),resolveUid:async()=>"uid-spbe",
    fillFromTinkoff:async(out:Map<string,unknown>)=>out.set("SPBE",{price:158.5,change:-1.7,changePercent:-1.061,volume:0,time:"2026-11-30T10:00:00Z"}),
    loadDailyReference:async()=>({previousClose:159.9,previousCloseDay:"2026-11-27",changeDay:"2026-11-30"}),quoteDay,withDailyChange,
  });
  vm.runInContext(moexCode,referenceContext);
  const matched=(await (referenceContext.load as Function)(["SPBE"],true)).get("SPBE");
  assert(Math.abs(matched.change+1.4)<1e-10,"SPBE batch must agree with daily candle (-1.4), not broker auction (-1.7)");
  assert.equal(matched.previousClose,159.9);
  assert.equal(matched.changeBasis,"previous-daily-close");

  let fetches=0;
  const aliasContext=vm.createContext({
    quoteScope:()=>"test",keyId:()=>"test-key",tinkoffToken:()=>"test",algopackKey:()=>"test",frontSecid:async()=>"PDZ6",instaInstrument:()=>undefined,cache:new Map(),QUOTE_TTL_MS:2000,moexInflight:new Map(),
    fetchMoex:async(tickers:string[])=>{fetches++;assert.equal(tickers.join(","),"PDZ6");return new Map([["PDZ6",{price:105,change:1,changePercent:1,volume:0,time:"2026-11-30T08:00:00Z"}]]);},
  });
  vm.runInContext(declaration("src/lib/quotes.ts","getBatchQuotes")+'\nglobalThis.load=getBatchQuotes;',aliasContext);
  const result=await (aliasContext.load as Function)([{source:"moex",ticker:"PLD1!"},{source:"moex",ticker:"PDZ6"}]);
  assert.equal(fetches,1);
  assert.equal(result["moex:PLD1!"].price,105);
  assert.equal(result["moex:PDZ6"].price,105,"all rows sharing one contract receive its quote");
  console.log("PASS list quotes: immediate chart ticks, independent providers, no REST rollback, 2-second fallback, aliases and Yahoo futures.");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
