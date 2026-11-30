import assert from "node:assert/strict";
import { mkdtemp, rm, appendFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeTicks, type ExchangeTick } from "../src/lib/algopack-ticks";
import { TradeArchive } from "../src/lib/trade-archive";
import { SecondsArchive, dayStart, exchangeDay } from "../src/lib/seconds-archive";
import { AlgopackRecorder, TapeError } from "../src/lib/algopack-recorder";
import { AlgopackSeconds } from "../server/algopack-seconds";
import { subscribeSeconds } from "../server/seconds-router";
import { MSK_MS, SecondsAgg, type SecSnapshot } from "../src/lib/moex-seconds";
import type { MoexSecurity } from "../src/lib/moex-resolve";

async function main() {
  const root = await mkdtemp(join(tmpdir(), "fomo-algopack-ticks-"));
  try {
    const day = exchangeDay(Date.now()), base = dayStart(day) + 7 * 3600000;
    const sec: MoexSecurity = { secid: "PDZ6", requested: "PLD1!", engine: "futures", market: "forts", board: "RFUD", classCode: "SPBFUT", group: "future" };
    const ticks: ExchangeTick[] = Array.from({ length: 5001 }, (_, i) => ({ id: String(BigInt("9007199254740993") + BigInt(i)), tradeNo: String(BigInt("1964165463030105000") + BigInt(i)), t: base + Math.min(i, 4999) * 1000, price: 100 + i % 3, quantity: 1, side: i % 2 ? "B" : "S", offMarket: false }));
    const raw = new TradeArchive(join(root, "raw")), candles = new SecondsArchive(join(root, "seconds"));
    let calls = 0;
    const fetcher = async (_sec: MoexSecurity, after: string) => {
      calls++;
      const rows = ticks.filter((t) => BigInt(t.id) > BigInt(after)).slice(0, 5000);
      return { ticks: rows, cursor: rows.at(-1)?.id ?? after, field: "recno" as const, count: rows.length };
    };
    const recorder = new AlgopackRecorder(sec, "test-secret-not-real", day, raw, candles, fetcher);
    await Promise.all([recorder.sync(), recorder.sync()]);
    assert.equal(calls, 2, "one cursor walk for simultaneous chart/history clients");
    assert.equal(recorder.rawCount, 5001);
    const meta = await raw.checkpoint(recorder.key, day);
    assert.equal(meta.cursor, ticks.at(-1)!.id); assert.equal(meta.count, 5001);
    const saved: ExchangeTick[] = []; for await (const t of raw.read(recorder.key, day)) saved.push(t);
    assert.deepEqual(saved, ticks, "every raw trade/side/64-bit ID survives on disk");
    assert(recorder.book.size <= 3700, "hot memory bounded independently of total raw trade count");
    const all = await candles.page(recorder.key, 1000, Date.now() + MSK_MS, 5000);
    assert.equal(all.length, 5000);
    assert.equal(all.at(-1)!.v, 2, "same second across page boundary counts both trades once");
    for (const p of [1000, 5000, 10000, 15000, 30000]) {
      const expected = new SecondsAgg(p, MSK_MS).apply(ticks.slice(0, 5000).map((t) => [t.t, t.price, t.price, t.price, t.price, t.quantity]));
      // Check complete first 4000 seconds (the final second deliberately has two trades).
      const actual = await candles.page(recorder.key, p, base + MSK_MS + 3999000, 5000);
      assert.deepEqual(actual, expected.filter((b) => b.t <= base + MSK_MS + 3999000));
    }
    const replayCandles = new SecondsArchive(join(root, "replayed"));
    const restart = new AlgopackRecorder(sec, "test-secret-not-real", day, new TradeArchive(join(root, "raw")), replayCandles, fetcher);
    await restart.sync();
    assert.deepEqual(await replayCandles.page(restart.key, 1000, Date.now() + MSK_MS, 5000), all, "raw-committed/OHLC-missing crash is repaired by streaming replay");
    assert.equal((await raw.checkpoint(recorder.key, day)).count, 5001, "restart does not duplicate raw rows");
    const journal = join(raw.root, recorder.key, day + ".jsonl");
    await appendFile(journal, '{"uncommitted-crash-tail":');
    const next: ExchangeTick = { ...ticks.at(-1)!, id: String(BigInt(ticks.at(-1)!.id) + BigInt(1)), tradeNo: "1964165463030999999", t: Date.now() - 30000 };
    await raw.append(recorder.key, day, [next]);
    const committed = await raw.checkpoint(recorder.key, day);
    assert.equal((await stat(journal)).size, committed.bytes, "uncommitted bytes are discarded before retry");
    assert.equal(committed.count, 5002);
    assert.equal((await raw.append(recorder.key, day, [next])).count, 5002, "replayed ID is idempotent");
    await restart.sync();
    const late: ExchangeTick = { ...next, id: String(BigInt(next.id) + BigInt(1)), t: base + 1000, quantity: 4 };
    ticks.push(late);
    await restart.sync();
    const corrected = await replayCandles.page(restart.key, 1000, base + 1000 + MSK_MS, 1);
    assert.equal(corrected[0].v, 5, "late print rebuilds the evicted second from raw trades, retaining old volume");

    const columns = ["TRADENO", "RECNO", "SECID", "BOARDNAME", "TRADEDATE", "TRADETIME", "PRICE", "QUANTITY", "BUYSELL", "OFFMARKETDEAL"];
    const block = { columns, data: [["1964165463030105001", "9007199254740993", "PDZ6", "RFUD", day, "07:00:00", 100, 3, "B", 0]] };
    assert.equal(decodeTicks(block, "PDZ6", "RFUD").ticks[0].tradeNo, "1964165463030105001");
    assert.throws(() => decodeTicks(block, "SBER", "RFUD"), /instrument/);
    assert.throws(() => decodeTicks(block, "PDZ6", "RFUD", "9007199254740993"), /advance/);
    assert.throws(() => decodeTicks({ columns, data: [[1964165463030105000, "9007199254740993", "PDZ6", "RFUD", day, "07:00:00", 100, 3, "B", 0]] }, "PDZ6", "RFUD"), /Unsafe/);
    await assert.rejects(() => raw.checkpoint("../escape", day), /path/);

    process.env.MOEX_SECONDS_GRACE_MS = "20";
    const rooms = new Set<string>(), emitted: any[] = [];
    const socket: any = { id: "test-client", connected: true, join: async (r: string) => rooms.add(r), leave: async (r: string) => rooms.delete(r) };
    const service = new AlgopackSeconds(async () => sec, () => restart);
    service.attach({ to: (r: string) => ({ emit: (event: string, value: unknown) => emitted.push({ r, event, value }) }) } as any);
    const snapshot = await service.subscribe(socket, "PLD1!", "test-secret-not-real");
    assert(snapshot.ok); assert.equal(snapshot.source, "algopack"); assert(snapshot.key.startsWith("ap_"));
    assert.equal(snapshot.instrumentKey, "PDZ6_SPBFUT"); assert(!JSON.stringify(snapshot).includes("test-secret-not-real"));
    assert(rooms.has(`seconds_${snapshot.key}`));
    assert(emitted.some((e) => e.event === "seconds_bars" && e.value.source === "algopack"));
    let brokerCalls = 0, restCalls = 0, detached = "";
    const primary: any = { subscribe: async () => { restCalls++; return snapshot; }, unsubscribeInstrument: (_s: unknown, key: string) => { detached = key; } };
    const backup: any = { subscribe: async () => { brokerCalls++; return { ...snapshot, key: "PDZ6_SPBFUT" }; } };
    const live = await subscribeSeconds(socket, "PLD1!", { ap: "secret", broker: true }, primary, backup);
    assert(live.ok); assert.equal(live.source, "tinkoff"); assert.equal(live.fallback, false);
    assert.equal(detached, "PDZ6_SPBFUT", "old batched room is detached after live subscription");
    assert.equal(restCalls, 0, "an ALGOPACK key never switches the live chart to REST polling");
    const denied = await subscribeSeconds(socket, "PLD1!", { ap: "secret", broker: false }, primary, backup);
    assert(!denied.ok); assert.equal(denied.reason, "token"); assert.equal(brokerCalls, 1);
    backup.subscribe = async () => ({ ok: false, reason: "quota" });
    const quota = await subscribeSeconds(socket, "PLD1!", { ap: "secret", broker: true }, primary, backup);
    assert(!quota.ok); assert.equal(quota.reason, "quota"); assert.equal(restCalls, 0, "live errors must not silently fall back to delayed batches");
    service.dropSocket(socket.id); await new Promise((r) => setTimeout(r, 50)); assert.equal(service.watched, 0);
    const broken = new AlgopackRecorder(sec, "bad-test-key", day, raw, candles, async () => { throw new TapeError("quota"); });
    const failing = new AlgopackSeconds(async () => sec, () => broken); failing.attach({ to: () => ({ emit: () => {} }) } as any);
    const error = await failing.subscribe(socket, "PLD1!", "bad-test-key");
    assert(!error.ok); assert.equal(error.reason, "quota", "rate limits are retryable and do not masquerade as empty data");
    failing.dropSocket(socket.id); await new Promise((r) => setTimeout(r, 50));
    console.log("PASS raw archive: pages, exact IDs, OHLCV, restart/crash replay; live charts use T-Invest stream only, never ALGOPACK REST fallback.");
  } finally { await rm(root, { recursive: true, force: true }); }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
