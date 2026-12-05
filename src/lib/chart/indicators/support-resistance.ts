import type { Candle } from '../types';
import type { IndicatorDef, IndResult, LevelSpec, Params } from './registry';
import { pivotHighLow } from './classic-extra-defs';
import { atr } from './math';
import { bool, color, N, num, S } from './selected-common';
import { formatPrice, inferPrecision } from '../format';

type Side = 'support' | 'resistance';
export interface PriceTurn { index: number; confirmed: number; value: number; side: Side; reaction: number }
export interface PriceLevel { value: number; lo: number; hi: number; touches: number; first: number; confirmed: number; last: number; score: number; side: Side }
export interface SupportResistanceResult { levels: PriceLevel[]; turns: PriceTurn[]; searched: number; atr: number; notice?: 'history' | 'turns' | 'filtered' | 'hidden' }
export const srLabels = (locale: string) => locale.startsWith('en') ? {
  name: 'Support and resistance', support: 'Support', resistance: 'Resistance', touches: 'tests',
  history: 'Not enough closed candles. Load more history or lower the sensitivity.', turns: 'No pronounced confirmed turns yet. Increase the lookback or lower the minimum reaction.',
  filtered: 'No confirmed zones match these settings. At least two separate price reactions are required. Broken zones are excluded.', hidden: 'Enable support or resistance to show zones.',
} : /^(zh|cn)/.test(locale) ? {
  name: '支撑与阻力', support: '支撑', resistance: '阻力', touches: '测试次数',
  history: '已收盘K线不足，请加载更多历史数据或降低灵敏度。', turns: '尚无明显的已确认反转，请增加回看范围或降低最小反弹幅度。',
  filtered: '没有符合条件的已确认区域，至少需要两次独立价格反应，已突破区域会被排除。', hidden: '请启用支撑或阻力以显示区域。',
} : {
  name: 'Поддержки и сопротивления', support: 'Поддержка', resistance: 'Сопротивление', touches: 'касаний',
  history: 'Недостаточно закрытых свечей. Загрузите историю или уменьшите чувствительность.', turns: 'Выраженных подтверждённых разворотов пока нет. Увеличьте глубину поиска или уменьшите минимальный отскок.',
  filtered: 'Нет подтверждённых зон с этими настройками. Нужны минимум две отдельные реакции цены. Пробитые зоны исключаются.', hidden: 'Включите показ поддержек или сопротивлений.',
};

