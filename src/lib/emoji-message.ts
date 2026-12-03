import { splitCustomEmoji } from "./emoji-catalog";

// Complete emoji sequences: joined families, skin tones, flags and keycaps. Plain digits and punctuation are text.
const emoji = /^(?:\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*)*|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3)+$/u;
export function isEmojiMessage(text:string):boolean {
  if(!text.trim())return false;
  return splitCustomEmoji(text).every(part=>part.emoji || !part.text.trim() || emoji.test(part.text.replace(/\s/g,"")));
}
