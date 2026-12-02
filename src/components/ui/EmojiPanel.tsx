"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { addRecentEmoji, categoryName, customEmoji, EMOJI_CATEGORIES, emojiName, parseRecentEmojis, QUICK_REACTIONS, RECENT_EMOJI_KEY, searchEmojis, type EmojiItem } from "@/lib/emoji-catalog";
import { EmojiGlyph } from "./EmojiGlyph";
import "./emoji-panel.css";

export function EmojiCategoryIcon({name}:{name:string}) {
  if(name.startsWith(":")) return <EmojiGlyph value={name} size={23} />;
  const paths:Record<string,string>={clock:"M12 7v5l3 2",smile:"M8 14q4 5 8 0M8 9h.01M16 9h.01",heart:"M12 20 4 12C-2 5 8 1 12 7c4-6 14-2 8 5Z",hand:"M8 12V5a2 2 0 0 1 4 0v6-7a2 2 0 0 1 4 0v8-5a2 2 0 0 1 4 0v8q0 7-7 7h-1q-4 0-6-4l-3-5q-1-3 2-3l3 4",chart:"M4 4v16h17M7 15l4-5 4 3 6-8",leaf:"M4 20 17 7M5 16C-2 5 12 2 21 3c0 11-4 19-14 14",cup:"M4 8h12v9q0 4-6 4t-6-4ZM16 9h3q5 0 2 5h-5M7 3v2M12 3v2",star:"m12 2 3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1Z",flag:"M5 22V3q4-4 8 0t8 0v11q-4 4-8 0t-8 0"};
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{(name==="clock"||name==="smile")&&<circle cx="12" cy="12" r="9"/>}<path d={paths[name]??paths.smile}/></svg>;
}

/** Shared Telegram-style picker; stable values are persisted by the message/reaction APIs. */
export default function EmojiPanel({onSelect, selected = [], reaction = false}:{onSelect:(value:string)=>void;selected?:string[];reaction?:boolean}) {
  const {locale}=useT();
  const [query,setQuery]=useState("");
  const [tab,setTab]=useState<"emoji"|"stickers">("emoji");
  const [recent,setRecent]=useState<string[]>([]);
  const [active,setActive]=useState("recent");
  const scroll=useRef<HTMLDivElement>(null);
  const ru=locale!=="en"&&locale!=="cn";
  const words=ru?{emoji:"Эмодзи",stickers:"Стикеры",search:"Поиск эмодзи или тикера",empty:"Ничего не найдено",popular:"Популярные",results:"Результаты поиска"}:locale==="cn"?{emoji:"表情",stickers:"贴纸",search:"搜索表情或代码",empty:"未找到",popular:"常用",results:"搜索结果"}:{emoji:"Emoji",stickers:"Stickers",search:"Search emoji or ticker",empty:"Nothing found",popular:"Popular",results:"Search results"};
  useEffect(()=>{try{setRecent(parseRecentEmojis(localStorage.getItem(RECENT_EMOJI_KEY)))}catch{}},[]);
  const choose=(value:string)=>{
    const next=addRecentEmoji(recent,value);setRecent(next);
    try{localStorage.setItem(RECENT_EMOJI_KEY,JSON.stringify(next))}catch{}
    onSelect(value);
  };
  const all=searchEmojis(query,tab==="stickers");
  const categories=EMOJI_CATEGORIES.filter(c=>tab!=="stickers"||["recent","fomo","moex"].includes(c.key));
  const defaults=[...QUICK_REACTIONS,":fomo-bull:",":fomo-bear:",":fomo-rocket:",":fomo-diamond:",":moex-sber:",":moex-gazp:",":moex-lkoh:",":moex-ydex:"];
  const currentRecent=(recent.length?recent:defaults).filter(v=>tab!=="stickers"||["fomo","moex"].includes(customEmoji(v)?.category??""));
  const recentItems:EmojiItem[]=currentRecent.map(value=>({value,name:emojiName(value),category:"recent"}));
  const sections=query.trim()?[{key:"search",name:words.results,items:all}]:categories.map(c=>({key:c.key,name:c.key==="recent"&&!recent.length?words.popular:categoryName(c,locale),items:c.key==="recent"?recentItems:all.filter(e=>e.category===c.key)})).filter(s=>s.items.length);
  if(tab==="emoji"&&!query.trim()) { const order=["recent","faces","gestures","hearts","trading","nature","food","objects","flags","fomo","moex","tickers"];sections.sort((a,b)=>order.indexOf(a.key)-order.indexOf(b.key)); }
  const jump=(key:string)=>{
    if(query) setQuery("");
    setActive(key);
    requestAnimationFrame(()=>{
      const parent=scroll.current, section=parent?.querySelector<HTMLElement>(`[data-emoji-section="${key}"]`);
      if(parent&&section)parent.scrollTo({top:section.offsetTop-parent.offsetTop,behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
    });
  };
  return <div className="femoji-panel" data-reaction={reaction?"1":undefined}>
    <div className="femoji-tabs" role="tablist" aria-label={words.emoji}>
      <button type="button" role="tab" aria-selected={tab==="emoji"} onClick={()=>{setTab("emoji");setActive("recent");if(scroll.current)scroll.current.scrollTop=0}}>{words.emoji}</button>
      <button type="button" role="tab" aria-selected={tab==="stickers"} onClick={()=>{setTab("stickers");setActive("recent");if(scroll.current)scroll.current.scrollTop=0}}>{words.stickers}</button>
    </div>
    <div className="femoji-search"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m16 16 5 5"/></svg><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder={words.search} aria-label={words.search}/></div>
    <div className="femoji-scroll" ref={scroll} onScroll={()=>{
      const parent=scroll.current;if(!parent||query)return;
      const top=parent.getBoundingClientRect().top;
      const visible=[...parent.querySelectorAll<HTMLElement>("[data-emoji-section]")].filter(el=>el.getBoundingClientRect().top<=top+45).at(-1);
      if(visible)setActive(visible.dataset.emojiSection!);
    }}>
      {!all.length&&<p className="femoji-empty" role="status">{words.empty}</p>}
      {sections.map(section=><section key={section.key} data-emoji-section={section.key}>
        <h3>{section.name}<span>{section.items.length}</span></h3>
        <div className="femoji-grid" data-stickers={tab==="stickers"?"1":undefined}>
          {section.items.map(e=><button key={e.value} type="button" title={e.name} aria-label={e.name} aria-pressed={reaction?selected.includes(e.value):undefined} onMouseDown={ev=>ev.preventDefault()} onClick={()=>choose(e.value)}><EmojiGlyph value={e.value} size={tab==="stickers"?56:28}/></button>)}
        </div>
      </section>)}
    </div>
    <div className="femoji-packs" aria-label={ru?"Категории":"Categories"}>{categories.map(c=><button type="button" key={c.key} title={categoryName(c,locale)} aria-label={categoryName(c,locale)} aria-pressed={active===c.key} onClick={()=>jump(c.key)}><EmojiCategoryIcon name={c.icon}/></button>)}</div>
  </div>;
}
