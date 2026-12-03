import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { snapshotTail, preserveLoadedLive } from "../src/lib/chart/live-tail";
import { mergeCandle, mergeCandleTail } from "../src/lib/chart/candles";
import { gateQuote, keepLive, liveTarget, mergeQuote, remember, MSK_MS } from "../src/lib/chart/live-bar";
import type { Candle } from "../src/lib/chart/types";
import type { SecSnapshot, SecWire } from "../src/lib/moex-seconds";

const min=60_000, start=Date.UTC(2026,11,3,15), offset=MSK_MS;
const candle=(i:number,p=53000):Candle=>({t:start+i*min+offset,o:p,h:p+20,l:p-20,c:p+5,v:10});
const wire:SecWire[]=[
 [start+min,53000,53100,52980,53090,3],
 [start+min+20_000,53090,53260,53080,53200,4],
 [start+2*min,53210,53300,53200,53280,5],
 [start+2*min+20_000,53280,53380,53240,53350,6],
];
const snapshot:SecSnapshot={ok:true,key:"BTZ6_SPBFUT",now:start+2*min+30_000,since:start,last:wire.at(-1)![0],state:"live",bars:wire};
const expected=[
 {t:start+min+offset,o:53000,h:53260,l:52980,c:53200,v:7},
 {t:start+2*min+offset,o:53210,h:53380,l:53200,c:53350,v:11},
];
assert.deepEqual(snapshotTail(snapshot,"1",[candle(0)],0),expected);
assert.deepEqual(snapshotTail({...snapshot,since:start+min+10_000},"1",[candle(0)],0),expected.slice(1),"Partial first minute never invents an opening price");
assert.deepEqual(snapshotTail(snapshot,"D",[candle(0)],0),[],"An intraday snapshot cannot replace a complete daily bar");
assert.deepEqual(snapshotTail(snapshot,"15",[candle(0)],0),[{t:start+offset,o:53000,h:53380,l:52980,c:53350,v:18}],"A covered aggregated bucket keeps its true first trade even after an empty opening minute");
assert.deepEqual(snapshotTail({...snapshot,since:start+30_000},"15",[candle(0)],0),[],"A partial aggregated bucket never replaces a complete history bar");
assert.deepEqual(snapshotTail(snapshot,"1",[candle(0)],-2*min*60).map(c=>c.t),expected.map(c=>c.t+2*min*60),"Server-zone offset applied exactly once");
const large=Array.from({length:200},(_,i)=>candle(i-200));
const repaired=mergeCandleTail([...large,candle(0),candle(2)],expected)!;
assert.deepEqual(repaired.slice(-2),expected,"Tail repairs missing and present bars together");
assert.deepEqual(repaired.slice(0,large.length),large,"Older history remains unchanged");
assert.equal(mergeCandleTail(repaired,expected),null,"Repeated identical snapshot has no rebuild");

