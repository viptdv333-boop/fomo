"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";
import { useT } from "@/lib/i18n/client";
import { appDisplayScale } from "@/lib/app-display-scale";
import type { ChartEngine } from "@/lib/chart/engine";
import type { IndicatorsController } from "@/lib/chart/indicators/controller";
import MacGlyph from "./MacGlyph";
import { getIndicatorDef } from "@/lib/chart/indicators/registry";
import { setIndTranslator } from "@/lib/chart/indicators/ind-text";
import { WIN_PANE, WIN_PREFIX } from "@/lib/chart/windows-layout";
import IndicatorEditor from "./IndicatorEditor";
import { PopupPortal } from "./ModalPortal";
import IndicatorSettingsDialog from "./IndicatorSettingsDialog";
import { IND_ICONS } from "./icons";
import { useDesktopIndicatorPanel } from "./useFloatingIndicatorPanel";

/* TradingView-like indicator legend: a React overlay at the top-left of the chart (under the symbol status line)
   and at the top of every indicator pane. Values follow the crosshair; row actions appear on hover (or on tap). */

interface Props {
  controller: IndicatorsController;
  getEngine: () => ChartEngine | null;
  /** The element the chart engine is mounted in (pointer events are read from it). */
  hostRef: RefObject<HTMLElement | null>;
  /** Distance from the top of the chart to the first indicator row, below the symbol / OHLC status line. */
  mainTop?: number;
  /** The legend of an extra window (its tile has its own engine): only the indicators of that window, no «Indicators ( N )» list. */
  winId?: string;
  /** The engine exists (the legend listens to its crosshair). */
  ready?: boolean;
  /** Chips that sit in the row of the «Indicators» pill, right of it (the compared symbols): they must not cover the indicators' own tables. */
  trailing?: ReactNode;
  /** «Alert on this indicator»: opens the indicator-alert form on the row's indicator (the price chart's and the windows' rows alike). */
  onAlert?: (uid: string) => void;
}

/** Pane id of the controller -> pane id inside the engine that draws it (the panes of a window live in the pane WIN_PANE of its own engine). */
const enginePane = (pid: string) => (pid.endsWith(":p") ? "main" : pid.startsWith(WIN_PREFIX) ? WIN_PANE : pid);

type LegendOffset = { x: number; y: number };

function clampLegendOffset(offset: LegendOffset, host: HTMLElement, pill: HTMLElement, top: number): LegendOffset {
  const maxX = Math.max(0, host.clientWidth - pill.offsetWidth - 12);
  const maxY = Math.max(0, host.clientHeight - top - pill.offsetHeight - 44);
  return { x: Math.min(maxX, Math.max(0, offset.x)), y: Math.min(maxY, Math.max(-top, offset.y)) };
}

