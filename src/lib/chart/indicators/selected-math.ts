import type { Candle } from '../types';
import { sma, rma, stdev, highest, lowest } from './math';

export const nan = (n: number) => new Float64Array(n).fill(NaN);
/** Pine ta.ema starts with the first non-na sample, unlike the SMA-seeded legacy helper. */
export function pineEma(src: ArrayLike<number>, length: number) {
  const out = nan(src.length), alpha = 2 / (Math.max(1, Math.floor(length)) + 1); let prev = NaN;
  for (let i = 0; i < src.length; i++) {
    if (Number.isFinite(src[i])) prev = Number.isFinite(prev) ? alpha * src[i] + (1 - alpha) * prev : src[i];
    out[i] = prev;
  }
  return out;
}
export function adLine(cs: Candle[]) {
  const out = nan(cs.length); let sum = 0, hasVolume = false;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i];
    if (!Number.isFinite(c.v) || c.v < 0) continue;
    hasVolume ||= c.v > 0;
    sum += c.h === c.l ? 0 : (2 * c.c - c.l - c.h) / (c.h - c.l) * c.v;
    out[i] = sum;
  }
  return hasVolume ? out : nan(cs.length);
}
export function chaikin(cs: Candle[], fast: number, slow: number) {
  const ad = adLine(cs), f = pineEma(ad, fast), s = pineEma(ad, slow);
  return Float64Array.from(f, (v, i) => v - s[i]);
}
export function tema(src: ArrayLike<number>, length: number) {
  const a = pineEma(src, length), b = pineEma(a, length), c = pineEma(b, length);
  return Float64Array.from(a, (v, i) => 3 * v - 3 * b[i] + c[i]);
}
export function bollingerPercent(src: ArrayLike<number>, length: number, mult: number) {
  const mean = sma(src, length), sd = stdev(src, length);
  return Float64Array.from(mean, (v, i) => sd[i] > 0 && mult > 0 ? (src[i] - v + mult * sd[i]) / (2 * mult * sd[i]) : NaN);
}
export function adr(cs: Candle[], length: number) { return sma(cs.map(c => c.h - c.l), length); }
export function stochasticMomentum(cs: Candle[], k: number, d: number, signal: number) {
  const hi = rollingExtreme(cs.map(c => c.h), k, true), lo = rollingExtreme(cs.map(c => c.l), k, false);
  const relative = Float64Array.from(hi, (v, i) => cs[i].c - (v + lo[i]) / 2);
  const range = Float64Array.from(hi, (v, i) => v - lo[i]);
  const a = pineEma(pineEma(relative, d), d), b = pineEma(pineEma(range, d), d);
  const smi = Float64Array.from(a, (v, i) => b[i] !== 0 ? 200 * v / b[i] : NaN);
  return { smi, signal: pineEma(smi, signal) };
}
export function trueStrength(src: ArrayLike<number>, long: number, short: number, signal: number) {
  const change = Float64Array.from(src, (v, i) => i ? v - src[i - 1] : NaN);
  const a = pineEma(pineEma(change, long), short), b = pineEma(pineEma(Float64Array.from(change, Math.abs), long), short);
  const tsi = Float64Array.from(a, (v, i) => b[i] > 0 ? 100 * v / b[i] : NaN);
  return { tsi, signal: pineEma(tsi, signal) };
}
export function alligator(cs: Candle[], jaw: number, teeth: number, lips: number) {
  const median = cs.map(c => (c.h + c.l) / 2);
  return { jaw: rma(median, jaw), teeth: rma(median, teeth), lips: rma(median, lips) };
}
export interface CrossOrder { signal: number; fill: number; side: 1 | -1 }
/** ConfirmBars is consecutive closes on one side, not a cross between two moving averages.
 * Pine strategy market orders fill on the NEXT bar open. Never create a fill beyond the data. */
