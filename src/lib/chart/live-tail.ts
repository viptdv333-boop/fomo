import type { Candle } from "./types";
import { cleanCandles } from "./candles";
import { intervalPlan } from "./intervals";
import { intervalToMs } from "./format";
import { keepLive, MSK_MS, type LiveMemo } from "./live-bar";
import type { SecSnapshot } from "../moex-seconds";

/** Complete MOEX intraday bars already present in the subscription snapshot, in the chart's time basis. */
export function snapshotTail(snapshot: SecSnapshot, interval: string, chart: Candle[], tzMs: number): Candle[] {
  const step = intervalToMs(interval);
  if (!(step >= 60_000 && step < 86_400_000) || !snapshot.bars.length) return [];
  const offset = MSK_MS-tzMs;
  const unique = new Map(snapshot.bars.map(w => [w[0], w]));
  const seconds = cleanCandles([...unique.values()].sort((a,b)=>a[0]-b[0]).map(w=>({t:w[0]+offset,o:w[1],h:w[2],l:w[3],c:w[4],v:w[5]})));
  const plan = intervalPlan(interval,"moex");
  if (plan.ratio > 1) return aggregateTail(seconds,step,chart,snapshot.since+offset).filter(c=>c.t-offset >= snapshot.since);
  const out: Candle[]=[];
  for (const c of seconds) {
    const t=Math.floor((c.t+tzMs)/step)*step-tzMs;
    if(t-offset < snapshot.since) continue; // The snapshot starts inside this bucket: its open/volume are unknown.
    const prev=out.at(-1);
    if(prev?.t===t) { prev.h=Math.max(prev.h,c.h);prev.l=Math.min(prev.l,c.l);prev.c=c.c;prev.v+=c.v; }
    else out.push({...c,t});
  }
  return out;
}

/** A slower initial HTTP answer cannot erase bars/quotes that the live subscription already delivered. */
export function preserveLoadedLive(fresh: Candle[], current: Candle[], memo: LiveMemo | null, now: number): Candle[] {
  if (!fresh.length || !memo || now-memo.at>60_000) return fresh;
  const end=fresh.at(-1)!.t;
  return fresh.map(c=>keepLive(c,memo,now,60_000)).concat(current.slice(-120).filter(c=>c.t>end));
}

/** Aggregate a small HTTP tail on the existing chart grid. Never replace a full bar with a partial first bucket. */
export function aggregateTail(native: Candle[], stepMs: number, chart: Candle[], coveredFrom?: number): Candle[] {
  const dayMs = 86_400_000;
  const anchors = new Map<number, number>();
  const first = coveredFrom ?? native[0]?.t;
  if (first === undefined) return [];
  for (let i = chart.length - 1; i >= 0; i--) {
    const day = Math.floor(chart[i].t / dayMs);
    if (day < Math.floor(first / dayMs)) break;
    if (!anchors.has(day)) anchors.set(day, chart[i].t);
  }
  const out: Candle[] = [];
  for (const c of native) {
    const anchor = anchors.get(Math.floor(c.t / dayMs));
    // A new session needs the full load to establish its grid, as in liveTarget().
    if (anchor === undefined) continue;
    const t = anchor + Math.floor((c.t - anchor) / stepMs) * stepMs;
    if (t < first) continue;
    const prev = out.at(-1);
    if (prev?.t === t) {
      prev.h = Math.max(prev.h, c.h);
      prev.l = Math.min(prev.l, c.l);
      prev.c = c.c;
      prev.v += c.v;
    } else out.push({ ...c, t });
  }
  return out;
}

/** Coalesce load/wake/poll requests, including one that arrives during HTTP. A late first history answer cannot cancel a repair. */
export function tailRefreshQueue(refresh: () => Promise<void>, ready: () => boolean) {
  let disposed = false;
  let busy = false;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastStart = -Infinity;
  const request = () => {
    if (disposed || !ready()) return;
    pending = true;
    if (busy || timer !== undefined) return;
    const wait = Math.max(0, 2000 - (Date.now() - lastStart));
    timer = setTimeout(() => {
      timer = undefined;
      if (disposed || !ready()) { pending = false; return; }
      pending = false;
      busy = true;
      lastStart = Date.now();
      void refresh().catch(() => {}).finally(() => {
        busy = false;
        if (pending) request();
      });
    }, wait);
  };
  return { request, dispose() { disposed = true; pending = false; clearTimeout(timer); } };
}
