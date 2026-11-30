/** Isolated handler test: delivery channels must not delay the saved DM response. */
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

async function main() {
 const dir=await mkdtemp(join(tmpdir(),'fomo-dm-response-'));
 let release!:()=>void;
 const state={ after:[] as (()=>Promise<void>)[],notifications:0,created:0,duplicate:false, gate:new Promise<void>(r=>{release=r;}) };
 (globalThis as any).__dmResponseTest=state;
 const mocks:Record<string,string>={
  "next/server":`export const NextResponse={json:(data,init)=>new Response(JSON.stringify(data),{status:init?.status??200,headers:{'Content-Type':'application/json'}})};export const after=cb=>globalThis.__dmResponseTest.after.push(cb);`,
  "@/lib/auth":`export const auth=async()=>({user:{id:'fixture-me'}});`,
  "@/lib/prisma":`const noop=async()=>({});export const prisma={directConversationParticipant:{findUnique:async()=>({}),update:noop,updateMany:noop,findMany:async()=>[{userId:'fixture-other'}]},directConversation:{update:noop},directMessage:{create:async({data})=>{globalThis.__dmResponseTest.created++;return {id:'fixture-message',...data,sender:{id:'fixture-me',displayName:'Tester'},createdAt:new Date().toISOString()}}}};`,
  "@/lib/client-request":`export const claimClientRequest=async()=>globalThis.__dmResponseTest.duplicate?{kind:'duplicate',resourceId:'fixture-message'}:{kind:'new',attach:async()=>{},release:async()=>{}};`,
  "@/lib/notifications":`export const createNotification=async()=>{globalThis.__dmResponseTest.notifications++;await globalThis.__dmResponseTest.gate};`,
  "@/lib/notify-text":`export const toPlainText=s=>s;export const imageUrlsFromAttachments=()=>[];`,
 };
 try {
  const output=join(dir,'route.cjs');
  await build({entryPoints:[resolve('src/app/api/messages/conversations/[id]/messages/route.ts')],bundle:true,platform:'node',format:'cjs',outfile:output,plugins:[{name:'isolated-dm-dependencies',setup(b){b.onResolve({filter:/^(next\/server|@\/lib\/)/},a=>a.path in mocks?{path:a.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
  const {POST}=createRequire(import.meta.url)(output);
  const req={json:async()=>({text:'A message',clientId:'fixture-client'})};
  let timeout:ReturnType<typeof setTimeout>;
  const response=await Promise.race([POST(req,{params:Promise.resolve({id:'fixture-conv'})}),new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(new Error('DM response waited for notification delivery')),700);})]);
  clearTimeout(timeout!);
  assert.equal(response.status,201);assert.equal(state.created,1);assert.equal(state.notifications,0);assert.equal(state.after.length,1);
  const delivery=state.after[0]();await Promise.resolve();assert.equal(state.notifications,1);release();await delivery;
  state.duplicate=true;
  const duplicate=await POST(req,{params:Promise.resolve({id:'fixture-conv'})});assert.equal((await duplicate.json()).duplicate,true);assert.equal(state.created,1);assert.equal(state.after.length,1);
  console.log('PASS DM handler: response before slow notification; deferred notification delivered; retry creates no duplicate');
 } finally {delete (globalThis as any).__dmResponseTest;assert.equal(dirname(resolve(dir)),resolve(tmpdir()));assert.ok(basename(dir).startsWith('fomo-dm-response-'));await rm(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
