import type { AxisLabel, Candle, ChartTheme, LegendItem, Series, SeriesContext } from "../types";
import type { IndicatorStyle } from "../contracts";
import { formatPrice, formatVolume } from "../format";
import { indicatorCaption } from "../axis-tags";
import { computeIndicator } from "./registry";
import type { FillSpec, IndEnv, IndicatorDef, IndResult, LevelSpec, LineStyleName, NumFmt, Params, PlotShape, PlotSpec } from "./registry";
import { applyStyle, solidColor, tfGroupOf } from "./style";
import type { OrderFlowStore } from "../orderflow/store";
import type { AlgoStore } from "../algopack/store";
import type { PivotDataStore } from "./pivot-data";
import type { BotView } from '../algobots';
import type { MathView } from '../math-forecast';
import { srLabels } from './support-resistance';

/** What a series needs from the engine, without importing the engine class. */
export interface SeriesHost {
  getPivotData?(): PivotDataStore | null;
  getBotView?(): BotView;
  getMathView?(): MathView;
  getCandles(): Candle[];
  getPrecision(): number;
  getIntervalMs?(): number;
  /** Order flow of the chart (trades / estimates) for indicators that read it. */
  getFlow?(): OrderFlowStore | null;
  /** ALGOPACK datasets of the chart for the Promo indicators. */
  getAlgo?(): AlgoStore | null;
}

const NO_DASH: number[] = [];
const VOL_BAND = 0.2;

function dashFor(style: LineStyleName | undefined, dashed: boolean | undefined, width: number): number[] {
  const s = style ?? (dashed ? "dashed" : "solid");
  if (s === "dashed") return [width * 2.4 + 2, width * 2 + 2];
  if (s === "dotted") return [0.1, width * 2 + 2.4];
  return NO_DASH;
}

function finite(v: number): boolean {
  return v === v && v !== Infinity && v !== -Infinity;
}

function shapeOf(p: PlotSpec): PlotShape {
  if (p.shape) return p.shape;
  return p.kind === "hist" ? "columns" : p.kind === "dots" ? "circles" : "line";
}

export interface LegendParts {
  title: string;
  /** Values of the visible plots at the bar, each in its own colour. */
  items: LegendItem[];
  /** Colour of the first plot: used for the marker next to the title. */
  color: string;
  /** User scripts: the script failed / is still computing. */
  error?: string;
  pending?: boolean;
  /** Tooltip text of the legend row. */
  tip?: string;
}

/**
 * One indicator instance as a chart series. Computation is lazy and cached: it runs the first time the series is
 * asked for anything (draw / range / legend / axis labels) and again only when the candles or the params change.
 * The style (colours, plot types, levels, timeframes) is layered on top of the cached result without recomputing.
 */
export class IndicatorSeries implements Series {
  readonly id: string;
  visible = true;
  /** When true the engine's canvas legend stays empty: the React legend overlay shows the values instead. */
  externalLegend = false;

  private def: IndicatorDef;
  private params: Params;
  private host: SeriesHost;
  private raw: IndResult | null = null;
  private res: IndResult | null = null;
  private style: IndicatorStyle | undefined;
  /** Drawn on the main pane's price scale (as opposed to an own pane with an own scale). */
  private onMain: boolean;

  // cache signature
  private version = 0;
  private doneVersion = -1;
  private sLen = -1;
  /** The array of the last computation: the engine hands out a new one when an older bar changed (its final numbers arrived). */
  private sRef: Candle[] | null = null;
  private sFirstT = NaN;
  private sLastT = NaN;
  private sLastC = NaN;
  private sLastH = NaN;
  private sLastL = NaN;
  private sLastV = NaN;
  private sFlowV = -1;
  private sAlgoV = -1;
  private sPivotV = -1;
  private sPricePrecision = -1;

  // remembered from the last draw, used by legend / axis labels which get no theme or locale
  private theme: ChartTheme | null = null;
  private locale = "ru-RU";

