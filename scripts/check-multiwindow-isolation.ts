import assert from "node:assert/strict";
import { IndicatorsController } from "../src/lib/chart/indicators/controller";
import { DrawingsController } from "../src/lib/chart/drawings/controller";

const chart = new IndicatorsController();
chart.arrangeWindows("4", "moex", "PLD1!");
const ids = chart.getWorkspace().wins.filter(w => w.kind === "chart" && w.id !== "main").map(w => w.id);
chart.setChartSymbol(ids[0], "bybit", "AVAXUSDT");
chart.setChartSymbol(ids[1], "moex", "GAZP");
chart.setChartSymbol(ids[2], "yahoo", "ES=F");
chart.setFocusChart(ids[0]);
const otherInd = chart.addWindow("ind");
const ws = chart.getWorkspace();
chart.restore(JSON.stringify([
  { id: "rsi", params: { length: 14 }, visible: true },
  { id: "macd", params: {}, visible: true, w: otherInd },
  { ws },
]));
assert.equal(chart.list().length, 2);
const template = chart.serializeTemplate();
assert.deepEqual(JSON.parse(template).map((r: { id: string }) => r.id), ["rsi"], "A template excludes indicators linked to sibling charts");
assert.ok(!template.includes('"ws"') && !template.includes('"w"'), "No workspace/window ids in reusable indicator set");
const before = JSON.stringify(chart.getWorkspace());
chart.restoreTemplate(JSON.stringify([{ id: "ema", params: { length: 20 }, visible: true }]));
assert.equal(JSON.stringify(chart.getWorkspace()), before, "Applying a preset must preserve all four tickers and their window geometry");
assert.deepEqual(chart.list().map(i => i.id), ["ema", "macd"], "Other chart's linked indicators survive");
assert.equal(chart.focusedChart(), ids[0], "A template never steals chart focus");
const fresh = new IndicatorsController();
fresh.restoreTemplate(JSON.stringify([{ id: "rsi" }, { id: "macd", w: otherInd }, { ws }]));
assert.equal(fresh.getWorkspace().wins.length, 1, "Old templates cannot import sibling chart windows");
assert.deepEqual(fresh.list().map(i => i.id), ["rsi"], "Old template's sibling indicators are excluded");
assert.ok(!fresh.serialize().includes('"w"'));
chart.restoreTemplate("[]");
assert.equal(JSON.stringify(chart.getWorkspace()), before, "Clean preset keeps workspace");
assert.deepEqual(chart.list().map(i => i.id), ["macd"]);
console.log("Templates: four symbols/geometry/focus preserved; sibling indicators retained; legacy template workspace ignored.");

const documentEvents = new EventTarget();
Object.assign(globalThis, { HTMLElement: class {}, document: Object.assign(documentEvents, { activeElement: null }) });
let active = 1;
const base: Record<string, unknown> = {
  opts: { locale: "en", fontFamily: "sans-serif" },
  getPaneRect: () => ({ top: 0, left: 0, width: 800, height: 600 }),
  getPrecision: () => 2, getTheme: () => ({}), getIntervalMs: () => 60000,
  getIndexForTime: (t: number) => Math.round(t / 60000),
};
const engine = new Proxy(base, { get: (t, k) => k in t ? t[k as string] : () => undefined }) as never;
const drawings = [0, 1, 2, 3].map(i => {
  const c = new DrawingsController(() => active === i); c.attach(engine); return c;
});
for (const c of drawings) c.addDrawing("trend", [{ t: 60000, p: 100 }, { t: 120000, p: 120 }]);
const key = (key: string, code: string, ctrlKey = false) => {
  const e = Object.assign(new Event("keydown", { cancelable: true }), { key, code, ctrlKey });
  documentEvents.dispatchEvent(e);
};
key("z", "KeyZ", true);
assert.deepEqual(drawings.map(c => JSON.parse(c.serialize()).drawings.length), [1, 0, 1, 1], "Undo goes only to the active chart, even though all charts have a document listener");
active = 3;
key("Delete", "Delete");
assert.deepEqual(drawings.map(c => JSON.parse(c.serialize()).drawings.length), [1, 0, 1, 0], "Delete affects only the active chart");
for (const c of drawings) c.detach();
console.log("Drawings: keyboard Undo/Delete isolated to the active chart; other charts untouched.");
