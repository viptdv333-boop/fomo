import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { INDICATOR_DEFS, defaultParams, getIndicatorDef, sanitizeParams } from '../src/lib/chart/indicators/registry';
import type { Candle } from '../src/lib/chart/types';
import { adLine, adr, alligator, bollingerPercent, chaikin, cumulativeVolumeIndex, moonSeries, movingAvgCross, pineEma, rollingExtreme, stochasticMomentum, tema, trueStrength } from '../src/lib/chart/indicators/selected-math';
import { autoTrendlines, buildFork, pitchforkGeometry, zigzagPivots } from '../src/lib/chart/indicators/auto-structure';
import { keyLowerTimeframe, keyPeriodBounds, keyProfile } from '../src/lib/chart/indicators/auto-levels';
import { withTimeframe } from '../src/lib/chart/indicators/selected-common';
import { breadthFromHistory } from '../src/lib/market-breadth';
import dict from '../src/lib/i18n/dict/chartind';
import { routeAllowed } from '../src/lib/site-mode';
const IDS = ['adl', 'auto_key_levels', 'auto_pitchfork', 'auto_trendlines', 'adr', 'bb_percent', 'chaikin', 'cvi', 'moon_phases', 'movingavg_cross', 'smi', 'tema', 'tsi', 'alligator'];
assert.ok(routeAllowed('terminal', '/api/market-breadth', true));
let count = 0;
const near = (a: number, b: number, eps = 1e-8) => { count++; assert.ok(Number.isNaN(a) && Number.isNaN(b) || Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} != ${b}`); };
const arrayNear = (a: ArrayLike<number>, b: ArrayLike<number>) => { assert.equal(a.length, b.length); for (let i = 0; i < a.length; i++) near(a[i], b[i]); };
const emaReference = (source: number[], length: number) => { let x = NaN; return source.map(y => { if (Number.isFinite(y)) x = Number.isFinite(x) ? x + 2 / (length + 1) * (y - x) : y; return x; }); };
const candle = (i: number): Candle => { const c = 100 + Math.sin(i / 7) * 8 + Math.cos(i / 21) * 5; return { t: Date.UTC(2026, 10, 1) + i * 3600_000, o: c - .4, h: c + 1, l: c - 2, c, v: 100 + i % 30 }; };
const cs = Array.from({ length: 700 }, (_, i) => candle(i));
for (const id of IDS) {
  assert.equal(INDICATOR_DEFS.filter(d => d.id === id).length, 1, id);
  const def = getIndicatorDef(id)!, p = defaultParams(def);
  assert.deepEqual(sanitizeParams(def, p), p, id);
  const r = def.compute(cs, p, { flow: null, intervalMs: 3600_000 });
  assert.ok(r.plots.every(plot => Array.from(plot.data).every(v => Number.isFinite(v) || Number.isNaN(v))), id);
  for (const locale of ['ru', 'en', 'cn'] as const) {
    for (const key of [`ind.${id}.name`, `ind.${id}.desc`, ...def.params.map(p => `ind.p.${p.key}`), ...def.params.flatMap(p => p.type === 'select' ? p.options.filter(o => o.label.startsWith('ind.')).map(o => o.label) : [])]) assert.ok(dict[locale][key], `${locale}: ${key}`);
  }
}
for (const n of [1, 3, 13, 25, 300]) {
  const src = cs.map(c => c.c), a = emaReference(src, n), b = emaReference(a, n), c = emaReference(b, n);
  arrayNear(pineEma(src, n), a); arrayNear(tema(src, n), a.map((v, i) => 3 * (v - b[i]) + c[i]));
}
const sample: Candle[] = [
  { t: 0, o: 5, h: 10, l: 0, c: 10, v: 100 }, { t: 1, o: 5, h: 10, l: 0, c: 0, v: 50 },
  { t: 2, o: 5, h: 10, l: 0, c: 5, v: 200 }, { t: 3, o: 5, h: 5, l: 5, c: 5, v: 30 },
];
arrayNear(adLine(sample), [100, 50, 50, 50]);
assert.ok(Array.from(adLine(sample.map(c => ({ ...c, v: 0 })))).every(Number.isNaN));
const a = emaReference([100, 50, 50, 50], 3), b = emaReference([100, 50, 50, 50], 10);
arrayNear(chaikin(sample, 3, 10), a.map((v, i) => v - b[i]));
arrayNear(adr(sample, 2), [NaN, 10, 10, 5]); // high-low, no true-range/gap substitution
near(bollingerPercent([1, 2, 3], 3, 2)[2], (3 - (2 - 2 * Math.sqrt(2 / 3))) / (4 * Math.sqrt(2 / 3)));
assert.ok(Number.isNaN(bollingerPercent([5, 5, 5], 3, 2)[2]));
for (const length of [1, 10, 700, 15000]) for (const high of [true, false]) {
  const src = cs.map(c => c.c), expected = src.map((_v, i) => (high ? Math.max : Math.min)(...src.slice(Math.max(0, i - length + 1), i + 1)));
  arrayNear(rollingExtreme(src, length, high), expected);
}
const s = stochasticMomentum(sample, 2, 3, 3);
const hi = [10, 10, 10, 10], lo = [0, 0, 0, 0];
const rr = sample.map((c, i) => c.c - (hi[i] + lo[i]) / 2), ranges = hi.map((v, i) => v - lo[i]);
const smoothed = emaReference(emaReference(rr, 3), 3), denominator = emaReference(emaReference(ranges, 3), 3);
arrayNear(s.smi, smoothed.map((v, i) => 200 * v / denominator[i]));
arrayNear(s.signal, emaReference(Array.from(s.smi), 3));
const strength = trueStrength([1, 2, 3, 4, 5, 6], 25, 13, 13);
assert.ok(Number.isNaN(strength.tsi[0])); arrayNear(strength.tsi.slice(1), [100, 100, 100, 100, 100]);
const gator = alligator(cs, 13, 8, 5);
near(gator.jaw[12], cs.slice(0, 13).reduce((sum, c) => sum + (c.h + c.l) / 2, 0) / 13);
near(gator.jaw[13], (gator.jaw[12] * 12 + (cs[13].h + cs[13].l) / 2) / 13);
const gdef = getIndicatorDef('alligator')!, gp = defaultParams(gdef), gr = gdef.compute(cs, gp);
assert.deepEqual(gr.plots.map(plot => plot.offset), [8, 5, 3]);
const crossCs = [10, 9, 8, 9, 10, 11, 10, 9, 8, 7].map((c, i) => ({ ...candle(i), c, o: c - .1 }));
const orders = movingAvgCross(crossCs, 2, 2).orders;
assert.deepEqual(orders.map(o => [o.signal, o.fill, o.side]), [[2, 3, -1], [4, 5, 1], [7, 8, -1]]);
for (let i = 4; i < crossCs.length; i++) assert.deepEqual(movingAvgCross(crossCs.slice(0, i), 2, 2).orders, orders.filter(o => o.fill < i));
const bread = breadthFromHistory([
  { date: '2026-12-01', rows: [{ id: 'A', close: 10, volume: 20 }, { id: 'B', close: 10, volume: 40 }, { id: 'C', close: 10, volume: 50 }] },
  { date: '2026-12-02', rows: [{ id: 'A', close: 11, volume: 100 }, { id: 'B', close: 9, volume: 70 }, { id: 'C', close: 10, volume: 5000 }] },
  { date: '2026-12-03', rows: [{ id: 'A', close: 10, volume: 200 }, { id: 'B', close: 10, volume: 30 }] },
]);
assert.deepEqual(bread.map(d => [d.advancing, d.declining, d.stocks]), [[100, 70, 3], [30, 200, 2]]);
assert.deepEqual(cumulativeVolumeIndex(bread).map(d => d.value), [30, -140]);
const cvi = getIndicatorDef('cvi')!, cp = defaultParams(cvi);
assert.equal(cvi.compute(cs, { ...cp, breadthExchange: 'NYSE' }, { flow: null, intervalMs: 3600_000 }).plots.length, 0);
assert.equal(cvi.compute(cs, cp, { flow: null, intervalMs: 3600_000 }).plots.length, 0); // never replace market breadth with ticker volume
const fakeData = { readCandles: () => ({ bars: [candle(0), candle(4)], pending: false }), shift: 0 };
const mtfCs = Array.from({ length: 8 }, (_, i) => candle(i));
const mapped = withTimeframe(mtfCs, { calcTimeframe: '240', waitClose: true }, { flow: null, intervalMs: 3600_000, pivotData: fakeData as any }, data => ({ plots: [{ key: 'X', data: data.map((_, i) => i + 10), kind: 'line', color: '#000000' }] }));
arrayNear(mapped.plots[0].data, [NaN, NaN, NaN, 10, NaN, NaN, NaN, 11]);
const pivots = zigzagPivots(cs, 10); assert.ok(pivots.length > 4); assert.ok(pivots.every((p, i) => !i || p.high !== pivots[i - 1].high));
const anchors = [{ i: 1, y: 10, high: false }, { i: 6, y: 20, high: true }, { i: 11, y: 12, high: false }];
for (const type of ['original', 'schiff', 'modified', 'inside']) {
  const g = pitchforkGeometry(anchors[0], anchors[1], anchors[2], type); assert.ok(Number.isFinite(g.slope));
  const def = getIndicatorDef('auto_pitchfork')!, p = { ...defaultParams(def), forkType: type }, r = buildFork(cs, p);
  assert.ok(r.lines.length >= 6 && r.bands.length === 3, type); assert.ok(r.lines.every(l => Number.isFinite(l.x + l.y + l.slope)));
}
assert.deepEqual([60_000, 5 * 60_000, 30 * 60_000, 60 * 60_000, 240 * 60_000, 86400_000].map(keyLowerTimeframe), ['1', '1', '5', '10', '30', '60']);
const pp = defaultParams(getIndicatorDef('auto_key_levels')!);
const boundary = keyPeriodBounds(Date.UTC(2026, 11, 1, 10), 'pm', pp, 3 * 3600_000);
assert.equal(new Date(boundary.start).toISOString(), '2026-10-31T21:00:00.000Z');
assert.equal(keyProfile(sample.map(c => ({ ...c, v: 0 }))), null);
const profile = keyProfile(sample, .01)!; assert.ok(profile.VAL <= profile.POC && profile.POC <= profile.VAH);
const moonCs = Array.from({ length: 400 }, (_, i) => ({ ...candle(i), t: Date.UTC(2026, 0, 1) + i * 86400_000 }));
const moon = moonSeries(moonCs, 86400_000, 0);
assert.ok(moon.events.length >= 24 && moon.events.length <= 29);
assert.ok(moon.events.every((e, i) => !i || e.full !== moon.events[i - 1].full));
assert.deepEqual(moonSeries(moonCs.slice(0, 180), 86400_000, 0).events, moon.events.filter(e => e.index < 180));
for (const id of IDS) {
  const def = getIndicatorDef(id)!, p = defaultParams(def);
  assert.doesNotThrow(() => def.compute([], p, { flow: null, intervalMs: 3600_000 }), id);
}
const big = Array.from({ length: 5000 }, (_, i) => candle(i));
const t = performance.now(); const trends = autoTrendlines(big, 'both', 3), elapsed = performance.now() - t;
assert.ok(elapsed < 2000, `Auto trendline pathological cost ${elapsed}ms`);
assert.ok(trends.every(l => l.from >= 0 && l.b.i <= big.length - 6));
console.log(`PASS ${IDS.length} indicators; ${count} independent numeric comparisons; registry/i18n/defaults/no-volume/breadth/MTF-no-lookahead/signals/forks/moon checks; AutoTrend5000=${elapsed.toFixed(1)}ms (${trends.length} lines)`);
