'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '@/lib/i18n/client';
import type { PlotStyle } from '@/lib/chart/contracts';
import type { PlotShape } from '@/lib/chart/indicators/registry';
import { appDisplayScale } from '@/lib/app-display-scale';

/** Viewport-anchored, never clipped by the scrolling settings body. */
export default function ReferencePlotMenu({ name, width, dash, shape, update, glyph, shapes }: { name: string; width: number; dash: string; shape?: PlotShape; update: (patch: PlotStyle) => void; glyph: string; shapes: PlotShape[] }) {
  const { t } = useT(), button = useRef<HTMLButtonElement>(null), popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false), [pos, setPos] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => { const b = button.current?.getBoundingClientRect(), p = popup.current; if (!b || !p) return; const scale = appDisplayScale(), h = p.getBoundingClientRect().height, w = p.getBoundingClientRect().width; setPos({ left: Math.max(8, Math.min(b.right - w, innerWidth - w - 8)) / scale, top: Math.max(8, b.bottom + h + 4 < innerHeight ? b.bottom + 4 : b.top - h - 4) / scale }); };
    place(); window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!popup.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', outside); window.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('keydown', escape, true); };
  }, [open]);
  return <><button ref={button} type='button' className='ref-plot-trigger' aria-label={`${name}: ${t('ind.ref.lineOptions')}`} aria-expanded={open} onClick={() => setOpen(v => !v)}>{glyph}</button>
    {open && createPortal(<div className='tv3 ref-plot-portal'><div ref={popup} className='ref-ind-dialog ref-plot-popup' style={{ left: pos.left, top: pos.top }} role='group' aria-label={name}>
      <label>{t('ind.ref.thickness')}<select aria-label={`${name}: ${t('ind.ref.thickness')}`} value={width} onChange={e => update({ width: Number(e.target.value) })}>{[1, 2, 3, 4].map(v => <option key={v} value={v}>{v} px</option>)}</select></label>
      <label>{t('ind.ref.lineStyle')}<select aria-label={`${name}: ${t('ind.ref.lineStyle')}`} value={dash} onChange={e => update({ lineStyle: e.target.value as PlotStyle['lineStyle'] })}>{['solid', 'dashed', 'dotted'].map(s => <option key={s} value={s}>{t(`ind.sel.${s}`)}</option>)}</select></label>
      {shape && <label>{t('ind.ref.plotType')}<select aria-label={`${name}: ${t('ind.ref.plotType')}`} value={shape} onChange={e => update({ type: e.target.value as PlotShape })}>{shapes.map(s => <option key={s} value={s}>{t(`ind.ref.shape_${s}`)}</option>)}</select></label>}
    </div></div>, document.fullscreenElement ?? document.body)}
  </>;
}