  constructor(uid: string, def: IndicatorDef, params: Params, host: SeriesHost, style?: IndicatorStyle) {
    this.id = uid;
    this.def = def;
    this.params = params;
    this.host = host;
    this.style = style;
    this.onMain = def.pane === "overlay";
  }

  setParams(params: Params) {
    this.params = params;
    this.version++;
  }

  setStyle(style: IndicatorStyle | undefined) {
    this.style = style;
    this.res = this.raw ? applyStyle(this.raw, style) : null;
  }

  setOnMain(v: boolean) {
    this.onMain = v;
  }

  /** Forces a recompute on the next access (a user script delivered a new result). */
  invalidate() {
    this.version++;
  }

  title(): string {
    if (this.def.id === 'auto_key_levels') return srLabels(this.locale).name;
    if (this.style?.inputsInStatus === false && this.def.reference) return this.def.reference.shortTitle;
    return this.def.title(this.params, this.env());
  }

  /** The computed result before the style is applied (for the settings dialog). Null before the first computation. */
  getRaw(): IndResult | null {
    return this.raw;
  }

  private env(): IndEnv {
    return {
      pricePrecision: this.host.getPrecision(),
      pivotData: this.def.id === "pivots" || this.def.usesPivotData ? this.host.getPivotData?.() : null,
      bot: this.host.getBotView?.(),
      math: this.host.getMathView?.(),
      flow: this.host.getFlow ? this.host.getFlow() : null,
      intervalMs: this.host.getIntervalMs ? this.host.getIntervalMs() : 0,
      algo: this.def.algo && this.host.getAlgo ? this.host.getAlgo() : null,
    };
  }

  private algoVersion(): number {
    const a = this.def.algo && this.host.getAlgo ? this.host.getAlgo() : null;
    return a ? a.version : 0;
  }

  private flowVersion(): number {
    const f = this.host.getFlow ? this.host.getFlow() : null;
    return f ? f.version : 0;
  }

  /** True when the timeframe filter of the style allows the current bar length. */
  private tfOn(): boolean {
    const tf = this.style?.tf;
    if (!this.host.getIntervalMs) return true;
    const interval = this.host.getIntervalMs(), group = tfGroupOf(interval);
    if (tf?.[group] === false) return false;
    const range = this.style?.tfRanges?.[group];
    if (!range) return true;
    const units = { seconds: 1000, minutes: 60_000, hours: 3600_000, days: 86400_000, weeks: 604800_000, months: 2592000_000 };
    const value = interval / units[group];
    return value >= range.min && value <= range.max;
  }

  /** Visible and enabled for the current timeframe. */
  isShown(): boolean {
    return this.visible && this.tfOn();
  }

  /** Recomputes when the candles or params changed. Returns true when a recompute happened. */
  ensure(candles: Candle[]): boolean {
    const n = candles.length;
    const last = n > 0 ? candles[n - 1] : null;
    const first = n > 0 ? candles[0] : null;
    if (
      this.doneVersion === this.version &&
      (this.def.id !== 'harmonic_auto' || this.sPricePrecision === this.host.getPrecision()) &&
      (!(this.def.id === "pivots" || this.def.usesPivotData) || this.sPivotV === (this.host.getPivotData?.()?.version ?? 0)) &&
      (!this.def.usesFlow || this.sFlowV === this.flowVersion()) &&
      (!this.def.algo || this.sAlgoV === this.algoVersion()) &&
      this.sRef === candles &&
      this.sLen === n &&
      (n === 0 ||
        (this.sFirstT === first!.t &&
          this.sLastT === last!.t &&
          this.sLastC === last!.c &&
          this.sLastH === last!.h &&
          this.sLastL === last!.l &&
          this.sLastV === last!.v))
    ) {
      return false;
    }
    this.sRef = candles;
    this.sLen = n;
    this.sFirstT = first ? first.t : NaN;
    this.sLastT = last ? last.t : NaN;
    this.sLastC = last ? last.c : NaN;
    this.sLastH = last ? last.h : NaN;
    this.sLastL = last ? last.l : NaN;
    this.sLastV = last ? last.v : NaN;
    this.doneVersion = this.version;
    this.sFlowV = this.flowVersion();
    this.sAlgoV = this.algoVersion();
    this.sPivotV = this.host.getPivotData?.()?.version ?? 0;
    this.sPricePrecision = this.host.getPrecision();
    try {
      this.raw = computeIndicator(this.def, candles, this.params, this.env());
    } catch (e) {
      this.raw = { plots: [], error: e instanceof Error ? e.message : String(e) };
    }
    this.res = applyStyle(this.raw, this.style);
    return true;
  }

