import assert from "node:assert/strict";
import { dailyReference, loadDailyReference, rememberDailyReference, quoteDay, withDailyChange, type DailyBar } from "../src/lib/moex-daily-reference";
import { withLiveQuote, newerListQuote } from "../src/lib/chart/live-quotes";
import { runWithMoexKeys } from "../src/lib/data/moex-keys";
import type { MoexSecurity } from "../src/lib/moex-resolve";

const rows: DailyBar[] = [
  { timestamp: new Date("2026-11-26T00:00:00").getTime(), open: 156.4, high: 162.2, low: 154.8, close: 155.6, volume: 10 },
  { timestamp: new Date("2026-11-27T00:00:00").getTime(), open: 156.4, high: 162.2, low: 154.8, close: 159.9, volume: 20 },
  { timestamp: new Date("2026-11-30T00:00:00").getTime(), open: 158.4, high: 159.8, low: 156, close: 158.5, volume: 30 },
];
const day = "2026-11-30", reference = dailyReference(rows, day)!;
const q = withDailyChange({ price: 158.5, change: -1.7, changePercent: -1.061 }, reference);
assert.equal(reference.previousClose, 159.9);
assert.equal(reference.previousCloseDay, "2026-11-27");
assert(Math.abs(q.change - -1.4) < 1e-10, "SPBE screenshot: -1.4, not broker-close -1.7");
assert(Math.abs(q.changePercent - (-1.4 / 159.9 * 100)) < 1e-10);
assert.equal(reference.current!.open, 158.4, "today's open is OHLC metadata, not the change reference");
assert.equal(dailyReference(rows, "2026-11-27")!.previousClose, 155.6, "historical candle uses its own previous day");
assert.equal(quoteDay("2026-11-27T20:49:00Z"), "2026-11-27", "weekend last price still belongs to Friday");
assert.equal(quoteDay("2026-11-30T21:30:00Z"), "2026-12-01", "exchange day is Moscow time");
assert.equal(dailyReference(rows.slice(0, 2), day)!.previousClose, 159.9, "first trade before today's candle appears");
assert.equal(dailyReference([rows[2]], day), null, "no prior daily bar must not invent a base");
const tickTime = Date.parse("2026-11-30T10:00:00Z");
const live = withLiveQuote({ ...q, changeBasis: "previous-daily-close", time: new Date(tickTime - 1000).toISOString() }, { source: "moex", ticker: "SPBE", price: 159.2, time: tickTime });
assert(Math.abs(live.change - -0.7) < 1e-10, "live tick retains daily-candle reference");
const old = { price: 159.2, change: -1, changePercent: -1 / 160.2 * 100, time: new Date(tickTime).toISOString() };
const corrected = newerListQuote(old, { ...q, time: new Date(tickTime - 1000).toISOString(), changeBasis: "previous-daily-close" });
assert.equal(corrected.price, 159.2, "reference refresh cannot roll back latest price");
assert(Math.abs(corrected.change - -0.7) < 1e-10);
assert.equal(newerListQuote(old, { ...q, changeDay: "2026-11-27", time: new Date(tickTime - 1000).toISOString(), changeBasis: "previous-daily-close" }), old, "old-day reference cannot replace this day's base");

async function main() {
  const original = globalThis.fetch;
  const sec: MoexSecurity = { secid: "SPBE", requested: "SPBE", engine: "stock", market: "shares", board: "TQBR", classCode: "TQBR", group: "stock" };
  let calls = 0;
  globalThis.fetch = (async (input) => {
    calls++;
    assert(String(input).includes("/boards/TQBR/securities/SPBE/candles.json"));
    const p = new URL(String(input)).searchParams;
    assert.equal(p.get("interval"), "24");
    assert.equal(p.get("till"), day);
    return new Response(JSON.stringify({ candles: { columns: ["begin", "open", "high", "low", "close", "volume"], data: rows.slice().reverse().map((r) => [new Date(r.timestamp).toLocaleDateString("en-CA") + " 00:00:00", r.open, r.high, r.low, r.close, r.volume]) } }));
  }) as typeof fetch;
  try {
    await runWithMoexKeys({ tinkoff: "daily-ref-test-A", algopack: "" }, async () => {
      const [a, b] = await Promise.all([loadDailyReference(sec, day, { ap: false, realtime: true }), loadDailyReference(sec, day, { ap: false, realtime: true })]);
      assert.equal(a!.previousClose, 159.9); assert.deepEqual(a, b); assert.equal(calls, 1, "in-flight requests coalesce");
      const finalized = rows.map((r, i) => i === 1 ? { ...r, close: 159.8 } : r);
      rememberDailyReference(sec, finalized, day, { ap: false, realtime: true });
      assert.equal((await loadDailyReference(sec, day, { ap: false, realtime: true }))!.previousClose, 159.8, "finalized chart rows update the same reference cache");
      assert.equal(calls, 1, "closed-candle base is cached");
    });
    await runWithMoexKeys({ tinkoff: "daily-ref-test-B", algopack: "" }, async () => {
      assert.equal((await loadDailyReference(sec, day, { ap: false, realtime: true }))!.previousClose, 159.9);
      assert.equal(calls, 2, "provider-key scopes do not share references");
    });
  } finally { globalThis.fetch = original; }
  console.log("PASS MOEX daily change: screenshot values, daily closes, holidays, live ticks, metadata refresh and scoped history cache.");
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
