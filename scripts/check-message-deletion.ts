/** No production writes: run real history/delete handlers with an in-memory database. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { build } from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { redactDeletedMessage, applyMessageUpdate, DELETED_MESSAGE_TEXT } from "../src/lib/deleted-message";
import { readRoomMessageCache, writeRoomMessageCache } from "../src/lib/chat-room-cache";
import { RoomMessageHistory } from "../src/lib/room-message-history";
const require=createRequire(import.meta.url);
const read=(p:string)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const compile=(s:string)=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText;
const base={id:"m",roomId:"general",conversationId:"conv",createdAt:"2026-12-02T12:00:00.000Z",text:"private old text",fileUrl:"/uploads/private.png",fileName:"private.png",fileType:"image",isDeleted:false,isPinned:true,isEdited:true,reactions:{"x":["me"]},userId:"me",senderId:"me",user:{id:"me",displayName:"Author",avatarUrl:null},sender:{id:"me",displayName:"Author",avatarUrl:null},replyToId:null,replyTo:null};
const deleted=redactDeletedMessage({...base,isDeleted:true});
function safe(row:any){assert.equal(row.id,"m");assert.equal(row.isDeleted,true);assert.equal(row.text,DELETED_MESSAGE_TEXT);for(const k of ["fileUrl","fileName","fileType","reactions","replyTo"])assert.equal(row[k],null);assert.equal(row.isPinned,false);assert.equal(row.createdAt,base.createdAt);}
safe(deleted);assert.equal(base.text,"private old text");
const quoted={...base,id:"reply",replyToId:"m",replyTo:{id:"m",text:base.text,isDeleted:false}};
const updated=applyMessageUpdate([base,quoted],deleted);safe(updated[0]);assert.equal(updated[1].replyTo?.text,DELETED_MESSAGE_TEXT);assert.equal(updated.length,2);
assert.equal(redactDeletedMessage({...quoted,replyTo:{...quoted.replyTo,isDeleted:true}}).replyTo?.text,DELETED_MESSAGE_TEXT);
const storage=new Map<string,string>();const oldStorage=(globalThis as any).localStorage;
(globalThis as any).localStorage={getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v)};
try{
 writeRoomMessageCache("general",[base,{...base,isDeleted:true,id:"deleted"}]);
 const restored=readRoomMessageCache<any>("general");assert.equal(restored.length,2);assert.equal(restored.find(m=>m.id==="deleted").text,DELETED_MESSAGE_TEXT);assert.equal(restored.find(m=>m.id==="deleted").fileUrl,null);
 storage.set("fomo-chat-room-v1:general",JSON.stringify([{...base,isDeleted:true}]));safe(readRoomMessageCache<any>("general")[0]);
}finally{if(oldStorage===undefined)delete (globalThis as any).localStorage;else (globalThis as any).localStorage=oldStorage;}
const history=new RoomMessageHistory("general"),request=history.begin("general")!;history.live("general","m");
safe(history.merge(request,[deleted],[base])![0]);
safe(history.merge(history.begin("general")!,[deleted],[deleted])![0]);

// Execute the actual web/app socket callbacks; the deleted row and quoted copy must stay in position.
for(const [path,name,app] of [["src/components/app/chat/AppDmThread.tsx","onUpdated",true],["src/app/(main)/messages/page.tsx","handleUpdatedDm",false]] as const){
 const source=read(path),ast=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let callback="";
 function visit(n:ts.Node){if(ts.isVariableDeclaration(n)&&n.name.getText(ast)===name)callback=n.initializer!.getText(ast);ts.forEachChild(n,visit);}visit(ast);assert.ok(callback);
 let rows:any[]=[base,quoted],live:any[]=app?[base]:[{convId:"conv",message:base}],out:any[]=[{convId:"conv",message:base}];const version={current:0};
 const handler=vm.runInNewContext(compile("("+callback+")"),{convId:"conv",activeConvRef:{current:"conv"},messageVersion:version,applyMessageUpdate,setMessages:(f:any)=>{rows=f(rows);},setLiveMessages:(f:any)=>{live=f(live);},setOutgoing:(f:any)=>{out=f(out);},onChanged:()=>{},loadConversations:()=>Promise.resolve()});
 handler(deleted);safe(rows[0]);assert.equal(rows[1].replyTo.text,DELETED_MESSAGE_TEXT);safe(app?live[0]:live[0].message);assert.equal(version.current,1);
 handler({...deleted,conversationId:"other"});assert.equal(version.current,1,"Another conversation cannot replace the visible thread");
}
// The real bubble must never render old attachments/quotes/actions on a tombstone.
const bubbleMod={exports:{} as any};
const bubbleMocks:Record<string,unknown>={"@/lib/i18n/client":{useT:()=>({t:(k:string)=>k==="msg.deleted"?DELETED_MESSAGE_TEXT:k})},"@/lib/app-chat":{clockLabel:()=>"12:00"},"../AppIcon":{default:()=>null},"../useOwnBack":{useOwnBack:()=>{}},"@/components/shared/VideoPlayer":{default:()=>null},"@/lib/outbox/outbox":{},"@/components/shared/ImageLightbox":{default:()=>null},"@/components/chat/useMessageScroll":{useMessageScroll:()=>{}}};
vm.runInNewContext(compile(read("src/components/app/chat/AppThreadParts.tsx")),{module:bubbleMod,exports:bubbleMod.exports,require:(id:string)=>bubbleMocks[id]??require(id)});
const html=renderToStaticMarkup(React.createElement(bubbleMod.exports.Bubble,{m:{id:"m",createdAt:base.createdAt,mine:false,who:"Author",text:base.text,deleted:true,edited:true,reply:"old quoted text",file:{url:base.fileUrl,name:base.fileName,type:"image"},reactions:base.reactions,pinned:true},myId:"me",selected:false,onTap:()=>{},onReact:()=>{}}));
assert.ok(html.includes(DELETED_MESSAGE_TEXT)&&html.includes("12:00")&&html.includes("Author"));for(const secret of [base.text,base.fileUrl,"old quoted text"])assert.ok(!html.includes(secret));

async function main(){
 const dir=await mkdtemp(join(tmpdir(),"fomo-message-delete-"));
 const state:any={uid:"me",member:true,room:[{...base}],dm:[{...base}],queries:[],emits:[]};
 const previousIO=(globalThis as any).io;
 (globalThis as any).__deleteMessageTest=state;
 (globalThis as any).io={to:(room:string)=>({emit:(event:string,row:any)=>state.emits.push({room,event,row})})};
 const mocks:Record<string,string>={
 "next/server":`export const NextResponse={json:(data,init)=>new Response(JSON.stringify(data),{status:init?.status??200,headers:{'Content-Type':'application/json'}})};export const after=()=>{};`,
 "@/lib/auth":`export const auth=async()=>({user:{id:globalThis.__deleteMessageTest.uid}});`,
 "@/lib/prisma":`const S=globalThis.__deleteMessageTest;const collection=kind=>({findUnique:async()=>S[kind][0],findMany:async args=>{S.queries.push({kind,args});return S[kind].filter(m=>args.where?.isDeleted===false?!m.isDeleted:true).slice().reverse();},update:async({data})=>{S[kind][0]={...S[kind][0],...data};return S[kind][0];}});export const prisma={chatMessage:collection('room'),directMessage:collection('dm'),chatRoom:{findUnique:async()=>({ownerId:null})},clientRequest:{findMany:async()=>[]},directConversationParticipant:{findUnique:async()=>S.member?{lastReadAt:null}:null,findMany:async()=>[{userId:'me'},{userId:'other'}],update:async()=>({})}};`,
 "@/lib/channel-access":`export const canAccessRoom=async()=>true;export const channelPathForRoom=async()=>null;`,
 "@/lib/notifications":`export const createNotification=async()=>{};export const notifyRoomSubscribers=async()=>{};`,
 "@/lib/rate-limit":`export const rateLimit=async()=>({allowed:true});`,
 "@/lib/telegram":`export const notifyChannelTelegramSubscribers=async()=>{};`,
 "@/lib/i18n/server":`export const getT=async()=>({t:k=>k});`,
 "@/lib/notify-text":`export const toPlainText=s=>s;export const imageUrlsFromAttachments=()=>[];`,
 "@/lib/client-request":`export const parseClientId=v=>v;export const claimClientRequest=async()=>({kind:'new'});`,
 };
 async function route(path:string,name:string){const output=join(dir,name+'.cjs');await build({entryPoints:[resolve(path)],bundle:true,platform:'node',format:'cjs',outfile:output,logLevel:'silent',plugins:[{name:'fixture-only',setup(b){b.onResolve({filter:/^(next\/server|@\/lib\/)/},a=>a.path in mocks?{path:a.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});return require(output);}
 const req=(action='delete')=>({url:'https://fomo.test/api?peek=1',nextUrl:new URL('https://fomo.test/api?roomId=general'),json:async()=>({action})});
 try{
 const roomPatch=await route('src/app/api/chat/messages/[messageId]/route.ts','room-patch');
 state.uid='other';assert.equal((await roomPatch.PATCH(req(),{params:Promise.resolve({messageId:'m'})})).status,403);
 state.uid='me';safe(await (await roomPatch.PATCH(req(),{params:Promise.resolve({messageId:'m'})})).json());assert.equal(state.emits[0].event,'message_updated');safe(state.emits[0].row);
 const roomGet=await route('src/app/api/chat/messages/route.ts','room-get');const roomRows=await (await roomGet.GET(req())).json();assert.equal(roomRows.length,1);safe(roomRows[0]);assert.equal(state.queries.at(-1).args.where.isDeleted,undefined);
 const dmPatch=await route('src/app/api/messages/conversations/[id]/messages/[messageId]/route.ts','dm-patch');const context={params:Promise.resolve({id:'conv',messageId:'m'})};
 state.uid='other';assert.equal((await dmPatch.PATCH(req(),context)).status,403);
 state.uid='me';state.member=false;assert.equal((await dmPatch.PATCH(req(),context)).status,403);state.member=true;
 safe((await (await dmPatch.PATCH(req(),context)).json()).message);
 assert.deepEqual(state.emits.filter((e:any)=>e.event==='dm_updated').map((e:any)=>e.room),['user_me','user_other']);
 assert.equal((await dmPatch.PATCH(req('react'),context)).status,409,'Deleted messages cannot be reacted to or repinned');
 const dmGet=await route('src/app/api/messages/conversations/[id]/messages/route.ts','dm-get');const dmRows=(await (await dmGet.GET(req(),{params:Promise.resolve({id:'conv'})})).json()).messages;safe(dmRows[0]);
 console.log('PASS deleted messages: retained HTTP/cache/socket history; sender-only deletion; participant-only DM updates; web/app callbacks; hidden text/files/quotes; real tombstone bubble');
 }finally{if(previousIO===undefined)delete (globalThis as any).io;else (globalThis as any).io=previousIO;delete (globalThis as any).__deleteMessageTest;assert.equal(dirname(resolve(dir)),resolve(tmpdir()));assert.ok(basename(dir).startsWith('fomo-message-delete-'));await rm(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
