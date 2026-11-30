import type { Candle } from "./types";
import { cleanCandles } from "./candles";

export interface SecondsPage { candles: Candle[]; exhausted: boolean; state: "ready" | "loading" | "unavailable" }
/** A pending/failed upstream is NOT an empty final page. Keep the scroll cursor retryable. */
export async function fetchSecondsPage(ticker: string, interval: string, limit: number, to?: number, signal?: AbortSignal, adjusted = false): Promise<SecondsPage> {
  const p = new URLSearchParams({ ticker, interval, limit: String(limit) });
  if (to !== undefined) p.set("to", String(to));
  if (adjusted) p.set("backadjust", "1");
  for (let attempt = 0; attempt < 30; attempt++) {
    const r = await fetch(`/api/seconds-history?${p}`, { signal, cache: "no-store" });
    if (r.status !== 202 && !r.ok) throw new Error("Seconds history unavailable");
    const j = await r.json();
    const state = j.history?.state;
    if (!["ready", "loading", "unavailable"].includes(state) || !Array.isArray(j.candles)) throw new Error("Invalid seconds history response");
    const candles = cleanCandles(j.candles.map((b: any) => ({ t: b.timestamp, o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume })), adjusted);
    if (!candles.length && state === "ready" && j.history.exhausted !== true && Number.isFinite(j.history.nextTo)) {
      const previous = Number(p.get("to") ?? Infinity);
      if (j.history.nextTo >= previous) throw new Error("Seconds history cursor did not advance");
      p.set("to", String(j.history.nextTo));
      continue;
    }
    if (state === "loading" && candles.length < limit && attempt < 29) {
      await new Promise<void>((resolve, reject) => {
        const abort = () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); };
        const timer = setTimeout(() => { signal?.removeEventListener("abort", abort); resolve(); }, 1000);
        if (signal?.aborted) abort(); else signal?.addEventListener("abort", abort, { once: true });
      });
      continue;
    }
    return { candles, exhausted: j.history.exhausted === true, state };
  }
  throw new Error("Seconds history pending");
}
