"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import ModalPortal from "./ModalPortal";

export default function ModalWindow({ label, kind, onClose, children, width = 1120, height = 740 }: { label: string; kind: string; onClose: () => void; children: ReactNode; width?: number; height?: number }) {
  const [panel,setPanel] = useState<HTMLDivElement | null>(null);
  const close = useRef(onClose);close.current=onClose;
  useEffect(() => {
    if (!panel) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector("[data-day-modal]")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        close.current();
        return;
      }
      if (e.key !== "Tab") return;
      const active = document.activeElement;
      // Calendar filter/details popovers have their own portaled focus/keyboard scope.
      if (active instanceof Element && !panel.contains(active) && active.closest('[role="dialog"]')) return;
      const nodes = [...panel.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]')].filter(n => n.offsetParent !== null);
      const first = nodes[0], last = nodes.at(-1);
      if (!first) { e.preventDefault(); panel.focus(); }
      else if (e.shiftKey && (active === first || active === panel)) { e.preventDefault(); last!.focus(); }
      else if (!e.shiftKey && (active === last || active === panel)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [panel]);

  return <ModalPortal>
    <div data-terminal-modal-backdrop={kind} className="fixed inset-0 z-[70] flex items-center justify-center bg-black/35 backdrop-blur-[2px]" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
      <div ref={setPanel} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} data-terminal-modal={kind}
        className="flex flex-col overflow-hidden rounded-2xl border border-[var(--tv3-hair)] bg-[var(--tv3-card)] text-[var(--tv3-text)] shadow-[var(--tv3-shadow-pop)] outline-none"
        style={{width:`min(${width}px, calc(100vw / var(--app-display-scale, 1) - 48px))`,height:`min(${height}px, calc(100dvh / var(--app-display-scale, 1) - 96px))`}}>
        {children}
      </div>
    </div>
  </ModalPortal>;
}
