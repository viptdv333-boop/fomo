import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

async function main() {
  let now = 10_000;
  let terminal = false;
  let warming = false;
  let cleanup: (() => void) | undefined;
  const timers = new Map<number, () => void>();
  let id = 0;
  const win = Object.assign(new EventTarget(), {
    setInterval: (fn: () => void) => { timers.set(++id, fn); return id; },
    clearInterval: (key: number) => { timers.delete(key); },
  });
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const nav = { onLine: true };
  const module = { exports: {} as { subscribeLiveRefresh: (fn: () => unknown, ms?: number) => () => void; useLiveRefresh: (fn: () => unknown, on?: boolean) => void } };
  const compiled = ts.transpileModule(readFileSync(new URL("../src/lib/live-refresh.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(compiled, {
    module, exports: module.exports, window: win, document: doc, navigator: nav,
    Date: { now: () => now },
    require: (name: string) => {
      if (name === "./site-mode") return { isTerminalSite: () => terminal };
      if (name === "@/components/app/tabhost/warm") return { useScreenWarm: () => warming };
      if (name === "react") return { useRef: (current: unknown) => ({ current }), useEffect: (run: () => (() => void) | undefined) => { cleanup = run(); } };
      throw new Error(name);
    },
  });
  const { subscribeLiveRefresh, useLiveRefresh } = module.exports;
  const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  const tick = async () => { now += 15_000; for (const fn of timers.values()) fn(); await flush(); };
  let reads = 0;
  let stop = subscribeLiveRefresh(() => { reads++; });
  assert.equal(reads, 0, "mount must not duplicate the initial read");
  await tick(); assert.equal(reads, 1, "open dashboard refreshes without navigation");
  doc.visibilityState = "hidden";
  await tick(); assert.equal(reads, 1, "hidden tab does not poll");
  doc.visibilityState = "visible";
  doc.dispatchEvent(new Event("visibilitychange")); await flush();
  assert.equal(reads, 2, "returning to the app immediately reconciles");
  win.dispatchEvent(new Event("focus")); await flush();
  assert.equal(reads, 2, "focus and visibility triggers are coalesced");
  nav.onLine = false; await tick(); assert.equal(reads, 2);
  nav.onLine = true; win.dispatchEvent(new Event("online")); await flush();
  assert.equal(reads, 3, "network recovery reconciles");
  stop(); await tick(); assert.equal(reads, 3, "unmounted screen stops polling");
  assert.equal(timers.size, 0);

  let release!: () => void;
  reads = 0;
  stop = subscribeLiveRefresh(() => { reads++; return new Promise<void>((resolve) => { release = resolve; }); });
  await tick(); await tick();
  assert.equal(reads, 1, "slow read cannot overlap another read");
  release(); await flush(); assert.equal(reads, 2, "a change while reading queues one reconciliation");
  stop(); release(); await flush(); assert.equal(timers.size, 0);

  reads = 0;
  stop = subscribeLiveRefresh(() => { reads++; throw new Error("offline"); });
  await tick(); await tick(); assert.equal(reads, 2, "transient failures retry without breaking the scheduler");
  stop();
  terminal = true;
  useLiveRefresh(() => { reads++; });
  assert.equal(timers.size, 0, "terminal.fomo.spot must remain unchanged");
  terminal = false;
  warming = true;
  useLiveRefresh(() => { reads++; });
  assert.equal(timers.size, 0, "pre-mounted invisible screens must not start refresh polling");
  warming = false;
  useLiveRefresh(() => { reads++; }, false);
  assert.equal(timers.size, 0, "dirty or inactive forms can disable refresh");
  useLiveRefresh(() => { reads++; });
  assert.equal(timers.size, 1, "main FOMO enables automatic refresh");
  cleanup?.(); assert.equal(timers.size, 0);
  console.log("PASS live refresh: foreground, resume, offline recovery, coalescing, retries, cleanup, main-only gate");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
