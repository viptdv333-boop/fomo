/** Isolated QA entry: actual chart/controller/settings, no production account or data writes. */
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChartEngine } from '../src/lib/chart/engine';
import { IndicatorsController } from '../src/lib/chart/indicators/controller';
import IndicatorSettingsDialog from '../src/components/chart/IndicatorSettingsDialog';
import IndicatorsDialog from '../src/components/chart/IndicatorsDialog';
import { I18nProvider } from '../src/lib/i18n/client';
import { DICTIONARIES } from '../src/lib/i18n/dictionaries';
import { DARK_THEME, LIGHT_THEME } from '../src/lib/chart/types';
const IDS = ['adl', 'auto_key_levels', 'auto_pitchfork', 'auto_trendlines', 'adr', 'bb_percent', 'chaikin', 'cvi', 'moon_phases', 'movingavg_cross', 'smi', 'tema', 'tsi', 'alligator'];
function Fixture() {
  const host = useRef<HTMLDivElement>(null), engine = useRef<ChartEngine | null>(null);
  const [controller] = useState(() => new IndicatorsController()), [uid, setUid] = useState<string | null>(null), [catalog, setCatalog] = useState(false);
  const query = new URLSearchParams(location.search), locale = (query.get('locale') || 'ru') as 'ru' | 'en' | 'cn', dark = query.get('dark') === '1';
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    const e = engine.current = new ChartEngine(host.current!, { symbolLabel: 'QA', scaleSymbol: 'QA', intervalMs: 3600_000, intervalLabel: '1h', theme: dark ? DARK_THEME : LIGHT_THEME, locale });
    e.flow.sourceName = 'test'; e.flow.nativeTick = .01;
    const start = Date.UTC(2026, 9, 1);
    e.setData(Array.from({ length: 1500 }, (_, i) => { const c = 100 + Math.sin(i / 7) * 8 + Math.cos(i / 21) * 5; return { t: start + i * 3600_000, o: c - .4, h: c + 1, l: c - 2, c, v: 100 + i % 30 }; }));
    e.pivotData.configure({ source: 'bybit', ticker: 'BTCUSDT', adjusted: false });
    const off = e.pivotData.subscribe(() => controller.refresh()); controller.attach(e);
    const open = (id: string) => { const existing = controller.list().find(i => i.id === id); setUid(existing?.uid ?? controller.add(id)); };
    (window as any).fixture = { controller, engine: e, open, clear: () => { for (const i of controller.list()) controller.remove(i.uid); setUid(null); }, close: () => setUid(null) };
    return () => { off(); controller.detach(); e.destroy(); };
  }, [controller]);
  return <I18nProvider key={locale} locale={locale} messages={DICTIONARIES[locale]}>
    <div className='tv3' style={{ background: 'var(--tv3-card)', color: 'var(--tv3-text)', minHeight: '100vh' }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', padding: 12 }}>{IDS.map(id => <button key={id} onClick={() => (window as any).fixture.open(id)}>{id}</button>)}<button onClick={() => setCatalog(true)}>Каталог</button></div>
      <div ref={host} style={{ width: '100%', height: 720 }} />
      <IndicatorSettingsDialog controller={controller} uid={uid} onClose={() => setUid(null)} />
      <IndicatorsDialog controller={controller} open={catalog} onClose={() => setCatalog(false)} />
    </div>
  </I18nProvider>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
