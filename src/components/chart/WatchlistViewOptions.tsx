"use client";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { openChannel } from "@/lib/chart/account-sync";
import { PopupPortal } from "./ModalPortal";
import { IND_ICONS } from "./icons";

export type WatchColumns = { price: boolean; change: boolean; percent: boolean; spark: boolean };
const DEFAULT: WatchColumns = { price: true, change: false, percent: true, spark: true };
const KEY = "fomo-watchlist-view-v1";
const EVENT = "fomo-watchlist-view-changed";
function read(): WatchColumns {
  try { const j = JSON.parse(localStorage.getItem(KEY) || "{}"); return Object.fromEntries(Object.entries(DEFAULT).map(([k, v]) => [k, typeof j[k] === "boolean" ? j[k] : v])) as WatchColumns; } catch { return DEFAULT; }
}
const channel = () => sync ??= openChannel({ kind: "terminal_watch_view", key: "default", lsKey: KEY, current: () => localStorage.getItem(KEY) ?? "", apply: () => window.dispatchEvent(new Event(EVENT)), isEmpty: j => !j, emptyJson: "" });
let sync: ReturnType<typeof openChannel> | undefined;
export function useWatchColumns() {
  const [value, setValue] = useState(DEFAULT);
  useEffect(() => {
    const load = () => setValue(read());
    const storage = (e: StorageEvent) => { if (e.key === KEY) load(); };
    load(); void channel().start(); window.addEventListener(EVENT, load); window.addEventListener("storage", storage);
    return () => { window.removeEventListener(EVENT, load); window.removeEventListener("storage", storage); };
  }, []);
  return [value, (patch: Partial<WatchColumns>) => { const next = { ...read(), ...patch }; channel().changed(JSON.stringify(next)); setValue(next); window.dispatchEvent(new Event(EVENT)); }] as const;
}
export default function WatchlistViewOptions({ value, onChange, sparkAvailable = true }: { value: WatchColumns; onChange: (p: Partial<WatchColumns>) => void; sparkAvailable?: boolean }) {
  const { t } = useT(); const button = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === "Escape") setPos(null); }; document.addEventListener("keydown", key); return () => document.removeEventListener("keydown", key); }, []);
  return <>
    <button ref={button} data-watch-columns className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--tv3-fill)] text-[#c29b56]" title={t("audit.columns")} aria-label={t("audit.columns")} aria-expanded={!!pos} onClick={() => { const r = button.current!.getBoundingClientRect(); setPos(pos ? null : { left: Math.max(8, Math.min(innerWidth - 300, r.right - 292)), top: r.bottom + 4 }); }}>{IND_ICONS.gear(18)}</button>
    {pos && <PopupPortal><div className="fixed inset-0 z-[70]" onClick={() => setPos(null)} /><div role="dialog" aria-label={t("audit.columns")} className="fixed z-[71] w-[292px] rounded-2xl bg-[var(--tv3-card)] p-3 text-[var(--tv3-text)] shadow-xl" style={pos}>
      <strong className="text-sm">{t("audit.columns")}</strong><div className="mt-2 grid grid-cols-2 gap-2">{(Object.keys(DEFAULT) as (keyof WatchColumns)[]).filter(key => key !== "spark" || sparkAvailable).map(key => <button key={key} aria-pressed={value[key]} onClick={() => onChange({ [key]: !value[key] })} className={`min-h-16 rounded-xl p-2 text-xs ${value[key] ? "bg-[var(--tv3-accent-soft)] text-[var(--tv3-accent)]" : "bg-[var(--tv3-fill)]"}`}>{t(`audit.${key}`)}</button>)}</div>
    </div></PopupPortal>}
  </>;
}
