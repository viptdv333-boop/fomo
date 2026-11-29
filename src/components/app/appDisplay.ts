"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import { parseFontStep, type AppFontStep } from "@/lib/app-ui";

export const APP_SCALES = ["80", "90", "100", "110", "120"] as const;
type AppScale = (typeof APP_SCALES)[number];
const DEFAULT_SCALE: AppScale = "80";
const SCALE_KEY = "fomo-app-display-scale";
const FONT_KEY = "fomo-app-watchlist-font";
const CHANGE_EVENT = "fomo-app-display-changed";
const unsaved = new Map<string, string>();

function read(key: string) {
  if (unsaved.has(key)) return unsaved.get(key);
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    unsaved.delete(key);
  } catch {
    unsaved.set(key, value);
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === SCALE_KEY || event.key === FONT_KEY || event.key === null) onChange();
  }
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function setAppScale(scale: AppScale) {
  write(SCALE_KEY, scale);
}

export function setWatchlistFont(font: AppFontStep) {
  write(FONT_KEY, font);
}

function readScale() {
  const saved = read(SCALE_KEY);
  return APP_SCALES.find((scale) => scale === saved) ?? DEFAULT_SCALE;
}

function readWatchlistFont() {
  return parseFontStep(read(FONT_KEY));
}

export function useAppDisplay() {
  const scale = useSyncExternalStore(subscribe, readScale, () => DEFAULT_SCALE);
  const watchlistFont = useSyncExternalStore(subscribe, readWatchlistFont, (): AppFontStep => "m");
  return { scale, watchlistFont };
}

export function useApplyAppDisplay() {
  const { scale, watchlistFont } = useAppDisplay();
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--app-preferred-scale", String(Number(scale) / 100));
    root.dataset.watchlistFont = watchlistFont;
  }, [scale, watchlistFont]);
}
