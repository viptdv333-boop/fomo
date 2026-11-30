"use client";

import { useEffect, useRef } from "react";
import { useT } from "@/lib/i18n/client";
import type { TerminalInstrument } from "@/lib/terminal-data";

const key = (i: TerminalInstrument) => `${i.source}:${i.dataTicker}`;
export default function MobileTickerWheel({ current, items, onPick, onSearch }: { current: TerminalInstrument; items: TerminalInstrument[]; onPick?: (i: TerminalInstrument) => void; onSearch: () => void }) {
  const { t } = useT();
  const button = useRef<HTMLButtonElement>(null);
  const touch = useRef<{ y: number; moved: boolean } | null>(null);
  const ignoreClickUntil = useRef(0);
  const index = items.findIndex((i) => key(i) === key(current));
  const step = (direction: number) => {
    if (items.length < 2 || !onPick) return;
    const from = index >= 0 ? index : direction > 0 ? -1 : 0;
    onPick(items[(from + direction + items.length) % items.length]);
  };
  const stepRef = useRef(step); stepRef.current = step;
  useEffect(() => {
    const el = button.current; if (!el) return;
    let delta = 0;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault(); delta += e.deltaY;
      if (Math.abs(delta) >= 24) { stepRef.current(delta > 0 ? 1 : -1); delta = 0; }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  const neighbor = (d: number) => index >= 0 && items.length > 1 ? items[(index + d + items.length) % items.length].ticker : "";
  return <button ref={button} type="button" data-ph="asset" data-ticker-wheel className="mobile-chart-ticker" title={t("mobile.chart.tickerWheel")} aria-label={`${t("shell.symbol.searchTitle")}: ${current.ticker}`}
    onPointerDown={(e) => { touch.current = { y: e.clientY, moved: false }; if (e.pointerType === "touch") e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerMove={(e) => { if (touch.current && Math.abs(e.clientY - touch.current.y) > 8) touch.current.moved = true; }}
    onPointerUp={(e) => { const start = touch.current; touch.current = null; if (start?.moved) { ignoreClickUntil.current = Date.now() + 500; const dy = e.clientY - start.y; if (Math.abs(dy) >= 18) step(dy < 0 ? 1 : -1); } }}
    onPointerCancel={() => { touch.current = null; ignoreClickUntil.current = Date.now() + 500; }}
    onClick={() => { if (Date.now() >= ignoreClickUntil.current) onSearch(); }}
    onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); step(e.key === "ArrowDown" ? 1 : -1); } }}>
    <span className="neighbor" aria-hidden="true">{neighbor(-1)}</span><span className="current">{current.ticker}</span><span className="neighbor" aria-hidden="true">{neighbor(1)}</span>
  </button>;
}
