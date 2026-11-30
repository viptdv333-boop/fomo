/** Pure ISS tick decoder and OHLC fold. Trade identity is NEVER a JS float. */
import type { SecWire } from "./moex-seconds";
export interface ExchangeTick { id: string; tradeNo: string; t: number; price: number; quantity: number; side: "B" | "S" | null; offMarket: boolean }
export interface TradeBlock { columns: string[]; data: unknown[][] }
export interface TickPage { ticks: ExchangeTick[]; count: number; cursor: string; field: "recno" | "tradeno" }
function integer(v: unknown): string {
  if (typeof v === "number" && !Number.isSafeInteger(v)) throw new Error("Unsafe exchange trade ID");
  const s = String(v); if (!/^\d+$/.test(s)) throw new Error("Invalid exchange trade ID"); return s;
}
export function decodeTicks(block: TradeBlock, secid: string, board: string, after = "0"): TickPage {
  if (!Array.isArray(block?.columns) || !Array.isArray(block.data)) throw new Error("Missing trade tape");
  const cols = new Map(block.columns.map((c, i) => [c.toUpperCase(), i]));
  const field = cols.has("RECNO") ? "recno" : "tradeno";
  for (const c of [field.toUpperCase(), "SECID", "TRADEDATE", "TRADETIME", "PRICE", "QUANTITY"]) if (!cols.has(c)) throw new Error("Invalid trade tape schema");
  const get = (r: unknown[], c: string) => r[cols.get(c)!];
  let cursor = after;
  const ticks: ExchangeTick[] = [];
  for (const r of block.data) {
    const id = integer(get(r, field.toUpperCase()));
    if (BigInt(id) <= BigInt(after)) continue;
    if (String(get(r, "SECID")).toUpperCase() !== secid.toUpperCase()) throw new Error("Trade tape ignored instrument");
    const b = get(r, cols.has("BOARDID") ? "BOARDID" : "BOARDNAME");
    if (b && String(b).toUpperCase() !== board.toUpperCase()) throw new Error("Trade tape ignored board");
    const t = Date.parse(`${get(r, "TRADEDATE")}T${get(r, "TRADETIME")}+03:00`);
    const price = Number(get(r, "PRICE")), quantity = Number(get(r, "QUANTITY"));
    if (!Number.isFinite(t) || !Number.isFinite(price) || !(price > 0) || !Number.isSafeInteger(quantity) || quantity <= 0) throw new Error("Invalid exchange trade");
    const side = get(r, "BUYSELL");
    ticks.push({ id, tradeNo: cols.has("TRADENO") ? integer(get(r, "TRADENO")) : id, t, price, quantity, side: side === "B" || side === "S" ? side : null, offMarket: Number(get(r, "OFFMARKETDEAL") ?? 0) !== 0 });
    if (BigInt(id) > BigInt(cursor)) cursor = id;
  }
  ticks.sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);
  const unique = ticks.filter((t, i) => i === 0 || t.id !== ticks[i - 1].id);
  if (block.data.length && !unique.length) throw new Error("Trade cursor did not advance");
  return { ticks: unique, count: block.data.length, cursor, field };
}
export class TickSeconds {
  private rows = new Map<number, { w: SecWire; first: number; last: number }>();
  last: ExchangeTick | undefined;
  apply(ticks: readonly ExchangeTick[]) {
    for (const t of ticks) {
      if (t.offMarket) continue;
      const s = Math.floor(t.t / 1000) * 1000, old = this.rows.get(s);
      if (!old) this.rows.set(s, { w: [s, t.price, t.price, t.price, t.price, t.quantity], first: t.t, last: t.t });
      else {
        if (t.t < old.first) { old.first = t.t; old.w[1] = t.price; }
        if (t.t >= old.last) { old.last = t.t; old.w[4] = t.price; }
        old.w[2] = Math.max(old.w[2], t.price); old.w[3] = Math.min(old.w[3], t.price); old.w[5] += t.quantity;
      }
      if (!this.last || t.t >= this.last.t) this.last = t;
    }
  }
  wire(from = -Infinity, to = Infinity): SecWire[] { return [...this.rows.values()].map((r) => r.w).filter((w) => w[0] >= from && w[0] < to).sort((a, b) => a[0] - b[0]); }
  trim(before: number) { for (const t of this.rows.keys()) if (t < before) this.rows.delete(t); }
  clear() { this.rows.clear(); this.last = undefined; }
  get size() { return this.rows.size; }
}
