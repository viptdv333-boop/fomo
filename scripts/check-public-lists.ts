/** Real cache + list hook: cold/remounted screens, stalled network, refresh errors and timeouts. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const stored = new Map<string, string>();
const timers = new Map<number, () => void>();
let nextTimer = 0, requests = 0;
let answer: unknown = [{ id: "channel-a", name: "Saved channel" }];
let mode: "ok" | "stall" | "error" = "ok";
const win = new EventTarget();
const env = {
  window: win, AbortController, Date,
  localStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) },
  setTimeout: (f: () => void) => { timers.set(++nextTimer, f); return nextTimer; },
  clearTimeout: (id: number) => timers.delete(id),
  fetch: async (_url: string, init: RequestInit) => {
    requests++;
    if (mode === "stall") await new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("timeout")), { once: true }));
    return { ok: mode !== "error", status: mode === "error" ? 503 : 200, json: async () => answer, headers: { get: () => null } };
  },
};
function load(path: string, mocks: Record<string, unknown> = {}) {
  const module = { exports: {} as any };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../" + path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { ...env, module, exports: module.exports, require: (name: string) => { assert.ok(name in mocks, name); return mocks[name]; } });
  return module.exports;
}
const cache = load("src/lib/public-list-cache.ts");
function hook(cacheModule = cache, hydration = { ready: true }) {
  let cursor = 0;
  const slots: any[] = [];
  let effects: Array<() => unknown> = [];
  let refresh: () => Promise<unknown>;
  const react = {
    useSyncExternalStore: (_subscribe: unknown, client: () => unknown, server: () => unknown) => hydration.ready ? client() : server(),
    useState: (init: any) => { const i = cursor++; if (!(i in slots)) slots[i] = typeof init === "function" ? init() : init; return [slots[i], (v: any) => slots[i] = typeof v === "function" ? v(slots[i]) : v]; },
    useRef: (current: unknown) => { const i = cursor++; return slots[i] ??= { current }; },
    useCallback: (fn: unknown, deps: unknown[]) => { const i = cursor++; if (!slots[i] || deps.some((d, j) => !Object.is(d, slots[i].deps[j]))) slots[i] = { fn, deps }; return slots[i].fn; },
    useEffect: (fn: () => unknown, deps: unknown[]) => { const i = cursor++; if (!slots[i] || deps.some((d, j) => !Object.is(d, slots[i].deps[j]))) { slots[i] = { deps }; effects.push(fn); } },
  };
  const mod = load("src/components/app/channels/useChannelsData.ts", {
    react, "next-auth/react": {}, "@/lib/app-channels": {}, "@/lib/public-list-cache": cacheModule,
    "@/lib/channels-invalidate": { useChannelsChanged: (fn: () => Promise<unknown>) => { refresh = fn; } },
  });
  return {
    render: () => { cursor = 0; effects = []; const result = mod.useChannelList(); for (const effect of effects) effect(); return result; },
    refresh: () => refresh!(),
  };
}
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
async function main() {
  const first = hook(); first.render(); await flush();
  assert.equal(first.render().items[0].id, "channel-a");
  mode = "stall";
  win.dispatchEvent(new Event("fomo:channels-changed"));
  const remount = hook();
  assert.equal(remount.render().items[0].id, "channel-a", "LRU eviction/event cannot erase the next screen's first paint");
  const concurrent = hook(); concurrent.render();
  assert.equal(requests, 2, "simultaneously mounted views share one network read");
  const hydration = { ready: false };
  const hydrating = hook(cache, hydration);
  assert.equal(hydrating.render().loaded, false, "first hydration render must match server markup");
  hydration.ready = true;
  assert.equal(hydrating.render().items[0].id, "channel-a", "hydration reveals stored data without a network response");
  // A brand new JS runtime must still paint the disk snapshot before network I/O.
  const restarted = hook(load("src/lib/public-list-cache.ts"));
  assert.equal(restarted.render().items[0].id, "channel-a", "restart paints persistent catalogue immediately");
  for (const fn of [...timers.values()]) fn(); await flush();
  assert.equal(remount.render().loaded, true);
  assert.equal(remount.render().items[0].id, "channel-a", "timeout preserves visible data");
  mode = "error"; await remount.refresh(); await flush();
  assert.equal(remount.render().items[0].id, "channel-a", "503 cannot replace the saved list");
  mode = "ok"; answer = [{ id: "channel-b", name: "Fresh channel" }];
  await remount.refresh(); await flush();
  assert.equal(remount.render().items[0].id, "channel-b", "new server data appears without reload");
  // A completely cold catalogue ends its loading state on timeout, exposing retry.
  stored.clear(); mode = "stall";
  const cold = hook(load("src/lib/public-list-cache.ts")); cold.render();
  for (const fn of [...timers.values()]) fn(); await flush();
  assert.equal(cold.render().loaded, true);
  assert.equal(cold.render().failed, true);
  assert.equal(cold.render().items.length, 0);
  assert.equal(cache.readPublicList("/api/payments"), null, "personal/financial endpoints cannot use this public cache");
  console.log("PASS public lists: first paint, remount/restart, request coalescing, timeout/503 preservation, live replacement, bounded cold load");
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
