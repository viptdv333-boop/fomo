/** Exercise the real MOEX collector lifecycle without network or real timers. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../src/lib/orderflow/moex.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source + '\nexport const fixture = { Collector, getCollector, state };', { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const timers = new Map<object, () => void>();
const mod = { exports: {} as any };
class Book { minMinute = Infinity; maxMinute = -Infinity; add() {} freezeBefore() {} inferTick() { return 1; } }
const mocks: Record<string, any> = { './book': { MinuteBook: Book }, './big': { BigBook: class { add() {} } } };
vm.runInNewContext(code, {
  module: mod, exports: mod.exports, require: (id: string) => mocks[id] ?? (id.startsWith('.') ? {} : require(id)),
  setInterval: (fn: () => void) => { const id = { unref() {} }; timers.set(id, fn); return id; },
  clearInterval: (id: object) => timers.delete(id), setTimeout, clearTimeout, console,
});
const { Collector, getCollector, state } = mod.exports.fixture;
const resolved = (key: string) => ({ key, url: 'unused', secid: key, cls: 'SPBFUT' });
const row = (no: number) => ({ no: BigInt(no), t: no, minute: 1, price: 1, qty: 1, buy: true });
const flush = async () => { for (let n = 0; n < 8; n++) await Promise.resolve(); };
async function main() {
  // The seventh instrument must stop the first one, including an unfinished init.
  const pending: Array<(rows: any[]) => void> = [];
  Collector.prototype.page = () => new Promise<any[]>(resolve => pending.push(resolve));
  const first = getCollector(resolved('first'));
  for (let n = 0; n < 6; n++) getCollector(resolved(`next${n}`));
  pending.splice(0).forEach(resolve => resolve([row(10)]));
  await flush();
  assert.equal(first.count, 0, 'Evicted initial fetch must not ingest or start background work');
  assert.equal(timers.size, 6, 'At most six collectors own polling timers');
  for (const c of state.collectors.values()) c.stop();
  state.collectors.clear();
  assert.equal(timers.size, 0);

  // An in-flight historical batch may finish after eviction; it must be discarded.
  let calls = 0;
  let finish: (rows: any[]) => void = () => {};
  Collector.prototype.page = () => {
    calls++;
    if (calls === 1) return Promise.resolve(Array.from({ length: 5000 }, (_, n) => row(n + 10000)));
    return new Promise<any[]>(resolve => { const previous = finish; finish = rows => { previous(rows); resolve(rows); }; });
  };
  const filling = getCollector(resolved('filling'));
  await filling.ready;
  await flush();
  assert.equal(calls, 4);
  filling.stop();
  finish([row(1)]);
  await flush();
  assert.equal(filling.count, 5000, 'Stopped backfill does not ingest late pages');
  assert.equal(calls, 4, 'Stopped backfill cannot request another batch');
  assert.equal(timers.size, 0);

  // Idle collectors release their timer, and a later request creates a live one.
  Collector.prototype.page = async () => [row(10)];
  const idle = getCollector(resolved('idle'));
  await idle.ready;
  idle.lastUse = Date.now() - 11 * 60_000;
  await idle.tickLoop();
  assert.equal(timers.size, 0);
  const revived = getCollector(resolved('idle'));
  assert.notEqual(revived, idle, 'Returning to an idle instrument restores polling');
  await revived.ready;
  assert.equal(timers.size, 1);
  revived.stop();
  console.log('MOEX lifecycle: eviction during init/backfill, timer bound, idle cleanup/revisit PASS');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
