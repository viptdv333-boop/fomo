import assert from 'node:assert/strict';
import { PIVOT_TYPES, PIVOT_LEVELS, PIVOT_PERIODS, selectedPivotPeriods, pivotBounds, pivotLevelNames, pivotPeriod, pivotSets, pivotValues, type PivotSet } from '../src/lib/chart/indicators/pivots';
import { PivotDataStore } from '../src/lib/chart/indicators/pivot-data';
import { PIVOTS_DEF } from '../src/lib/chart/indicators/pivots-def';
import { defaultParams, sanitizeParams } from '../src/lib/chart/indicators/registry';
import { IndicatorSeries } from '../src/lib/chart/indicators/series';
import type { Candle, SeriesContext } from '../src/lib/chart/types';
const H = 3_600_000, D = 24 * H, date = Date.UTC;
let checks = 0;
const eq = (a: unknown, b: unknown) => { assert.deepEqual(a, b); checks++; };
const near = (a: number | undefined, b: number) => { assert.ok(a !== undefined && Math.abs(a - b) < 1e-9, `${a} != ${b}`); checks++; };
const bar = (t: number, o = 95, h = 110, l = 90, c = 100): Candle => ({ t, o, h, l, c, v: 10 });
const prev = bar(0);
const expected = {
  traditional: { P: 100, R1: 110, R2: 120, R3: 130, R4: 140, R5: 150, S1: 90, S2: 80, S3: 70, S4: 60, S5: 50 },
  fibonacci: { P: 100, R1: 107.64, R2: 112.36, R3: 120, S1: 92.36, S2: 87.64, S3: 80 },
  woodie: { P: 102.5, R1: 115, R2: 122.5, R3: 135, R4: 155, S1: 95, S2: 82.5, S3: 75, S4: 55 },
  classic: { P: 100, R1: 110, R2: 120, R3: 140, R4: 160, S1: 90, S2: 80, S3: 60, S4: 40 },
  dm: { P: 102.5, R1: 115, S1: 95 },
  camarilla: { P: 100, R1: 101.83333333333333, R2: 103.66666666666667, R3: 105.5, R4: 111, R5: 122.22222222222223, S1: 98.16666666666667, S2: 96.33333333333333, S3: 94.5, S4: 89, S5: 77.77777777777777 },
};
for (const type of PIVOT_TYPES) {
  const values = pivotValues(type, prev, 105);
  for (const [key, value] of Object.entries(expected[type])) near(values[key as keyof typeof values], value);
  eq(Object.keys(values).sort(), pivotLevelNames(type).sort());
}
near(pivotValues('dm', { ...prev, o: 100 }, 105).P, 100);
near(pivotValues('dm', { ...prev, o: 105 }, 105).P, 97.5);
eq(pivotValues('camarilla', { ...prev, l: 0 }, 100).R5, undefined);
eq(pivotValues('classic', { ...prev, h: NaN }, 100), {});
for (const type of PIVOT_TYPES) assert.ok(Object.values(pivotValues(type, bar(0, -10, -5, -20, -8), -7)).every(Number.isFinite));
eq([60_000, 900_000, 900_001, 4 * H, D].map(ms => pivotPeriod('auto', ms)), ['day', 'day', 'week', 'week', 'month']);
eq(pivotBounds(date(2026, 11, 4, 5, 42), '4h'), [date(2026, 11, 4, 4), date(2026, 11, 4, 8)]);
eq(pivotBounds(date(2026, 11, 4, 5, 42), '4h', 3 * H), [date(2026, 11, 4, 5), date(2026, 11, 4, 9)]);
eq(pivotBounds(date(2027, 0, 3), 'week'), [date(2026, 11, 28), date(2027, 0, 4)]);
eq(pivotBounds(date(2024, 1, 29), 'month'), [date(2024, 1, 1), date(2024, 2, 1)]);
eq(pivotBounds(date(2026, 11, 31), 'quarter'), [date(2026, 9, 1), date(2027, 0, 1)]);
eq(pivotBounds(date(2026, 11, 31), '3y'), [date(2025, 0, 1), date(2028, 0, 1)]);
const daily = Array.from({ length: 1000 }, (_, i) => bar(date(2024, 0, 1) + i * D));
for (const type of PIVOT_TYPES) {
  const sets = pivotSets(daily, 'day', type, 500, daily.at(-1)!.t, 0, true);
  assert.ok(sets.length * pivotLevelNames(type).length <= 500); checks++;
  eq(sets.at(-1)!.start, daily.at(-1)!.t);
}
// No future H/L/C leak, including Woodie's current open; history includes current + 14 previous sets.
const sample = [bar(date(2026, 11, 1)), bar(date(2026, 11, 2), 105, 120, 80, 90), bar(date(2026, 11, 3), 90, 500, 1, 400)];
for (const type of PIVOT_TYPES) {
  const before = pivotSets(sample, 'day', type, 15, sample[1].t, 0, true);
  const after = pivotSets([sample[0], { ...sample[1], h: 9999, l: -9999, c: 8888 }, sample[2]], 'day', type, 15, sample[1].t, 0, true);
  eq(before, after);
}
eq(pivotSets(daily, 'day', 'traditional', 15, daily.at(-1)!.t, 0, true).length, 15);
eq(pivotSets([bar(D + H), bar(2 * D)], 'day', 'traditional', 15, 2 * D).length, 0); // cut first day
eq(pivotSets([bar(D + H), bar(2 * D), bar(3 * D)], 'day', 'traditional', 15, 3 * D).length, 1);
const monthly = Array.from({ length: 18 }, (_, i) => bar(date(2025, i, 1), 100 + i, 115 + i, 90 + i, 105 + i));
const quarter = pivotSets(monthly, 'quarter', 'classic', 15, date(2026, 5, 1));
eq(quarter.length, 5); near(quarter.at(-1)!.values.P, (129 + 102 + 119) / 3);
const legacy = sanitizeParams(PIVOTS_DEF, { pivotPeriod: 'week', colorRes: '#123456', colorSup: '#abcdef' });
eq(legacy.pivotPeriod, 'week'); eq(legacy.pivotType, 'traditional'); eq(legacy.pivotColorR5, '#123456'); eq(legacy.pivotColorS1, '#abcdef');
eq(pivotSets(daily, 'day', 'traditional', 500, daily.at(-1)!.t, 0, true, 1).length, 500);
eq(PIVOT_LEVELS.slice(0, 7), ['R3', 'R2', 'R1', 'P', 'S1', 'S2', 'S3']);
const feb = [bar(date(2026, 0, 1)), bar(date(2026, 1, 1))];
eq(PIVOTS_DEF.compute(feb, { ...defaultParams(PIVOTS_DEF), pivotPeriod: 'auto' }, { flow: null, intervalMs: 30 * D }).error, undefined);
eq(PIVOTS_DEF.compute(feb, { ...defaultParams(PIVOTS_DEF), pivotPeriod: '1h' }, { flow: null, intervalMs: D }).error, 'ind.pivot.smallerTf');
eq(selectedPivotPeriods({ pivotPeriod: 'week' }), ['week']);
eq(selectedPivotPeriods({ pivotPeriod: 'week', pivotPeriods: 'day,day,bogus,1h' }), ['1h', 'day']);
const hourly = Array.from({ length: 2400 }, (_, i) => bar(date(2026, 8, 1) + i * H, 95 + i / 100, 110 + i / 100, 90 + i / 100, 100 + i / 100));
const multiParams = { ...defaultParams(PIVOTS_DEF), pivotDailyBased: false, pivotPeriods: '1h,day,week,month' };
const multi = PIVOTS_DEF.compute(hourly, multiParams, { flow: null, intervalMs: H });
const multiSets = multi.extra as PivotSet[];
eq([...new Set(multiSets.map(set => set.period))], ['1h', 'day', 'week', 'month']);
assert.ok(multiSets.length * 11 <= 500); checks++;
for (const period of ['1h', 'day', 'week', 'month']) {
  const single = PIVOTS_DEF.compute(hourly, { ...multiParams, pivotPeriods: '', pivotPeriod: period }, { flow: null, intervalMs: H });
  eq(multiSets.filter(set => set.period === period).at(-1)!.values, (single.extra as PivotSet[]).at(-1)!.values);
}
const flags = PIVOTS_DEF.axisFlags!(multi, multiParams);
eq(flags.length, 44); assert.ok(flags.some(flag => flag.caption === 'P · W') && flags.some(flag => flag.caption === 'P · D')); checks++;
const dedup = PIVOTS_DEF.compute(hourly, { ...multiParams, pivotPeriods: 'auto,week' }, { flow: null, intervalMs: H });
eq([...new Set((dedup.extra as PivotSet[]).map(set => set.period))], ['week']);
const partial = PIVOTS_DEF.compute(hourly, { ...multiParams, pivotPeriods: '1h,week' }, { flow: null, intervalMs: D });
eq([...new Set((partial.extra as PivotSet[]).map(set => set.period))], ['week']); eq(partial.error, 'ind.pivot.partialHistory');

