"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { isTerminalSite } from "@/lib/site-mode";
import { knowledgeDocuments, type KnowledgeDoc } from "@/lib/knowledge-base";
import AppIcon, { type AppIconName } from "@/components/app/AppIcon";
import FomoLogo from "@/components/brand/FomoLogo";
import ModalWindow from "./ModalWindow";
import "./knowledge-base.css";

const normalize = (s: string) => s.normalize("NFKC").toLocaleLowerCase().replaceAll("ё", "е").replace(/[‐‑–—]/g, "-");
const GROUPS: { id: string; icon: AppIconName; tone: string }[] = [
  { id: "start", icon: "bulb", tone: "gold" },
  { id: "terminal", icon: "terminal", tone: "green" },
  { id: "community", icon: "users", tone: "blue" },
  { id: "account", icon: "sliders", tone: "purple" },
];
const groupOf = (doc: KnowledgeDoc) => {
  if (doc.parent === "terminal" || ["terminal", "calendar", "calculator", "settings"].includes(doc.id)) return "terminal";
  if (["general", "registration", "install"].includes(doc.id)) return "start";
  if (["board", "ideas", "rating", "paid-ideas", "channels", "chat"].includes(doc.id)) return "community";
  return "account";
};
const QUICK = [
  { id: "watchlists", icon: "list", tone: "green" },
  { id: "windows", icon: "windows", tone: "blue" },
  { id: "terminal-3", icon: "inst", tone: "purple" },
] as const;

