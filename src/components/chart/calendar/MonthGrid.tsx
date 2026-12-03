"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { dayCounts, outsideCoverage, pickFit, type GridCell } from "@/lib/calendar/grid";
import { addDays, formatClock, formatDayHeading } from "@/lib/calendar/time";
import type { CalEvent } from "@/lib/calendar/types";
import Flag from "../Flag";
import { mayHaveBrief, useBriefs } from "@/lib/calendar/useBriefs";
import { useReminders } from "@/lib/calendar/reminders";
import { EC_ICONS } from "../icons-econ";
import { IMPACT_COLOR } from "./parts";
import { useIsPhone } from "./useViewport";
import { appDisplayScale } from "@/lib/app-display-scale";

interface Props {
  cells: GridCell[];
  /** events that passed the filters */
  events: CalEvent[];
  zone: string;
  locale: string;
  coverage: { from: number; to: number } | null;
  /** squares keep their height on the whole page: rows share the free height */
  fill?: boolean;
  onOpenDay: (date: string, eventId?: string) => void;
}

/* Which rows a square shows first when it cannot show all: the important ones, bond-coupon rows last (there are dozens of them), then time order.
   The day modal keeps the plain time order. */
const weight = (e: CalEvent) => (e.gk === "corp.coupon" ? -1 : e.impact);
const byWeight = (list: CalEvent[]): CalEvent[] => [...list].sort((a, b) => weight(b) - weight(a) || a.ts - b.ts);

/* Heights (px) of the parts of a square on a desktop: the day number line + paddings, an event row without / with the brief line,
   the «+N more» line. Rows that do not fit in the measured square are folded into «+N more». */
const CELL_CHROME = 36;
const ROW_PLAIN = 17;
const ROW_BRIEF = 31;
const MORE_ROW = 16;

/**
 * The month of squares: 7 columns (Mon..Sun), a list of the day's events in every square (most important kept when there are
 * many, shown in time order, "+N more" for the rest; the number of rows follows the height of the squares), weekends dimmed, today ringed. Click / Enter opens the day; a click on an
 * event row opens the day on that event. Arrow keys move between squares. On a phone the week pans horizontally to keep titles readable.
 */
