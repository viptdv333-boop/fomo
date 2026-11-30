/** Server-only append journal. Checkpoint follows fsync; an uncommitted tail is
 * truncated on retry. IDs/cursors stay strings. No trade-count-sized RAM index. */
import { mkdir, open, readFile, rename, writeFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type { ExchangeTick } from "./algopack-ticks";
export interface TickCheckpoint { version: 1; cursor: string; bytes: number; count: number; checkedTo: number }
const empty = (): TickCheckpoint => ({ version: 1, cursor: "0", bytes: 0, count: 0, checkedTo: 0 });
const G = globalThis as unknown as { __tradeArchiveLocks?: Map<string, Promise<unknown>> };
const locks = (G.__tradeArchiveLocks ??= new Map());
export class TradeArchive {
  readonly root: string;
  constructor(root = process.env.TRADES_ARCHIVE_DIR || join(process.cwd(), ".data", "trades")) { this.root = resolve(root); }
  private path(key: string, day: string) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(key) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Invalid trade archive path");
    return join(this.root, key, day);
  }
  private async serial<T>(file: string, fn: () => Promise<T>): Promise<T> {
    const task = (locks.get(file) ?? Promise.resolve()).catch(() => {}).then(fn); locks.set(file, task);
    try { return await task; } finally { if (locks.get(file) === task) locks.delete(file); }
  }
  async checkpoint(key: string, day: string): Promise<TickCheckpoint> {
    try {
      const m = JSON.parse(await readFile(this.path(key, day) + ".json", "utf8"));
      if (m.version !== 1 || !/^\d+$/.test(m.cursor) || !Number.isSafeInteger(m.bytes) || m.bytes < 0 || !Number.isSafeInteger(m.count) || m.count < 0 || !Number.isFinite(m.checkedTo)) throw new Error("Invalid trade checkpoint");
      return m;
    } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return empty(); throw e; }
  }
  private async commit(file: string, m: TickCheckpoint) {
    const tmp = `${file}.${randomUUID()}.tmp`;
    const h = await open(tmp, "w", 0o600);
    try { await h.writeFile(JSON.stringify(m)); await h.sync(); } finally { await h.close(); }
    await rename(tmp, file + ".json");
  }
  async append(key: string, day: string, ticks: readonly ExchangeTick[]): Promise<TickCheckpoint> {
    const file = this.path(key, day);
    return this.serial(file, async () => {
      const m = await this.checkpoint(key, day);
      const fresh = ticks.filter((t) => BigInt(t.id) > BigInt(m.cursor));
      if (!fresh.length) return m;
      for (let i = 0; i < fresh.length; i++) if (!/^\d+$/.test(fresh[i].id) || i && BigInt(fresh[i].id) <= BigInt(fresh[i - 1].id)) throw new Error("Trade append order");
      await mkdir(join(this.root, key), { recursive: true, mode: 0o700 });
      const h = await open(file + ".jsonl", "r+").catch((e) => { if (e.code !== "ENOENT") throw e; return open(file + ".jsonl", "w+", 0o600); });
      const data = Buffer.from(fresh.map((t) => JSON.stringify(t) + "\n").join(""), "utf8");
      try {
        if ((await h.stat()).size < m.bytes) throw new Error("Truncated trade journal");
        if ((await h.stat()).size > m.bytes) await h.truncate(m.bytes);
        let offset = 0;
        while (offset < data.length) {
          const { bytesWritten } = await h.write(data, offset, data.length - offset, m.bytes + offset);
          if (!bytesWritten) throw new Error("Short trade journal write");
          offset += bytesWritten;
        }
        await h.sync();
      } finally { await h.close(); }
      const next = { ...m, cursor: fresh[fresh.length - 1].id, bytes: m.bytes + data.length, count: m.count + fresh.length };
      await this.commit(file, next); return next;
    });
  }
  async markChecked(key: string, day: string, checkedTo: number) {
    const file = this.path(key, day);
    return this.serial(file, async () => {
      await mkdir(join(this.root, key), { recursive: true, mode: 0o700 });
      const m = await this.checkpoint(key, day);
      await this.commit(file, { ...m, checkedTo: Math.max(m.checkedTo, checkedTo) });
    });
  }
  async *read(key: string, day: string): AsyncGenerator<ExchangeTick> {
    const m = await this.checkpoint(key, day);
    if (!m.bytes) return;
    const stream = createReadStream(this.path(key, day) + ".jsonl", { start: 0, end: m.bytes - 1, encoding: "utf8" });
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    let previous = "0", count = 0;
    try {
      for await (const line of lines) {
        const t = JSON.parse(line) as ExchangeTick;
        if (!/^\d+$/.test(t.id) || BigInt(t.id) <= BigInt(previous)) throw new Error("Invalid trade journal sequence");
        previous = t.id; count++; yield t;
      }
      if (count !== m.count || previous !== m.cursor) throw new Error("Incomplete trade journal");
    } finally { lines.close(); stream.destroy(); }
  }
}
