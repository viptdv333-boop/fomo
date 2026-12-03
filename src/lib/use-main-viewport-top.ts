"use client";

import { useLayoutEffect, useState } from "react";
import { appDisplayScale } from "./app-display-scale";

/** Fixed layers use layout pixels; safe areas and header changes can settle after mount. */
export function useMainViewportTop() {
  const [top, setTop] = useState(56);
  useLayoutEffect(() => {
    let frame = 0;
    const measure = () => {
      const main = document.querySelector("main");
      if (main) setTop(Math.max(0, main.getBoundingClientRect().top / appDisplayScale()));
    };
    const schedule = () => {
      measure();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const main = document.querySelector("main");
    const resize = new ResizeObserver(schedule);
    if (main) resize.observe(main);
    const chrome = new MutationObserver(schedule);
    chrome.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    window.addEventListener("resize", schedule);
    window.addEventListener("pageshow", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      chrome.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("pageshow", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, []);
  return top;
}
