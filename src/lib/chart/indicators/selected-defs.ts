import type { IndicatorDef, IndResult } from './registry';
import type { Candle } from '../types';
import { adLine, adr, alligator, bollingerPercent, chaikin, cumulativeVolumeIndex, moonSeries, movingAvgCross, stochasticMomentum, tema, trueStrength, type CrossOrder } from './selected-math';
import { bool, color, line, N, num, prices, S, sel, source, TF_PARAMS, timeIndex, withTimeframe } from './selected-common';
import { rgba } from '../orderflow/vpdraw';
import { AUTO_STRUCTURE_DEFS } from './auto-structure';
import { AUTO_LEVELS_DEF } from './auto-levels';
import { SELECTED_REFERENCE } from './selected-reference';
import { paintReferenceMarker } from './reference-markers';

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
  keywords: 'bollinger bands percent b %b боллинджер', title: p => `BB %b ${N(p, 'length')} ${S(p, 'source')} ${N(p, 'stdDev')}`,
  compute(cs, p) { return { plots: [line('BB %b', bollingerPercent(prices(cs, p), N(p, 'length'), N(p, 'stdDev')), S(p, 'color'))],
    levels: [1, .5, 0].map((value, i) => ({ value, color: ['rgba(242,54,69,.5)', 'rgba(41,98,255,.5)', 'rgba(8,153,129,.5)'][i], dashed: true, name: ['ind.sel.overbought', 'ind.sel.middle', 'ind.sel.oversold'][i] })),
    bands: [{ lo: 0, hi: 1, loLevel: 2, hiLevel: 0, color: 'rgba(41,98,255,.10)' }],
    fills: [{ a: new Float64Array(cs.length).fill(100), b: new Float64Array(cs.length).fill(1), bLevel: 0, color: 'rgba(242,54,69,.10)', name: 'ind.ref.overboughtBackground' },
      { a: new Float64Array(cs.length).fill(0), aLevel: 2, b: new Float64Array(cs.length).fill(-100), color: 'rgba(8,153,129,.10)', name: 'ind.ref.oversoldBackground' }] }; } });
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
      levels: [40, 0, -40].map((value, i) => ({ value, color: i === 1 ? 'rgba(128,128,128,.5)' : '#787b86', dashed: true, name: ['ind.sel.overbought', 'ind.sel.middle', 'ind.sel.oversold'][i] })),
      bands: [{ lo: -40, hi: 40, loLevel: 2, hiLevel: 0, color: 'rgba(41,98,255,.10)' }],
      fills: [{ a: r.smi, b: new Float64Array(cs.length), color: 'rgba(76,175,79,.5)', gradient: { from: 120, to: 40, color2: 'rgba(76,175,80,0)' }, name: 'ind.ref.overboughtGradient', hidden: p.smiGradient === false },
        { a: r.smi, b: new Float64Array(cs.length), color: 'rgba(242,54,69,0)', gradient: { from: -40, to: -120, color2: 'rgba(242,54,69,.5)' }, name: 'ind.ref.oversoldGradient', hidden: p.smiGradient === false }] }; } });
const ALLIGATOR = tf({ id: 'alligator', category: 'trend', pane: 'overlay', fmt: 'price',
  params: [num('jawLength', 13), num('teethLength', 8), num('lipsLength', 5), num('jawOffset', 8, -500, 500), num('teethOffset', 5, -500, 500), num('lipsOffset', 3, -500, 500), color('colorJaw', '#2962ff'), color('colorTeeth', '#e91e63'), color('colorLips', '#66bb6a')],
  keywords: 'bill williams alligator smma аллигатор вильямс', title: p => `Alligator ${['jawLength', 'teethLength', 'lipsLength', 'jawOffset', 'teethOffset', 'lipsOffset'].map(k => N(p, k)).join(' ')}`,
  compute(cs, p) { const r = alligator(cs, N(p, 'jawLength'), N(p, 'teethLength'), N(p, 'lipsLength'));
    return { plots: [line('Jaw', r.jaw, S(p, 'colorJaw'), N(p, 'jawOffset')), line('Teeth', r.teeth, S(p, 'colorTeeth'), N(p, 'teethOffset')), line('Lips', r.lips, S(p, 'colorLips'), N(p, 'lipsOffset'))] }; } });
