/** Real CVD computation/legend, client requests and Bybit collector lifecycle. No network/account writes. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { OrderFlowStore } from "../src/lib/chart/orderflow/store";
import { cachedDeltaSeries } from "../src/lib/chart/orderflow/flowmath";
import { MinuteBook } from "../src/lib/orderflow/book";
import { coversRange } from "../src/lib/orderflow/coverage";
import { BigBook } from "../src/lib/orderflow/big";
import { getIndicatorDef, defaultParams } from "../src/lib/chart/indicators/registry";
import { IndicatorSeries } from "../src/lib/chart/indicators/series";
const require = createRequire(import.meta.url);
let failures = 0;
async function check(name: string, fn: () => unknown) { try { await fn(); console.log("PASS", name); } catch (e) { failures++; console.error("FAIL", name, e instanceof Error ? e.message : e); } }
const tick = 60_000;
const origin = Date.UTC(2026, 11, 4, 8, 0, 20);
const candle = (t = origin - origin % tick) => ({ t, o: 100, h: 102, l: 98, c: 101, v: 20 });
const flow = (t: number, bid: number, ask: number) => ({ t, bid, ask, lv: [100, bid, ask], dh: Math.max(0, ask - bid), dl: Math.min(0, ask - bid), real: true });
function clock() {
  const s = { now: origin, timers: new Map<any, { fn: () => void; ms: number; repeat: boolean }>() };
  class Clock extends Date { static now() { return s.now; } }
  const add = (fn: () => void, ms: number, repeat: boolean) => { const id = { unref() {} }; s.timers.set(id, { fn, ms, repeat }); return id; };
  return { s, Date: Clock, setInterval: (fn: () => void, ms: number) => add(fn, ms, true), setTimeout: (fn: () => void, ms: number) => add(fn, ms, false), clearInterval: (id: any) => s.timers.delete(id), clearTimeout: (id: any) => s.timers.delete(id) };
}
function load(path: string, context: any, mocks: Record<string, unknown> = {}, extra = "") {
  const code = ts.transpileModule(readFileSync(path, "utf8") + extra, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const mod = { exports: {} as any };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: (id: string) => mocks[id] ?? require(id), console, ...context });
  return mod.exports;
}

async function main() {
  await check("CVD uses the correct store in two Bitcoin windows", () => {
    const cs = [candle()], a = new OrderFlowStore(), b = new OrderFlowStore();
    a.put([flow(cs[0].t, 5, 7)], 1); b.put([flow(cs[0].t, 5, 12)], 1); a.emit(); b.emit();
    assert.equal(cachedDeltaSeries(cs, a, "none").cum[0], 2);
    assert.equal(cachedDeltaSeries(cs, b, "none").cum[0], 7);
  });
  await check("CVD invalidates corrected history and unchanged-close high/low", () => {
    const cs = [candle()]; assert.equal(cachedDeltaSeries(cs, null, "none").cum[0], 5);
    cs[0].h = 106; assert.equal(cachedDeltaSeries(cs, null, "none").cum[0], 2.5);
    const old = [candle(origin - tick), candle()]; cachedDeltaSeries(old, null, "none");
    const corrected = [{ ...old[0], c: 99 }, old[1]];
    assert.equal(cachedDeltaSeries(corrected, null, "none").cum[1], 0);
  });
  await check("Actual CVD legend shows sub-BTC changes at -13.83K", () => {
    for (const mode of ["line", "candles"]) {
    const def = getIndicatorDef("cvd")!, cs = [candle()], store = new OrderFlowStore();
    store.avail = "trades"; store.put([flow(cs[0].t, 13830.1, 0)], 1); store.emit();
    const series = new IndicatorSeries("cvd", def, { ...defaultParams(def), mode }, { getCandles: () => cs, getPrecision: () => 2, getFlow: () => store });
    const before = series.legendParts(cs, 0).items[0].text;
    const beforeFlag = series.axisLabels(cs, 0)[0].text;
    store.put([flow(cs[0].t, 13830.2, 0)], 1); store.emit();
    const after = series.legendParts(cs, 0).items[0].text;
    assert.notEqual(before, after, "Live values must not be hidden by a 10 BTC rounding step");
    assert.notEqual(beforeFlag, series.axisLabels(cs, 0)[0].text, "The price-scale flag must refresh too");
    assert.ok(!/[KMB]/.test(after)); assert.equal(series.getRaw()!.plots[0].data[0], -13830.2);
    }
  });
  await check("Bybit resumes after idle, preserves history and rejects late socket callbacks", async () => {
    const time = clock(), sockets: any[] = [];
    class Socket {
      readyState = 0; onopen?: () => void; onmessage?: (e: any) => void; onclose?: () => void;
      constructor(public url: string) { sockets.push(this); }
      send() {} close() { this.readyState = 3; }
      open() { this.readyState = 1; this.onopen?.(); }
      trade(t: number, v: number) { this.onmessage?.({ data: JSON.stringify({ topic: "publicTrade.BTCUSDT", data: [{ T: t, p: "50000", v: String(v), S: "Buy" }] }) }); }
    }
    const mod = load("src/lib/orderflow/bybit.ts", { ...time, WebSocket: Socket, fetch: () => { throw Error("No history fetch expected"); } }, { "./book": { MinuteBook }, "./big": { BigBook } }, "\nexport const fixture={state};");
    await mod.prepareBybit("BTCUSDT", time.s.now - tick, time.s.now + tick);
    sockets[0].open(); sockets[0].trade(time.s.now, 2);
    const symbol = mod.fixture.state.syms.get("BTCUSDT"), minute = Math.floor(time.s.now / tick);
    time.s.now += 11 * tick;
    const idle = [...time.s.timers.values()].find(t => t.ms === tick)!; idle.fn();
    assert.equal(sockets[0].readyState, 3);
    assert.notEqual(symbol.live.segs[0].to, null, "Disconnected coverage cannot grow across an idle gap");
    sockets[0].trade(origin, 30); let qty = 0; symbol.live.book.each(minute, (_p: number, _b: number, ask: number) => qty += ask); assert.equal(qty, 2, "Late messages after stop cannot change history");
    await mod.prepareBybit("BTCUSDT", time.s.now - tick, time.s.now + tick);
    assert.equal(sockets.length, 2, "Reopening a viewed Bitcoin must create a working socket");
    sockets[1].open(); sockets[1].trade(time.s.now, 4);
    const result = await mod.prepareBybit("BTCUSDT", time.s.now - tick, time.s.now + tick); assert.equal(result.live, true);
    qty = 0; symbol.live.book.each(minute, (_p: number, _b: number, ask: number) => qty += ask); assert.equal(qty, 2, "Reconnection retains earlier collected trades");
    symbol.live.close(); sockets[0].open(); sockets[1].open();
    assert.equal([...time.s.timers.values()].filter(t => t.ms === 20000).length, 0, "Stopped sockets cannot restart ping timers");
  });
  await check("Order-flow request timeout recovers and stop aborts in-flight work", async () => {
    const time = clock(), store = new OrderFlowStore(), cs = [candle()]; store.needs.add("ind");
    let attempts = 0, signal: AbortSignal | undefined;
    let stalled = true, delayedBody = false;
    const fetcher = async (_url: string, opts: any) => {
      attempts++; signal = opts.signal;
      const pending = () => new Promise((_resolve, reject) => opts.signal?.addEventListener("abort", () => reject(Error("AbortError")), { once: true }));
      if (stalled && !delayedBody) return pending();
      if (stalled) return { ok: true, status: 200, json: pending };
      return { ok: true, status: 200, json: async () => ({ supported: true, tick: 1, nativeTick: 1, cov: [[cs[0].t, cs[0].t + tick]], live: true, pending: false, bars: [{ i: 0, lv: [100, 2, attempts + 3] }] }) };
    };
    const { OrderFlowClient } = load("src/lib/chart/orderflow/client.ts", { ...time, fetch: fetcher, AbortController, document: { hidden: false } }, { "../../orderflow/coverage": { coversRange } });
    const engine = { flow: store, getCandles: () => cs, getVisibleRange: () => ({ from: 0, to: 0 }), getPaneRange: () => ({ min: 90, max: 110, height: 300 }), getIntervalMs: () => tick, getBarSpacing: () => 8, addViewListener: () => () => {} };
    const client = new OrderFlowClient({ engine, source: "bybit", ticker: "BTCUSDT", getOffsetMs: () => 0, getFootprint: () => ({ stepTicks: 0 }) });
    client.start(); const first = client.cycle(); await Promise.resolve();
    const deadline = [...time.s.timers.entries()].find(([, t]) => t.ms === 30000); assert.ok(deadline, "A hung request needs a finite deadline");
    time.s.now += 30000; deadline[1].fn(); await first; assert.equal(signal?.aborted, true);
    stalled = false; time.s.now += 5000; await client.cycle(); assert.equal(attempts, 2); assert.equal(store.real(cs[0].t)!.ask, 5);
    const version = store.version;
    stalled = true; delayedBody = true; const body = client.cycle(); await Promise.resolve(); await Promise.resolve(); client.stop(); await body;
    assert.equal(signal?.aborted, true); assert.equal(store.version, version); assert.equal(time.s.timers.size, 0, "No poll/debounce/deadline timers after stop");
  });
  if (failures) throw Error(`${failures} CVD live regressions failed`);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
