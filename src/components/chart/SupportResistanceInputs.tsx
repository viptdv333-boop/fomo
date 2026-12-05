'use client';
import { useEffect, useRef, useState } from 'react';
import type { IndicatorDef, Params } from '@/lib/chart/indicators/registry';
import type { ParamValue } from '@/lib/chart/contracts';
import { useT } from '@/lib/i18n/client';

export default function SupportResistanceInputs({ def, params, onSet, notice }: { def: IndicatorDef; params: Params; onSet: (key: string, value: ParamValue) => void; notice?: string }) {
  const { t } = useT();
  return <div className='sr-inputs'>
    <p className='sr-intro'>{t('ind.sr.explanation')}</p>
    <fieldset><legend>{t('ind.sr.show')}</legend>{['srShowSupport', 'srShowResistance', 'srShowLabels', 'srShowZones'].map(key => <label className='sr-check' key={key}>
      <input type='checkbox' checked={params[key] === true} onChange={e => onSet(key, e.target.checked)} />
      {['srShowSupport', 'srShowResistance'].includes(key) && <span className='sr-line-sample' style={{ background: String(params[key === 'srShowSupport' ? 'srColorSupport' : 'srColorResistance']) }} />}
      <span>{t(`ind.p.${key}`)}</span>
    </label>)}</fieldset>
    {['srLookback', 'srStrength', 'srMinTouches', 'srZoneAtr', 'srReactionAtr', 'srMaxLevels'].map(key => {
      const param = def.params.find(p => p.key === key); if (param?.type !== 'number') return null;
      return <div className='sr-input-field' key={key}><label htmlFor={`sr-${key}`}>{t(`ind.p.${key}`)}</label><SRNumber id={`sr-${key}`} value={Number(params[key])} min={param.min} max={param.max} step={param.step} onSet={v => onSet(key, v)} /><p>{t(`ind.sr.help.${key}`)}</p></div>;
    })}
    <p className='sr-status' role='status'>{notice || t('ind.sr.loading')}</p>
  </div>;
}
function SRNumber({ id, value, min, max, step, onSet }: { id: string; value: number; min: number; max: number; step: number; onSet: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value)); const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (document.activeElement !== ref.current) setDraft(String(value)); }, [value]);
  return <input id={id} ref={ref} type='number' min={min} max={max} step={step} value={draft} onChange={e => { setDraft(e.target.value); const n = e.target.valueAsNumber; if (Number.isFinite(n) && n >= min && n <= max) onSet(n); }} onBlur={() => setDraft(String(value))} />;
}
