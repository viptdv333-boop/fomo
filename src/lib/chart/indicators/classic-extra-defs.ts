import type { IndicatorDef, Params, PlotSpec } from "./registry";
import type { Candle } from "../types";
import { flowLabels } from "../orderflow/footprint";
import { paintApproxNote } from "../orderflow/vpdraw";
import { computeVwap, pickPrice, type PriceSourceId } from "../orderflow/vwapcalc";
const N = (p: Params, k: string) => Number(p[k]);
const S = (p: Params, k: string) => String(p[k]);
const num = (key: string, value: number, min: number, max: number) => ({ key, type: "number" as const, default: value, min, max, step: 1 });
const color = (key: string, value: string) => ({ key, type: "color" as const, default: value });
const select = (key: string, value: string, values: string[]) => ({ key, type: "select" as const, default: value, options: values.map(value => ({ value, label: `ind.extra.${value}` })) });
const source = (value = "close") => select("source", value, ["close", "open", "high", "low", "hl2", "hlc3", "ohlc4"]);
const plot = (key: string, data: Float64Array, color: string): PlotSpec => ({ key, data, kind: "line", color, width: 1.6 });

/** Rolling least-squares endpoint: ta.linreg(source, length, offset). O(number of candles). */
export function rollingLsma(values: ArrayLike<number>, length: number, offset: number): Float64Array {
  const n = Math.max(1, Math.floor(length)), out = new Float64Array(values.length).fill(NaN);
  let sum = 0, weighted = 0, invalid = 0;
  const sx = n * (n - 1) / 2, sxx = n * (n - 1) * (2 * n - 1) / 6, den = n * sxx - sx * sx;
  for (let i = 0; i < values.length; i++) {
    const raw = values[i], value = Number.isFinite(raw) ? raw : 0;
    if (i >= n) {
      const old = values[i - n], first = Number.isFinite(old) ? old : 0;
      weighted -= sum - first; sum -= first; if (!Number.isFinite(old)) invalid--;
    }
    weighted += Math.min(i, n - 1) * value; sum += value; if (!Number.isFinite(raw)) invalid++;
    if (i < n - 1 || invalid) continue;
    const slope = den ? (n * weighted - sx * sum) / den : 0;
    out[i] = sum / n - slope * sx / n + slope * (n - 1 - offset);
  }
  return out;
}

export function autoVwapStart(cs: Candle[], mode: string, length: number, interval: number, shift: number): number {
  if (!cs.length) return 0;
  if (["highest", "lowest", "volume"].includes(mode)) {
    const first = Math.max(0, cs.length - Math.max(1, Math.floor(length))); let best = first;
    for (let i = first + 1; i < cs.length; i++) if (mode === "highest" ? cs[i].h >= cs[best].h : mode === "lowest" ? cs[i].l <= cs[best].l : cs[i].v >= cs[best].v) best = i;
    return best;
  }
  const day = 86400_000;
  if (mode === "auto") mode = interval < day ? "day" : interval === day ? "month" : interval <= 10 * day ? "quarter" : interval <= 60 * day ? "year" : "decade";
  const key = (t: number) => {
    const w = t + shift, d = new Date(w), year = d.getUTCFullYear();
    if (mode === "day") return Math.floor(w / day);
    if (mode === "week") return Math.floor((Math.floor(w / day) + 3) / 7);
    if (mode === "month") return year * 12 + d.getUTCMonth();
    if (mode === "quarter") return year * 4 + Math.floor(d.getUTCMonth() / 3);
    if (mode === "decade") return Math.floor(year / 10);
    if (mode === "century") return Math.floor(year / 100);
    return year;
  };
  const last = key(cs[cs.length - 1].t); let from = cs.length - 1;
  while (from > 0 && key(cs[from - 1].t) === last) from--;
  return from;
}

