import type { Candle } from '../types';
import type { IndicatorDef, Params, LevelSpec } from './registry';
import { bool, color, N, num, S, sel, timeIndex } from './selected-common';
import { pivotBounds, type PivotPeriod } from './pivots';
import { inferPrecision, formatPrice } from '../format';

export const KEY_PERIODS = ['d', 'w', 'm', 'pd', 'pw', 'pm', 'custom'] as const;
const tags = { d: 'D', w: 'W', m: 'M', pd: 'Prev D', pw: 'Prev W', pm: 'Prev M', custom: 'Custom' };
const colors = ['#ff9800', '#2962ff', '#9c27b0', '#f0a45d', '#7790cd', '#b27bc0', '#f6dc76'];
export function keyLowerTimeframe(interval: number) {
  const minutes = interval / 60_000;
  return interval < 60_000 ? interval <= 10_000 ? '1s' : interval <= 15_000 ? '5s' : '15s' : minutes <= 15 ? '1' : minutes <= 30 ? '5' : minutes <= 60 ? '10' : minutes <= 120 ? '15' : minutes <= 240 ? '30' : '60';
}
export function keyProfile(cs: Candle[], tick = 0) {
  if (!cs.length) return null;
  let hi = -Infinity, lo = Infinity, total = 0;
  for (const c of cs) { hi = Math.max(hi, c.h); lo = Math.min(lo, c.l); total += Math.max(0, c.v || 0); }
  if (!(total > 0) || !Number.isFinite(hi + lo)) return null;
  if (!(hi > lo)) return { POC: lo, VAL: lo, VAH: hi };
  let step = (hi - lo) / 24;
  if (tick > 0 && Number.isFinite(tick)) {
    const ideal = step / tick, below = Math.max(1, Math.floor(ideal)), above = Math.max(1, Math.ceil(ideal));
    step = (Math.abs(Math.ceil((hi - lo) / (below * tick)) - 24) < Math.abs(Math.ceil((hi - lo) / (above * tick)) - 24) ? below : above) * tick;
  }
  const count = Math.max(1, Math.min(500, Math.ceil((hi - lo) / step))); step = Math.max(step, (hi - lo) / count);
  const rows = new Float64Array(count);
  for (const c of cs) {
    const v = Math.max(0, c.v || 0); if (!(v > 0)) continue;
    const first = Math.max(0, Math.min(count - 1, Math.floor((c.l - lo) / step))), last = Math.max(0, Math.min(count - 1, Math.floor((c.h - lo) / step)));
    if (c.h === c.l) { rows[first] += v; continue; }
    for (let row = first; row <= last; row++) rows[row] += v * Math.max(0, Math.min(c.h, lo + (row + 1) * step) - Math.max(c.l, lo + row * step)) / (c.h - c.l);
  }
  let poc = 0;
  for (let i = 1; i < count; i++) if (rows[i] > rows[poc]) poc = i;
  let lower = poc, upper = poc, used = rows[poc], target = total * .7;
  while (used < target && (lower > 0 || upper < count - 1)) {
    const below = lower > 0 ? rows[lower - 1] : -1, above = upper < count - 1 ? rows[upper + 1] : -1;
    // Published VA rules: nearest-to-POC tie, then upper row; stop before exceeding target.
    const up = above > below || above === below && upper - poc <= poc - lower, amount = up ? above : below;
    if (amount < 0 || used + amount > target) break;
    used += amount; if (up) upper++; else lower--;
  }
  return { POC: lo + (poc + .5) * step, VAL: lo + lower * step, VAH: Math.min(hi, lo + (upper + 1) * step) };
}
export function keyPeriodBounds(asOf: number, tag: typeof KEY_PERIODS[number], p: Params, shift: number) {
  const period: PivotPeriod = tag === 'custom' ? S(p, 'keyCustomUnit') as PivotPeriod : tag.endsWith('d') ? 'day' : tag.endsWith('w') ? 'week' : 'month';
  let [start, end] = pivotBounds(asOf, period, shift);
  if (tag.startsWith('p')) [start, end] = pivotBounds(start - 1, period, shift);
  if (tag === 'custom') for (let n = 1; n < N(p, 'keyCustomLength'); n++) start = pivotBounds(start - 1, period, shift)[0];
  return { start, end, period };
}
export const AUTO_LEVELS_DEF: IndicatorDef = { id: 'auto_key_levels', category: 'sr', pane: 'overlay', fmt: 'price', fixedPane: true, usesPivotData: true,
  keywords: 'auto key levels poc vah val ohlc day week month автоматические ключевые уровни',
  params: [...KEY_PERIODS.flatMap((tag, i) => [bool(`keyOn_${tag}`, tag === 'd' || tag === 'w'), color(`keyColor_${tag}`, colors[i]), ...['POC', 'VAL', 'VAH', 'OHLC'].map(k => bool(`key${k}_${tag}`, k !== 'OHLC'))]),
    sel('keyAnchor', 'custom', ['custom', 'earnings', 'splits', 'dividends']), num('keyCustomLength', 1, 1, 24), sel('keyCustomUnit', 'day', ['day', 'week', 'month']), sel('keyStart', 'period', ['period', 'current'])],
  title: () => 'Auto Key Levels',
  compute(cs, p, env) {
    const asOf = cs[cs.length - 1]?.t; if (asOf === undefined) return { plots: [] };
    const shift = env?.pivotData?.shift ?? env?.flow?.wallShiftMs ?? 0, chartInterval = env?.intervalMs || 60_000;
    const active = KEY_PERIODS.filter(tag => p[`keyOn_${tag}`]);
    const periods = active.map(tag => ({ tag, ...keyPeriodBounds(asOf, tag, p, shift) }));
    if (!active.length) return { plots: [] };
    const lower = keyLowerTimeframe(chartInterval), lowerMs = lower.endsWith('s') ? parseInt(lower) * 1000 : Number(lower) * 60_000;
    const earliest = Math.min(...periods.map(t => t.start)), wanted = Math.min(30000, Math.ceil((asOf - earliest) / lowerMs) + 5);
    const external = lowerMs < chartInterval ? env?.pivotData?.readCandles(lower, wanted, asOf) : undefined;
    const bars = external?.bars.length ? external.bars : lowerMs >= chartInterval ? cs : [];
    let error = external?.error, pending = external?.pending;
    if (!bars.length) return { plots: [], pending, error: error ?? (pending ? undefined : 'ind.pivot.noHistory') };
    const levels: LevelSpec[] = [];
    // Draw daily first and monthly last: monthly has highest visual precedence.
    for (const { tag, start, end, period } of periods.sort((a, b) => (a.period === 'month' ? 3 : a.period === 'week' ? 2 : 1) - (b.period === 'month' ? 3 : b.period === 'week' ? 2 : 1))) {
      if (tag === 'custom' && S(p, 'keyAnchor') !== 'custom') { error = 'ind.selected.eventsUnavailable'; continue; }
      if (chartInterval > end - start) { error = 'ind.pivot.smallerTf'; continue; }
      const selected = bars.filter(c => c.t >= start && c.t < end && c.t <= asOf);
      if (!selected.length) { error = 'ind.pivot.noHistory'; continue; }
      // Missing the beginning of a historical page must not silently redefine the period.
      const complete = bars[0].t <= start || bars.some(c => c.t < start);
      if (!complete && bars[0].t === selected[0].t && selected[0].t - start > Math.max(lowerMs, 18 * 3600_000)) { error = 'ind.selected.partialPeriod'; continue; }
      const fromIndex = S(p, 'keyStart') === 'current' ? cs.length - 1 : timeIndex(cs, start, chartInterval);
      const col = S(p, `keyColor_${tag}`), prefix = tag === 'custom' ? 'Custom ' : tag;
      const add = (name: string, value: number) => { levels.push({ value, styleKey: `${tag}_${name}`, name: `${tags[tag]} ${name}`, label: `${prefix}${name}`, color: col, fromIndex, flag: false, scale: false }); };
      const profile = keyProfile(selected, 10 ** -inferPrecision(selected));
      if (profile) for (const name of ['POC', 'VAL', 'VAH'] as const) { if (p[`key${name}_${tag}`]) add(name, profile[name]); }
      else if (['POC', 'VAL', 'VAH'].some(k => p[`key${k}_${tag}`])) error = 'ind.selected.noVolume';
      if (p[`keyOHLC_${tag}`]) {
        let high = -Infinity, low = Infinity; for (const c of selected) { high = Math.max(high, c.h); low = Math.min(low, c.l); }
        add('O', selected[0].o); add('H', high); add('L', low); add('C', selected[selected.length - 1].c);
      }
      void period;
    }
    return { plots: [], levels, pending, error };
  },
  alertLevels: res => (res.levels ?? []).filter(l => !l.hidden).map(l => l.value),
};
