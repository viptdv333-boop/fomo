import type { Candle } from '../types';
import type { IndicatorDef, IndResult, LevelSpec, Params } from './registry';
import { pivotHighLow } from './classic-extra-defs';
import { bool, color, N, num, S } from './selected-common';
import { formatPrice, inferPrecision } from '../format';

export interface PriceTurn { index: number; confirmed: number; value: number }
export interface PriceLevel { value: number; touches: number; confirmed: number; side: 'support' | 'resistance' }
export interface SupportResistanceResult { levels: PriceLevel[]; turns: PriceTurn[]; searched: number; notice?: 'history' | 'turns' | 'filtered' | 'hidden' }
export const srLabels = (locale: string) => locale.startsWith('en') ? {
  name: 'Support and resistance', support: 'Support', resistance: 'Resistance', touches: 'turns',
  history: 'Not enough closed candles. Load more history or lower the sensitivity.', turns: 'No confirmed price turns yet. Lower the sensitivity or increase the lookback.',
  filtered: 'No levels meet the selected number of turns. Lower the minimum or increase the merge distance.', hidden: 'Enable support or resistance to show levels.',
} : /^(zh|cn)/.test(locale) ? {
  name: '支撑与阻力', support: '支撑', resistance: '阻力', touches: '次反转',
  history: '已收盘K线不足，请加载更多历史数据或降低灵敏度。', turns: '尚无已确认的价格反转，请降低灵敏度或增加回看范围。',
  filtered: '没有符合反转次数要求的价位，请减少次数或增加合并距离。', hidden: '请启用支撑或阻力以显示价位。',
} : {
  name: 'Поддержки и сопротивления', support: 'Поддержка', resistance: 'Сопротивление', touches: 'разворотов',
  history: 'Недостаточно закрытых свечей. Загрузите историю или уменьшите чувствительность.', turns: 'Подтверждённых разворотов пока нет. Уменьшите чувствительность или увеличьте глубину поиска.',
  filtered: 'Нет уровней с выбранным числом разворотов. Уменьшите минимум или увеличьте расстояние объединения.', hidden: 'Включите показ поддержек или сопротивлений.',
};

/** Price-only horizontal levels. No volume, external history or fabricated extrema. */
export function supportResistance(cs: Candle[], p: Params, lastClosed = cs.length - 1): SupportResistanceResult {
  const strength = Math.max(1, Math.floor(N(p, 'srStrength'))), count = Math.max(1, Math.floor(N(p, 'srLookback')));
  const end = Math.min(cs.length - 1, lastClosed), start = Math.max(0, end - count + 1), bars = cs.slice(start, end + 1);
  const result: SupportResistanceResult = { levels: [], turns: [], searched: bars.length };
  if (!p.srShowSupport && !p.srShowResistance) return { ...result, notice: 'hidden' };
  if (bars.length < strength * 2 + 1) return { ...result, notice: 'history' };
  const { high, low } = pivotHighLow(bars, strength, strength);
  for (let i = strength; i < bars.length - strength; i++) {
    for (const value of [low[i], high[i]]) if (Number.isFinite(value)) result.turns.push({ index: start + i, confirmed: start + i + strength, value });
  }
  if (!result.turns.length) return { ...result, notice: 'turns' };
  const price = bars[bars.length - 1].c;
  const distance = Math.max(Math.abs(price) * N(p, 'srMergePct') / 100, Math.abs(price) * 1e-12);
  const clusters: { turns: PriceTurn[]; sum: number; min: number; max: number }[] = [];
  for (const turn of [...result.turns].sort((a, b) => a.value - b.value)) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(turn.value - last.sum / last.turns.length) <= distance && turn.value - last.min <= distance * 2) { last.turns.push(turn); last.sum += turn.value; last.max = turn.value; }
    else clusters.push({ turns: [turn], sum: turn.value, min: turn.value, max: turn.value });
  }
  const minimum = Math.max(1, Math.floor(N(p, 'srMinTouches'))), maximum = Math.max(1, Math.floor(N(p, 'srMaxLevels')));
  const candidates: PriceLevel[] = clusters.flatMap(cluster => {
    const turns = [...new Map(cluster.turns.map(turn => [turn.index, turn])).values()].sort((a, b) => a.index - b.index);
    if (turns.length < minimum) return [];
    const value = turns.reduce((sum, turn) => sum + turn.value, 0) / turns.length;
    return [{ value, touches: turns.length, confirmed: turns[minimum - 1].confirmed, side: value <= price ? 'support' : 'resistance' }];
  });
  for (const side of ['support', 'resistance'] as const) {
    if (!p[side === 'support' ? 'srShowSupport' : 'srShowResistance']) continue;
    // The nearest qualifying levels are visible first; strength breaks distance ties.
    result.levels.push(...candidates.filter(c => c.side === side).sort((a, b) => Math.abs(a.value - price) - Math.abs(b.value - price) || b.touches - a.touches).slice(0, maximum));
  }
  if (!result.levels.length) result.notice = 'filtered';
  return result;
}