  /* ───────────── formatting ───────────── */

  private fmt(v: number, kind: NumFmt): string {
    if (!finite(v)) return "—";
    const precision = this.style?.precision ?? this.def.reference?.precision;
    if (precision !== undefined) {
      if (kind === 'vol') {
        const a = Math.abs(v), divisor = a >= 1e9 ? 1e9 : a >= 1e6 ? 1e6 : a >= 1e3 ? 1e3 : 1;
        return formatPrice(v / divisor, precision, this.locale) + (divisor === 1e9 ? 'B' : divisor === 1e6 ? 'M' : divisor === 1e3 ? 'K' : '');
      }
      return formatPrice(v, precision, this.locale);
    }
    if (kind === "vol") return formatVolume(v, this.locale);
    if (kind === "price") return formatPrice(v, this.host.getPrecision(), this.locale);
    const a = Math.abs(v);
    let d = 2;
    if (a > 0 && a < 0.1) d = Math.min(8, Math.ceil(-Math.log10(a)) + 2);
    return formatPrice(v, d, this.locale);
  }

  private plotFmt(p: PlotSpec): NumFmt {
    return p.fmt ?? this.def.fmt;
  }

  formatAxis(value: number, locale: string): string | undefined {
    if (!this.def.reference || !this.isShown()) return undefined;
    this.locale = locale;
    return this.fmt(value, this.def.fmt);
  }

  private plotValue(p: PlotSpec, index: number): number {
    const i = index - (p.offset ?? 0);
    if (i < 0 || i >= p.data.length) return NaN;
    return p.data[i];
  }

  private plotColorAt(p: PlotSpec, index: number): string {
    if (p.colors) {
      const i = index - (p.offset ?? 0);
      const c = p.colors[i];
      if (c) return c;
    }
    return p.color;
  }

  /* ───────────── Series interface ───────────── */

  forecastRange(candles: Candle[], from: number, to: number): [number, number] | null {
    if (!this.isShown()) return null;
    this.ensure(candles);
    const r = this.res?.forecastRange;
    return r && r.from <= to && r.to >= from ? [r.low, r.high] : null;
  }

