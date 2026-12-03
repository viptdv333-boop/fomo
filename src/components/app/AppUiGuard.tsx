"use client";

import { useEffect } from "react";
import { APP_UI_CLASS, appUiClassMissing, nativeBridge } from "@/lib/native-app";
import { raisesKeyboard } from "@/lib/app-ui";
import { warmFirewallActive } from "./tabhost/warm";
import { appViewportBounds } from "@/lib/app-viewport";

/**
 * Self-heal of the app UI's page invariants. The Android app opens a page from a notification / a link into a WebView that was in the background (the
 * document is the same one that was frozen there, or a new one that loads while the activity is still resuming); a few things can then be out of step
 * with what the app UI needs, and the owner's only remedy used to be a refresh. On mount and whenever the app comes back (visibilitychange, pageshow,
 * focus, a window resize) this:
 *   - puts `html.app-ui` back if the Android app's <html> lost it (everything of the app UI hangs on it: the dock, the compact header, the screens' skin);
 *   - drops a stale `html.app-kbd` (the dock is hidden while a field is focused; the WebView takes the focus away natively when the app is paused, without
 *     a focusout, and the dock stayed hidden);
 *   - takes the tab host's warm-up stub off <main>.scrollTo when no warm-up is running (a leftover would make every scroll-to-top / scroll-to-comment a no-op).
 * Renders nothing; also restores the mobile browser's app shell if its root class was removed.
 */
export default function AppUiGuard() {
  useEffect(() => {
    const root = document.documentElement;
    const heal = () => {
      try {
        if (appUiClassMissing(root.classList.contains(APP_UI_CLASS), navigator.userAgent, nativeBridge() !== null, (navigator as Navigator & { standalone?: boolean }).standalone === true, window.matchMedia?.("(max-width: 767px)").matches ?? false)) root.classList.add(APP_UI_CLASS);
        if (!root.classList.contains(APP_UI_CLASS)) return;
        if (!root.classList.contains("app-desktop")) {
          const viewport = appViewportBounds(window.innerHeight, window.visualViewport);
          root.style.setProperty("--app-viewport-height", `${viewport.height}px`);
          root.style.setProperty("--app-viewport-bottom", `${viewport.bottom}px`);
        } else {
          root.style.removeProperty("--app-viewport-height");
          root.style.removeProperty("--app-viewport-bottom");
        }
        if (root.classList.contains("app-kbd") && !root.classList.contains("app-desktop") && !raisesKeyboard(document.activeElement as HTMLElement | null)) root.classList.remove("app-kbd");
        const main = document.querySelector("main") as { scrollTo?: unknown } | null;
        if (main && !warmFirewallActive() && Object.prototype.hasOwnProperty.call(main, "scrollTo")) delete main.scrollTo;
      } catch {
        /* a guard must never break the page */
      }
    };
    const onVis = () => {
      if (!document.hidden) heal();
    };
    heal();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pageshow", heal);
    window.addEventListener("focus", heal);
    window.addEventListener("resize", heal);
    window.visualViewport?.addEventListener("resize", heal);
    window.visualViewport?.addEventListener("scroll", heal);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pageshow", heal);
      window.removeEventListener("focus", heal);
      window.removeEventListener("resize", heal);
      window.visualViewport?.removeEventListener("resize", heal);
      window.visualViewport?.removeEventListener("scroll", heal);
      root.style.removeProperty("--app-viewport-height");
      root.style.removeProperty("--app-viewport-bottom");
    };
  }, []);
  return null;
}
