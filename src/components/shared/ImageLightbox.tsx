"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/lib/i18n/client";
import { appDisplayScale } from "@/lib/app-display-scale";
import { clampImageView, fitImage, zoomImageView, type ImageView } from "@/lib/image-viewer";
import { useBackLayer } from "@/components/app/useBackLayer";

interface Props {
  src: string;
  alt?: string;
  className?: string;
  /** A text button instead of the thumbnail (a «View receipt» link): the picture opens in the same viewer. */
  label?: string;
}

/// Click a thumbnail to see it full-size in a modal instead of relying on
/// browser page-zoom. Doesn't fight the copy-protection already applied to
/// idea text (this only ever renders <img>, no selectable text).
export default function ImageLightbox({ src, alt, className, label }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {label ? (
        <button type="button" className={className} onClick={() => setOpen(true)}>
          {label}
        </button>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt || ""} className={`${className || ""} cursor-zoom-in`} onClick={() => setOpen(true)} />
      )}
      {open && <ImageViewer src={src} alt={alt} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Full-image fit, cursor/finger-centred zoom and bounded panning to every edge of the original. */
export function ImageViewer({ src, alt, onClose }: { src: string; alt?: string; onClose: () => void }) {
  const { t } = useT();
  const frame = useRef<HTMLDivElement>(null), image = useRef<HTMLImageElement>(null);
  const geometry = useRef({ image: { width: 0, height: 0 }, viewport: { width: 0, height: 0 }, cx: 0, cy: 0 });
  const [fit, setFit] = useState({ width: 0, height: 0, scale: 1 });
  const [view, setView] = useState<ImageView>({ k: 1, x: 0, y: 0 });
  const current = useRef(view);
  const points = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ view: ImageView; distance: number; cx: number; cy: number } | null>(null);
  const moved = useRef(false);
  const backdropTap = useRef(false);
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null);
  useBackLayer(true, onClose);

  const apply = (next: ImageView) => {
    const g = geometry.current;
    current.current = clampImageView(next, g.image, g.viewport);
    setView(current.current);
  };
  const measure = () => {
    const el = image.current, rect = frame.current?.getBoundingClientRect();
    if (!el?.naturalWidth || !rect) return;
    const viewport = { width: rect.width, height: rect.height };
    const size = fitImage({ width: el.naturalWidth, height: el.naturalHeight }, viewport);
    const scale = appDisplayScale();
    geometry.current = { image: size, viewport, cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2 };
    setFit({ width: size.width / scale, height: size.height / scale, scale });
    apply(current.current);
  };
  const zoom = (k: number, x: number, y: number) => {
    const g = geometry.current;
    apply(zoomImageView(current.current, k, { x: x - g.cx, y: y - g.cy }, g.image, g.viewport));
  };
  useLayoutEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    if (frame.current) observer.observe(frame.current);
    const appScale = new MutationObserver(measure);
    appScale.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] });
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    return () => { observer.disconnect(); appScale.disconnect(); window.removeEventListener("resize", measure); window.visualViewport?.removeEventListener("resize", measure); };
  }, [src]);
  useEffect(() => {
    const el = frame.current;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      zoom(current.current.k * (event.deltaY < 0 ? 1.15 : 1 / 1.15), event.clientX, event.clientY);
    };
    el?.addEventListener("wheel", wheel, { passive: false });
    return () => el?.removeEventListener("wheel", wheel);
  }, []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const begin = (event: React.PointerEvent) => {
    if ((event.target as Element).closest("button") || (event.pointerType === "mouse" && event.button !== 0) || points.current.size >= 2) return;
    if (points.current.size === 0) { moved.current = false; backdropTap.current = event.target === event.currentTarget; }
    points.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
    const a = [...points.current.values()];
    if (a.length === 2) {
      moved.current = true;
      lastTap.current = null;
      gesture.current = { view: current.current, distance: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), cx: (a[0].x + a[1].x) / 2, cy: (a[0].y + a[1].y) / 2 };
    } else gesture.current = { view: current.current, distance: 0, cx: a[0].x, cy: a[0].y };
  };
  const move = (event: React.PointerEvent) => {
    if (!points.current.has(event.pointerId) || !gesture.current) return;
    points.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const a = [...points.current.values()], start = gesture.current;
    if (Math.hypot(event.clientX - start.cx, event.clientY - start.cy) > 8) moved.current = true;
    if (a.length === 2 && start.distance > 0) {
      const g = geometry.current;
      const distance = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      apply(zoomImageView(start.view, start.view.k * distance / start.distance, { x: start.cx - g.cx, y: start.cy - g.cy }, g.image, g.viewport,
        { x: (a[0].x + a[1].x) / 2 - start.cx, y: (a[0].y + a[1].y) / 2 - start.cy }));
    } else if (a.length === 1 && start.view.k > 1) {
      apply({ k: start.view.k, x: start.view.x + a[0].x - start.cx, y: start.view.y + a[0].y - start.cy });
    }
  };
  const end = (event: React.PointerEvent) => {
    if (!points.current.has(event.pointerId)) return;
    points.current.delete(event.pointerId);
    if (event.type === "pointercancel") moved.current = true;
    if (points.current.size === 0) {
      if (!moved.current) {
        const previous = lastTap.current, now = Date.now();
        if (previous && now - previous.time < 320 && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) < 24) {
          if (current.current.k > 1) apply({ k: 1, x: 0, y: 0 });
          else zoom(2.5, event.clientX, event.clientY);
          lastTap.current = null;
        } else lastTap.current = { time: now, x: event.clientX, y: event.clientY };
      } else lastTap.current = null;
      gesture.current = null;
    } else {
      const a = [...points.current.values()][0];
      gesture.current = { view: current.current, distance: 0, cx: a.x, cy: a.y };
    }
  };

  return typeof document === "undefined" ? null : createPortal(
    <div ref={frame} data-image-viewer role="dialog" aria-modal="true" aria-label={alt || undefined}
      className="fixed inset-0 z-[1000] overflow-hidden bg-black/90 touch-none select-none"
      onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      onClick={(event) => { event.stopPropagation(); if (backdropTap.current && !moved.current) onClose(); }}>
      <div data-image-content className="absolute left-1/2 top-1/2" style={{ width: fit.width, height: fit.height,
        transform: `translate(-50%, -50%) translate(${view.x / fit.scale}px, ${view.y / fit.scale}px) scale(${view.k})`,
        cursor: view.k > 1 ? "grab" : "zoom-in" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={image} src={src} alt={alt || ""} onLoad={measure} draggable={false}
          onDragStart={(event) => event.preventDefault()} onContextMenu={(event) => event.preventDefault()}
          style={{ width: "100%", height: "100%", maxWidth: "none", maxHeight: "none", objectFit: "contain" }} />
      </div>
      <button type="button" onClick={(event) => { event.stopPropagation(); onClose(); }}
        className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-red-600 text-white shadow-lg hover:bg-red-700"
        aria-label={t("common.close")} title={t("common.close")}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>, document.fullscreenElement ?? document.body,
  );
}
