import type { Candle } from '../types';

export const PIVOT_TYPES = ['traditional', 'fibonacci', 'woodie', 'classic', 'dm', 'camarilla'] as const;
export type PivotType = typeof PIVOT_TYPES[number];
export const PIVOT_PERIODS = ['auto', '1h', '2h', '3h', '4h', '6h', '8h', '12h', 'day', 'week', 'month', 'quarter', 'year', '2y', '3y', '5y', '10y'] as const;
export type PivotPeriod = Exclude<typeof PIVOT_PERIODS[number], 'auto'>;
export function selectedPivotPeriods(p: { pivotPeriods?: unknown; pivotPeriod?: unknown }): typeof PIVOT_PERIODS[number][] {
  const selected = typeof p.pivotPeriods === 'string' ? p.pivotPeriods.split(',') : [];
  const valid = PIVOT_PERIODS.filter(k => selected.includes(k));
  return valid.length ? valid : [PIVOT_PERIODS.includes(p.pivotPeriod as typeof PIVOT_PERIODS[number]) ? p.pivotPeriod as typeof PIVOT_PERIODS[number] : 'auto'];
}
export function pivotPeriodTag(period: PivotPeriod): string {
  return ({ day: 'D', week: 'W', month: 'M', quarter: 'Q', year: 'Y' } as Partial<Record<PivotPeriod, string>>)[period] ?? period.toUpperCase();
}
// Preserve the indexes of the seven levels in existing saved Style settings.
export const PIVOT_LEVELS = ['R3', 'R2', 'R1', 'P', 'S1', 'S2', 'S3', 'R4', 'S4', 'R5', 'S5'] as const;
export type PivotLevel = typeof PIVOT_LEVELS[number];
export type PivotValues = Partial<Record<PivotLevel, number>>;
const HOUR = 3_600_000, DAY = 24 * HOUR;

export function pivotType(value: unknown): PivotType {
  return PIVOT_TYPES.includes(value as PivotType) ? value as PivotType : 'traditional';
}
export function pivotPeriod(value: unknown, intervalMs: number): PivotPeriod {
  if (value !== 'auto' && PIVOT_PERIODS.includes(value as typeof PIVOT_PERIODS[number])) return value as PivotPeriod;
  return intervalMs <= 15 * 60_000 ? 'day' : intervalMs < DAY ? 'week' : 'month';
}
export function pivotLevelNames(type: PivotType): PivotLevel[] {
  const n = type === 'dm' ? 1 : type === 'fibonacci' ? 3 : type === 'woodie' || type === 'classic' ? 4 : 5;
  return PIVOT_LEVELS.filter(k => k === 'P' || Number(k.slice(1)) <= n);
}

/** TradingView Pivot Points Standard equations. No current H/L/C enters the calculation. */
export function pivotValues(type: PivotType, prev: Pick<Candle, 'o' | 'h' | 'l' | 'c'>, currentOpen: number): PivotValues {
  const { o: O, h: H, l: L, c: C } = prev, d = H - L;
  if (![O, H, L, C, currentOpen].every(Number.isFinite) || H < L) return {};
  let P = (H + L + C) / 3;
  if (type === 'woodie') P = (H + L + 2 * currentOpen) / 4;
  if (type === 'dm') {
    const X = O === C ? H + L + 2 * C : C > O ? 2 * H + L + C : 2 * L + H + C;
    return { P: X / 4, R1: X / 2 - L, S1: X / 2 - H };
  }
  const v: PivotValues = { P };
  if (type === 'fibonacci' || type === 'camarilla') {
    const ks = type === 'fibonacci' ? [.382, .618, 1] : [1.1 / 12, 1.1 / 6, 1.1 / 4, 1.1 / 2];
    ks.forEach((k, i) => {
      const base = type === 'camarilla' ? C : P;
      v[`R${i + 1}` as PivotLevel] = base + k * d;
      v[`S${i + 1}` as PivotLevel] = base - k * d;
    });
    if (type === 'camarilla' && L !== 0) {
      const R5 = H / L * C;
      if (Number.isFinite(R5)) { v.R5 = R5; v.S5 = 2 * C - R5; }
    }
    return v;
  }
  Object.assign(v, { R1: 2 * P - L, S1: 2 * P - H, R2: P + d, S2: P - d });
  if (type === 'traditional') Object.assign(v, {
    R3: 2 * P + H - 2 * L, S3: 2 * P - 2 * H + L,
    R4: 3 * P + H - 3 * L, S4: 3 * P - 3 * H + L,
    R5: 4 * P + H - 4 * L, S5: 4 * P - 4 * H + L,
  });
  if (type === 'classic') Object.assign(v, { R3: P + 2 * d, S3: P - 2 * d, R4: P + 3 * d, S4: P - 3 * d });
  if (type === 'woodie') Object.assign(v, {
    R3: H + 2 * (P - L), S3: L - 2 * (H - P),
    R4: H + 2 * (P - L) + d, S4: L - 2 * (H - P) - d,
  });
  return v;
}

