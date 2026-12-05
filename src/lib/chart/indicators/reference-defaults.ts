import { getIndicatorDef, sanitizeParams, type Params } from './registry';
import type { IndicatorStyle } from '../contracts';
import { sanitizeStyle } from './style';
import { isSelectedReference } from './selected-reference';
const prefix = 'fomo-reference-indicator-defaults-v1:';
/** Applied only on Add; restoring existing layouts never substitutes user defaults. */
export function readReferenceDefaults(id: string): { params: Params; style?: IndicatorStyle } | undefined {
  if (!isSelectedReference(id) || typeof localStorage === 'undefined') return;
  try { const def = getIndicatorDef(id), value = JSON.parse(localStorage.getItem(prefix + id) ?? 'null'); if (!def || !value || typeof value !== 'object' || !value.params || typeof value.params !== 'object') return; if (id === 'auto_key_levels' && value.params.srLookback === undefined) return; return { params: sanitizeParams(def, value.params), style: sanitizeStyle(value.style) }; } catch { return; }
}
export function saveReferenceDefaults(id: string, params: Params, style?: IndicatorStyle): boolean {
  if (!isSelectedReference(id) || typeof localStorage === 'undefined') return false;
  try { const def = getIndicatorDef(id); if (!def) return false; localStorage.setItem(prefix + id, JSON.stringify({ params: sanitizeParams(def, params), style: sanitizeStyle(style) })); return true; } catch { return false; }
}
