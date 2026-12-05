import type { Candle, SeriesContext } from '../types';
import type { IndicatorDef, Params } from './registry';
import { atr } from './math';
import { pivotHighLow } from './classic-extra-defs';
import { bool, color, N, num, S, sel } from './selected-common';
import { rgba } from '../orderflow/vpdraw';

export interface Pivot { i: number; y: number; high: boolean; strength?: number }
export function zigzagPivots(cs: Candle[], depth: number, deviation = 0) {
  const length = Math.max(1, Math.floor(depth / 2)), r = pivotHighLow(cs, length, length), points: Pivot[] = [];
  const range = deviation ? atr(cs.map(c => c.h), cs.map(c => c.l), cs.map(c => c.c), 14) : null;
  for (let i = length; i < cs.length - length; i++) {
    for (const high of [true, false]) {
      const y = high ? r.high[i] : r.low[i]; if (!Number.isFinite(y)) continue;
      const last = points[points.length - 1];
      if (!last) { points.push({ i, y, high }); continue; }
      if (last.i === i) continue; // default ZigZag disallows a double pivot on one candle.
      if (last.high === high) { if (high ? y > last.y : y < last.y) points[points.length - 1] = { i, y, high }; }
      else if (Math.abs(last.y - y) >= deviation * (range?.[last.i] ?? 0)) points.push({ i, y, high });
    }
  }
  return points;
}
export interface GeoLine { x: number; y: number; slope: number; from: number; to?: number; color: string; width: number; style: string }
const at = (l: GeoLine, x: number) => l.y + (x - l.x) * l.slope;
export const FORK_LEVELS = [.25, .382, .5, .618, .75, 1, 1.5, 1.75, 2] as const;
const forkColors = ['#ffb74d', '#81c784', '#4caf50', '#009688', '#64b5f6', '#2962ff', '#9c27b0', '#e91e63', '#e91e63'];
export function pitchforkGeometry(a: Pivot, b: Pivot, c: Pivot, type: string) {
  let sx = a.i, sy = a.y, ex = Math.floor((b.i + c.i) / 2), ey = (b.y + c.y) / 2;
  const oddBC = (c.i - b.i) % 2 !== 0;
  const adjust = () => (sy - ey) * .5 / Math.abs(sx - ex - .5);
  if (type === 'schiff') sy = (a.y + b.y) / 2;
  if (type === 'modified') { sx = Math.floor((a.i + b.i) / 2); sy = (a.y + b.y) / 2; const delta = adjust(); if ((b.i - a.i) % 2) sy += delta; if (oddBC) ey += delta; }
  else if (type === 'inside') {
    sx = c.i;
    const slope = ((a.y + b.y) / 2 - c.y) / ((a.i + b.i) / 2 - c.i);
    sy = slope * (sx - (b.i + c.i) / 2) + ey;
    if (oddBC) ey -= adjust();
  } else if (oddBC) ey += adjust();
  const slope = (ey - sy) / (ex - sx);
  return { sx, sy, ex, ey, slope, middleX: (b.i + c.i) / 2, middleY: (b.y + c.y) / 2 };
}
interface ForkResult { lines: GeoLine[]; bands: { a: GeoLine; b: GeoLine; color: string }[] }
export function buildFork(cs: Candle[], p: Params): ForkResult {
  const pivots = zigzagPivots(cs, N(p, 'forkDepth'));
  // The published script deliberately uses the penultimate ZigZag segment: the newest
  // candidate swing may move and must not be used as the third pitchfork anchor.
  if (pivots.length < 4) return { lines: [], bands: [] };
  const [a, b, c] = pivots.slice(-4, -1), type = S(p, 'forkType'), g = pitchforkGeometry(a, b, c, type);
  if (!Number.isFinite(g.slope)) return { lines: [], bands: [] };
  const median = (x: number, y: number, from: number): GeoLine => ({ x, y, slope: g.slope, from, color: S(p, 'forkMedianColor'), width: N(p, 'forkMedianWidth'), style: S(p, 'forkMedianStyle') });
  const left = p.forkExtendLeft === true ? -Infinity : type === 'inside' ? g.ex : g.sx;
  const lines: GeoLine[] = [median(g.sx, g.sy, left)], bands: ForkResult['bands'] = [];
  const connector = (a: Pivot, b: Pivot) => ({ ...median(a.i, a.y, a.i), slope: (b.y - a.y) / (b.i - a.i), to: b.i });
  lines.push(connector(b, c));
  if (type !== 'original') lines.push(connector(a, b));
  if (type === 'inside') lines.push(connector({ i: Math.round((a.i + b.i) / 2), y: (a.y + b.y) / 2, high: false }, c));
  let previous: [GeoLine, GeoLine] | undefined;
  FORK_LEVELS.forEach((_level, i) => {
    if (!p[`forkOn${i}`]) return;
    const level = N(p, `forkRatio${i}`), col = S(p, `forkColor${i}`);
    const pair = [-1, 1].map(sign => {
      const x = g.middleX + (b.y > c.y ? 1 : -1) * sign * Math.abs(b.i - c.i) / 2 * level;
      const y = g.middleY - sign * Math.abs(b.y - c.y) / 2 * level;
      return { x, y, slope: g.slope, from: p.forkExtendLeft === true ? -Infinity : Math.ceil(x), color: col, width: N(p, `forkWidth${i}`), style: S(p, `forkStyle${i}`) };
    }) as [GeoLine, GeoLine];
    if (previous) { bands.push({ a: pair[0], b: previous[0], color: col }, { a: pair[1], b: previous[1], color: col }); }
    else bands.push({ a: pair[0], b: pair[1], color: col });
    lines.push(...pair); previous = pair;
  });
  return { lines, bands };
}
function bounds(sc: SeriesContext, l: GeoLine) { return [Math.max(sc.from - 1, l.from), l.to ?? Math.max(sc.to, sc.candles.length) + sc.paneWidth / sc.barSpacing] as const; }
function stroke(sc: SeriesContext, l: GeoLine) {
  const [a, b] = bounds(sc, l); if (!(b > a)) return;
  const y0 = sc.y(at(l, a)), y1 = sc.y(at(l, b)); if (!Number.isFinite(y0 + y1)) return;
  sc.ctx.strokeStyle = l.color; sc.ctx.lineWidth = l.width; sc.ctx.setLineDash(l.style === 'dashed' ? [5, 4] : l.style === 'dotted' ? [1, 3] : []);
  sc.ctx.beginPath(); sc.ctx.moveTo(sc.x(a), y0); sc.ctx.lineTo(sc.x(b), y1); sc.ctx.stroke();
}
function clip(sc: SeriesContext) { sc.ctx.save(); sc.ctx.beginPath(); sc.ctx.rect(0, 0, sc.paneWidth, sc.paneHeight); sc.ctx.clip(); }
const FORK: IndicatorDef = { id: 'auto_pitchfork', category: 'sr', pane: 'overlay', fmt: 'price', fixedPane: true,
  keywords: 'auto pitchfork original schiff modified inside andrews автоматические вилы эндрюса',
  params: [num('forkDepth', 10, 2, 1000), sel('forkType', 'original', ['original', 'schiff', 'modified', 'inside']), num('forkTransparency', 85, 0, 100), bool('forkExtendLeft', false), color('forkMedianColor', '#f44336'), num('forkMedianWidth', 1, 1, 4), sel('forkMedianStyle', 'solid', ['solid', 'dashed', 'dotted']),
    ...FORK_LEVELS.flatMap((level, i) => [bool(`forkOn${i}`, level === .5 || level === 1), num(`forkRatio${i}`, level, 0, 100, .001), color(`forkColor${i}`, forkColors[i]), num(`forkWidth${i}`, 1, 1, 4), sel(`forkStyle${i}`, 'solid', ['solid', 'dashed', 'dotted'])])],
  title: p => `Auto Pitchfork ${N(p, 'forkDepth')} ${S(p, 'forkType')}`,
  compute: (cs, p) => ({ plots: [], extra: buildFork(cs, p) }),
  drawExtra(sc, p, res) {
    const r = res?.extra as ForkResult | undefined; if (!r) return; clip(sc);
    for (const band of r.bands) {
      const from = Math.max(sc.from - 1, band.a.from, band.b.from), to = sc.to + sc.paneWidth / sc.barSpacing;
      const ys = [at(band.a, from), at(band.a, to), at(band.b, to), at(band.b, from)].map(v => sc.y(v)); if (!ys.every(Number.isFinite)) continue;
      sc.ctx.fillStyle = rgba(band.color, (100 - N(p, 'forkTransparency')) / 100);
      sc.ctx.beginPath(); sc.ctx.moveTo(sc.x(from), ys[0]); sc.ctx.lineTo(sc.x(to), ys[1]); sc.ctx.lineTo(sc.x(to), ys[2]); sc.ctx.lineTo(sc.x(from), ys[3]); sc.ctx.closePath(); sc.ctx.fill();
    }
    for (const l of r.lines) stroke(sc, l); sc.ctx.restore();
  } };

