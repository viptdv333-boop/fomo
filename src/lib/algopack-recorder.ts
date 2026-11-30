/** Shared current-session tick recorder used by Socket.IO and history HTTP.
 * Raw journal is committed before OHLC; replay rebuilds candles after a crash.
 * REST cursor polling delivers ALL trades in each batch, never fabricated 1s bars. */
import { apGet } from "./algopack";
import { runWithMoexKeys, keyId } from "./data/moex-keys";
import { decodeTicks, TickSeconds, type TickPage, type ExchangeTick } from "./algopack-ticks";
import { TradeArchive } from "./trade-archive";
import { SecondsArchive, secondsArchive, dayStart, exchangeDay } from "./seconds-archive";
import { issSecurityPath, type MoexSecurity } from "./moex-resolve";

export const algopackArchiveKey = (sec: Pick<MoexSecurity, "secid" | "classCode">, secret: string) => `moex_ap_${keyId(secret)}_${sec.secid}_${sec.classCode}`;
export class TapeError extends Error { constructor(readonly reason: "token" | "quota" | "error") { super(`ALGOPACK tape ${reason}`); } }
export type FetchTickPage = (sec: MoexSecurity, cursor: string, secret: string) => Promise<TickPage>;
export const fetchTickPage: FetchTickPage = async (sec, cursor, secret) => {
  const field = sec.engine === "futures" ? "recno" : "tradeno";
  const p = new URLSearchParams({ [field]: cursor, next_trade: "1", limit: "5000", "iss.meta": "off", "iss.only": "trades" });
  const result = await runWithMoexKeys({ tinkoff: "", algopack: secret }, () => apGet(`${issSecurityPath(sec)}/trades.json?${p}`, undefined, { ttlMs: 0, family: "seconds-trades", timeoutMs: 20000, quoteBigInts: true }));
  if (!result.ok) throw new TapeError(result.status === 401 || result.status === 403 ? "token" : result.status === 429 || /backoff|cooldown/.test(result.reason) ? "quota" : "error");
  return decodeTicks(result.data?.trades, sec.secid, sec.board, cursor);
};

const g = globalThis as unknown as { __apRecorderSlots?: { active: number; waiters: Array<() => void> } };
const slots = (g.__apRecorderSlots ??= { active: 0, waiters: [] });
async function bounded<T>(fn: () => Promise<T>): Promise<T> {
  if (slots.active >= 2) await new Promise<void>((r) => slots.waiters.push(r));
  else slots.active++;
  try { return await fn(); } finally { const next = slots.waiters.shift(); if (next) next(); else slots.active--; }
}
export class AlgopackRecorder {
  readonly key: string;
  readonly book = new TickSeconds();
  cursor = "0";
  checkedTo = 0;
  rawCount = 0;
  private savedTo = 0;
  private initialized = false;
  private pending: Promise<void> | null = null;
  lastUsed = Date.now();
  constructor(readonly sec: MoexSecurity, private secret: string, readonly day: string,
    readonly raw = new TradeArchive(), readonly candles: SecondsArchive = secondsArchive, private fetchPage: FetchTickPage = fetchTickPage) {
    this.key = algopackArchiveKey(sec, secret);
  }
  get busy() { return !!this.pending; }
  private async save(to: number) {
    to = Math.min(Math.floor(to / 1000) * 1000, dayStart(this.day) + 86400000);
    const from = Math.max(dayStart(this.day), this.savedTo ? this.savedTo - 20000 : dayStart(this.day));
    if (to <= from) return;
    await this.candles.put(this.key, this.book.wire(from, to), from, to);
    this.savedTo = Math.max(this.savedTo, to);
  }
  private async apply(ticks: ExchangeTick[]) {
    if (ticks.some((t) => exchangeDay(t.t) !== this.day)) throw new Error("ALGOPACK returned another session date");
    if (this.savedTo && ticks.some((t) => Math.floor(t.t / 1000) * 1000 < this.savedTo - 20000)) {
      // A late exchange print can belong to an already archived/evicted second.
      // Rebuild it from the durable journal instead of replacing its old volume with one trade.
      await this.replay(); return;
    }
    this.book.apply(ticks);
    const newest = this.book.last?.t;
    if (newest) {
      await this.save(newest); // last second can span a page boundary; finalize it in the next batch
      this.book.trim(Math.floor((newest - 3600000) / 1000) * 1000);
    }
  }
  private async replay() {
    this.book.clear(); this.savedTo = 0;
    const checkpoint = await this.raw.checkpoint(this.key, this.day);
    let batch: ExchangeTick[] = [];
    for await (const tick of this.raw.read(this.key, this.day)) {
      if (exchangeDay(tick.t) !== this.day) throw new Error("Wrong session in trade journal");
      batch.push(tick);
      if (batch.length >= 5000) { this.book.apply(batch); batch = []; }
    }
    if (batch.length) this.book.apply(batch);
    this.cursor = checkpoint.cursor; this.rawCount = checkpoint.count; this.checkedTo = checkpoint.checkedTo;
    await this.save(Math.max(this.checkedTo, this.book.last?.t ?? 0));
    this.book.trim(Math.floor((Date.now() - 3600000) / 1000) * 1000);
  }
  sync(): Promise<void> {
    this.lastUsed = Date.now();
    if (this.pending) return this.pending;
    this.pending = bounded(async () => {
      if (!this.initialized) {
        await this.replay();
        this.initialized = true;
      }
      if (this.day !== exchangeDay(Date.now())) return;
      const started = Date.now();
      for (let page = 0; ; page++) {
        if (page >= 10000) throw new Error("ALGOPACK trade pagination limit");
        const batch = await this.fetchPage(this.sec, this.cursor, this.secret);
        if (batch.count && BigInt(batch.cursor) <= BigInt(this.cursor)) throw new Error("ALGOPACK cursor did not advance");
        if (batch.ticks.length) {
          const committed = await this.raw.append(this.key, this.day, batch.ticks);
          await this.apply(batch.ticks);
          this.cursor = batch.cursor; this.rawCount = committed.count;
        }
        if (batch.count < 5000) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      // MOEX documents batches refreshed every ~10s. Never certify the newest 15s as final.
      this.checkedTo = Math.max(this.checkedTo, Math.floor((started - 15000) / 1000) * 1000);
      await this.save(this.checkedTo);
      await this.raw.markChecked(this.key, this.day, this.checkedTo);
      this.book.trim(Math.floor((Date.now() - 3600000) / 1000) * 1000);
    }).catch((e) => {
      // A failure after journal commit must replay it before advancing the cursor again.
      this.initialized = false; this.book.clear(); this.savedTo = 0; throw e;
    }).finally(() => { this.pending = null; });
    return this.pending;
  }
}
const poolGlobal = globalThis as unknown as { __apRecorders?: Map<string, AlgopackRecorder> };
const pool = (poolGlobal.__apRecorders ??= new Map());
export function getAlgopackRecorder(sec: MoexSecurity, secret: string, day = exchangeDay(Date.now())) {
  const id = `${algopackArchiveKey(sec, secret)}:${day}`;
  let r = pool.get(id);
  if (!r) {
    if (pool.size >= 100) {
      const oldest = [...pool].filter(([, v]) => !v.busy).sort((a, b) => a[1].lastUsed - b[1].lastUsed)[0];
      if (oldest) pool.delete(oldest[0]); else throw new TapeError("quota");
    }
    r = new AlgopackRecorder(sec, secret, day); pool.set(id, r);
  }
  r.lastUsed = Date.now(); return r;
}
