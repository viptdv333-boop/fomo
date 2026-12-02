import type { Candle } from "./types";

/** Aggregate a small HTTP tail on the existing chart grid. Never replace a full bar with a partial first bucket. */
export function aggregateTail(native: Candle[], stepMs: number, chart: Candle[]): Candle[] {
  const dayMs = 86_400_000;
  const anchors = new Map<number, number>();
  const first = native[0]?.t;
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
