import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

let top = 88, zoom = 0.8, measured = 56, cleanup: () => void;
let frameId = 0;
const frames = new Map<number, () => void>();
const events = new Map<string, () => void>();
const viewportEvents = new Map<string, () => void>();
const observers: Array<{ fn: () => void; disconnected: boolean }> = [];
class Observer {
  record: (typeof observers)[number];
  constructor(fn: () => void) { this.record = { fn, disconnected: false }; observers.push(this.record); }
  observe() {}
  disconnect() { this.record.disconnected = true; }
}
const mod = { exports: {} as { useMainViewportTop: () => number } };
const code = ts.transpileModule(readFileSync(new URL("../src/lib/use-main-viewport-top.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
vm.runInNewContext(code, {
  module: mod, exports: mod.exports,
  require: (id: string) => id === "react" ? {
    useState: () => [measured, (value: number) => { measured = value; }],
    useLayoutEffect: (fn: () => () => void) => { cleanup = fn(); },
  } : { appDisplayScale: () => zoom },
  document: { querySelector: () => ({ getBoundingClientRect: () => ({ top }) }), documentElement: {} },
  window: { addEventListener: (n: string, fn: () => void) => events.set(n, fn), removeEventListener: (n: string) => events.delete(n), visualViewport: { addEventListener: (n: string, fn: () => void) => viewportEvents.set(n, fn), removeEventListener: (n: string) => viewportEvents.delete(n) } },
  ResizeObserver: Observer, MutationObserver: Observer,
  requestAnimationFrame: (fn: () => void) => { frames.set(++frameId, fn); return frameId; }, cancelAnimationFrame: (id: number) => frames.delete(id),
});
mod.exports.useMainViewportTop();
assert.equal(measured, 110);
// The main box moves without resizing: ResizeObserver alone cannot detect it.
top = 47;
observers[1].fn();
assert.equal(measured, 58.75, "Root safe-area/style change updates the fixed layer");
top = 50;
viewportEvents.get("resize")!();
top = 90; // the app guard or another layout effect settles later in the same frame
const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn());
assert.equal(measured, 112.5, "Deferred read follows late viewport settling");
zoom = 1.2; top = 120;
observers[1].fn();
assert.equal(measured, 100);
top = 72; events.get("pageshow")!();
assert.equal(measured, 60, "PWA wake refreshes the top");
cleanup!();
assert.equal(events.size + viewportEvents.size + frames.size, 0);
assert(observers.every(o => o.disconnected));
console.log("Fixed layer top: safe-area move without resize, late layout, scale, PWA wake and cleanup PASS");
