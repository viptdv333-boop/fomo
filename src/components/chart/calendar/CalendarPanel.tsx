"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n/client";
import ModalPortal from "../ModalPortal";
import CalendarView from "./CalendarView";
import WorldCalendar from "./WorldCalendar";
import { useMainViewportTop } from "@/lib/use-main-viewport-top";

/** The economic calendar tab of the right panel; "expand" opens the whole-page calendar over the terminal. */
export default function CalendarPanel({ zone, visible }: { zone: string; visible: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="min-h-0 flex-1">
        <CalendarView variant="panel" zone={zone} visible={visible && !open} onExpand={() => setOpen(true)} />
      </div>
      {open && <CalendarLayer zone={zone} onClose={() => setOpen(false)} />}
    </>
  );
}

/** A fixed layer from the bottom of the site header to the bottom of the viewport, edge to edge (the same rule as the terminal). */
export function CalendarLayer({ zone, onClose }: { zone: string; onClose: () => void }) {
  const { t } = useT();
  const top = useMainViewportTop();
  return (
    <ModalPortal>
      <div role="dialog" aria-label={t("ec.title")} className="fixed inset-x-0 z-[70] bg-[var(--tv3-card)]" style={{ top, bottom: "var(--app-fixed-bottom, 0px)" }}>
        <WorldCalendar zone={zone} mode="layer" onClose={onClose} />
      </div>
    </ModalPortal>
  );
}
