/** Server-only, persistent one-second OHLCV. No retention limit and no whole-history RAM cache.
 * Fixed slots allow cumulative seconds to be replaced without duplicating volume. Coverage is
 * committed AFTER the data, so a failed write never presents a partial bucket as complete.
 * Each exchange day is at most 3.46 MB (sparse on disk); reads touch one day at a time. */
import { mkdir, open, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { randomUUID } from "node:crypto";
import { MSK_MS, type SecWire } from "./moex-seconds";
import type { Candle } from "./chart/types";

const DAY = 86400000, SLOT = 40;
type Range = [number, number]; // UTC, [from, to)
interface Coverage { version: 1; ranges: Range[] }
const globals = globalThis as unknown as { __secondsDiskLocks?: Map<string, Promise<unknown>> };
const locks = (globals.__secondsDiskLocks ??= new Map());
const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === "ENOENT";
export const exchangeDay = (t: number) => new Date(t + MSK_MS).toISOString().slice(0, 10);
export const dayStart = (day: string) => Date.parse(day + "T00:00:00+03:00");

function mergeRanges(rows: Range[]): Range[] {
  const out: Range[] = [];
  for (const r of rows.sort((a, b) => a[0] - b[0])) {
    const p = out.at(-1);
    if (p && r[0] <= p[1]) p[1] = Math.max(p[1], r[1]);
    else out.push([...r]);
  }
  return out;
}

export class SecondsArchive {
  readonly root: string;
  constructor(root = process.env.SECONDS_ARCHIVE_DIR || join(process.cwd(), ".data", "seconds")) { this.root = resolve(root); }
  private dir(key: string) {
    if (!/^[A-Za-z0-9_.-]{1,100}$/.test(key) || key.includes("..")) throw new Error("Invalid seconds archive key");
    return join(this.root, key);
  }
  private async serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = locks.get(key) ?? Promise.resolve();
    const task = previous.catch(() => {}).then(fn);
    locks.set(key, task);
    try { return await task; } finally { if (locks.get(key) === task) locks.delete(key); }
  }
  private async coverage(dir: string, day: string): Promise<Coverage> {
    try {
      const c = JSON.parse(await readFile(join(dir, day + ".json"), "utf8")) as Coverage;
      if (c.version !== 1 || !Array.isArray(c.ranges) || c.ranges.some((r) => !Array.isArray(r) || r.length !== 2 || !r.every(Number.isFinite) || r[0] >= r[1])) throw new Error("Invalid seconds coverage");
      return c;
    } catch (e) { if (missing(e)) return { version: 1, ranges: [] }; throw e; }
  }
  /** Bars must be cumulative and complete for [from,to), including seconds without trades.
   * The current, still forming second must stay out of this range. */
  async put(key: string, bars: readonly SecWire[], from: number, to: number): Promise<void> {
    from = Math.ceil(from / 1000) * 1000;
    to = Math.floor(to / 1000) * 1000;
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return;
    const dir = this.dir(key);
    for (let begin = dayStart(exchangeDay(from)); begin < to; begin += DAY) {
      const day = exchangeDay(begin), end = begin + DAY;
      const lo = Math.max(from, begin), hi = Math.min(to, end);
      await this.serial(join(dir, day), async () => {
        await mkdir(dir, { recursive: true });
        const old = await this.coverage(dir, day);
        // Invalidate the replaced span BEFORE touching bytes. A process failure
        // during an in-place write leaves a retryable gap, never a supposedly complete corrupt bucket.
        const remaining: Range[] = old.ranges.flatMap(([a, b]) => {
          if (b <= lo || a >= hi) return [[a, b] as Range];
          const keep: Range[] = [];
          if (a < lo) keep.push([a, lo]);
          if (b > hi) keep.push([hi, b]);
          return keep;
        });
        if (JSON.stringify(remaining) !== JSON.stringify(old.ranges)) {
          const before = join(dir, `${day}.${randomUUID()}.tmp`);
          await writeFile(before, JSON.stringify({ version: 1, ranges: remaining }));
          await rename(before, join(dir, day + ".json"));
        }
        const file = join(dir, day + ".bin");
        const h = await open(file, "r+").catch(async (e) => { if (!missing(e)) throw e; return open(file, "w+"); });
        try {
          // Clear the replaced range too: a corrected tape can remove a previously recorded second.
          const buf = Buffer.alloc(((hi - lo) / 1000) * SLOT);
          for (const w of bars) {
            if (w[0] < lo || w[0] >= hi) continue;
            if (w[0] % 1000 || !w.every(Number.isFinite) || w[1] <= 0 || w[2] < Math.max(w[1], w[4]) || w[3] > Math.min(w[1], w[4]) || w[3] <= 0 || w[5] < 0) throw new Error("Invalid archived second");
            const at = ((w[0] - lo) / 1000) * SLOT;
            for (let n = 1; n <= 5; n++) buf.writeDoubleLE(w[n], at + (n - 1) * 8);
          }
          let offset = 0;
          while (offset < buf.length) {
            const { bytesWritten } = await h.write(buf, offset, buf.length - offset, ((lo - begin) / 1000) * SLOT + offset);
            if (!bytesWritten) throw new Error("Short seconds archive write");
            offset += bytesWritten;
          }
          await h.sync();
        } finally { await h.close(); }
        const temp = join(dir, `${day}.${randomUUID()}.tmp`);
        await writeFile(temp, JSON.stringify({ version: 1, ranges: mergeRanges([...old.ranges, [lo, hi]]) }));
        await rename(temp, join(dir, day + ".json"));
      });
    }
  }
  async days(key: string): Promise<string[]> {
    try { return (await readdir(this.dir(key))).filter((s) => /^\d{4}-\d{2}-\d{2}\.json$/.test(s)).map((s) => s.slice(0, 10)).sort(); }
    catch (e) { if (missing(e)) return []; throw e; }
  }
  async covers(key: string, from: number, to: number): Promise<boolean> {
    const dir = this.dir(key);
    for (let begin = dayStart(exchangeDay(from)); begin < to; begin += DAY) {
      const c = await this.coverage(dir, exchangeDay(begin));
      if (!c.ranges.some(([a, b]) => a <= Math.max(from, begin) && b >= Math.min(to, begin + DAY))) return false;
    }
    return true;
  }
  /** Chart timestamps are UTC + MSK, matching the live SecondsAgg. Only FULL buckets.
   * `to` is inclusive in chart time, as in /api/klines. No hour/date retention cutoff. */
  async page(key: string, periodMs: number, to: number, limit: number): Promise<Candle[]> {
    if (![1000, 5000, 10000, 15000, 30000].includes(periodMs) || !Number.isFinite(to) || limit < 1 || limit > 5000) throw new Error("Invalid seconds page");
    const dir = this.dir(key), out: Candle[] = [];
    const lastDay = exchangeDay(to - MSK_MS);
    for (const day of (await this.days(key)).filter((d) => d <= lastDay).reverse()) {
      const bars = await this.serial(join(dir, day), async () => {
        const c = await this.coverage(dir, day), start = dayStart(day);
        const h = await open(join(dir, day + ".bin"), "r");
        try {
          const size = (await h.stat()).size;
          if (size > 86400 * SLOT || size % SLOT) throw new Error("Corrupt seconds archive");
          const buf = Buffer.alloc(size);
          let offset = 0;
          while (offset < size) {
            const { bytesRead } = await h.read(buf, offset, size - offset, offset);
            if (!bytesRead) throw new Error("Short seconds archive read");
            offset += bytesRead;
          }
          const rows: Candle[] = [];
          for (const [a, b] of c.ranges) {
            for (let t = Math.ceil((a + MSK_MS) / periodMs) * periodMs; t <= to && t - MSK_MS + periodMs <= b; t += periodMs) {
              let bar: Candle | null = null;
              for (let s = t - MSK_MS; s < t - MSK_MS + periodMs; s += 1000) {
                const at = ((s - start) / 1000) * SLOT;
                if (at < 0 || at + SLOT > size || !buf.readDoubleLE(at)) continue;
                const v = Array.from({ length: 5 }, (_, n) => buf.readDoubleLE(at + n * 8));
                if (!v.every(Number.isFinite)) throw new Error("Corrupt seconds OHLCV");
                if (!bar) bar = { t, o: v[0], h: v[1], l: v[2], c: v[3], v: v[4] };
                else { bar.h = Math.max(bar.h, v[1]); bar.l = Math.min(bar.l, v[2]); bar.c = v[3]; bar.v += v[4]; }
              }
              if (bar) rows.push(bar);
            }
          }
          return rows;
        } finally { await h.close(); }
      });
      out.unshift(...bars.slice(-Math.max(0, limit - out.length)));
      if (out.length >= limit) break;
    }
    return out;
  }
}

const singleton = globalThis as unknown as { __fomoSecondsArchive?: SecondsArchive };
export const secondsArchive = (singleton.__fomoSecondsArchive ??= new SecondsArchive());