export default function IndicatorLegend({ controller, getEngine, hostRef, mainTop = 6, winId, ready = true, trailing, onAlert }: Props) {
  const { t } = useT();
  const desktopFloating = useDesktopIndicatorPanel() && !winId;
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [collapsed, setCollapsed] = useState(true);
  const [menuUid, setMenuUid] = useState<string | null>(null);
  const [settingsUid, setSettingsUid] = useState<string | null>(null);
  const [editScript, setEditScript] = useState<string | null>(null);
  const [activeUid, setActiveUid] = useState<string | null>(null);
  const [tops, setTops] = useState<Record<string, number>>({});
  /* the menu of a row in an extra window (a small tile would clip it): fixed, in page coordinates */
  const [fixedPos, setFixedPos] = useState<{ left: number; top?: number; bottom?: number; maxH: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  /* the user can drag the «Indicators» pill (and the list under it) off the price: the shift is kept on this device */
  const [off, setOff] = useState<LegendOffset>(() => {
    try {
      const j = JSON.parse(localStorage.getItem("fomo-ind-legend-off") || "null");
      if (j && Number.isFinite(j.x) && Number.isFinite(j.y)) return { x: j.x, y: j.y };
    } catch {}
    return { x: 0, y: 0 };
  });
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; origin: LegendOffset; position: LegendOffset | null } | null>(null);
  const justDragged = useRef(false);
  const onPillDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || dragRef.current) return;
    justDragged.current = false;
    dragRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, origin: off, position: null };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPillMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    const host = hostRef.current;
    if (!d || d.pointerId !== e.pointerId || !host) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.position && Math.hypot(dx, dy) < 5) return;
    const scale = appDisplayScale();
    d.position = clampLegendOffset({ x: d.origin.x + dx / scale, y: d.origin.y + dy / scale }, host, e.currentTarget, mainTop);
    setOff(d.position);
  };
  const onPillUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (!d.position) return;
    justDragged.current = true;
    try {
      localStorage.setItem("fomo-ind-legend-off", JSON.stringify(d.position));
    } catch {}
  };
  const raf = useRef(0);


  /* the canvas legend steps aside for the whole lifetime of this overlay */
  useEffect(() => {
    if (winId) return;
    controller.setExternalLegend(true);
    return () => controller.setExternalLegend(false);
  }, [controller, winId]);

  /* canvas / legend texts of the pattern indicators (Elliott waves) are translated through the same dictionary */
  useEffect(() => {
    setIndTranslator(t);
    getEngine()?.requestRedraw();
    tick();
  }, [t, getEngine]);

  /* the pane of an indicator that another chart draws (the legend of the price chart does not list the windows, a window lists only its own) */
  const foreign = useCallback((pid: string) => (winId ? pid !== WIN_PREFIX + winId && pid !== WIN_PREFIX + winId + ":p" : pid.startsWith(WIN_PREFIX)), [winId]);

  /* pane positions */
  const measure = useCallback(() => {
    const eng = getEngine();
    if (!eng) return;
    const next: Record<string, number> = {};
    for (const inst of controller.list()) {
      const pid = controller.paneOf(inst.uid);
      if (pid === "main" || next[pid] !== undefined || foreign(pid)) continue;
      const r = eng.getPaneRect(enginePane(pid));
      if (r) next[pid] = r.top;
    }
    setTops((prev) => {
      const a = Object.keys(prev);
      const b = Object.keys(next);
      if (a.length === b.length && b.every((k) => prev[k] === next[k])) return prev;
      return next;
    });
  }, [controller, getEngine, foreign]);

  const scheduleMeasure = useCallback(() => {
    cancelAnimationFrame(raf.current);
    // two frames: the engine lays its panes out in its own animation frame
    raf.current = requestAnimationFrame(() => {
      raf.current = requestAnimationFrame(measure);
    });
  }, [measure]);

  /* redraw on structure changes and when the values change */
  useEffect(() => {
    let pending = 0;
    const onData = () => {
      if (pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        tick();
      });
    };
    const offA = controller.subscribe(() => {
      onData();
      scheduleMeasure();
    });
    const offB = controller.subscribeData(onData);
    scheduleMeasure();
    return () => {
      offA();
      offB();
      cancelAnimationFrame(pending);
      cancelAnimationFrame(raf.current);
    };
  }, [controller, scheduleMeasure]);

  /* crosshair bar + geometry changes, read from the chart host's pointer events */
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const idxAt = (e: PointerEvent): number | null => {
      const eng = getEngine();
      if (!eng) return null;
      const r = host.getBoundingClientRect();
      const scale = appDisplayScale();
      const x = (e.clientX - r.left) / scale - eng.getPlotOffsetX();
      const y = (e.clientY - r.top) / scale;
      const { width, height } = eng.getPlotSize();
      if (x < 0 || y < 0 || x > width || y > height) return null;
      const n = eng.getCandles().length;
      if (n === 0) return null;
      return Math.max(0, Math.min(n - 1, Math.round(eng.xToIndex(x))));
    };
    const onMove = (e: PointerEvent) => {
      setHoverIdx(idxAt(e));
      if (e.buttons) scheduleMeasure();
    };
    const onLeave = (e: PointerEvent) => {
      const rt = e.relatedTarget as Node | null;
      if (rt && rootRef.current?.contains(rt)) return;
      setHoverIdx(null);
    };
    const onUp = () => scheduleMeasure();
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerleave", onLeave);
    host.addEventListener("pointerup", onUp);
    host.addEventListener("wheel", onUp, { passive: true });
    const ro = new ResizeObserver(scheduleMeasure);
    ro.observe(host);
    return () => {
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointerup", onUp);
      host.removeEventListener("wheel", onUp);
      ro.disconnect();
    };
  }, [hostRef, getEngine, scheduleMeasure]);

  /* the engine appeared (a window builds its engine after the first render) */
  useEffect(() => {
    if (ready) scheduleMeasure();
  }, [ready, scheduleMeasure]);

  /* the crosshair of another window (or of another chart) moves the values of this legend too */
  useEffect(() => {
    const eng = ready ? getEngine() : null;
    if (!eng) return;
    return eng.addCrosshairListener((time) => {
      if (time === null) return setHoverIdx(null);
      const n = eng.getCandles().length;
      if (n > 0) setHoverIdx(Math.max(0, Math.min(n - 1, Math.round(eng.getIndexForTime(time)))));
    });
  }, [ready, getEngine]);

  /* close the "more" menu on outside click / Escape */
  useEffect(() => {
    if (!menuUid) return;
    const close = (e: MouseEvent | TouchEvent) => {
      // the menu of a row in a window is rendered at the top level of the page (above the windows): a press on it is not «outside»
      const t = e.target as Element | null;
      if (rootRef.current && !rootRef.current.contains(t as Node) && !t?.closest?.("[data-lg-menu]")) setMenuUid(null);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setMenuUid(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
      document.removeEventListener("keydown", key);
    };
  }, [menuUid]);

  // the list is collapsed on every load (the choice is not kept); while it is collapsed the names in the indicator panes under the chart are hidden too
  const toggleCollapsed = () => setCollapsed((c) => !c);

  const eng = getEngine();
  const n = eng ? eng.getCandles().length : 0;
  const index = n === 0 ? 0 : hoverIdx === null ? n - 1 : Math.min(n - 1, hoverIdx);
  const list = controller.list();

  const groups = new Map<string, string[]>();
  for (const inst of list) {
    const pid = controller.paneOf(inst.uid);
    if (foreign(pid)) continue;
    const arr = groups.get(pid);
    if (arr) arr.push(inst.uid);
    else groups.set(pid, [inst.uid]);
  }

  const btn =
    "tv3-press flex h-[21px] w-[21px] cursor-pointer items-center justify-center rounded-md text-[var(--tv3-text2)] hover:bg-gray-500/15 hover:text-[var(--tv3-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tv3-accent)]";

  const renderMenu = (uid: string, pos: string, style?: CSSProperties) => {
    const info = controller.legendInfo(uid, index);
    const inst = list.find((i) => i.uid === uid);
    if (!info || !inst) return null;
    const inWin = info.pane.startsWith(WIN_PREFIX);
    const move = controller.canMove(uid) && !inWin;
    const inOwn = info.pane !== "main";
    // windows: «move to a new window / to window N / back to the main chart»
    const winsOn = controller.windowsAvailable() && controller.canWindow(uid);
    const winIds = controller.windowIds();
    const curWin = controller.windowOf(uid);
    return (
      <div role="menu" data-lg-menu className={`${pos} w-56 rounded-xl tv3-pop py-1 text-xs text-[var(--tv3-text)] shadow-[var(--tv3-shadow-pop)]`} style={style}>
        <MenuItem
          icon={IND_ICONS.gear(16)}
          label={t("ind2.lg.settings")}
          onClick={() => {
            setMenuUid(null);
            setSettingsUid(uid);
          }}
        />
        {onAlert && (
          <MenuItem
            icon={<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4" /></svg>}
            label={t("indal.title")}
            onClick={() => {
              setMenuUid(null);
              onAlert(uid);
            }}
          />
        )}
        <MenuItem
          icon={IND_ICONS.copy(16)}
          label={t("ind2.lg.clone")}
          onClick={() => {
            setMenuUid(null);
            controller.clone(uid);
          }}
        />
        {move && (
          <MenuItem
            icon={IND_ICONS.pane(16)}
            label={inOwn ? t("ind2.lg.moveMain") : t("ind2.lg.moveOwn")}
            onClick={() => {
              setMenuUid(null);
              controller.move(uid, inOwn ? "main" : "own");
            }}
          />
        )}
        {winsOn && controller.canAddWindow() && (
          <MenuItem
            icon={IND_ICONS.pane(16)}
            label={t("win.moveNew")}
            onClick={() => {
              setMenuUid(null);
              controller.moveToWindow(uid, "new");
            }}
          />
        )}
        {winsOn &&
          winIds
            .filter((w) => w !== curWin)
            .map((w) => (
              <MenuItem
                key={w}
                icon={IND_ICONS.pane(16)}
                label={t("win.moveTo", { title: controller.windowTitle(w, t("win.indTitleEmpty")) })}
                onClick={() => {
                  setMenuUid(null);
                  controller.moveToWindow(uid, w);
                }}
              />
            ))}
        {curWin && (
          <MenuItem
            icon={IND_ICONS.pane(16)}
            label={t("win.moveBack")}
            onClick={() => {
              setMenuUid(null);
              controller.moveToWindow(uid, null);
            }}
          />
        )}
        {getIndicatorDef(inst.id)?.script && (
          <MenuItem
            icon={IND_ICONS.template(16)}
            label={t("isc.editSource")}
            onClick={() => {
              setMenuUid(null);
              setEditScript(inst.id);
            }}
          />
        )}
        <MenuItem
          icon={info.visible ? IND_ICONS.eyeOff(16) : IND_ICONS.eye(16)}
          label={info.visible ? t("ind.hide") : t("ind.show")}
          onClick={() => {
            setMenuUid(null);
            controller.update(uid, { visible: !info.visible });
          }}
        />
        <div className="my-1 h-px bg-[var(--tv3-hair)]" />
        <MenuItem
          icon={IND_ICONS.trash(16)}
          label={t("ind.remove")}
          danger
          onClick={() => {
            setMenuUid(null);
            controller.remove(uid);
          }}
        />
      </div>
    );
  };

  const renderRow = (uid: string, ownPane = false, inScroll = false) => {
    const info = controller.legendInfo(uid, index);
    const inst = list.find((i) => i.uid === uid);
    if (!info || !inst) return null;
    const dim = !info.visible || info.tfHidden;
    const active = activeUid === uid || menuUid === uid;
    const move = controller.canMove(uid);
    const inOwn = info.pane !== "main";
    return (
      <div key={uid} data-lg-row className="relative pointer-events-auto">
        <div
          className={`group inline-flex max-w-full flex-wrap items-center gap-x-1.5 rounded-lg px-2 py-[3px] text-[13px] leading-[18px] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] ${dim ? "opacity-55" : ""}`}
          onClick={(e) => {
            // tap on touch screens reveals the actions
            if ((e.target as HTMLElement).closest("button")) return;
            setActiveUid((a) => (a === uid ? null : uid));
          }}
          title={info.tfHidden ? t("ind2.lg.tfHidden") : info.tip}
        >
          <span className="truncate" style={{ color: "var(--tv3-text)" }}>
            {info.title}
          </span>
          {info.error && (
            <span
              className="inline-flex h-[14px] w-[14px] shrink-0 cursor-help items-center justify-center rounded-full bg-red-500 text-[10px] font-bold leading-none text-white"
              title={`${t("isc.badge.error")}: ${info.error.startsWith("ind.pivot.") ? t(info.error) : info.error}`}
              role="img"
              aria-label={`${t("isc.badge.error")}: ${info.error.startsWith("ind.pivot.") ? t(info.error) : info.error}`}
            >
              !
            </span>
          )}
          {info.pending && !info.error && <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-amber-400" title={t("isc.badge.pending")} aria-label={t("isc.badge.pending")} />}
          {!dim &&
            info.items.map((it, i) => (
              <span key={i} className="whitespace-nowrap tabular-nums" style={{ color: it.color }}>
                {it.text}
              </span>
            ))}
          <span className={`items-center gap-0.5 ${ownPane ? "flex rounded-lg bg-[var(--tv3-glass)] px-[3px]" : active ? "flex" : "hidden group-hover:flex group-focus-within:flex"}`}>
            <button type="button" className={`${btn} ${ownPane ? "!h-[23px] !w-[25px]" : ""}`} title={info.visible ? t("ind.hide") : t("ind.show")} aria-label={info.visible ? t("ind.hide") : t("ind.show")} onClick={() => controller.update(uid, { visible: !info.visible })}>
              {info.visible ? IND_ICONS.eye(16) : IND_ICONS.eyeOff(16)}
            </button>
            <button type="button" className={`${btn} ${ownPane ? "hidden group-hover:flex" : ""}`} title={t("ind.settings")} aria-label={t("ind.settings")} onClick={() => setSettingsUid(uid)}>
              {IND_ICONS.gear(16)}
            </button>
            <button
              type="button"
              className={`${btn} ${ownPane ? "hidden group-hover:flex" : ""} ${menuUid === uid ? "bg-gray-500/15" : ""}`}
              title={t("ind2.lg.more")}
              aria-label={t("ind2.lg.more")}
              aria-expanded={menuUid === uid}
              onClick={(e) => {
                {
                  // the menu is fixed on the page (not clipped by the chart / the scrolling list): under the row when there is room, otherwise above it,
                  // and it scrolls itself when the screen is too short for all its items (phone)
                  const rr = e.currentTarget.closest("[data-lg-row]")?.getBoundingClientRect();
                  if (rr) {
                    const left = Math.max(4, Math.min(rr.left, window.innerWidth - 232));
                    const below = window.innerHeight - rr.bottom - 12;
                    const above = rr.top - 12;
                    setFixedPos(below >= 330 || below >= above ? { left, top: rr.bottom + 4, maxH: below } : { left, bottom: window.innerHeight - rr.top + 4, maxH: above });
                  }
                }
                setMenuUid((m) => (m === uid ? null : uid));
              }}
            >
              {IND_ICONS.more(16)}
            </button>
            <button type="button" className={`${btn} ${ownPane ? "!h-[23px] !w-[25px]" : ""} hover:!text-red-500`} title={t("ind.remove")} aria-label={t("ind.remove")} onClick={() => controller.remove(uid)}>
              {IND_ICONS.close(ownPane ? 14 : 15)}
            </button>
          </span>
        </div>
              </div>
    );
  };

  const mainUids = groups.get("main") ?? [];
  const subTops = Object.values(tops);
  const subTop = subTops.length > 0 ? Math.min(...subTops) : undefined;
  const others = Array.from(groups.entries()).filter(([pid]) => pid !== "main");
  const pillUids = desktopFloating ? list.map(item => item.uid) : mainUids;
  const showPill = !winId && pillUids.length > 0;

  useEffect(() => {
    const host = hostRef.current;
    const pill = pillRef.current;
    if (!showPill || !host || !pill) return;
    const observer = new ResizeObserver(() => {
      if (!host.clientWidth || !host.clientHeight || dragRef.current) return;
      setOff((current) => {
        const next = clampLegendOffset(current, host, pill, mainTop);
        return next.x === current.x && next.y === current.y ? current : next;
      });
    });
    observer.observe(host);
    observer.observe(pill);
    return () => observer.disconnect();
  }, [showPill, hostRef, mainTop]);

  return (
    <>
      <div ref={rootRef} className={`pointer-events-none absolute inset-0 z-20 select-none overflow-hidden text-[var(--tv3-text2)] ${desktopFloating ? "" : "md:hidden"}`}>
        {showPill && (
          <div data-lg-main className="absolute left-1 flex max-w-[calc(100%-80px)] flex-col items-start gap-[3px]" style={{ top: mainTop, bottom: 44, transform: off.x || off.y ? `translate(${off.x}px, ${off.y}px)` : undefined }}>
            {/* design v3: a collapsible "Indicators ( N )" pill, the list opens under it */}
            <div className="pointer-events-auto flex items-center">
              <button
                ref={pillRef}
                type="button"
                style={{ touchAction: "none", WebkitTouchCallout: "none" }}
                onClick={(e) => {
                  if (e.detail === 0 || !justDragged.current) toggleCollapsed();
                }}
                onPointerDown={onPillDown}
                onPointerMove={onPillMove}
                onPointerUp={onPillUp}
                onPointerCancel={onPillUp}
                onLostPointerCapture={onPillUp}
                onDoubleClick={() => {
                  setOff({ x: 0, y: 0 });
                  try {
                    localStorage.removeItem("fomo-ind-legend-off");
                  } catch {}
                }}
                className="tv3-press touch-none flex cursor-grab active:cursor-grabbing items-center gap-[6px] rounded-[10px] bg-[var(--tv3-fill)]/95 px-[11px] py-[4px] text-[13.5px] font-medium text-[var(--tv3-text)] hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tv3-accent)] dark:hover:brightness-125"
                aria-expanded={!collapsed}
                title={`${t("v3.indicators", { n: list.length })} — ${collapsed ? t("ind2.lg.expand") : t("ind2.lg.collapse")}`}
                aria-label={collapsed ? t("ind2.lg.expand") : t("ind2.lg.collapse")}
              >
                <span className="relative inline-flex">
                  <svg className="lg-classic" viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="#8a6db0" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M4.5 14h3v6h-3zM10.5 11h3v9h-3zM16.5 8h3v12h-3zM3.5 9.5l5-4 4 2.5 6-4.5M15 3.5h3.5V7" />
                  </svg>
                  <MacGlyph set="tb" k="indicators" alpha="55" width={1.8} />
                  <span className="absolute -right-2 -top-2 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-[#d8506b] px-[3px] text-[9.5px] font-bold leading-none text-white">{list.length}</span>
                </span>
                <svg viewBox="0 0 24 24" width={10} height={10} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="opacity-60" aria-hidden>
                  <path d={collapsed ? "M6 9l6 6 6-6" : "M6 15l6-6 6 6"} />
                </svg>
                <span className="sr-only">{t("v3.indicators", { n: list.length })}</span>
              </button>
              {trailing && <div className="ml-1.5 flex min-w-0 flex-wrap items-center gap-1">{trailing}</div>}
            </div>
            {/* many indicators: the list scrolls inside the chart (it stops above the time scale / the first sub-pane) instead of running off the screen */}
            {!collapsed && (
              <div
                className="pointer-events-auto flex min-h-0 max-w-full flex-col items-start overflow-y-auto overscroll-contain rounded-xl bg-[var(--tv3-glass)] py-1 shadow-[0_4px_18px_rgba(0,0,0,.12)] dark:shadow-[0_4px_18px_rgba(0,0,0,.5)]"
                style={{ maxHeight: subTop !== undefined ? Math.max(120, subTop - mainTop - 44) : undefined, scrollbarWidth: "thin" }}
                onScroll={() => menuUid && setMenuUid(null)}
              >
                {pillUids.map((u) => renderRow(u, false, true))}
              </div>
            )}
          </div>
        )}
        {/* no indicators on the price chart: the chips stand alone in the same corner */}
        {!winId && !showPill && trailing && (
          <div className="pointer-events-auto absolute left-1 flex max-w-[calc(100%-80px)] flex-wrap items-center gap-1" style={{ top: mainTop }}>
            {trailing}
          </div>
        )}
        {!desktopFloating && (winId || !collapsed) && others.map(([pid, uids]) =>
          tops[pid] === undefined ? null : (
            <div key={pid} className="absolute left-2.5 flex max-w-[calc(100%-80px)] flex-col items-start gap-[1px]" style={{ top: tops[pid] + (pid.endsWith(":p") ? mainTop : 5) }}>
              {uids.map((u) => renderRow(u, true))}
            </div>
          ),
        )}
        {menuUid && fixedPos && <PopupPortal>{renderMenu(menuUid, "pointer-events-auto fixed z-[60] overflow-y-auto overscroll-contain", { left: fixedPos.left, top: fixedPos.top, bottom: fixedPos.bottom, maxHeight: Math.max(160, fixedPos.maxH) })}</PopupPortal>}
      </div>
      {!desktopFloating && !winId && trailing && <div className="pointer-events-auto absolute left-1 z-20 hidden max-w-[calc(100%-80px)] flex-wrap items-center gap-1 md:flex" style={{ top: mainTop }}>{trailing}</div>}
      <IndicatorSettingsDialog controller={controller} uid={settingsUid} onClose={() => setSettingsUid(null)} onEditSource={setEditScript} />
      <IndicatorEditor controller={controller} scriptId={editScript} onClose={() => setEditScript(null)} />
    </>
  );
}

function MenuItem({ icon, label, onClick, danger }: { icon: ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--tv3-fill)] focus:bg-[var(--tv3-fill)] focus:outline-none ${danger ? "text-[var(--tv3-red)]" : ""}`}
    >
      <span className="text-[var(--tv3-muted)]">{icon}</span>
      {label}
    </button>
  );
}
