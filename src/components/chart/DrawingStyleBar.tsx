"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { DrawingsControllerLike } from "@/lib/chart/contracts";
import { getPropSchema, schemaFromUi } from "@/lib/chart/drawings/props";
import { getToolDef } from "@/lib/chart/drawings/tools";
import { useT } from "@/lib/i18n/client";
import { appDisplayScale } from "@/lib/app-display-scale";
import { useBackLayer } from "@/components/app/useBackLayer";
import { ALERT_LINE_TOOLS } from "@/lib/alerts/evaluate";
import { DrawIcon } from "./DrawingToolbar";
import ColorPicker, { composeColor, parseColor, placePicker } from "./ColorPicker";
import { LinePreview, Menu, TemplateMenu } from "./DrawingControls";
import { PopupPortal } from "./ModalPortal";
import { IND_ICONS } from "./icons";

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

const btn =
  "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--tv3-text2)] transition-colors hover:bg-[var(--tv3-fill)]";
const btnOn = "bg-[var(--tv3-accent-soft)] !text-[var(--tv3-accent)]";
const sep = <div className="mx-0.5 hidden h-5 w-px shrink-0 bg-[var(--tv3-fill2)] sm:block" />;

/** Drawings an alert can follow (a level that moves with the line). */
const ALERT_TOOLS = new Set<string>(ALERT_LINE_TOOLS);

const TEXT_SIZES = [10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48];
const STAMP_SIZES = [14, 18, 22, 30, 40, 60, 80];

/** Colour button with a glyph over a colour bar (line colour, text colour). */
function GlyphSwatch({ glyph, color }: { glyph: ReactNode; color: string }) {
  const p = parseColor(color);
  return (
    <span className="flex h-full w-full flex-col items-center justify-center gap-[2px]">
      <span className="flex h-3.5 items-center text-[var(--tv3-text2)]">{glyph}</span>
      <span className="h-[3px] w-4 rounded-sm" style={{ background: composeColor(p.hex, Math.max(0.35, p.a)) }} />
    </span>
  );
}

const PEN = (
  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.5 13.5l.6-3L11 2.6a1.3 1.3 0 011.8 0l.6.6a1.3 1.3 0 010 1.8L5.5 12.9z" />
  </svg>
);

const OFF_KEY = "fomo-draw-stylebar-off-v1";

