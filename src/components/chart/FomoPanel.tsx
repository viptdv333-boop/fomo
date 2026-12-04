"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { isTerminalSite } from "@/lib/site-mode";
import { isLocale, localizedPath } from "@/lib/i18n/locale-url";
import { toPlainText } from "@/lib/notify-text";
import { useT } from "@/lib/i18n/client";
import { agoLabel } from "@/lib/app-ui";
import { FOMO_COMMUNITY_URL, cleanTicker, type FomoIdeasAnswer } from "@/lib/fomo-ideas";
import FomoLogo from "@/components/brand/FomoLogo";

// Shared asset previews for both terminals. Full ideas live on the main site;
// terminal-only community links open it in a separate tab.

interface SymbolLike { ticker: string; dataTicker: string; source?: string }

/** Requests exist only while the panel is visible. Identity checks prevent a late response flashing another asset's cards. */
export function useFomoIdeas(sym: SymbolLike | null, enabled = true) {
  const { data: session, status } = useSession();
  const ticker = cleanTicker(sym?.dataTicker) ?? cleanTicker(sym?.ticker);
  const alt = cleanTicker(sym?.ticker), source = sym?.source ?? '';
  const key = `${source}|${ticker ?? ''}|${alt ?? ''}|${status}|${session?.user?.id ?? ''}`;
  const [state, setState] = useState<{ key: string; answer: FomoIdeasAnswer | null; page: number; loading: boolean; error: boolean; failedPage: number }>({ key: '', answer: null, page: 0, loading: false, error: false, failedPage: 1 });
  const active = useRef<{ seq: number; abort?: AbortController }>({ seq: 0 });
  const request = useCallback(async (page: number, append: boolean) => {
    active.current.abort?.abort();
    const seq = ++active.current.seq, ctl = new AbortController(); active.current.abort = ctl;
    setState(prev => ({ ...prev, key, answer: append && prev.key === key ? prev.answer : null, loading: true, error: false, failedPage: page }));
    const timer = setTimeout(() => ctl.abort(), 12_000);
    try {
      const qs = new URLSearchParams({ ticker: ticker ?? '', source, page: String(page), refresh: '1' });
      if (alt && alt !== ticker) qs.set('alt', alt);
      const response = await fetch(`/api/fomo-ideas?${qs}`, { signal: ctl.signal, cache: 'no-store' });
      if (!response.ok) throw new Error('Unavailable');
      const data: FomoIdeasAnswer = await response.json();
      if (!data?.ok || !Array.isArray(data.ideas)) throw new Error('Unavailable');
      if (active.current.seq !== seq) return;
      setState(prev => {
        const ideas = append && prev.key === key ? [...new Map([...(prev.answer?.ideas ?? []), ...data.ideas].map(idea => [idea.id, idea])).values()] : data.ideas;
        return { key, answer: { ...data, ideas }, page, loading: false, error: false, failedPage: page };
      });
    } catch {
      if (active.current.seq === seq) setState(prev => ({ ...prev, key, loading: false, error: true, failedPage: page }));
    } finally { clearTimeout(timer); }
  }, [key, ticker, alt, source]);
  useEffect(() => {
    if (enabled && ticker && status !== 'loading') void request(1, false);
    return () => { active.current.seq++; active.current.abort?.abort(); };
  }, [request, enabled, ticker, status]);
  const current = state.key === key && enabled ? state : null;
  return { answer: !ticker ? { ok: true, count: 0, ideas: [], boardUrl: FOMO_COMMUNITY_URL } : current?.answer ?? null, loading: !!ticker && (!!current?.loading || (!current && enabled)), error: !!current?.error,
    retry: () => request(current?.failedPage ?? 1, (current?.failedPage ?? 1) > 1),
    loadMore: () => { if (current?.answer?.hasMore && !current.loading) void request(current.page + 1, true); } };
}

const ext = { target: "_blank", rel: "noopener" } as const;

