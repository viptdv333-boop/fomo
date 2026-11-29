"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, Suspense } from "react";
import { useSession } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import IdeaCardBase from "@/components/ideas/IdeaCard";
import NewBadge, { isRecentlyPublished } from "@/components/shared/NewBadge";
import { useT } from "@/lib/i18n/client";
import DemoGate from "@/components/shared/DemoGate";
import IdeaUnreadMarks, { UnreadChip, ideaUnreadMarks } from "@/components/app/IdeaUnreadMarks";
import { useUnreadIdeaCards } from "@/components/app/useUnreadIdeaCards";
import { unreadOffList } from "@/lib/app-unread";
import { useUnreadByIdea } from "@/components/app/useUnreadByIdea";
import { useChannelsChanged } from "@/lib/channels-invalidate";
import { useAppUi } from "@/components/app/useAppUi";

// the cards do not re-render when the board re-renders for a reason that does not touch them (a tab switch changes the URL: useSearchParams)
const IdeaCard = memo(IdeaCardBase);

const FIRST_CARDS = 12;
const MORE_CARDS = 12;

interface Instrument {
  id: string;
  name: string;
  slug: string;
}

interface Category {
  id: string;
  name: string;
  slug: string;
  instruments: Instrument[];
}

interface IdeaData {
  id: string;
  title: string;
  preview: string;
  isPaid: boolean;
  price: number | null;
  acceptDonations?: boolean;
  createdAt: string;
  moderationStatus?: string;
  author: {
    id: string;
    displayName: string;
    fomoId?: string | null;
    rating: number;
    avatarUrl: string | null;
    donationCard?: string | null;
    sbpQrUrl?: string | null;
  };
  instruments: { id: string; name: string; slug: string }[];
  voteScore: number;
  userVote: number | null;
}

interface AuthorOption {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  ideasCount: number;
}

interface SubscriptionEntry {
  id: string;
  type: "paid" | "free";
  channel: { id: string; name: string; avatarUrl: string | null; slug: string | null } | null;
  author: { id: string; displayName: string; avatarUrl: string | null };
}

export default function FeedPageWrapper() {
  const { data: session } = useSession();
  const { t } = useT();

  // The heading lives outside <Suspense> on purpose: FeedPage calls
  // useSearchParams(), which opts it out of SSR, so anything inside the
  // boundary is invisible to crawlers — they'd only get the fallback.
  return (
    <div>
      <div data-app="feed-head" className="mb-6 flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold dark:text-gray-100 mb-1">
            {t("feed2.bigBoard")}
          </h1>
          <p className="text-base text-gray-500 dark:text-gray-400">
            {t("feed2.tagline")}
          </p>
        </div>
        {session?.user && (
          <Link
            href="/ideas/new"
            className="app-hide inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white font-medium text-sm transition-colors shadow-sm shrink-0"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            {t("feed.publish")}
          </Link>
        )}
      </div>
      {/* a guest browses the board freely for a limited daily demo time (shared with the terminal and the calendar), then sees it blurred under a sign-in card */}
      <DemoGate kind="feed" path="/feed" layout="flow">
        <Suspense fallback={<div className="text-gray-500 py-12 text-center">{t("common.loading")}</div>}>
          <FeedPage />
        </Suspense>
      </DemoGate>
    </div>
  );
}

/** The «ТОП 1..3» card: a link to the idea; an unread one is tinted with a 2px border (app UI only; the red count + the label come from TopIdeaMarks / TopIdeaChip). */
function TopIdeaLink({ idea, children, ...rest }: { idea: { id: string }; children: React.ReactNode } & Omit<React.ComponentProps<typeof Link>, "href">) {
  const appUi = useAppUi();
  const u = useUnreadByIdea(appUi);
  return (
    <Link href={`/ideas/${idea.id}`} data-unread={appUi ? ideaUnreadMarks(u.byIdea[idea.id]).accent : undefined} {...rest}>
      {children}
    </Link>
  );
}
function TopIdeaMarks({ id }: { id: string }) {
  const appUi = useAppUi();
  const u = useUnreadByIdea(appUi);
  return appUi ? <IdeaUnreadMarks entry={u.byIdea[id]} /> : null;
}
function TopIdeaChip({ id }: { id: string }) {
  const appUi = useAppUi();
  const u = useUnreadByIdea(appUi);
  return appUi ? <UnreadChip entry={u.byIdea[id]} className="app-uchip-row" /> : null;
}

