import { migrateMarketData } from "../retired-market-source";
import { findInstrument, rememberInstrument, type TerminalInstrument } from "@/lib/terminal-data";

const SOURCES = ["moex", "bybit", "binance", "forex", "instaforex", "yahoo", "databento", "twelvedata"];
export const watchItemKey = (i: { source: string; dataTicker: string }) => `${i.source}:${i.dataTicker}`;

export function cleanWatchItems(raw: unknown): TerminalInstrument[] {
  raw=migrateMarketData(raw);
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: TerminalInstrument[] = [];
  for (const i of raw) {
    if (!i || typeof i.ticker !== "string" || typeof i.dataTicker !== "string" || !SOURCES.includes(i.source)) continue;
    const key = watchItemKey(i);
    if (seen.has(key)) continue;
    seen.add(key);
    const known = findInstrument(i.source, i.dataTicker);
    const item: TerminalInstrument = { ticker: i.ticker, name: typeof i.name === "string" ? i.name : i.ticker, source: i.source, dataTicker: i.dataTicker, emoji: known?.emoji ?? (typeof i.emoji === "string" ? i.emoji : ""), ...(i.group ? { group: i.group } : {}), ...(i.unit ? { unit: i.unit } : {}) };
    if (!known) rememberInstrument(item);
    out.push(item);
  }
  return out;
}
