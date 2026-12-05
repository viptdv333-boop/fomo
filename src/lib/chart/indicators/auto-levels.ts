import type { Candle } from '../types';
import type { Params } from './registry';
import { N, S } from './selected-common';
import { pivotBounds, type PivotPeriod } from './pivots';


export const KEY_PERIODS = ['d', 'w', 'm', 'pd', 'pw', 'pm', 'custom'] as const;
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
export { SUPPORT_RESISTANCE_DEF as AUTO_LEVELS_DEF } from './support-resistance';
