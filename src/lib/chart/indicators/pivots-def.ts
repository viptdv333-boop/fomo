import type { IndicatorDef, LevelSpec, NumberParam, Params, SelectParam } from './registry';
import type { Candle, SeriesContext } from '../types';
import { formatPrice, inferPrecision } from '../format';
import { PIVOT_LEVELS, PIVOT_PERIODS, PIVOT_TYPES, pivotBounds, pivotLevelNames, pivotPeriod, pivotSets, pivotTimeIndex, pivotType, type PivotSet } from './pivots';

const number = (key: string, value: number, min: number, max: number, step = 1): NumberParam => ({ key, type: 'number', default: value, min, max, step });
const select = (key: string, value: string, options: SelectParam['options']): SelectParam => ({ key, type: 'select', default: value, options });
const color = (key: string, value: string) => ({ key, type: 'color' as const, default: value });
const bool = (key: string, value = true) => ({ key, type: 'boolean' as const, default: value });
export const pivotDefaultColor = (name: string) => name === 'P' ? '#fbc02d' : name.startsWith('R') ? '#ef5350' : '#26a69a';
const label = (name: string, value: number, p: Params, precision: number, locale: string) => [
  p.pivotShowLabels !== false ? name : '',
  p.pivotShowPrices !== false ? formatPrice(value, precision, locale) : '',
].filter(Boolean).join(' ');

function drawPivots(sc: SeriesContext, p: Params, sets: PivotSet[], levels: LevelSpec[]) {
  const ctx = sc.ctx, precision = inferPrecision(sc.candles), interval = sc.options.intervalMs || 60_000;
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, sc.paneWidth, sc.paneHeight); ctx.clip();
  ctx.font = '500 11px sans-serif'; ctx.textBaseline = 'bottom';
  for (const set of sets) {
    const left = sc.x(pivotTimeIndex(sc.candles, set.start, interval));
    const right = sc.x(pivotTimeIndex(sc.candles, set.end, interval));
    if (right < 0 || left > sc.paneWidth) continue;
    const x0 = Math.max(0, left), x1 = Math.min(sc.paneWidth, right);
    for (const level of levels) {
      const name = level.name as keyof PivotSet['values'], value = set.values[name];
      if (level.hidden || value === undefined || !Number.isFinite(value)) continue;
      const y = sc.y(value); if (y < 0 || y > sc.paneHeight) continue;
      const width = Math.min(level.width ?? 1, sc.options.maxLineWidth || Infinity);
      ctx.strokeStyle = level.color; ctx.fillStyle = level.color; ctx.lineWidth = width;
      ctx.setLineDash(level.lineStyle === 'dashed' ? [5, 4] : level.lineStyle === 'dotted' ? [1, 3] : []);
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
      const text = label(name, value, p, precision, sc.options.locale || 'ru-RU');
      if (!text || x1 - x0 < 12) continue;
      const w = ctx.measureText(text).width;
      // Keep labels inside their own segment and price pane, including on narrow phones.
      const x = p.pivotLabelPosition === 'right' ? x1 - w - 4 : x0 + 4;
      if (w + 8 <= x1 - x0) ctx.fillText(text, x, Math.max(13, y - 3));
    }
  }
  ctx.restore();
}