/** Calendar boundaries in the feed's exchange clock; the shift does not follow display timezone. */
export function pivotBounds(t: number, period: PivotPeriod, shift = 0): [number, number] {
  const wall = t + shift;
  if (/^\d+h$/.test(period)) {
    const ms = parseInt(period) * HOUR, start = Math.floor(wall / ms) * ms;
    return [start - shift, start + ms - shift];
  }
  const d = new Date(wall), y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (period === 'day') {
    const start = Math.floor(wall / DAY) * DAY;
    return [start - shift, start + DAY - shift];
  }
  if (period === 'week') {
    const start = Math.floor(wall / DAY) * DAY - ((d.getUTCDay() + 6) % 7) * DAY;
    return [start - shift, start + 7 * DAY - shift];
  }
  if (period === 'month' || period === 'quarter') {
    const step = period === 'quarter' ? 3 : 1, month = Math.floor(m / step) * step;
    return [Date.UTC(y, month, 1) - shift, Date.UTC(y, month + step, 1) - shift];
  }
  const years = period === 'year' ? 1 : parseInt(period);
  const year = Math.floor(y / years) * years;
  return [Date.UTC(year, 0, 1) - shift, Date.UTC(year + years, 0, 1) - shift];
}

export interface PivotSet { start: number; end: number; values: PivotValues; period?: PivotPeriod }
/** `direct` means source bars include the entire first period (unlike a cut chart history). */
export function pivotSets(bars: readonly Candle[], period: PivotPeriod, type: PivotType, back: number, asOf: number, shift = 0, direct = false, visibleLevels = pivotLevelNames(type).length): PivotSet[] {
  const groups: { start: number; end: number; bar: Candle; complete: boolean }[] = [];
  for (const c of bars) {
    if (c.t > asOf) break;
    if (![c.t, c.o, c.h, c.l, c.c].every(Number.isFinite)) continue;
    const [start, end] = pivotBounds(c.t, period, shift);
    let g = groups[groups.length - 1];
    if (!g || g.start !== start) {
      g = { start, end, bar: { ...c }, complete: groups.length > 0 || c.t === start || direct };
      groups.push(g);
    } else { g.bar.h = Math.max(g.bar.h, c.h); g.bar.l = Math.min(g.bar.l, c.l); g.bar.c = c.c; g.bar.v += c.v; }
  }
  const out: PivotSet[] = [];
  for (let i = 1; i < groups.length; i++) {
    const prev = groups[i - 1], cur = groups[i];
    if (!prev.complete) continue;
    out.push({ start: cur.start, end: cur.end, values: pivotValues(type, prev.bar, cur.bar.o) });
  }
  // At most 500 drawn pivot lines, including historical sets.
  return out.slice(-Math.max(1, Math.min(Math.trunc(back), Math.floor(500 / Math.max(1, visibleLevels)))));
}

/** Map a time to an index without stretching weekend/session gaps into fake trading bars. */
export function pivotTimeIndex(bars: readonly Candle[], t: number, intervalMs: number): number {
  let lo = 0, hi = bars.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (bars[mid].t < t) lo = mid + 1; else hi = mid; }
  if (lo < bars.length) return lo - .5;
  return bars.length - .5 + Math.max(0, (t - (bars[bars.length - 1]?.t ?? t)) / Math.max(1, intervalMs) - 1);
}
