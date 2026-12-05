'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { IndicatorStyle, ParamValue, PlotStyle, LevelStyle, FillStyle, MarkerStyle } from '@/lib/chart/contracts';
import type { IndicatorsController, PlotDesc, LevelDesc } from '@/lib/chart/indicators/controller';
import { defaultParams, getIndicatorDef, type ParamDef, type PlotShape } from '@/lib/chart/indicators/registry';
import { SELECTED_REFERENCE } from '@/lib/chart/indicators/selected-reference';
import { cloneStyle } from '@/lib/chart/indicators/style';
import { rgba } from '@/lib/chart/orderflow/vpdraw';
import { saveReferenceDefaults } from '@/lib/chart/indicators/reference-defaults';
import { useT } from '@/lib/i18n/client';
import ColorPicker from './ColorPicker';
import SelectedIndicatorInputs from './SelectedIndicatorInputs';
import './reference-indicator-settings.css';
import ReferencePlotMenu from './ReferencePlotMenu';

const SHAPES: PlotShape[] = ['line', 'linebreak', 'step', 'stepbreak', 'stepdiamonds', 'histogram', 'cross', 'area', 'areabreak', 'columns', 'circles'];
const MARKERS: NonNullable<MarkerStyle['shape']>[] = ['circle', 'square', 'diamond', 'triangleup', 'triangledown', 'cross', 'xcross', 'arrowup', 'arrowdown'];
const LOCATIONS: NonNullable<MarkerStyle['location']>[] = ['abovebar', 'belowbar', 'top', 'bottom', 'absolute'];
const GROUPS = ['seconds', 'minutes', 'hours', 'days', 'weeks', 'months'] as const;
const MAX = [59, 59, 24, 366, 52, 12];
const GLYPH: Record<PlotShape, string> = { line: '╱', linebreak: '╱ ╱', step: '⌐', stepbreak: '⌐ ⌐', stepdiamonds: '⌐◇', histogram: '▁▥', cross: '＋', area: '◩', areabreak: '◩ ◩', columns: '▂▆', circles: '○' };

