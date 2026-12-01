"use client";

import { useSyncExternalStore } from "react";

const KEY = "fomo-floating-indicator-panel-v1";
const EVENT = "fomo:floating-indicator-panel";
const DESKTOP = "(min-width: 768px)";
let fallback = false;

function read() {
  try { return localStorage.getItem(KEY) === "true"; } catch { return fallback; }
}
function subscribe(notify: () => void) {
  const storage = (event: StorageEvent) => { if (event.key === KEY || event.key === null) notify(); };
  window.addEventListener(EVENT, notify);
  window.addEventListener("storage", storage);
  return () => { window.removeEventListener(EVENT, notify); window.removeEventListener("storage", storage); };
}
const off = () => false;

/** A device UI preference shared by all chart instances; it never changes the mobile legend. */
export function useFloatingIndicatorPanel() {
  const enabled = useSyncExternalStore(subscribe, read, off);
  const setEnabled = (next: boolean) => {
    fallback = next;
    try { localStorage.setItem(KEY, String(next)); } catch {}
    window.dispatchEvent(new Event(EVENT));
  };
  return [enabled, setEnabled] as const;
}

function subscribeDesktop(notify: () => void) {
  const media = window.matchMedia(DESKTOP);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}
const desktop = () => window.matchMedia(DESKTOP).matches;
export function useDesktopIndicatorPanel() {
  const [enabled] = useFloatingIndicatorPanel();
  const isDesktop = useSyncExternalStore(subscribeDesktop, desktop, off);
  return enabled && isDesktop;
}
