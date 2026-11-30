"use client";

import { useEffect, useReducer, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { DRAWING_GROUPS } from "@/lib/chart/drawings/tools";
import type { DrawingsControllerLike } from "@/lib/chart/contracts";
import MobileChartSheet from "./MobileChartSheet";
import DrawingToolGlyph from "./DrawingToolGlyph";
import MacSvg from "./MacSvg";
import { FAV_EVENT, editDrawingFavorites, readDrawingFavorites, getFavChannel } from "@/lib/chart/drawing-favorites";
import { IND_ICONS } from "./icons";
import { RAIL_GLYPHS } from "./mac-glyph-data";

export default function MobileDrawingSheet({ controller, onClose }: { controller: DrawingsControllerLike; onClose: () => void }) {
  const { t } = useT();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("lines");
  const [favorites, setFavorites] = useState({ ids: [] as string[], on: true, compact: false });
  useEffect(() => { const read = () => setFavorites(readDrawingFavorites()); read(); void getFavChannel().start(); window.addEventListener(FAV_EVENT, read); return () => window.removeEventListener(FAV_EVENT, read); }, []);
  const star = (id: string) => { const value = readDrawingFavorites(); editDrawingFavorites({ ids: value.ids.includes(id) ? value.ids.filter(i => i !== id) : [...value.ids, id], on: true }); };
  const [, refresh] = useReducer((n) => n + 1, 0);
  useEffect(() => controller.subscribe(refresh), [controller]);
  const search = query.trim().toLocaleLowerCase();
  const actionGlyph = (key: string) => { const g = RAIL_GLYPHS[key]; return <MacSvg light={g[0]} stroke={g[1]} d={g[2]} fl={g[3]} size={26} />; };
  const tools = DRAWING_GROUPS.flatMap((g) => g.tools.map((tool) => ({ ...tool, group: g.id })))
    .filter((tool) => search ? t(tool.labelKey).toLocaleLowerCase().includes(search) : tool.group === group);
  const pick = (gid: string, id: string) => {
    controller.setTool(id);
    try { const last = JSON.parse(localStorage.getItem("fomo-draw-last-v1") || "{}"); localStorage.setItem("fomo-draw-last-v1", JSON.stringify({ ...last, [gid]: id })); } catch {}
    onClose();
  };
  return <MobileChartSheet title={t("mobile.chart.drawings")} onClose={onClose}>
    <div className="mobile-chart-search"><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("mobile.chart.searchDrawings")} aria-label={t("mobile.chart.searchDrawings")} /></div>
    <div className="mobile-chart-categories" role="tablist" aria-label={t("mobile.chart.drawings")}>
      {DRAWING_GROUPS.map((g) => <button type="button" key={g.id} role="tab" aria-selected={!search && group === g.id} onClick={() => { setGroup(g.id); setQuery(""); }}>{t(g.labelKey)}</button>)}
    </div>
    <div className="mobile-chart-sheet-scroll">
      <div className="mobile-chart-grid" data-drawing-grid>
        {tools.map((tool) => <div key={tool.id} className="mobile-indicator-tile"><button type="button" aria-label={t(tool.labelKey)} aria-pressed={controller.getTool() === tool.id} onClick={() => pick(tool.group, tool.id)}>
          <DrawingToolGlyph id={tool.id} group={tool.group} /><span>{t(tool.labelKey)}</span>
        </button><div className="mobile-indicator-tile-actions"><button type="button" aria-pressed={favorites.ids.includes(tool.id)} aria-label={`${t(favorites.ids.includes(tool.id) ? "draw.fav.remove" : "draw.fav.add")}: ${t(tool.labelKey)}`} style={{ color: "#cc9446" }} onClick={() => star(tool.id)}>{(favorites.ids.includes(tool.id) ? IND_ICONS.starFilled : IND_ICONS.star)(17)}</button></div></div>)}
      </div>
      {!tools.length && <p className="mobile-chart-empty">{t("mobile.chart.noTools")}</p>}
      <div className="mobile-chart-grid mobile-chart-drawing-actions">
        {favorites.ids.length > 0 && <button type="button" aria-pressed={favorites.on} onClick={() => editDrawingFavorites({ on: !favorites.on })}><span style={{ color: "#cc9446" }}>{IND_ICONS.starFilled(26)}</span><span>{t(favorites.on ? "audit.favHide" : "audit.favShow")}</span></button>}
        <button type="button" aria-pressed={controller.getMagnet() !== "off"} onClick={() => controller.setMagnet(controller.getMagnet() === "off" ? "strong" : "off")}>{actionGlyph("magnet")}<span>{t("mobile.chart.magnet")}</span></button>
        <button type="button" aria-pressed={controller.isHidden()} onClick={() => controller.setHidden(!controller.isHidden())}>{actionGlyph("eye")}<span>{t("mobile.chart.hideDrawings")}</span></button>
        <button type="button" disabled={!controller.canUndo()} onClick={() => controller.undo()}>{actionGlyph("undo")}<span>{t("mac.lbl.back")}</span></button>
      </div>
    </div>
  </MobileChartSheet>;
}
