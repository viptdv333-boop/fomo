"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n/client";
import type { TopToolbarProps } from "./TopToolbar";
import type { ChartType } from "@/lib/chart/types";
import MobileTickerWheel from "./MobileTickerWheel";
import MobileDrawingSheet from "./MobileDrawingSheet";
import MobileChartSheet from "./MobileChartSheet";
import IntervalControl from "./IntervalControl";
import TemplatesMenu from "./TemplatesMenu";
import MacSvg from "./MacSvg";
import { TB_GLYPHS, RAIL_GLYPHS } from "./mac-glyph-data";
import { DrawIcon } from "./icons";
import "./mobile-chart-controls.css";

export default function MobileChartToolbar(p: TopToolbarProps & { types: { id: ChartType; key: string }[] }) {
  const { t } = useT();
  const [sheet, setSheet] = useState<"drawings" | "more" | null>(null);
  const [typesOpen, setTypesOpen] = useState(false);
  const run = (action?: () => void) => () => { setSheet(null); action?.(); };
  const glyph = (name: string) => { const g = TB_GLYPHS[name] ?? RAIL_GLYPHS[name] ?? TB_GLYPHS.settings; return <MacSvg d={g[2]} fl={g[3]} light={g[0]} stroke={g[1]} size={25} alpha="66" width={1.8} />; };
  return <>
    <div data-tv="toolbar" data-mobile-chart-bar className="mobile-chart-bar">
      <MobileTickerWheel current={p.instrument} items={p.mobileInstruments ?? []} onPick={p.onPickInstrument} onSearch={p.onOpenSearch} />
      <IntervalControl btn="" btnOn="" interval={p.interval} onInterval={p.onInterval} favorites={p.favIntervals ?? ["5", "15", "60", "D"]} onFavorites={p.onFavIntervals ?? (() => {})} source={p.instrument.source} single />
      <button type="button" data-ph="tools" title={t("mobile.chart.drawings")} aria-label={t("mobile.chart.drawings")} aria-expanded={sheet === "drawings"} onClick={() => setSheet("drawings")}>{glyph("brush")}</button>
      <button type="button" data-ph="more" title={t("mobile.chart.more")} aria-label={t("mobile.chart.more")} aria-expanded={sheet === "more"} onClick={() => { setTypesOpen(false); setSheet("more"); }}><svg width="25" height="25" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>
      <button type="button" data-ph="screen" title={t("chart.fullscreen")} aria-label={t("chart.fullscreen")} onClick={p.onFullscreen}>{glyph("screen")}</button>
      <button type="button" data-ph="share" title={t("appui.fs.share")} aria-label={t("appui.fs.share")} onClick={p.onShare}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M5 12v8h14v-8"/></svg></button>
    </div>
    {sheet === "drawings" && <MobileDrawingSheet controller={p.drawings} onClose={() => setSheet(null)} />}
    {sheet === "more" && <MobileChartSheet title={t("mobile.chart.analysis")} onClose={() => setSheet(null)}>
      <div className="mobile-chart-sheet-scroll"><div className="mobile-chart-grid mobile-chart-actions">
        <button type="button" onClick={run(p.onOpenIndicators)}>{glyph("indicators")}<span>{t("shell.indicators")}{p.indicatorCount ? ` · ${p.indicatorCount}` : ""}</span></button>
        <button type="button" onClick={run(p.onOpenCompare)}>{glyph("compare")}<span>{t("cs.compare")}</span></button>
        <button type="button" onClick={() => setTypesOpen(!typesOpen)} aria-expanded={typesOpen}>{glyph("type")}<span>{t("shell.chartType")}</span></button>
        <button type="button" onClick={run(p.onOpenAlerts)}>{glyph("alerts")}<span>{t("shell.alerts")}</span></button>
        <button type="button" onClick={run(p.onOpenSettings)}>{glyph("settings")}<span>{t("chart.settings")}</span></button>
        <button type="button" onClick={run(() => { if (p.replay.mode === "off") p.replay.start(); else if (p.replay.mode === "pick") p.replay.cancelPick(); else p.replay.exit(true); })}>{glyph("replay")}<span>{t("shell.replay")}</span></button>
        {p.templates && <TemplatesMenu {...p.templates} up btn="mobile-chart-template" phoneTrigger={<>{glyph("templates")}<span>{t("cs.tpl.title")}</span></>} />}
        <button type="button" onClick={run(p.onResetView)}>{glyph("back")}<span>{t("cm.resetView")}</span></button>
        {p.onExportCsv && <button type="button" onClick={run(p.onExportCsv)}><DrawIcon id="measure" size={25}/><span>{t("appui.fs.table")}</span></button>}
        <button type="button" onClick={run(p.onScreenshot)}>{glyph("shot")}<span>{t("chart.screenshot")}</span></button>
        <button type="button" disabled={!p.drawings.canUndo()} onClick={() => p.drawings.undo()}>{glyph("back")}<span>{t("mac.lbl.back")}</span></button>
        <button type="button" disabled={!p.drawings.canRedo()} onClick={() => p.drawings.redo()}>{glyph("forward")}<span>{t("mac.lbl.forward")}</span></button>
      </div>
      {typesOpen && <div className="mobile-chart-types">{p.types.map((c) => <button type="button" key={c.id} aria-pressed={p.chartType === c.id} onClick={run(() => p.onChartType(c.id))}>{t(c.key)}</button>)}</div>}
      </div>
    </MobileChartSheet>}
  </>;
}
