"use client";

import { useMemo, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { isTerminalSite } from "@/lib/site-mode";
import { knowledgeDocuments } from "@/lib/knowledge-base";
import AppIcon from "@/components/app/AppIcon";
import ModalWindow from "./ModalWindow";

const normalize=(s:string)=>s.normalize("NFKC").toLocaleLowerCase().replaceAll("ё","е").replace(/[‐‑–—]/g,"-");
export default function KnowledgeBaseDialog({ onClose }: { onClose: () => void }) {
  const { t,locale } = useT();
  const [q,setQ] = useState("");
  const [selected,setSelected] = useState("general");
  const docs = useMemo(()=>knowledgeDocuments(locale,isTerminalSite()),[locale]);
  const words=normalize(q).trim().split(/\s+/).filter(Boolean);
  const results=docs.filter(doc=>{const text=normalize(`${doc.title} ${doc.blocks.map(b=>`${b.heading??""} ${b.text}`).join(" ")}`);return words.every(word=>text.includes(word));});
  const active=results.find(doc=>doc.id===selected)??results[0];
  return <ModalWindow label={t("kb.title")} kind="knowledge" onClose={onClose} width={1160} height={760}>
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-[var(--tv3-hair)] px-4">
      <span className="text-[#5b8fc0]"><AppIcon name="help" size={24}/></span><h2 className="flex-1 text-lg font-bold">{t("kb.title")}</h2>
      <button type="button" onClick={onClose} aria-label={t("shell.close")} className="tv3-press flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[var(--tv3-fill)]"><AppIcon name="x" size={20}/></button>
    </header>
    <div className="shrink-0 border-b border-[var(--tv3-hair)] px-4 py-3">
      <label className="flex h-10 items-center gap-2 rounded-xl bg-[var(--tv3-fill)] px-3 focus-within:ring-2 focus-within:ring-[var(--tv3-accent)]">
        <AppIcon name="search" size={18}/><input value={q} onChange={e=>setQ(e.target.value)} aria-label={t("kb.search")} placeholder={t("kb.search")} className="min-w-0 flex-1 bg-transparent text-sm outline-none"/>
        {q && <button type="button" onClick={()=>setQ("")} aria-label={t("kb.clear")}><AppIcon name="x" size={16}/></button>}
      </label>
      <div className="mt-1.5 text-xs text-[var(--tv3-muted)]" aria-live="polite">{t("kb.found",{n:results.length})}</div>
    </div>
    <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
      <nav aria-label={t("kb.sections")} className="max-h-[30%] w-full shrink-0 overflow-y-auto border-b border-[var(--tv3-hair)] p-2 sm:max-h-none sm:w-[260px] sm:border-b-0 sm:border-r">
        {results.map(doc=><button key={doc.id} type="button" aria-pressed={active?.id===doc.id} onClick={()=>setSelected(doc.id)} className={`mb-1 block w-full rounded-lg px-3 py-2 text-left text-[13px] ${doc.parent?"pl-6":"font-semibold"} ${active?.id===doc.id?"bg-[var(--tv3-accent-soft)] text-[var(--tv3-accent)]":"hover:bg-[var(--tv3-fill)]"}`}>{doc.title}</button>)}
      </nav>
      <article key={active?.id} className="min-h-0 min-w-0 flex-1 overflow-y-auto px-5 py-5" aria-label={active?.title??t("kb.empty")}>
        {active?<><h3 className="mb-4 text-xl font-bold">{active.title}</h3>{active.blocks.map((block,i)=><section key={i} className="mb-4">{block.heading&&<h4 className="mb-1 text-[14px] font-semibold">{block.heading}</h4>}{block.text&&<p className="text-[14px] leading-relaxed text-[var(--tv3-text2)]">{block.text}</p>}</section>)}</>:<p className="text-sm text-[var(--tv3-muted)]">{t("kb.empty")}</p>}
      </article>
    </div>
  </ModalWindow>;
}