/** Dedicated built-in presentation. Every control edits the persisted instance used by the renderer. */
export default function ReferenceIndicatorSettings({ controller, uid, onClose }: { controller: IndicatorsController; uid: string; onClose: () => void }) {
  const { t } = useT();
  const [, force] = useState(0);
  useEffect(() => controller.subscribe(() => force(n => n + 1)), [controller]);
  useEffect(() => { if (controller.list().find(i => i.uid === uid)?.id === 'auto_key_levels') return controller.subscribeData(() => force(n => n + 1)); }, [controller, uid]);
  const inst = controller.list().find(i => i.uid === uid), def = inst && getIndicatorDef(inst.id);
  const initial = useRef(inst ? { params: { ...inst.params }, style: cloneStyle(inst.style) } : null);
  const panel = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<'inputs' | 'style' | 'visibility'>('inputs');
  const [defaultsOpen, setDefaultsOpen] = useState(false);
  const [defaultsError, setDefaultsError] = useState(false);
  const cancel = useCallback(() => {
    if (initial.current && controller.list().some(i => i.uid === uid)) controller.update(uid, { params: initial.current.params, style: initial.current.style ?? null });
    onClose();
  }, [controller, uid, onClose]);
  useEffect(() => { const prev = document.activeElement as HTMLElement | null; panel.current?.focus(); return () => prev?.focus?.(); }, []);
  useEffect(() => { if (!inst) onClose(); }, [inst, onClose]);
  if (!inst || !def) return null;
  const ref = SELECTED_REFERENCE[inst.id], params = inst.params, style = inst.style ?? {};
  const dialogName = ref.name.startsWith('ind.') ? t(ref.name) : ref.name;
  const desc = controller.describe(uid);
  const setParam = (key: string, value: ParamValue) => controller.update(uid, { params: { [key]: value } });
  const push = (patch: Partial<IndicatorStyle>) => controller.update(uid, { style: { ...style, ...patch } });
  const plot = (key: string, patch: PlotStyle) => push({ plots: { ...style.plots, [key]: { ...style.plots?.[key], ...patch } } });
  const level = (key: string, patch: LevelStyle) => push({ levels: { ...style.levels, [key]: { ...style.levels?.[key], ...patch } } });
  const fill = (key: string, patch: FillStyle) => push({ fills: { ...style.fills, [key]: { ...style.fills?.[key], ...patch } } });
  const marker = (key: string, patch: MarkerStyle) => push({ markers: { ...style.markers, [key]: { ...style.markers?.[key], ...patch } } });
  const label = (s: string) => s.startsWith('ind') ? t(s) : s;
  const heading = (key: string) => <h3>{t(`ind.ref.${key}`)}</h3>;
  const check = (name: ReactNode, value: boolean, update: (v: boolean) => void) => <label className='ref-check'><input type='checkbox' checked={value} onChange={e => update(e.target.checked)} />{name}</label>;
  const swatch = (color: string, update: (c: string) => void, name: string, stroke = false, width = 1, dash = 'solid') => <ColorPicker reference size={32} value={color} onChange={update} title={name} className={stroke ? 'ref-color ref-stroke-color' : 'ref-color'} labels={{ opacity: t('ind2.color.opacity'), custom: t('ind2.color.custom'), recent: t('ind2.color.recent') }}>
    {stroke ? <><span className='ref-swatch' style={{ backgroundColor: color }} /><span className='ref-stroke' style={{ borderTopColor: color, borderTopWidth: width, borderTopStyle: dash === 'dotted' ? 'dotted' : dash === 'dashed' ? 'dashed' : 'solid' }} /></> : undefined}
  </ColorPicker>;
  const number = (name: string, value: number, min: number, max: number, step: number | 'any', update: (v: number) => void) => <ReferenceNumber name={name} value={value} min={min} max={max} step={step} update={update} />;
  const paramRow = (p: ParamDef) => {
    const name = t(`ind.p.${p.key}`), value = params[p.key] ?? p.default;
    return <div className='ref-row ref-input-row' key={p.key}>
      {p.type === 'boolean' ? check(name, value === true, v => setParam(p.key, v)) : <><label>{name}</label>
        {p.type === 'number' ? number(name, Number(value), p.min, p.max, p.step, v => setParam(p.key, v)) : p.type === 'select' ? <select aria-label={name} value={String(value)} onChange={e => setParam(p.key, e.target.value)}>{p.options.map(o => <option key={o.value} value={o.value}>{label(o.label)}</option>)}</select> : p.type === 'color' ? swatch(String(value), v => setParam(p.key, v), name) : <input aria-label={name} value={String(value)} onChange={e => setParam(p.key, e.target.value)} />}
      </>}
    </div>;
  };
  const lineControls = (name: string, color: string, width: number, dash: string, update: (patch: PlotStyle) => void, shape?: PlotShape) => <div className='ref-line-controls'>
    {swatch(color, c => update({ color: c }), name, true, width, dash)}
    <ReferencePlotMenu name={name} width={width} dash={dash} shape={shape} update={update} glyph={shape ? GLYPH[shape] : '⌄'} shapes={SHAPES} />
  </div>;
  const plotRow = (p: PlotDesc) => { const s = style.plots?.[p.key] ?? {}, name = ref.plotLabels?.[p.key] ?? p.key;
    return <div className='ref-row ref-style-row' key={p.key}>{check(name, s.visible !== false, v => plot(p.key, { visible: v }))}
      {lineControls(name, s.color ?? p.color, s.width ?? p.width, s.lineStyle ?? p.lineStyle, patch => plot(p.key, patch), s.type ?? p.shape)}
    </div>;
  };
  const levelRow = (p: LevelDesc) => { const key = p.styleKey ?? String(p.index), s = style.levels?.[key] ?? {}, name = label(p.name);
    return <div className='ref-row ref-style-row' key={`level-${key}`}>{check(name, s.visible !== false, v => level(key, { visible: v }))}<div className='ref-level-controls'>
      {lineControls(name, s.color ?? p.color, s.width ?? p.width, s.lineStyle ?? p.lineStyle, patch => level(key, patch))}
      {number(name, s.value ?? p.value, -1e15, 1e15, 'any', v => level(key, { value: v }))}
    </div></div>;
  };
  const markerDefaults: Record<string, MarkerStyle> = inst.id === 'moon_phases' ? { 'New Moon': { color: rgba(String(params.colorWaxing), .5), shape: 'circle', location: 'abovebar', size: 3 }, 'Full Moon': { color: rgba(String(params.colorWaning), .5), shape: 'circle', location: 'belowbar', size: 3 } } : inst.id === 'movingavg_cross' ? { Long: { color: String(params.colorLong), shape: 'arrowup', location: 'belowbar', size: 2, visible: params.showSignals !== false }, Short: { color: String(params.colorShort), shape: 'arrowdown', location: 'abovebar', size: 2, visible: params.showSignals !== false } } : {};
  // Keep plot controls available even while an external dataset is still loading.
  const plots = desc.plots.length ? desc.plots : inst.id === 'cvi' ? [{ key: 'CVI', color: String(params.color), width: 1, shape: 'line' as const, lineStyle: 'solid' as const, priceLine: false, lastValue: true, legendValue: true, perBar: false }] : [];
  const levels = inst.id === 'auto_key_levels' ? [] : inst.id === 'smi' ? [desc.levels[0], desc.levels[2], desc.levels[1]].filter(Boolean) : desc.levels;
  const inputs = ref.inputs.flatMap(key => def.params.find(p => p.key === key) ?? []);
  const hasCalculation = def.params.some(p => p.key === 'calcTimeframe');
  return <div className='ref-ind-backdrop' onMouseDown={e => { if (e.target === e.currentTarget) cancel(); }}>
    <div className='ref-ind-dialog' ref={panel} role='dialog' aria-modal='true' aria-label={dialogName} tabIndex={-1} onKeyDown={e => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); cancel(); }
      if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type !== 'checkbox') { e.preventDefault(); onClose(); }
      if (e.key === 'Tab') { const query = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), summary'; const nodes = [...Array.from(panel.current?.querySelectorAll<HTMLElement>(query) ?? []), ...Array.from(document.querySelectorAll<HTMLElement>('.ref-plot-popup,.ref-color-pop')).flatMap(p => Array.from(p.querySelectorAll<HTMLElement>(query)))].filter(n => n.getClientRects().length); if (nodes.length) { e.preventDefault(); const at = nodes.indexOf(document.activeElement as HTMLElement); nodes[(at + (e.shiftKey ? -1 : 1) + nodes.length) % nodes.length]?.focus(); } }
    }}>
      <header><h2>{dialogName}</h2><button className='ref-close' aria-label={t('ind.ref.close')} onClick={cancel}>×</button></header>
      <nav role='tablist'>{(['inputs', 'style', 'visibility'] as const).map(key => <button key={key} role='tab' aria-selected={tab === key} onClick={() => { setTab(key); setDefaultsOpen(false); }}>{t(`ind.ref.${key}`)}</button>)}</nav>
      <div className='ref-ind-body' role='tabpanel'>
        {tab === 'inputs' && <>
          {inst.id === 'auto_key_levels' || inst.id === 'auto_pitchfork' ? <div className='ref-special-inputs'><SelectedIndicatorInputs reference def={def} params={params} onSet={setParam} notice={inst.id === 'auto_key_levels' ? controller.legendInfo(uid, 0)?.tip : undefined} /></div> : inputs.map(paramRow)}
          {hasCalculation && <>{heading('calculation')}{def.params.filter(p => ['calcTimeframe', 'waitClose'].includes(p.key)).map(paramRow)}</>}
          {inst.id !== 'auto_key_levels' && <>{heading('inputValues')}<div className='ref-row'>{check(t('ind.ref.inputsStatus'), style.inputsInStatus !== false, v => push({ inputsInStatus: v ? undefined : false }))}</div></>}
        </>}
        {tab === 'style' && <>
          {plots.map(plotRow)}{levels.map(levelRow)}
          {['auto_trendlines', 'auto_key_levels'].includes(inst.id) && def.params.filter(p => def.styleParams?.includes(p.key)).map(paramRow)}
          {desc.band && <div className='ref-row ref-style-row'>{check(t(inst.id === 'bb_percent' ? 'ind.ref.middleBackground' : 'ind.ref.background'), style.band?.visible !== false, v => push({ band: { ...style.band, visible: v } }))}{swatch(style.band?.color ?? desc.band.color, v => push({ band: { ...style.band, color: v } }), t('ind.ref.background'))}</div>}
          {inst.id === 'moon_phases' ? <div className='ref-row ref-style-row'>{check(t('ind.ref.moonBackground'), style.fills?.['0']?.visible !== false || style.fills?.['1']?.visible !== false, v => push({ fills: { ...style.fills, '0': { ...style.fills?.['0'], visible: v }, '1': { ...style.fills?.['1'], visible: v } } }))}<div className='ref-fill-colors'>{desc.fills.map(f => swatch(style.fills?.[String(f.index)]?.color ?? f.color, v => fill(String(f.index), { color: v }), `${t('ind.ref.moonBackground')}: ${f.index}`))}</div></div> : desc.fills.map(f => { const key = String(f.index), s = style.fills?.[key] ?? {}, name = label(f.name); return <div className='ref-row ref-style-row' key={`fill-${key}`}>{check(name, s.visible ?? (inst.id !== 'smi' || params.smiGradient !== false), v => fill(key, { visible: v }))}<div className='ref-fill-colors'>{swatch(s.color ?? f.color, v => fill(key, { color: v }), `${name}: 1`)}{f.gradient && swatch(s.color2 ?? f.gradient.color2, v => fill(key, { color2: v }), `${name}: 2`)}</div></div>; })}
          {Object.entries(markerDefaults).map(([key, base]) => { const s = { ...base, ...style.markers?.[key] }; return <div className='ref-marker-row' key={key}><div className='ref-row ref-style-row'>{check(t(`ind.ref.marker_${key.replace(' ', '')}`), s.visible !== false, v => marker(key, { visible: v }))}{swatch(s.color!, v => marker(key, { color: v }), key)}</div><div className='ref-marker-controls'>
            <select aria-label={`${key}: ${t('ind.ref.markerShape')}`} value={s.shape} onChange={e => marker(key, { shape: e.target.value as MarkerStyle['shape'] })}>{MARKERS.map(v => <option key={v} value={v}>{t(`ind.ref.markerShape_${v}`)}</option>)}</select>
            <select aria-label={`${key}: ${t('ind.ref.location')}`} value={s.location} onChange={e => marker(key, { location: e.target.value as MarkerStyle['location'] })}>{LOCATIONS.map(v => <option key={v} value={v}>{t(`ind.ref.location_${v}`)}</option>)}</select>
            <select aria-label={`${key}: ${t('ind.ref.size')}`} value={s.size} onChange={e => marker(key, { size: Number(e.target.value) })}>{[1, 2, 3, 4, 5].map(v => <option key={v} value={v}>{t(`ind.ref.size_${v}`)}</option>)}</select>
          </div></div>; })}
          {inst.id !== 'auto_key_levels' && <>{heading('outputValues')}
          <div className='ref-row ref-input-row'><label>{t('ind.ref.precision')}</label><select aria-label={t('ind.ref.precision')} value={style.precision ?? 'default'} onChange={e => push({ precision: e.target.value === 'default' ? undefined : Number(e.target.value) })}><option value='default'>{t('ind.ref.default')}</option>{Array.from({ length: 17 }, (_, i) => <option key={i} value={i}>{i}</option>)}</select></div>
          <div className='ref-row'>{check(t('ind.ref.scaleLabels'), style.scaleLabels !== false, v => push({ scaleLabels: v ? undefined : false }))}</div>
          <div className='ref-row'>{check(t('ind.ref.statusValues'), style.statusValues !== false, v => push({ statusValues: v ? undefined : false }))}</div></>}
        </>}
        {tab === 'visibility' && <div className='ref-visibility'>{GROUPS.map((group, i) => { const r = style.tfRanges?.[group] ?? { min: 1, max: MAX[i] }; return <div className='ref-row' key={group}>{check(t(`ind.ref.${group}`), style.tf?.[group] !== false, v => push({ tf: { ...style.tf, [group]: v } }))}<div className='ref-range'>
          {number(`${t(`ind.ref.${group}`)}: ${t('ind.ref.from')}`, r.min, 1, r.max, 1, v => push({ tfRanges: { ...style.tfRanges, [group]: { ...r, min: v } } }))}<span>—</span>{number(`${t(`ind.ref.${group}`)}: ${t('ind.ref.to')}`, r.max, r.min, MAX[i], 1, v => push({ tfRanges: { ...style.tfRanges, [group]: { ...r, max: v } } }))}
        </div></div>; })}</div>}
      </div>
      {defaultsError && <p role='status' className='ref-defaults-error'>{t('ind.ref.defaultsError')}</p>}
      <footer><div className='ref-defaults'><button aria-expanded={defaultsOpen} onClick={() => setDefaultsOpen(v => !v)}>{t('ind.ref.defaults')} <span>⌄</span></button>{defaultsOpen && <div className='ref-defaults-menu'><button onClick={() => { controller.update(uid, { params: defaultParams(def), style: null }); setDefaultsOpen(false); }}>{t('ind.ref.reset')}</button><button onClick={() => { setDefaultsError(!saveReferenceDefaults(inst.id, params, style)); setDefaultsOpen(false); }}>{t('ind.ref.saveDefault')}</button></div>}</div><button className='ref-cancel' onClick={cancel}>{t('ind.ref.cancel')}</button><button className='ref-ok' onClick={onClose}>{t('ind.ref.ok')}</button></footer>
    </div>
  </div>;
}

function ReferenceNumber({ name, value, min, max, step, update }: { name: string; value: number; min: number; max: number; step: number | 'any'; update: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value)); const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (document.activeElement !== input.current) setDraft(String(value)); }, [value]);
  return <input ref={input} aria-label={name} type='number' value={draft} min={min} max={max} step={step} onChange={e => { setDraft(e.target.value); const n = e.target.valueAsNumber; if (Number.isFinite(n) && n >= min && n <= max) update(n); }} onBlur={() => setDraft(String(value))} />;
}