export const SUPPORT_RESISTANCE_DEF: IndicatorDef = {
  id: 'auto_key_levels', category: 'sr', pane: 'overlay', fmt: 'price', fixedPane: true,
  keywords: 'support resistance horizontal levels price pivots supports сопротивления поддержки горизонтальные уровни Auto Key Levels',
  params: [num('srLookback', 500, 30, 5000), num('srStrength', 5, 1, 50), num('srMinTouches', 1, 1, 20), num('srMergePct', .15, 0, 5, .01), num('srMaxLevels', 3, 1, 8),
    bool('srShowSupport'), bool('srShowResistance'), bool('srShowLabels'), color('srColorSupport', '#089981'), color('srColorResistance', '#f23645'), num('srLineWidth', 1.5, 1, 4, .5)],
  styleParams: ['srColorSupport', 'srColorResistance', 'srLineWidth'], title: () => 'Support and resistance',
  compute(cs, p, env): IndResult {
    const interval = env?.intervalMs ?? 0, now = Date.now() + (env?.flow?.wallShiftMs ?? 0);
    const end = cs.length && interval > 0 && cs.at(-1)!.t + interval > now ? cs.length - 2 : cs.length - 1;
    const result = supportResistance(cs, p, end);
    const levels: LevelSpec[] = result.levels.map((level, i) => ({ value: level.value, fromIndex: level.confirmed, scale: true, flag: false,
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
    const counters = { support: 0, resistance: 0 };
    for (const level of res?.levels ?? []) {
      const original = result.levels[Number(level.label)]; if (!original || level.hidden) continue;
      const y = sc.y(level.value), x = Math.max(0, sc.x(level.fromIndex ?? 0)); if (y < 0 || y > sc.paneHeight || x > sc.paneWidth) continue;
      ctx.strokeStyle = level.color; ctx.lineWidth = level.width ?? 1.5; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(sc.paneWidth, y); ctx.stroke();
      if (p.srShowLabels) { const number = ++counters[original.side], magnitude = Math.abs(level.value);
        const precision = Math.min(inferPrecision(sc.candles), magnitude >= 1 || magnitude === 0 ? 4 : Math.min(8, Math.max(3, Math.ceil(-Math.log10(magnitude)) + 3)));
        const priceText = magnitude > 0 && magnitude < 1e-7 ? level.value.toExponential(3) : formatPrice(level.value, precision, sc.options.locale);
        const text = `${L[original.side]} ${number} · ${priceText} · ${L.touches}: ${original.touches}`;
        ctx.fillStyle = level.color; ctx.textAlign = 'right'; ctx.fillText(text, sc.paneWidth - 8, y - 4); }
    }
    ctx.restore();
  },
  alertLevels: res => (res.levels ?? []).filter(l => !l.hidden).map(l => l.value),
};