/** Confirm only after right bars exist. Equal extrema select the last matching pivot. */
export function pivotHighLow(cs: Candle[], left: number, right: number) {
  left = Math.max(1, Math.floor(left)); right = Math.max(1, Math.floor(right));
  const high = new Float64Array(cs.length).fill(NaN), low = high.slice();
  const highs: number[] = [], lows: number[] = []; let hh = 0, lh = 0, bad = 0;
  const width = left + right + 1;
  for (let end = 0; end < cs.length; end++) {
    if (!Number.isFinite(cs[end].h) || !Number.isFinite(cs[end].l)) bad++;
    if (end >= width && (!Number.isFinite(cs[end - width].h) || !Number.isFinite(cs[end - width].l))) bad--;
    while (highs.length > hh && cs[highs[highs.length - 1]].h <= cs[end].h) highs.pop();
    while (lows.length > lh && cs[lows[lows.length - 1]].l >= cs[end].l) lows.pop();
    highs.push(end); lows.push(end);
    while (highs[hh] <= end - width) hh++;
    while (lows[lh] <= end - width) lh++;
    if (end < width - 1 || bad) continue;
    const at = end - right;
    if (highs[hh] === at) high[at] = cs[at].h;
    if (lows[lh] === at) low[at] = cs[at].l;
  }
  return { high, low };
}

export const CLASSIC_EXTRA_DEFS: IndicatorDef[] = [
  { id: "lsma", category: "ma", pane: "overlay", fmt: "price", keywords: "lsma least squares moving average linear regression наименьших квадратов",
    params: [num("length", 25, 1, 5000), num("lsOffset", 0, -5000, 5000), source(), color("color", "#2962ff")],
    title: p => `LSMA ${N(p, "length")} ${N(p, "lsOffset")}`,
    compute: (cs, p) => ({ plots: [plot("LSMA", rollingLsma(cs.map(c => pickPrice(c, S(p, "source") as PriceSourceId)), N(p, "length"), N(p, "lsOffset")), S(p, "color"))] }) },
  { id: "vwap_auto", category: "volume", pane: "overlay", fmt: "price", usesFlow: true, keywords: "vwap auto anchored highest lowest volume автоматический якорь максимум минимум объем",
    params: [select("vaAnchor", "auto", ["auto", "day", "week", "month", "quarter", "year", "decade", "century", "highest", "lowest", "volume"]), num("length", 100, 1, 20000), source("hlc3"), { ...num("vaBands", 1, 0, 10), step: 0.1 }, color("color", "#2962ff"), color("colorBands", "#43a047")],
    title: p => `VWAP Auto ${S(p, "vaAnchor")}`,
    compute(cs, p, env) {
      const from = autoVwapStart(cs, S(p, "vaAnchor"), N(p, "length"), env?.intervalMs ?? 0, env?.flow?.wallShiftMs ?? 0);
      const r = computeVwap(cs, { anchor: { from }, source: S(p, "source") as PriceSourceId, useTrades: true, store: env?.flow });
      let volume = 0;
      for (let i = from; i < cs.length; i++) {
        const trade = env?.flow?.real(cs[i].t);
        volume += trade ? trade.ask + trade.bid : Math.max(0, cs[i].v || 0);
        if (!(volume > 0)) { r.vwap[i] = NaN; r.sd[i] = NaN; }
      }
      const plots = [plot("VWAP", r.vwap, S(p, "color"))];
      if (N(p, "vaBands") > 0) for (const side of [1, -1]) plots.push(plot(side > 0 ? "Upper" : "Lower", Float64Array.from(r.vwap, (v, i) => v + side * N(p, "vaBands") * r.sd[i]), S(p, "colorBands")));
      return { plots, extra: r };
    },
    drawExtra(sc, _p, result) {
      const r = result?.extra as { realBars: number; approxBars: number } | undefined;
      if (!r) return;
      if (r.realBars + r.approxBars > 0) { paintApproxNote(sc, r.realBars, r.approxBars, 8, 6); return; }
      sc.ctx.save(); sc.ctx.font = "600 10px system-ui"; sc.ctx.fillStyle = "#f5a623"; sc.ctx.textAlign = "left"; sc.ctx.textBaseline = "bottom";
      sc.ctx.fillText(flowLabels(sc.options.locale).noData, 8, sc.paneHeight - 4); sc.ctx.restore();
    } },
  { id: "pivots_hl", category: "sr", pane: "overlay", fmt: "price", keywords: "pivot points high low left right экстремумы пивоты",
    params: [num("phLeft", 10, 1, 500), num("phRight", 10, 1, 500), color("colorHigh", "#ef5350"), color("colorLow", "#26a69a")],
    title: p => `Pivots H/L ${N(p, "phLeft")}/${N(p, "phRight")}`,
    compute(cs, p) { const r = pivotHighLow(cs, N(p, "phLeft"), N(p, "phRight")); return { plots: [{ ...plot("High", r.high, S(p, "colorHigh")), shape: "circles", flag: false }, { ...plot("Low", r.low, S(p, "colorLow")), shape: "circles", flag: false }] }; } },
];
