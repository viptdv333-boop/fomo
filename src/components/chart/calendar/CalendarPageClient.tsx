"use client";

import { useEffect, useMemo, useState } from "react";
import { useT } from "@/lib/i18n/client";
import DemoGate from "@/components/shared/DemoGate";
import { TIME_ZONES, localZone } from "@/lib/chart/settings";
import CalendarRemindersHost from "./CalendarRemindersHost";
import WorldCalendar from "./WorldCalendar";
import "../terminal-v3.css";
import { useMainViewportTop } from "@/lib/use-main-viewport-top";

const TZ_LS = "fomo-calendar-tz";

/** The public /calendar page: the whole-page calendar under the site header, with a time zone picker. */
export default function CalendarPageClient() {
  const { t } = useT();
  const top = useMainViewportTop();
  const [zone, setZone] = useState("UTC");
  const local = useMemo(() => localZone(), []);

  useEffect(() => {
    let saved = "";
    try {
      saved = localStorage.getItem(TZ_LS) || "";
    } catch {}
    setZone(saved || local);
  }, [local]);

  const zones = useMemo(() => {
    const ids = new Set<string>([local, "UTC", ...TIME_ZONES.map((z) => z.id)]);
    return [...ids];
  }, [local]);

  return (
    <div className="tv3 fixed inset-x-0 bottom-[var(--app-overlay-bottom-inset,var(--app-bottom-inset,0px))] z-40 bg-[var(--tv3-card)]" style={{ top }}>
      {/* reminders kept in this browser (guests) and the pop-up for server notifications fire here too */}
      <CalendarRemindersHost />
      {/* a guest uses the calendar freely for a limited daily demo time, then sees it blurred under a sign-in card */}
      <DemoGate kind="calendar" path="/calendar">
        <WorldCalendar
          zone={zone}
          mode="page"
          zoneSlot={
            <select
              value={zone}
              aria-label={t("ec.tz")}
              onChange={(e) => {
                setZone(e.target.value);
                try {
                  localStorage.setItem(TZ_LS, e.target.value);
                } catch {}
              }}
              className="h-7 max-w-[170px] rounded-[9px] bg-[var(--tv3-fill2)] px-1.5 text-[12px] font-semibold text-[var(--tv3-text)] outline-none"
            >
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z === local ? `${z} (${t("ec.local")})` : z}
                </option>
              ))}
            </select>
          }
        />
      </DemoGate>
    </div>
  );
}