const MACROSS: IndicatorDef = { id: 'movingavg_cross', category: 'trend', pane: 'overlay', fmt: 'price',
  params: [num('length', 9), num('confirmBars', 1, 1, 100), bool('showSignals'), color('colorLong', '#2962ff'), color('colorShort', '#f23645')],
  keywords: 'movingavg cross strategy moving average confirm bars пересечение стратегия', title: p => `MovingAvg Cross ${N(p, 'length')} ${N(p, 'confirmBars')}`,
  compute(cs, p) { const r = movingAvgCross(cs, N(p, 'length'), N(p, 'confirmBars')); return { plots: [], extra: r.orders,
    markerStyles: { Long: { color: S(p, 'colorLong'), shape: 'arrowup', location: 'belowbar', size: 2, visible: p.showSignals !== false }, Short: { color: S(p, 'colorShort'), shape: 'arrowdown', location: 'abovebar', size: 2, visible: p.showSignals !== false } } }; },
  styleParams: ['colorLong', 'colorShort'], drawTop: (sc, _p, res) => {
    for (const order of (res?.extra ?? []) as CrossOrder[]) { const key = order.side > 0 ? 'Long' : 'Short'; const style = res?.markerStyles?.[key]; if (style) paintReferenceMarker(sc, order.fill, style, sc.candles[order.fill]?.o, order.side > 0 ? 'MACrossLE' : 'MACrossSE'); }
  } };
type MoonDraw = ReturnType<typeof moonSeries>;
const MOON: IndicatorDef = { id: 'moon_phases', category: 'other', pane: 'overlay', fmt: 'osc', fixedPane: true,
  params: [color('colorWaxing', '#2962ff'), color('colorWaning', '#ffffff')],
  styleParams: ['colorWaxing', 'colorWaning'], keywords: 'moon phases lunar new full фазы луны новолуние полнолуние', title: () => 'Moon Phases',
  compute(cs, p, env) {
    if ((env?.intervalMs ?? 0) >= 28 * 86400_000) return { plots: [], error: 'ind.selected.moonTf' };
    return { plots: [], extra: moonSeries(cs, env?.intervalMs || 86400_000, env?.flow?.wallShiftMs ?? 0),
      fills: [{ a: [], b: [], color: rgba(S(p, 'colorWaxing'), .05), name: 'ind.ref.moonBackground' }, { a: [], b: [], color: rgba(S(p, 'colorWaning'), .05), name: 'ind.ref.moonBackground' }], markerStyles: {
      'New Moon': { color: rgba(S(p, 'colorWaxing'), .5), shape: 'circle', location: 'abovebar', size: 3 },
      'Full Moon': { color: rgba(S(p, 'colorWaning'), .5), shape: 'circle', location: 'belowbar', size: 3 },
    } };
  },
  drawExtra(sc, p, res) {
    const r = res?.extra as MoonDraw | undefined; if (!r) return;
    const { ctx } = sc; ctx.save();
    for (let i = sc.from; i <= sc.to; i++) {
      const fill = res?.fills?.[r.phases[i] === 1 ? 0 : 1]; if (fill?.hidden) continue;
      ctx.fillStyle = fill?.color ?? rgba(S(p, r.phases[i] === 1 ? 'colorWaxing' : 'colorWaning'), .05);
      ctx.fillRect(sc.x(i) - sc.barSpacing / 2, 0, sc.barSpacing + .5, sc.paneHeight);
    }
    ctx.restore();
  },
  drawTop(sc, p, res) {
    const r = res?.extra as MoonDraw | undefined; if (!r) return;
    for (const event of r.events) { const style = res?.markerStyles?.[event.full ? 'Full Moon' : 'New Moon']; if (style) paintReferenceMarker(sc, event.index, style); }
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
for (const def of SELECTED_DEFS) def.reference = SELECTED_REFERENCE[def.id];
