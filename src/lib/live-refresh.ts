"use client";

import { useEffect, useRef } from "react";
import { isTerminalSite } from "./site-mode";
import { useScreenWarm } from "@/components/app/tabhost/warm";

export const LIVE_REFRESH_EVENT = "fomo:live-refresh";

/** Silent reads only. The caller keeps its existing data and draft while loading. */
export function subscribeLiveRefresh(load: () => unknown, intervalMs = 15_000): () => void {
  let stopped = false;
  let busy = false;
  let pending = false;
  let last = Date.now();
  const visible = () => !stopped && document.visibilityState !== "hidden" && navigator.onLine !== false;
  const run = () => {
    if (!visible() || Date.now() - last < 1_000) return;
    if (busy) { pending = true; return; }
    last = Date.now();
    busy = true;
    // A failed background read leaves the current screen intact; the next tick retries.
    Promise.resolve().then(() => stopped ? undefined : load()).catch(() => {}).finally(() => {
      busy = false;
      if (pending && !stopped) { pending = false; last = 0; run(); }
    });
  };
  const timer = window.setInterval(run, intervalMs);
  window.addEventListener("focus", run);
  window.addEventListener("online", run);
  window.addEventListener(LIVE_REFRESH_EVENT, run);
  document.addEventListener("visibilitychange", run);
  return () => {
    stopped = true;
    window.clearInterval(timer);
    window.removeEventListener("focus", run);
    window.removeEventListener("online", run);
    window.removeEventListener(LIVE_REFRESH_EVENT, run);
    document.removeEventListener("visibilitychange", run);
  };
}

/** Main FOMO only: the terminal site's refresh behaviour is deliberately unchanged. */
export function useLiveRefresh(load: () => unknown, enabled = true, intervalMs = 15_000): void {
  const warming = useScreenWarm();
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    if (!enabled || warming || isTerminalSite()) return;
    return subscribeLiveRefresh(() => latest.current(), intervalMs);
  }, [enabled, intervalMs, warming]);
}
