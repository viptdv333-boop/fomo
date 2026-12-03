import assert from "node:assert/strict";
import { appViewportBounds } from "../src/lib/app-viewport";

assert.deepEqual(appViewportBounds(844), { height: 844, bottom: 0 });
assert.deepEqual(appViewportBounds(844, { height: 844, offsetTop: 0, scale: 1 }), { height: 844, bottom: 0 });
assert.deepEqual(appViewportBounds(844, { height: 730, offsetTop: 0, scale: 1 }), { height: 730, bottom: 114 }, "Safari chrome reduces the visible area");
assert.deepEqual(appViewportBounds(844, { height: 420, offsetTop: 45, scale: 1 }), { height: 465, bottom: 379 }, "A panned keyboard viewport keeps the composer at its visible bottom");
assert.deepEqual(appViewportBounds(844, { height: 422, offsetTop: 0, scale: 2 }), { height: 844, bottom: 0 }, "Pinching must not relayout the app");
assert.deepEqual(appViewportBounds(390, { height: 390, offsetTop: 0, scale: 1 }), { height: 390, bottom: 0 }, "Landscape resize");
assert.deepEqual(appViewportBounds(844, { height: 900, offsetTop: 0, scale: 1 }), { height: 844, bottom: 0 });
assert.deepEqual(appViewportBounds(844, { height: NaN, offsetTop: 0, scale: 1 }), { height: 844, bottom: 0 });
console.log("App viewport: Safari bars, keyboard pan, pinch, rotation and invalid metrics PASS");
