import type { TerminalInstrument } from "@/lib/terminal-data";
import { cleanWatchItems, watchItemKey } from "./watchlist-items";
import { notifyWatchlistChanged } from "./watchlist-pins";

export const MAIN_WATCHLIST_KEY = "fomo-terminal-watchlist-v1";
const SYNCED = "fomo-terminal-watchlist-synced";
const META = "fomo-terminal-watchlist-edit-v1";
interface Edit { rev: number; dirty: boolean; uid?: string }
const get = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const set = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch {} };
function edit(): Edit {
  try {
    const e = JSON.parse(get(META) || "{}");
    return { rev: typeof e.rev === "number" ? e.rev : 0, dirty: e.dirty === true, uid: typeof e.uid === "string" ? e.uid : undefined };
  } catch { return { rev: 0, dirty: false }; }
}
export function readMainWatchlist(): TerminalInstrument[] {
  try { return cleanWatchItems(JSON.parse(get(MAIN_WATCHLIST_KEY) || "[]")); } catch { return []; }
}

// Shared by every hook instance on the page: one pending write, not one timer per chart/sidebar.
let mode: "unknown" | "guest" | "user" = "unknown";
let timer: ReturnType<typeof setTimeout> | undefined;
let sending: Promise<void> | null = null;
let pulling: Promise<void> | null = null;
let retry = 0;
let hooks = false;
export const watchlistSyncTiming = { debounce: 400, retry: 1000 };

function schedule(delay = watchlistSyncTiming.debounce) {
  clearTimeout(timer);
  if (mode !== "user" || !edit().dirty) return;
  timer = setTimeout(() => { timer = undefined; void push(); }, delay);
}

function push(): Promise<void> {
  if (sending) return sending;
  const before = edit();
  if (mode !== "user" || !before.dirty) return Promise.resolve();
  const items = readMainWatchlist().map(({ source, ticker, dataTicker, name }) => ({ source, ticker, dataTicker, name }));
  sending = (async () => {
    try {
      const r = await fetch("/api/terminal/watchlist", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }), keepalive: true });
      if (r.status === 401) { mode = "guest"; return; }
      if (!r.ok) throw new Error("Watchlist save refused");
      if (edit().rev === before.rev && edit().uid === before.uid) set(META, JSON.stringify({ ...before, dirty: false }));
      retry = 0;
    } catch { retry++; }
    finally {
      sending = null;
      if (edit().dirty) schedule(retry ? Math.min(30_000, watchlistSyncTiming.retry * 2 ** Math.min(retry - 1, 5)) : 0);
    }
  })();
  return sending;
}

function installHooks() {
  if (hooks || typeof window === "undefined") return;
  hooks = true;
  window.addEventListener("pagehide", () => { clearTimeout(timer); void push(); });
  window.addEventListener("online", () => { void refreshMainWatchlist(); });
}

export function editMainWatchlist(items: TerminalInstrument[]): void {
  installHooks();
  const previous = edit();
  set(MAIN_WATCHLIST_KEY, JSON.stringify(items));
  set(META, JSON.stringify({ ...previous, rev: Math.max(Date.now(), previous.rev + 1), dirty: true }));
  notifyWatchlistChanged();
  schedule();
}

export function refreshMainWatchlist(): Promise<void> {
  installHooks();
  if (pulling) return pulling;
  const before = edit();
  pulling = (async () => {
    try {
      const r = await fetch("/api/terminal/watchlist", { cache: "no-store" });
      if (r.status === 401) {
        mode = "guest";
        try { localStorage.removeItem(SYNCED); } catch {}
        return;
      }
      if (!r.ok) return;
      const data = await r.json();
      const server = cleanWatchItems(data.items);
      const current = edit();
      const foreign = current.uid && typeof data.uid === "string" && current.uid !== data.uid;
      mode = "user";
      if (!foreign && (current.rev !== before.rev || get(SYNCED) === "1" && (before.dirty || current.dirty))) {
        // Also reject a GET started during a write that has already been acknowledged.
        // Otherwise that late response can undo a successfully saved drag-and-drop.
        schedule();
        return;
      }
      const local = readMainWatchlist();
      const have = new Set(server.map(watchItemKey));
      const merged = foreign || get(SYNCED) === "1" ? server : [...server, ...local.filter(i => !have.has(watchItemKey(i)))];
      set(SYNCED, "1");
      if (foreign) clearTimeout(timer);
      set(META, JSON.stringify({ ...current, rev: foreign ? current.rev + 1 : current.rev, dirty: false, uid: typeof data.uid === "string" ? data.uid : current.uid }));
      if (merged.length !== server.length) editMainWatchlist(merged);
      else if (JSON.stringify(merged) !== JSON.stringify(local)) {
        set(MAIN_WATCHLIST_KEY, JSON.stringify(merged));
        notifyWatchlistChanged();
      }
    } catch { /* offline: keep pending edits and retry on the next refresh */ }
    finally { pulling = null; }
  })();
  return pulling;
}
