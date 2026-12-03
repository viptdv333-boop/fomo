/** Offline regression: npx tsx scripts/check-terminal-tools.ts. No account or network writes. */
import assert from "node:assert/strict";
import { compareIdeaRecency, recentIdeaIds, type IdeaRecency } from "../src/lib/idea-recency";
import { isEmojiMessage } from "../src/lib/emoji-message";
import { knowledgeDocuments } from "../src/lib/knowledge-base";
import { hasInstrumentDrag, readInstrumentDrag, writeInstrumentDrag } from "../src/lib/chart/instrument-dnd";

const date=(n:number)=>new Date(1_700_000_000_000+n*1000);
const pin=(a:IdeaRecency,b:IdeaRecency)=>Number(!!b.isPinned)-Number(!!a.isPinned) || (a.pinnedAt===b.pinnedAt?0: +(new Date(b.pinnedAt??8640000000000000)) - +(new Date(a.pinnedAt??8640000000000000)));
for(let seed=1;seed<=30;seed++) {
  // Lots of equal edit timestamps exercise pagination ties; updatedAt noise must have no effect.
  const rows:IdeaRecency[]=Array.from({length:170},(_,i)=>({id:String(i).padStart(4,"0"),createdAt:date((i*31+seed)%190),editedAt:i%3?date((i*17+seed)%35+170):null,isPinned:i%23===0,pinnedAt:i%23===0?date(i%4):null,updatedAt:date(10000+i)}));
  const all=[...rows].sort(compareIdeaRecency);
  for(const size of [1,7,20,100])for(let skip=0;skip<rows.length;skip+=size) {
    const created=[...rows].sort((a,b)=>pin(a,b)||+new Date(b.createdAt)-+new Date(a.createdAt)||b.id.localeCompare(a.id)).slice(0,skip+size);
    const edited=rows.filter(r=>r.editedAt).sort((a,b)=>pin(a,b)||+new Date(b.editedAt!)-+new Date(a.editedAt!)||+new Date(b.createdAt)-+new Date(a.createdAt)||b.id.localeCompare(a.id)).slice(0,skip+size);
    assert.deepEqual(recentIdeaIds(created,edited,skip,size),all.slice(skip,skip+size).map(r=>r.id));
  }
}
assert(compareIdeaRecency({id:"old-edited",createdAt:date(1),editedAt:date(30)},{id:"new",createdAt:date(20)})<0);
for(const text of ["🤝","👨‍👩‍👧‍👦","👍🏽 🚀","🇷🇺","1️⃣","❤️"])assert(isEmojiMessage(text),text);
for(const text of ["", "  ","123","ok 👍","https://a.ru", "👍!"])assert(!isEmojiMessage(text),text);
for(const locale of ["ru","en","cn"])for(const terminal of [false,true]) {
  const docs=knowledgeDocuments(locale,terminal);
  assert.equal(new Set(docs.map(d=>d.id)).size,docs.length);
  assert(docs.every(d=>d.title && d.blocks.some(b=>b.text)));
  assert(docs.filter(d=>d.parent==="terminal").length>=8);
  assert(docs.some(d=>d.blocks.some(b=>b.text.includes("B-ADJ"))));
  for(const d of docs)if(d.parent)assert(docs.some(p=>p.id===d.parent));
  if(terminal)assert(!docs.some(d=>d.id==="chat"||d.id==="board"));
  else {
    assert(docs.some(d=>d.id==="commission"));
    assert(docs.find(d=>d.id==="faq")?.blocks.every(b=>b.heading && b.text));
  }
}
const data=new Map<string,string>();
const transfer={types:[] as string[],effectAllowed:"",getData:(k:string)=>data.get(k)||"",setData:(k:string,v:string)=>{data.set(k,v);transfer.types=[...data.keys()];}};
const inst={source:"instaforex" as const,ticker:"XPDUSD",dataTicker:"XPDUSD",name:"Palladium",emoji:"palladium"};
writeInstrumentDrag(transfer as unknown as DataTransfer,inst);
assert(hasInstrumentDrag(transfer));assert.equal(transfer.effectAllowed,"copy");assert.equal(readInstrumentDrag(transfer)?.source,"instaforex");assert.equal(readInstrumentDrag(transfer)?.dataTicker,"XPDUSD");
for(const value of ['{',JSON.stringify({source:"bad",ticker:"x",dataTicker:"x"}),"x".repeat(4097)]){data.set("application/x-fomo-instrument",value);assert.equal(readInstrumentDrag(transfer),null);}
assert(!hasInstrumentDrag({types:["text/plain","Files"]}));
console.log("PASS: recency pagination/ties/pins, emoji sequences, knowledge hierarchy/locales, drag identity/invalid payloads");