export interface TrendLine extends GeoLine { a: Pivot; b: Pivot; small: boolean; touches: number; broken: boolean; tolerance: number }
export function autoTrendlines(cs: Candle[], size: string, breakout: number) {
  const start = Math.max(0, cs.length - 5000), slice = cs.slice(start), range = atr(slice.map(c => c.h), slice.map(c => c.l), slice.map(c => c.c), 14);
  const strength = (p: Pivot) => {
    let n = 0;
    while (n < 100 && p.i - n - 1 >= 0 && p.i + n + 1 < slice.length) {
      const l = slice[p.i - n - 1], r = slice[p.i + n + 1];
      if (p.high ? l.h > p.y || r.h >= p.y : l.l < p.y || r.l <= p.y) break;
      n++;
    }
    return n;
  };
  const all = pivotHighLow(slice, 3, 3), touchPivots: Pivot[] = [];
  for (let i = 3; i < slice.length - 3; i++) for (const high of [true, false]) {
    const y = high ? all.high[i] : all.low[i]; if (Number.isFinite(y)) { const p = { i, y, high }; touchPivots.push({ ...p, strength: strength(p) }); }
  }
  const candidates: TrendLine[] = [];
  for (const [depth, multiplier, small] of [[50, 5, false], [10, 2, true]] as const) {
    if (size === 'small' && !small || size === 'large' && small) continue;
    const pivots = zigzagPivots(slice, depth, multiplier).map(p => ({ ...p, strength: strength(p) }));
    for (let j = 1; j < pivots.length; j++) for (let k = 0; k < j; k++) {
      const a = pivots[k], b = pivots[j]; if (a.high !== b.high || b.i <= a.i) continue;
      const slope = (b.y - a.y) / (b.i - a.i), tolerance = ((range[a.i] || 0) + (range[b.i] || 0)) / 4;
      if (!(tolerance > 0)) continue;
      const base = touchPivots.filter(p => p.i > a.i && p.i < b.i && p.high === a.high && Math.abs(p.y - (a.y + slope * (p.i - a.i))) <= tolerance);
      if (!base.some(p => (p.strength ?? 0) >= depth / 2)) continue;
      if (base.some(p => p.strength === b.strength)) continue;
      let invalid = false;
      for (let i = a.i + 1; i < b.i; i++) if (a.high ? slice[i].h > a.y + slope * (i - a.i) + tolerance : slice[i].l < a.y + slope * (i - a.i) - tolerance) { invalid = true; break; }
      if (invalid) continue;
      let run = 0, end = slice.length - 1, broken = false;
      for (let i = b.i + 1; i < slice.length; i++) {
        const value = a.y + slope * (i - a.i);
        run = (a.high ? slice[i].c > value : slice[i].c < value) ? run + 1 : 0;
        if (run >= breakout) { end = i; broken = true; break; }
      }
      const extension = end - b.i <= 2 * (b.i - a.i);
      const touches = touchPivots.filter(p => p.high === a.high && p.i >= a.i && p.i <= end && Math.abs(p.y - (a.y + slope * (p.i - a.i))) <= tolerance).length;
      candidates.push({ x: a.i + start, y: a.y, slope, from: a.i + start, to: extension ? broken ? end + start : undefined : b.i + start,
        color: a.high ? '#f23645' : '#089981', width: small ? 1 : 2, style: 'solid', a: { ...a, i: a.i + start }, b: { ...b, i: b.i + start }, small, touches, broken, tolerance });
    }
  }
  candidates.sort((a, b) => b.touches - a.touches || ((b.to ?? cs.length - 1) - b.from) - ((a.to ?? cs.length - 1) - a.from) || (b.b.strength ?? 0) - (a.b.strength ?? 0) || Math.abs(b.slope) - Math.abs(a.slope));
  const chosen: TrendLine[] = [];
  for (const l of candidates) {
    if (chosen.some(other => {
      if (other.a.high !== l.a.high) return false;
      const overlap = Math.max(0, Math.min(other.b.i, l.b.i) - Math.max(other.a.i, l.a.i));
      if (overlap > .3 * Math.min(other.b.i - other.a.i, l.b.i - l.a.i)) return true;
      return l.small && !other.small && l.a.i >= other.a.i && l.b.i <= other.b.i && Math.abs(at(other, l.a.i) - l.a.y) <= other.tolerance && Math.abs(at(other, l.b.i) - l.b.y) <= other.tolerance;
    })) continue;
    chosen.push(l);
  }
  return chosen;
}
const TREND: IndicatorDef = { id: 'auto_trendlines', category: 'sr', pane: 'overlay', fmt: 'price', fixedPane: true,
  keywords: 'auto trendlines automatic support resistance трендовые линии автоматически',
  params: [num('barsBreakout', 3, 1, 100), sel('trendSize', 'both', ['small', 'large', 'both']), bool('showPivots', false), color('colorSupport', '#089981'), color('colorResistance', '#f23645')],
  styleParams: ['colorSupport', 'colorResistance'], title: p => `Auto Trendlines ${N(p, 'barsBreakout')} ${S(p, 'trendSize')}`,
  compute: (cs, p) => ({ plots: [], extra: autoTrendlines(cs, S(p, 'trendSize'), N(p, 'barsBreakout')) }),
  drawExtra(sc, p, res) {
    const lines = res?.extra as TrendLine[] | undefined; if (!lines) return; clip(sc);
    for (const l of lines) {
      const color = S(p, l.a.high ? 'colorResistance' : 'colorSupport'); stroke(sc, { ...l, color });
      if (p.showPivots) for (const point of [l.a, l.b]) { sc.ctx.fillStyle = color; sc.ctx.beginPath(); sc.ctx.arc(sc.x(point.i), sc.y(point.y), 3, 0, 2 * Math.PI); sc.ctx.fill(); }
    }
    sc.ctx.restore();
  } };
export const AUTO_STRUCTURE_DEFS: IndicatorDef[] = [FORK, TREND];
