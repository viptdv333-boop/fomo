import { openChannel, type Channel } from "./account-sync";

export const WATCHLIST_CHANGED = "fomo-watchlist-changed";
const LEGACY_KEY = "fomo-terminal-wl-pins-v1";
const keyOf = (listId: string) => `${LEGACY_KEY}:${listId}`;
const channels = new Map<string, Channel>();

function clean(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === "string" && x.length <= 160))].slice(0, 200) : [];
}

export function notifyWatchlistChanged(): void {
  window.dispatchEvent(new Event(WATCHLIST_CHANGED));
}

export function readWatchlistPins(listId: string): Set<string> {
  try {
    const raw = localStorage.getItem(keyOf(listId));
    if (raw !== null) return new Set(clean(JSON.parse(raw)));
    return new Set(clean(JSON.parse(localStorage.getItem(LEGACY_KEY) || "{}")[listId]));
  } catch { return new Set(); }
}

function channel(listId: string): Channel {
  let ch = channels.get(listId);
  if (ch) return ch;
  const key = keyOf(listId);
  // Move existing device-only pins without inventing a new edit timestamp.
  // A newer account copy must win, including an intentionally unpinned list.
  try {
    if (localStorage.getItem(key) === null) {
      const legacy = readWatchlistPins(listId);
      if (legacy.size) localStorage.setItem(key, JSON.stringify([...legacy]));
    }
  } catch {}
  ch = openChannel({
    kind: "terminal_watchlist_pins", key: listId, lsKey: key,
    current: () => { try { return localStorage.getItem(key) ?? ""; } catch { return ""; } },
    apply: (json) => {
      try { localStorage.setItem(key, JSON.stringify(clean(JSON.parse(json)))); } catch {}
      notifyWatchlistChanged();
    },
    // [] is an intentional pin state, not missing account data.
    isEmpty: (json) => !json,
    emptyJson: "[]",
  });
  channels.set(listId, ch);
  return ch;
}

export function startWatchlistPins(listId: string): Promise<void> { return channel(listId).start(); }
export function refreshWatchlistPins(listId: string): void { channel(listId).recheck(true); }
export function writeWatchlistPins(listId: string, pins: Set<string>): void {
  channel(listId).changed(JSON.stringify(clean([...pins])));
  notifyWatchlistChanged();
}