/** Branded link shown beneath the terminal watchlist and in app layouts. */
export function FomoSpotBanner({ className = "", promotional = false }: { className?: string; promotional?: boolean }) {
  const { t } = useT();
  return (
    <a
      {...ext}
      href={FOMO_COMMUNITY_URL}
      data-fomospot-banner
      aria-label="FOMO Spot"
      className={`tv3-press flex items-center justify-between gap-3 rounded-[14px] border border-[#8f3ca9]/25 bg-gradient-to-r from-[#a747bc] via-[#9252c7] to-[#7452cf] px-3.5 py-3 text-white shadow-sm ${className}`}
    >
      {promotional ? <span className="app-fomo-promo-copy"><FomoLogo product="spot" /><span className="app-fomo-promo-title">{t("termsite.community.short")}</span><span className="app-fomo-promo-sub">{t("termsite.community.sub")}</span></span> : <FomoLogo product="spot" />}
      <svg viewBox="0 0 24 24" className={promotional ? "app-fomo-promo-arrow" : "h-5 w-5 shrink-0"} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 4h6v6M20 4l-9 9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
      </svg>
    </a>
  );
}

/** The promotional «FOMO — сообщество трейдеров» row: the last row of the desktop watchlist (terminal site). Brand wordmark on a white chip + CTA. */
export function FomoPromoRow() {
  const { t } = useT();
  return (
    <a
      {...ext}
      href={FOMO_COMMUNITY_URL}
      data-fomo-promo-row
      title={`${t("termsite.community")} — ${t("termsite.community.sub")}`}
      className="fomo-promo-row tv3-press"
    >
      <span className="fomo-promo-row-brand" aria-hidden="true">
        <FomoLogo product="spot" />
      </span>
      <span className="fomo-promo-row-copy">
        <span className="fomo-promo-row-title">{t("termsite.community.short")}</span>
        <span className="fomo-promo-row-sub">{t("termsite.community.sub")}</span>
      </span>
      <span className="fomo-promo-row-cta">
        {t("termsite.community.cta")}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </span>
    </a>
  );
}

/** The small «FOMO — сообщество трейдеров» card at the bottom of the «Идеи FOMO» tab (hidden in the mac look; the watchlist's promo row is `FomoPromoRow`). */
export function FomoCommunityCard() {
  const { t } = useT();
  return (
    <a
      {...ext}
      href={FOMO_COMMUNITY_URL}
      data-fomo-community
      title={`${t("termsite.community")} — ${t("termsite.community.sub")}`}
      className="tv3-press mt-2 flex items-center gap-2.5 rounded-[14px] bg-[var(--tv3-fill3)] px-3 py-2.5 text-[var(--tv3-text)] hover:bg-[var(--tv3-fill)]"
    >
      <span className="h-8 w-8 shrink-0 rounded-full bg-[var(--tv3-accent-soft)] text-[var(--tv3-accent)] flex items-center justify-center" aria-hidden="true">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 20h5v-2a3 3 0 00-5.4-1.8M17 20H7m10 0v-2c0-.7-.1-1.4-.4-2M7 20H2v-2a3 3 0 015.4-1.8M7 20v-2c0-.7.1-1.4.4-2m0 0a5 5 0 019.2 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      </span>
      <span className="mg-box" aria-hidden="true">
        <svg className="mg" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 11a4 4 0 10-8 0 4 4 0 008 0zM4 21c1-4 4-6 8-6s7 2 8 6" />
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold">{t("termsite.community")}</span>
        <span className="block truncate text-[12px] text-[var(--tv3-muted)]">{t("termsite.community.sub")}</span>
      </span>
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-[var(--tv3-muted)]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />
      </svg>
      <svg className="mg mg-arrow" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M7 17L17 7M8 7h9v9" />
      </svg>
    </a>
  );
}

