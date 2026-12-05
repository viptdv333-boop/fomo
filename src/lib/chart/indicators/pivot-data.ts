import type { Candle } from '../types';
import { pivotBounds, type PivotPeriod } from './pivots';

interface Feed { source: string; ticker: string; adjusted: boolean }
export interface PivotData { bars: Candle[]; pending: boolean; error?: string }
export interface BreadthData { days: { t: number; advancing: number; declining: number; stocks: number }[]; pending: boolean; error?: string }
type Entry = PivotData & { abort: AbortController; retryAt: number; refreshAt: number };

export function pivotDataRequest(period: PivotPeriod, back: number): { interval: string; limit: number } {
  const hours = /^\d+h$/.test(period) ? parseInt(period) : 0;
  const months = period === 'quarter' ? 3 : period === 'year' ? 12 : /^\d+y$/.test(period) ? parseInt(period) * 12 : 1;
  return {
    interval: hours ? '60' : period === 'day' ? 'D' : period === 'week' ? 'W' : 'M',
    limit: Math.min(5000, Math.ceil((back + 3) * (hours || months))),
  };
}

/** Per-engine, lazy HTF feed. No subscriptions, timers or network activity without visible pivots. */
export class PivotDataStore {
  version = 0;
  private feed: Feed | null = null;
  private entries = new Map<string, Entry>();
  private disposed = false;
  private breadth = new Map<string, BreadthData & { abort: AbortController; retry: number }>();
  private listeners = new Set<() => void>();
  constructor(private redraw: () => void, private wallShift: () => number, private fetcher: typeof fetch = (...args) => fetch(...args)) {}
  get shift(): number { return this.wallShift(); }
  configure(feed: Feed | null) {
    if (JSON.stringify(feed) === JSON.stringify(this.feed)) return;
    for (const entry of this.entries.values()) entry.abort.abort();
    for (const entry of this.breadth.values()) entry.abort.abort();
    this.breadth.clear();
    this.entries.clear(); this.feed = feed; this.version++;
  }
  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private changed() { this.version++; this.redraw(); for (const listener of this.listeners) listener(); }
  destroy() { this.disposed = true; this.configure(null); this.listeners.clear(); }
  read(period: PivotPeriod, back: number, asOf: number, refreshPeriod = period): PivotData {
    if (!this.feed || this.disposed) return { bars: [], pending: false };
    const { interval, limit } = pivotDataRequest(period, back);
    const start = pivotBounds(asOf, refreshPeriod, this.shift)[0];
    return this.readPage(interval, limit, asOf, start);
  }
  readCandles(interval: string, limit: number, asOf: number): PivotData {
    const bucket = limit <= 2000 ? 200 : 1000;
    return this.readPage(interval, Math.max(2, Math.min(30000, Math.ceil(limit / bucket) * bucket)), asOf, Math.floor(asOf / 86400_000) * 86400_000, true);
  }
  readBreadth(asOf: number): BreadthData {
    if (this.disposed) return { days: [], pending: false };
    const key = new Date(asOf + this.shift).toISOString().slice(0, 10), old = this.breadth.get(key);
    if (old && (old.pending || !old.error || Date.now() < old.retry)) return old;
    const abort = new AbortController(), entry = { days: [], pending: true, abort, retry: 0 } as BreadthData & { abort: AbortController; retry: number };
    this.breadth.set(key, entry);
    while (this.breadth.size > 4) { const first = this.breadth.keys().next().value!; this.breadth.get(first)?.abort.abort(); this.breadth.delete(first); }
    const timer = setTimeout(() => abort.abort(), 55_000);
    void this.fetcher(`/api/market-breadth?to=${key}`, { signal: abort.signal }).then(async response => {
      if (!response.ok) throw new Error('ind.selected.breadthUnavailable');
      const data = await response.json();
      if (this.breadth.get(key) !== entry || this.disposed) return;
      entry.days = Array.isArray(data.days) ? data.days.filter((d: any) => [d.t, d.advancing, d.declining, d.stocks].every(Number.isFinite)) : [];
      if (!entry.days.length) throw new Error('ind.selected.breadthUnavailable');
      entry.pending = false; this.changed();
    }).catch(() => {
      if (this.breadth.get(key) !== entry || this.disposed) return;
      entry.pending = false; entry.error = 'ind.selected.breadthUnavailable'; entry.retry = Date.now() + 60_000; this.changed();
    }).finally(() => clearTimeout(timer));
    return entry;
  }
  private readPage(interval: string, limit: number, asOf: number, start: number, live = false): PivotData {
    if (!this.feed || this.disposed) return { bars: [], pending: false };
    const baseKey = `${live ? 'live:' : ''}${interval}`;
    const key = `${baseKey}|${limit}|${start}`;
    const existing = this.entries.get(key);
    if (existing && (existing.pending || (!existing.error && Date.now() < existing.refreshAt) || (existing.error && Date.now() < existing.retryAt))) return existing;
    // Selecting more periods lowers the shared drawing budget. Reuse a larger native page already
    // fetched (or in flight) instead of refetching H1/D/W at each checkbox click.
    for (const [cachedKey, cached] of this.entries) {
      const [base, size, anchor] = cachedKey.split('|');
      if (base === baseKey && Number(anchor) === start && !cached.error &&
          (cached.pending || Date.now() < cached.refreshAt) && (Number(size) >= limit || cached.bars.length >= limit)) return cached;
    }
    const feed = this.feed, abort = new AbortController();
    const retained = existing?.bars ?? [];
    const entry: Entry = { bars: retained, pending: true, abort, retryAt: 0, refreshAt: Infinity };
    this.entries.set(key, entry);
    // Bound resources when a user tries many periods / history depths in the settings dialog.
    while (this.entries.size > 20) {
      const oldest = this.entries.keys().next().value!;
      this.entries.get(oldest)?.abort.abort(); this.entries.delete(oldest);
    }
    const qs = new URLSearchParams({ source: feed.source, ticker: feed.ticker, interval, limit: String(live && retained.length ? Math.min(limit, 200) : Math.min(limit, 5000)) });
    if (feed.adjusted) qs.set('backadjust', '1');
    // Also works for a chart scrolled into history / replay. No future period can enter the result.
    qs.set('to', String(asOf));
    const timeout = setTimeout(() => abort.abort(), 25_000);
    const page = async (query: URLSearchParams): Promise<Candle[]> => {
      const response = await this.fetcher(`/api/klines?${query}`, { signal: abort.signal });
      if (!response.ok) throw new Error('ind.pivot.feedError');
      const data = await response.json();
      if (data.error) throw new Error('ind.pivot.feedError');
      const rows: unknown[] = Array.isArray(data) ? data : data.candles;
      if (!Array.isArray(rows)) throw new Error('ind.pivot.feedError');
      const shift = feed.source === 'moex' ? Number(data.serverTzOffsetMin || 0) * 60_000 - this.shift : 0;
      return rows.filter((row: any) => row && [row.open ?? row.o, row.high ?? row.h, row.low ?? row.l, row.close ?? row.c].every(v => v !== null && v !== undefined)).map((row: any) => ({
        t: Number(row.timestamp ?? row.t) + shift, o: Number(row.open ?? row.o), h: Number(row.high ?? row.h),
        l: Number(row.low ?? row.l), c: Number(row.close ?? row.c), v: Number(row.volume ?? row.v ?? 0),
      })).filter(c => [c.t, c.o, c.h, c.l, c.c, c.v].every(Number.isFinite) && c.h >= c.l).sort((a, b) => a.t - b.t);
    };
    void (async () => {
      let bars = await page(qs);
      if (live && retained.length) bars = [...retained, ...bars];
      // Upstreams cap pages (e.g. Bybit 1000). Page only when the requested history needs it.
      for (let n = 1; !(live && retained.length) && bars.length < limit && bars.length > 0 && n < (live ? 32 : 6); n++) {
        const earliest = bars[0].t, query = new URLSearchParams(qs);
        query.set('to', String(earliest - 1)); query.set('limit', String(Math.min(5000, limit - bars.length)));
        const older = (await page(query)).filter(c => c.t < earliest);
        if (!older.length) break;
        bars = [...older, ...bars];
      }
      bars = [...new Map(bars.map(c => [c.t, c])).values()].sort((a, b) => a.t - b.t).slice(-limit);
      if (!bars.length) throw new Error('ind.pivot.noHistory');
      if (this.entries.get(key) !== entry || this.feed !== feed || this.disposed) return;
      entry.bars = bars; entry.pending = false;
      // Allow final OHLC corrections around a period rollover; no permanent background polling.
      const latest = bars[bars.length - 1].t;
      entry.refreshAt = live ? Date.now() + 30_000 : latest < start || asOf - start < 300_000 ? Date.now() + 60_000 : Infinity;
      this.changed();
    })().catch(error => {
      if (this.entries.get(key) !== entry || this.feed !== feed || this.disposed) return;
      entry.pending = false; entry.error = error instanceof Error && error.message === 'ind.pivot.noHistory' ? error.message : 'ind.pivot.feedError'; entry.retryAt = Date.now() + 60_000;
      this.changed();
    }).finally(() => clearTimeout(timeout));
    return entry;
  }
}
