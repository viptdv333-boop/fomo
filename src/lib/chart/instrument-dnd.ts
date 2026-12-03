import type { TerminalInstrument } from "@/lib/terminal-data";
import { cleanWatchItems } from "./watchlist-items";

export const INSTRUMENT_DRAG_TYPE = "application/x-fomo-instrument";
export function hasInstrumentDrag(data: Pick<DataTransfer, "types">): boolean {
  return Array.from(data.types).includes(INSTRUMENT_DRAG_TYPE);
}
export function writeInstrumentDrag(data: DataTransfer, inst: TerminalInstrument): void {
  data.effectAllowed = "copy";
  data.setData(INSTRUMENT_DRAG_TYPE, JSON.stringify({ source: inst.source, ticker: inst.ticker, dataTicker: inst.dataTicker, name: inst.name }));
  data.setData("text/plain", inst.ticker);
}
export function readInstrumentDrag(data: Pick<DataTransfer, "getData">): TerminalInstrument | null {
  try {
    const text = data.getData(INSTRUMENT_DRAG_TYPE);
    if (!text || text.length > 4096) return null;
    return cleanWatchItems([JSON.parse(text)])[0] ?? null;
  } catch { return null; }
}
