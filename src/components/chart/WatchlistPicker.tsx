"use client";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { PopupPortal } from "./ModalPortal";
import { IND_ICONS } from "./icons";

interface List { id: string; name: string; count: number; color?: string }
interface Props { lists: List[]; activeId: string; selectList: (id: string) => void; moveList: (id: string, to: number) => void; colorList: (id: string, color: string) => void; createList: (name: string) => string | null | undefined }
export default function WatchlistPicker({ wl }: { wl: Props }) {
  const { t } = useT(); const button = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [adding,setAdding] = useState(false);
  const [name,setName] = useState("");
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
      <div className="mt-3 shrink-0 border-t border-[var(--tv3-hair)] pt-3">
        {adding ? <form onSubmit={e => {e.preventDefault();const value=name.trim();if(value && wl.createList(value)){setAdding(false);setName("");setPos(null);}}} className="flex gap-2">
          <input autoFocus maxLength={40} aria-label={t("wl.namePh")} placeholder={t("wl.namePh")} value={name} onChange={e=>setName(e.target.value)} className="h-9 min-w-0 flex-1 rounded-lg bg-[var(--tv3-fill)] px-2 text-[13px] outline-none focus:ring-2 focus:ring-[var(--tv3-accent)]" />
          <button type="submit" disabled={!name.trim()} className="h-9 rounded-lg bg-[var(--tv3-accent)] px-3 text-[13px] font-semibold text-white disabled:opacity-40">{t("wl.new")}</button>
        </form> : <button type="button" data-wl-add disabled={wl.lists.length>20} title={wl.lists.length>20?t("wl.limit"):t("wl.new")} onClick={()=>{setName("");setAdding(true);}} className="tv3-press flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-[var(--tv3-accent-soft)] text-[13px] font-semibold text-[var(--tv3-accent)] disabled:opacity-40"><span aria-hidden>＋</span>{t("wl.new")}</button>}
      </div>
    </div></PopupPortal>}
  </>;
}
