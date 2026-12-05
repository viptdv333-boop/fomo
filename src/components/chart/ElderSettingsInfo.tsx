import React from 'react';
import type {Params} from '@/lib/chart/indicators/registry';
import {elderConfig,elderConfigError,elderTfLabel} from '@/lib/chart/elder-config';

export default function ElderSettingsInfo({params}:{params:Params}) {
  const c=elderConfig(params),error=elderConfigError(c);
  return <section className="mb-3 rounded-xl border border-[var(--tv3-hair)] bg-[var(--tv3-fill)] p-3 text-xs leading-relaxed text-[var(--tv3-text2)]" data-elder-rules>
    <p>Свечи всех трёх экранов загружаются автоматически. Расчёт входа: <strong>{elderTfLabel(c.entryTf)}</strong>, независимо от таймфрейма открытого графика.</p>
    {error&&<p role="alert" className="mt-2 font-semibold text-red-600 dark:text-red-400">{error}. До исправления расчёт остановлен.</p>}
    <details className="mt-2">
      <summary className="cursor-pointer font-semibold text-[var(--tv3-text)]">Как работают экраны и стоп</summary>
      <ol className="mt-2 space-y-1">
        <li><strong>1. Тренд · {elderTfLabel(c.trendTf)}:</strong> направление задаёт наклон гистограммы MACD ({c.macdFast}, {c.macdSlow}, {c.macdSignal}).</li>
        <li><strong>2. Откат · {elderTfLabel(c.pullbackTf)}:</strong> Force Index EMA ({c.forcePeriod}) должен идти против тренда.</li>
        <li><strong>3. Вход · {elderTfLabel(c.entryTf)}:</strong> пробой максимума или минимума последней закрытой свечи с отступом {c.entryTicks} тиков.</li>
      </ol>
      <p className="mt-2"><strong>Стоп:</strong> {c.stopMode==='atr'?`${c.atrMultiplier} ATR (${c.atrPeriod}) от цены входа`:c.stopMode==='structure'?'за экстремумом отката':`за экстремумом отката + ${c.atrMultiplier} ATR (${c.atrPeriod})`}; дополнительный отступ {c.stopTicks} тиков. ATR берётся на экране отката.</p>
      {c.stopMode!=='atr'&&<p className="mt-1">Опора стопа: {c.stopLookback?`экстремум последних ${c.stopLookback} закрытых свечей экрана отката`:'экстремум всего подтверждённого отката (автоматически)'}.</p>}
      <p className="mt-2">Выход: разворот наклона MACD выбранного экрана тренда или окончание срока удержания. Состояние условий видно в панели «Алгоботы».</p>
    </details>
  </section>;
}
