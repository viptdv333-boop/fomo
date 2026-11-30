"use client";

import MacGlyph from "./MacGlyph";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { appDisplayScale } from "@/lib/app-display-scale";
import type { DrawingsControllerLike } from "@/lib/chart/contracts";
import { DRAWING_GROUPS, getToolDef, isCursorTool } from "@/lib/chart/drawings/tools";
import { DRAW_TEXT_DEFAULTS, setDrawTexts } from "@/lib/chart/drawings/tools-kit";
import { useT } from "@/lib/i18n/client";
import { DrawIcon } from "./icons";
import { PopupPortal } from "./ModalPortal";
import { FAV_KEY, FAV_EVENT, getFavChannel } from "@/lib/chart/drawing-favorites";

export { DrawIcon };

/* ───────────── store hook ───────────── */

function useController(c: DrawingsControllerLike) {
  const ver = useRef(0);
  const subscribe = useCallback(
    (cb: () => void) =>
      c.subscribe(() => {
        ver.current += 1;
        cb();
      }),
    [c]
  );
  return useSyncExternalStore(
    subscribe,
    () => ver.current,
    () => 0
  );
}

type WithExtras = DrawingsControllerLike & {
  setLabels?: (l: Record<string, string>) => void;
  getCursorStyle?: () => string;
  zoomBy?: (factor: number) => void;
};

const LAST_KEY = "fomo-draw-last-v1";
interface Point {
  x: number;
  y: number;
}

function placeFavorites(bar: HTMLElement, host: HTMLElement, position: Point | null, toggle?: HTMLElement | null): Point {
  const bounds = host.getBoundingClientRect();
  const scale = appDisplayScale();
  // The stored position is in viewport coordinates, including preferences from older versions.
  const maxX = host.clientWidth - bar.offsetWidth;
  const maxY = host.clientHeight - bar.offsetHeight;
  let x = Math.max(0, Math.min(maxX, position ? (position.x - bounds.left) / scale : 12));
  let y = Math.max(0, Math.min(maxY, position ? (position.y - bounds.top) / scale : 64));
  // Never cover the persistent star, including an older stored position over the rail.
  const star = toggle?.getBoundingClientRect();
  if (star && bounds.left + x * scale < star.right && bounds.left + (x + bar.offsetWidth) * scale > star.left && bounds.top + y * scale < star.bottom && bounds.top + (y + bar.offsetHeight) * scale > star.top) {
    const right = (star.right - bounds.left) / scale + 8;
    const below = (star.bottom - bounds.top) / scale + 8;
    if (right <= maxX) x = Math.max(0, right);
    else if (below <= maxY) y = Math.max(0, below);
    else y = Math.max(0, Math.min(maxY, (star.top - bounds.top) / scale - bar.offsetHeight - 8));
  }
  bar.style.left = x + "px";
  bar.style.top = y + "px";
  return { x: bounds.left + x * scale, y: bounds.top + y * scale };
}

const starIcon = (on: boolean) => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path d="M12 3.5l2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.4 9.8l6-.8z" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);

function loadLast(): Record<string, string> {
  const defaults: Record<string, string> = {};
  for (const g of DRAWING_GROUPS) defaults[g.id] = g.id === "forecast" ? "forecast" : g.tools[0].id;
  try {
    const raw = localStorage.getItem(LAST_KEY);
    if (!raw) return defaults;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return defaults;
    for (const g of DRAWING_GROUPS) {
      const v = (parsed as Record<string, unknown>)[g.id];
      if (typeof v === "string" && g.tools.some((t) => t.id === v)) defaults[g.id] = v;
    }
  } catch {
    /* storage unavailable */
  }
  return defaults;
}

// Terminal v3 / iOS rail: 48px-wide rounded-xl buttons (size rules in terminal-v3.css: design 36px, +15%, +15%) on a 66px card;
// active = tinted green rounded square with the FILLED glyph variant (iOS tab-bar convention)
const btnBase =
  "tv3-rbtn tv3-press tv3-hov relative flex shrink-0 cursor-pointer items-center justify-center text-[var(--tv3-text2)] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent";
const btnActive = "bg-[var(--tv3-accent-soft)] !text-[var(--tv3-accent)] hover:!bg-[var(--tv3-accent-soft)] active:!bg-[var(--tv3-accent-soft)]";
const GAP = <span className="tv3-rgap" />;

