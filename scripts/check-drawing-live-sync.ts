/** Real controllers/channels in two isolated browser realms; real userdata
 * upsert + cross-site receiver over fake databases. No account/network writes. */
import assert from "node:assert/strict";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import { buildSync } from "esbuild";
import { upsertUserData } from "../src/lib/userdata-store";
import { applyUserDataMessage, type UserDataMirrorDb } from "../src/lib/userdata-mirror-server";
import { USERDATA_CHANGED } from "../src/lib/userdata-events";

class Socket {
  connected=true;
  listeners=new Map<string,Set<(payload?:unknown)=>void>>();
  on(event:string,fn:(payload?:unknown)=>void){let set=this.listeners.get(event);if(!set)this.listeners.set(event,set=new Set());set.add(fn);}
  off(event:string,fn:(payload?:unknown)=>void){this.listeners.get(event)?.delete(fn);}
  deliver(event:string,payload?:unknown){if(this.connected)for(const fn of [...this.listeners.get(event)??[]])fn(payload);}
}
const sockets={main:new Socket(),terminal:new Socket()};
const rooms:string[]=[];
(globalThis as any).io={to:(room:string)=>({emit:(event:string,payload:unknown)=>{
  rooms.push(room);
  for(const side of ["main","terminal"] as const)if(room===`user_${side}-uid`)sockets[side].deliver(event,payload);
}})};
function database(side:string){
  const rows:any[]=[];
  const find=(where:any)=>rows.find(r=>r.userId===where.userId_kind_key.userId&&r.kind===where.userId_kind_key.kind&&r.key===where.userId_kind_key.key);
  const db={user:{findFirst:async()=>({id:side+"-uid"})},terminalUserData:{
    findUnique:async({where}:any)=>find(where)??null,
    count:async({where}:any)=>rows.filter(r=>r.userId===where.userId&&r.kind===where.kind).length,
    findMany:async()=>[],deleteMany:async()=>({count:0}),
    upsert:async({where,create,update}:any)=>{const row=find(where);if(row)Object.assign(row,update);else rows.push({id:String(rows.length),...create});},
  }};
  return {db:db as unknown as UserDataMirrorDb,rows};
}
const stores={main:database("main"),terminal:database("terminal")};
const code=buildSync({stdin:{resolveDir:process.cwd(),contents:`
  import {openChannel,timing} from './src/lib/chart/account-sync';
  import {drawingsKey,isEmptyDrawings,fitDrawings} from './src/lib/chart/sync-logic';
  import {listenDrawingSync} from './src/lib/chart/drawing-sync-events';
  import {DrawingsController} from './src/lib/chart/drawings/controller';
  timing.debounce=8;timing.gap=4;
  export function mount(socket,ticker){
    const controller=new DrawingsController(),key=drawingsKey('moex',ticker),lsKey='fomo-chart-drawings:moex:'+ticker;
    controller.restore(localStorage.getItem(lsKey)||'');
    const channel=openChannel({kind:'chart_drawings',key,lsKey,current:()=>controller.serialize(),apply:json=>controller.restore(json),isEmpty:isEmptyDrawings,emptyJson:'',fit:fitDrawings});
    let timer;
    const unsub=controller.subscribe(()=>{clearTimeout(timer);timer=setTimeout(()=>channel.changed(controller.serialize()),4);});
    const stop=listenDrawingSync(socket,channel,key);
    return {controller,channel,ready:channel.start(),close:()=>{clearTimeout(timer);unsub();stop();channel.dispose();}};
  }
`},bundle:true,write:false,format:"iife",globalName:"DrawingTest",platform:"browser",target:"es2022"}).outputFiles[0].text;

