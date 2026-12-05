import type { Candle } from '../types';
import type { IndEnv, IndResult, Params, ParamDef, PlotSpec } from './registry';
import { pickPrice, type PriceSourceId } from '../orderflow/vwapcalc';
import { pivotBounds, pivotTimeIndex } from './pivots';
export const N = (p: Params, key: string) => Number(p[key]);
export const S = (p: Params, key: string) => String(p[key]);
export const num = (key: string, value: number, min = 1, max = 5000, step = 1): ParamDef => ({ key, type: 'number', default: value, min, max, step });
export const bool = (key: string, value = true): ParamDef => ({ key, type: 'boolean', default: value });
export const color = (key: string, value: string): ParamDef => ({ key, type: 'color', default: value });
export const sel = (key: string, value: string, values: string[]): ParamDef => ({ key, type: 'select', default: value, options: values.map(value => ({ value, label: `ind.sel.${value}` })) });
export const source = (): ParamDef => ({ key: 'source', type: 'select', default: 'close', options: ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4'].map(value => ({ value, label: `ind.extra.${value}` })) });
export const prices = (cs: Candle[], p: Params) => cs.map(c => pickPrice(c, S(p, 'source') as PriceSourceId));
export const line = (key: string, data: ArrayLike<number>, color: string, offset = 0): PlotSpec => ({ key, data, color, offset, kind: 'line', width: 1, connect: true, flag: true });
export const TF_PARAMS: ParamDef[] = [sel('calcTimeframe', 'chart', ['chart', '1', '5', '15', '30', '60', '240', 'D', 'W', 'M']), bool('waitClose')];
export const tfMs = (tf: string) => tf === 'D' ? 86400_000 : tf === 'W' ? 7 * 86400_000 : tf === 'M' ? 30 * 86400_000 : Number(tf) * 60_000;
/** Native candles for selected calculation timeframe. With waitClose, historical HTF values only
 * become available at their closing boundary, never at the beginning of that HTF candle. */
export function withTimeframe(cs: Candle[], p: Params, env: IndEnv | undefined, compute: (cs: Candle[]) => IndResult): IndResult {
  const tf = S(p, 'calcTimeframe');
  if (tf === 'chart' || !env || tfMs(tf) === env.intervalMs) return compute(cs);
  if (tfMs(tf) < env.intervalMs) return { plots: [], error: 'ind.selected.lowerTf' };
  const asOf = cs[cs.length - 1]?.t; if (asOf === undefined) return { plots: [] };
  const data = env.pivotData?.readCandles(tf, Math.ceil(cs.length * env.intervalMs / tfMs(tf)) + 200, asOf);
  if (!data?.bars.length) return { plots: [], pending: data?.pending, error: data?.error ?? (data?.pending ? undefined : 'ind.pivot.noHistory') };
  const result = compute(data.bars), shift = env.pivotData?.shift ?? 0;
  const end = (t: number) => tf === 'M' ? pivotBounds(t, 'month', shift)[1] : tf === 'W' ? pivotBounds(t, 'week', shift)[1] : t + tfMs(tf);
  const map = (values: ArrayLike<number>) => {
    const out = new Float64Array(cs.length).fill(NaN); let j = -1;
    for (let i = 0; i < cs.length; i++) {
      const cutoff = Math.min(cs[i].t + env.intervalMs, Date.now());
      const before = j;
      while (j + 1 < data.bars.length && (p.waitClose !== false ? end(data.bars[j + 1].t) : data.bars[j + 1].t) <= cutoff) j++;
      // Native timeframe_gaps=true: one sample at each confirmed HTF close;
      // the line renderer joins those samples rather than manufacturing steps.
      if (j >= 0 && (p.waitClose === false || j !== before)) out[i] = values[j];
    }
    return out;
  };
  return { ...result, plots: result.plots.map(plot => ({ ...plot, data: map(plot.data) })), fills: result.fills?.map(fill => ({ ...fill, connect: true, a: map(fill.a), b: map(fill.b) })) };
}
export const timeIndex = (cs: Candle[], t: number, interval: number) => pivotTimeIndex(cs, t, interval);
