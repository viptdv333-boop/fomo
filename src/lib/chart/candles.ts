import type { Candle } from "./types";

/* Candles reach the chart from outside: the klines API (MOEX ISS / Bybit / Yahoo / InstaForex), live quotes, the replay.
   Whatever comes in must be drawable, because the engine draws a body from `o` to `c` and a wick from `l` to `h`:
   a bar with `o = null` is `o = 0` for the canvas, i.e. a solid body from the close down to the bottom of the pane,
   while the auto-scale (which only looks at `l` and `h`) does not move at all. The same happens for `o = 0`. */

type Num = number;

const isNum = (x: unknown): x is Num => typeof x === "number" && Number.isFinite(x);
/** Already a drawable bar: finite time and prices, `l <= min(o, c)` and `h >= max(o, c)`, a sane volume. */
export function isDrawable(c: Candle): boolean {
  return drawable(c, false);
}

// Adjusted futures can legitimately cross zero; raw-feed validation retains its existing rules.
function drawable(c: Candle, allowZero: boolean): boolean {
  const isPrice = allowZero ? isNum : (x: unknown): x is Num => isNum(x) && x !== 0;
  return (
    isNum(c.t) &&
    isPrice(c.o) &&
    isPrice(c.h) &&
    isPrice(c.l) &&
    isPrice(c.c) &&
    c.l <= c.o &&
    c.l <= c.c &&
    c.h >= c.o &&
    c.h >= c.c &&
    isNum(c.v) &&
    c.v >= 0
  );
}

/**
 * One bar from outside -> a drawable bar, or null when it cannot be repaired (no time or no close).
 * A missing / zero open becomes the previous close (the bar opens where the last one ended), a missing high / low becomes the
 * extreme of open and close, and the high / low are stretched over open and close (the exchange feed delivers a forming bar
 * field by field, so its close can sit a tick outside the high / low for a moment).
 */
export function cleanCandle(raw: { t?: unknown; o?: unknown; h?: unknown; l?: unknown; c?: unknown; v?: unknown; k?: unknown }, prevClose?: number, allowZero = false): Candle | null {
  const isPrice = allowZero ? isNum : (x: unknown): x is Num => isNum(x) && x !== 0;
  if (!isNum(raw.t) || !isPrice(raw.c)) return null;
  const c = raw.c;
  const o = isPrice(raw.o) ? raw.o : isPrice(prevClose) ? prevClose : c;
  const h = Math.max(isPrice(raw.h) ? raw.h : o, o, c);
  const l = Math.min(isPrice(raw.l) ? raw.l : o, o, c);
  const out: Candle = { t: raw.t, o, h, l, c, v: isNum(raw.v) && raw.v > 0 ? raw.v : 0 };
  if (isNum(raw.k)) out.k = raw.k;
  return out;
}

/** A whole series (ascending): the same array when every bar is already drawable, else a repaired copy without the hopeless bars. */
export function cleanCandles(list: Candle[], allowZero = false): Candle[] {
  let all = true;
  for (let i = 0; i < list.length; i++) {
    if (!drawable(list[i], allowZero)) {
      all = false;
      break;
    }
  }
  if (all) return list;
  const out: Candle[] = [];
  let prev: number | undefined;
  for (const raw of list) {
    const c = cleanCandle(raw, prev, allowZero);
    if (!c) continue;
    out.push(c);
    prev = c.c;
  }
  return out;
}

export type MergeResult = "none" | "last" | "append" | "older";

/** How many bars back a refreshed bar may still replace its old version (a bar finished a moment ago gets its final numbers). */
export const MERGE_LOOKBACK = 12;

/**
 * Puts a bar into the ascending series in place: the newest bar is replaced, a newer one is appended, and an older one replaces
 * the bar with the same time among the last MERGE_LOOKBACK bars. A real missing bar between those rows is inserted too:
 * the stream can open the current bar before HTTP returns the previous one. Older history stays untouched.
 */
export function mergeCandle(list: Candle[], raw: { t?: unknown; o?: unknown; h?: unknown; l?: unknown; c?: unknown; v?: unknown }, allowZero = false): MergeResult {
  const n = list.length;
  if (n === 0) return "none";
  const last = list[n - 1];
  if (!isNum(raw.t)) return "none";
  if (raw.t === last.t) {
    const c = cleanCandle(raw, n > 1 ? list[n - 2].c : undefined, allowZero);
    if (!c) return "none";
    list[n - 1] = c;
    return "last";
  }
  if (raw.t > last.t) {
    const c = cleanCandle(raw, last.c, allowZero);
    if (!c) return "none";
    list.push(c);
    return "append";
  }
  for (let i = n - 2; i >= 0 && i >= n - 1 - MERGE_LOOKBACK; i--) {
    if (list[i].t === raw.t) {
      const c = cleanCandle(raw, i > 0 ? list[i - 1].c : undefined, allowZero);
      if (!c) return "none";
      list[i] = c;
      return "older";
    }
    if (list[i].t < raw.t) {
      const c = cleanCandle(raw, list[i].c, allowZero);
      if (!c) return "none";
      list.splice(i + 1, 0, c);
      return "older";
    }
  }
  return "none";
}

/** Apply a bounded authoritative tail in one pass; missing bars are real rows, never synthetic padding. */
export function mergeCandleTail(list: Candle[], incoming: Candle[], allowZero = false): Candle[] | null {
  if (!list.length || !incoming.length) return null;
  const cut = Math.max(0, list.length - 120);
  const tail = new Map(list.slice(cut).map(c => [c.t, c]));
  const first = list[cut].t;
  for (const raw of incoming) {
    if (raw.t < first) continue;
    const c = cleanCandle(raw, undefined, allowZero);
    if (c) tail.set(c.t, c);
  }
  const merged = [...tail.values()].sort((a,b) => a.t-b.t);
  const old = list.slice(cut);
  if (merged.length === old.length && merged.every((c,i) => {
    const o=old[i]; return c.t===o.t && c.o===o.o && c.h===o.h && c.l===o.l && c.c===o.c && c.v===o.v;
  })) return null;
  return list.slice(0,cut).concat(merged);
}
