import type { IndicatorDef, IndResult, Params } from './registry';
import type { Candle, SeriesContext } from '../types';
import { adLine, adr, alligator, bollingerPercent, chaikin, cumulativeVolumeIndex, moonSeries, movingAvgCross, stochasticMomentum, tema, trueStrength, type CrossOrder, type MoonEvent } from './selected-math';
import { bool, color, line, N, num, prices, S, sel, source, TF_PARAMS, timeIndex, withTimeframe } from './selected-common';
import { rgba } from '../orderflow/vpdraw';
import { AUTO_STRUCTURE_DEFS } from './auto-structure';
import { AUTO_LEVELS_DEF } from './auto-levels';

const zero = () => [{ value: 0, color: '#787b86', dashed: true, name: 'ind.sel.zero' }];
const colors = [color('color', '#2962ff')];
const noVolume = (cs: Candle[]) => cs.some(c => c.v > 0) ? undefined : 'ind.selected.noVolume';
const tfGroups = { calcTimeframe: 'ind.sel.calculation', waitClose: 'ind.sel.calculation' };
const tf = (definition: IndicatorDef): IndicatorDef => {
  const compute = definition.compute;
  return { ...definition, usesPivotData: true, params: [...definition.params, ...TF_PARAMS], paramGroup: { ...definition.paramGroup, ...tfGroups },
    compute: (cs, p, env) => withTimeframe(cs, p, env, data => compute(data, p, env)) };
};

const ADL = tf({ id: 'adl', category: 'volume', pane: 'own', fmt: 'vol', params: [color('color', '#999915')],
  keywords: 'accumulation distribution adl накопление распределение', title: () => 'Accum/Dist',
  compute: (cs, p) => ({ plots: [line('Accum/Dist', adLine(cs), S(p, 'color'))], error: noVolume(cs) }) });
const ADR = tf({ id: 'adr', category: 'volatility', pane: 'own', fmt: 'price', params: [num('length', 14), color('color', '#2962ff')],
  keywords: 'average daily range adr средний дневной диапазон', title: p => `ADR ${N(p, 'length')}`,
  compute: (cs, p) => ({ plots: [line('ADR', adr(cs, N(p, 'length')), S(p, 'color'))] }) });
const BBP = tf({ id: 'bb_percent', category: 'volatility', pane: 'own', fmt: 'osc', params: [num('length', 20), source(), num('stdDev', 2, .001, 50, .1), ...colors],
  keywords: 'bollinger bands percent b %b боллинджер', title: p => `BB %b ${N(p, 'length')} ${N(p, 'stdDev')}`,
  compute(cs, p) { return { plots: [line('BB %b', bollingerPercent(prices(cs, p), N(p, 'length'), N(p, 'stdDev')), S(p, 'color'))],
    levels: [1, .5, 0].map((value, i) => ({ value, color: ['rgba(242,54,69,.5)', 'rgba(41,98,255,.5)', 'rgba(8,153,129,.5)'][i], dashed: true, name: ['ind.sel.overbought', 'ind.sel.middle', 'ind.sel.oversold'][i] })),
    bands: [{ lo: 0, hi: 1, loLevel: 2, hiLevel: 0, color: 'rgba(41,98,255,.10)' }],
    fills: [{ a: new Float64Array(cs.length).fill(100), b: new Float64Array(cs.length).fill(1), color: 'rgba(242,54,69,.10)', name: 'ind.sel.overbought' },
      { a: new Float64Array(cs.length).fill(0), b: new Float64Array(cs.length).fill(-100), color: 'rgba(8,153,129,.10)', name: 'ind.sel.oversold' }] }; } });
const CHAIKIN = tf({ id: 'chaikin', category: 'volume', pane: 'own', fmt: 'vol', params: [num('fastLength', 3), num('slowLength', 10), color('color', '#ec407a')],
  keywords: 'chaikin oscillator чайкин', title: p => `Chaikin Osc ${N(p, 'fastLength')} ${N(p, 'slowLength')}`,
  compute: (cs, p) => ({ plots: [line('Chaikin Oscillator', chaikin(cs, N(p, 'fastLength'), N(p, 'slowLength')), S(p, 'color'))], levels: zero(), error: noVolume(cs) }) });
const TEMA = tf({ id: 'tema', category: 'ma', pane: 'overlay', fmt: 'price', params: [num('length', 9), ...colors],
  keywords: 'triple ema tema тройная экспоненциальная', title: p => `TEMA ${N(p, 'length')}`,
  compute: (cs, p) => ({ plots: [line('TEMA', tema(cs.map(c => c.c), N(p, 'length')), S(p, 'color'))] }) });