const ast=ts.createSourceFile("chart.tsx",fs.readFileSync(process.env.CHART_SWITCH_SOURCE || "src/components/chart/TradingChart.tsx","utf8"),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let stream="",layout="",apply="";
function visit(n:ts.Node) {
 if(ts.isCallExpression(n) && n.arguments[0]) {
  const text=n.arguments[0].getText(ast);
  if(n.expression.getText(ast)==="useEffect" && text.includes("const liveTickers=")) stream=text;
  if(n.expression.getText(ast)==="useLayoutEffect" && text.includes('dataKeyRef.current!==key')) layout=text;
 }
 if(ts.isVariableDeclaration(n) && n.name.getText(ast)==="apply" && n.initializer?.getText(ast).includes("sleepingBars.current")) apply=n.initializer.getText(ast);
 ts.forEachChild(n,visit);
}
visit(ast);assert.ok(stream && apply,"Actual chart lifecycle callbacks found");
const compile=(text:string)=>ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const key="moex|BTZ6|1|false|";
let now=snapshot.now;
const savedNow=Date.now;Date.now=()=>now;
try {
 for(const snapshotFirst of [false,true]) {
  let rows=[candle(0)];let handlers:any;let stops=0;let rebuilds=0;let lastLegend:any="old";
  let seq=0;const frames=new Map<number,()=>void>();
  const dataKeyRef={current:snapshotFirst ? "" : key};
  const engine:any={
   getCandles:()=>rows,upsertCandle:(c:Candle)=>mergeCandle(rows,c),
   upsertTail:(cs:Candle[])=>{const next=mergeCandleTail(rows,cs);if(next){rows=next;rebuilds++}},
   setData:(cs:Candle[])=>{rows=cs},setOptions:()=>{},getTransformBox:()=>null,
   flow:{},algo:{setTz:()=>{}},
  };
  const liveMemoRef:any={current:null};const realtimeTailRef={current:{key,at:0}};
  const streamPokeRef:any={current:null};
  const context:any={
   prefsLoaded:true,engineReady:true,replayActive:false,prefs:{interval:"1"},source:"moex",ticker:"BTZ6",name:"Bitcoin",adjusted:false,continuous:false,chainDay:"",
   moexSec:true,sessionStatus:"authenticated",sessionUserId:"fixture-user",isSecondsInterval:()=>false,
   dataKeyRef,engine,engineRef:{current:engine},shiftRef:{current:{tzMs:0,offsetMs:offset}},
   badQuoteRef:{current:0},liveSeedRef:{current:""},liveMemoRef,realtimeTailRef,tickAtRef:{current:0},streamPokeRef,
   gateQuote,liveTarget,mergeQuote,keepLive,remember,snapshotTail,preserveLoadedLive,
   Date,Map,Set,Math,Number,refreshInd:()=>{},publishLiveQuote:()=>{},tabQuoteRef:{current:()=>{}},
   setCandlesDelayed:()=>{},setQuoteDelayedMark:()=>{},
   requestAnimationFrame:(f:()=>void)=>{frames.set(++seq,f);return seq},cancelAnimationFrame:(i:number)=>frames.delete(i),
   MoexSecondsFeed:class {constructor(_t:any,_u:any,h:any){handlers=h}start(){}stop(){stops++}},
   resolvedRef:{current:""},locale:"ru",LOCALES:{ru:"ru-RU"},MSK_MS,iv:"1",label:"1m",csRef:{current:{settings:{tz:"exchange"}}},resolveZone:()=>"Europe/Moscow",intervalToMs:()=>min,
   alertsLayer:{setTimeOffset:()=>{}},setOffsetMs:()=>{},drawings:{setHistoryPending:()=>{}},sleepingBars:{current:null},delayedNow:()=>false,
   setFxInfo:()=>{},setAdjustmentBoundary:()=>{},setEmpty:()=>{},setEmptyWhy:()=>{},setStoredAt:()=>{},setLoading:()=>{},setTransformBox:()=>{},setDataVersion:()=>{},livePokeRef:{current:null},
   setHeadLegend:(v:any)=>{lastLegend=v},
  };
  const runFrame=()=>{for(const [id,f] of [...frames]){frames.delete(id);f()}};
  const stop=vm.runInNewContext(compile(`(${stream})()`),context);
  if(!snapshotFirst) {
   handlers.onQuote({price:53350,time:snapshot.last});runFrame();
   assert.equal(rows.length,1,"A quote cannot invent an opening price while initial OHLC history is pending");
  }
  handlers.onSnapshot(snapshot);
  if(snapshotFirst) {
   assert.equal(rows.length,1,"Snapshot waits while a different symbol is displayed");
   dataKeyRef.current=key;streamPokeRef.current(key);
  }
  assert.deepEqual(rows.slice(-2),expected,"First subscription paints complete current/previous minute without HTTP polling");
  assert.equal(rebuilds,1,"Entire snapshot rebuilds the display once");
  assert.equal(liveMemoRef.current.price,53350);
  // A slower full-history response used to wipe the live current candle and its memo.
  const applyActual=vm.runInNewContext(compile(`(${apply})`),context);
  applyActual({candles:[candle(0),expected[0]],tzMin:0,delayed:true},null);
  assert.deepEqual(rows.at(-1),expected[1],"Late initial HTTP cannot remove current snapshot candle");
  assert.equal(liveMemoRef.current.price,53350,"Full-history arrival retains live memo");
  const oldV=rows.at(-1)!.v;
  handlers.onBars([wire.at(-1)!]);runFrame();
  assert.equal(rows.at(-1)!.v,oldV,"Snapshot volume is not counted twice on first update");
  now=start+3*min+5000;
  handlers.onQuote({price:53360,time:start+2*min+50_000});runFrame();
  assert.equal(rows.at(-1)!.t,start+2*min+offset,"A delayed trade stays in its trade minute, never wall-clock now");
  handlers.onBars([[start+min,54000,54000,51000,54000,99]]);runFrame();
  assert.equal(rows.at(-1)!.h,53380,"Late old seconds cannot stretch the newest bar");
  handlers.onQuote({price:53370,time:start+2*min+59_000});
  handlers.onQuote({price:53400,time:start+3*min+1000});runFrame();
  assert.equal(rows.at(-2)!.c,53370,"Frame crossing a minute finalizes previous bucket independently");
  assert.equal(rows.at(-1)!.o,53400);
  assert.equal(rows.at(-1)!.l,53400,"Previous minute extremes never leak into next minute");
  handlers.onBars([[start+4*min,53410,53500,53400,53480,8]]);runFrame();
  assert.equal(rows.at(-1)!.o,53410,"A new second-bar candle keeps its first trade, not its closing price");
  handlers.onQuote({price:53490,time:start+4*min+5000});runFrame();
  handlers.onBars([[start+4*min,53410,53520,53400,53480,10]]);runFrame();
  assert.equal(rows.at(-1)!.v,10,"Delayed same-minute OHLC still contributes its volume delta");
  assert.equal(rows.at(-1)!.c,53490,"Delayed same-minute OHLC does not rewind a newer trade");
  stop();assert.equal(stops,1);assert.equal(streamPokeRef.current,null);assert.equal(frames.size,0);
  dataKeyRef.current="moex|OTHER|1|false|";
  vm.runInNewContext(compile(`(${layout})()`),context);
  assert.equal(rows.length,0,"Previous symbol is cleared in the layout phase");assert.equal(lastLegend,null);
 }
} finally {Date.now=savedNow}
console.log("PASS: actual BTZ6 M1 switch/snapshot races, complete OHLCV, late HTTP, volume dedup, trade-time buckets, crossed frame, old ticks, pre-paint clearing, cleanup");
