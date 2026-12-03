import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { mergeCandle, mergeCandleTail, MERGE_LOOKBACK } from "../src/lib/chart/candles";
import { aggregateTail, tailRefreshQueue } from "../src/lib/chart/live-tail";
import { keepLive } from "../src/lib/chart/live-bar";
import type { Candle } from "../src/lib/chart/types";

const min = 60_000;
const start = Date.UTC(2026, 11, 2, 10);
const bar = (t: number, p = 973, v = 5): Candle => ({ t, o: p, h: p + 1, l: p - 1, c: p, v });

async function main() {
  const rows = [bar(start), bar(start + 30 * min)];
  assert.equal(mergeCandle(rows, bar(start + 15 * min, 972)), "older");
  assert.deepEqual(rows.map(c => c.t), [start, start + 15 * min, start + 30 * min]);
  mergeCandle(rows, bar(start + 15 * min, 974));
  assert.equal(rows.length, 3, "Repeated HTTP tail replaces, never duplicates");
  assert.equal(rows[1].c, 974);
  assert.equal(mergeCandle(rows, bar(start - min)), "none", "Do not insert old history outside the known tail");
  const many = Array.from({length: 30}, (_, i) => bar(start + i * 2 * min));
  assert.equal(mergeCandle(many, bar(start + min)), "none", "Bounded lookback remains intact");
  assert.equal(many.length, 30);
  assert.equal(MERGE_LOOKBACK, 12);
  assert.equal(mergeCandle(rows, {...bar(start + 20 * min), c: NaN}), "none");

  const base = Array.from({length: 42}, (_, i) => bar(start + (4 + i) * min, 970 + i, i + 1));
  const aggregated = aggregateTail(base, 15 * min, [bar(start), bar(start + 30 * min)]);
  assert.deepEqual(aggregated.map(c => c.t), [start + 15 * min, start + 30 * min, start + 45 * min]);
  assert.equal(aggregated[0].o, base[11].o);
  assert.equal(aggregated[0].c, base[25].c);
  assert.equal(aggregated[0].v, base.slice(11, 26).reduce((sum,c) => sum + c.v, 0));
  assert.deepEqual(aggregateTail(base, 15 * min, [bar(start - 86_400_000)]), [], "Unknown session grid never guessed");
  assert.equal(base[0].t, start + 4 * min, "Input stays immutable");

  // Execute the actual TradingChart live-price effect with fake time/network, not a duplicate of its wiring.
  const source = fs.readFileSync("src/components/chart/TradingChart.tsx", "utf8");
  const ast = ts.createSourceFile("chart.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let effect = "";
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node) && node.expression.getText(ast) === "useEffect" && node.arguments[0]?.getText(ast).includes("const hotTail =")) effect = node.arguments[0].getText(ast);
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(effect, "Actual chart tail effect found");
  const code = ts.transpileModule(`(${effect})()`, { compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS} }).outputText;
  const saved = {setTimeout, clearTimeout, now: Date.now};
  let now = start + 35 * min;
  let seq = 0;
  const jobs = new Map<number,{at:number; fn:()=>void; every:number}>();
  const timeout = (fn:()=>void, delay = 0) => { const id = ++seq; jobs.set(id,{at:now + delay,fn,every:0}); return id; };
  const interval = (fn:()=>void, delay:number) => { const id=timeout(fn,delay); jobs.get(id)!.every=delay; return id; };
  const clear = (id:number) => { jobs.delete(id); };
  const flush = async () => { for (let i=0;i<12;i++) await Promise.resolve(); };
  const advance = async (ms:number) => {
    const until = now + ms;
    for (;;) {
      const due = [...jobs].filter(([,v])=>v.at<=until).sort((a,b)=>a[1].at-b[1].at)[0];
      if (!due) break;
      const [id,job]=due; now=job.at;
      if(job.every) job.at+=job.every; else jobs.delete(id);
      job.fn(); await flush();
    }
    now=until; await flush();
  };
  globalThis.setTimeout=timeout as any;
  globalThis.clearTimeout=clear as any;
  Date.now=()=>now;
  try {
    let chart = [bar(start),bar(start+30*min,973.4)];
    let calls = 0;
    let release: ((r:any)=>void) | undefined;
    let hold = false;
    const doc:any = {hidden:false,listeners:new Map(),addEventListener(k:string,f:any){this.listeners.set(k,f)},removeEventListener(k:string){this.listeners.delete(k)}};
    const win:any = {...doc,listeners:new Map()};
    const key="moex|PLD1!|15|false|";
    const dataKeyRef={current:key};
    const livePokeRef:any={current:null};
    const engine={getCandles:()=>chart,upsertCandle:(c:Candle)=>mergeCandle(chart,c),upsertTail:(cs:Candle[])=>{chart=mergeCandleTail(chart,cs)??chart}};
    const payload=()=>({candles:[bar(start+15*min,972),bar(start+30*min,973)],delayed:false});
    const context:any={
      prefsLoaded:true,source:"moex",ticker:"PLD1!",prefs:{interval:"15"},adjusted:false,continuous:false,chainDay:"",replayActive:false,
      liveSeedRef:{current:key},engineRef:{current:engine},dataKeyRef,livePokeRef,shiftRef:{current:{offsetMs:0}},liveMemoRef:{current:{t:start+30*min,price:973.4,hi:973.4,lo:973.4,at:now}},
      realtimeTailRef:{current:{key,at:now}},badQuoteRef:{current:0},refCloseRef:{current:0},tickAtRef:{current:0},
      document:doc,window:win,Date,Promise,tailRefreshQueue,aggregateTail,keepLive,isIntraday:()=>true,isSecondsInterval:()=>false,
      intervalPlan:()=>({base:"15",ratio:1,ms:0}),delayedNow:()=>false,
      fetchBars:async()=>{calls++;return hold ? await new Promise(r=>{release=r}) : payload()},
      fetch:async()=>({ok:false}),setQuoteDelayedMark:()=>{},setCandlesDelayed:()=>{},refreshInd:()=>{},
      setTimeout:timeout,clearTimeout:clear,setInterval:interval,clearInterval:clear,
    };
    const cleanup=vm.runInNewContext(code,context);
    livePokeRef.current(key); await advance(0);
    assert.equal(calls,1,"HTTP tail starts at load, without waiting60s");
    assert.equal(chart.length,3,"Previous missing candle inserted after current stream candle");
    assert.equal(chart.at(-1)!.c,973.4,"HTTP repair retains fresher live price");
    await advance(16_000);
    assert.ok(calls>=2,"Open chart repairs within15s");
    doc.hidden=true; const hiddenCalls=calls; await advance(60_000);
    assert.equal(calls,hiddenCalls,"Hidden charts make no tail requests");
    doc.hidden=false; doc.listeners.get("visibilitychange")(); await advance(0);
    assert.equal(calls,hiddenCalls+1,"Returning to the chart repairs immediately");
    hold=true; await advance(2000); win.listeners.get("online")(); await advance(0);
    const inFlight=calls;
    livePokeRef.current(key); livePokeRef.current(key); await advance(2000);
    assert.equal(calls,inFlight,"Concurrent pokes coalesce");
    hold=false; release!(payload()); await flush(); await advance(0);
    assert.equal(calls,inFlight+1,"A full-load poke during HTTP queues one fresh repair");
    hold=true; await advance(2000); win.listeners.get("focus")(); await advance(0);
    const before=chart.map(c=>({...c})); dataKeyRef.current="another symbol";
    release!({candles:[bar(start+45*min,999)],delayed:false});await flush();
    assert.deepEqual(chart,before,"Late old-symbol tail cannot touch a different chart");
    cleanup();const stoppedCalls=calls;await advance(60_000);
    assert.equal(calls,stoppedCalls); assert.equal(doc.listeners.size,0);assert.equal(win.listeners.size,0);
    assert.equal(jobs.size,0,"Unmount cancels timers and listeners");
    // A delayed guest feed stays unseeded: quote polling must not turn the bounded 15s tail refresh into 4s history polling.
    chart=[bar(now-20*min)];calls=0;hold=false;
    context.prefs={interval:"1"};context.ticker="BTZ6";
    dataKeyRef.current="moex|BTZ6|1|false|";
    context.liveSeedRef.current="";
    context.realtimeTailRef.current={key:dataKeyRef.current,at:0};
    context.liveMemoRef.current=null;
    context.shiftRef.current={tzMs:0,offsetMs:0};
    context.fetchBars=async()=>{calls++;return {candles:[...chart],delayed:true}};
    context.fetch=async()=>({ok:true,json:async()=>({price:973,time:new Date(now).toISOString(),delayed:true,lagSec:900})});
    context.quoteMoment=()=>now;
    context.quoteDelayed=()=>true;
    context.gateQuote=()=>({accept:true,pending:0});
    context.liveTarget=()=>({kind:"bar",t:now});
    context.tabQuoteRef={current:()=>{}};
    const stopGuest=vm.runInNewContext(code,context);
    await advance(60_000);
    assert.ok(calls<=6,`Delayed initial quotes must keep the existing bounded history cadence, got ${calls} requests/min`);
    assert.equal(chart.length,1,"No initial quote-only fake candle");
    stopGuest();

  } finally {
    globalThis.setTimeout=saved.setTimeout;globalThis.clearTimeout=saved.clearTimeout;Date.now=saved.now;
  }
  console.log("PASS: actual chart immediate/timed/wake tail repair, race coalescing, hidden/unmounted/symbol guards, real missing-bar insertion, live price and aggregate OHLCV");
}
main().catch(e=>{console.error(e);process.exitCode=1});
