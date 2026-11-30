"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useBackLayer } from "@/components/app/useBackLayer";
import { appDisplayScale } from "@/lib/app-display-scale";
import { PopupPortal } from "./ModalPortal";
import "./mobile-drum.css";

export type DrumEntry = { id: string; label: string; icon?: ReactNode };
const ROW = 44;

function DrumPopup({ entries, current, label, anchor, offset, dragging, onChange, onClose, onRelease, allLabel, onAll }: {
  entries: DrumEntry[]; current: string; label: string; anchor: DOMRect; offset: number | null; dragging: boolean;
  onChange: (id: string) => void; onClose: () => void; onRelease: () => void; allLabel?: string; onAll?: () => void;
}) {
  const uid = useId();
  const first = useRef(Math.max(0, entries.findIndex((i) => i.id === current)));
  const [position, setPosition] = useState(first.current);
  const viewport = useRef<HTMLDivElement>(null);
  const raf = useRef(0), settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ entries, onChange, offset }); latest.current = { entries, onChange, offset };
  const chosen = useRef(current);
  const commit = () => {
    if (latest.current.offset !== null || !viewport.current) return;
    const row = latest.current.entries[Math.max(0, Math.min(latest.current.entries.length - 1, Math.round(viewport.current.scrollTop / ROW)))];
    if (row && row.id !== chosen.current) { chosen.current = row.id; latest.current.onChange(row.id); }
  };
  const finish = () => { commit(); onClose(); };
  useBackLayer(true, finish);
  const queue = () => { if (settle.current) clearTimeout(settle.current); settle.current = setTimeout(commit, 180); };
  useLayoutEffect(() => { if (viewport.current) { viewport.current.scrollTop = first.current * ROW; viewport.current.focus({ preventScroll: true }); } }, []);
  useLayoutEffect(() => {
    const el = viewport.current; if (!el) return;
    if (offset !== null) {
      el.style.scrollSnapType = "none"; el.scrollTop = first.current * ROW + offset; setPosition(el.scrollTop / ROW);
      // Release wheel/key input only after the popup actually applied it (also on a slow first mount).
      if (!dragging) { const timer = setTimeout(onRelease, 80); return () => clearTimeout(timer); }
    } else { el.style.scrollSnapType = "y mandatory"; el.scrollTo({ top: Math.round(el.scrollTop / ROW) * ROW, behavior: "smooth" }); queue(); }
  }, [offset, dragging]);
  useEffect(() => () => { cancelAnimationFrame(raf.current); if (settle.current) clearTimeout(settle.current); }, []);
  const scale = appDisplayScale(), width = Math.min(270 * scale, window.innerWidth - 16);
  const height = (220 + 30 + (onAll ? 40 : 0)) * scale;
  const left = Math.max(8, Math.min(anchor.left + anchor.width / 2 - width / 2, window.innerWidth - width - 8));
  const top = Math.max(8, anchor.top - height - 8);
  return <PopupPortal>
    <div className="mobile-drum-shade" onClick={finish} />
    <div className="mobile-drum-popup" data-mobile-drum-picker style={{ top, left, width: width / scale }}>
      <div className="mobile-drum-title">{label}</div>
      <div className="mobile-drum-cylinder">
        <div className="mobile-drum-selection" />
        <div ref={viewport} className="mobile-drum-scroll" role="listbox" tabIndex={0} aria-label={label} aria-activedescendant={`${uid}-${Math.round(position)}`}
          onPointerDown={onRelease}
          onScroll={() => { cancelAnimationFrame(raf.current); raf.current = requestAnimationFrame(() => { if (viewport.current) setPosition(viewport.current.scrollTop / ROW); }); queue(); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") { e.preventDefault(); finish(); }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); onRelease(); viewport.current?.scrollTo({ top: Math.max(0, Math.min(entries.length - 1, Math.round(position) + (e.key === "ArrowDown" ? 1 : -1))) * ROW, behavior: "smooth" }); }
            if (e.key === "Enter") { e.preventDefault(); commit(); onClose(); }
          }}>
          {entries.map((row, i) => {
            const distance = Math.abs(i - position);
            return <div key={row.id} id={`${uid}-${i}`} role="option" aria-selected={Math.round(position) === i} className="mobile-drum-row"
              onClick={() => { onRelease(); if (Math.abs(position - i) < .1) { onChange(row.id); onClose(); } else viewport.current?.scrollTo({ top: i * ROW, behavior: "smooth" }); }}>
              <span style={{ opacity: Math.max(.12, 1 - distance * .32), transform: `scale(${Math.max(.7, 1.22 - distance * .2)}) rotateX(${Math.max(-55, Math.min(55, (position - i) * 18))}deg)` }}>{row.icon}<b>{row.label}</b></span>
            </div>;
          })}
        </div>
      </div>
      {onAll && <button type="button" className="mobile-drum-all" onClick={() => { onClose(); onAll(); }}>{allLabel}</button>}
    </div>
  </PopupPortal>;
}

/** Actual scrolling rows, shared by the symbol and timeframe selectors. */
export default function MobileDrumControl({ entries, current, label, ph, children, onChange, onTap, allLabel, onAll, className = "" }: {
  entries: DrumEntry[]; current: string; label: string; ph: "asset" | "tf"; children: ReactNode;
  onChange: (id: string) => void; onTap?: () => void; allLabel?: string; onAll?: () => void; className?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [offset, setOffset] = useState<number | null>(null);
  const pointer = useRef<{ y: number; moved: boolean } | null>(null);
  const ignore = useRef(0), wheelOffset = useRef(0);
  const open = () => { if (trigger.current) setAnchor(trigger.current.getBoundingClientRect()); };
  const close = () => { setAnchor(null); setOffset(null); wheelOffset.current = 0; trigger.current?.focus(); };
  const nudge = useRef((delta: number) => {});
  nudge.current = (delta) => { open(); wheelOffset.current += delta; setOffset(wheelOffset.current); };
  useEffect(() => {
    const el = trigger.current; if (!el) return;
    const wheel = (e: WheelEvent) => { if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return; e.preventDefault(); nudge.current(e.deltaY / appDisplayScale()); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  return <>
    <button ref={trigger} type="button" className={`mobile-drum-trigger ${className}`} data-ph={ph} data-ticker-wheel={ph === "asset" ? "" : undefined} data-current={current}
      title={label} aria-label={label} aria-haspopup="listbox" aria-expanded={!!anchor}
      onPointerDown={(e) => { ignore.current = 0; pointer.current = { y: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { const p = pointer.current; if (!p) return; const dy = p.y - e.clientY; if (Math.abs(dy) > 5 || p.moved) { p.moved = true; open(); setOffset(dy / appDisplayScale()); } }}
      onPointerUp={() => { if (pointer.current?.moved) { ignore.current = Date.now() + 500; setOffset(null); } pointer.current = null; }}
      onPointerCancel={() => { pointer.current = null; ignore.current = Date.now() + 500; setOffset(null); }}
      onClick={() => { if (Date.now() < ignore.current) return; if (anchor) close(); else if (onTap) onTap(); else open(); }}
      onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); nudge.current((e.key === "ArrowDown" ? 1 : -1) * ROW); } }}>
      {children}
    </button>
    {anchor && <DrumPopup entries={entries} current={current} label={label} anchor={anchor} offset={offset} dragging={pointer.current?.moved ?? false} onChange={onChange} onClose={close} onRelease={() => setOffset(null)} allLabel={allLabel} onAll={onAll} />}
  </>;
}