export function movingAvgCross(cs: Candle[], length: number, confirm: number) {
  const average = sma(cs.map(c => c.c), length), orders: CrossOrder[] = [];
  let above = 0, below = 0, position = 0;
  for (let i = 0; i < cs.length; i++) {
    above = cs[i].c > average[i] ? above + 1 : 0;
    below = cs[i].c < average[i] ? below + 1 : 0;
    const side = above === confirm ? 1 : below === confirm ? -1 : 0;
    if (side && position !== side && i + 1 < cs.length) { orders.push({ signal: i, fill: i + 1, side }); position = side; }
  }
  return { average, orders };
}
export interface MoonEvent { t: number; full: boolean }
/** Partial windows, as in ta.highest/ta.lowest; monotonic deque keeps SMI O(n), even at K=15000. */
export function rollingExtreme(src: ArrayLike<number>, length: number, high: boolean) {
  const out = nan(src.length), queue: number[] = []; let head = 0;
  for (let i = 0; i < src.length; i++) {
    while (queue.length > head && (high ? src[queue[queue.length - 1]] <= src[i] : src[queue[queue.length - 1]] >= src[i])) queue.pop();
    if (Number.isFinite(src[i])) queue.push(i);
    while (head < queue.length && queue[head] <= i - length) head++;
    if (head < queue.length) out[i] = src[queue[head]];
  }
  return out;
}
/** TradingView's published lunar model (1900 epoch); preserve its bar-close and exchange-time
 * conventions rather than substituting another astronomical model with different event bars. */
export function moonSeries(cs: Candle[], interval: number, shift: number) {
  const events: (MoonEvent & { index: number })[] = [], phases: number[] = []; let previousTime = NaN, phase = 0;
  const dayCache = new Map<number, { stamp: number; phase: number }>();
  for (let i = 0; i < cs.length; i++) {
    const close = cs[i].t + interval, wall = close + shift, key = Math.floor(wall / 86400_000);
    let candidate = dayCache.get(key);
    if (!candidate) {
      const date = new Date(wall), year = date.getUTCFullYear(), doy = Math.floor((Date.UTC(year, date.getUTCMonth(), date.getUTCDate()) - Date.UTC(year, 0, 1)) / 86400_000) + 1;
      const raw = (doy / 364.25 + year - 1900) * 12.3685, waxing = raw % 1 < .5;
      const k = Math.floor(raw) + (waxing ? 0 : .5), t = k / 1236.85, rad = Math.PI / 180;
      const sun = (359.2242 + 29.10535608 * k - .0000333 * t ** 2 - .00000347 * t ** 3) * rad;
      const moon = (306.0253 + 385.81691806 * k + .0107306 * t ** 2 + .00001236 * t ** 3) * rad;
      const f = (21.2964 + 390.67050646 * k - .0016528 * t ** 2 - .00000239 * t ** 3) * rad;
      const terms = [[.1734 - .000393 * t, sun], [.0021, 2 * sun], [-.4068, moon], [.0161, 2 * moon], [-.0004, 3 * moon], [.0104, 2 * f], [-.0051, sun + moon], [-.0074, sun - moon], [.0004, 2 * f + sun], [-.0004, 2 * f - sun], [-.0006, 2 * f + moon], [.0010, 2 * f - moon], [.0005, sun + 2 * moon]];
      const jd = 2415020.75933 + 29.53058868 * k + .0001178 * t ** 2 - .000000155 * t ** 3 + .00033 * Math.sin((166.56 + 132.87 * t - .009173 * t ** 2) * rad) + terms.reduce((sum, [a, angle]) => sum + a * Math.sin(angle), 0);
      candidate = { stamp: Math.floor((jd - 2440587.5) * 86400) * 1000 - shift, phase: waxing ? 1 : -1 };
      dayCache.set(key, candidate);
    }
    const stamp = candidate.stamp >= close ? previousTime : candidate.stamp;
    const next = i === 0 || Number.isFinite(stamp) && Number.isFinite(previousTime) && stamp !== previousTime ? candidate.phase : phase;
    if (i && next !== phase) events.push({ index: i, t: cs[i].t, full: next === -1 });
    phase = next; previousTime = stamp; phases.push(phase);
  }
  return { events, phases };
}

export interface BreadthDay { t: number; advancing: number; declining: number; stocks: number }
/** CVI uses a MARKET breadth feed; individual candle volume is never substituted. */
export function cumulativeVolumeIndex(days: BreadthDay[]) {
  let total = 0; return days.map(day => ({ ...day, value: total += day.advancing - day.declining }));
}
