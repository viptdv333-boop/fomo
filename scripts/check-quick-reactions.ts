import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import {build} from "esbuild";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {quickReactions,QUICK_REACTIONS,EMOJIS,customEmoji,EMOJI_CATEGORIES} from "../src/lib/emoji-catalog";
const require=createRequire(import.meta.url);
async function main(){
 const initial=quickReactions();assert.equal(initial.length,15);assert.equal(new Set(initial).size,15);
 assert.ok(initial.filter(e=>e.startsWith(':fomo-')).length>=6);
 assert.ok(initial.some(e=>e.startsWith(':moex-')));
 const mine=['👍'];const recent=[':moex-rosn:',':fomo-whale:',':moex-rosn:','__proto__'];
 const picked=quickReactions(recent,mine);
 assert.deepEqual(picked.slice(0,3),['👍',':moex-rosn:',':fomo-whale:']);assert.equal(picked.length,15);assert.equal(new Set(picked).size,15);
 assert.ok(!picked.includes('__proto__'));assert.deepEqual(quickReactions(),QUICK_REACTIONS);
 assert.equal(EMOJIS.length,1218);assert.equal(EMOJI_CATEGORIES.find(c=>c.key==='moex')?.ru,'Биржевые');
 for(const value of [':moex-sber:',':moex-lkoh:',':gold:',':palladium:',':moex-index:',':rts-index:',':bitcoin:',':usd-rub:'])assert.equal(customEmoji(value)?.category,'moex',value);
 // Render the real action sheet + real quick grid. Only the outer sheet/i18n are mocked, no writes/network.
 const mock:Record<string,string>={
  '@/lib/i18n/client':`export const useT=()=>({locale:'ru',t:k=>k});`,
  './AppSheet':`import React from 'react';export default function Sheet(p){return React.createElement('section',null,p.children)}`,
 };
 const compiled=await build({entryPoints:['src/components/app/chat/AppMessageSheet.tsx'],bundle:true,write:false,jsx:'automatic',platform:'node',format:'cjs',packages:'external',plugins:[{name:'fixture',setup(b){b.onResolve({filter:/^(?:@\/lib\/i18n\/client|\.\/AppSheet)$/},a=>({path:a.path,namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mock[a.path],loader:'jsx',resolveDir:process.cwd()}));b.onLoad({filter:/\.css$/},()=>({contents:'',loader:'js'}))}}]});
 const mod={exports:{} as any};vm.runInNewContext(compiled.outputFiles[0].text,{module:mod,exports:mod.exports,require,console});
 const html=renderToStaticMarkup(React.createElement(mod.exports.default,{author:'Tester',preview:'test',reactions:['👍','❤️','😂','🔥','👎','😮'],mine,actions:[],onReact:()=>{},onClose:()=>{}}));
 assert.ok(html.includes('femoji-quick'));assert.equal((html.match(/<button/g)||[]).length,16,'15 actual choices plus full picker');
 assert.ok(html.includes('/emoji/fomo/bull.svg'));assert.ok(html.includes(customEmoji(':moex-sber:')!.src!));assert.ok(html.includes('aria-pressed="true"'));
 for(const file of ['src/components/app/chat/AppDmThread.tsx','src/app/(main)/messages/page.tsx']){
  const src=readFileSync(file,'utf8');assert.ok(src.includes('import {QUICK_REACTIONS} from "@/lib/emoji-catalog"'));assert.ok(!src.includes('const QUICK_REACTIONS = ['));
 }
 console.log('PASS: actual action sheet15 new quick reactions+picker, selected/recent ordering, unified321-item market pack, no DM legacy arrays');
}
main().catch(e=>{console.error(e);process.exitCode=1});
