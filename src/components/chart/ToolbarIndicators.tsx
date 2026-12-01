"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { IndicatorsController } from "@/lib/chart/indicators/controller";
import { useT } from "@/lib/i18n/client";
import { PopupPortal } from "./ModalPortal";
import { IND_ICONS, UI_ICONS } from "./icons";
import IndicatorSettingsDialog from "./IndicatorSettingsDialog";
import { useFloatingIndicatorPanel } from "./useFloatingIndicatorPanel";

/** Hover manages active indicators; click opens the full catalogue. */
export default function ToolbarIndicators({ controller, onOpen, className, children, title }: {
  controller?: IndicatorsController; onOpen: () => void; className: string; children: ReactNode; title: string;
}) {
  const { t } = useT();
  const [floatingPanel, setFloatingPanel] = useFloatingIndicatorPanel();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [uid, setUid] = useState<string | null>(null);
  const cancel = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  const show = () => {
    cancel();
    if (!controller || !matchMedia("(min-width: 768px) and (hover: hover)").matches) return;
    const r = button.current?.getBoundingClientRect();
    if (r) setPosition({ left: Math.max(8, Math.min(r.left, innerWidth - 456)), top: r.bottom + 4 });
  };
  const leave = () => { cancel(); timer.current = setTimeout(() => setPosition(null), 180); };
  useEffect(() => {
    const close = (e: PointerEvent) => { if (!panel.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setPosition(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setPosition(null); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", key);
    return () => { cancel(); document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", key); };
  }, []);
  useEffect(() => { setPosition(null); setUid(null); }, [controller]);
  return <>
    <button ref={button} onClick={() => { setPosition(null); onOpen(); }} onMouseEnter={show} onMouseLeave={leave}
      onKeyDown={e => { if (e.key === "ArrowDown") { e.preventDefault(); show(); } }}
      title={title} data-tv3-anchor="indicators" className={className} aria-haspopup="dialog" aria-expanded={!!position}>{children}</button>
    {position && controller && <PopupPortal><div ref={panel} data-active-indicators role="dialog" aria-label={t("audit.active")}
      onMouseEnter={cancel} onMouseLeave={leave} className="fixed z-[75] w-[448px] max-w-[calc(100vw-16px)] overflow-hidden rounded-2xl border border-[var(--tv3-hair)] bg-[var(--tv3-card)] p-3 text-[var(--tv3-text)] shadow-xl" style={position}>
      <div className="mb-2 flex items-center justify-between gap-2"><strong className="text-sm">{t("audit.active")}</strong><button className="rounded-lg bg-[var(--tv3-fill)] px-2 py-1 text-xs text-[var(--tv3-accent)]" onClick={() => { setPosition(null); onOpen(); }}>{t("audit.add")}</button></div>
      <button type="button" role="switch" aria-checked={floatingPanel} aria-label={t("audit.floatingPanel")}
        onClick={() => setFloatingPanel(!floatingPanel)}
        className="mb-3 hidden w-full items-center justify-between gap-3 rounded-xl bg-[var(--tv3-fill)] px-3 py-2 text-left text-xs md:flex">
        <span>{t("audit.floatingPanel")}</span>
        <span aria-hidden="true" className="relative h-5 w-9 shrink-0 rounded-full transition-colors"
          style={{ background: floatingPanel ? "var(--tv3-accent)" : "var(--tv3-hair)" }}>
          <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform"
            style={{ transform: floatingPanel ? "translateX(16px)" : "translateX(0)" }} />
        </span>
      </button>
      <ActiveCards controller={controller} onSettings={id => { setUid(id); setPosition(null); }} />
    </div></PopupPortal>}
    {controller && <IndicatorSettingsDialog controller={controller} uid={uid} onClose={() => setUid(null)} />}
  </>;
}

function ActiveCards({ controller, onSettings }: { controller: IndicatorsController; onSettings: (uid: string) => void }) {
  const { t } = useT();
  const items = useSyncExternalStore(cb => controller.subscribe(cb), () => controller.list(), () => controller.list());
  const dragging = useRef<string | null>(null);
  if (!items.length) return <p className="py-4 text-center text-xs text-[var(--tv3-muted)]">{t("audit.empty")}</p>;
  const action = "flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--tv3-card)] disabled:opacity-25";
  return <div className="grid max-h-[min(55vh,480px)] grid-cols-2 gap-2 overflow-y-auto overscroll-contain" style={{ scrollbarWidth: "thin" }}>
    {items.map((item, index) => <div key={item.uid} data-active-indicator={item.uid} draggable onDragStart={() => { dragging.current = item.uid; }}
      onDragEnd={() => { dragging.current = null; }} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (dragging.current) controller.reorder(dragging.current, index); dragging.current = null; }}
      className="min-w-0 rounded-xl bg-[var(--tv3-fill)] p-2">
      <div className="mb-2 flex items-center gap-2"><span className="text-[#8a6db0]"><span className="inline-flex h-5 w-5 [&>svg]:h-5 [&>svg]:w-5">{UI_ICONS.indicators}</span></span><strong className={`truncate text-xs ${item.visible ? "" : "opacity-50"}`} title={controller.legendInfo(item.uid, -1)?.title}>{controller.legendInfo(item.uid, -1)?.title ?? item.id}</strong></div>
      <div className="flex items-center justify-between">
        <button className={`${action} text-[#5a9b80]`} title={t(item.visible ? "ind.hide" : "ind.show")} onClick={() => controller.update(item.uid, { visible: !item.visible })}>{(item.visible ? IND_ICONS.eye : IND_ICONS.eyeOff)(16)}</button>
        <button className={`${action} text-[#c29b56]`} title={t("ind2.lg.settings")} onClick={() => onSettings(item.uid)}>{IND_ICONS.gear(16)}</button>
        <button className={`${action} text-[#5790b6]`} disabled={index === 0} title={t("audit.up")} onClick={() => controller.reorder(item.uid, index - 1)}>{IND_ICONS.chevronUp(16)}</button>
        <button className={`${action} text-[#5790b6]`} disabled={index === items.length - 1} title={t("audit.down")} onClick={() => controller.reorder(item.uid, index + 1)}>{IND_ICONS.chevronDown(16)}</button>
        <button className={`${action} text-[#cf7186]`} title={t("ind.remove")} onClick={() => controller.remove(item.uid)}>{IND_ICONS.trash(16)}</button>
      </div>
    </div>)}
  </div>;
}
