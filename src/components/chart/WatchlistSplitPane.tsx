"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n/client";
import { panelTabIcon, IND_ICONS } from "./icons";

type Lower = "off" | "news" | "calendar" | "orderbook";
const KEY = "fomo-watchlist-split-v1";
const clamp = (v: number) => Math.max(0.22, Math.min(0.65, v));
export default function WatchlistSplitPane({ children, render, orderbook }: { children: ReactNode; render: (tab: Exclude<Lower, "off">) => ReactNode; orderbook: boolean }) {
  const { t } = useT(); const host = useRef<HTMLDivElement>(null); const drag = useRef<number | null>(null);
  const [tab, setTab] = useState<Lower>("off"); const [ratio, setRatio] = useState(0.4);
  useEffect(() => { try { const j = JSON.parse(localStorage.getItem(KEY) || "{}"); if (["off", "news", "calendar", "orderbook"].includes(j.tab)) setTab(j.tab); if (Number.isFinite(j.ratio)) setRatio(clamp(j.ratio)); } catch {} }, []);
  const active = tab === "orderbook" && !orderbook ? "off" : tab;
  const save = (next: Lower, r: number) => { try { localStorage.setItem(KEY, JSON.stringify({ tab: next, ratio: r })); } catch {} };
  const change = (next: Lower) => { setTab(next); save(next, ratio); };
  const resize = (clientY: number) => { const r = host.current?.getBoundingClientRect(); if (!r || !r.height) return ratio; const next = clamp((r.bottom - clientY) / r.height); setRatio(next); return next; };
  return <div ref={host} className="flex min-h-0 flex-1 flex-col" data-watchlist-split>
    <div className="flex min-h-[120px] flex-1 flex-col overflow-hidden">{children}</div>
    {active !== "off" && <div role="separator" aria-orientation="horizontal" aria-label={t("audit.resizeLower")} aria-valuemin={22} aria-valuemax={65} aria-valuenow={Math.round(ratio * 100)} tabIndex={0}
      className="group flex h-3 shrink-0 cursor-row-resize touch-none items-center justify-center outline-none"
      onPointerDown={e => { e.preventDefault(); drag.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); resize(e.clientY); }}
      onPointerMove={e => { if (drag.current === e.pointerId) resize(e.clientY); }}
      onPointerUp={e => { if (drag.current === e.pointerId) { drag.current = null; save(tab, resize(e.clientY)); } }}
      onPointerCancel={() => { drag.current = null; }} onDoubleClick={() => { setRatio(0.4); save(tab, 0.4); }}
      onKeyDown={e => { if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return; e.preventDefault(); const next = clamp(ratio + (e.key === "ArrowUp" ? 0.05 : -0.05)); setRatio(next); save(tab, next); }}>
      <span className="h-1 w-10 rounded-full bg-[var(--tv3-fill2)] group-hover:bg-[var(--tv3-accent)] group-focus-visible:bg-[var(--tv3-accent)]" />
    </div>}
    <div className="flex shrink-0 items-center gap-1 border-t border-[var(--tv3-hair)] px-2 py-1" aria-label={t("audit.lowerPane")}>
      {(["news", "calendar", ...(orderbook ? ["orderbook"] : [])] as Exclude<Lower, "off">[]).map(id => <button key={id} aria-pressed={active === id} title={`${t("audit.lowerPane")}: ${t(`shell.tab.${id}`)}`} aria-label={`${t("audit.lowerPane")}: ${t(`shell.tab.${id}`)}`} onClick={() => change(active === id ? "off" : id)} className={`flex h-7 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-1 text-[10px] ${active === id ? "bg-[var(--tv3-accent-soft)] text-[var(--tv3-accent)]" : "text-[var(--tv3-muted)] hover:bg-[var(--tv3-fill)]"}`}>{panelTabIcon(id, active === id, 16)}<span className="truncate">{t(`shell.tab.${id}`)}</span></button>)}
      {active !== "off" && <button className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--tv3-muted)]" aria-label={t("audit.off")} title={t("audit.off")} onClick={() => change("off")}>{IND_ICONS.close(13)}</button>}
    </div>
    {active !== "off" && <div data-watchlist-lower={active} className="flex min-h-0 shrink-0 flex-col overflow-hidden" style={{ height: `${ratio * 100}%`, maxHeight: "calc(100% - 160px)" }}><div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">{render(active)}</div></div>}
  </div>;
}
