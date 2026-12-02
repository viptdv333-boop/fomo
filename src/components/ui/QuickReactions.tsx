"use client";

import React, {useEffect, useState} from "react";
import {useT} from "@/lib/i18n/client";
import {addRecentEmoji, emojiName, parseRecentEmojis, quickReactions, RECENT_EMOJI_KEY} from "@/lib/emoji-catalog";
import {EmojiGlyph} from "./EmojiGlyph";
import EmojiPicker from "./EmojiPicker";

/** The same expanded quick row for room/DM action menus on the web and in the apps. */
export default function QuickReactions({selected,onReact,fallback=[]}:{selected:string[];onReact:(value:string)=>void;fallback?:readonly string[]}) {
  const {t}=useT();
  const [recent,setRecent]=useState<string[]>([]);
  useEffect(()=>{
    const read=()=>{try{setRecent(parseRecentEmojis(localStorage.getItem(RECENT_EMOJI_KEY)))}catch{}};
    read();window.addEventListener("fomo:emoji-recent",read);window.addEventListener("storage",read);
    return()=>{window.removeEventListener("fomo:emoji-recent",read);window.removeEventListener("storage",read)};
  },[]);
  const choose=(value:string)=>{
    const next=addRecentEmoji(recent,value);setRecent(next);
    try{localStorage.setItem(RECENT_EMOJI_KEY,JSON.stringify(next))}catch{}
    window.dispatchEvent(new Event("fomo:emoji-recent"));onReact(value);
  };
  return <div className="femoji-quick" aria-label={t("chat2.reaction")}>
    {quickReactions(recent,selected,fallback).map(value=><button key={value} type="button" title={emojiName(value)} aria-label={emojiName(value)} aria-pressed={selected.includes(value)} onClick={()=>choose(value)}><EmojiGlyph value={value} size={28}/></button>)}
    <EmojiPicker reaction selected={selected} onSelect={choose}/>
  </div>;
}
