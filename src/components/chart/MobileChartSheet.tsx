"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useBackLayer } from "@/components/app/useBackLayer";
import { useT } from "@/lib/i18n/client";
import ModalPortal from "./ModalPortal";
import "./mobile-chart-controls.css";

export default function MobileChartSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useT();
  const panel = useRef<HTMLElement>(null);
  const previousFocus = useRef(typeof document === "undefined" ? null : document.activeElement as HTMLElement | null);
  // ModalPortal can mount after our effect: focus when the actual panel attaches.
  const mountPanel = useCallback((node: HTMLElement | null) => { panel.current = node; node?.focus({ preventScroll: true }); }, []);
  const drag = useRef<number | null>(null);
  const [offset, setOffset] = useState(0);
  useBackLayer(true, onClose);
  useEffect(() => {
    const previous = previousFocus.current;
    return () => { requestAnimationFrame(() => {
      if (previous?.isConnected && !document.querySelector('[role="dialog"][aria-modal="true"]')) previous.focus({ preventScroll: true });
    }); };
  }, []);
  return <ModalPortal>
    <div className="mobile-chart-shade" onClick={onClose} />
    <section ref={mountPanel} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="mobile-chart-sheet" style={{ transform: `translateY(${offset}px)` }}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
        if (e.key === "Tab") {
          const all = [...(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, [tabindex="0"]') ?? [])];
          const first = all[0], last = all[all.length - 1];
          if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last?.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
        }
      }}>
      <div className="mobile-chart-grip" onPointerDown={(e) => { drag.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (drag.current !== null) setOffset(Math.max(0, e.clientY - drag.current)); }}
        onPointerUp={(e) => { const close = drag.current !== null && e.clientY - drag.current > 70; drag.current = null; setOffset(0); if (close) onClose(); }}
        onPointerCancel={() => { drag.current = null; setOffset(0); }}><i /></div>
      <header><h2>{title}</h2><button type="button" aria-label={t("shell.close")} onClick={onClose}>×</button></header>
      {children}
    </section>
  </ModalPortal>;
}
