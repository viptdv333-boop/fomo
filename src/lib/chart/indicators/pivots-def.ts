import type { IndicatorDef, LevelSpec, NumberParam, Params, SelectParam } from './registry';
import type { Candle, SeriesContext } from '../types';
import { formatPrice, inferPrecision } from '../format';
import { PIVOT_LEVELS, PIVOT_PERIODS, PIVOT_TYPES, pivotBounds, pivotLevelNames, pivotPeriod, pivotSets, pivotTimeIndex, pivotType, selectedPivotPeriods, pivotPeriodTag, type PivotPeriod, type PivotSet } from './pivots';

import { pivotDataRequest, type PivotData } from './pivot-data';

const number = (key: string, value: number, min: number, max: number, step = 1): NumberParam => ({ key, type: 'number', default: value, min, max, step });
const select = (key: string, value: string, options: SelectParam['options']): SelectParam => ({ key, type: 'select', default: value, options });
const color = (key: string, value: string) => ({ key, type: 'color' as const, default: value });
const bool = (key: string, value = true) => ({ key, type: 'boolean' as const, default: value });
export const pivotDefaultColor = (_name: string) => '#ff9800';
const label = (name: string, value: number, p: Params, precision: number, locale: string) => [
  p.pivotShowLabels !== false ? name : '',
  p.pivotShowPrices !== false ? formatPrice(value, precision, locale) : '',
].filter(Boolean).join(' ');

