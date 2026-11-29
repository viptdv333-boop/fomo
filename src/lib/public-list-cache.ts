/** Only these anonymous catalogues may be persisted. Never subscriptions, payments or personal data. */
export type PublicListUrl = "/api/channels" | "/api/authors";
const allowed = (url: string): url is PublicListUrl => url === "/api/channels" || url === "/api/authors";
const key = (url: PublicListUrl) => `fomo-public-list-v1:${url}`;
const memory = new Map<PublicListUrl, unknown[]>();
const pending = new Map<PublicListUrl, Promise<{ items: unknown[]; fromCopy: boolean }>>();
const valid = (v: unknown): v is unknown[] => Array.isArray(v) && v.every((r) => r && typeof r === "object" && typeof (r as { id?: unknown }).id === "string");

export function readPublicList<T>(url: PublicListUrl): T[] | null {
  if (!allowed(url) || typeof window === "undefined") return null;
  const hit = memory.get(url);
  if (hit) return hit as T[];
  try {
    const raw = localStorage.getItem(key(url));
    if (!raw || raw.length > 1_500_000) return null;
    const stored = JSON.parse(raw);
    if (Date.now() - stored.at > 7 * 86400_000 || !Number.isFinite(stored.at) || !valid(stored.items)) return null;
    memory.set(url, stored.items);
    return stored.items as T[];
  } catch { return null; }
}

export function fetchPublicList<T>(url: PublicListUrl, fresh: boolean): Promise<{ items: T[]; fromCopy: boolean }> {
  if (!allowed(url)) return Promise.reject(new Error("Not a public catalogue"));
  const existing = pending.get(url);
  if (existing) return existing as Promise<{ items: T[]; fromCopy: boolean }>;
  const ctl = new AbortController();
  const timeout = setTimeout(() => ctl.abort(), 8000);
  const work = (async () => {
    try {
      const r = await fetch(url, { ...(fresh ? { cache: "no-store" as const } : {}), signal: ctl.signal });
      if (!r.ok) throw new Error(`Catalogue HTTP ${r.status}`);
      const items: unknown = await r.json();
      if (!valid(items)) throw new Error("Invalid catalogue");
      memory.set(url, items);
      try {
        const raw = JSON.stringify({ at: Date.now(), items });
        if (raw.length <= 1_500_000) localStorage.setItem(key(url), raw);
      } catch { /* storage is optional; keep the in-memory list */ }
      return { items, fromCopy: !!r.headers.get("x-fomo-from-cache") };
    } finally {
      clearTimeout(timeout);
      pending.delete(url);
    }
  })();
  pending.set(url, work);
  return work as Promise<{ items: T[]; fromCopy: boolean }>;
}
