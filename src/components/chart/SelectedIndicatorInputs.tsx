'use client';
import type { IndicatorDef, Params, ParamDef } from '@/lib/chart/indicators/registry';
import type { ParamValue } from '@/lib/chart/contracts';
import { KEY_PERIODS } from '@/lib/chart/indicators/auto-levels';
import { FORK_LEVELS } from '@/lib/chart/indicators/auto-structure';
import { useT } from '@/lib/i18n/client';
import ColorPicker from './ColorPicker';
import ReferencePlotMenu from './ReferencePlotMenu';
const field = 'h-8 min-w-0 rounded-lg border border-[var(--tv3-fill2)] bg-[var(--tv3-card)] px-2 text-xs text-[var(--tv3-text)] outline-none focus:border-[var(--tv3-accent)]';
interface Props { def: IndicatorDef; params: Params; onSet: (key: string, value: ParamValue) => void; reference?: boolean }
export default function SelectedIndicatorInputs({ def, params, onSet, reference = false }: Props) {
  const { t } = useT();
  const value = (key: string) => params[key] ?? def.params.find(p => p.key === key)?.default ?? '';
  const check = (key: string, label: string, disabled = false) => <label className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-xs ${disabled ? 'opacity-40' : ''}`}>
    <input type='checkbox' checked={value(key) === true} disabled={disabled} onChange={e => onSet(key, e.target.checked)} className='h-4 w-4 cursor-pointer accent-[var(--tv3-accent)]' />{label}
  </label>;
  const swatch = (key: string) => <ColorPicker reference={reference} size={reference ? 32 : 26} opacity={false} value={String(value(key))} onChange={v => onSet(key, v)} title={t(`ind.p.${key}`)} labels={{ opacity: t('ind2.color.opacity'), custom: t('ind2.color.custom'), recent: t('ind2.color.recent') }} />;
  const control = (key: string, disabled = false) => {
    const param = def.params.find(p => p.key === key) as ParamDef;
    if (param.type === 'select') return <select aria-label={t(`ind.p.${key}`)} disabled={disabled} value={String(value(key))} onChange={e => onSet(key, e.target.value)} className={`${field} w-full disabled:opacity-40`}>
      {param.options.map(o => <option key={o.value} value={o.value}>{o.label.startsWith('ind') ? t(o.label) : o.label}</option>)}
    </select>;
    if (param.type === 'number') return <input aria-label={t(`ind.p.${key}`)} type='number' disabled={disabled} min={param.min} max={param.max} step={param.step} value={Number(value(key))} onChange={e => { const n = Number(e.target.value); if (e.target.value && Number.isFinite(n)) onSet(key, Math.min(param.max, Math.max(param.min, n))); }} className={`${field} w-full disabled:opacity-40`} />;
    return null;
  };
  const row = (key: string) => <div key={key} className='grid grid-cols-2 items-center gap-3'><label className='text-xs'>{t(`ind.p.${key}`)}</label>{control(key)}</div>;
  const heading = (key: string) => <h3 className='mb-2 mt-5 text-[11px] font-medium uppercase tracking-wide text-[var(--tv3-muted)] first:mt-0'>{t(key)}</h3>;
  const forkStroke = (colorKey: string, widthKey: string, styleKey: string) => <div className='ref-line-controls'>
    <ColorPicker reference size={32} value={String(value(colorKey))} onChange={v => onSet(colorKey, v)} title={t(`ind.p.${colorKey}`)} className='ref-color ref-stroke-color'>
      <span className='ref-swatch' style={{ backgroundColor: String(value(colorKey)) }} /><span className='ref-stroke' style={{ borderTopColor: String(value(colorKey)), borderTopWidth: Number(value(widthKey)), borderTopStyle: value(styleKey) === 'dashed' ? 'dashed' : value(styleKey) === 'dotted' ? 'dotted' : 'solid' }} />
    </ColorPicker>
    <ReferencePlotMenu name={t(`ind.p.${colorKey}`)} width={Number(value(widthKey))} dash={String(value(styleKey))} update={patch => { if (patch.width !== undefined) onSet(widthKey, patch.width); if (patch.lineStyle) onSet(styleKey, patch.lineStyle); }} glyph='⌄' shapes={[]} />
  </div>;
  if (def.id === 'auto_key_levels') return <div className='text-[var(--tv3-text)]'>
    {[['ind.sel.currentGroup', KEY_PERIODS.slice(0, 3)], ['ind.sel.previousGroup', KEY_PERIODS.slice(3, 6)], ['ind.sel.customGroup', KEY_PERIODS.slice(6)]].map(([head, periods]) => <section key={String(head)} className='mb-5'>
      {heading(String(head))}
      {(periods as typeof KEY_PERIODS[number][]).map(tag => <div key={tag} className='mb-3 flex flex-wrap items-center gap-x-3 gap-y-2'>
        <span className='min-w-[60px]'>{check(`keyOn_${tag}`, t(`ind.sel.period_${tag}`))}</span>
        {swatch(`keyColor_${tag}`)}
        {['POC', 'VAL', 'VAH', 'OHLC'].map(level => <span key={level}>{check(`key${level}_${tag}`, level, value(`keyOn_${tag}`) !== true)}</span>)}
      </div>)}
    </section>)}
    <div className='mb-3 grid grid-cols-[auto_1fr_55px_1fr] items-center gap-2 text-xs'>
      <label>{t('ind.p.keyAnchor')}</label>{control('keyAnchor', !value('keyOn_custom'))}{control('keyCustomLength', !value('keyOn_custom') || value('keyAnchor') !== 'custom')}{control('keyCustomUnit', !value('keyOn_custom') || value('keyAnchor') !== 'custom')}
    </div>
    {value('keyOn_custom') && value('keyAnchor') !== 'custom' ? <p role='status' className='mb-3 text-xs text-[var(--tv3-muted)]'>{t('ind.selected.eventsUnavailable')}</p> : null}
    {heading('ind.sel.commonGroup')}{row('keyStart')}
  </div>;
  if (def.id === 'auto_pitchfork' && reference) return <div className='flex flex-col gap-3 text-[var(--tv3-text)]'>
    {['forkDepth', 'forkType', 'forkTransparency'].map(row)}
    {check('forkExtendLeft', t('ind.p.forkExtendLeft'))}
    <div className='ref-row ref-style-row'><span>{t('ind.p.forkMedianColor')}</span>{forkStroke('forkMedianColor', 'forkMedianWidth', 'forkMedianStyle')}</div>
    {FORK_LEVELS.map((ratio, i) => <div key={ratio} className='ref-fork-level'>
      {check(`forkOn${i}`, '')}{control(`forkRatio${i}`, !value(`forkOn${i}`))}{forkStroke(`forkColor${i}`, `forkWidth${i}`, `forkStyle${i}`)}
    </div>)}
  </div>;
  if (def.id === 'auto_pitchfork') return <div className='flex flex-col gap-3 text-[var(--tv3-text)]'>
    {['forkDepth', 'forkType', 'forkTransparency'].map(row)}
    {check('forkExtendLeft', t('ind.p.forkExtendLeft'))}
    <div className='grid grid-cols-[1fr_28px_48px_96px] items-center gap-2'><span className='text-xs'>{t('ind.p.forkMedianColor')}</span>{swatch('forkMedianColor')}{control('forkMedianWidth')}{control('forkMedianStyle')}</div>
    {FORK_LEVELS.map((ratio, i) => <div key={ratio} className='grid grid-cols-[20px_minmax(45px,1fr)_28px_48px_96px] items-center gap-2'>
      {check(`forkOn${i}`, '')}{control(`forkRatio${i}`, !value(`forkOn${i}`))}{swatch(`forkColor${i}`)}{control(`forkWidth${i}`, !value(`forkOn${i}`))}{control(`forkStyle${i}`, !value(`forkOn${i}`))}
    </div>)}
  </div>;
  return null;
}