export default function KnowledgeBaseDialog({ onClose }: { onClose: () => void }) {
  const { t, locale } = useT();
  const terminal = isTerminalSite();
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState("general");
  const [contents, setContents] = useState(false);
  const reader = useRef<HTMLElement>(null);
  const contentsId = useId(), labelId = useId();
  const docs = useMemo(() => knowledgeDocuments(locale, terminal), [locale, terminal]);
  const words = normalize(q).trim().split(/\s+/).filter(Boolean);
  const results = docs.filter(doc => {
    const text = normalize(`${doc.title} ${doc.blocks.map(b => `${b.heading ?? ""} ${b.text}`).join(" ")}`);
    return words.every(word => text.includes(word));
  });
  if (words.length) {
    const score = (doc: KnowledgeDoc) => words.reduce((sum, word) => sum + (normalize(doc.title).includes(word) ? 100 : 0) + (doc.blocks.some(b => normalize(b.heading ?? "").includes(word)) ? 20 : 0), 0);
    results.sort((a, b) => score(b) - score(a));
  }
  const active = results.find(doc => doc.id === selected) ?? results[0];
  const group = active ? groupOf(active) : "start";
  const index = active ? docs.findIndex(doc => doc.id === active.id) : -1;
  const focusArticle = () => requestAnimationFrame(() => reader.current?.querySelector<HTMLElement>(".fkb-article-title")?.focus({ preventScroll: true }));
  const navigate = (id: string) => { setSelected(id); setQ(""); setContents(false); focusArticle(); };
  const choose = (id: string) => { setSelected(id); setContents(false); focusArticle(); };
  useEffect(() => { if (reader.current) reader.current.scrollTop = 0; }, [active?.id]);

  return <ModalWindow label={t("kb.title")} kind="knowledge" onClose={onClose} width={1180} height={800}>
    <header className="fkb-header">
      <FomoLogo product={terminal ? "terminal" : "spot"} />
      <span className="fkb-header-rule" aria-hidden="true" />
      <div className="fkb-heading"><h2>{t("kb.title")}</h2><p>{t("kb.subtitle")}</p></div>
      <button type="button" className="fkb-close" onClick={onClose} aria-label={t("shell.close")}><AppIcon name="x" size={20} /></button>
    </header>
    <div className="fkb-searchbar">
      <label className="fkb-search">
        <AppIcon name="search" size={20} />
        <input value={q} onChange={e => { setQ(e.target.value); setSelected(""); setContents(false); }} aria-label={t("kb.search")} placeholder={t("kb.search")} />
        {q && <button type="button" onClick={() => setQ("")} aria-label={t("kb.clear")}><AppIcon name="x" size={17} /></button>}
      </label>
      <div className="fkb-search-caption" aria-live="polite">{q.trim() ? t("kb.found", { n: results.length }) : t("kb.searchHint")}</div>
      <button type="button" className="fkb-toc-toggle" aria-controls={contentsId} aria-expanded={contents} onClick={() => setContents(!contents)}><AppIcon name="list" size={19} /><span>{t("kb.contents")}</span><AppIcon name={contents ? "x" : "chevD"} size={17} /></button>
    </div>
    <div className="fkb-body" data-contents={contents}>
      <aside className="fkb-sidebar" id={contentsId}>
        <div className="fkb-toc-title" id={labelId}>{q.trim() ? t("kb.results") : t("kb.contents")}</div>
        {/* Labelled-by avoids legacy indicator-dialog nav[aria-label] sizing. */}
        <nav className="fkb-nav" aria-labelledby={labelId}>
          {GROUPS.map(g => {
            const items = results.filter(doc => groupOf(doc) === g.id);
            return items.length ? <section className="fkb-group" key={g.id}>
              <h3><span className="fkb-icon" data-tone={g.tone}><AppIcon name={g.icon} size={17} /></span><span>{t(`kb.group.${g.id}`)}</span><small>{items.length}</small></h3>
              <ol>{items.map((doc, i) => <li key={doc.id}>
                <button type="button" className="fkb-link" aria-current={active?.id === doc.id ? "page" : undefined} onClick={() => choose(doc.id)}>
                  <span className="fkb-link-number" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span><span>{doc.title}</span>
                </button>
              </li>)}</ol>
            </section> : null;
          })}
          {!results.length && <p className="fkb-nav-empty">{t("kb.empty")}</p>}
        </nav>
      </aside>
      <article ref={reader} className="fkb-reader" aria-label={active?.title ?? t("kb.empty")}>
        {active ? <div className="fkb-article" key={active.id}>
          <div className="fkb-breadcrumb"><span>{t("kb.guide")}</span><AppIcon name="chevR" size={13} /><span>{t(`kb.group.${group}`)}</span></div>
          <h3 className="fkb-article-title" tabIndex={-1}>{active.title}</h3>
          {active.blocks.map((block, i) => <section key={i} className={`fkb-section${block.kind === "note" ? " fkb-note" : ""}`} data-kind={block.kind}>
            {block.heading && <div className="fkb-section-heading">
              {block.kind === "step" && <span className="fkb-step" aria-hidden="true">{i + 1}</span>}
              <h4>{block.heading.trim().replace(/[.:。]+$/, "")}</h4>
            </div>}
            {block.text && <p>{block.text}</p>}
          </section>)}
          {active.id === "general" && <section className="fkb-shortcuts" aria-label={t("kb.quickStart")}>
            <h4>{t("kb.quickStart")}</h4>
            <div>{QUICK.map(item => <button type="button" key={item.id} onClick={() => navigate(item.id)}>
              <span className="fkb-icon" data-tone={item.tone}><AppIcon name={item.icon} size={21} /></span>
              <strong>{t(`kb.quick.${item.id}`)}</strong><span>{t(`kb.quick.${item.id}.hint`)}</span><AppIcon name="chevR" size={16} />
            </button>)}</div>
          </section>}
          <footer className="fkb-page-nav">
            {index > 0 ? <button type="button" onClick={() => navigate(docs[index - 1].id)}><AppIcon name="chevL" size={18} /><span><small>{t("kb.previous")}</small><strong>{docs[index - 1].title}</strong></span></button> : <span />}
            {index < docs.length - 1 && <button type="button" onClick={() => navigate(docs[index + 1].id)}><span><small>{t("kb.next")}</small><strong>{docs[index + 1].title}</strong></span><AppIcon name="chevR" size={18} /></button>}
          </footer>
        </div> : <div className="fkb-empty"><span className="fkb-icon" data-tone="green"><AppIcon name="search" size={26} /></span><h3>{t("kb.noResults")}</h3><p>{t("kb.empty")}</p><button type="button" onClick={() => setQ("")}>{t("kb.clear")}</button></div>}
      </article>
    </div>
  </ModalWindow>;
}