/** Confirmed, repeatedly defended price areas. Volatility-scaled, no volume/feed dependency. */
export function supportResistance(cs: Candle[], p: Params, lastClosed = cs.length - 1): SupportResistanceResult {
  const strength = Math.max(1, Math.floor(N(p, 'srStrength'))), count = Math.max(1, Math.floor(N(p, 'srLookback')));
  const end = Math.min(cs.length - 1, lastClosed), start = Math.max(0, end - count + 1), bars = cs.slice(start, end + 1);
  const result: SupportResistanceResult = { levels: [], turns: [], searched: bars.length, atr: 0 };
  if (!p.srShowSupport && !p.srShowResistance) return { ...result, notice: 'hidden' };
  if (bars.length < Math.max(15, strength * 2 + 1)) return { ...result, notice: 'history' };
  const volatility = atr(bars.map(c => c.h), bars.map(c => c.l), bars.map(c => c.c), 14);
  const unit = volatility.at(-1)!; result.atr = unit;
  if (!(unit > 0) || !Number.isFinite(unit)) return { ...result, notice: 'turns' };
  const { high, low } = pivotHighLow(bars, strength, strength), reactionMin = N(p, 'srReactionAtr');
  const reactions: Record<Side, PriceTurn[]> = { support: [], resistance: [] };
  for (let i = Math.max(14, strength); i < bars.length - strength; i++) {
    for (const side of ['support', 'resistance'] as const) {
      const value = side === 'support' ? bars[i].l : bars[i].h;
      let left = 0, right = 0;
      for (let j = 1; j <= strength; j++) {
        left = Math.max(left, side === 'support' ? bars[i - j].h - value : value - bars[i - j].l);
        right = Math.max(right, side === 'support' ? bars[i + j].h - value : value - bars[i + j].l);
      }
      const reaction = Math.min(left, right) / volatility[i];
      if (Number.isFinite(reaction) && reaction >= reactionMin) {
        const turn = { index: start + i, confirmed: start + i + strength, value, side, reaction };
        reactions[side].push(turn);
        if (Number.isFinite((side === 'support' ? low : high)[i])) result.turns.push(turn);
      }
    }
  }
  if (!result.turns.length) return { ...result, notice: 'turns' };
  // Bound the entire cluster width: nearby chains cannot merge distant prices.
  const width = unit * N(p, 'srZoneAtr'), sorted = [...result.turns].sort((a, b) => a.value - b.value), clusters: PriceTurn[][] = [];
  // Overlapping windows avoid the arbitrary bin boundary that can split two
  // genuinely nearby reactions. Ranked non-maximum suppression below keeps one.
  const seen = new Set<string>();
  for (let left = 0, right = 0; left < sorted.length; left++) {
    while (right < sorted.length && sorted[right].value <= sorted[left].value + width) right++;
    const key = `${sorted[left].value}:${sorted[right - 1].value}`;
    if (!seen.has(key)) { seen.add(key); clusters.push(sorted.slice(left, right)); }
  }
  const price = bars.at(-1)!.c, minimum = Math.max(2, Math.floor(N(p, 'srMinTouches'))), maximum = Math.max(1, Math.floor(N(p, 'srMaxLevels')));
  const candidates: PriceLevel[] = [];
  for (const cluster of clusters) {
    const bottom = cluster[0].value - unit * .05, top = cluster.at(-1)!.value + unit * .05;
    for (const side of ['support', 'resistance'] as const) {
      if (!p[side === 'support' ? 'srShowSupport' : 'srShowResistance']) continue;
      if (side === 'support' ? price < bottom : price > top) continue;
      // Two closes beyond the far edge invalidate previous tests. A role reversal
      // requires fresh tests from the new side, not merely a changed color.
      let brokenAt = start - 1, consecutive = 0;
      for (let i = 0; i < bars.length; i++) {
        const broken = side === 'support' ? bars[i].c < bottom - unit * .15 : bars[i].c > top + unit * .15;
        consecutive = broken ? consecutive + 1 : 0;
        if (consecutive >= 2) brokenAt = start + i;
      }
      const tests: PriceTurn[] = [];
      const seededAt = Math.min(...cluster.map(t => t.index));
      for (const turn of reactions[side].filter(t => t.index >= seededAt && t.index > brokenAt && t.value >= bottom && t.value <= top)) {
        const previous = tests.at(-1);
        if (previous) {
          if (turn.index - previous.index < strength + 1) continue;
          let excursion = 0;
          for (let i = previous.index + 1; i < turn.index; i++) excursion = Math.max(excursion, side === 'support' ? cs[i].h - top : bottom - cs[i].l);
          if (excursion < unit * reactionMin) continue;
        }
        tests.push(turn);
      }
      if (tests.length < minimum) continue;
      const prices = tests.map(t => t.value).sort((a, b) => a - b), mid = Math.floor(prices.length / 2);
      const value = prices.length % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;
      if (Math.abs(value - price) > unit * 12) continue;
      const last = tests.at(-1)!.confirmed;
      const score = tests.length * 3 + Math.min(4, tests.reduce((s, t) => s + t.reaction, 0) / tests.length) + (last - start) / bars.length - Math.abs(value - price) / unit * .1;
      candidates.push({ value, lo: prices[0] - unit * .05, hi: prices.at(-1)! + unit * .05, touches: tests.length, first: tests[0].index, confirmed: tests[minimum - 1].confirmed, last, score, side });
    }
  }
  // Repeated reactions outrank proximity. Do not print adjacent weak duplicates.
  for (const level of candidates.sort((a, b) => b.score - a.score || b.last - a.last || a.value - b.value)) {
    if (result.levels.filter(l => l.side === level.side).length >= maximum) continue;
    if (result.levels.some(l => level.lo <= l.hi + unit * .5 && level.hi >= l.lo - unit * .5)) continue;
    result.levels.push(level);
  }
  result.levels.sort((a, b) => a.value - b.value);
  if (!result.levels.length) result.notice = 'filtered';
  return result;
}

