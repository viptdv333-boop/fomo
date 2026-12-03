/** Exercise the real calendar hook with a slow mobile connection and deterministic timers. Run: npx tsx scripts/check-calendar-loading.ts */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as time from '../src/lib/calendar/time';
import * as normalize from '../src/lib/calendar/normalize';
import type { CalData } from '../src/lib/calendar/useCalendar';

const compiled = ts.transpileModule(readFileSync(new URL('../src/lib/calendar/useCalendar.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const flush = async () => { await new Promise(setImmediate); await new Promise(setImmediate); };
function harness() {
  let now = Date.UTC(2026, 11, 3, 9), cursor = 0, nextId = 0;
  const slots: any[] = [], effects: Array<() => void> = [];
  const timers = new Map<number, { fn: () => void; at: number; every: number }>();
  const document = Object.assign(new EventTarget(), { hidden: false });
  const window = new EventTarget();
  const requests: Array<{ url: string; signal: AbortSignal; done: (events?: unknown[]) => void; headersOnly: () => void }> = [];
  const timer = (fn: () => void, delay: number, every = 0) => { const id = ++nextId; timers.set(id, { fn, at: now + delay, every }); return id; };
  const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const react = {
    useState: (initial: any) => { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], (v: any) => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
    useRef: (value: unknown) => { const i = cursor++; return slots[i] ??= { current: value }; },
    useMemo: (fn: () => unknown, deps: unknown[]) => { const i = cursor++; if (!slots[i] || !same(slots[i].deps, deps)) slots[i] = { deps, value: fn() }; return slots[i].value; },
    useCallback: (fn: unknown, deps: unknown[]) => react.useMemo(() => fn, deps),
    useEffect: (fn: () => any, deps: unknown[]) => { const i = cursor++; const old = slots[i]; if (old && same(old.deps, deps)) return; effects.push(() => { old?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; }); },
  };
  const mod = { exports: {} as any };
  vm.runInNewContext(compiled, {
    module: mod, exports: mod.exports, require: (id: string) => ({ react, './time': time, './normalize': normalize })[id],
    Date: class extends Date { static now() { return now; } }, AbortController, document, window,
    setTimeout: (fn: () => void, ms: number) => timer(fn, ms), clearTimeout: (id: number) => timers.delete(id),
    setInterval: (fn: () => void, ms: number) => timer(fn, ms, ms), clearInterval: (id: number) => timers.delete(id),
    fetch: (url: string, init: { signal: AbortSignal }) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })), { once: true });
      requests.push({ url, signal: init.signal,
        done: (events = [{ id: 'slow-release', ts: now, event: 'Release', country: 'US', impact: 3, actual: null, forecast: null, previous: null }]) => resolve(new Response(JSON.stringify(events), { headers: { 'X-Calendar-Reason': 'ok' } })),
        headersOnly: () => resolve({ ok: true, headers: new Headers({ 'X-Calendar-Reason': 'ok' }), json: () => new Promise((_resolve, rejectBody) => {
          init.signal.addEventListener('abort', () => rejectBody(Object.assign(new Error('Body aborted'), { name: 'AbortError' })), { once: true });
        }) }),
      });
    }),
  });
  let range = { from: '2026-12-03', to: '2026-12-03' }, enabled = true;
  const render = (): CalData => { cursor = 0; const data = mod.exports.useCalendarRange(range, 'UTC', enabled, 'ru'); for (const effect of effects.splice(0)) effect(); return data; };
  const advance = async (ms: number) => { const target = now + ms; for (;;) { const due = [...timers].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0]; if (!due) break; const [id, t] = due; now = t.at; if (t.every) t.at += t.every; else timers.delete(id); t.fn(); await flush(); } now = target; await flush(); };
  const unmount = () => { for (const slot of slots) slot?.cleanup?.(); };
  return { render, advance, requests, document, window, unmount, range: (from: string) => { range = { from, to: from }; }, enabled: (value: boolean) => { enabled = value; } };
}
async function main() {
  const slow = harness(); slow.render();
  await slow.advance(16_000);
  assert.equal(slow.requests.length, 1, 'A slow request must survive the 5-second refresh checks');
  assert.equal(slow.requests[0].signal.aborted, false);
  slow.document.dispatchEvent(new Event('visibilitychange')); slow.window.dispatchEvent(new Event('pageshow')); slow.window.dispatchEvent(new Event('online')); await flush();
  assert.equal(slow.requests.length, 1, 'Wake/reconnect must not cancel a pending request');
  slow.requests[0].done(); await flush();
  assert.equal(slow.render().status, 'ok'); assert.equal(slow.render().events.length, 1);
  await slow.advance(61_000); assert.equal(slow.requests.length, 2, 'Refresh still runs after a successful request');
  const manual = slow.render().refresh; manual(); await flush();
  assert.equal(slow.requests.length, 3); assert.equal(slow.requests[1].signal.aborted, true, 'Explicit refresh can replace an old request');
  slow.requests[2].done(); await flush(); assert.equal(slow.render().events.length, 1); slow.unmount();

  const timeout = harness(); timeout.render(); await timeout.advance(46_000);
  assert.equal(timeout.render().status, 'error', 'An unavailable connection must stop the loading skeleton');
  assert.equal(timeout.requests.length, 1); timeout.window.dispatchEvent(new Event('online')); await flush();
  assert.equal(timeout.requests.length, 2, 'Reconnect retries the failed empty range');
  timeout.requests[1].done(); await flush(); assert.equal(timeout.render().status, 'ok'); timeout.unmount();

  const body = harness(); body.render(); body.requests[0].headersOnly(); await flush(); await body.advance(46_000);
  assert.equal(body.render().status, 'error', 'The deadline covers the response body, not just headers'); body.unmount();

  const cached = harness(); cached.render(); cached.requests[0].done(); await flush(); cached.render().refresh(); await cached.advance(46_000);
  assert.equal(cached.render().status, 'ok'); assert.equal(cached.render().events.length, 1); assert.equal(cached.render().stale, true, 'A timed-out refresh keeps existing events'); cached.unmount();

  const changed = harness(); changed.render(); changed.range('2026-12-04'); changed.render(); await flush();
  assert.equal(changed.requests.length, 2); assert.equal(changed.requests[0].signal.aborted, true);
  changed.requests[1].done(); await flush(); assert.equal(changed.render().events.length, 1);
  changed.enabled(false); changed.render(); const count = changed.requests.length; await changed.advance(70_000);
  assert.equal(changed.requests.length, count, 'Hidden calendar does not poll'); changed.unmount();
  console.log('Calendar loading: slow request, wake/reconnect, timeout/retry, manual refresh, range change and hidden cleanup PASS.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
