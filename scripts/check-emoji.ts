/** Isolated actual reaction handlers and renderers; never reads/writes production messages. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import {createRequire} from "node:module";
import {build} from "esbuild";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {CUSTOM_EMOJIS,EMOJIS,customEmoji,isAllowedReaction,emojiMessageHtml,searchEmojis,parseRecentEmojis,addRecentEmoji} from "../src/lib/emoji-catalog";
import {EmojiGlyph,EmojiText} from "../src/components/ui/EmojiGlyph";
import Linkify from "../src/components/shared/Linkify";
const require=createRequire(import.meta.url);

async function main(){
 assert.ok(EMOJIS.filter(e=>!e.src).length>=800);
 assert.equal(CUSTOM_EMOJIS.filter(e=>e.category==="fomo").length,16);
 assert.ok(CUSTOM_EMOJIS.filter(e=>e.category==="moex").length>=240);
 assert.equal(new Set(EMOJIS.map(e=>e.value)).size,EMOJIS.length);
 for(const e of EMOJIS)assert.ok(isAllowedReaction(e.value),e.value);
 for(const e of CUSTOM_EMOJIS){assert.ok(fs.existsSync(path.join("public",e.src!)),e.src);assert.equal(customEmoji(e.value)?.src,e.src)}
 for(const value of ["",null,{},"__proto__","constructor","toString",":unknown:",":../x:","<img src=x>","a".repeat(81),"👍abc"])assert.equal(isAllowedReaction(value),false,JSON.stringify(value));
 for(const value of ["👍🏽","👨‍👩‍👧‍👦","🇷🇺","1️⃣"])assert.ok(isAllowedReaction(value),value);
 assert.ok(searchEmojis("sber").some(e=>e.value===":moex-sber:"));
 assert.ok(searchEmojis("сБерБанк").some(e=>e.value===":moex-sberp:"));
 assert.ok(searchEmojis("норник").some(e=>e.value===":moex-gmkn:"));
 assert.deepEqual(searchEmojis("no_such_emoji_123"),[]);
 assert.ok(searchEmojis("бык",true).every(e=>e.src));
 let recent=parseRecentEmojis('["👍",":fomo-bull:","__proto__","👍"]');
 assert.deepEqual(recent,["👍",":fomo-bull:"]);
 recent=addRecentEmoji(recent,":fomo-bull:");assert.deepEqual(recent,[":fomo-bull:","👍"]);
 assert.deepEqual(parseRecentEmojis(JSON.stringify(recent)),recent);
 assert.deepEqual(parseRecentEmojis("broken"),[]);
 const html=emojiMessageHtml('Привет @Bob :fomo-bull: :moex-sber: :unknown: <script>x</script> https://a.test/:fomo-bull:');
 assert.ok(html.includes('&lt;script&gt;'));
 assert.ok(!html.includes('<script'));
 assert.equal((html.match(/<img /g)||[]).length,2,"Shortcode inside URL never becomes image/markup");
 assert.ok(html.includes(':unknown:'));assert.ok(html.includes('class="ac-mention"'));
 assert.ok(html.includes('href="https://a.test/:fomo-bull'));
 const image=renderToStaticMarkup(React.createElement(EmojiGlyph,{value:':moex-sber:'}));
 assert.ok(image.includes(customEmoji(':moex-sber:')!.src!));
 const text=renderToStaticMarkup(React.createElement(EmojiText,{text:':fomo-bear:'}));assert.ok(text.includes('72px'));
 const linked=renderToStaticMarkup(React.createElement(Linkify,{text:'x :fomo-bull: https://a.test'}));assert.ok(linked.includes('/emoji/fomo/bull.svg'));assert.ok(linked.includes('href="https://a.test"'));

 // Real hover callbacks: moving across the small trigger/popup gap must not close the picker.
 const picker=fs.readFileSync('src/components/ui/EmojiPicker.tsx','utf8');
 const ast=ts.createSourceFile('picker.tsx',picker,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const callbacks=new Map<string,string>();
 function visit(n:ts.Node){if(ts.isVariableDeclaration(n)&&['fine','keep','change','enter','leave'].includes(n.name.getText(ast)))callbacks.set(n.name.getText(ast),n.initializer!.getText(ast));ts.forEachChild(n,visit)}visit(ast);
 assert.equal(callbacks.size,5);
 let open=false,fine=true,focusInside=false,sequence=0;
 const timers=new Map<number,()=>void>();
 const hooks=vm.runInNewContext(ts.transpileModule(`(()=>{${[...callbacks].map(([k,v])=>`const ${k}=${v};`).join('')}return {enter,leave,keep};})()`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,{
  closeTimer:{current:undefined},setOpen:(v:boolean)=>{open=v},onOpenChange:()=>{},
  window:{matchMedia:()=>({matches:fine})},document:{activeElement:{}},panel:{current:{contains:()=>focusInside}},
  setTimeout:(fn:()=>void)=>{timers.set(++sequence,fn);return sequence},clearTimeout:(id:number)=>timers.delete(id),
 });
 hooks.enter();assert.equal(open,true,'Hover opens immediately');
 hooks.leave();hooks.keep();assert.equal(timers.size,0,'Moving into the popup cancels delayed close');
 hooks.leave();for(const f of [...timers.values()])f();timers.clear();assert.equal(open,false,'Leaving both trigger and panel closes');
 hooks.enter();focusInside=true;hooks.leave();for(const f of [...timers.values()])f();timers.clear();assert.equal(open,true,'Focused search remains available');
 open=false;fine=false;hooks.enter();assert.equal(open,false,'Touch does not synthesize hover');
 for(const file of ['src/components/app/chat/AppDmThread.tsx','src/components/app/chat/AppRoomThread.tsx']){
  const s=fs.readFileSync(file,'utf8');assert.ok(s.includes('<EmojiPicker className="ac-emobtn"'));assert.ok(!s.includes('emojiOpen'),'Composer has no modal emoji sheet');
 }

 const fixture:any={signed:true,allowed:true,ratings:[],writes:0,row:null};
 (globalThis as any).__emojiTest=fixture;
 const mock:Record<string,string>={
  '@/lib/auth':`export const auth=async()=>globalThis.__emojiTest.signed?{user:{id:'me'}}:null;`,
  '@/lib/prisma':`const f=()=>globalThis.__emojiTest;const table={findUnique:async()=>structuredClone(f().row),update:async({data})=>{f().writes++;for(const[k,v]of Object.entries(data))if(v!==undefined)f().row[k]=v;return structuredClone(f().row)}};export const prisma={chatMessage:table,ideaComment:table,directMessage:table,directConversationParticipant:{findUnique:async()=>f().allowed?{}:null},idea:{findUnique:async()=>({title:'test'})}};`,
  '@/lib/channel-access':`export const canAccessRoom=async()=>globalThis.__emojiTest.allowed;`,
  '@/lib/rating':`export const recalculateRating=async(id)=>globalThis.__emojiTest.ratings.push(id);`,
  '@/lib/like-notify':`export const LIKE_EMOJI='👍';`,
  '@/lib/like-notify-server':`export const notifyLike=async()=>{};`,
  '@prisma/client':`export const Prisma={JsonNull:null};`,
 };
 async function load(file:string){
  const built=await build({entryPoints:[file],bundle:true,write:false,format:'cjs',platform:'node',packages:'external',plugins:[{name:'mock',setup(b){b.onResolve({filter:/^(@\/|@prisma\/client)/},a=>a.path in mock?{path:a.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mock[a.path],loader:'js'}));}}]});
  const mod={exports:{} as any};vm.runInNewContext(built.outputFiles[0].text,{module:mod,exports:mod.exports,require,globalThis,structuredClone,console});return mod.exports;
 }
 for(const [file,dm,comment] of [
  ['src/app/api/chat/reactions/route.ts',false,false],
  ['src/app/api/ideas/comments/reactions/route.ts',false,true],
  ['src/app/api/messages/conversations/[id]/messages/[messageId]/route.ts',true,false],
 ] as const){
  const route=await load(file);
  const call=async(emoji:unknown,state?:boolean)=>{
   const body=dm?{action:'react',emoji}:{messageId:'m',commentId:'m',emoji,...(state===undefined?{}:{state})};
   return (dm?route.PATCH:route.POST)({json:async()=>body},{params:Promise.resolve({id:'conv',messageId:'m'})});
  };
  fixture.row={id:'m',roomId:'room',conversationId:'conv',userId:'other',senderId:'other',ideaId:'idea',isDeleted:false,reactions:null,text:'hello'};
  fixture.ratings=[];fixture.writes=0;fixture.signed=true;fixture.allowed=true;
  let res=await call(':fomo-bull:');assert.equal(res.status,200,file);assert.deepEqual([...fixture.row.reactions[':fomo-bull:']],['me']);assert.equal(fixture.ratings.length,0,'Decorative reactions never change rating');
  if(comment){await call(':fomo-bull:',true);assert.deepEqual([...fixture.row.reactions[':fomo-bull:']],['me'],'Outbox replay remains idempotent')}
  res=await call(':fomo-bull:');assert.equal(res.status,200);assert.equal(fixture.row.reactions,null,'Last reaction stays removed in persisted state');
  await call(':moex-gazp:');assert.deepEqual([...fixture.row.reactions[':moex-gazp:']],['me']);
  const writes=fixture.writes;
  for(const bad of ['__proto__',':unknown:',{foo:'x'},'👍bad']){res=await call(bad);assert.equal(res.status,400,file)}
  assert.equal(fixture.writes,writes,'Invalid reaction never reaches DB update');
  fixture.signed=false;assert.equal((await call('🔥')).status,401);fixture.signed=true;
  if(!comment){fixture.allowed=false;assert.equal((await call('🔥')).status,403);fixture.allowed=true}
  fixture.row.isDeleted=true;assert.ok([404,409].includes((await call('🔥')).status));fixture.row.isDeleted=false;
  if(!dm){await call(comment?'👍':'❤️');assert.equal(fixture.ratings.length,1,'Existing reputation reaction retained')}
 }
 delete (globalThis as any).__emojiTest;
 console.log(`PASS: ${EMOJIS.length} emoji, all assets, search/recents, safe text/React rendering, actual room/DM/comment add/remove/permissions/rating/idempotency`);
}
main().catch(e=>{console.error(e);process.exitCode=1});