export const SUPPORT_RESISTANCE_DEF: IndicatorDef = {
  id: 'auto_key_levels', category: 'sr', pane: 'overlay', fmt: 'price', fixedPane: true,
  keywords: 'support resistance horizontal levels zones price pivots supports сопротивления поддержки зоны горизонтальные уровни Auto Key Levels',
  params: [num('srLookback', 500, 30, 5000), num('srStrength', 5, 1, 50), num('srMinTouches', 2, 2, 20), num('srZoneAtr', .75, .1, 2, .05), num('srReactionAtr', 1, .5, 5, .1), num('srMaxLevels', 3, 1, 8),
    bool('srShowSupport'), bool('srShowResistance'), bool('srShowLabels'), bool('srShowZones'), color('srColorSupport', '#089981'), color('srColorResistance', '#f23645'), num('srLineWidth', 1.5, 1, 4, .5)],
  styleParams: ['srColorSupport', 'srColorResistance', 'srLineWidth'], title: () => 'Support and resistance',
  compute(cs, p, env): IndResult {
    const interval = env?.intervalMs ?? 0, now = Date.now() + (env?.flow?.wallShiftMs ?? 0);
    const end = cs.length && interval > 0 && cs.at(-1)!.t + interval > now ? cs.length - 2 : cs.length - 1;
    const result = supportResistance(cs, p, end);
    const levels: LevelSpec[] = result.levels.map((level, i) => ({ value: level.value, fromIndex: level.first, scale: false, flag: false,
      styleKey: `sr:${level.side}:${level.value.toPrecision(10)}`, name: `ind.sr.${level.side}`, color: S(p, level.side === 'support' ? 'srColorSupport' : 'srColorResistance'), width: N(p, 'srLineWidth'),
      customDraw: true, label: String(i) }));
    return { plots: [], levels, extra: result };
  },
  legendTip(res, _p, locale) {
    const result = res.extra as SupportResistanceResult, L = srLabels(locale);
    if (result.notice) return L[result.notice];
    return `${L.support}: ${result.levels.filter(l => l.side === 'support').length}. ${L.resistance}: ${result.levels.filter(l => l.side === 'resistance').length}.`;
  },
  drawExtra(sc, p, res) {
    const result = res?.extra as SupportResistanceResult | undefined; if (!result) return;
    const { ctx } = sc, L = srLabels(sc.options.locale); ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.font = `12px ${sc.options.fontFamily || 'Arial'}`;
    if (result.notice) {
      ctx.fillStyle = sc.theme.textMuted; const words = L[result.notice].split(' '); let line = '', y = 42;
      for (const word of words) { if (line && ctx.measureText(line + ' ' + word).width > sc.paneWidth - 24) { ctx.fillText(line, 12, y); line = word; y += 16; } else line += (line ? ' ' : '') + word; }
      if (line) ctx.fillText(line, 12, y); ctx.restore(); return;
    }
    const labels: { y: number; text: string; color: string }[] = [];
    for (const level of res?.levels ?? []) {
      const original = result.levels[Number(level.label)]; if (!original || level.hidden) continue;
      const y = sc.y(level.value), x = Math.max(0, sc.x(level.fromIndex ?? 0)); if (y < 0 || y > sc.paneHeight || x > sc.paneWidth) continue;
      if (p.srShowZones) { ctx.fillStyle = level.color; ctx.globalAlpha = .08; const top = sc.y(original.hi), bottom = sc.y(original.lo); ctx.fillRect(x, top, sc.paneWidth - x, Math.max(1, bottom - top)); ctx.globalAlpha = 1; }
      ctx.strokeStyle = level.color; ctx.lineWidth = level.width ?? 1.5; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(sc.paneWidth, y); ctx.stroke();
      if (p.srShowLabels) {
        const magnitude = Math.abs(level.value), precision = Math.min(inferPrecision(sc.candles), magnitude >= 1 || magnitude === 0 ? 4 : Math.min(8, Math.max(3, Math.ceil(-Math.log10(magnitude)) + 3)));
        const priceText = magnitude > 0 && magnitude < 1e-7 ? level.value.toExponential(3) : formatPrice(level.value, precision, sc.options.locale);
        labels.push({ y, text: `${L[original.side]} · ${priceText} · ${L.touches}: ${original.touches}`, color: level.color });
      }
    }
    let previousY = sc.paneHeight + 20;
    for (const label of labels.sort((a, b) => b.y - a.y)) {
      const y = Math.min(previousY - 18, Math.max(18, label.y - 4)); if (y < 14) continue; previousY = y;
      const width = Math.min(sc.paneWidth - 16, ctx.measureText(label.text).width + 10);
      ctx.fillStyle = sc.theme.bg; ctx.globalAlpha = .94; ctx.fillRect(sc.paneWidth - width - 4, y - 14, width, 17); ctx.globalAlpha = 1;
      ctx.fillStyle = label.color; ctx.textAlign = 'right'; ctx.fillText(label.text, sc.paneWidth - 8, y, sc.paneWidth - 24);
    }
    ctx.restore();
  },
  alertLevels: res => (res.levels ?? []).filter(l => !l.hidden).map(l => l.value),
};
