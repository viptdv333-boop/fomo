import assert from "node:assert/strict";
const store = new Map<string, string>();
Object.assign(globalThis, {
 localStorage: { getItem:(k:string)=>store.get(k)??null, setItem:(k:string,v:string)=>store.set(k,v), removeItem:(k:string)=>store.delete(k) },
 window: { addEventListener(){} }, document: { visibilityState:"visible", addEventListener(){} },
});
const star=JSON.stringify({v:1,drawings:[{id:"star",tool:"stamp_star"}]}), empty=JSON.stringify({v:1,drawings:[]});
let remote={v:1,at:Date.now()-10000,data:JSON.parse(star)};
const key="moex:GAZP", ls="fomo-chart-drawings:"+key, meta="fomo-chart-sync:"+ls;
store.set(ls,star);store.set(meta,JSON.stringify({uid:"u1",at:remote.at}));
Object.assign(globalThis,{fetch:async (url:string,init?:{method?:string;body?:string})=>{
 if(init?.method==="PUT") remote=JSON.parse(init.body!).data;
 return {status:200,ok:true,json:async()=>init?.method==="PUT"?{ok:true}:{uid:"u1",items:[{key,data:remote}]}};
}});
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function main(){
 const {openChannel,timing,flushPending}=await import("../src/lib/chart/account-sync");
 timing.debounce=150;timing.gap=1;
 const {isEmptyDrawings}=await import("../src/lib/chart/sync-logic");
 let a=star,b=star;
 const first=openChannel({kind:"chart_drawings",key,lsKey:ls,current:()=>a,apply:j=>{a=j;},isEmpty:isEmptyDrawings,emptyJson:empty});
 const second=openChannel({kind:"chart_drawings",key,lsKey:ls,current:()=>b,apply:j=>{b=j;},isEmpty:isEmptyDrawings,emptyJson:empty});
 await first.start();await second.start();
 a=empty;first.changed(a);second.recheck(true);await sleep(40);
 assert.equal(b,empty,"A sibling must adopt the newer shared local clear, not republish its stale star with the clear's timestamp");
 flushPending();await sleep(20);assert.deepEqual(remote.data.drawings,[],"Undo/Delete stays deleted on the account");
 // The UI delays its changed() callback: a socket recheck must not erase a just-finished drawing in that interval.
 b=JSON.stringify({v:1,drawings:[{id:"rectangle",tool:"rect"}]});
 second.recheck(true);await sleep(40);
 assert.equal(store.get(ls),b,"A just-finished, not-yet-debounced edit is stamped before comparing with the account");
 assert.ok(b.includes("rectangle"));
 first.recheck(true);await sleep(40);assert.equal(a,b,"A peer adopts the rectangle, not its older empty live state");
 flushPending();await sleep(20);assert.equal(remote.data.drawings[0].id,"rectangle");
 remote={v:1,at:Date.now()+1000,data:JSON.parse(empty)};
 second.recheck(true);await sleep(40);assert.equal(b,empty,"A genuinely newer remote clear still propagates");
 first.dispose();second.dispose();
 console.log("Chart peers: no stale resurrection after Undo/Delete; unstamped local edits protected; newer remote edits still applied.");
 process.exit(0);
}
main().catch(e=>{console.error(e);process.exit(1);});