export default function MonthGrid({ cells, events, zone, locale, coverage, fill = true, onOpenDay }: Props) {
  const { t, locale: appLocale } = useT();
  const phone = useIsPhone();
  const { ready, get: briefOf } = useBriefs();
  // a set reminder shows as a tiny amber bell (the bell itself, to set / remove, is in the day modal and the event popup)
  const reminders = useReminders();
  const remindedIds = useMemo(() => new Set(reminders.map((r) => r.id)), [reminders]);
  const gridRef = useRef<HTMLDivElement>(null);
  const [cellH, setCellH] = useState(150);
  const by = useMemo(() => dayCounts(events, zone), [events, zone]);
  const refs = useRef(new Map<string, HTMLElement>());
  const [focusDate, setFocusDate] = useState<string | null>(null);
  const todayCell = cells.find((c) => c.today && !c.outside)?.date ?? cells.find(c => !c.outside)?.date;
  const tab = focusDate && cells.some((c) => c.date === focusDate) ? focusDate : todayCell;
  const heads = useMemo(() => cells.slice(0, 7).map((c) => ({ long: formatDayHeading(c.date, locale, { weekday: "long" }), short: formatDayHeading(c.date, locale, { weekday: "short" }) })), [cells, locale]);

  // the squares share the free height (at least 150px): measure one, so a day shows as many rows as really fit
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => {
      const c = el.querySelector<HTMLElement>('[role="gridcell"]');
      if (c && c.offsetHeight > 0) setCellH((h) => (h === c.offsetHeight ? h : c.offsetHeight));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const rowCost = (e: CalEvent) => phone ? 56 : mayHaveBrief(e, appLocale) ? ROW_BRIEF : ROW_PLAIN;

  // Phone cells retain readable event names. Pan through the week, starting on
  // today (or the first selected day), without moving it again as data arrives.
  const firstDate = cells[0]?.date;
  useEffect(() => {
    if (!phone) return;
    const scroller = gridRef.current?.parentElement?.parentElement;
    const cell = todayCell ? refs.current.get(todayCell) : undefined;
    if (!scroller || !cell) return;
    const left = (cell.getBoundingClientRect().left - scroller.getBoundingClientRect().left) / appDisplayScale();
    scroller.scrollLeft += left - Math.max(0, (scroller.clientWidth - cell.offsetWidth) / 2);
  }, [phone, firstDate, todayCell]);

  const move = (date: string, delta: number) => {
    const next = addDays(date, delta);
    const el = refs.current.get(next);
    if (el && !cells.find(c => c.date === next)?.outside) {
      setFocusDate(next);
      el.focus();
    }
  };

  const onKey = (e: React.KeyboardEvent, date: string) => {
    if (e.target !== e.currentTarget) return; // keys inside an event row keep their own meaning
    switch (e.key) {
      case "Enter":
      case " ":
        e.preventDefault();
        onOpenDay(date);
        break;
      case "ArrowLeft":
        e.preventDefault();
        move(date, -1);
        break;
      case "ArrowRight":
        e.preventDefault();
        move(date, 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        move(date, -7);
        break;
      case "ArrowDown":
        e.preventDefault();
        move(date, 7);
        break;
      case "Home":
        e.preventDefault();
        move(date, -(cells.findIndex((c) => c.date === date) % 7));
        break;
      case "End":
        e.preventDefault();
        move(date, 6 - (cells.findIndex((c) => c.date === date) % 7));
        break;
    }
  };

  return (
    <div role="grid" aria-label={t("ec.title")} className={`flex min-h-0 flex-col max-sm:min-w-[1050px] ${fill ? "h-full" : ""}`}>
      <div role="row" className="sticky top-0 z-[8] grid shrink-0 grid-cols-7 border-b border-[var(--tv3-hair)] bg-[var(--tv3-card)] text-center text-[10px] font-semibold uppercase tracking-wide text-[var(--tv3-muted)] sm:text-[11px]">
        {heads.map((h, i) => (
          <div key={i} role="columnheader" className={`py-1.5 ${i >= 5 ? "opacity-60" : ""}`} title={h.long}>
            <span className="sm:hidden">{h.short.slice(0, 2)}</span>
            <span className="hidden sm:inline">{h.short}</span>
          </div>
        ))}
      </div>
      <div ref={gridRef} className={`grid flex-1 grid-cols-7 auto-rows-[minmax(180px,1fr)] sm:auto-rows-[minmax(150px,1fr)]`}>
        {cells.map((c) => {
          const b = by.get(c.date);
          const none = !!c.outside || outsideCoverage(c.date, coverage, zone);
          const { shown, more, total } = b ? pickFit(byWeight(b.events), cellH - CELL_CHROME, rowCost, MORE_ROW) : { shown: [] as CalEvent[], more: 0, total: 0 };
          const high = b?.byImpact[2] ?? 0;
          const day = Number(c.date.slice(8));
          return (
            <div
              key={c.date}
              ref={(el) => {
                if (el) refs.current.set(c.date, el);
                else refs.current.delete(c.date);
              }}
              role="gridcell"
              aria-disabled={none || undefined}
              tabIndex={!c.outside && tab === c.date ? 0 : -1}
              data-date={c.date}
              aria-label={c.outside ? formatDayHeading(c.date, locale) : `${formatDayHeading(c.date, locale)}, ${none ? t("ec.nodata") : t("ec.nEvents", { n: total })}`}
              onClick={() => !none && onOpenDay(c.date)}
              onFocus={() => setFocusDate(c.date)}
              onKeyDown={(e) => !c.outside && onKey(e, c.date)}
              className={`relative flex min-w-0 flex-col gap-0.5 overflow-hidden border-b border-r border-[var(--tv3-hair)] p-1 outline-none transition focus-visible:z-[2] focus-visible:ring-2 focus-visible:ring-[var(--tv3-accent)] sm:gap-1 sm:p-1.5 ${none ? "cursor-default" : "cursor-pointer hover:bg-[var(--tv3-fill3)]"} ${
                c.weekend ? "bg-[var(--tv3-fill3)]" : ""
              } ${c.today && !c.outside ? "bg-[var(--tv3-accent-soft)] ring-1 ring-inset ring-[var(--tv3-accent)]" : ""} ${c.outside ? "opacity-40" : c.past && !c.today ? "opacity-75" : ""}`}
            >
              <div className="flex items-center gap-1">
                <span
                  className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-semibold tabular-nums sm:text-xs ${
                    c.today ? "bg-[var(--tv3-accent)] text-white" : c.weekend ? "text-[var(--tv3-muted)]" : "text-[var(--tv3-text2)]"
                  }`}
                >
                  {day}
                </span>
                {(c.first || c.date === cells[0].date) && <span className="text-[10px] font-semibold uppercase text-[var(--tv3-muted)]">{formatDayHeading(c.date, locale, { month: "short" })}</span>}
                <span className="ml-auto flex items-center gap-1">
                  {high > 0 && (
                    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-none text-white" title={t("ec.impact.3")}>
                      {high}
                    </span>
                  )}
                  {total > 0 && <span className="text-[10px] tabular-nums text-[var(--tv3-muted)]">{total}</span>}
                </span>
              </div>

              {c.outside ? null : none ? (
                <span className="mt-auto pb-1 text-center text-[10px] leading-tight text-[var(--tv3-muted)]">{t("ec.nodata")}</span>
              ) : (
                <>
                  <div className="flex min-h-0 flex-col gap-px">
                    {shown.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        tabIndex={-1}
                        data-ev={e.id}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onOpenDay(c.date, e.id);
                        }}
                        title={`${e.allDay ? "" : formatClock(e.ts, zone) + " "}${e.event}${briefOf(e) ? `\n${briefOf(e)}` : ""}`}
                        className={`flex w-full min-w-0 flex-col rounded px-0.5 py-px text-left text-[11px] leading-tight hover:bg-black/5 max-sm:gap-0.5 max-sm:rounded-md max-sm:bg-[var(--tv3-fill)] max-sm:px-1 max-sm:py-1 max-sm:text-xs ${e.category === "moex" ? "border-l-2 border-sky-500 pl-1" : e.category === "commodity" ? "border-l-2 border-lime-600 pl-1" : e.category === "ru" ? "border-l-2 border-teal-600 pl-1" : ""}`}
                      >
                        <span className="flex w-full min-w-0 items-center gap-1 max-sm:flex-wrap">
                          <span className="w-[30px] shrink-0 tabular-nums text-[10px] text-[var(--tv3-muted)]">{e.allDay ? "•" : formatClock(e.ts, zone)}</span>
                          <Flag code={e.country} width={14} />
                          <span className="min-w-0 flex-1 truncate text-[var(--tv3-text)] max-sm:order-last max-sm:basis-full max-sm:whitespace-normal max-sm:line-clamp-2">{e.event}</span>
                          {remindedIds.has(e.id) && (
                            <span className="inline-flex h-[11px] w-[11px] shrink-0 items-center justify-center text-amber-500" aria-hidden="true">
                              <span className="inline-block scale-[0.5]">{EC_ICONS.bellOn}</span>
                            </span>
                          )}
                          <span className="h-[7px] w-[7px] shrink-0 rounded-full max-sm:ml-auto" style={{ background: IMPACT_COLOR[e.impact] }} />
                        </span>
                        {/* the market impact in one line under every title (the full text is in the tooltip) */}
                        {ready && briefOf(e) && <span className="hidden w-full truncate pl-[30px] text-[11px] leading-[14px] text-[var(--tv3-muted)] sm:block">{briefOf(e)}</span>}
                      </button>
                    ))}
                    {more > 0 && <span className="px-0.5 text-[10.5px] font-medium text-[var(--tv3-muted)]">{t("ec.more", { n: more })}</span>}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