const TSI = tf({ id: 'tsi', category: 'momentum', pane: 'own', fmt: 'osc', params: [num('longLength', 25), num('shortLength', 13), num('signalLength', 13), ...colors, color('colorSignal', '#e91e63')],
  keywords: 'true strength index tsi сила импульса', title: p => `TSI ${N(p, 'longLength')} ${N(p, 'shortLength')} ${N(p, 'signalLength')}`,
  compute(cs, p) { const r = trueStrength(cs.map(c => c.c), N(p, 'longLength'), N(p, 'shortLength'), N(p, 'signalLength'));
    return { plots: [line('TSI', r.tsi, S(p, 'color')), line('Signal', r.signal, S(p, 'colorSignal'))], levels: zero() }; } });
const SMI = tf({ id: 'smi', category: 'momentum', pane: 'own', fmt: 'osc',
  params: [num('smiK', 10, 1, 15000), num('smiD', 3, 1, 4999), num('smiEma', 3, 1, 4999), ...colors, color('colorSignal', '#ff9800'), bool('smiGradient')],
  keywords: 'stochastic momentum index smi стохастический импульс', title: p => `SMI ${N(p, 'smiK')} ${N(p, 'smiD')} ${N(p, 'smiEma')}`,
  compute(cs, p) { const r = stochasticMomentum(cs, N(p, 'smiK'), N(p, 'smiD'), N(p, 'smiEma'));
    return { plots: [line('SMI', r.smi, S(p, 'color')), line('SMI-based EMA', r.signal, S(p, 'colorSignal'))],
      levels: [40, 0, -40].map((value, i) => ({ value, color: '#787b86', dashed: true, name: ['ind.sel.overbought', 'ind.sel.middle', 'ind.sel.oversold'][i] })),
      bands: [{ lo: -40, hi: 40, loLevel: 2, hiLevel: 0, color: 'rgba(41,98,255,.10)' }] }; },
  drawExtra(sc, p, res) {
    if (!res || p.smiGradient === false) return;
    const { ctx } = sc, data = res.plots[0]?.data;
    if (!data) return;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, sc.paneWidth, sc.paneHeight); ctx.clip();
    for (const [levelIndex, direction, c] of [[0, 1, '#4caf4f'], [2, -1, '#f23645']] as const) {
      if (res.levels?.[levelIndex]?.hidden) continue;
      const boundary = res.levels?.[levelIndex]?.value ?? direction * 40;
      const gradient = ctx.createLinearGradient(0, sc.y(boundary), 0, sc.y(direction * 120));
      gradient.addColorStop(0, rgba(c, 0)); gradient.addColorStop(1, rgba(c, .5)); ctx.fillStyle = gradient;
      for (let i = Math.max(1, sc.from); i <= sc.to; i++) {
        if (!Number.isFinite(data[i - 1]) || !Number.isFinite(data[i])) continue;
        if (direction * (data[i - 1] - boundary) <= 0 && direction * (data[i] - boundary) <= 0) continue;
        ctx.beginPath(); ctx.moveTo(sc.x(i - 1), sc.y(boundary));
        ctx.lineTo(sc.x(i - 1), sc.y(direction > 0 ? Math.max(boundary, data[i - 1]) : Math.min(boundary, data[i - 1])));
        ctx.lineTo(sc.x(i), sc.y(direction > 0 ? Math.max(boundary, data[i]) : Math.min(boundary, data[i])));
        ctx.lineTo(sc.x(i), sc.y(boundary)); ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
  } });
const ALLIGATOR = tf({ id: 'alligator', category: 'trend', pane: 'overlay', fmt: 'price',
  params: [num('jawLength', 13), num('teethLength', 8), num('lipsLength', 5), num('jawOffset', 8, -500, 500), num('teethOffset', 5, -500, 500), num('lipsOffset', 3, -500, 500), color('colorJaw', '#2962ff'), color('colorTeeth', '#e91e63'), color('colorLips', '#66bb6a')],
  keywords: 'bill williams alligator smma аллигатор вильямс', title: p => `Alligator ${N(p, 'jawLength')} ${N(p, 'teethLength')} ${N(p, 'lipsLength')}`,
  compute(cs, p) { const r = alligator(cs, N(p, 'jawLength'), N(p, 'teethLength'), N(p, 'lipsLength'));
    return { plots: [line('Jaw', r.jaw, S(p, 'colorJaw'), N(p, 'jawOffset')), line('Teeth', r.teeth, S(p, 'colorTeeth'), N(p, 'teethOffset')), line('Lips', r.lips, S(p, 'colorLips'), N(p, 'lipsOffset'))] }; } });
function drawOrders(sc: SeriesContext, orders: CrossOrder[], p: Params) {
  const { ctx } = sc; ctx.save(); ctx.font = '600 10px system-ui'; ctx.textAlign = 'center';
  for (const order of orders) {
    const i = order.fill; if (i < sc.from || i > sc.to) continue;
    const x = sc.x(i), y = sc.y(sc.candles[i].o), dir = order.side;
    ctx.fillStyle = S(p, dir > 0 ? 'colorLong' : 'colorShort');
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 4, y + dir * 8); ctx.lineTo(x + 4, y + dir * 8); ctx.closePath(); ctx.fill();
    ctx.textBaseline = dir > 0 ? 'top' : 'bottom'; ctx.fillText(dir > 0 ? 'MACrossLE' : 'MACrossSE', x, y + dir * 10);
  }
  ctx.restore();
}
const MACROSS: IndicatorDef = { id: 'movingavg_cross', category: 'trend', pane: 'overlay', fmt: 'price',
  params: [num('length', 9), num('confirmBars', 1, 1, 100), bool('showSignals'), color('colorLong', '#2962ff'), color('colorShort', '#f23645')],
  keywords: 'movingavg cross strategy moving average confirm bars пересечение стратегия', title: p => `MovingAvg Cross ${N(p, 'length')} ${N(p, 'confirmBars')}`,
  compute(cs, p) { const r = movingAvgCross(cs, N(p, 'length'), N(p, 'confirmBars')); return { plots: [], extra: r.orders }; },
  styleParams: ['colorLong', 'colorShort'], drawTop: (sc, p, res) => { if (p.showSignals !== false) drawOrders(sc, (res?.extra ?? []) as CrossOrder[], p); } };
