"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSession } from "next-auth/react";
import { buildSubIndex, pendingChannelIds, type AuthorItem, type ChannelItem, type SubIndex } from "@/lib/app-channels";
import { useChannelsChanged } from "@/lib/channels-invalidate";
import { fetchPublicList, readPublicList, type PublicListUrl } from "@/lib/public-list-cache";

/** How long after an answer that came from the service worker's copy the list is read once more (the worker refreshes its copy meanwhile). */
const FROM_COPY_RECHECK_MS = 1500;
const subscribeHydration = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

/**
 * A list read from `url` that stays in step with the server:
 *  * first paint = what is kept in memory, else the service worker's copy (instant) - never an empty state while a copy exists;
 *  * then a silent re-read with cache:"no-store" (network first) replaces it when the data differ, without a flicker (same data = no render);
 *  * the same re-read runs when the channels changed (event), the app is shown again / focused / back online (throttled);
 *  * an answer that still came from the worker's copy is checked once more a moment later;
 *  * answers are applied in the order the requests were MADE (a late older answer never overwrites a newer one).
 */
export function usePublicList<T>(url: PublicListUrl, enabled = true) {
  // Match the server's initial loading markup during hydration, then expose
  // the synchronous browser snapshot without waiting for a network request.
  const hydrated = useSyncExternalStore(subscribeHydration, clientReady, serverReady);
  const [items, setItems] = useState<T[] | null>(() => readPublicList<T>(url));
  const [failed, setFailed] = useState(false);
  const shown = useRef(items !== null);
  shown.current = items !== null;
  const seq = useRef(0);
  const applied = useRef(0);
  const recheck = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(
    async (fresh: boolean, again = true) => {
      const mine = ++seq.current;
      try {
        const { items: j, fromCopy } = await fetchPublicList<T>(url, fresh);
        if (mine < applied.current) return; // an answer to a newer request is already on screen
        if (Array.isArray(j)) {
          applied.current = mine;
          setItems((cur) => (cur && JSON.stringify(cur) === JSON.stringify(j) ? cur : (j as T[])));
          setFailed(false);
          if (again && fromCopy) {
            if (recheck.current) clearTimeout(recheck.current);
            recheck.current = setTimeout(() => void load(true, false), FROM_COPY_RECHECK_MS);
          }
          return;
        }
        setFailed(true);
      } catch {
        setFailed(true);
      }
      setItems((cur) => cur ?? []);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [url],
  );
  // shown (again): with something on screen the read goes to the network at once; without, the worker's copy may answer first
  const reload = useCallback(() => load(shown.current), [load]);
  useEffect(() => {
    if (enabled) void reload();
    return () => {
      if (recheck.current) clearTimeout(recheck.current);
    };
  }, [reload, enabled]);
  useChannelsChanged(() => void load(true), enabled);
  return { items: hydrated ? items : null, loaded: hydrated && items !== null, failed, reload };
}

export function useChannelList(enabled = true) {
  return usePublicList<ChannelItem>("/api/channels", enabled);
}

export function useAuthorList(enabled = true) {
  return usePublicList<AuthorItem>("/api/authors", enabled);
}

const EMPTY: SubIndex = { paidByChannel: new Map(), paidByAuthor: new Map(), paidAuthorIds: new Set(), follows: new Set(), subByChannel: new Map() };

/** The viewer's subscriptions (paid / free) and the payments waiting for an author's confirmation. Empty for a guest. */
export function useMySubs() {
  const { data: session, status } = useSession();
  const uid = session?.user?.id;
  const [index, setIndex] = useState<SubIndex>(EMPTY);
  const [pending, setPending] = useState<Set<string>>(() => new Set());
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    if (!uid) return;
    try {
      const [s, p] = await Promise.all([fetch("/api/subscriptions", { cache: "no-store" }).then((r) => (r.ok ? r.json() : [])), fetch("/api/payments?role=buyer", { cache: "no-store" }).then((r) => (r.ok ? r.json() : []))]);
      setIndex(buildSubIndex(s));
      setPending(pendingChannelIds(p));
    } catch {
      /* the lists stay without statuses */
    }
    setLoaded(true);
  }, [uid]);
  useEffect(() => {
    if (status === "loading") return;
    if (!uid) {
      setIndex(EMPTY);
      setPending(new Set());
      setLoaded(true);
      return;
    }
    void reload();
  }, [uid, status, reload]);
  // a payment / subscription / plan changed, or the app is back: statuses are read again (the network first: «Подписан» must never be a stale copy)
  useChannelsChanged(() => void reload(), !!uid);
  return { myId: uid as string | undefined, loggedIn: !!uid, authLoading: status === "loading", index, setIndex, pending, loaded, reload };
}