/** Asset feed, shared by both terminals; the full idea always lives on the main board. */
export function FomoIdeasPanel({ inst, visible }: { inst: SymbolLike; visible: boolean }) {
  const { t, locale } = useT(), { answer, loading, error, retry, loadMore } = useFomoIdeas(inst, visible);
  const terminal = isTerminalSite();
  return <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pb-2.5" data-asset-ideas>
    <div className="mb-3 flex items-start justify-between gap-2 px-1">
      <div className="min-w-0"><h3 className="text-[14px] font-semibold text-[var(--tv3-text)]">{answer?.assetName || inst.ticker}</h3>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--tv3-muted)]">{t('p3.ideas.shared')}</p></div>
      {answer && <span className="shrink-0 rounded-full bg-[var(--tv3-accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--tv3-accent)]">{answer.count}</span>}
    </div>
    {loading && !answer && <p role="status" className="px-3 py-6 text-center text-[13px] text-[var(--tv3-muted)]">{t('p3.ideas.loading')}</p>}
    {answer?.ideas.length === 0 && !error && <p className="rounded-[14px] bg-[var(--tv3-fill3)] p-3.5 text-[13px] leading-relaxed text-[var(--tv3-muted)]">{t('termsite.ideas.empty', { ticker: answer.assetName || inst.ticker })}</p>}
    <ul className="space-y-3">
      {answer?.ideas.map(idea => {
        const path = localizedPath(isLocale(locale) ? locale : 'ru', `/ideas/${idea.id}`), href = terminal ? `https://fomo.spot${path}` : path;
        const cta = <>{t('p3.ideas.details')} <span aria-hidden>↗</span></>;
        return <li key={idea.id}><article className="rounded-[14px] border border-[var(--tv3-hair)] bg-[var(--tv3-card)] p-3 text-[var(--tv3-text)]" data-asset-idea={idea.id}>
          <div className="mb-2 flex items-center gap-2 text-[11px] text-[var(--tv3-muted)]">
            {idea.authorAvatar ? <img src={idea.authorAvatar} alt="" className="h-6 w-6 shrink-0 rounded-full object-cover" /> : <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--tv3-accent-soft)] font-semibold text-[var(--tv3-accent)]">{Array.from(idea.author)[0] || '•'}</span>}
            <span className="min-w-0 truncate">{idea.author}</span>{(idea.editedAt || idea.createdAt) && <time className="ml-auto shrink-0" dateTime={idea.editedAt || idea.createdAt}>{agoLabel(idea.editedAt || idea.createdAt, locale)}</time>}
          </div>
          <h4 className="text-[14px] font-semibold leading-snug break-words">{idea.title}</h4>
          {idea.preview && <p className="mt-2 line-clamp-5 break-words whitespace-pre-line text-[12px] leading-relaxed text-[var(--tv3-text2)]">{toPlainText(idea.preview)}</p>}
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--tv3-muted)]">♥ {idea.likes}{idea.isPaid ? ` · ${t('p3.ideas.paid')}` : ''}</span>
            {terminal ? <a {...ext} href={href} className="tv3-press inline-flex items-center gap-1.5 rounded-lg bg-[var(--tv3-accent)] px-3 py-1.5 text-xs font-semibold text-white">{cta}</a> : <Link prefetch={false} href={href} className="tv3-press inline-flex items-center gap-1.5 rounded-lg bg-[var(--tv3-accent)] px-3 py-1.5 text-xs font-semibold text-white">{cta}</Link>}
          </div>
        </article></li>;
      })}
    </ul>
    {error && <div role="alert" className="mt-3 rounded-xl bg-[var(--tv3-fill3)] p-3 text-xs text-[var(--tv3-muted)]"><p>{t('p3.ideas.error')}</p><button type="button" disabled={loading} onClick={retry} className="mt-2 rounded-lg border border-[var(--tv3-hair)] px-3 py-1.5 font-semibold text-[var(--tv3-accent)]">{t('p3.ideas.retry')}</button></div>}
    {answer?.hasMore && !error && <button type="button" disabled={loading} onClick={loadMore} className="tv3-press mt-3 w-full rounded-xl border border-[var(--tv3-hair)] bg-[var(--tv3-fill3)] px-3 py-2.5 text-xs font-semibold text-[var(--tv3-accent)] disabled:opacity-50">{t(loading ? 'p3.ideas.loading' : 'p3.ideas.more')}</button>}
    {terminal && <FomoCommunityCard />}
  </div>;
}
