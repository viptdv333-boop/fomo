import { wallDay, type ChainBar, type ChainLoader } from "./continuous-futures";

/** Add live native bars only to the current chain segment, before stitching,
 * back-adjustment and resampling. Historical pages and outgoing legs stay immutable. */
export function continuousLiveLoader(
  load: ChainLoader,
  request: { today: string; to?: number; realtime: boolean },
  live: (secid: string, interval: number, rows: ChainBar[]) => Promise<ChainBar[]>,
): ChainLoader {
  return async (secid, interval, from, till) => {
    const rows = await load(secid, interval, from, till);
    if (!request.realtime || request.to !== undefined || from > request.today || till < request.today || !rows.length) return rows;
    const fresh = await live(secid, interval, rows);
    return fresh.filter(b => wallDay(b.timestamp) >= from && wallDay(b.timestamp) <= till);
  };
}
