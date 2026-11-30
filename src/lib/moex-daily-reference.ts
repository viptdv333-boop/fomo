/** MOEX day change uses the previous DAILY CANDLE close, just like the chart.
 * Broker GetClosePrices (auction/settlement) and today's open are different bases.
 * Shared by list/single quotes and the daily chart; no Next/DB imports. */
import { getIssJson, type Feed } from "./algopack-feed";
import { issSecurityPath, type MoexSecurity } from "./moex-resolve";
import { algopackKey, tinkoffToken, keyId } from "./data/moex-keys";
import { nextDay, wallDay } from "./continuous-futures";

export interface DailyBar { timestamp: number; open: number; high: number; low: number; close: number; volume: number }
export interface DailyReference { previousClose: number; previousCloseDay: string; changeDay: string; current?: DailyBar }
export interface ReferenceFeed { ap: boolean; realtime: boolean }
const MSK = 10800000, TTL = 10 * 60000;
export function quoteDay(time: string | number): string {
  const t = typeof time === "number" ? time : Date.parse(time);
  return new Date((Number.isFinite(t) ? t : Date.now()) + MSK).toISOString().slice(0, 10);
}
export function dailyReference(rows: readonly DailyBar[], day: string): DailyReference | null {
  const sorted = rows.filter((r) => Number.isFinite(r.timestamp) && Number.isFinite(r.close) && r.close > 0).slice().sort((a, b) => a.timestamp - b.timestamp);
  const previous = sorted.filter((r) => wallDay(r.timestamp) < day).at(-1);
  if (!previous) return null;
  return { previousClose: previous.close, previousCloseDay: wallDay(previous.timestamp), changeDay: day, current: sorted.find((r) => wallDay(r.timestamp) === day) };
}
const state = globalThis as unknown as { __moexDailyRef?: { cache: Map<string, { at: number; ref: DailyReference }>; pending: Map<string, Promise<DailyReference | null>> } };
const S = (state.__moexDailyRef ??= { cache: new Map(), pending: new Map() });
function cacheKey(sec: MoexSecurity, day: string, feed: ReferenceFeed): string {
  return `${sec.engine}:${sec.market}:${sec.board}:${sec.secid}:${day}:${feed.ap ? keyId(algopackKey()) : "public"}:${feed.realtime ? keyId(tinkoffToken()) : "delayed"}`;
}
/** Same-day reference only; price delivery must not wait for candle history. */
export function cachedDailyReference(sec: MoexSecurity, day: string, feed: ReferenceFeed): DailyReference | null {
  return S.cache.get(cacheKey(sec, day, feed))?.ref ?? null;
}
/** The daily chart's finalized rows (including an accepted real-time tail) win over a cached base. */
export function rememberDailyReference(sec: MoexSecurity, rows: DailyBar[], day: string, feed: ReferenceFeed): DailyReference | null {
  const ref = dailyReference(rows, day);
  if (!ref) return null;
  const key = cacheKey(sec, day, feed);
  S.cache.delete(key); S.cache.set(key, { at: Date.now(), ref });
  while (S.cache.size > 2000) S.cache.delete(S.cache.keys().next().value!);
  return ref;
}
export async function loadDailyReference(sec: MoexSecurity, day: string, mode: ReferenceFeed): Promise<DailyReference | null> {
  const key = cacheKey(sec, day, mode), hit = S.cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.ref;
  const pending = S.pending.get(key); if (pending) return pending;
  const task = (async () => {
    const feed: Feed = { ap: mode.ap, apHits: 0, apMiss: 0, apReason: "" };
    const p = new URLSearchParams({ interval: "24", from: nextDay(day, -90), till: day, "iss.reverse": "true", "iss.meta": "off", "iss.only": "candles" });
    const data = await getIssJson(`${issSecurityPath(sec)}/candles.json?${p}`, feed);
    const block = data?.candles;
    if (!Array.isArray(block?.columns) || !Array.isArray(block.data)) return hit?.ref ?? null;
    const rows: DailyBar[] = block.data.map((r: unknown[]) => {
      const d = Object.fromEntries(block.columns.map((c: string, i: number) => [c, r[i]]));
      return { timestamp: new Date(String(d.begin).replace(" ", "T")).getTime(), open: Number(d.open), high: Number(d.high), low: Number(d.low), close: Number(d.close), volume: Number(d.volume ?? 0) };
    });
    // A chart may have supplied a newer finalized reference while this fetch was in flight.
    const fresh = S.cache.get(key);
    if (fresh && fresh !== hit) return fresh.ref;
    return rememberDailyReference(sec, rows, day, mode) ?? hit?.ref ?? null;
  })().catch(() => hit?.ref ?? null).finally(() => { S.pending.delete(key); });
  S.pending.set(key, task); return task;
}
export function withDailyChange<T extends { price: number; change: number; changePercent: number }>(q: T, ref: DailyReference | null): T & Partial<DailyReference> {
  if (!ref) return q;
  const change = q.price - ref.previousClose;
  return { ...q, previousClose: ref.previousClose, previousCloseDay: ref.previousCloseDay, changeDay: ref.changeDay, change, changePercent: change / ref.previousClose * 100 };
}
