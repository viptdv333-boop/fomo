"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n/client";
import type { TopToolbarProps } from "./TopToolbar";
import type { ChartType } from "@/lib/chart/types";
import AssetMarketPicker from "./AssetMarketPicker";
import MobileTickerWheel from "./MobileTickerWheel";
import MobileDrawingSheet from "./MobileDrawingSheet";
import MobileChartSheet from "./MobileChartSheet";
import IntervalControl from "./IntervalControl";
import { TemplatesPanel } from "./TemplatesMenu";
import MacSvg from "./MacSvg";
import { TB_GLYPHS, RAIL_GLYPHS, TYPE_GLYPHS } from "./mac-glyph-data";
import { IND_ICONS } from "./icons";
import AppIcon from "@/components/app/AppIcon";
import { CS_ICONS } from "./icons-cs";
import "./mobile-chart-controls.css";

export default function MobileChartToolbar(p: TopToolbarProps & { types: { id: ChartType; key: string }[] }) {
  const { t } = useT();
  const [sheet, setSheet] = useState<"drawings" | "more" | "types" | "templates" | null>(null);
  const run = (action?: () => void) => () => { setSheet(null); action?.(); };
  const glyph = (name: string) => { const g = TB_GLYPHS[name] ?? RAIL_GLYPHS[name] ?? TB_GLYPHS.settings; return <MacSvg d={g[2]} fl={g[3]} light={g[0]} stroke={g[1]} size={25} alpha="66" width={1.8} />; };
  return <>
    <div data-tv="toolbar" className="mobile-chart-bar-frame">
    <div data-mobile-chart-bar className="mobile-chart-bar">
      <MobileTickerWheel current={p.instrument} items={p.mobileInstruments ?? []} onPick={p.onPickInstrument} onSearch={p.onOpenSearch} />
      <AssetMarketPicker mobile instrument={p.instrument} onPick={p.onPickInstrument ?? (() => {})} btn="mobile-market-chip" />
      <IntervalControl btn="" btnOn="" interval={p.interval} onInterval={p.onInterval} favorites={p.favIntervals ?? ["5", "15", "60", "D"]} onFavorites={p.onFavIntervals ?? (() => {})} source={p.instrument.source} single />
      <button type="button" data-ph="tools" title={t("mobile.chart.drawings")} aria-label={t("mobile.chart.drawings")} aria-expanded={sheet === "drawings"} onClick={() => setSheet("drawings")}>{glyph("brush")}</button>
      <button type="button" data-ph="more" title={t("mobile.chart.more")} aria-label={t("mobile.chart.more")} aria-expanded={sheet === "more"} onClick={() => setSheet("more")}><span style={{ color: TB_GLYPHS.indicators[1] }}>{IND_ICONS.more(25)}</span></button>
      <button type="button" data-ph="screen" title={t("chart.fullscreen")} aria-label={t("chart.fullscreen")} onClick={p.onFullscreen}>{glyph("screen")}</button>
      <button type="button" data-ph="share" title={t("appui.fs.share")} aria-label={t("appui.fs.share")} onClick={p.onShare}><span style={{ color: TB_GLYPHS.compare[1] }}><AppIcon name="share" size={24} /></span></button>
    </div>
    </div>
    {sheet === "drawings" && <MobileDrawingSheet controller={p.drawings} onClose={() => setSheet(null)} />}
    {sheet === "more" && <MobileChartSheet title={t("mobile.chart.analysis")} onClose={() => setSheet(null)}>
      <div className="mobile-chart-sheet-scroll"><div className="mobile-chart-grid mobile-chart-actions">
        <button type="button" onClick={run(p.onOpenIndicators)}>{glyph("indicators")}<span>{t("shell.indicators")}{p.indicatorCount ? ` · ${p.indicatorCount}` : ""}</span></button>
        <button type="button" onClick={run(p.onOpenCompare)}>{glyph("compare")}<span>{t("cs.compare")}</span></button>
        <button type="button" onClick={() => setSheet("types")} aria-haspopup="dialog">{glyph("type")}<span>{t("shell.chartType")}</span></button>
        <button type="button" onClick={run(p.onOpenAlerts)}>{glyph("alerts")}<span>{t("shell.alerts")}</span></button>
        <button type="button" onClick={run(p.onOpenSettings)}>{glyph("settings")}<span>{t("chart.settings")}</span></button>
        <button type="button" onClick={run(() => { if (p.replay.mode === "off") p.replay.start(); else if (p.replay.mode === "pick") p.replay.cancelPick(); else p.replay.exit(true); })}>{glyph("replay")}<span>{t("shell.replay")}</span></button>
        {p.templates && <button type="button" onClick={() => setSheet("templates")}>{glyph("templates")}<span>{t("cs.tpl.title")}</span></button>}
        <button type="button" onClick={run(p.onResetView)}>{glyph("back")}<span>{t("cm.resetView")}</span></button>
        {p.onExportCsv && <button type="button" onClick={run(p.onExportCsv)}><span style={{ color: RAIL_GLYPHS.lines[1] }}>{CS_ICONS.download}</span><span>{t("appui.fs.table")}</span></button>}
        <button type="button" onClick={run(p.onScreenshot)}>{glyph("shot")}<span>{t("chart.screenshot")}</span></button>
        <button type="button" disabled={!p.drawings.canUndo()} onClick={() => p.drawings.undo()}>{glyph("back")}<span>{t("mac.lbl.back")}</span></button>
        <button type="button" disabled={!p.drawings.canRedo()} onClick={() => p.drawings.redo()}>{glyph("forward")}<span>{t("mac.lbl.forward")}</span></button>
      </div>
      </div>
    </MobileChartSheet>}
    {sheet === "templates" && p.templates && <MobileChartSheet title={t("cs.tpl.title")} onClose={() => setSheet(null)}>
      <div className="mobile-chart-sheet-scroll"><TemplatesPanel {...p.templates} mobile close={() => setSheet(null)} /></div>
    </MobileChartSheet>}
    {sheet === "types" && <MobileChartSheet title={t("shell.chartType")} onClose={() => setSheet(null)}>
      <div className="mobile-chart-sheet-scroll"><div className="mobile-chart-grid" data-chart-types-grid>
        {p.types.map((c, index) => {
          const g = TYPE_GLYPHS[index];
          return <button type="button" key={c.id} aria-pressed={p.chartType === c.id} onClick={run(() => p.onChartType(c.id))}>
            <MacSvg light={g[0]} stroke={g[1]} d={g[2]} fl={g[3]} size={28} />
            <span>{t(c.key)}</span>
          </button>;
        })}
      </div></div>
    </MobileChartSheet>}
  </>;
}
