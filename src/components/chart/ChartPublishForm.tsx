"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useT } from "@/lib/i18n/client";
import { chartIdeaBody, CHART_PUBLISH_MAX_IMAGE, type ChartIdeaDraft } from "@/lib/chart/publish";
import "./chart-publish.css";

export interface PublishState { busy: boolean; dirty: boolean }
interface Context {
  channels: { id: string; name: string }[];
  instrument: { id: string; ticker: string; name: string } | null;
}

export default function ChartPublishForm({ draft, onState }: { draft: ChartIdeaDraft; onState: (state: PublishState) => void }) {
  const { t } = useT();
  const [title, setTitle] = useState(`${draft.name} · ${draft.ticker}`.slice(0, 300));
  const [text, setText] = useState("");
  const [destination, setDestination] = useState("");
  const [context, setContext] = useState<Context | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "login" | "error">("loading");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [published, setPublished] = useState<string | null>(null);
  const attachment = useRef<{ url: string; name: string } | null>(null);
  const sending = useRef(false);
  const stateCallback = useRef(onState);
  stateCallback.current = onState;
  useEffect(() => { stateCallback.current({ busy, dirty: dirty && !published }); }, [busy, dirty, published]);

  useEffect(() => {
    const controller = new AbortController();
    setStatus("loading");
    const q = new URLSearchParams({ ticker: draft.ticker, dataTicker: draft.dataTicker });
    void fetch(`/api/ideas/chart-context?${q}`, { cache: "no-store", signal: controller.signal }).then(async (r) => {
      if (controller.signal.aborted) return;
      if (r.status === 401) { setStatus("login"); return; }
      if (!r.ok) throw new Error(t("chart.publish.loadError"));
      const value: Context = await r.json();
      if (controller.signal.aborted) return;
      setContext(value); setStatus("ready"); setError("");
    }).catch((e) => {
      if (!controller.signal.aborted) { setStatus("error"); setError(e.message || t("chart.publish.loadError")); }
    });
    return () => controller.abort();
  }, [draft.ticker, draft.dataTicker, retry, t]);

  const submit = useCallback(async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current || published || !context || status !== "ready" || !title.trim() || !text.trim()) return;
    sending.current = true; setBusy(true); setError("");
    try {
      if (!attachment.current) {
        const blob = await (await fetch(draft.image)).blob();
        if (blob.size > CHART_PUBLISH_MAX_IMAGE) throw new Error(t("chart.publish.imageError"));
        const data = new FormData();
        data.set("type", "ideas");
        data.set("file", new File([blob], `${draft.ticker.replace(/[^a-z0-9_-]/gi, "_")}-${draft.interval}.png`, { type: "image/png" }));
        const upload = await fetch("/api/upload", { method: "POST", body: data });
        const value = await upload.json();
        if (!upload.ok) {
          if (upload.status === 401) setStatus("login");
          throw new Error(value.error || t("chart.publish.uploadError"));
        }
        if (typeof value.url !== "string" || !value.url.startsWith("/uploads/ideas/") || typeof value.name !== "string") throw new Error(t("chart.publish.uploadError"));
        attachment.current = { url: value.url, name: value.name };
      }
      const body = chartIdeaBody({ title, text, channelId: destination, instrumentId: context.instrument?.id ?? "", attachment: attachment.current });
      const response = await fetch("/api/ideas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 401) setStatus("login");
        throw new Error(result.error || t("chart.publish.sendError"));
      }
      if (typeof result.id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(result.id)) throw new Error(t("chart.publish.sendError"));
      setPublished(result.id); setDirty(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("chart.publish.sendError"));
    } finally { sending.current = false; setBusy(false); }
  }, [context, destination, draft, published, status, t, text, title]);

  if (published) return <div className="fcp-success" role="status">
    <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m7 12 3 3 7-7" /></svg>
    <h3>{t("chart.publish.done")}</h3>
    <p>{destination ? t("chart.publish.doneChannel") : t("chart.publish.doneBoard")}</p>
    <a className="fcp-primary" href={`https://fomo.spot/ideas/${published}`} target="_blank" rel="noopener noreferrer">{t("chart.publish.view")}</a>
  </div>;

  return <form className="fcp-form" onSubmit={submit} aria-busy={busy}>
    <figure className="fcp-preview">
      {/* The in-memory PNG is produced by the chart engine, never a remote image URL. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={draft.image} alt={`${t("chart.publish.picture")}: ${draft.name} (${draft.ticker})`} />
      <figcaption>{draft.name} · {draft.ticker} · {draft.interval}</figcaption>
    </figure>
    {status === "login" && <div className="fcp-notice" role="status">
      <p>{t("chart.publish.loginHint")}</p>
      <a href="https://fomo.spot/login" target="_blank" rel="noopener noreferrer" className="fcp-primary">{t("chart.publish.login")}</a>
      <button type="button" className="fcp-secondary" onClick={() => setRetry((n) => n + 1)}>{t("chart.publish.checkLogin")}</button>
    </div>}
    {status === "loading" && <p role="status">{t("chart.publish.loading")}</p>}
    {status === "error" && <button type="button" className="fcp-secondary" onClick={() => setRetry((n) => n + 1)}>{t("chart.publish.retry")}</button>}
    <fieldset disabled={busy || status !== "ready"}>
      <label>{t("chart.publish.destination")}
        <select value={destination} onChange={(e) => { setDestination(e.target.value); setDirty(true); }}>
          <option value="">{t("chart.publish.board")}</option>
          {!!context?.channels.length && <optgroup label={t("chart.publish.groups")}>
            {context.channels.map((channel) => <option key={channel.id} value={channel.id}>{channel.name}</option>)}
          </optgroup>}
        </select>
      </label>
      <p className="fcp-hint">{destination ? t("chart.publish.channelHint") : context?.instrument ? `${t("chart.publish.instrument")}: ${context.instrument.name}` : t("chart.publish.generalHint")}</p>
      <label>{t("chart.publish.title")}<input value={title} maxLength={300} required onChange={(e) => { setTitle(e.target.value); setDirty(true); }} /></label>
      <label>{t("chart.publish.text")}<textarea value={text} required rows={5} maxLength={50000} placeholder={t("chart.publish.placeholder")} onChange={(e) => { setText(e.target.value); setDirty(true); }} /></label>
    </fieldset>
    {!!error && <p className="fcp-error" role="alert">{error}</p>}
    <footer><button className="fcp-primary" type="submit" disabled={busy || status !== "ready" || !title.trim() || !text.trim()}>{busy ? t("chart.publish.sending") : t("chart.publish.action")}</button></footer>
  </form>;
}
