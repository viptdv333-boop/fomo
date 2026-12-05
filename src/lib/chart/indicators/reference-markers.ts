import type { SeriesContext } from '../types';
import type { MarkerStyle } from '../contracts';
/** Pane-space marker painter: visible/shape/size/location/color are all live Style controls. */
export function paintReferenceMarker(sc: SeriesContext, index: number, style: MarkerStyle, price?: number, text?: string) {
  if (style.visible === false || index < sc.from || index > sc.to) return;
  const c = sc.candles[index]; if (!c) return;
  const ctx = sc.ctx, r = [2, 3, 5, 7, 9][Math.max(0, Math.min(4, Math.round(style.size ?? 3) - 1))], location = style.location ?? 'abovebar';
  const x = sc.x(index), y = location === 'top' ? r + 3 : location === 'bottom' ? sc.paneHeight - r - 3 : location === 'belowbar' ? sc.y(c.l) + r + 8 : location === 'abovebar' ? sc.y(c.h) - r - 8 : sc.y(price ?? c.c);
  if (!Number.isFinite(x + y)) return;
  ctx.save(); ctx.strokeStyle = style.color ?? '#2962ff'; ctx.fillStyle = style.color ?? '#2962ff'; ctx.lineWidth = 1.5; ctx.beginPath();
  const shape = style.shape ?? 'circle';
  if (shape === 'circle') ctx.arc(x, y, r, 0, Math.PI * 2);
  else if (shape === 'square') ctx.rect(x - r, y - r, r * 2, r * 2);
  else if (shape === 'diamond') { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); }
  else if (shape === 'cross' || shape === 'xcross') {
    if (shape === 'cross') { ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); }
    else { ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); }
    ctx.stroke();
  } else {
    const sign = shape === 'triangleup' || shape === 'arrowup' ? 1 : -1;
    ctx.moveTo(x, y - sign * r); ctx.lineTo(x - r, y + sign * r); ctx.lineTo(x + r, y + sign * r); ctx.closePath();
    if (shape === 'arrowup' || shape === 'arrowdown') { ctx.fill(); ctx.beginPath(); ctx.rect(x - r / 3, y + sign * r, 2 * r / 3, sign * r * 1.5); }
  }
  if (shape !== 'cross' && shape !== 'xcross') ctx.fill();
  if (text) { ctx.font = '11px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = location === 'belowbar' ? 'top' : 'bottom'; ctx.fillText(text, x, y + (location === 'belowbar' ? r * 3 : -r * 3)); }
  ctx.restore();
}
