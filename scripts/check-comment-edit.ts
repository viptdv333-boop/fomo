/** Author-only comment PATCH regression; isolated database and session, no live writes. */
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
async function main() {
 const dir=await mkdtemp(join(tmpdir(),"fomo-comment-edit-"));
 const state:any={user:{id:"me",role:"USER"},comment:{id:"comment",ideaId:"idea",userId:"me",text:"Original",fileUrl:null,isDeleted:false},idea:{authorId:"other",isPaid:false,tariffId:null},writes:[],subscribed:false};
 (globalThis as any).__commentEdit=state;
 const mocks:Record<string,string>={
  "next/server":`export const NextResponse={json:(v,o)=>new Response(JSON.stringify(v),{status:o?.status||200})};`,
  "@/lib/auth":`export const auth=async()=>({user:globalThis.__commentEdit.user});`,
  "@/lib/prisma":`const s=globalThis.__commentEdit;export const prisma={idea:{findUnique:async()=>s.idea},ideaComment:{findUnique:async()=>s.comment,updateMany:async q=>{s.writes.push(q);s.comment={...s.comment,...q.data};return {count:1}}},purchase:{findUnique:async()=>s.subscribed?{}:null},subscription:{findFirst:async()=>null}};`,
  "@/lib/notifications":`export const createNotification=async()=>{throw Error('Unexpected notification')};export const notifyChannelSubscribers=createNotification;`,
  "@/lib/notify-text":`export const toPlainText=s=>s;export const imageUrlsFromAttachments=()=>[];`,
  "@/lib/app-unread":`export const ideaCommentLink=()=>'';`,
  "@/lib/client-request":`export const claimClientRequest=()=>{};`,
  "@/lib/tariff-plans":`export const familyOfTariff=async()=>[];`,
 };
 try {
  const file=join(dir,"route.cjs");
  await build({entryPoints:[resolve("src/app/api/ideas/[id]/comments/route.ts")],bundle:true,platform:"node",format:"cjs",outfile:file,plugins:[{name:"comment-fixtures",setup(b){b.onResolve({filter:/^(next\/server|@\/lib\/)/},a=>a.path in mocks?{path:a.path,namespace:"mock"}:undefined);b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],loader:"js"}));}}]});
  const {PATCH}=createRequire(import.meta.url)(file);
  const run=(text:any="Edited 😊",idea="idea")=>PATCH({nextUrl:new URL("http://fixture/api?commentId=comment"),json:async()=>({text})},{params:Promise.resolve({id:idea})});
  let r=await run();assert.equal(r.status,200);assert.equal((await r.json()).text,"Edited 😊");
  assert.deepEqual(state.writes[0],{where:{id:"comment",ideaId:"idea",userId:"me",isDeleted:false},data:{text:"Edited 😊"}});
  for(const role of ["USER","ADMIN","OWNER"]) {state.user={id:"stranger",role};assert.equal((await run()).status,403);}
  state.user={id:"me",role:"USER"};assert.equal((await run("Text","wrong-idea")).status,404);
  state.comment.isDeleted=true;assert.equal((await run()).status,404);state.comment.isDeleted=false;
  for(const text of [" ",null,4,"x".repeat(10001)]) assert.equal((await run(text)).status,400);
  state.user=null;assert.equal((await run()).status,401);state.user={id:"me",role:"USER"};
  state.idea.isPaid=true;assert.equal((await run()).status,403);state.subscribed=true;assert.equal((await run()).status,200);
  state.comment.fileUrl="/uploads/keep.png";assert.equal((await run("")).status,200);assert.equal(state.comment.fileUrl,"/uploads/keep.png");
  assert.equal(state.writes.length,3);
  console.log("PASS comment PATCH: own text+emoji, other authors including staff rejected, wrong thread/deleted/invalid/guest blocked, paid access checked, attachment retained");
 } finally {delete (globalThis as any).__commentEdit;await rm(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