  range(candles: Candle[], from: number, to: number): [number, number] | null {
    if (!this.isShown()) return null;
    this.ensure(candles);
    const r = this.res;
    const n = candles.length;
    if (!r || n === 0) return null;
    const own = !this.onMain;
    if (r.range && own) return r.range;
    from = Math.max(0, from);
    to = Math.min(n - 1, to);
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of r.plots) {
      if (p.hidden || p.scale === false || p.volBand) continue;
      const off = p.offset ?? 0;
      const a = Math.max(0, from - off);
      const b = Math.min(p.data.length - 1, to - off);
      for (let i = a; i <= b; i++) {
        const v = p.data[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      const sh = shapeOf(p);
      if (sh === "histogram" || sh === "columns") {
        if (0 < lo) lo = 0;
        if (0 > hi) hi = 0;
      }
    }
    if (own || r.levels?.some(l => l.scale === true)) {
      // moved from the main pane: level lines (pivots) have no plots of their own, so they drive the scale
      const moved = this.def.pane === "overlay";
      if (r.levels) {
        for (const l of r.levels) {
          if (l.hidden || (!own && l.scale !== true) || (l.scale === false && !moved)) continue;
          if (l.value < lo) lo = l.value;
          if (l.value > hi) hi = l.value;
        }
      }
      if (own && r.bands) {
        for (const b of r.bands) {
          if (b.hidden) continue;
          if (b.lo < lo) lo = b.lo;
          if (b.hi > hi) hi = b.hi;
        }
      }
    }
    if (r.forecastRange && r.forecastRange.from <= to && r.forecastRange.to >= from) {
      lo = Math.min(lo,r.forecastRange.low);
      hi = Math.max(hi,r.forecastRange.high);
    }
    if (!finite(lo) || !finite(hi)) return null;
    return [lo, hi];
  }

  /** Title and the values at a bar, for the React legend. */
  legendParts(candles: Candle[], index: number): LegendParts {
    this.ensure(candles);
    const r = this.res;
    const n = candles.length;
    const title = this.title();
    const fallback = this.theme?.textMuted ?? "#9ca3af";
    if (!r || n === 0) return { title, items: [], color: fallback };
    const flags = { error: r.error, pending: r.pending };
    if (index < 0) index = 0;
    if (index > n - 1) index = n - 1;
    const items: LegendItem[] = [];
    let color = "";
    for (const p of r.plots) {
      if (p.hidden || p.legend === false) continue;
      const v = this.plotValue(p, index);
      const c = this.plotColorAt(p, index);
      if (!color) color = solidColor(c);
      if (!finite(v)) continue;
      items.push({ text: this.fmt(v, this.plotFmt(p)), color: solidColor(c) });
    }
    if (this.def.legendItems) {
      try {
        for (const it of this.def.legendItems(r, this.params, this.locale, index)) items.push(it);
      } catch {
        /* a legend bug must not break the chart */
      }
    }
    let tip: string | undefined;
    if (this.def.legendTip) {
      try {
        tip = this.def.legendTip(r, this.params, this.locale, index);
      } catch {
        /* ignore */
      }
    }
    if (!color) {
      const sw = this.def.params.find((q) => q.type === "color");
      color = sw && sw.type === "color" ? String(this.params[sw.key] ?? sw.default) : fallback;
    }
    const shownItems = this.style?.statusValues === false ? [] : items;
    return tip ? { title, items: shownItems, color, tip, ...flags } : { title, items: shownItems, color, ...flags };
  }

  legend(candles: Candle[], index: number): LegendItem[] {
    if (this.externalLegend || !this.isShown()) return [];
    this.ensure(candles);
    const r = this.res;
    const n = candles.length;
    if (!r || n === 0) return [];
    if (index < 0) index = 0;
    if (index > n - 1) index = n - 1;
    const title = this.title();
    if (this.style?.statusValues === false) return [{ text: title, color: this.theme?.textMuted ?? '#9ca3af' }];
    const shown = r.plots.filter((p) => p.legend !== false && !p.hidden);
    const vals: LegendItem[] = [];
    for (const p of shown) {
      const v = this.plotValue(p, index);
      if (!finite(v)) continue;
      vals.push({ text: this.fmt(v, this.plotFmt(p)), color: this.plotColorAt(p, index) });
    }
    if (shown.length === 1) {
      const p = shown[0];
      const color = vals.length ? vals[0].color : p.color;
      return [{ text: vals.length ? `${title}  ${vals[0].text}` : title, color }];
    }
    const titleColor = this.theme?.textMuted ?? "#9ca3af";
    return [{ text: title, color: titleColor }, ...vals];
  }

  axisLabels(candles: Candle[], index: number): AxisLabel[] {
    if (!this.isShown()) return [];
    this.ensure(candles);
    const r = this.res;
    const n = candles.length;
    if (!r || n === 0) return [];
    if (index < 0) index = 0;
    if (index > n - 1) index = n - 1;
    if (this.style?.scaleLabels === false) return [];
    const out: AxisLabel[] = [];
    // what a flag says: the indicator ("RSI 14"); with several flags the line's own name ("BB Upper")
    let title = "";
    try {
      title = this.title();
    } catch {
      /* a title bug must not break the chart */
    }
    const flagged = r.plots.filter((q) => !q.hidden && !q.volBand && (q.flag ?? (shapeOf(q) !== "histogram" && shapeOf(q) !== "columns"))).length;
    for (const p of r.plots) {
      if (p.hidden) continue;
      const flag = p.flag ?? (shapeOf(p) !== "histogram" && shapeOf(p) !== "columns" && !p.volBand);
      if (!flag || p.volBand) continue;
      let v = this.plotValue(p, index);
      if (this.def.reference && !finite(v)) {
        // timeframe_gaps=true leaves NaNs between source closes; the scale flag
        // still shows the last available plotted sample, as does a price line.
        for (let j = Math.min(p.data.length - 1, index - (p.offset ?? 0)); j >= 0; j--) if (finite(p.data[j])) { v = p.data[j]; break; }
      }
      if (!finite(v)) continue;
      out.push({ price: v, text: this.fmt(v, this.plotFmt(p)), color: solidColor(this.plotColorAt(p, index)), caption: this.def.reference ? this.def.reference.plotLabels?.[p.key] ?? p.key : indicatorCaption(title, flagged > 1 ? p.key : undefined) });
    }
    if (r.levels) {
      for (const l of r.levels) {
        if (l.hidden || !l.flag || !finite(l.value)) continue;
        out.push({ price: l.value, text: this.fmt(l.value, this.def.fmt), color: solidColor(l.color), caption: l.label ? indicatorCaption(title, l.label) : indicatorCaption(title) });
      }
    }
    if (this.def.axisFlags) {
      try {
        for (const f of this.def.axisFlags(r, this.params)) {
          if (finite(f.price)) out.push({ price: f.price, text: f.text ?? this.fmt(f.price, this.def.fmt), color: solidColor(f.color), caption: f.caption ?? indicatorCaption(title) });
        }
      } catch {
        /* a flag bug must not break the chart */
      }
    }
    if (this.style?.lineCaptions === false) for (const label of out) delete label.caption;
    return out;
  }

  drawFront(sc: SeriesContext) {
    if (!this.def.drawFront || !this.isShown()) return;
    const candles = this.host.getCandles();
    this.ensure(candles);
    if (!this.res || candles.length === 0) return;
    this.theme = sc.theme;
    this.locale = sc.options.locale;
    sc.ctx.save();
    try {
      this.def.drawFront(sc, this.params, this.res);
    } catch {
      /* a painter bug must not break the chart */
    }
    sc.ctx.restore();
  }

  drawHover(sc: SeriesContext, index: number) {
    if (!this.def.drawHover || !this.isShown()) return;
    const candles = this.host.getCandles();
    this.ensure(candles);
    if (!this.res || candles.length === 0) return;
    sc.ctx.save();
    try {
      this.def.drawHover(sc, this.params, this.res, index);
    } catch {
      /* a painter bug must not break the chart */
    }
    sc.ctx.restore();
  }

  draw(sc: SeriesContext) {
    if (!this.isShown()) return;
    const candles = this.host.getCandles();
    this.ensure(candles);
    const r = this.res;
    const n = candles.length;
    if (!r || n === 0) return;
    this.theme = sc.theme;
    this.locale = sc.options.locale;
    const { ctx } = sc;
    const from = Math.max(0, sc.from);
    const to = Math.min(n - 1, sc.to);
    if (to < from) return;

    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    if (r.bands) {
      for (const b of r.bands) {
        if (b.hidden) continue;
        const y1 = sc.y(b.hi);
        const y2 = sc.y(b.lo);
        ctx.fillStyle = b.color;
        ctx.fillRect(0, Math.min(y1, y2), sc.paneWidth, Math.abs(y2 - y1));
      }
    }
    if (r.fills) {
      for (const f of r.fills) if (!f.hidden) this.drawFill(sc, f.a, f.b, f.color, f.when, f.offset ?? 0, from, to, f.gradient, f.connect);
    }
    if (this.def.drawExtra) {
      try {
        this.def.drawExtra(sc, this.params, r, this.env());
      } catch {
        /* a painter bug must not break the chart */
      }
    }
    if (r.levels) {
      for (const l of r.levels) if (!l.hidden && !l.customDraw) this.drawLevel(sc, l);
    }

    // volume-band scale (matches the engine's built-in volume band of the main pane)
    let maxV = 0;
    let needVol = false;
    for (const p of r.plots) if (p.volBand && !p.hidden) needVol = true;
    if (needVol) for (let i = from; i <= to; i++) if (candles[i].v > maxV) maxV = candles[i].v;

    for (const p of r.plots) {
      if (p.hidden) continue;
      const sh = shapeOf(p);
      if (sh === "histogram" || sh === "columns") this.drawHist(sc, p, from, to, sh === "histogram");
    }
    for (const p of r.plots) {
      if (p.hidden) continue;
      const sh = shapeOf(p);
      if (["line", "step", "area", "linebreak", "areabreak", "stepbreak", "stepdiamonds"].includes(sh)) this.drawLine(sc, p, from, to, maxV, sh);
    }
    for (const p of r.plots) {
      if (p.hidden) continue;
      if (shapeOf(p) === "circles") this.drawDots(sc, p, from, to);
      if (shapeOf(p) === 'cross' || shapeOf(p) === 'stepdiamonds') this.drawSymbols(sc, p, from, to, shapeOf(p) === 'cross' ? 'cross' : 'diamond');
    }
    for (const p of r.plots) {
      if (!p.hidden && p.priceLine && !p.volBand) this.drawPriceLine(sc, p);
    }
    if (this.def.drawTop) {
      try {
        this.def.drawTop(sc, this.params, r);
      } catch {
        /* a painter bug must not break the chart */
      }
    }

    ctx.restore();
  }

  /* ───────────── drawing helpers ───────────── */

  private drawFill(
    sc: SeriesContext,
    a: ArrayLike<number>,
    b: ArrayLike<number>,
    color: string,
    when: "above" | "below" | undefined,
    off: number,
    from: number,
    to: number,
    gradient?: FillSpec['gradient'],
    connect = false,
  ) {
    const { ctx } = sc;
    const len = Math.min(a.length, b.length);
    const s0 = Math.max(0, from - off - 1);
    const s1 = Math.min(len - 1, to - off + 1);
    if (gradient) {
      const fill = ctx.createLinearGradient(0, sc.y(gradient.from), 0, sc.y(gradient.to));
      fill.addColorStop(0, color); fill.addColorStop(1, gradient.color2); ctx.fillStyle = fill;
    } else ctx.fillStyle = color;
    if (connect) {
      let run: number[] = [];
      const flush = () => { if (!run.length) return; ctx.beginPath(); ctx.moveTo(sc.x(run[0] + off), sc.y(a[run[0]])); for (let j = 1; j < run.length; j++) ctx.lineTo(sc.x(run[j] + off), sc.y(a[run[j]])); for (let j = run.length - 1; j >= 0; j--) ctx.lineTo(sc.x(run[j] + off), sc.y(b[run[j]])); ctx.closePath(); ctx.fill(); run = []; };
      for (let i = s0; i <= s1; i++) { if (!finite(a[i]) || !finite(b[i])) continue; if (when === undefined || (when === 'above' ? a[i] >= b[i] : a[i] < b[i])) run.push(i); else flush(); }
      flush(); return;
    }
    let start = -1;
    for (let i = s0; i <= s1 + 1; i++) {
      let ok = false;
      if (i <= s1) {
        const av = a[i];
        const bv = b[i];
        ok = finite(av) && finite(bv) && (when === undefined || (when === "above" ? av >= bv : av < bv));
      }
      if (ok) {
        if (start < 0) start = i;
      } else if (start >= 0) {
        const end = i - 1;
        ctx.beginPath();
        ctx.moveTo(sc.x(start + off), sc.y(a[start]));
        for (let k = start + 1; k <= end; k++) ctx.lineTo(sc.x(k + off), sc.y(a[k]));
        for (let k = end; k >= start; k--) ctx.lineTo(sc.x(k + off), sc.y(b[k]));
        ctx.closePath();
        ctx.fill();
        start = -1;
      }
    }
  }

  private drawLevel(sc: SeriesContext, l: LevelSpec) {
    const { ctx } = sc;
    if (!finite(l.value)) return;
    const y = Math.round(sc.y(l.value)) + 0.5;
    if (y < -2 || y > sc.paneHeight + 2) return;
    const x0 = l.fromIndex !== undefined ? Math.max(0, sc.x(l.fromIndex) - sc.barSpacing / 2) : 0;
    if (x0 >= sc.paneWidth) return;
    const cap = sc.options.maxLineWidth;
    const w = cap > 0 ? Math.min(l.width ?? 1, cap) : l.width ?? 1;
    ctx.strokeStyle = l.color;
    ctx.lineWidth = w;
    ctx.setLineDash(dashFor(l.lineStyle, l.dashed, w));
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(sc.paneWidth, y);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
    if (l.label) {
      ctx.font = `600 10px ${sc.options.fontFamily}`;
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.fillStyle = l.color;
      ctx.fillText(l.label, sc.paneWidth - 6, y - 2 + (l.labelOffset ?? 0));
    }
  }

  private drawHist(sc: SeriesContext, p: PlotSpec, from: number, to: number, thin: boolean) {
    const { ctx } = sc;
    const off = p.offset ?? 0;
    const data = p.data;
    const y0 = Math.min(sc.paneHeight, Math.max(0, sc.y(0)));
    const bw = thin ? Math.max(1, Math.min(3, Math.round(sc.barSpacing * 0.22))) : Math.max(1, Math.floor(sc.barSpacing * 0.72));
    const colors = p.colors;
    ctx.globalAlpha = p.alpha ?? 1;
    ctx.fillStyle = p.color;
    let cur = p.color;
    const a = Math.max(0, from - off);
    const b = Math.min(data.length - 1, to - off);
    for (let i = a; i <= b; i++) {
      const v = data[i];
      if (!finite(v)) continue;
      if (colors) {
        const c = colors[i];
        if (c && c !== cur) {
          cur = c;
          ctx.fillStyle = c;
        }
      }
      const y1 = sc.y(v);
      const top = y1 < y0 ? y1 : y0;
      const h = Math.max(1, Math.abs(y1 - y0));
      const x = Math.round(sc.x(i + off) - bw / 2);
      ctx.fillRect(x, top, bw, h);
    }
    ctx.globalAlpha = 1;
  }

  private drawLine(sc: SeriesContext, p: PlotSpec, from: number, to: number, maxV: number, shape: PlotShape) {
    const { ctx } = sc;
    const off = p.offset ?? 0;
    const data = p.data;
    const vb = p.volBand === true;
    if (vb && (!sc.options.showVolume || maxV <= 0)) return;
    const band = sc.paneHeight * VOL_BAND;
    const a = Math.max(0, from - off - 1);
    const b = Math.min(data.length - 1, to - off + 1);
    const cap = sc.options.maxLineWidth;
    // an indicator's line is drawn as wide as its Style tab says (the dialog shows the real width); the global cap is for drawings and the rest
    const width = p.volBand && cap > 0 ? Math.min(p.width ?? 1.6, cap) : p.width ?? 1.6;
    const step = shape === "step" || shape === 'stepbreak' || shape === 'stepdiamonds';
    const area = shape === "area" || shape === 'areabreak';
    const base = sc.paneHeight;
    const fill = area ? new Path2D() : null;
    ctx.strokeStyle = p.color;
    ctx.lineWidth = width;
    if (!vb) {
      // the engine clamps ctx.lineWidth on the instance (global cap); a width the user chose goes through the native setter
      const d = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, "lineWidth");
      d?.set?.call(ctx, width);
    }
    ctx.setLineDash(dashFor(p.lineStyle, p.dashed, width));
    ctx.beginPath();
    let started = false;
    let prevY = 0;
    let lastX = 0;
    const closeRun = () => {
      if (fill && started) {
        fill.lineTo(lastX, base);
        fill.closePath();
      }
    };
    for (let i = a; i <= b; i++) {
      const v = data[i];
      if (!finite(v)) {
        if (p.connect && !['linebreak', 'areabreak', 'stepbreak'].includes(shape)) continue;
        closeRun();
        started = false;
        continue;
      }
      const x = sc.x(i + off);
      const y = vb ? sc.paneHeight - (v / maxV) * band : sc.y(v);
      if (!started) {
        ctx.moveTo(x, y);
        fill?.moveTo(x, base);
        fill?.lineTo(x, y);
        started = true;
      } else {
        if (step) {
          ctx.lineTo(x, prevY);
          fill?.lineTo(x, prevY);
        }
        ctx.lineTo(x, y);
        fill?.lineTo(x, y);
      }
      prevY = y;
      lastX = x;
    }
    closeRun();
    if (width > 0) ctx.stroke();
    ctx.setLineDash(NO_DASH);
    if (fill) {
      const g = ctx.createLinearGradient(0, 0, 0, base);
      g.addColorStop(0, p.color);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = g;
      ctx.fill(fill);
      ctx.globalAlpha = 1;
    }
  }