function FeedPage() {
  const { data: session } = useSession();
  const searchParams = useSearchParams();
  const { t } = useT();
  const [ideas, setIdeas] = useState<IdeaData[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedInstrument, setSelectedInstrument] = useState<string>(
    searchParams.get("instrumentId") || ""
  );
  const [selectedAssetSlug, setSelectedAssetSlug] = useState<string>(
    searchParams.get("assetSlug") || ""
  );
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [instrumentSearch, setInstrumentSearch] = useState("");
  const [instrumentResults, setInstrumentResults] = useState<{ id: string; name: string; ticker: string | null; slug: string; exchangeRel?: { shortName: string } | null; asset?: { id: string; name: string; slug: string } | null }[]>([]);
  const [selectedInstrumentName, setSelectedInstrumentName] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(true);
  // Silent refresh (the tab comes back, the timer): the list that is on screen stays; fresher posts wait behind a «Новое: N» pill when the reader has
  // scrolled down or is touching the screen, and are applied at once only when the list is at its top (nothing jumps under the finger).
  const [held, setHeld] = useState<IdeaData[] | null>(null);
  const shownRef = useRef<{ key: string; ids: string[]; json: string }>({ key: "", ids: [], json: "" });
  const touching = useRef(false);
  // Only the first cards are on the page; the next ones are added as the reader nears the end of what is there (a board of 50 cards costs ~50 sets of
  // hooks and effects every time the tab is shown). Everything below the fold is a sentinel away.
  const [shownCount, setShownCount] = useState(FIRST_CARDS);
  const sentinel = useRef<HTMLDivElement | null>(null);

  const [sortBy, setSortBy] = useState("date");
  const [sortOrder, setSortOrder] = useState("desc");
  const [paidFilter, setPaidFilter] = useState<"all" | "free" | "paid">("all");
  const [showArchived, setShowArchived] = useState(false);
  const [authorFilter, setAuthorFilter] = useState("");
  const [authorSearch, setAuthorSearch] = useState("");
  const [authorOptions, setAuthorOptions] = useState<AuthorOption[]>([]);
  const [showAuthorDropdown, setShowAuthorDropdown] = useState(false);
  const [authorDisplayName, setAuthorDisplayName] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "cards">("list");

  // "Моя доска" — posts from authors you follow or subscribe to, with the
  // channels you're subscribed to pinned above as their own entities (not
  // merged post-by-post into the list) so you can jump straight into one.
  const [board, setBoard] = useState<"all" | "mine">("all");
  const [mySubs, setMySubs] = useState<SubscriptionEntry[]>([]);
  const [mySubsLoaded, setMySubsLoaded] = useState(false);
  const [mutedIds, setMutedIds] = useState<Set<string>>(new Set());
  const [showMuteSettings, setShowMuteSettings] = useState(false);

  const channels = useMemo(() => {
    const map = new Map<string, { id: string; name: string; avatarUrl: string | null; slug: string | null }>();
    for (const s of mySubs) if (s.channel) map.set(s.channel.id, s.channel);
    return [...map.values()];
  }, [mySubs]);

  const uniqueAuthors = useMemo(() => {
    const map = new Map<string, SubscriptionEntry["author"]>();
    for (const s of mySubs) if (!map.has(s.author.id)) map.set(s.author.id, s.author);
    return [...map.values()];
  }, [mySubs]);

  const activeAuthorIds = useMemo(
    () => uniqueAuthors.map((a) => a.id).filter((id) => !mutedIds.has(id)),
    [uniqueAuthors, mutedIds]
  );
  const activeAuthorIdsKey = activeAuthorIds.join(",");

  useEffect(() => {
    if (board !== "mine" || !session?.user) return;
    Promise.all([
      fetch("/api/subscriptions").then((r) => (r.ok ? r.json() : [])),
      fetch("/api/feed/mutes").then((r) => (r.ok ? r.json() : { authorIds: [] })),
    ]).then(([subs, mutes]) => {
      setMySubs(Array.isArray(subs) ? subs : []);
      setMutedIds(new Set(mutes.authorIds || []));
      setMySubsLoaded(true);
    });
  }, [board, session?.user?.id]);

  async function toggleMute(authorId: string, muted: boolean) {
    setMutedIds((prev) => {
      const next = new Set(prev);
      if (muted) next.add(authorId);
      else next.delete(authorId);
      return next;
    });
    setPage(1);
    await fetch("/api/feed/mutes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ authorId, muted }),
    }).catch(() => {});
  }

  useEffect(() => {
    fetch("/api/categories?withInstruments=true")
      .then((r) => r.json())
      .then(setCategories);
  }, []);

  useEffect(() => {
    loadIdeas();
  }, [selectedInstrument, selectedAssetSlug, page, sortBy, sortOrder, authorFilter, paidFilter, showArchived, board, mySubsLoaded, activeAuthorIdsKey]);

  useEffect(() => {
    fetch("/api/ideas/authors")
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data)) setAuthorOptions(data);
      })
      .catch(() => {});
  }, []);

  async function loadIdeas() {
    if (board === "mine") {
      if (!session?.user) { setIdeas([]); setHasMore(false); setLoading(false); return; }
      if (!mySubsLoaded) return; // still fetching subscriptions — wait rather than firing an unscoped request
      if (activeAuthorIds.length === 0) { setIdeas([]); setHasMore(false); setLoading(false); return; }
    }

    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("limit", "50");
    if (selectedAssetSlug) params.set("assetSlug", selectedAssetSlug);
    else if (selectedInstrument) params.set("instrumentId", selectedInstrument);
    if (sortBy !== "date") params.set("sortBy", sortBy);
    if (sortOrder !== "desc") params.set("sortOrder", sortOrder);
    if (board === "mine") {
      params.set("authorId", activeAuthorIdsKey);
      params.set("excludeChannelPosts", "1");
    } else if (authorFilter) {
      params.set("authorId", authorFilter);
    }
    if (paidFilter === "free") params.set("isPaid", "false");
    if (paidFilter === "paid") params.set("isPaid", "true");
    if (showArchived) params.set("status", "archived");

    const key = params.toString();
    // the same query as the list on screen: refresh in place, no skeleton
    let silent = shownRef.current.key === key && shownRef.current.ids.length > 0;
    // instant first paint from the previous visit's list (stale-while-revalidate), fresh data loads in background
    if (!silent) {
      try {
        const raw = localStorage.getItem("fomo-feed-cache:" + key);
        if (raw) {
          const c = JSON.parse(raw) as { at: number; list: IdeaData[] };
          if (Array.isArray(c.list) && c.list.length && Date.now() - c.at < 30 * 60 * 1000) {
            shownRef.current = { key, ids: c.list.map((i) => i.id), json: JSON.stringify(c.list) };
            setIdeas(c.list);
            setHasMore(c.list.length >= 50);
            setLoading(false);
            silent = true;
          }
        }
      } catch {}
    }
    if (!silent) {
      setLoading(true);
      setShownCount(FIRST_CARDS);
    }
    let list: IdeaData[];
    try {
      const res = await fetch(`/api/ideas?${params}`, { cache: "no-store" });
      const data = await res.json();
      list = data.data || data.ideas || (Array.isArray(data) ? data : []);
    } catch (e) {
      if (silent) return; // offline / a hiccup: the list on screen is still the best there is
      throw e;
    }
    const json = JSON.stringify(list);
    if (page === 1 && json.length < 1_500_000) {
      try { localStorage.setItem("fomo-feed-cache:" + key, JSON.stringify({ at: Date.now(), list })); } catch {}
    }
    if (silent && json === shownRef.current.json) {
      setHeld(null); // nothing changed: the cards on screen stay exactly as they are (no re-render of 50 cards)
      setLoading(false);
      return;
    }
    const main = document.querySelector("main");
    const atTop = (main?.scrollTop ?? 0) < 80 && !touching.current;
    const fresh = list.some((i) => !shownRef.current.ids.includes(i.id));
    if (silent && fresh && !atTop) {
      setHeld(list);
    } else {
      shownRef.current = { key, ids: list.map((i) => i.id), json };
      setHeld(null);
      setIdeas(list);
    }
    setHasMore(list.length >= 50);
    setLoading(false);
  }
  const loadRef = useRef(loadIdeas);
  loadRef.current = loadIdeas;
  const reloadIdeas = useCallback(() => void loadRef.current(), []);
  useChannelsChanged(reloadIdeas);
  const applyHeld = useCallback(() => {
    setHeld((h) => {
      if (h) {
        shownRef.current = { key: shownRef.current.key, ids: h.map((i) => i.id), json: JSON.stringify(h) };
        setIdeas(h);
      }
      return null;
    });
  }, []);

  // App UI: an idea with a new comment / reply / like that the first screen of the list does not show (an old post, another page) goes on top as a highlighted
  // card, so everything the dock badge of «Доска» counts is found among the highlighted cards. Only on the plain board (no filter / sort / page): there the
  // list is "everything", elsewhere a foreign card on top would be a surprise. At most 5; the idea comes from the loaded list or from the idea endpoint.
  const appUi = useAppUi();
  const unreadMap = useUnreadByIdea(appUi);
  const plainBoard = board === "all" && page === 1 && !selectedInstrument && !selectedAssetSlug && !authorFilter && paidFilter === "all" && !showArchived && sortBy === "date" && sortOrder === "desc";
  const offIds = useMemo(
    () => (appUi && plainBoard && !loading ? unreadOffList(unreadMap.board.ideas, ideas.slice(0, FIRST_CARDS).map((i) => i.id), 5) : []),
    [appUi, plainBoard, loading, unreadMap.board.ideas, ideas],
  );
  const fetchedIdeas = useUnreadIdeaCards(useMemo(() => offIds.filter((id) => !ideas.some((i) => i.id === id)), [offIds, ideas]));
  const topUnread = useMemo(() => offIds.map((id) => ideas.find((i) => i.id === id) ?? (fetchedIdeas[id] as IdeaData | undefined)).filter((i): i is IdeaData => !!i), [offIds, ideas, fetchedIdeas]);
  const restIdeas = useMemo(() => (offIds.length ? ideas.filter((i) => !offIds.includes(i.id)) : ideas), [offIds, ideas]);
  const shownIdeas = useMemo(() => [...topUnread, ...restIdeas.slice(0, shownCount)], [topUnread, restIdeas, shownCount]);

  // more cards when the reader gets near the end of the ones that are there
  const total = restIdeas.length;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || total <= shownCount || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setShownCount((n) => n + MORE_CARDS);
      },
      { root: document.querySelector("main"), rootMargin: "0px 0px 900px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [total, shownCount]);

  // the list is looked at: keep it fresh in the background; the held posts go in when the reader is back at the top
  useEffect(() => {
    const iv = setInterval(() => {
      if (!document.hidden) void loadRef.current();
    }, 60_000);
    const main = document.querySelector("main");
    const onScroll = () => {
      if (main && main.scrollTop < 80 && !touching.current) applyHeld();
    };
    const down = () => (touching.current = true);
    const up = () => {
      touching.current = false;
      onScroll();
    };
    main?.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("touchstart", down, { passive: true });
    document.addEventListener("touchend", up, { passive: true });
    document.addEventListener("touchcancel", up, { passive: true });
    return () => {
      clearInterval(iv);
      main?.removeEventListener("scroll", onScroll);
      document.removeEventListener("touchstart", down);
      document.removeEventListener("touchend", up);
      document.removeEventListener("touchcancel", up);
    };
  }, [applyHeld]);

  const pillClass = (active: boolean) =>
    `px-3.5 py-1.5 rounded-full text-sm font-medium transition-all ${
      active
        ? "bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900"
        : "text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800"
    }`;

  return (
    <div>
      {/* Board tabs */}
      <div className="app-board-row flex items-center gap-2 mb-4">
        {/* app UI only: the design puts "+ Разместить" in the same row as ОБЩАЯ / МОЯ (the header link above is hidden there) */}
        {session?.user && (
          <Link href="/ideas/new" className="app-only app-publish">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /><path d="M12 5v14" /></svg>
            {t("feed.publish")}
          </Link>
        )}
        <button
          data-on={board === "all" ? "1" : undefined}
          onClick={() => { setBoard("all"); setPage(1); }}
          className={`app-board-btn px-4 py-1.5 rounded-lg text-sm font-medium transition ${
            board === "all"
              ? "bg-green-600 text-white"
              : "bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800"
          }`}
        >
          {t("feed2.boardAll")}
        </button>
        <button
          data-on={board === "mine" ? "1" : undefined}
          onClick={() => { setBoard("mine"); setPage(1); }}
          className={`app-board-btn px-4 py-1.5 rounded-lg text-sm font-medium transition ${
            board === "mine"
              ? "bg-green-600 text-white"
              : "bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800"
          }`}
        >
          {t("feed2.boardMine")}
        </button>
        {board === "mine" && session?.user && (
          <button
            onClick={() => setShowMuteSettings(true)}
            className="app-mute ml-auto text-sm text-gray-500 dark:text-gray-400 hover:text-green-600 dark:hover:text-green-400 flex items-center gap-1"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            {t("feed2.customize")}
          </button>
        )}
      </div>

      {board === "mine" && !session?.user ? (
        <div className="text-center py-16 bg-white dark:bg-gray-900 rounded-xl shadow">
          <p className="text-gray-500 dark:text-gray-400 mb-3">{t("feed2.loginToSeeMine")}</p>
          <Link href="/login" className="text-green-600 hover:text-green-700 font-medium text-sm">{t("nav.login")}</Link>
        </div>
      ) : (
      <>
      {board === "mine" && (
        channels.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 mb-4">
            {channels.map((c) => (
              <Link
                key={c.id}
                href={`/channels/${c.slug || c.id}`}
                className="flex items-center gap-2 shrink-0 px-3 py-2 bg-white dark:bg-gray-900 border dark:border-gray-800 rounded-xl shadow-sm hover:shadow-md transition"
              >
                <div className="w-7 h-7 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center text-green-600 dark:text-green-300 text-xs font-bold overflow-hidden shrink-0">
                  {c.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.avatarUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    c.name[0]
                  )}
                </div>
                <span className="text-sm font-medium text-gray-800 dark:text-gray-200 whitespace-nowrap">{c.name}</span>
              </Link>
            ))}
          </div>
        )
      )}

      {/* Filter bar — no border, no background */}
      <div className="app-filter-row flex items-center gap-2 flex-wrap mb-6">
        {/* Paid filters */}
        <div className="app-chips contents">
        <button
          data-on={paidFilter === "paid" ? "1" : undefined}
          onClick={() => { setPaidFilter(paidFilter === "paid" ? "all" : "paid"); setPage(1); }}
          className={pillClass(paidFilter === "paid")}
        >
          {t("feed.paid")}
        </button>
        <button
          data-on={paidFilter === "free" ? "1" : undefined}
          onClick={() => { setPaidFilter(paidFilter === "free" ? "all" : "free"); setPage(1); }}
          className={pillClass(paidFilter === "free")}
        >
          {t("feed.free")}
        </button>
        <button
          data-on={showArchived ? "1" : undefined}
          onClick={() => { setShowArchived((v) => !v); setPage(1); }}
          className={pillClass(showArchived)}
        >
          {t("feed.archived")}
        </button>
        </div>
        {/* app UI only: line break between the chip row and the sort row */}
        <span className="app-break app-only" aria-hidden="true" />
        <div className="app-sort contents">
        <button
          data-on={sortBy === "date" && sortOrder === "desc" ? "1" : undefined}
          onClick={() => { setSortBy("date"); setSortOrder("desc"); setPage(1); }}
          className={pillClass(sortBy === "date" && sortOrder === "desc")}
        >
          {t("feed.new")}
        </button>
        <button
          data-on={sortBy === "date" && sortOrder === "asc" ? "1" : undefined}
          onClick={() => { setSortBy("date"); setSortOrder("asc"); setPage(1); }}
          className={pillClass(sortBy === "date" && sortOrder === "asc")}
        >
          {t("feed.old")}
        </button>
        <button
          data-on={sortBy === "rating" ? "1" : undefined}
          onClick={() => { setSortBy(sortBy === "rating" ? "date" : "rating"); setSortOrder("desc"); setPage(1); }}
          className={pillClass(sortBy === "rating")}
        >
          {t("feed.rating")}
        </button>
        </div>

        {/* Instrument search autocomplete */}
        <div className="app-inst relative">
          <button
            data-on={selectedInstrument || selectedAssetSlug ? "1" : undefined}
            onClick={() => setExpandedCategory(expandedCategory === "__root" ? null : "__root")}
            className={`${pillClass(!!selectedInstrument || !!selectedAssetSlug)} inline-flex items-center gap-1`}
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M3 3v18h18" /><path d="M7 16l4-4 3 3 4-5" />
            </svg>
            <span className="app-inst-label contents">{(selectedInstrument || selectedAssetSlug) ? selectedInstrumentName || t("channels.instrument") : t("feed.instruments")}</span>
            {(selectedInstrument || selectedAssetSlug) && <span className="app-only">1</span>}
            <svg className="app-inst-chev w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M19 9l-7 7-7-7" /></svg>
          </button>
          {expandedCategory === "__root" && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => { setExpandedCategory(null); setInstrumentSearch(""); setInstrumentResults([]); }} />
              <div className="absolute top-full left-0 mt-1 bg-white dark:bg-gray-900 border dark:border-gray-700 rounded-xl shadow-lg z-50 w-72">
                <div className="p-2 border-b dark:border-gray-700">
                  <input
                    type="text"
                    placeholder={t("common.search")}
                    value={instrumentSearch}
                    onChange={async (e) => {
                      const q = e.target.value;
                      setInstrumentSearch(q);
                      if (q.length >= 2) {
                        const res = await fetch(`/api/instruments?search=${encodeURIComponent(q)}`);
                        if (res.ok) setInstrumentResults(await res.json());
                      } else setInstrumentResults([]);
                    }}
                    className="w-full px-2.5 py-1.5 border dark:border-gray-600 rounded-lg text-xs focus:ring-1 focus:ring-green-500 dark:bg-gray-800 dark:text-gray-100 dark:placeholder-gray-500"
                    autoFocus
                  />
                </div>
                <div className="max-h-60 overflow-y-auto">
                  <button
                    onClick={() => { setSelectedInstrument(""); setSelectedAssetSlug(""); setSelectedInstrumentName(""); setExpandedCategory(null); setInstrumentSearch(""); setInstrumentResults([]); setPage(1); }}
                    className={`block w-full text-left px-3 py-2 text-xs border-b dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 ${
                      !selectedInstrument && !selectedAssetSlug ? "text-green-600 dark:text-green-400 font-medium" : "text-gray-700 dark:text-gray-300"
                    }`}
                  >
                    {t("feed.allInstruments")}
                  </button>
                  {instrumentSearch.length >= 2 ? (
                    (() => {
                      // Group by asset.slug (or name if no asset) so different
                      // exchanges of the same asset collapse to one row.
                      const groups = new Map<string, typeof instrumentResults[number]>();
                      for (const inst of instrumentResults) {
                        const key = inst.asset?.slug ?? `name:${inst.name}`;
                        if (!groups.has(key)) groups.set(key, inst);
                      }
                      const list = Array.from(groups.values());
                      return list.length === 0 ? (
                        <div className="px-3 py-4 text-xs text-gray-400 text-center">{t("feed2.nothingFound")}</div>
                      ) : (
                        list.map((inst) => {
                          const isAsset = !!inst.asset;
                          const selected = isAsset
                            ? selectedAssetSlug === inst.asset!.slug
                            : selectedInstrument === inst.id;
                          return (
                            <button
                              key={inst.asset?.slug ?? inst.id}
                              onClick={() => {
                                if (isAsset) {
                                  setSelectedAssetSlug(inst.asset!.slug);
                                  setSelectedInstrument("");
                                } else {
                                  setSelectedInstrument(inst.id);
                                  setSelectedAssetSlug("");
                                }
                                setSelectedInstrumentName(inst.name);
                                setExpandedCategory(null);
                                setInstrumentSearch("");
                                setInstrumentResults([]);
                                setPage(1);
                              }}
                              className={`w-full text-left px-3 py-2 text-xs hover:bg-gray-50 dark:hover:bg-gray-800 flex items-center gap-2 ${
                                selected ? "text-green-600 font-medium bg-green-50 dark:bg-green-900/30" : "text-gray-700 dark:text-gray-300"
                              }`}
                            >
                              <span className="truncate flex-1">{inst.name}</span>
                            </button>
                          );
                        })
                      );
                    })()
                  ) : (
                    /* Show categories when no search */
                    categories.map((cat) => {
                      // Dedup by asset.slug (fallback: name) so each asset
                      // appears once per category.
                      const seen = new Set<string>();
                      const uniq = cat.instruments.filter((inst: any) => {
                        const key = inst.asset?.slug ?? `name:${inst.name}`;
                        if (seen.has(key)) return false;
                        seen.add(key);
                        return true;
                      });
                      return (
                        <div key={cat.id}>
                          <div className="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wide bg-gray-50 dark:bg-gray-800/50">{(() => { const k = `cat.${cat.slug}`; const v = t(k); return v === k ? cat.name : v; })()}</div>
                          {uniq.slice(0, 5).map((inst: any) => {
                            const isAsset = !!inst.asset;
                            const selected = isAsset
                              ? selectedAssetSlug === inst.asset.slug
                              : selectedInstrument === inst.id;
                            return (
                              <button
                                key={inst.asset?.slug ?? inst.id}
                                onClick={() => {
                                  if (isAsset) {
                                    setSelectedAssetSlug(inst.asset.slug);
                                    setSelectedInstrument("");
                                  } else {
                                    setSelectedInstrument(inst.id);
                                    setSelectedAssetSlug("");
                                  }
                                  setSelectedInstrumentName(inst.name);
                                  setExpandedCategory(null);
                                  setPage(1);
                                }}
                                className={`w-full text-left px-4 py-1.5 text-xs hover:bg-gray-50 dark:hover:bg-gray-800 ${
                                  selected ? "text-green-600 font-medium" : "text-gray-700 dark:text-gray-300"
                                }`}
                              >
                                {inst.name}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Author filter removed */}

        {/* Reset */}
        {(selectedInstrument || selectedAssetSlug || authorFilter) && (
          <button
            onClick={() => { setSelectedInstrument(""); setSelectedAssetSlug(""); setAuthorFilter(""); setAuthorDisplayName(""); setPage(1); }}
            className="app-reset text-xs text-gray-400 hover:text-red-500 transition ml-1"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        )}

        {/* View mode — right side */}
        <div className="app-views ml-auto flex items-center gap-0.5 shrink-0">
          <button data-on={viewMode === "list" ? "1" : undefined} onClick={() => setViewMode("list")} className={`p-1.5 rounded transition ${viewMode === "list" ? "text-gray-900 dark:text-gray-100" : "text-gray-300 dark:text-gray-600 hover:text-gray-500"}`} title={t("feed2.viewList")}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/></svg>
          </button>
          <button data-on={viewMode === "cards" ? "1" : undefined} onClick={() => setViewMode("cards")} className={`p-1.5 rounded transition ${viewMode === "cards" ? "text-gray-900 dark:text-gray-100" : "text-gray-300 dark:text-gray-600 hover:text-gray-500"}`} title={t("feed2.viewCards")}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
          </button>
        </div>
      </div>

      {/* Top 3 ideas — skeleton reserves the same space while loading so this
          block doesn't pop in and shift everything below it (CLS). Skipped
          on "Моя доска": with a small personal list it just duplicates the
          feed right below it. */}
      {board === "mine" ? null : loading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="rounded-xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 p-4 animate-pulse">
              <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-3/4 mb-2" />
              <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-full mb-1" />
              <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-1/2" />
            </div>
          ))}
        </div>
      ) : ideas.length >= 3 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6">
          {[...ideas].sort((a, b) => b.voteScore - a.voteScore).slice(0, 3).map((idea, i) => {
            const labels = [t("top.1"), t("top.2"), t("top.3")];
            const labelColors = ["text-green-600 bg-green-50 dark:bg-green-900/20", "text-green-600 bg-green-50 dark:bg-green-900/20", "text-green-600 bg-green-50 dark:bg-green-900/20"];
            return (
              <TopIdeaLink key={idea.id} idea={idea}
                data-app-card="top" className="rounded-xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 p-4 transition hover:shadow-md select-none"
                onCopy={(e) => e.preventDefault()}
                onContextMenu={(e) => e.preventDefault()}
              >
                <div className="flex items-center gap-2 mb-2">
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${labelColors[i]}`}>{labels[i]}</span>
                  <span className="font-semibold text-sm text-gray-900 dark:text-gray-100 truncate flex-1">{idea.title}</span>
                  <TopIdeaMarks id={idea.id} />
                  {isRecentlyPublished(idea.createdAt) && <NewBadge className="shrink-0" />}
                </div>
                <TopIdeaChip id={idea.id} />
                <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2 mb-2">{idea.preview}</p>
                <div className="flex items-center justify-between text-xs text-gray-400">
                  <span>{idea.author.displayName}</span>
                  <span>❤️ {idea.voteScore}</span>
                </div>
              </TopIdeaLink>
            );
          })}
        </div>
      )}

      {held && (
        <button
          type="button"
          onClick={() => {
            applyHeld();
            document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" });
          }}
          className="sticky top-2 z-20 mx-auto mb-3 block rounded-full bg-green-600 px-4 py-1.5 text-sm font-medium text-white shadow-lg"
        >
          {t("tabhost.newPosts", { n: held.filter((i) => !shownRef.current.ids.includes(i.id)).length })}
        </button>
      )}

      {/* Ideas */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="bg-white dark:bg-gray-900 rounded-xl shadow p-5 animate-pulse">
              <div className="flex gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-gray-700" />
                <div className="flex-1">
                  <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-32 mb-2" />
                  <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-20" />
                </div>
              </div>
              <div className="h-5 bg-gray-200 dark:bg-gray-700 rounded w-3/4 mb-2" />
              <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-full" />
            </div>
          ))}
        </div>
      ) : ideas.length === 0 ? (
        <div className="text-center py-16">
          <svg className="w-16 h-16 mx-auto mb-4 text-gray-300 dark:text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1}>
            <path d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          {board === "mine" && uniqueAuthors.length === 0 && channels.length === 0 ? (
            <>
              <p className="text-gray-500 dark:text-gray-400 mb-3">{t("feed2.noSubsYet")}</p>
              <div className="flex items-center justify-center gap-3 text-sm">
                <Link href="/authors" className="text-green-600 hover:text-green-700 font-medium">{t("subs.findAuthors")}</Link>
                <Link href="/channels" className="text-green-600 hover:text-green-700 font-medium">{t("feed2.browseChannels")}</Link>
              </div>
            </>
          ) : board === "mine" ? (
            <p className="text-gray-500 dark:text-gray-400">{t("feed2.noNewPosts")}</p>
          ) : (
            <p className="text-gray-500 dark:text-gray-400">{t("feed2.noIdeas")}</p>
          )}
        </div>
      ) : viewMode === "cards" ? (
        <div data-app-grid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {shownIdeas.map((idea) => (
            <IdeaCard key={idea.id} idea={idea} onVote={reloadIdeas} compact={!appUi} />
          ))}
        </div>
      ) : (
        <div data-app-card="list" className="bg-white dark:bg-gray-900 rounded-xl shadow">
          {shownIdeas.map((idea) => (
            <IdeaCard key={idea.id} idea={idea} onVote={reloadIdeas} minimal />
          ))}
        </div>
      )}

      {restIdeas.length > shownCount && <div ref={sentinel} aria-hidden="true" style={{ height: 1 }} />}

      {/* Pagination */}
      {!loading && ideas.length > 0 && (
        <div className="flex justify-center items-center gap-3 mt-8">
          <button
            onClick={() => setPage(Math.max(1, page - 1))}
            disabled={page === 1}
            className="px-4 py-2 rounded-lg border dark:border-gray-700 disabled:opacity-30 hover:bg-gray-50 dark:hover:bg-gray-800 dark:text-gray-100 transition text-sm"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M15 19l-7-7 7-7" /></svg>
          </button>
          <span className="px-3 py-2 text-sm text-gray-500 dark:text-gray-400 font-medium">
            {page}
          </span>
          <button
            onClick={() => setPage(page + 1)}
            disabled={!hasMore}
            className="px-4 py-2 rounded-lg border dark:border-gray-700 disabled:opacity-30 hover:bg-gray-50 dark:hover:bg-gray-800 dark:text-gray-100 transition text-sm"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path d="M9 5l7 7-7 7" /></svg>
          </button>
        </div>
      )}
      </>
      )}

      {/* Mute settings — "Моя доска" customization: hide one followed/
          subscribed author's posts from this personal feed without
          unfollowing them. */}
      {showMuteSettings && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setShowMuteSettings(false)}>
          <div
            className="bg-white dark:bg-gray-900 rounded-xl shadow-xl w-full max-w-md max-h-[80vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b dark:border-gray-800 flex items-center justify-between shrink-0">
              <h3 className="font-semibold text-gray-900 dark:text-gray-100">{t("feed2.customizeMyBoard")}</h3>
              <button onClick={() => setShowMuteSettings(false)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">✕</button>
            </div>
            <p className="px-4 pt-3 text-xs text-gray-400">
              {t("feed2.muteHint")}
            </p>
            <div className="overflow-y-auto p-2">
              {uniqueAuthors.length === 0 ? (
                <div className="text-sm text-gray-400 text-center py-8">{t("feed2.noSubsYetShort")}</div>
              ) : (
                uniqueAuthors.map((a) => {
                  const muted = mutedIds.has(a.id);
                  return (
                    <div key={a.id} className="flex items-center gap-3 p-2 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition">
                      <div className="w-8 h-8 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center text-green-600 dark:text-green-300 text-xs font-bold overflow-hidden shrink-0">
                        {a.avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={a.avatarUrl} alt="" className="w-full h-full object-cover" />
                        ) : (
                          a.displayName[0]
                        )}
                      </div>
                      <span className="flex-1 min-w-0 truncate text-sm text-gray-800 dark:text-gray-200">{a.displayName}</span>
                      <button
                        onClick={() => toggleMute(a.id, !muted)}
                        className={`shrink-0 text-xs px-2.5 py-1 rounded-lg border transition ${
                          muted
                            ? "border-gray-300 dark:border-gray-600 text-gray-400"
                            : "border-green-500 text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20"
                        }`}
                      >
                        {muted ? t("feed2.muted") : t("feed2.shown")}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
