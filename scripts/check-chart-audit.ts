/** Regressions from Vladimir's audit: persisted settings, visual semantics, ordering and magnet geometry. */
import assert from "node:assert/strict";
import { ChartEngine } from "../src/lib/chart/engine";
import { IndicatorsController } from "../src/lib/chart/indicators/controller";
import { DrawingsController } from "../src/lib/chart/drawings/controller";
import { IndicatorSeries } from "../src/lib/chart/indicators/series";
import { getIndicatorDef, defaultParams, sanitizeParams } from "../src/lib/chart/indicators/registry";
import { applyStyle, sanitizeStyle } from "../src/lib/chart/indicators/style";
import { normalizeSettings, settingsToEngine } from "../src/lib/chart/settings";
import type { Candle } from "../src/lib/chart/types";

const candles: Candle[] = Array.from({ length: 320 }, (_, i) => {
  const c = 100 + Math.sin(i / 8) * 12 + i / 30;
  return { t: 1_700_000_000_000 + i * 900_000, o: c - 1, h: c + 2, l: c - 2, c, v: 1000 + i };
});
const rsi = getIndicatorDef("rsi")!;
const p = sanitizeParams(rsi, { customLevels: "20, 80; 45 80 -1 110 junk", rsiZones: true });
const result = rsi.compute(candles, p);
assert.deepEqual(result.levels!.map(l => l.value), [70, 30, 50, 20, 80, 45]);
assert.equal(result.bands!.length, 3);
const styled = applyStyle(result, { levels: { "0": { value: 75 }, "1": { value: 25 }, "3": { value: 22, color: "#123456" } }, band: { color: "#ffffff", visible: false } });
assert.equal(styled.levels![3].color, "#123456");
assert.equal(styled.levels![3].value, 22);
assert.equal(styled.bands![1].lo, 75);
assert.equal(styled.bands![2].hi, 25);
assert.equal(styled.bands![1].hidden, undefined, "central band switch must not erase extreme zones");
assert.equal(rsi.compute(candles, sanitizeParams(rsi, { rsiZones: false })).bands!.length, 1);
console.log("PASS RSI: custom levels/colors, shaded extremes follow edited thresholds, switches independent");

const macd = getIndicatorDef("macd")!;
const mp = defaultParams(macd);
const hist = macd.compute(candles, mp).plots[0];
const colors = new Set(hist.colors!.filter((_, i) => Number.isFinite(hist.data[i])));
assert.equal(colors.size, 4);
for (let i = 1; i < hist.data.length; i++) {
  if (!Number.isFinite(hist.data[i - 1])) continue;
  const key = hist.data[i] >= 0 ? (hist.data[i] >= hist.data[i - 1] ? "colorUp" : "colorUpFalling") : (hist.data[i] >= hist.data[i - 1] ? "colorDownRising" : "colorDown");
  assert.equal(hist.colors![i], mp[key]);
}
console.log("PASS MACD: four histogram colors reflect sign and change independently");

const host = { getCandles: () => candles, getPrecision: () => 2 };
const series = new IndicatorSeries("rsi-test", rsi, defaultParams(rsi), host);
const before = series.axisLabels(candles, 319);
assert.ok(before.length && before[0].caption);
series.setStyle(sanitizeStyle({ lineCaptions: false }));
const after = series.axisLabels(candles, 319);
assert.deepEqual(after.map(l => [l.price, l.text, l.color]), before.map(l => [l.price, l.text, l.color]));
assert.ok(after.every(l => !l.caption));
assert.equal(settingsToEngine(normalizeSettings({ showBrand: false }), false).showBrand, false);
assert.equal(normalizeSettings({}).showBrand, true);
console.log("PASS captions: numeric flags retained; brand visibility defaults and round trip preserved");

const a = { id: "a" }, b = { id: "b" }, compare = { id: "compare" };
const main = { id: "main", series: [a, compare, b], manual: true, ratio: 1 };
const p1 = { id: "rsi", series: [], manual: true, ratio: 0.12 };
const unknown = { id: "foreign", series: [], ratio: 0.1 };
const p2 = { id: "macd", series: [], manual: false, ratio: 0.22 };
const engine = { panes: [main, p1, unknown, p2], invalidate() {} };
ChartEngine.prototype.setContentOrder.call(engine as unknown as ChartEngine, ["b", "a"], ["macd", "rsi"]);
assert.deepEqual(main.series, [b, compare, a]);
assert.deepEqual(engine.panes, [main, p2, unknown, p1]);
assert.equal(engine.panes[3], p1);
assert.equal(p1.ratio, 0.12);
assert.equal(p1.manual, true);
const ctl = new IndicatorsController();
const r = ctl.add("rsi", { length: 21 }), m = ctl.add("macd");
ctl.reorder(m, 0);
assert.deepEqual(ctl.list().map(i => i.uid), [m, r]);
const restored = new IndicatorsController(); restored.restore(ctl.serialize());
assert.deepEqual(restored.list().map(i => i.id), ["macd", "rsi"]);
assert.equal(restored.list()[1].params.length, 21);
console.log("PASS indicator ordering: series/panes reorder without losing scales, ratios, foreign content or saved parameters");

// Exercise the real placement method with an engine coordinate fixture; no DOM and no fake snapping implementation.
const draw = new DrawingsController();
const test = draw as unknown as { engine: unknown; magnetPoint: (x: number, y: number, pane?: string) => { t: number; p: number } };
test.engine = { requestOverlayRedraw() {}, getCandles: () => [{ t: 1234, o: 100, h: 120, l: 80, c: 110 }], xToIndex: () => 0, xToTime: (x: number) => x * 100, priceToY: (_: string, v: number) => v, yToPrice: (_: string, y: number) => y };
draw.setMagnet("weak");
assert.deepEqual(test.magnetPoint(4, 125), { t: 1234, p: 120 });
assert.deepEqual(test.magnetPoint(4, 145), { t: 400, p: 145 });
draw.setMagnet("strong");
assert.deepEqual(test.magnetPoint(4, 145), { t: 1234, p: 120 });
assert.deepEqual(test.magnetPoint(4, 145, "oscillator"), { t: 400, p: 145 });
draw.setMagnet("off");
assert.deepEqual(test.magnetPoint(4, 125), { t: 400, p: 125 });
console.log("PASS magnet: weak snaps within tolerance, strong outside, off and non-price panes remain unsnapped");