const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };
async function main() {
  // Every selected period must share one H1/D/W/M request per base, without cache eviction loops.
  let groupedUrls: string[] = [];
  const grouped = new PivotDataStore(() => {}, () => 0, (async (url: string) => { groupedUrls.push(url); return Response.json({ candles: hourly }); }) as typeof fetch);
  grouped.configure({ source: 'bybit', ticker: 'BTCUSDT', adjusted: false });
  const allParams = { ...defaultParams(PIVOTS_DEF), pivotPeriods: PIVOT_PERIODS.join(',') };
  PIVOTS_DEF.compute(hourly, allParams, { flow: null, intervalMs: H, pivotData: grouped });
  eq(groupedUrls.length, 4); eq(groupedUrls.map(url => new URL(url, 'http://test').searchParams.get('interval')).sort(), ['60', 'D', 'M', 'W']);
  await settle(); groupedUrls = [];
  for (let i = 0; i < 8; i++) PIVOTS_DEF.compute(hourly, allParams, { flow: null, intervalMs: H, pivotData: grouped });
  eq(groupedUrls.length, 0);
  PIVOTS_DEF.compute(hourly, { ...allParams, pivotBack: 1 }, { flow: null, intervalMs: H, pivotData: grouped });
  eq(groupedUrls.length, 0); // a smaller history budget reuses the already loaded native pages
  const advanced = [...hourly, { ...hourly.at(-1)!, t: hourly.at(-1)!.t + 32 * D }];
  PIVOTS_DEF.compute(advanced, allParams, { flow: null, intervalMs: H, pivotData: grouped });
  eq(groupedUrls.length, 4); grouped.destroy(); // monthly refresh must not wait for a 10-year rollover
  const partialFeed = { shift: 0, read: (period: string) => period === '1h' ? { bars: [], pending: true } : period === 'week' ? { bars: [], pending: false, error: 'ind.pivot.feedError' } : { bars: period === 'month' ? monthly : sample, pending: false } } as unknown as PivotDataStore;
  const partialResult = PIVOTS_DEF.compute(sample, { ...multiParams, pivotDailyBased: true }, { flow: null, intervalMs: H, pivotData: partialFeed });
  eq([...new Set((partialResult.extra as PivotSet[]).map(set => set.period))], ['day', 'month']); eq(partialResult.pending, true); eq(partialResult.error, 'ind.pivot.partialHistory');
  // Explicit request contracts: names such as "day" / "month" must not be parsed as numeric year/hour suffixes.
  for (const [period, interval, limit] of [
    ['1h', '60', 18], ['2h', '60', 36], ['3h', '60', 54], ['4h', '60', 72], ['6h', '60', 108], ['8h', '60', 144], ['12h', '60', 216],
    ['day', 'D', 18], ['week', 'W', 18], ['month', 'M', 18], ['quarter', 'M', 54], ['year', 'M', 216], ['2y', 'M', 432], ['3y', 'M', 648], ['5y', 'M', 1080], ['10y', 'M', 2160],
  ] as const) {
    let url = '';
    const feed = new PivotDataStore(() => {}, () => 0, (async (input: string) => { url = input; return Response.json({ candles: [] }); }) as typeof fetch);
    feed.configure({ source: 'bybit', ticker: 'BTCUSDT', adjusted: false }); feed.read(period, 15, sample[1].t);
    const qs = new URL(url, 'http://test').searchParams;
    eq(qs.get('interval'), interval); eq(qs.get('limit'), String(limit)); feed.destroy();
  }
  let redraw = 0, requests: string[] = [], resolvers: ((r: Response) => void)[] = [], signals: AbortSignal[] = [];
  const store = new PivotDataStore(() => redraw++, () => 0, ((url: string, options: RequestInit) => {
    requests.push(url); signals.push(options.signal as AbortSignal); return new Promise<Response>(resolve => resolvers.push(resolve));
  }) as typeof fetch);
  eq(store.read('day', 1, sample[1].t + H).pending, false); eq(requests.length, 0);
  store.configure({ source: 'bybit', ticker: 'BTCUSDT', adjusted: false });
  const state = store.read('day', 1, sample[1].t + H);
  eq(new URL(requests[0], 'http://test').searchParams.get('limit'), '4');
  eq(state.pending, true); eq(store.read('day', 1, sample[1].t + H), state); eq(requests.length, 1);
  const feedRows = [...Array.from({ length: 4 }, (_, i) => bar(sample[1].t - (3 - i) * D))];
  resolvers.shift()!(Response.json({ candles: feedRows })); await settle();
  eq(redraw, 1); eq(state.pending, false); eq(store.read('day', 1, sample[1].t + 2 * H), state); eq(requests.length, 1);
  // The series must recompute on a feed version change, even with an unchanged candle array.
  const params = { ...defaultParams(PIVOTS_DEF), pivotPeriod: 'day', pivotBack: 1 };
  const cs = [bar(sample[1].t + H)];
  const series = new IndicatorSeries('piv', PIVOTS_DEF, params, { getCandles: () => cs, getPrecision: () => 2, getIntervalMs: () => 60_000, getPivotData: () => store });
  eq(series.ensure(cs), true); near(series.getRaw()!.levels!.find(x => x.name === 'P')!.value, 100);
  const fourHour = PIVOTS_DEF.compute(cs, params, { flow: null, intervalMs: 4 * H, pivotData: store });
  eq(fourHour.levels, series.getRaw()!.levels);
  eq(series.ensure(cs), false); store.version++; eq(series.ensure(cs), true);
  // Symbol switch aborts inflight work; even a fetch implementation ignoring abort cannot publish stale data.
  store.read('week', 1, sample[1].t + H); eq(requests.length, 2);
  store.configure({ source: 'moex', ticker: 'NG1!', adjusted: true }); eq(signals[1].aborted, true);
  resolvers.shift()!(Response.json({ candles: feedRows })); await settle(); eq(redraw, 1);
  const next = store.read('day', 1, sample[1].t + H);
  assert.ok(requests.at(-1)!.includes('backadjust=1')); checks++;
  resolvers.shift()!(Response.json({ error: 'network' }, { status: 502 })); await settle(); eq(next.pending, false); eq(next.error, 'ind.pivot.feedError');
  store.read('day', 1, sample[1].t + H); eq(requests.length, 3); // bounded retry, no hot loop
  store.destroy(); eq(store.read('day', 1, sample[1].t + H).pending, false);
  // Exchange clock normalization, paging, malformed OHLC and quarterly aggregation on a one-minute chart.
  let pages = 0;
  const paged = new PivotDataStore(() => {}, () => 3 * H, (async (url: string) => {
    const qs = new URL(url, 'http://test').searchParams; pages++;
    const to = Number(qs.get('to')), n = Math.min(6, Number(qs.get('limit')));
    const rows = monthly.filter(c => c.t <= to).slice(-n).map(c => ({ ...c, t: c.t - 3 * H }));
    return Response.json({ candles: [...rows, { t: 0, o: null, h: 1, l: 0, c: null }], serverTzOffsetMin: 360 });
  }) as typeof fetch);
  paged.configure({ source: 'moex', ticker: 'SBER', adjusted: false });
  const pagedState = paged.read('quarter', 2, date(2026, 5, 1)); await settle();
  eq(pagedState.pending, false); assert.ok(pages > 1 && pages <= 6); checks++;
  assert.ok(pagedState.bars.every(c => c.o !== 0 && c.t >= monthly[0].t)); checks++;
  paged.destroy();
  // Canvas painter: bounded horizontal segments, no diagonal joins, labels/prices independent.
  const p = { ...defaultParams(PIVOTS_DEF), pivotDailyBased: false, pivotPeriod: 'day' };
  const result = PIVOTS_DEF.compute(sample, p, { flow: null, intervalMs: H });
  const strokes: number[][] = [], texts: string[] = []; let last: number[] = [];
  const ctx = new Proxy({ moveTo: (x: number, y: number) => { last = [x, y]; }, lineTo: (x: number, y: number) => strokes.push([...last, x, y]), fillText: (text: string) => texts.push(text), measureText: (s: string) => ({ width: s.length * 5 }) }, { get: (o, k) => Reflect.get(o, k) ?? (() => {}), set: (o, k, v) => Reflect.set(o, k, v) });
  const sc = { ctx, candles: sample, x: (i: number) => 100 + 150 * i, y: (v: number) => 500 - v, paneWidth: 600, paneHeight: 1000, options: { intervalMs: D, locale: 'en-US', maxLineWidth: 0 } } as unknown as SeriesContext;
  PIVOTS_DEF.drawExtra!(sc, p, result); eq(strokes.length, 22); assert.ok(strokes.every(([x, y, x2, y2]) => y === y2 && x >= 0 && x2 <= 600)); checks++;
  assert.ok(texts.some(s => s.startsWith('P '))); checks++;
  texts.length = 0; PIVOTS_DEF.drawExtra!(sc, { ...p, pivotShowLabels: false }, result); assert.ok(texts.length && texts.every(s => !/[PRS]/.test(s))); checks++;
  texts.length = 0; PIVOTS_DEF.drawExtra!(sc, { ...p, pivotShowPrices: false }, result); assert.ok(texts.includes('P') && texts.every(s => /^[PRS][1-5]?$/.test(s))); checks++;
  texts.length = 0; PIVOTS_DEF.drawExtra!(sc, { ...p, pivotShowLabels: false, pivotShowPrices: false }, result); eq(texts, []);
  console.log(`PASS Pivot Points: ${checks} formula, calendar, history, migration, feed-lifecycle and Canvas assertions`);
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
