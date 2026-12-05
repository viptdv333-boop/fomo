import assert from 'node:assert/strict';
import { getIndicatorDef, defaultParams, type IndicatorDef } from '../src/lib/chart/indicators/registry';
import { IndicatorSeries } from '../src/lib/chart/indicators/series';
import { applyStyle, sanitizeStyle } from '../src/lib/chart/indicators/style';
import { paintReferenceMarker } from '../src/lib/chart/indicators/reference-markers';
import { SELECTED_REFERENCE } from '../src/lib/chart/indicators/selected-reference';
import dict from '../src/lib/i18n/dict/chartind';
import type { Candle, SeriesContext } from '../src/lib/chart/types';
import type { IndicatorStyle } from '../src/lib/chart/contracts';

const candles: Candle[] = Array.from({ length: 200 }, (_, i) => ({ t: i * 3600_000, o: 100 + Math.sin(i / 4), h: 102 + Math.sin(i / 4), l: 98 + Math.sin(i / 4), c: 101 + Math.sin(i / 4), v: 1000 + i }));
let interval = 3600_000;
const make = (id: string, style?: IndicatorStyle) => { const def = getIndicatorDef(id)!; return new IndicatorSeries(id, def, defaultParams(def), { getCandles: () => candles, getPrecision: () => 2, getIntervalMs: () => interval }, style); };
for (const [id, ref] of Object.entries(SELECTED_REFERENCE)) {
  const def = getIndicatorDef(id)!;
  assert.equal(def.reference, ref);
  for (const key of ref.inputs) assert.ok(def.params.some(p => p.key === key));
}
for (const locale of ['ru', 'en', 'cn'] as const) for (const key of Object.keys(dict.en).filter(k => k.startsWith('ind.ref.'))) assert.ok(dict[locale][key], `${locale}: ${key}`);
const s = make('smi', { precision: 4 }); s.ensure(candles);
assert.match(s.legendParts(candles, 199).items[0].text, /[.,]\d{4}$/);
assert.match(s.formatAxis(1.123456, 'en-US')!, /^1\.1235$/);
s.setStyle({ statusValues: false, inputsInStatus: false, scaleLabels: false });
assert.equal(s.legendParts(candles, 199).items.length, 0);
assert.equal(s.title(), SELECTED_REFERENCE.smi.shortTitle);
assert.deepEqual(s.axisLabels(candles, 199), []);
s.setStyle({ tfRanges: { hours: { min: 2, max: 4 } } }); assert.equal(s.isShown(), false);
interval = 4 * 3600_000; assert.equal(s.isShown(), true);
s.setStyle({ tf: { hours: false } }); assert.equal(s.isShown(), false);
interval = 3600_000;
assert.match(make('tsi').formatAxis(.123456, 'en-US')!, /^0\.1235$/);
assert.match(make('bb_percent').formatAxis(.123456, 'en-US')!, /^0\.12$/);
const clean = sanitizeStyle({ precision: 4, statusValues: false, inputsInStatus: false, tfRanges: { hours: { min: 2, max: 8 }, months: { min: 10, max: 1 } }, markers: { X: { shape: 'diamond', size: 5, location: 'bottom', visible: false } }, fills: { '0': { color2: '#ff0000' } }, plots: { SMI: { type: 'stepdiamonds' } } });
assert.equal(clean?.tfRanges?.months, undefined); assert.equal(clean?.markers?.X.shape, 'diamond'); assert.equal(clean?.plots?.SMI.type, 'stepdiamonds');
assert.deepEqual(sanitizeStyle(JSON.parse(JSON.stringify(clean))), clean);
const raw = getIndicatorDef('smi')!.compute(candles, { ...defaultParams(getIndicatorDef('smi')!), smiGradient: false });
const styled = applyStyle(raw, { fills: { '0': { visible: true, color: '#123456', color2: '#654321' } }, levels: { '0': { value: 60 } } });
assert.equal(styled.fills![0].hidden, false); assert.equal(styled.fills![0].gradient!.color2, '#654321'); assert.equal(styled.bands![0].hi, 60);
const bb = getIndicatorDef('bb_percent')!, bbRaw = bb.compute(candles, defaultParams(bb));
const bbStyle = applyStyle(bbRaw, { levels: { '0': { value: 1.5 }, '2': { value: -.5 } } });
assert.equal(bbStyle.fills![0].b[100], 1.5); assert.equal(bbStyle.fills![1].a[100], -.5);
const keyLevels = { plots: [], levels: [{ styleKey: 'w_POC', value: 10, color: '#111111' }, { styleKey: 'd_POC', value: 9, color: '#222222' }] };
assert.deepEqual(applyStyle(keyLevels, { levels: { d_POC: { color: '#ff0000' } } }).levels!.map(l => l.color), ['#111111', '#ff0000']);