  private drawDots(sc: SeriesContext, p: PlotSpec, from: number, to: number) {
    const { ctx } = sc;
    const off = p.offset ?? 0;
    const data = p.data;
    const colors = p.colors;
    const r = Math.max(1.2, Math.min(3, sc.barSpacing * 0.28));
    const a = Math.max(0, from - off);
    const b = Math.min(data.length - 1, to - off);
    let cur = "";
    for (let i = a; i <= b; i++) {
      const v = data[i];
      if (!finite(v)) continue;
      const c = colors ? colors[i] || p.color : p.color;
      if (c !== cur) {
        cur = c;
        ctx.fillStyle = c;
      }
      const x = sc.x(i + off);
      const y = sc.y(v);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawSymbols(sc: SeriesContext, p: PlotSpec, from: number, to: number, shape: 'cross' | 'diamond') {
    const off = p.offset ?? 0, ctx = sc.ctx, r = Math.max(2, (p.width ?? 1) + 1);
    ctx.strokeStyle = p.color; ctx.fillStyle = p.color; ctx.lineWidth = p.width ?? 1;
    for (let i = Math.max(0, from - off); i <= Math.min(p.data.length - 1, to - off); i++) {
      if (!finite(p.data[i])) continue;
      const x = sc.x(i + off), y = sc.y(p.data[i]); ctx.beginPath();
      if (shape === 'cross') { ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); ctx.stroke(); }
      else { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); ctx.fill(); }
    }
  }

  private drawPriceLine(sc: SeriesContext, p: PlotSpec) {
    const { ctx } = sc;
    let v = NaN;
    for (let i = p.data.length - 1; i >= 0; i--) {
      if (finite(p.data[i])) {
        v = p.data[i];
        break;
      }
    }
    if (!finite(v)) return;
    const y = Math.round(sc.y(v)) + 0.5;
    if (y < 0 || y > sc.paneHeight) return;
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 1;
    ctx.setLineDash([1, 3.5]);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(sc.paneWidth, y);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
  }
}