/** Rail order of the design: cursor, line tools, fib, patterns, forecast / measurement, geometric tools, text, ruler, then the actions.
 *  `fixed` = a slot bound to one tool (its group flyout opens from the caret / right click), otherwise the slot shows the last tool used of the group. */
const RAIL: { key: string; group: string; fixed?: string; noMenu?: boolean; titleKey?: string }[] = [
  { key: "cursors", group: "cursors" },
  { key: "lines", group: "lines" },
  { key: "fib", group: "fib" },
  { key: "patterns", group: "patterns" },
  { key: "forecast", group: "forecast", titleKey: "draw.group.forecast" },
  { key: "shapes", group: "shapes" },
  { key: "text", group: "text" },
  { key: "stamps", group: "stamps" },
  { key: "measure", group: "forecast", fixed: "measure", noMenu: true },
];

interface FlyoutState {
  groupId: string;
  left: number;
  top: number;
}

export default function DrawingToolbar({ controller, className, favoritesHost }: { controller: DrawingsControllerLike; className?: string; favoritesHost?: HTMLElement | null }) {
  const { t } = useT();
  useController(controller);
  const ctl = controller as WithExtras;

  const [last, setLast] = useState<Record<string, string>>(() => {
    const d: Record<string, string> = {};
    for (const g of DRAWING_GROUPS) d[g.id] = g.id === "forecast" ? "forecast" : g.tools[0].id;
    return d;
  });
  const [flyout, setFlyout] = useState<FlyoutState | null>(null);
  const flyRef = useRef<HTMLDivElement | null>(null);

  const [favs, setFavs] = useState<string[]>([]);
  const [favPos, setFavPos] = useState<Point | null>(null);
  const [favOn, setFavOn] = useState(false);
  const [favCompact, setFavCompact] = useState(false);
  const favRef = useRef<HTMLDivElement | null>(null);
  const favToggleRef = useRef<HTMLButtonElement | null>(null);
  const favDrag = useRef<{ pointerId: number; grab: Point; position: Point | null } | null>(null);
  const saveFav = (ids: string[], pos: Point | null, on = favOn, compact = favCompact) => {
    setFavs(ids);
    setFavPos(pos);
    setFavOn(on);
    setFavCompact(compact);
    try {
      const json = JSON.stringify({ ids, pos, on, compact });
      getFavChannel().changed(json);
      window.dispatchEvent(new Event(FAV_EVENT));
    } catch {
      /* storage unavailable */
    }
  };
  const toggleFav = (id: string) => {
    const next = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id];
    saveFav(next, next.length ? favPos : null, true);
  };
  const startFavDrag = (e: React.PointerEvent<HTMLElement>) => {
    const bar = favRef.current;
    if (!bar || e.button !== 0 || favDrag.current) return;
    e.preventDefault();
    const r = bar.getBoundingClientRect();
    favDrag.current = {
      pointerId: e.pointerId,
      grab: { x: e.clientX - r.left, y: e.clientY - r.top },
      position: null,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moveFavDrag = (e: React.PointerEvent<HTMLElement>) => {
    const drag = favDrag.current;
    const bar = favRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !bar || !favoritesHost) return;
    drag.position = placeFavorites(bar, favoritesHost, { x: e.clientX - drag.grab.x, y: e.clientY - drag.grab.y }, favToggleRef.current);
  };
  const endFavDrag = (e: React.PointerEvent<HTMLElement>) => {
    const drag = favDrag.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    favDrag.current = null;
    if (drag.position) saveFav(favs, drag.position);
  };

  useLayoutEffect(() => {
    const bar = favRef.current;
    if (!favoritesHost || !bar) return;
    const place = () => {
      if (!favDrag.current) placeFavorites(bar, favoritesHost, favPos, favToggleRef.current);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(favoritesHost);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      favDrag.current = null;
    };
  }, [favoritesHost, favPos, favs.length, favOn, favCompact]);

  // stored preferences are read after mount so server and client markup match (and again when another pane's toolbar changes them)
  useEffect(() => {
    void getFavChannel().start();
    const readFav = () => {
      try {
        const raw = localStorage.getItem(FAV_KEY);
        const p = JSON.parse(raw || "null") as { ids?: unknown; on?: unknown; compact?: unknown; pos?: Point | null } | null;
        // A bar closed in an older release may still have its old stars attached.
        const ids = Array.isArray(p?.ids)
          ? p.ids.filter((x): x is string => typeof x === "string" && (!!getToolDef(x) || isCursorTool(x)))
          : [];
        setFavs(ids);
        setFavOn(p?.on !== false && (ids.length > 0 || p?.on === true));
        setFavCompact(p?.compact === true);
        setFavPos(ids.length && p?.pos && Number.isFinite(p.pos.x) && Number.isFinite(p.pos.y) ? p.pos : null);
      } catch {
        /* storage unavailable */
      }
    };
    readFav();
    window.addEventListener(FAV_EVENT, readFav);
    const stored = loadLast();
    const cs = ctl.getCursorStyle?.();
    if (cs && DRAWING_GROUPS[0].tools.some((x) => x.id === cs)) stored[DRAWING_GROUPS[0].id] = cs;
    setLast(stored);
    return () => window.removeEventListener(FAV_EVENT, readFav);
  }, [ctl]);

  // translated strings that drawings paint themselves (measure labels etc.)
  useEffect(() => {
    // strings painted by the extended tools (pattern captions, VWAP, POC ...)
    const texts: Record<string, string> = {};
    for (const k of Object.keys(DRAW_TEXT_DEFAULTS)) {
      const v = t(k);
      if (v && v !== k) texts[k] = v;
    }
    setDrawTexts(texts);
    ctl.setLabels?.({
      bars: t("draw.lbl.bars"),
      d: t("draw.lbl.d"),
      h: t("draw.lbl.h"),
      m: t("draw.lbl.m"),
      rr: t("draw.lbl.rr"),
      entry: t("draw.lbl.entry"),
      stop: t("draw.lbl.stop"),
      target: t("draw.lbl.target"),
      price: t("draw.lbl.price"),
      empty: t("draw.lbl.empty"),
    });
  }, [ctl, t]);

  // flyout: close on outside press and Escape
  useEffect(() => {
    if (!flyout) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (flyRef.current && target && flyRef.current.contains(target)) return;
      if (target instanceof Element && target.closest("[data-draw-caret]")) return;
      setFlyout(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFlyout(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [flyout]);

  useEffect(() => {
    // keyboard: move focus into the menu (the active tool when there is one)
    if (!flyout) return;
    const el = flyRef.current;
    if (!el) return;
    const target = el.querySelector<HTMLElement>('[aria-current="true"]') ?? el.querySelector<HTMLElement>('[role="menuitem"]');
    target?.focus({ preventScroll: false });
  }, [flyout]);

  useLayoutEffect(() => {
    // keep the flyout inside the viewport
    const el = flyRef.current;
    if (!flyout || !el) return;
    const r = el.getBoundingClientRect();
    const maxTop = window.innerHeight - r.height - 8;
    if (r.top > maxTop && maxTop > 0) el.style.top = `${maxTop / appDisplayScale()}px`;
  }, [flyout]);

  const rememberTool = (groupId: string, toolId: string) => {
    setLast((prev) => {
      const next = { ...prev, [groupId]: toolId };
      try {
        localStorage.setItem(LAST_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const pickTool = (groupId: string, toolId: string) => {
    rememberTool(groupId, toolId);
    controller.setTool(toolId);
    setFlyout(null);
  };

  const openFlyout = (groupId: string, el: HTMLElement) => {
    if (flyout?.groupId === groupId) {
      setFlyout(null);
      return;
    }
    const r = el.getBoundingClientRect();
    // anchored to the right edge of the rail card (the rail is wider than its buttons)
    const rail = el.closest('[role="toolbar"]')?.getBoundingClientRect();
    setFlyout({ groupId, left: Math.max(r.right, rail?.right ?? 0) + 6, top: r.top });
  };

  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(e.key)) return;
    const items = Array.from(flyRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    if (items.length === 0) return;
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    let n = i;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") n = i < 0 ? 0 : (i + 1) % items.length;
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") n = i <= 0 ? items.length - 1 : i - 1;
    else if (e.key === "Home") n = 0;
    else n = items.length - 1;
    e.preventDefault();
    items[n].focus();
  };

  const activeTool = controller.getTool();
  const magnet = controller.getMagnet();
  const stay = controller.getStayInDrawing();
  const lockedAll = controller.isLockedAll();
  const hidden = controller.isHidden();
  const flyGroup = flyout ? DRAWING_GROUPS.find((g) => g.id === flyout.groupId) : null;

  const nextMagnet = magnet === "off" ? "weak" : magnet === "weak" ? "strong" : "off";
  const magnetTitle = t(`draw.act.magnet.${magnet}`);

  // tools that own a rail slot of their own (for example, the ruler); their group slot is not lit for them
  const slotTools = new Set(RAIL.filter((r) => r.fixed).map((r) => r.fixed as string));
  const groupOf = (id: string) => DRAWING_GROUPS.find((g) => g.id === id);

  const favTools = favs.map((id) => ({ id, groupId: DRAWING_GROUPS.find((g) => g.tools.some((x) => x.id === id))?.id ?? "", labelKey: getToolDef(id)?.labelKey ?? `draw.tool.${id}` }));
  return (
    <div
      role="toolbar"
      aria-orientation="vertical"
      aria-label={t("draw.toolbar")}
      data-tv="tools"
      className={`flex w-[66px] shrink-0 select-none flex-col items-center overflow-y-auto overflow-x-hidden rounded-2xl bg-[var(--tv3-card)] py-1.5 ${className ?? ""}`}
      style={{ scrollbarWidth: "none" }}
    >
      {<><button ref={favToggleRef} data-rk="favorites" type="button" title={t(favOn ? "audit.favHide" : "audit.favShow")} aria-label={t(favOn ? "audit.favHide" : "audit.favShow")} aria-pressed={favOn} className={`${btnBase} text-[#cc9446]`} onClick={() => saveFav(favs, favPos, !favOn)}>{starIcon(favOn)}</button>{GAP}</>}
      {/* icons are spread evenly over the card height: flexible spacers shrink to 2px on short screens and the rail scrolls */}
      {GAP}
      {RAIL.map((slot) => {
        const g = groupOf(slot.group);
        if (!g) return null;
        const lastId = last[g.id] ?? g.tools[0].id;
        const lastTool = g.tools.find((x) => x.id === lastId) ?? g.tools[0];
        const shown = slot.fixed ?? (slot.group === "forecast" ? "forecast" : lastTool.id);
        const shownTool = g.tools.find((x) => x.id === shown) ?? lastTool;
        const toolDef = slot.fixed ? { id: slot.fixed, labelKey: `draw.tool.${slot.fixed}` } : shownTool;
        const active = slot.fixed
          ? activeTool === slot.fixed
          : g.id === "cursors"
            ? activeTool === null
            : activeTool !== null && g.tools.some((x) => x.id === activeTool) && !slotTools.has(activeTool);
        const title = slot.fixed ? t(toolDef.labelKey) : slot.titleKey ? t(slot.titleKey) : `${t(g.labelKey)}: ${t(shownTool.labelKey)}`;
        return (
          <Fragment key={slot.key}>
          <div data-rk={slot.key} className="group/slot relative flex shrink-0 items-center">
            <button
              type="button"
              title={title}
              aria-label={title}
              aria-pressed={active}
              className={`${btnBase} ${active ? btnActive : ""}`}
              onClick={() => {
                const inGroup = slot.fixed ? activeTool === slot.fixed : activeTool !== null && g.tools.some((x) => x.id === activeTool) && !slotTools.has(activeTool);
                if (g.id !== "cursors" && inGroup) controller.setTool(null);
                else controller.setTool(shown);
                setFlyout(null);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                openFlyout(g.id, e.currentTarget);
              }}
            >
              <MacGlyph set="rail" k={slot.key} />
            </button>
            {!slot.noMenu && (
              <button
                type="button"
                data-draw-caret
                title={t("draw.moreTools")}
                aria-label={`${t(g.labelKey)}: ${t("draw.moreTools")}`}
                aria-haspopup="menu"
                aria-expanded={flyout?.groupId === g.id}
                className="absolute top-1/2 -right-0.5 -translate-y-1/2 flex h-2.5 w-2.5 items-center justify-center rounded-full border border-[var(--tv3-accent)]/25 bg-[var(--tv3-card)] text-[var(--tv3-accent)] shadow-sm transition-colors hover:bg-[var(--tv3-accent-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--tv3-accent)]"
                onClick={(e) => openFlyout(g.id, e.currentTarget.parentElement ?? e.currentTarget)}
              >
                <svg viewBox="0 0 12 12" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m4.5 2.5 3 3.5-3 3.5" />
                </svg>
              </button>
            )}
          </div>
          {GAP}
          </Fragment>
        );
      })}

      <button type="button" title={t("draw.act.zoomIn")} aria-label={t("draw.act.zoomIn")} data-rk="zoomIn" className={btnBase} onClick={() => ctl.zoomBy?.(1.25)}>
        <MacGlyph set="rail" k="zoomIn" />
      </button>
      {GAP}
      <button
        type="button"
        title={magnetTitle}
        aria-label={magnetTitle}
        aria-pressed={magnet !== "off"}
        data-rk="magnet" className={`${btnBase} ${magnet !== "off" ? btnActive : ""}`}
        onClick={() => controller.setMagnet(nextMagnet)}
      >
        <MacGlyph set="rail" k="magnet" />
        {magnet !== "off" && (
          <span className="pointer-events-none absolute bottom-1 right-1.5 flex gap-px">
            <span className="h-1 w-1 rounded-full bg-current" />
            {magnet === "strong" && <span className="h-1 w-1 rounded-full bg-current" />}
          </span>
        )}
      </button>
      {GAP}
      <button
        type="button"
        title={stay ? t("draw.act.stay.on") : t("draw.act.stay")}
        aria-label={t("draw.act.stay")}
        aria-pressed={stay}
        data-rk="stay" className={`${btnBase} ${stay ? btnActive : ""}`}
        onClick={() => controller.setStayInDrawing(!stay)}
      >
        <MacGlyph set="rail" k="stay" />
      </button>
      {GAP}
      <button
        type="button"
        title={lockedAll ? t("draw.act.unlockAll") : t("draw.act.lockAll")}
        aria-label={lockedAll ? t("draw.act.unlockAll") : t("draw.act.lockAll")}
        aria-pressed={lockedAll}
        data-rk="lock" className={`${btnBase} ${lockedAll ? btnActive : ""}`}
        onClick={() => controller.setLockedAll(!lockedAll)}
      >
        <MacGlyph set="rail" k={lockedAll ? "lock" : "unlock"} />
      </button>
      {GAP}
      <button
        type="button"
        title={hidden ? t("draw.act.showAll") : t("draw.act.hideAll")}
        aria-label={hidden ? t("draw.act.showAll") : t("draw.act.hideAll")}
        aria-pressed={hidden}
        data-rk="eye" className={`${btnBase} ${hidden ? btnActive : ""}`}
        onClick={() => controller.setHidden(!hidden)}
      >
        <MacGlyph set="rail" k={hidden ? "eyeOff" : "eye"} />
      </button>
      {GAP}
      <button
        type="button"
        title={t("draw.act.removeAll")}
        aria-label={t("draw.act.removeAll")}
        data-rk="trash" className={`${btnBase} hover:!text-[var(--tv3-red)]`}
        onClick={() => {
          if (window.confirm(t("draw.act.removeConfirm"))) controller.removeAll();
        }}
      >
        <MacGlyph set="rail" k="trash" />
      </button>
      {GAP}

      <button type="button" title={t("draw.act.undo")} aria-label={t("draw.act.undo")} disabled={!controller.canUndo()} data-rk="undo" className={btnBase} onClick={() => controller.undo()}>
        <MacGlyph set="rail" k="undo" />
      </button>
      {GAP}
      <button type="button" title={t("draw.act.redo")} aria-label={t("draw.act.redo")} disabled={!controller.canRedo()} data-rk="redo" className={btnBase} onClick={() => controller.redo()}>
        <MacGlyph set="rail" k="redo" />
      </button>
      {GAP}

      {favoritesHost && favOn && createPortal(
        <div
          role="toolbar"
          aria-label={t("draw.fav.panel")}
          data-tv="fav-tools"
          data-fav-bar
          data-compact={favCompact || undefined}
          ref={favRef}
          className="pointer-events-auto absolute left-0 top-0 flex max-w-[calc(100%-16px)] select-none items-center gap-0.5 rounded-xl bg-[var(--tv3-fill)]/95 p-1 shadow-[0_4px_18px_rgba(0,0,0,.12)] dark:shadow-[0_4px_18px_rgba(0,0,0,.5)]"
        >
          <span
            title={t("draw.fav.drag")}
            aria-label={t("draw.fav.drag")}
            onPointerDown={startFavDrag}
            onPointerMove={moveFavDrag}
            onPointerUp={endFavDrag}
            onPointerCancel={endFavDrag}
            onLostPointerCapture={endFavDrag}
            style={{ touchAction: "none" }}
            className="fav-grip flex h-8 w-4 shrink-0 cursor-grab items-center justify-center text-[var(--tv3-muted)] max-md:h-11 max-md:w-9"
          >
            <svg viewBox="0 0 8 14" width="7" height="12" aria-hidden="true" fill="currentColor">
              <circle cx="2" cy="2" r="1.1" /><circle cx="6" cy="2" r="1.1" /><circle cx="2" cy="7" r="1.1" /><circle cx="6" cy="7" r="1.1" /><circle cx="2" cy="12" r="1.1" /><circle cx="6" cy="12" r="1.1" />
            </svg>
          </span>
          <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto overscroll-x-contain p-0.5 [scrollbar-width:none]">
          {favTools.length === 0 && <button type="button" onClick={(e) => openFlyout("lines", e.currentTarget)} className="h-8 px-2 text-xs text-[var(--tv3-muted)]">{t("draw.fav.add")}</button>}
          {favTools.map((f, fi) => {
            const on = activeTool === f.id || (f.groupId === "cursors" && activeTool === null && ctl.getCursorStyle?.() === f.id);
            return (
              <button
                key={f.id}
                type="button"
                data-c={fi % 6}
                style={{ cursor: "pointer" }}
                title={t(f.labelKey)}
                aria-label={t(f.labelKey)}
                aria-pressed={on}
                onClick={() => {
                  if (on) {
                    if (isCursorTool(f.id)) {
                      rememberTool(f.groupId, "cursor_cross");
                      controller.setTool("cursor_cross");
                    } else controller.setTool(null);
                    return;
                  }
                  if (f.groupId) rememberTool(f.groupId, f.id);
                  controller.setTool(f.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  toggleFav(f.id);
                }}
                className={`fav-b tv3-press tv3-hov flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--tv3-text2)] ${on ? "bg-[var(--tv3-accent-soft)] !text-[var(--tv3-accent)]" : ""}`}
              >
                <DrawIcon id={f.id} size={22} filled={on} />
                <MacGlyph set="cur" k={f.id} />
              </button>
            );
          })}
          </div>
          <button type="button" title={t("audit.compact")} aria-label={t("audit.compact")} aria-pressed={favCompact} onClick={() => saveFav(favs, favPos, favOn, !favCompact)} className="fav-x flex h-8 w-6 shrink-0 items-center justify-center text-[#5790b6]"><DrawIcon id="measure" size={15} /></button>
          <button
            type="button"
            title={t("audit.favHide")}
            aria-label={t("audit.favHide")}
            onClick={() => saveFav(favs, favPos, false)}
            style={{ cursor: "pointer" }}
            className="fav-x tv3-press tv3-hov flex h-8 w-5 shrink-0 items-center justify-center rounded-lg text-[var(--tv3-muted)] max-md:h-11 max-md:w-9"
          >
            <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
          </button>
        </div>,
        favoritesHost,
      )}

      {flyout && flyGroup && (
        <PopupPortal>
        <div
          ref={flyRef}
          role="menu"
          data-fly={flyGroup.id}
          aria-label={t(flyGroup.labelKey)}
          style={{ position: "fixed", left: flyout.left, top: flyout.top }}
          onKeyDown={onMenuKey}
          className="tv3-pop z-[100] max-h-[calc(100vh-16px)] min-w-[276px] overflow-y-auto rounded-2xl py-1.5 text-[var(--tv3-text)] shadow-[var(--tv3-shadow-pop)]"
        >
          <div data-fly-title className="flex items-center justify-between px-3.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.3px] text-[var(--tv3-muted)]">
            <span>{t(flyGroup.labelKey)}</span>
          </div>
          {(flyGroup.sections ?? [{ id: "all", labelKey: flyGroup.labelKey, tools: flyGroup.tools }]).map((sec, si, all) => (
            <div key={sec.id} role="group" aria-label={t(sec.labelKey)}>
              {all.length > 1 && (
                <div className={`px-3.5 pb-0.5 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.3px] text-[var(--tv3-muted)] ${si > 0 ? "mt-1 border-t border-[var(--tv3-hair2)]" : ""}`}>
                  {t(sec.labelKey)}
                </div>
              )}
              {flyGroup.grid ? (
                <div className="grid grid-cols-6 gap-1 px-2 py-1.5">
                  {sec.tools.map((tool) => {
                    const isActive = activeTool === tool.id;
                    const isFav = favs.includes(tool.id);
                    return (
                      <div key={tool.id} className="group/fi relative">
                        <button
                          type="button"
                          role="menuitem"
                          title={t(tool.labelKey)}
                          aria-label={t(tool.labelKey)}
                          aria-current={isActive ? "true" : undefined}
                          onClick={() => pickTool(flyGroup.id, tool.id)}
                          className={`tv3-press tv3-hov flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl text-[var(--tv3-text2)] focus-visible:bg-[var(--tv3-fill)] ${
                            isActive ? "bg-[var(--tv3-accent-soft)] !text-[var(--tv3-accent)]" : ""
                          }`}
                        >
                          <DrawIcon id={tool.id} size={25} filled={isActive} />
                        </button>
                        <button
                          type="button"
                          title={isFav ? t("draw.fav.remove") : t("draw.fav.add")}
                          aria-label={isFav ? t("draw.fav.remove") : t("draw.fav.add")}
                          aria-pressed={isFav}
                          onClick={() => toggleFav(tool.id)}
                          className={`absolute -right-0.5 -top-0.5 flex h-4 w-4 cursor-pointer items-center justify-center rounded-full bg-[var(--tv3-card)] [&>svg]:h-3 [&>svg]:w-3 ${
                            isFav ? "text-[#f5b301]" : "text-[var(--tv3-text2)] opacity-60 hover:opacity-100 hover:text-[#f5b301]"
                          }`}
                        >
                          {starIcon(isFav)}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                sec.tools.map((tool) => {
                  const isActive = flyGroup.id === "cursors" ? activeTool === null && (last[flyGroup.id] ?? "") === tool.id : activeTool === tool.id;
                  const isFav = favs.includes(tool.id);
                  return (
                    <div key={tool.id} className="group/fi relative">
                      <button
                        type="button"
                        role="menuitem"
                        aria-current={isActive ? "true" : undefined}
                        onClick={() => pickTool(flyGroup.id, tool.id)}
                        className={`tv3-press tv3-hov mx-1.5 flex w-[calc(100%-12px)] cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 pr-9 text-left text-[14px] text-[var(--tv3-text2)] focus-visible:bg-[var(--tv3-fill)] ${
                          isActive ? "bg-[var(--tv3-accent-soft)] !text-[var(--tv3-accent)]" : ""
                        }`}
                      >
                        <DrawIcon id={tool.id} size={25} filled={isActive} />
                        <MacGlyph set="cur" k={tool.id} />
                        {flyGroup.id === "lines" && <MacGlyph set="line" k={String((flyGroup.sections ?? []).flatMap((x) => x.tools).findIndex((x) => x.id === tool.id))} />}
                        <span className="truncate">{t(tool.labelKey)}</span>
                      </button>
                      <button
                        type="button"
                        title={isFav ? t("draw.fav.remove") : t("draw.fav.add")}
                        aria-label={isFav ? t("draw.fav.remove") : t("draw.fav.add")}
                        aria-pressed={isFav}
                        onClick={() => toggleFav(tool.id)}
                        className={`absolute right-3 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg hover:bg-[var(--tv3-fill)] ${
                          isFav ? "text-[#f5b301]" : "text-[var(--tv3-text2)] opacity-60 hover:opacity-100 hover:text-[#f5b301]"
                        }`}
                      >
                        {starIcon(isFav)}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          ))}
        </div>
        </PopupPortal>
      )}
    </div>
  );
}