// Exercise the actual Canvas series, recording gradient stops, lines and marker geometry.
const gradients: Array<{ from: number; to: number; stops: unknown[][] }> = [], segments: number[][] = [], arcs: number[][] = [];
let previous: number[] = [], fills = 0;
const ctx = new Proxy({
  createLinearGradient: (_x: number, from: number, _x2: number, to: number) => { const g = { from, to, stops: [] as unknown[][] }; gradients.push(g); return { addColorStop: (...args: unknown[]) => g.stops.push(args) }; },
  moveTo: (x: number, y: number) => { previous = [x, y]; }, lineTo: (x: number, y: number) => { segments.push([...previous, x, y]); previous = [x, y]; },
  fill: () => { fills++; }, arc: (...args: number[]) => arcs.push(args), measureText: (s: string) => ({ width: s.length * 5 }),
}, { get: (o, k) => Reflect.get(o, k) ?? (() => {}), set: (o, k, v) => Reflect.set(o, k, v) });
(globalThis as any).CanvasRenderingContext2D = class {};
(globalThis as any).Path2D = class { moveTo() {} lineTo() {} closePath() {} };
const sc = { ctx, candles, from: 0, to: 199, x: (i: number) => i * 5, y: (v: number) => 150 - v, barSpacing: 5, paneWidth: 1000, paneHeight: 300, options: { maxLineWidth: 0, showVolume: false, locale: 'en-US' }, theme: { textMuted: '#777777' }, dpr: 1 } as unknown as SeriesContext;
const series = make('smi', { fills: { '0': { color2: '#654321' } } }); series.draw(sc);
assert.equal(gradients.length, 2); assert.deepEqual(gradients[0].stops[1], [1, '#654321']); assert.equal(gradients[0].from, 30); assert.equal(gradients[0].to, 110);
const before = arcs.length; paintReferenceMarker(sc, 10, { shape: 'circle', location: 'bottom', size: 5 }); assert.equal(arcs.length, before + 1); assert.equal(arcs.at(-1)![1], 288);
paintReferenceMarker(sc, 10, { visible: false, shape: 'circle' }); assert.equal(arcs.length, before + 1);
const moonDef = getIndicatorDef('moon_phases')!, moonRaw = moonDef.compute(candles, defaultParams(moonDef), { flow: null, intervalMs: 3600_000 });
const moonStyled = applyStyle(moonRaw, { markers: { 'New Moon': { visible: false } }, fills: { '0': { visible: false }, '1': { visible: false } } });
assert.equal(moonStyled.markerStyles!['New Moon'].visible, false); assert.equal(moonStyled.fills![1].hidden, true);
// A line with HTF gaps joins source samples. A line-with-breaks must not join them.
const def: IndicatorDef = { ...getIndicatorDef('tema')!, id: 'gap-test', compute: () => ({ plots: [{ key: 'X', kind: 'line', color: '#000000', connect: true, data: [1, NaN, 3] }] }) };
const gap = new IndicatorSeries('gap', def, defaultParams(def), { getCandles: () => candles, getPrecision: () => 2 });
assert.equal(gap.axisLabels(candles, 1)[0].price, 1);
segments.length = 0; gap.draw(sc); assert.ok(segments.some(([x, _y, x2]) => x === 0 && x2 === 10));
gap.setStyle({ plots: { X: { type: 'linebreak' } } }); segments.length = 0; gap.draw(sc); assert.equal(segments.length, 0);
for (const type of ['cross', 'stepdiamonds', 'areabreak'] as const) { gap.setStyle({ plots: { X: { type } } }); assert.doesNotThrow(() => gap.draw(sc)); }
assert.ok(fills > 0);
console.log('PASS selected appearance: source input metadata, translations, precision/status/visibility, persisted styles, stable level keys, two real Canvas gradients, marker location/visibility, connected/broken HTF plots and added plot shapes');
