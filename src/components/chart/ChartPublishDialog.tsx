"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { isTerminalSite } from "@/lib/site-mode";
import { chartPublishFrameUrl, CHART_PUBLISH_CHANNEL, CHART_PUBLISH_ORIGIN, type ChartIdeaDraft } from "@/lib/chart/publish";
import ModalPortal from "./ModalPortal";
import ChartPublishForm, { type PublishState } from "./ChartPublishForm";
import "./chart-publish.css";

export default function ChartPublishDialog({ draft, error, onClose }: { draft: ChartIdeaDraft | null; error?: string; onClose: () => void }) {
  return <ModalPortal><DialogBody draft={draft} error={error} onClose={onClose} /></ModalPortal>;
}

function DialogBody({ draft, error, onClose }: { draft: ChartIdeaDraft | null; error?: string; onClose: () => void }) {
  const { t, locale } = useT();
  const [bridge] = useState(() => crypto.randomUUID());
  const [frameRetry, setFrameRetry] = useState(0);
  const [frameError, setFrameError] = useState(false);
  const [ready, setReady] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const state = useRef<PublishState>({ busy: false, dirty: false });
  const [busy, setBusy] = useState(false);
  const onState = useCallback((value: PublishState) => { state.current = value; setBusy(value.busy); }, []);
  const close = useCallback(() => {
    if (state.current.busy) return;
    if (state.current.dirty && !window.confirm(t("chart.publish.discard"))) return;
    onClose();
  }, [onClose, t]);
  const closeRef = useRef(close); closeRef.current = close;

  useEffect(() => {
    const previous = document.activeElement;
    dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); closeRef.current(); }
      if (event.key !== "Tab") return;
      const nodes = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), iframe') ?? [])];
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown", key, true); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);

  useEffect(() => {
    if (!isTerminalSite() || !draft) return;
    const receive = (event: MessageEvent) => {
      if (event.origin !== CHART_PUBLISH_ORIGIN || event.source !== frame.current?.contentWindow) return;
      const value = event.data;
      if (!value || value.channel !== CHART_PUBLISH_CHANNEL || value.bridge !== bridge) return;
      if (value.type === "ready") {
        setReady(true); setFrameError(false);
        frame.current?.contentWindow?.postMessage({ channel: CHART_PUBLISH_CHANNEL, bridge, type: "draft", draft }, CHART_PUBLISH_ORIGIN);
      }
      if (value.type === "state" && typeof value.busy === "boolean" && typeof value.dirty === "boolean") onState({ busy: value.busy, dirty: value.dirty });
      if (value.type === "close") closeRef.current();
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [bridge, draft, onState]);

  useEffect(() => {
    if (!isTerminalSite() || ready) return;
    const timer = setTimeout(() => setFrameError(true), 20000);
    return () => clearTimeout(timer);
  }, [frameRetry, ready]);

  const dark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
  return <div className="fcp-dialog" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div className="fcp-card" ref={dialog} role="dialog" aria-modal="true" aria-label={t("chart.publish.heading")}>
      <header className="fcp-header"><h2>{t("chart.publish.heading")}</h2>
        <button type="button" onClick={close} disabled={busy} aria-label={t("shell.close")}><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
      </header>
      <div className="fcp-body">
        {error || !draft ? <p role="alert" className="fcp-form fcp-error">{error || t("chart.publish.captureError")}</p>
          : isTerminalSite() ? <>
            {!ready && <p className="fcp-form" role="status">{t("chart.publish.loading")}</p>}
            {frameError && <div className="fcp-form"><p className="fcp-error" role="alert">{t("chart.publish.loadError")}</p><button className="fcp-secondary" onClick={() => { setFrameError(false); setReady(false); setFrameRetry((n) => n + 1); }}>{t("chart.publish.retry")}</button></div>}
            <iframe key={frameRetry} ref={frame} className="fcp-frame" title={t("chart.publish.heading")} src={chartPublishFrameUrl(bridge, dark, locale)} />
          </> : <ChartPublishForm draft={draft} onState={onState} />}
      </div>
    </div>
  </div>;
}
