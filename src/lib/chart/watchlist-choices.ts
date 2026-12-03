"use client";

import { useEffect, useState } from "react";
import type { TerminalInstrument } from "@/lib/terminal-data";
import { cleanWatchItems } from "./watchlist-items";
import { MAIN_WATCHLIST_KEY, readMainWatchlist } from "./watchlist-main-sync";
import { WATCHLIST_CHANGED } from "./watchlist-pins";

const EXTRA_KEY = "fomo-terminal-watchlists-v1";
export interface WatchlistChoice { id: string; name: string; color?: string; items: TerminalInstrument[] }
export function readWatchlistChoices(): { active: string; lists: WatchlistChoice[] } {
  let raw: any = {};
  try { raw = JSON.parse(localStorage.getItem(EXTRA_KEY) || "{}"); } catch {}
  const lists: WatchlistChoice[] = [{ id: "main", name: typeof raw?.mainName === "string" ? raw.mainName.slice(0,40) : "", items: readMainWatchlist() }];
  const ids = new Set(["main"]);
  for (const l of Array.isArray(raw?.lists) ? raw.lists : []) {
    if (!l || typeof l.id !== "string" || typeof l.name !== "string" || ids.has(l.id)) continue;
    ids.add(l.id); lists.push({ id:l.id,name:l.name.slice(0,40)||"—",items:cleanWatchItems(l.items) });
    if (lists.length === 21) break;
  }
  const order: unknown[] = Array.isArray(raw?.order) ? raw.order : [];
  const rank = (id: string) => { const i=order.indexOf(id);return i<0 ? 100 : i; };
  for(const l of lists) { const c=raw?.colors?.[l.id];if(typeof c==="string" && /^#[0-9a-f]{6}$/i.test(c)) l.color=c; }
  lists.sort((a,b)=>rank(a.id)-rank(b.id));
  return { active: ids.has(raw?.active) ? raw.active : "main", lists };
}

/** Read the existing synchronized store; browsing a list here never changes the sidebar's active list or starts another sync loop. */
export function useWatchlistChoices() {
  const [value,setValue] = useState(readWatchlistChoices);
  useEffect(()=>{
    const refresh=()=>setValue(readWatchlistChoices());
    const storage=(e:StorageEvent)=>{if(e.key===EXTRA_KEY || e.key===MAIN_WATCHLIST_KEY || e.key===null) refresh();};
    refresh(); window.addEventListener(WATCHLIST_CHANGED,refresh);window.addEventListener("storage",storage);
    return()=>{window.removeEventListener(WATCHLIST_CHANGED,refresh);window.removeEventListener("storage",storage);};
  },[]);
  return value;
}