export default function DrawingStyleBar({ controller, onCreateAlert }: { controller: DrawingsControllerLike; onCreateAlert?: () => void }) {
  const { t } = useT();
  useController(controller);
  const sel = controller.getSelection();
  const [textOpen, setTextOpen] = useState(false);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const textWrap = useRef<HTMLDivElement | null>(null);
  const focusedFor = useRef<string | null>(null);

  // the bar can be dragged anywhere over the chart (a stray bar hides the candles); the offset from its home place is kept
  const barRef = useRef<HTMLDivElement | null>(null);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const offRef = useRef(off);
  offRef.current = off;
  const boundsFor = useCallback((cur: { x: number; y: number }) => {
    const bar = barRef.current;
    const par = bar?.offsetParent as HTMLElement | null;
    if (!bar || !par) return null;
    const pr = par.getBoundingClientRect();
    const br = bar.getBoundingClientRect();
    const scale = appDisplayScale();
    return {
      minX: cur.x + (pr.left - br.left) / scale,
      maxX: cur.x + (pr.right - br.right) / scale,
      minY: cur.y + (pr.top - br.top) / scale,
      maxY: cur.y + (pr.bottom - br.bottom) / scale,
    };
  }, []);
  const clampTo = (v: { x: number; y: number }, b: { minX: number; maxX: number; minY: number; maxY: number } | null) =>
    b ? { x: Math.max(b.minX, Math.min(b.maxX, v.x)), y: Math.max(b.minY, Math.min(b.maxY, v.y)) } : v;
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(OFF_KEY) || "null") as { x?: unknown; y?: unknown } | null;
      if (v && typeof v.x === "number" && typeof v.y === "number" && Number.isFinite(v.x) && Number.isFinite(v.y)) setOff({ x: v.x, y: v.y });
    } catch {
      /* storage unavailable */
    }
  }, []);
  // Layout changes resize chart tiles without resizing the browser. Clamp on mount,
  // selection/tool changes and both parent/bar resize (wrapping also changes height).
  useLayoutEffect(() => {
    const bar = barRef.current;
    const parent = bar?.offsetParent as HTMLElement | null;
    if (!bar || !parent) return;
    const clamp = () => {
      setOff((cur) => {
        const next = clampTo(cur, boundsFor(cur));
        return Math.abs(next.x - cur.x) < 0.5 && Math.abs(next.y - cur.y) < 0.5 ? cur : next;
      });
    };
    clamp();
    const observer = new ResizeObserver(clamp);
    observer.observe(parent);
    observer.observe(bar);
    window.addEventListener("resize", clamp);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", clamp);
    };
  }, [boundsFor, sel?.id, sel?.tool, off.x, off.y]);
  const startDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const sx = e.clientX;
    const sy = e.clientY;
    const o0 = offRef.current;
    const b = boundsFor(o0);
    const scale = appDisplayScale();
    const move = (ev: PointerEvent) => setOff(clampTo({ x: o0.x + (ev.clientX - sx) / scale, y: o0.y + (ev.clientY - sy) / scale }, b));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      try {
        localStorage.setItem(OFF_KEY, JSON.stringify(offRef.current));
      } catch {
        /* storage unavailable */
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const resetOff = () => {
    setOff({ x: 0, y: 0 });
    try {
      localStorage.removeItem(OFF_KEY);
    } catch {
      /* storage unavailable */
    }
  };

  const def = sel ? getToolDef(sel.tool) : undefined;
  const schema = sel && def ? getPropSchema(sel.tool) ?? schemaFromUi(def.ui) : undefined;
  const selId = sel?.id ?? null;
  const wantsText = !!def?.ui.text;
  const emptyText = (sel?.style.text ?? "") === "";

  // a text drawing that was just placed is empty: jump straight into typing
  useEffect(() => {
    if (!selId) {
      focusedFor.current = null;
      setTextOpen(false);
      return;
    }
    if (wantsText && emptyText && focusedFor.current !== selId) {
      focusedFor.current = selId;
      setTextOpen(true);
    }
  }, [selId, wantsText, emptyText]);

  useEffect(() => {
    if (!textOpen) return;
    const t0 = setTimeout(() => textRef.current?.focus(), 30);
    const onDown = (e: PointerEvent) => {
      if (textWrap.current && e.target instanceof Node && textWrap.current.contains(e.target)) return;
      setTextOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      clearTimeout(t0);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [textOpen]);

  if (!sel || !def || !schema) return null;
  const d = controller.getById(sel.id);
  const ui = def.ui;
  const st = sel.style;
  const multi = (sel.count ?? 1) > 1;
  const patch = (p: Parameters<DrawingsControllerLike["updateSelectedStyle"]>[0]) => controller.updateSelectedStyle(p);
  const cpLabels = { opacity: t("dp.opacity"), custom: t("draw.style.custom"), recent: t("dp.recent") };
  const isText = def.id === "text";
  const isStamp = def.id.startsWith("stamp_");
  const sizeOnly = isText || isStamp;
  const sizes = isStamp ? STAMP_SIZES : TEXT_SIZES;
  const curSize = st.fontSize ?? (isStamp ? 14 + Math.round(Math.max(1, st.width)) * 4 : 11 + Math.round(Math.max(1, st.width)) * 2);
  const hasTextColor = !!schema.text && schema.text.colorKey !== "color";
  const fillColor = st.fill ?? st.color;
  const hideFn = (controller as unknown as { toggleSelectedHidden?: () => void }).toggleSelectedHidden;
  const openSettings = () => controller.requestSettings(sel.id);
  const textVal = (hasTextColor ? st.textColor : undefined) ?? st.color;

  const lockBtn = (
    <button type="button" title={sel.locked ? t("draw.style.unlock") : t("draw.style.lock")} aria-label={sel.locked ? t("draw.style.unlock") : t("draw.style.lock")} aria-pressed={sel.locked} onClick={() => controller.toggleSelectedLock()} className={`${btn} ${sel.locked ? btnOn : ""}`}>
      <DrawIcon id={sel.locked ? "lock" : "unlock"} />
    </button>
  );
  const cloneBtn = (
    <button type="button" title={t("draw.style.clone")} aria-label={t("draw.style.clone")} onClick={() => controller.cloneSelected()} className={btn}>
      <DrawIcon id="clone" />
    </button>
  );
  const hideBtn = hideFn ? (
    <button type="button" title={sel.hidden ? t("dp.show") : t("dp.hide")} aria-label={sel.hidden ? t("dp.show") : t("dp.hide")} aria-pressed={!!sel.hidden} onClick={() => hideFn.call(controller)} className={`${btn} ${sel.hidden ? btnOn : ""}`}>
      <DrawIcon id={sel.hidden ? "eyeOff" : "eye"} />
    </button>
  ) : null;
  const delBtn = (
    <button type="button" title={t("draw.style.delete")} aria-label={t("draw.style.delete")} onClick={() => controller.removeSelected()} className={`${btn} hover:!text-[var(--tv3-down)]`}>
      <DrawIcon id="trash" />
    </button>
  );

  return (
    <div
      role="toolbar"
      data-tv="drawbar"
      ref={barRef}
      aria-label={t("draw.style.bar")}
      style={off.x || off.y ? { transform: `translate(${off.x}px, ${off.y}px)` } : undefined}
      className="pointer-events-auto absolute inset-x-2 top-2 z-30 mx-auto flex w-fit max-w-[calc(100%-16px)] flex-wrap items-center justify-center gap-0.5 rounded-2xl border border-[var(--tv3-hair)] bg-[var(--tv3-fill)]/95 px-2 py-1 shadow-[0_4px_18px_rgba(0,0,0,.12)] dark:shadow-[0_4px_18px_rgba(0,0,0,.5)]"
    >
      <span
        title={t("draw.fav.drag")}
        aria-label={t("draw.fav.drag")}
        onPointerDown={startDrag}
        onDoubleClick={resetOff}
        style={{ cursor: "grab" }}
        className="flex h-7 w-4 shrink-0 touch-none items-center justify-center text-[var(--tv3-muted)]"
      >
        <svg viewBox="0 0 8 14" width="7" height="12" aria-hidden="true" fill="currentColor">
          <circle cx="2" cy="2" r="1.1" /><circle cx="6" cy="2" r="1.1" /><circle cx="2" cy="7" r="1.1" /><circle cx="6" cy="7" r="1.1" /><circle cx="2" cy="12" r="1.1" /><circle cx="6" cy="12" r="1.1" />
        </svg>
      </span>
      {ui.color && (
        <ColorPicker value={st.color} size={28} labels={cpLabels} title={isText ? t("dp.textColor") : t("draw.style.color")} onChange={(c) => patch({ color: c })}>
          <GlyphSwatch glyph={isText ? <span className="text-[13px] font-bold leading-none">A</span> : PEN} color={st.color} />
        </ColorPicker>
      )}

      {ui.fill && (
        <ColorPicker
          value={composeColor(parseColor(fillColor).hex, st.fillOpacity ?? 0.15)}
          size={28}
          labels={cpLabels}
          title={t("draw.style.fill")}
          onChange={(c) => {
            const p = parseColor(c);
            patch({ fill: p.hex, fillOpacity: Math.round(p.a * 100) / 100 });
          }}
        />
      )}

      {hasTextColor && (
        <ColorPicker value={textVal} size={28} labels={cpLabels} title={t("dp.textColor")} onChange={(c) => patch({ textColor: c })}>
          <GlyphSwatch glyph={<span className="text-[13px] font-bold leading-none">A</span>} color={textVal} />
        </ColorPicker>
      )}

      {ui.width && (
        <>
          {sep}
          {sizeOnly ? (
            <Menu title={t("draw.style.size")} trigger={<span className="text-[12px] tabular-nums">{curSize}px</span>}>
              {(close) => (
                <div className="max-h-56 overflow-y-auto">
                  {sizes.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        patch({ fontSize: s });
                        close();
                      }}
                      className={`flex w-full items-center rounded-lg px-2 py-1 text-[12px] hover:bg-[var(--tv3-fill)] ${s === curSize ? "bg-[var(--tv3-fill)]" : ""}`}
                    >
                      {s}px
                    </button>
                  ))}
                </div>
              )}
            </Menu>
          ) : (
            <Menu
              title={t("draw.style.width")}
              trigger={
                <span className="flex items-center gap-1">
                  <LinePreview width={Math.min(6, st.width)} dash="solid" />
                  <span className="hidden text-[11px] opacity-70 sm:inline">{Math.round(st.width)}px</span>
                </span>
              }
            >
              {(close) => (
                <>
                  {[1, 2, 3, 4].map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => {
                        patch({ width: w });
                        close();
                      }}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] hover:bg-[var(--tv3-fill)] ${Math.round(st.width) === w ? "bg-[var(--tv3-fill)]" : ""}`}
                    >
                      <LinePreview width={w} dash="solid" />
                      <span>{w}px</span>
                    </button>
                  ))}
                </>
              )}
            </Menu>
          )}
        </>
      )}

      {ui.dash && (
        <Menu title={t("draw.style.dash")} trigger={<LinePreview width={2} dash={st.dash} />}>
          {(close) => (
            <>
              {(["solid", "dashed", "dotted"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    patch({ dash: k });
                    close();
                  }}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] hover:bg-[var(--tv3-fill)] ${st.dash === k ? "bg-[var(--tv3-fill)]" : ""}`}
                >
                  <LinePreview width={2} dash={k} />
                  <span>{t(`draw.style.${k}`)}</span>
                </button>
              ))}
            </>
          )}
        </Menu>
      )}

      {ui.text && (
        <>
          {sep}
          <div ref={textWrap} className="relative">
            <button type="button" title={t("draw.style.text")} aria-label={t("draw.style.text")} aria-expanded={textOpen} onClick={() => setTextOpen((o) => !o)} className={`${btn} ${textOpen ? btnOn : ""}`}>
              <DrawIcon id="text" size={18} />
            </button>
            {textOpen && (
              <div className="absolute left-1/2 top-full z-40 mt-1.5 w-[240px] -translate-x-1/2 rounded-xl tv3-pop p-2 shadow-[var(--tv3-shadow-pop)]">
                <textarea
                  ref={textRef}
                  value={st.text ?? ""}
                  maxLength={500}
                  rows={3}
                  placeholder={t("draw.style.textPlaceholder")}
                  aria-label={t("draw.style.text")}
                  onChange={(e) => patch({ text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) {
                      e.preventDefault();
                      setTextOpen(false);
                    }
                    e.stopPropagation();
                  }}
                  className="w-full resize-none rounded-[9px] border border-[var(--tv3-fill2)] bg-transparent px-2 py-1 text-[13px] text-[var(--tv3-text)] outline-none focus:border-[var(--tv3-accent)]"
                />
              </div>
            )}
          </div>
        </>
      )}

      {onCreateAlert && ALERT_TOOLS.has(sel.tool) && (
        <>
          {sep}
          <button
            type="button"
            title={t("alerts.createFromLine")}
            aria-label={t("alerts.createFromLine")}
            onClick={onCreateAlert}
            className="dsb-alert h-7 shrink-0 rounded-lg px-2 text-xs font-medium text-[var(--tv3-text2)] transition-colors hover:bg-[var(--tv3-fill)]"
          >
            {t("alerts.create")}
          </button>
        </>
      )}

      {sep}
      {d && !multi && (
        <span className="hidden sm:inline-flex">
          <TemplateMenu d={d} controller={controller} t={t} factory={def.style} compact down apply={(p) => controller.updateById(d.id, p)} />
        </span>
      )}
      {!multi && (
        <button type="button" title={t("dp.settings")} aria-label={t("dp.settings")} onClick={openSettings} className={btn}>
          {IND_ICONS.gear(17)}
        </button>
      )}

      {/* lock / clone / hide sit in the row on wide screens and in the "more" menu on narrow ones */}
      <span className="hidden items-center gap-0.5 sm:flex">
        {lockBtn}
        {cloneBtn}
        {hideBtn}
      </span>
      <span className="sm:hidden">
        <MoreMenu key={sel.id} actions={[
          { label: sel.locked ? t("draw.style.unlock") : t("draw.style.lock"), icon: <DrawIcon id={sel.locked ? "lock" : "unlock"} />, checked: sel.locked, run: () => controller.toggleSelectedLock() },
          { label: t("draw.style.clone"), icon: <DrawIcon id="clone" />, run: () => controller.cloneSelected() },
          ...(hideFn ? [{ label: sel.hidden ? t("dp.show") : t("dp.hide"), icon: <DrawIcon id={sel.hidden ? "eyeOff" : "eye"} />, checked: !!sel.hidden, run: () => hideFn.call(controller) }] : []),
        ]} />
      </span>
      {delBtn}
    </div>
  );
}

