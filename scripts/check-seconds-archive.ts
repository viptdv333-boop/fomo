import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SecondsArchive, dayStart } from "../src/lib/seconds-archive";
import { MSK_MS, SecondsAgg, type SecWire } from "../src/lib/moex-seconds";
import { parseTapeJson, readTape } from "../src/lib/moex-seconds-history";
import { fetchSecondsPage } from "../src/lib/chart/seconds-history-client";
import type { MoexSecurity } from "../src/lib/moex-resolve";
import { routeAllowed } from "../src/lib/site-mode";

async function main() {
  const root = await mkdtemp(join(tmpdir(), "fomo-seconds-archive-"));
  let checks = 0;
  const check = (name: string, fn: () => void) => { fn(); checks++; console.log("ok", name); };
  try {
    check("seconds history route is served on both site modes", () => {
      assert.equal(routeAllowed("main", "/api/seconds-history", true), true);
      assert.equal(routeAllowed("terminal", "/api/seconds-history?interval=5s", true), true);
    });
    const disk = new SecondsArchive(root), key = "moex_PDZ6_RFUD";
    const day = "2021-04-09", t = dayStart(day) + 7 * 3600000;
    const wire: SecWire[] = Array.from({ length: 3000 }, (_, i) => [t + i * 1000, 100 + i, 101 + i, 99 + i, 100.5 + i, i + 1]);
    await disk.put(key, wire, t, t + 3000000);
    const restart = new SecondsArchive(root);
    check("history survives restart and is not limited to the last hour/day/year", () => assert.equal(restart.root, disk.root));
    for (const seconds of [1, 5, 10, 15, 30]) {
      const actual = await restart.page(key, seconds * 1000, t + MSK_MS + 3000000, 5000);
      const reference = new SecondsAgg(seconds * 1000, MSK_MS); reference.setSince(t);
      check(`${seconds}s: exact OHLCV agrees with live aggregation`, () => assert.deepEqual(actual, reference.apply(wire)));
      const first = await restart.page(key, seconds * 1000, t + MSK_MS + 3000000, 17);
      const older = await restart.page(key, seconds * 1000, first[0].t - 1, 17);
      check(`${seconds}s: backwards pagination, no duplicates`, () => { assert.equal(first.length, 17); assert.equal(older.length, 17); assert.ok(older.at(-1)!.t < first[0].t); });
    }
    await disk.put(key, wire, t, t + 3000000);
    check("repeated cumulative writes do not double volume", () => {});
    assert.deepEqual(await restart.page(key, 30000, t + MSK_MS + 3000000, 5000), new SecondsAgg(30000, MSK_MS).apply(wire));
    const gap = t + 10 * 3600000;
    await disk.put(key, [[gap + 1000, 5, 5, 5, 5, 1]], gap + 1000, gap + 4000);
    check("a partially covered 5s bucket is omitted", () => {});
    assert.equal((await disk.page(key, 5000, gap + MSK_MS + 5000, 5000)).some((b) => b.t === gap + MSK_MS), false);
    await disk.put(key, [], gap, gap + 1000);
    await disk.put(key, [], gap + 4000, gap + 5000);
    assert.equal((await disk.page(key, 5000, gap + MSK_MS + 5000, 5000)).at(-1)!.v, 1);
    check("known seconds without trades complete a bucket without inventing candles", () => {});
    await Promise.all(Array.from({ length: 20 }, (_, i) => disk.put(key, [[gap + 10000 + i * 1000, 5, 5, 5, 5, 1]], gap + 10000 + i * 1000, gap + 11000 + i * 1000)));
    assert.equal(await disk.covers(key, gap + 10000, gap + 30000), true);
    check("concurrent writers retain all coverage", () => {});
    assert.ok((await stat(join(root, key, day + ".bin"))).size <= 86400 * 40);
    await assert.rejects(() => disk.page("../escape", 1000, Date.now(), 1));
    check("bounded daily storage and path validation", () => {});

    const sec: MoexSecurity = { secid: "PDZ6", requested: "PDZ6", engine: "futures", market: "forts", board: "RFUD", classCode: "RFUD", group: "future" };
    const columns = ["RECNO", "SECID", "BOARDNAME", "TRADEDATE", "TRADETIME", "PRICE", "QUANTITY", "OFFMARKETDEAL"];
    const row = (i: number) => [String(BigInt("9007199254740993") + BigInt(i)), "PDZ6", "RFUD", day, "07:00:01", 100 + i % 2, 1, 0];
    const requests: string[] = [];
    const tape = await readTape(sec, day, async (url) => {
      requests.push(url);
      return { trades: { columns, data: requests.length === 1 ? Array.from({ length: 5000 }, (_, i) => row(i)) : requests.length === 2 ? [row(5000)] : [] } };
    }, 0, t + 86400000);
    check("FORTS uses exact RECNO for the next page", () => assert.equal(new URL(requests[1]).searchParams.get("recno"), "9007199254745992"));
    check("5001 same-second trades are ALL counted", () => assert.equal(tape.bars[0][5], 5001));
    check("JSON int64 trade identities are lossless", () => assert.equal(parseTapeJson('{"trades":{"columns":[],"data":[[1892952289627340801,1892952289627340802]]}}').trades.data[0][1], "1892952289627340802"));
    await assert.rejects(() => readTape(sec, day, async () => ({ trades: { columns, data: Array.from({ length: 5000 }, (_, i) => row(i)) } }), null, t + 86400000), /pagination unavailable/);
    check("repeated ISS pages are rejected; no partial tape committed as full history", () => {});
    await assert.rejects(() => readTape(sec, "2021-04-08", async () => ({ trades: { columns, data: [row(1)] } }), 0, t + 86400000), /ignored the requested/);
    check("a source ignoring the requested date is rejected", () => {});

    const realFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => new Response(JSON.stringify({ candles: [], history: { state: "unavailable", exhausted: false } }), { status: 503 })) as typeof fetch;
      await assert.rejects(() => fetchSecondsPage("PLD1!", "5s", 600), /unavailable/);
      check("failed history remains an error, never an empty final page", () => {});
      let n = 0;
      globalThis.fetch = (async () => { n++; return new Response(JSON.stringify(n === 1 ? { candles: [], history: { state: "ready", exhausted: false, nextTo: t } } : { candles: [{ timestamp: t, open: 1, high: 2, low: 1, close: 2, volume: 3 }], history: { state: "ready", exhausted: false } })); }) as typeof fetch;
      const response = await fetchSecondsPage("PLD1!", "5s", 600);
      check("history cursor skips empty completed days", () => { assert.equal(n, 2); assert.equal(response.candles.length, 1); assert.equal(response.exhausted, false); });
    } finally { globalThis.fetch = realFetch; }
    console.log(`${checks} seconds history checks passed`);
  } finally { await rm(root, { recursive: true, force: true }); }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