function drawPivots(sc: SeriesContext, p: Params, sets: PivotSet[], levels: LevelSpec[]) {
  const multi = new Set(sets.map(set => set.period)).size > 1;
  const boxes: { x: number; y: number; w: number }[] = [];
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
      const caption = multi && set.period ? `${name} · ${pivotPeriodTag(set.period)}` : name;
      const text = label(caption, value, p, precision, sc.options.locale || 'ru-RU');
      if (!text || x1 - x0 < 12) continue;
      const w = ctx.measureText(text).width;
      // Keep labels inside their own segment and price pane, including on narrow phones.
      const rightAligned = p.pivotLabelPosition === 'right';
      let x = rightAligned ? x1 - w - 4 : x0 + 4;
      const baseline = Math.max(13, y - 3);
      if (w + 8 > x1 - x0) continue;
      // Coincident D/W/M levels must keep all period captions readable.
      if (multi) {
        const overlaps = () => boxes.some(b => Math.abs(b.y - baseline) < 13 && x < b.x + b.w + 4 && x + w + 4 > b.x);
        for (let attempt = 0; overlaps() && attempt < 20; attempt++) x += (w + 8) * (rightAligned ? -1 : 1);
        if (overlaps() || x < x0 + 4 || x + w > x1 - 4) continue;
      }
      ctx.fillText(text, x, baseline); boxes.push({ x, y: baseline, w });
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
    { key: 'pivotPeriods', type: 'text', default: '' },
    number('pivotBack', 15, 1, 500), bool('pivotDailyBased'),
    bool('pivotShowLabels'), bool('pivotShowPrices'),
    select('pivotLabelPosition', 'left', [{ value: 'left', label: 'ind.pivot.left' }, { value: 'right', label: 'ind.pivot.right' }]),
    number('pivotLineWidth', 1, .5, 4, .5),
    ...PIVOT_LEVELS.flatMap(k => [bool(`pivotShow${k}`), color(`pivotColor${k}`, pivotDefaultColor(k))]),
    // Kept as migration fallbacks for the existing, saved indicator.
    color('colorPivot', '#fbc02d'), color('colorRes', '#ef5350'), color('colorSup', '#26a69a'),
  ],
  hiddenParams: ['pivotPeriods', 'pivotShowLabels', 'pivotShowPrices', 'pivotLabelPosition', 'pivotLineWidth', ...PIVOT_LEVELS.map(k => `pivotShow${k}`)],
  title: p => `Pivot Points · ${String(p.pivotType || 'traditional')} · ${selectedPivotPeriods(p).join(', ')}`,
  compute(candles, p, env) {
    const type = pivotType(p.pivotType), interval = env?.intervalMs || typicalInterval(candles);
    const asOf = candles[candles.length - 1]?.t;
    if (asOf === undefined) return { plots: [] };
    const shift = env?.pivotData?.shift ?? env?.flow?.wallShiftMs ?? 0;
    const supported = pivotLevelNames(type), visibleCount = supported.filter(k => p[`pivotShow${k}`] !== false).length;
    if (!visibleCount) return { plots: [] };
    const periods = [...new Set(selectedPivotPeriods(p).map(value => pivotPeriod(value, interval)))];
    const usable = periods.filter(period => {
      const [start, end] = pivotBounds(asOf, period, shift);
      const span = period === 'month' ? 31 * 86_400_000 : period === 'quarter' ? 92 * 86_400_000 : end - start;
      return interval <= span;
    });
    if (!usable.length) return { plots: [], error: 'ind.pivot.smallerTf' };
    // The 500-line drawing budget is shared fairly; every selected period retains its current set.
    const back = Math.max(1, Math.min(Number(p.pivotBack || 15), Math.floor(500 / (visibleCount * usable.length))));
    const external = (p.pivotDailyBased !== false || interval >= 86_400_000) && env?.pivotData;
    const feeds = new Map<string, PivotData>();
    if (external) {
      // One request per source timeframe (H1/D/W/M), not one request per selected pivot period.
      const groups = new Map<string, { period: PivotPeriod; refresh: PivotPeriod; limit: number; span: number }>();
      for (const period of usable) {
        const { interval: base, limit } = pivotDataRequest(period, back), bounds = pivotBounds(asOf, period, shift), span = bounds[1] - bounds[0];
        const old = groups.get(base);
        groups.set(base, { period: !old || limit > old.limit ? period : old.period, limit: Math.max(limit, old?.limit ?? 0),
          refresh: !old || span < old.span ? period : old.refresh, span: Math.min(span, old?.span ?? Infinity) });
      }
      for (const [base, group] of groups) feeds.set(base, external.read(group.period, back, asOf, group.refresh));
    }
    let pending = false, error = usable.length < periods.length ? 'ind.pivot.smallerTf' : undefined;
    const sets: PivotSet[] = [];
    for (const period of usable) {
      const data = feeds.get(pivotDataRequest(period, back).interval);
      if (data?.pending) { pending = true; continue; }
      if (data?.error) { error = data.error; continue; }
      const bounds = pivotBounds(asOf, period, shift);
      let bars = data?.bars ?? candles;
      // Closed-only daily feeds can project non-Woodie levels; never invent Woodie's current open.
      if (data && bars.length && pivotBounds(bars[bars.length - 1].t, period, shift)[0] < bounds[0]) {
        if (type === 'woodie') { error = 'ind.pivot.noHistory'; continue; }
        bars = [...bars, { ...candles[candles.length - 1], t: asOf }];
      }
      const direct = !!data && (period === 'day' || period === 'week' || period === 'month' || period === '1h');
      const history = pivotSets(bars, period, type, back, asOf, shift, direct, visibleCount);
      if (!history.length) { error = 'ind.pivot.noHistory'; continue; }
      sets.push(...history.map(set => ({ ...set, period })));
    }
    const current = sets[sets.length - 1];
    if (!current) return { plots: [], pending, error: error ?? (pending ? undefined : 'ind.pivot.noHistory') };
    return {
      plots: [], extra: sets, pending, error: error ? 'ind.pivot.partialHistory' : undefined,
      levels: PIVOT_LEVELS.map(name => ({
        name, value: current.values[name] ?? NaN, label: p.pivotShowLabels !== false ? name : undefined,
        color: String(p[`pivotColor${name}`] || pivotDefaultColor(name)), width: Number(p.pivotLineWidth || 1),
        hidden: !supported.includes(name) || p[`pivotShow${name}`] === false,
        customDraw: true, flag: false, scale: false,
      })),
    };
  },
  axisFlags(res, p) {
    const latest = new Map<PivotPeriod | undefined, PivotSet>();
    for (const set of (res.extra ?? []) as PivotSet[]) latest.set(set.period, set);
    const multi = latest.size > 1;
    return [...latest.values()].flatMap(set => (res.levels ?? []).flatMap(level => {
      const value = set.values[level.name as keyof PivotSet['values']];
      if (level.hidden || value === undefined || !Number.isFinite(value)) return [];
      const name = multi && set.period ? `${level.name} · ${pivotPeriodTag(set.period)}` : level.name;
      return [{ price: value, color: level.color, caption: p.pivotShowLabels !== false ? name : '' }];
    }));
  },
  drawExtra: (sc, p, res) => { if (res?.extra) drawPivots(sc, p, res.extra as PivotSet[], res.levels ?? []); },
};

function typicalInterval(cs: Candle[]): number {
  const diffs = cs.slice(-21).slice(1).map((c, i) => c.t - cs.slice(-21)[i].t).filter(n => n > 0).sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)] || 60_000;
}
