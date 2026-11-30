"use client";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { PopupPortal } from "./ModalPortal";
import { IND_ICONS } from "./icons";

interface List { id: string; name: string; count: number; color?: string }
interface Props { lists: List[]; activeId: string; selectList: (id: string) => void; moveList: (id: string, to: number) => void; colorList: (id: string, color: string) => void }
export default function WatchlistPicker({ wl }: { wl: Props }) {
  const { t } = useT(); const button = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const label = (l: List) => l.name || t("wl.main"); const cur = wl.lists.find(l => l.id === wl.activeId) ?? wl.lists[0];
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === "Escape") setPos(null); }; document.addEventListener("keydown", key); return () => document.removeEventListener("keydown", key); }, []);
  return <>
    <button ref={button} data-wl-picker aria-label={t("audit.groups")} aria-expanded={!!pos} onClick={() => { const r = button.current!.getBoundingClientRect(); setPos(pos ? null : { left: Math.max(8, Math.min(innerWidth - 340, r.left)), top: r.bottom + 4 }); }} className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-xl bg-[var(--tv3-accent-soft)] px-3 text-[13px] font-semibold text-[var(--tv3-accent)]">
      <span className="h-3 w-3 shrink-0 rounded" style={{ background: cur?.color || "var(--tv3-accent)" }} /><span className="min-w-0 flex-1 truncate text-left">{cur ? label(cur) : ""}</span><span className="text-xs opacity-60">{cur?.count}</span>{IND_ICONS.chevronDown(14)}
    </button>
    {pos && <PopupPortal><div className="fixed inset-0 z-[70]" onClick={() => setPos(null)} /><div data-watchlist-picker role="dialog" aria-label={t("audit.groups")} style={{ ...pos, maxHeight: `calc(100dvh - ${pos.top + 8}px)` }} className="fixed z-[71] flex w-[332px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl bg-[var(--tv3-card)] p-3 text-[var(--tv3-text)] shadow-xl">
      <strong className="shrink-0 text-sm">{t("wl.lists")}</strong><div className="mt-2 grid min-h-0 max-h-[55vh] grid-cols-2 gap-2 overflow-y-auto overscroll-contain">{wl.lists.map((l, index) => <div key={l.id} className={`min-w-0 rounded-xl p-2 ${wl.activeId === l.id ? "bg-[var(--tv3-accent-soft)]" : "bg-[var(--tv3-fill)]"}`}>
        <button className="mb-2 block w-full truncate text-left text-xs font-semibold" onClick={() => { wl.selectList(l.id); setPos(null); }}>{label(l)} <span className="opacity-50">{l.count}</span></button>
        <div className="flex items-center justify-between gap-1"><input type="color" aria-label={`${t("audit.groupColor")}: ${label(l)}`} value={l.color || "#5a9b80"} onChange={e => wl.colorList(l.id, e.target.value)} className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent" />
          <button title={t("audit.up")} disabled={index === 0} className="text-[#5790b6] disabled:opacity-25" onClick={() => wl.moveList(l.id, index - 1)}>{IND_ICONS.chevronUp(18)}</button>
          <button title={t("audit.down")} disabled={index === wl.lists.length - 1} className="text-[#5790b6] disabled:opacity-25" onClick={() => wl.moveList(l.id, index + 1)}>{IND_ICONS.chevronDown(18)}</button>
        </div></div>)}</div>
    </div></PopupPortal>}
  </>;
}
