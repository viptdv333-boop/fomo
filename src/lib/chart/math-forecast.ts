import type { Candle } from './types';
export const MATH_BOT_ID = 'math_route';
export interface MathPoint { step: number; median: number; low: number; high: number }
export interface MathRequest {
  source: string; ticker: string; seconds: number; horizon: number; history: number; adjusted: boolean;
  bars: Candle[]; // UTC milliseconds, CLOSED bars only
}
export interface MathCalculation {
  modelVersion: string; points: MathPoint[]; direction: string;
  probabilities: {p_up: number; p_down: number; p_flat: number};
  observations: number; trajectoryCount: number; probabilityKind: string; warnings: string[]; elapsedSeconds: number;
}
export interface MathForecast extends MathCalculation {
  id: string; scope: string; revision: string; source: string; ticker: string; seconds: number;
  horizon: number; history: number; adjusted: boolean; origin: number; originClose: number;
  issuedAt: number; requestedAt: number; inputHash: string; originPrice: number;
}
export interface MathScore {
  observed: number; eligible: number; lateBars: number; complete: boolean;
  maePercent: number | null; corridorCoverage: number | null; terminalDirectionCorrect: boolean | null;
}
export interface MathHistoryItem { forecast: MathForecast; score: MathScore }
export interface MathPacket {
  state: 'queued' | 'running' | 'ready'; forecast?: MathForecast; history: MathHistoryItem[];
  archived: number; error?: string;
}
export interface MathInput { key: string; scope: string; label: string; offsetMs: number; body: MathRequest }
export interface MathView { allowed: boolean; offsetMs: number; packet?: MathPacket; error?: string; selected?: string; selectedForecast?: MathForecast }

/** Ignore the open candle, including its changing OHLCV. Dates in requests are UTC. */
export function mathClosedBars(candles: Candle[], seconds: number, offsetMs: number, now = Date.now()): Candle[] {
  return candles.filter(c => c.t - offsetMs + seconds * 1000 <= now)
    .map(c => ({...c, t: c.t - offsetMs}));
}

/** Pointwise forecast verification. A bar already closed when publication finished is NOT a prediction. */
export function scoreMathForecast(f: MathForecast, closed: Candle[], now = Date.now()): MathScore {
  const at = closed.findIndex(c => c.t === f.origin);
  const empty: MathScore = {observed: 0, eligible: 0, lateBars: 0, complete: false, maePercent: null, corridorCoverage: null, terminalDirectionCorrect: null};
  if (at < 0) return empty;
  const future = closed.slice(at + 1, at + 1 + f.horizon);
  let error = 0, inside = 0;
  for (let i = 0; i < future.length; i++) {
    const c = future[i], p = f.points[i + 1];
    if (!p || c.t + f.seconds * 1000 > now) break;
    empty.observed++;
    if (c.t + f.seconds * 1000 <= f.issuedAt) {empty.lateBars++; continue;}
    empty.eligible++;
    error += Math.abs(c.c - p.median) / f.originPrice * 100;
    if (c.c >= p.low && c.c <= p.high) inside++;
    if (i + 1 === f.horizon) empty.terminalDirectionCorrect = Math.sign(c.c - f.originPrice) === Math.sign(p.median - f.originPrice);
  }
  empty.complete = empty.observed === f.horizon;
  if (empty.eligible) {empty.maePercent = error / empty.eligible; empty.corridorCoverage = inside / empty.eligible;}
  return empty;
}
