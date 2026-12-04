/** Real modules, isolated clocks/transport: no account, provider or order writes. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { MinuteBook } from "../src/lib/orderflow/book";
import { BigBook } from "../src/lib/orderflow/big";
import { continuousSymbol } from "../src/lib/continuous-futures";
import { coversRange } from "../src/lib/orderflow/coverage";
import { OrderFlowStore } from "../src/lib/chart/orderflow/store";
import { cachedDeltaSeries } from "../src/lib/chart/orderflow/flowmath";
import { getIndicatorDef, defaultParams } from "../src/lib/chart/indicators/registry";
const require = createRequire(import.meta.url), minute = 60_000;
const baseline = process.env.CVD_BASELINE;
function load(path: string, mocks: Record<string, any>, context: any, extra = "") {
  const source = baseline ? execFileSync("git", ["show", `${baseline}:${path}`], { encoding: "utf8" }) : readFileSync(path, "utf8");
  const code = ts.transpileModule(source + extra, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} as any };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: (id: string) => mocks[id] ?? require(id), console, ...context });
  return mod.exports;
}
function clock() {
  const s = { now: Date.UTC(2026, 11, 4, 8, 0, 20), timers: new Map<any, { fn: () => void; ms: number }>() };
  class Clock extends Date { static now() { return s.now; } }
  const add = (fn: () => void, ms: number) => { const id = { unref() {} }; s.timers.set(id, { fn, ms }); return id; };
  return { s, Date: Clock, setInterval: add, setTimeout: add, clearInterval: (id: any) => s.timers.delete(id), clearTimeout: (id: any) => s.timers.delete(id) };
}
let failures = 0;
async function check(name: string, fn: () => unknown) { try { await fn(); console.log("PASS", name); } catch (e) { failures++; console.error("FAIL", name, e instanceof Error ? e.message : e); } }
const candle = (t: number, v = 10) => ({ t, o: 100, h: 102, l: 98, c: 101, v });
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
function tinkoffFixture() {
  const time = clock(), s = Object.assign(time.s, { trades: [] as any[], fail: false, hold: null as null | (() => void), wait: false, token: "fixture-a" });
  const transport = async (_url: string, opts: any) => {
    if (_url.endsWith("GetInstrumentBy")) return { ok: true, json: async () => ({ instrument: { lot: 10 } }) };
    if (s.wait) await new Promise<void>(resolve => { const previous = s.hold; s.hold = () => { previous?.(); resolve(); }; });
    return { ok: !s.fail, json: async () => ({ trades: s.trades }) };
  };
  const mod = load("src/lib/orderflow/tinkoff.ts", { "./book": { MinuteBook }, "./coverage": { coversRange }, "../algopack-tls": { ruCaFetch: transport }, "../data/moex-keys": { tinkoffToken: () => s.token, keyId: (v: string) => v } }, { ...time, AbortSignal }, "\nexport const fixture = { feeds };");
  const trade = (t: number, dir = "TRADE_DIRECTION_BUY") => ({ time: new Date(t).toISOString(), price: { units: "100", nano: 0 }, quantity: "2", direction: dir });
  return { ...time, mod, s, trade };
}
async function main() {
  await check("Both ranks of all futures families resolve and refresh at the trading-day boundary", async () => {
    const time = clock(); let calls = 0;
    const mskDate = (ms = time.s.now) => new Date(ms + 3 * 3600_000).toISOString().slice(0, 10);
    const mocks = { "./book": { MinuteBook }, "./big": { BigBook }, "./bybit": { mergeCov: (x: any) => x }, "./tinkoff": {}, "../continuous-futures": { continuousSymbol }, "../moex-contracts": { frontSecid: async () => null, mskDate }, "../moex-resolve": { resolveMoex: async (ticker: string) => { calls++; return { secid: `${ticker}-${mskDate()}`, engine: "futures", board: "RFUD", market: "forts", auto: true }; }, issSecurityPath: (s: any) => s.secid }, "../algopack": {} };
    const { fixture } = load("src/lib/orderflow/moex.ts", mocks, { ...time, AbortSignal }, "\nexport const fixture = { resolve };");
    const assets = ["BR","NG","GOLD","GL","SILV","PLT","PLD","WHEAT","COCOA","SUGAR","CU","Si","Eu","CR","NASD","SPYF","MIX","RTS","BTCF","SBRF","GAZR"];
    for (const asset of assets) for (const rank of [1, 2]) {
      const ticker = `${asset}${rank}!`, r = await fixture.resolve(ticker);
      assert.equal(r?.secid, `${ticker}-${mskDate()}`, ticker);
    }
    const before = calls; await fixture.resolve("BR1!"); assert.equal(calls, before);
    time.s.now = Date.UTC(2026, 11, 4, 20, 59); const old = await fixture.resolve("BR1!");
    time.s.now += 2 * minute; const next = await fixture.resolve("BR1!"); assert.notEqual(old.secid, next.secid, "No previous-day front contract in cache");
  });
  await check("T-Invest idle restart retains trades, one timer, and honest gap coverage", async () => {
    const f = tinkoffFixture(); f.s.trades = [f.trade(f.s.now - 1000)];
    const feed = f.mod.getTinkoffFeed("SBER", "TQBR", f.s.now - minute); await feed.ready;
    assert.equal(feed.book.minutes, 1); assert.equal(feed.live, true);
    f.s.now += 11 * minute; await feed.tick(); assert.equal(f.s.timers.size, 0);
    const same = f.mod.getTinkoffFeed("SBER", "TQBR", f.s.now - minute); await same.ready;
    assert.equal(same, feed); assert.equal(f.s.timers.size, 1); assert.equal(feed.live, true);
    f.s.now += 2 * 3600_000; await feed.tick();
    const resumed = f.mod.getTinkoffFeed("SBER", "TQBR", f.s.now - minute); await resumed.ready;
    assert.equal(feed.book.minutes, 1); assert.equal(feed.coveredMinute(Math.floor((f.s.now - 90 * minute) / minute)), false, "Lost recovery window stays a gap");
    f.s.fail = true; f.s.now += minute; await feed.tick(); assert.equal(feed.live, false, "Failed requests cannot claim live coverage");
    feed.stop(); assert.equal(f.s.timers.size, 0);
  });
  await check("Identical executions retain multiplicity, overlap never duplicates, unknown side skipped", async () => {
    const f = tinkoffFixture(); const t = f.s.now - 1000;
    f.s.trades = [f.trade(t), f.trade(t), f.trade(t, "TRADE_DIRECTION_UNSPECIFIED")];
    const feed = f.mod.getTinkoffFeed("SBER", "TQBR", t - minute); await feed.ready;
    let qty = 0; feed.book.each(Math.floor(t / minute), (_p: number, bid: number, ask: number) => { assert.equal(bid, 0); qty += ask; }); assert.equal(qty, 40);
    await feed.tick(); qty = 0; feed.book.each(Math.floor(t / minute), (_p: number, _b: number, ask: number) => qty += ask); assert.equal(qty, 40);
    feed.stop();
  });
  await check("Token isolation and bounded eviction stop pending init/poll without zombie timers", async () => {
    const f = tinkoffFixture(); const first = f.mod.getTinkoffFeed("0", "TQBR", f.s.now - minute); await first.ready;
    f.s.token = "fixture-b"; assert.notEqual(f.mod.getTinkoffFeed("0", "TQBR", f.s.now - minute), first);
    f.s.wait = true; const pending = first.tick(); await flush();
    for (let i = 1; i <= 40; i++) { f.s.now++; f.mod.getTinkoffFeed(String(i), "TQBR", f.s.now - minute); }
    assert.equal(f.mod.fixture.feeds.size, 40); assert.equal(first.stopped, true);
    f.s.wait = false; f.s.hold?.(); await pending; await flush();
    for (const feed of f.mod.fixture.feeds.values()) feed.stop(); assert.equal(f.s.timers.size, 0);
  });
  await check("Coverage merging never fills a missing minute", () => {
    const time = clock(); const mod = load("src/lib/orderflow/bybit.ts", { "./book": { MinuteBook }, "./big": { BigBook } }, time);
    const cov = mod.mergeCov([[0, minute], [2 * minute, 3 * minute]]);
    assert.equal(cov.length, 2); assert.equal(coversRange(cov, 0, 3 * minute), false);
    assert.equal(coversRange([[0, minute], [minute, 2 * minute]], 0, 2 * minute), true);
  });
  await check("Delayed bars remain eligible; covered empty bars are zero; partial bars stay marked", async () => {
    const time = clock(), at = Math.floor(time.s.now / minute) * minute;
    const cs = [candle(at - 20 * minute), candle(at - 19 * minute), candle(at - 18 * minute)];
    const store = new OrderFlowStore(); store.needs.add("ind"); let requests = 0;
    const fetcher = async () => ({ ok: true, status: 200, json: async () => { requests++; return { supported: true, tick: 1, nativeTick: 1, live: false, pending: false, delayed: true, cov: requests === 1 ? [] : [[cs[0].t, cs[2].t + minute]], bars: requests === 1 ? [{ i: 0, lv: [100, 1, 3] }] : [] }; } });
    const { OrderFlowClient } = load("src/lib/chart/orderflow/client.ts", { "../../orderflow/coverage": { coversRange } }, { ...time, fetch: fetcher, AbortController, document: { hidden: false } });
    const engine = { flow: store, getCandles: () => cs, getVisibleRange: () => ({ from: 0, to: 2 }), getPaneRange: () => ({ min: 90, max: 110, height: 200 }), getIntervalMs: () => minute, getBarSpacing: () => 8, addViewListener: () => () => {} };
    const client = new OrderFlowClient({ engine, source: "moex", ticker: "BR1!", getOffsetMs: () => 0, getFootprint: () => ({ stepTicks: 0 }) }); client.start(); await client.cycle();
    assert.equal(store.real(cs[0].t)?.complete, false, "Partial executions need a quality marker");
    await client.cycle(); assert.equal(requests, 2, "Uncovered old bars must be polled until delayed data arrives");
    assert.equal(store.real(cs[1].t)?.ask, 0); assert.equal(store.real(cs[1].t)?.complete, true);
    const ds = cachedDeltaSeries(cs, store, "none"); assert.equal(ds.cum[2], 0);
    client.stop(); store.reset(); assert.equal(store.delayed, false);
  });
  await check("Opening CVD after a trades-only overlay still fetches actual price levels", async () => {
    const time = clock(), at = Math.floor(time.s.now / minute) * minute - 20 * minute;
    const cs = [candle(at)], store = new OrderFlowStore(); store.needs.add("big"); let levels = false;
    const fetcher = async (_url: string, opts: any) => {
      levels = JSON.parse(opts.body).levels;
      return { ok: true, status: 200, json: async () => ({ supported: true, tick: 1, nativeTick: 1, cov: [[at, at + minute]], live: true, pending: false, big: [], bars: levels ? [{ i: 0, lv: [100, 2, 5] }] : [] }) };
    };
    const { OrderFlowClient } = load("src/lib/chart/orderflow/client.ts", { "../../orderflow/coverage": { coversRange } }, { ...time, fetch: fetcher, AbortController, document: { hidden: false } });
    const engine = { flow: store, getCandles: () => cs, getVisibleRange: () => ({ from: 0, to: 0 }), getPaneRange: () => ({ min: 90, max: 110, height: 200 }), getIntervalMs: () => minute, getBarSpacing: () => 8, addViewListener: () => () => {} };
    const client = new OrderFlowClient({ engine, source: "moex", ticker: "SBER", getOffsetMs: () => 0, getFootprint: () => ({ stepTicks: 0 }) }); client.start();
    await client.cycle(); assert.equal(levels, false); assert.equal(store.size, 0);
    store.needs.add("ind"); await client.cycle(); assert.equal(levels, true); assert.equal(store.real(at)?.ask, 5); client.stop();
  });
  await check("Temporary symbol lookup failure recovers without reopening the chart", async () => {
    const time = clock(), at = Math.floor(time.s.now / minute) * minute;
    const cs = [candle(at)], store = new OrderFlowStore(); store.needs.add("ind"); let attempts = 0;
    const fetcher = async () => ({ ok: true, status: 200, json: async () => ++attempts === 1 ? { supported: false, bars: [] } : { supported: true, tick: 1, nativeTick: 1, cov: [[at, at + minute]], live: true, pending: false, bars: [{ i: 0, lv: [100, 2, 5] }] } });
    const { OrderFlowClient } = load("src/lib/chart/orderflow/client.ts", { "../../orderflow/coverage": { coversRange } }, { ...time, fetch: fetcher, AbortController, document: { hidden: false } });
    const engine = { flow: store, getCandles: () => cs, getVisibleRange: () => ({ from: 0, to: 0 }), getPaneRange: () => ({ min: 90, max: 110, height: 200 }), getIntervalMs: () => minute, getBarSpacing: () => 8, addViewListener: () => () => {} };
    const client = new OrderFlowClient({ engine, source: "moex", ticker: "BR1!", getOffsetMs: () => 0, getFootprint: () => ({ stepTicks: 0 }) }); client.start();
    await client.cycle(); await client.cycle(); assert.equal(attempts, 1, "No retry storm");
    time.s.now += minute + 1; await client.cycle(); assert.equal(attempts, 2); assert.equal(store.real(at)?.ask, 5); client.stop();
  });
  await check("CVD line and candle modes disclose estimated history, and no volume has no fake zero flag", () => {
    const def = getIndicatorDef("cvd")!, at = Date.UTC(2026, 11, 4), cs = [candle(at), candle(at + minute)], store = new OrderFlowStore();
    store.put([{ t: cs[1].t, lv: [100, 1, 2], bid: 1, ask: 2, dh: 1, dl: 0, real: true, complete: false }], 1);
    assert.equal(cachedDeltaSeries(cs, store, "none").real[1], 0);
    for (const mode of ["line", "candles"]) {
      const params = { ...defaultParams(def), mode }, texts: string[] = [];
      const props: Record<string, any> = {};
      const ctx = new Proxy(props, { get: (_obj, name) => name === "fillText" ? (text: string) => { assert.equal(props.textAlign, "left"); assert.equal(props.textBaseline, "bottom"); texts.push(text); } : () => {}, set: (obj, name, value) => { obj[String(name)] = value; return true; } });
      const sc = { candles: cs, from: 1, to: 1, paneHeight: 100, barSpacing: 5, ctx, options: { locale: "ru" }, flow: store, x: () => 1, y: (x: number) => x } as any;
      const result = def.compute(cs, params, { flow: store, intervalMs: minute }); def.drawExtra!(sc, params, result, { flow: store, intervalMs: minute });
      assert.ok(texts.some(t => /оценка/.test(t)), mode);
      const empty = [candle(at, 0)]; const noData = def.compute(empty, params, { flow: null, intervalMs: minute });
      assert.ok(Number.isNaN(noData.plots[0].data[0]), "Missing volume is unavailable, not measured zero delta");
      texts.length = 0; props.textAlign = "right"; props.textBaseline = "alphabetic"; def.drawExtra!({ ...sc, candles: empty, from: 0, to: 0 }, params, noData, { flow: null, intervalMs: minute }); assert.ok(texts.includes("нет данных"));
    }
  });
  if (failures) throw Error(`${failures} CVD source regressions failed`);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
