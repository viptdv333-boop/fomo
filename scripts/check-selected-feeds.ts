import assert from 'node:assert/strict';
import { PivotDataStore } from '../src/lib/chart/indicators/pivot-data';
const run = async () => {
  const oldNow = Date.now; let now = Date.UTC(2026, 11, 4, 12), calls: URL[] = [], updates = 0;
  const wait = () => new Promise<void>(r => setTimeout(r, 0));
  Date.now = () => now;
  const store = new PivotDataStore(() => updates++, () => 0, (async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://qa'); calls.push(url);
    if (url.pathname === '/api/market-breadth') return new Response(JSON.stringify({ days: [{ t: now - 86400_000, advancing: 100, declining: 50, stocks: 10 }] }));
    const to = Number(url.searchParams.get('to')), limit = Number(url.searchParams.get('limit'));
    return new Response(JSON.stringify({ candles: Array.from({ length: limit }, (_, i) => ({ timestamp: to - (limit - 1 - i) * 60_000, open: 1, high: 2, low: .5, close: 1.5, volume: 10 })) }));
  }) as typeof fetch);
  try {
    assert.equal(store.readCandles('1', 1500, now).pending, false); assert.equal(calls.length, 0);
    store.configure({ source: 'bybit', ticker: 'BTCUSDT', adjusted: false });
    const first = store.readCandles('1', 1500, now); await wait();
    assert.equal(first.bars.length, 1600); assert.equal(calls.length, 1);
    assert.equal(store.readCandles('1', 1499, now), first); // stable bucket and in-flight/cache reuse
    now += 31_000;
    const refresh = store.readCandles('1', 1500, now);
    assert.equal(refresh.bars.length, 1600); assert.equal(refresh.pending, true); // no empty flash
    await wait(); assert.equal(calls[1].searchParams.get('limit'), '200');
    assert.equal(refresh.bars.length, 1600); assert.equal(refresh.pending, false);
    const b = store.readBreadth(now); await wait(); assert.equal(b.days.length, 1); assert.equal(b.pending, false);
    assert.equal(store.readBreadth(now), b); assert.equal(calls.length, 3);
    assert.ok(updates >= 3);
    store.configure({ source: 'bybit', ticker: 'ETHUSDT', adjusted: false });
    assert.equal(store.readCandles('1', 1500, now).bars.length, 0); await wait(); assert.equal(calls.length, 4);
    store.destroy(); assert.equal(store.readCandles('1', 1500, now).pending, false); assert.equal(store.readBreadth(now).pending, false); assert.equal(calls.length, 4);
  } finally { Date.now = oldNow; store.destroy(); }
  console.log('PASS selected feeds: lazy/no-default-fetch, stable buckets, retained history, 200-bar incremental refresh, capped memory, market breadth cache, symbol switch/dispose');
};
void run();