let heldGet:(()=>void)|undefined,holdTerminal=false;
let puts=0;
function device(side:"main"|"terminal"){
  const storage=new Map<string,string>();
  const context=vm.createContext({console,crypto:webcrypto,setTimeout,clearTimeout,AbortController,
    navigator:{onLine:true},window:{addEventListener:()=>{}},document:{visibilityState:"visible",addEventListener:()=>{}},
    localStorage:{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value),removeItem:(key:string)=>storage.delete(key)},
    fetch:async(url:string,opts:any={})=>{
      const reply=(data:unknown)=>({status:200,ok:true,json:async()=>data});
      if(!opts.method){
        const search=new URL(url,"https://test.invalid").searchParams;
        const row=stores[side].rows.find(r=>r.kind===search.get("kind")&&r.key===search.get("key"));
        const data=JSON.parse(JSON.stringify({uid:side+"-uid",items:row?[row]:[]}));
        if(side==="terminal"&&holdTerminal){holdTerminal=false;return new Promise(resolve=>{heldGet=()=>resolve(reply(data));});}
        return reply(data);
      }
      puts++;
      const {kind,key,data}=JSON.parse(opts.body),at=new Date();
      await upsertUserData(stores[side].db,side+"-uid",kind,key,data,at);
      const other=side==="main"?"terminal":"main";
      await applyUserDataMessage({op:"userdata",email:"fixture@example.test",kind,key,data,at:at.getTime()} as any,stores[other].db);
      return reply({ok:true});
    },
  });
  vm.runInContext(code,context);
  return {context,storage,mount:(ticker:string)=>(context.DrawingTest as any).mount(sockets[side],ticker)};
}
const wait=async(test:()=>boolean,label:string)=>{const deadline=Date.now()+2500;while(!test()){assert(Date.now()<deadline,label);await new Promise(r=>setTimeout(r,10));}};
const drawings=(view:any)=>JSON.parse(view.controller.serialize()).drawings;
async function main(){
  const a=device("main"),b=device("terminal");
  const left=a.mount("COCOA1!"),right=b.mount("COCOA1!");
  await Promise.all([left.ready,right.ready]);
  const id=left.controller.addDrawing("hline",[{t:1796000000000,p:440.2}]);assert(id);
  await wait(()=>drawings(right).some((d:any)=>d.id===id),"new drawing reaches the other site without focus/reload");
  right.controller.updateById(id,{points:[{t:1796000000000,p:439.8}]},true);
  await wait(()=>drawings(left)[0]?.points[0].p===439.8,"editing travels back from terminal to main");
  holdTerminal=true;right.channel.recheck(true);
  await wait(()=>!!heldGet,"old GET is held in flight");
  left.controller.updateById(id,{points:[{t:1796000000000,p:439.1}]},true);
  await wait(()=>stores.terminal.rows[0].data.data.drawings[0].points[0].p===439.1,"newer write committed while old GET waits");
  heldGet!();heldGet=undefined;
  await wait(()=>drawings(right)[0]?.points[0].p===439.1,"invalidation during an old GET is not lost");
  sockets.terminal.connected=false;
  left.controller.updateById(id,{points:[{t:1796000000000,p:438.9}]},true);
  await wait(()=>stores.terminal.rows[0].data.data.drawings[0].points[0].p===438.9,"offline window's account copy updated");
  assert.equal(drawings(right)[0].points[0].p,439.1);
  sockets.terminal.connected=true;sockets.terminal.deliver("connect");
  await wait(()=>drawings(right)[0]?.points[0].p===438.9,"reconnect heals missed events");
  const legacy=left.controller.serialize();
  right.controller.removeById(id);
  await wait(()=>drawings(left).length===0,"deleting the drawing synchronizes an empty payload");
  const before=puts;await new Promise(r=>setTimeout(r,60));assert.equal(puts,before,"remote restore must not echo writes forever");
  assert(rooms.every(room=>room==="user_main-uid"||room==="user_terminal-uid"),"hints go to personal rooms only");
  left.close();right.close();
  assert.equal(sockets.main.listeners.get(USERDATA_CHANGED)?.size,0);
  assert.equal(sockets.terminal.listeners.get(USERDATA_CHANGED)?.size,0);
  // A chart previously blocked by ! already has a stamped local copy. It
  // must upload on opening after the fix, without requiring another edit.
  const legacyKey="fomo-chart-drawings:moex:COCOA2!";
  a.storage.set(legacyKey,legacy);
  a.storage.set("fomo-chart-sync:"+legacyKey,JSON.stringify({at:Date.now(),uid:"main-uid"}));
  const recovered=a.mount("COCOA2!");await recovered.ready;
  await wait(()=>stores.terminal.rows.some(r=>r.key==="moex:COCOA2!"),"old local-only ! drawings upload automatically");
  const older=JSON.parse(legacy);older.drawings[0].points[0].p=430;
  b.storage.set(legacyKey,JSON.stringify(older));
  b.storage.set("fomo-chart-sync:"+legacyKey,JSON.stringify({at:1,uid:"terminal-uid"}));
  const recoveredPeer=b.mount("COCOA2!");await recoveredPeer.ready;
  assert.equal(drawings(recoveredPeer)[0].points[0].p,438.9);
  assert.equal(b.storage.get("fomo-chart-sync-bak:"+legacyKey),JSON.stringify(older),"a divergent stamped local drawing is backed up before replacement");
  recovered.close();recoveredPeer.close();
  const other=a.mount("NG2!");await other.ready;
  const second=other.controller.addDrawing("hline",[{t:1796000000000,p:3.4}]);
  await wait(()=>stores.terminal.rows.some(r=>r.key==="moex:NG2!"&&r.data.data.drawings.some((d:any)=>d.id===second)),"second continuous series uses its own intact key");
  other.close();
  console.log("PASS two isolated devices/sites: create/edit/delete, ! keys, delayed GET, reconnect, legacy recovery, backups, no echo and private rooms.");
}
main().then(()=>{delete (globalThis as any).io;process.exit(0);}).catch(error=>{console.error(error);process.exit(1);});