export const PIVOTS_DEF: IndicatorDef = {
  id: 'pivots', category: 'sr', pane: 'overlay', fmt: 'price', fixedPane: true,
  keywords: 'pivot points standard traditional classic fibonacci woodie demark dm camarilla hourly quarterly support resistance',
  params: [
    select('pivotType', 'traditional', PIVOT_TYPES.map(value => ({ value, label: `ind.pivot.type.${value}` }))),
    select('pivotPeriod', 'auto', PIVOT_PERIODS.map(value => ({ value, label: `ind.pivot.period.${value}` }))),
    number('pivotBack', 15, 1, 500), bool('pivotDailyBased'),
    bool('pivotShowLabels'), bool('pivotShowPrices'),
    select('pivotLabelPosition', 'left', [{ value: 'left', label: 'ind.pivot.left' }, { value: 'right', label: 'ind.pivot.right' }]),
    number('pivotLineWidth', 1, .5, 4, .5),
    ...PIVOT_LEVELS.flatMap(k => [bool(`pivotShow${k}`), color(`pivotColor${k}`, pivotDefaultColor(k))]),
    // Kept as migration fallbacks for the existing, saved indicator.
    color('colorPivot', '#fbc02d'), color('colorRes', '#ef5350'), color('colorSup', '#26a69a'),
  ],
  hiddenParams: ['pivotShowLabels', 'pivotShowPrices', 'pivotLabelPosition', 'pivotLineWidth', ...PIVOT_LEVELS.map(k => `pivotShow${k}`)],
  title: p => `Pivot Points · ${String(p.pivotType || 'traditional')} · ${String(p.pivotPeriod || 'auto')}`,
  compute(candles, p, env) {
    const type = pivotType(p.pivotType), interval = env?.intervalMs || typicalInterval(candles);
    const period = pivotPeriod(p.pivotPeriod, interval), back = Number(p.pivotBack || 15);
    const asOf = candles[candles.length - 1]?.t;
    if (asOf === undefined) return { plots: [] };
    const shift = env?.pivotData?.shift ?? env?.flow?.wallShiftMs ?? 0;
    const supported = pivotLevelNames(type);
    const visibleCount = supported.filter(k => p[`pivotShow${k}`] !== false).length;
    if (!visibleCount) return { plots: [] };
    // A daily or higher chart already has higher-period source OHLC; the switch is intraday-only.
    const bounds = pivotBounds(asOf, period, shift);
    // Engine interval lengths are nominal (month = 30 days), calendar months are 28..31 days.
    const span = period === 'month' ? 31 * 86_400_000 : period === 'quarter' ? 92 * 86_400_000 : bounds[1] - bounds[0];
    if (interval > span) return { plots: [], error: 'ind.pivot.smallerTf' };
    const external = (p.pivotDailyBased !== false || interval >= 86_400_000) && env?.pivotData;
    const data = external ? external.read(period, Math.min(back, Math.floor(500 / visibleCount)), asOf) : null;
    if (data?.pending) return { plots: [], pending: true };
    if (data?.error) return { plots: [], error: data.error };
    let bars = data?.bars ?? candles;
    // Some daily feeds publish only completed bars. Non-Woodie types do not need the current open:
    // project their levels into the chart's current period without guessing any missing OHLC.
    if (data && bars.length && pivotBounds(bars[bars.length - 1].t, period, shift)[0] < bounds[0]) {
      if (type === 'woodie') return { plots: [], error: 'ind.pivot.noHistory' };
      const c = candles[candles.length - 1];
      bars = [...bars, { ...c, t: asOf }];
    }
    // Monthly and hourly source bars can start part-way through the first aggregated quarter/year/hour group.
    const direct = !!data && (period === 'day' || period === 'week' || period === 'month' || period === '1h');
    const sets = pivotSets(bars, period, type, back, asOf, shift, direct, visibleCount);
    const current = sets[sets.length - 1];
    if (!current) return { plots: [], error: 'ind.pivot.noHistory' };
    return {
      plots: [], extra: sets,
      levels: PIVOT_LEVELS.map(name => ({
        name, value: current.values[name] ?? NaN,
        label: p.pivotShowLabels !== false ? name : undefined,
        color: String(p[`pivotColor${name}`] || pivotDefaultColor(name)), width: Number(p.pivotLineWidth || 1),
        hidden: !supported.includes(name) || p[`pivotShow${name}`] === false,
        customDraw: true, flag: true, scale: false,
      })),
    };
  },
  drawExtra: (sc, p, res) => { if (res?.extra) drawPivots(sc, p, res.extra as PivotSet[], res.levels ?? []); },
};

function typicalInterval(cs: Candle[]): number {
  const diffs = cs.slice(-21).slice(1).map((c, i) => c.t - cs.slice(-21)[i].t).filter(n => n > 0).sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)] || 60_000;
}