/** "..." popover for the actions that do not fit on a phone-width bar. */
function MoreMenu({ actions }: { actions: { label: string; icon: ReactNode; checked?: boolean; run: () => void }[] }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const close = useCallback(() => setOpen(false), []);
  useBackLayer(open, close);
  const place = useCallback(() => {
    if (!trigger.current || !panel.current) return;
    const anchor = trigger.current.getBoundingClientRect();
    if (!anchor.width || !anchor.height) { close(); return; }
    const rect = panel.current.getBoundingClientRect();
    const viewport = window.visualViewport;
    const x = viewport?.offsetLeft ?? 0;
    const y = viewport?.offsetTop ?? 0;
    const next = placePicker(
      { left: anchor.left - x, right: anchor.right - x, top: anchor.top - y, bottom: anchor.bottom - y },
      { w: rect.width, h: rect.height }, viewport?.width ?? window.innerWidth, viewport?.height ?? window.innerHeight,
    );
    const value = { left: next.left + x, top: next.top + y, maxHeight: next.maxHeight / appDisplayScale() };
    setPosition((prev) => prev && Math.abs(prev.left - value.left) < 0.5 && Math.abs(prev.top - value.top) < 0.5 && prev.maxHeight === value.maxHeight ? prev : value);
  }, [close]);
  // The draggable bar can move without a viewport resize.
  useLayoutEffect(() => { if (open) place(); });
  useLayoutEffect(() => {
    if (!open) return;
    const observer = new ResizeObserver(place);
    if (panel.current) observer.observe(panel.current);
    if (trigger.current) observer.observe(trigger.current);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  }, [open, place]);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (e.target instanceof Node && (trigger.current?.contains(e.target) || panel.current?.contains(e.target))) return;
      close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Handle before the drawing controller, which otherwise deselects the object.
      e.preventDefault();
      e.stopPropagation();
      close();
      trigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [open, close]);
  return (
    <>
      <button ref={trigger} type="button" title={t("dp.actions")} aria-label={t("dp.actions")} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={btn}>
        {IND_ICONS.more(16)}
      </button>
      {open && <PopupPortal>
        {/* Deliberately not tv3-pop: the phone skin turns that class into a full-height sheet.
            A portal also escapes the bar's blur/transform containing block and chart clipping. */}
        <div ref={panel} role="menu" aria-label={t("dp.actions")} data-drawing-actions
          style={{ position: "fixed", left: position?.left ?? 0, top: position?.top ?? 0, zIndex: 85, width: 200, maxWidth: (window.innerWidth - 16) / appDisplayScale(), maxHeight: position?.maxHeight, visibility: position ? "visible" : "hidden" }}
          className="overflow-y-auto rounded-2xl border border-[var(--tv3-pop-border)] bg-[var(--tv3-pop-bg)] p-1.5 text-[var(--tv3-text)] shadow-[var(--tv3-shadow-pop)] backdrop-blur-xl"
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
            if (!keys.includes(e.key)) return;
            e.preventDefault();
            e.stopPropagation();
            const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
            const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const index = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : (current + (e.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length;
            buttons[index]?.focus({ preventScroll: true });
          }}>
          {actions.map((action, index) => <button key={index} type="button" role={action.checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={action.checked}
            onClick={() => { close(); action.run(); trigger.current?.focus({ preventScroll: true }); }}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[14px] hover:bg-[var(--tv3-fill)] focus-visible:bg-[var(--tv3-fill)] focus-visible:outline-none">
            <span style={{ color: ["#cc9446", "#5b8fc0", "#4f9a74"][index] }}>{action.icon}</span>
            <span>{action.label}</span>
          </button>)}
        </div>
      </PopupPortal>}
    </>
  );
}
