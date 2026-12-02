import React from "react";
import { customEmoji, emojiName, splitCustomEmoji } from "@/lib/emoji-catalog";

export function EmojiGlyph({ value, size = 24 }: { value: string; size?: number }) {
  const item = customEmoji(value);
  return item ? <img src={item.src} alt={value} title={item.name} draggable={false} loading="lazy" style={{display:"inline-block",width:size,height:size,borderRadius:item.category==="fomo"?0:"50%",objectFit:"contain",verticalAlign:"middle",flexShrink:0}} />
    : <span title={emojiName(value)} style={{fontSize:size,lineHeight:1,verticalAlign:"middle"}}>{value}</span>;
}

export function EmojiText({ text }: { text: string }) {
  const only = !!customEmoji(text.trim());
  return <>{splitCustomEmoji(text).map((p,i)=>p.emoji ? <EmojiGlyph key={i} value={p.text} size={only?72:24} /> : p.text)}</>;
}
