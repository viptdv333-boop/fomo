"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { CHART_PUBLISH_CHANNEL, trustedChartParent, validChartDraft, type ChartIdeaDraft } from "@/lib/chart/publish";
import ChartPublishForm, { type PublishState } from "./ChartPublishForm";
import "./terminal-v3.css";

/** The terminal's composer runs on fomo.spot with that site's own session. No credentials or privileged writes cross the frame boundary. */
export default function ChartPublishEmbed() {
  const { t } = useT();
  const [draft, setDraft] = useState<ChartIdeaDraft | null>(null);
  const peer = useRef<{ origin: string; bridge: string } | null>(null);
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const bridge = query.get("bridge");
    if (window.parent === window || !bridge || !/^[a-f0-9-]{36}$/.test(bridge)) return;
    const oldDark = document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", query.get("theme") === "dark");
    // Root ThemeProvider initializes in the same effect pass; the embedded editor follows the chart's theme.
    const themeFrame = requestAnimationFrame(() => document.documentElement.classList.toggle("dark", query.get("theme") === "dark"));
    let parentOrigin = "https://terminal.fomo.spot";
    try {
      const origin = new URL(document.referrer).origin;
      if (trustedChartParent(origin, location.origin)) parentOrigin = origin;
    } catch { /* A missing referrer uses the known terminal parent. */ }
    let received = false;
    const announce = () => {
      if (received) return;
      window.parent.postMessage({ channel: CHART_PUBLISH_CHANNEL, bridge, type: "ready" }, parentOrigin);
    };
    const receive = (event: MessageEvent) => {
      if (received || event.source !== window.parent || !trustedChartParent(event.origin, location.origin)) return;
      const value = event.data;
      if (!value || value.channel !== CHART_PUBLISH_CHANNEL || value.bridge !== bridge || value.type !== "draft" || !validChartDraft(value.draft)) return;
      received = true; peer.current = { origin: event.origin, bridge }; setDraft(value.draft);
      clearInterval(timer);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && peer.current) {
        event.preventDefault();
        window.parent.postMessage({ channel: CHART_PUBLISH_CHANNEL, bridge, type: "close" }, peer.current.origin);
      }
    };
    window.addEventListener("message", receive); window.addEventListener("keydown", key);
    const timer = setInterval(announce, 700); announce();
    return () => {
      clearInterval(timer); cancelAnimationFrame(themeFrame); window.removeEventListener("message", receive); window.removeEventListener("keydown", key);
      document.documentElement.classList.toggle("dark", oldDark);
    };
  }, []);
  const onState = useCallback((state: PublishState) => {
    if (peer.current) window.parent.postMessage({ channel: CHART_PUBLISH_CHANNEL, bridge: peer.current.bridge, type: "state", ...state }, peer.current.origin);
  }, []);
  return <main className="tv3 fcp-embedded">{draft ? <ChartPublishForm draft={draft} onState={onState} /> : <p className="fcp-form" role="status">{t("chart.publish.waiting")}</p>}</main>;
}