type MoonDraw = ReturnType<typeof moonSeries>;
const MOON: IndicatorDef = { id: 'moon_phases', category: 'other', pane: 'overlay', fmt: 'osc', fixedPane: true,
  params: [color('colorWaxing', '#2962ff'), color('colorWaning', '#ffffff')],
  styleParams: ['colorWaxing', 'colorWaning'], keywords: 'moon phases lunar new full фазы луны новолуние полнолуние', title: () => 'Moon Phases',
  compute(cs, _p, env) {
    if ((env?.intervalMs ?? 0) >= 28 * 86400_000) return { plots: [], error: 'ind.selected.moonTf' };
    return { plots: [], extra: moonSeries(cs, env?.intervalMs || 86400_000, env?.flow?.wallShiftMs ?? 0) };
  },
  drawExtra(sc, p, res) {
    const r = res?.extra as MoonDraw | undefined; if (!r) return;
    const { ctx } = sc; ctx.save();
    for (let i = sc.from; i <= sc.to; i++) {
      ctx.fillStyle = rgba(S(p, r.phases[i] === 1 ? 'colorWaxing' : 'colorWaning'), .05);
      ctx.fillRect(sc.x(i) - sc.barSpacing / 2, 0, sc.barSpacing + .5, sc.paneHeight);
    }
    ctx.restore();
  },
  drawTop(sc, p, res) {
    const r = res?.extra as MoonDraw | undefined; if (!r) return;
    const { ctx } = sc; ctx.save();
    for (const event of r.events) {
      const i = event.index; if (i < sc.from || i > sc.to) continue;
      ctx.fillStyle = rgba(S(p, event.full ? 'colorWaning' : 'colorWaxing'), .5);
      ctx.beginPath(); ctx.arc(sc.x(i), sc.y(event.full ? sc.candles[i].l : sc.candles[i].h) + (event.full ? 14 : -14), 5, 0, 2 * Math.PI); ctx.fill();
    }
    ctx.restore();
  } };
const CVI: IndicatorDef = { id: 'cvi', category: 'volume', pane: 'own', fmt: 'vol', usesPivotData: true, params: [sel('breadthExchange', 'MOEX', ['MOEX', 'NYSE', 'NASDAQ', 'AMEX', 'ARCX', 'US Total', 'DJ']), ...colors],
  keywords: 'cumulative volume index market breadth cvi кумулятивный индекс объема ширина рынка', title: () => 'CVI · MOEX shares · D',
  compute(cs, p, env): IndResult {
    if (S(p, 'breadthExchange') !== 'MOEX') return { plots: [], error: 'ind.selected.breadthExchangeUnavailable' };
    if (!env?.pivotData || (env.intervalMs ?? 0) > 86400_000) return { plots: [], error: 'ind.selected.breadthDaily' };
    const data = env.pivotData.readBreadth(Math.min(Date.now(), cs[cs.length - 1].t + env.intervalMs));
    if (!data.days.length) return { plots: [], pending: data.pending, error: data.error };
    const days = cumulativeVolumeIndex(data.days), values = new Float64Array(cs.length).fill(NaN); let j = -1;
    // Daily breadth is known only after the session closes. Intraday charts show the last completed day.
    for (let i = 0; i < cs.length; i++) {
      const cutoff = cs[i].t + env.intervalMs;
      while (j + 1 < days.length && days[j + 1].t + 86400_000 <= cutoff) j++;
      if (j >= 0) values[i] = days[j].value;
    }
    return { plots: [line('CVI', values, S(p, 'color'))] };
  } };
export const SELECTED_DEFS: IndicatorDef[] = [ADL, AUTO_LEVELS_DEF, ...AUTO_STRUCTURE_DEFS, ADR, BBP, CHAIKIN, CVI, MOON, MACROSS, SMI, TEMA, TSI, ALLIGATOR];
