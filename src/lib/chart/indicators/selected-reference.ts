/** Public built-in source + official settings screenshots; presentation metadata only. */
export const SELECTED_REFERENCE: Record<string, { name: string; shortTitle: string; precision?: number; inputs: string[]; plotLabels?: Record<string, string> }> = {
  adl: { name: 'Accum/Dist', shortTitle: 'Accum/Dist', inputs: [], plotLabels: { 'Accum/Dist': 'Accumulation/Distribution' } },
  auto_key_levels: { name: 'ind.auto_key_levels.name', shortTitle: 'Support and resistance', inputs: [] },
  auto_pitchfork: { name: 'Auto Pitchfork', shortTitle: 'Auto Pitchfork', inputs: [] },
  auto_trendlines: { name: 'Auto Trendlines', shortTitle: 'Auto Trendlines', inputs: ['barsBreakout', 'trendSize', 'showPivots'] },
  adr: { name: 'ADR', shortTitle: 'ADR', inputs: ['length'] },
  bb_percent: { name: 'BB %b', shortTitle: 'BB %b', precision: 2, inputs: ['length', 'source', 'stdDev'], plotLabels: { 'BB %b': 'Bollinger Bands %b' } },
  chaikin: { name: 'Chaikin Osc', shortTitle: 'Chaikin Osc', inputs: ['fastLength', 'slowLength'], plotLabels: { 'Chaikin Oscillator': 'Chaikin Oscillator' } },
  cvi: { name: 'CVI', shortTitle: 'CVI', inputs: ['breadthExchange'] },
  moon_phases: { name: 'Moon Phases', shortTitle: 'Moon Phases', inputs: ['colorWaxing', 'colorWaning'] },
  movingavg_cross: { name: 'MovingAvg Cross', shortTitle: 'MovingAvg Cross', inputs: ['length', 'confirmBars'] },
  smi: { name: 'SMI', shortTitle: 'SMI', inputs: ['smiK', 'smiD', 'smiEma'] },
  tema: { name: 'TEMA', shortTitle: 'TEMA', inputs: ['length'] },
  tsi: { name: 'TSI', shortTitle: 'TSI', precision: 4, inputs: ['longLength', 'shortLength', 'signalLength'], plotLabels: { TSI: 'True Strength Index' } },
  alligator: { name: 'Alligator', shortTitle: 'Alligator', inputs: ['jawLength', 'teethLength', 'lipsLength', 'jawOffset', 'teethOffset', 'lipsOffset'] },
};
export const isSelectedReference = (id: string) => Object.prototype.hasOwnProperty.call(SELECTED_REFERENCE, id);
