import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {runWithMoexKeys,tinkoffToken,keyId} from '../src/lib/data/moex-keys';

const source=readFileSync('src/lib/quotes.ts','utf8');
const ast=ts.createSourceFile('quotes.ts',source,ts.ScriptTarget.Latest,true);
const names=['getBatchQuotes','fetchMoex','quoteScope','normalizeMoexQuote'];
const code=names.map(name=>{
  const node=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);
  assert(node,name);return node.getText(ast).replace(/^export /,'');
}).join('\n');
const calls:{token:string,tickers:string[]}[]=[];
let releasePrice!:()=>void,releaseHistory!:(ref:unknown)=>void;
const priceGate=new Promise<void>(r=>releasePrice=r);
const historyGate=new Promise<unknown>(r=>releaseHistory=r);
const cache=new Map();
const scope=(token:string)=>`${keyId(token)}:public:moex:`;
const context=vm.createContext({
  Map,Set,Date,Promise,cache,moexInflight:new Map(),QUOTE_TTL_MS:2000,
  tinkoffToken,keyId,algopackKey:()=>'',
  frontSecid:async(t:string)=>t,instaInstrument:()=>null,continuousSymbol:()=>false,
  getShareTickers:async()=>new Set(['A','B','C']),
  resolveMoex:async(t:string)=>({secid:t,classCode:'TQBR'}),resolveUid:async(t:string)=>t,
  fillFromTinkoff:async(out:Map<string,unknown>,uids:Map<string,string>)=>{
    const token=tinkoffToken();calls.push({token,tickers:[...uids.keys()]});await priceGate;
    for(const ticker of uids.keys())out.set(ticker,{price:token==='scope-b'?150:100,change:0,changePercent:0,volume:0,time:'2026-11-30T10:00:00Z'});
  },
  cachedDailyReference:()=>null,loadDailyReference:()=>historyGate,
  quoteDay:(s:string)=>new Date(Date.parse(s)+10800000).toISOString().slice(0,10),
  withDailyChange:(q:any,ref:any)=>ref?{...q,...ref,change:q.price-ref.previousClose,changePercent:(q.price-ref.previousClose)/ref.previousClose*100}:q,
});
vm.runInContext(ts.transpileModule(code+'\nglobalThis.getQuotes=getBatchQuotes;',{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
}).outputText,context);
const getQuotes=context.getQuotes as (items:{source:string,ticker:string}[],opts:object)=>Promise<Record<string,any>>;
const request=(tickers:string[])=>getQuotes(tickers.map(ticker=>({source:'moex',ticker})),{realtime:true});
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
async function main(){
  let finished=false;
  const first=runWithMoexKeys({tinkoff:'scope-a',algopack:''},()=>request(['A','B']));
  const overlap=runWithMoexKeys({tinkoff:'scope-a',algopack:''},()=>request(['B','C']));
  await flush();
  assert.equal(calls.flatMap(c=>c.tickers).filter(t=>t==='B').length,1,'overlapping lists fetch B once');
  releasePrice();
  const [a,b]=await Promise.all([first,overlap]).then(result=>{finished=true;return result;});
  assert(finished,'prices do not wait for the unresolved history promise');
  assert.equal(a['moex:A'].price,100);assert.equal(b['moex:C'].price,100);
  assert.equal(a['moex:A'].changeBasis,'unavailable','no invented daily percentage');
  cache.set(scope('scope-a')+'A',{at:Date.now(),q:{...a['moex:A'],price:123}});
  releaseHistory({previousClose:80,previousCloseDay:'2026-11-27',changeDay:'2026-11-30'});
  await flush();
  assert.equal(cache.get(scope('scope-a')+'A').q.price,123,'history must not roll back a newer price');
  assert.equal(cache.get(scope('scope-a')+'A').q.change,43,'history enriches the latest price');
  const own=await runWithMoexKeys({tinkoff:'scope-b',algopack:''},()=>request(['A']));
  assert.equal(own['moex:A'].price,150,'different credentials have independent requests and prices');
  assert.equal(calls.filter(c=>c.token==='scope-b').length,1);
  assert.equal((context.moexInflight as Map<unknown,unknown>).size,0,'completed requests leave no pending entries');
  console.log('PASS: prices precede history, overlapping lists deduplicate, credentials isolated, late history preserves newest price.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
