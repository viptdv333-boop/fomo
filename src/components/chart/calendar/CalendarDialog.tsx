"use client";

import { useMemo, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { localZone, TIME_ZONES } from "@/lib/chart/settings";
import ModalWindow from "../ModalWindow";
import WorldCalendar from "./WorldCalendar";

/** The toolbar calendar stays over the running terminal, without changing its route or workspace. */
export default function CalendarDialog({ onClose }: { onClose: () => void }) {
  const { t } = useT();
  const local = useMemo(localZone, []);
  const [zone, setZone] = useState(() => {
    try {
      const saved = localStorage.getItem("fomo-calendar-tz");
      if (saved) { new Intl.DateTimeFormat("en", { timeZone: saved }); return saved; }
    } catch {}
    return local;
  });
  const zones = useMemo(() => [...new Set([zone, local, "UTC", ...TIME_ZONES.map(z => z.id)])], [zone, local]);


  return (
    <ModalWindow label={t("ec.title")} kind="calendar" onClose={onClose}>
          <WorldCalendar zone={zone} mode="dialog" onClose={onClose} zoneSlot={
            <select value={zone} aria-label={t("ec.tz")} onChange={e => { setZone(e.target.value); try { localStorage.setItem("fomo-calendar-tz", e.target.value); } catch {} }}
              className="h-8 max-w-[170px] rounded-[9px] bg-[var(--tv3-fill2)] px-1.5 text-[12px] font-semibold text-[var(--tv3-text)] outline-none">
              {zones.map(z => <option key={z} value={z}>{z === local ? `${z} (${t("ec.local")})` : z}</option>)}
            </select>
          } />
    </ModalWindow>
  );
}
