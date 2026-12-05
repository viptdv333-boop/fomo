/** Presentation order only: never mutates the user's stored watchlist. */
export type WatchSort = 'manual' | 'change-asc' | 'change-desc';
export const WATCH_SORT_KIND = 'terminal_watch_sort';
export const WATCH_SORT_KEY = 'fomo-watchlist-sort-v1';
export function watchSort(value: unknown): WatchSort {
  return value === 'change-asc' || value === 'change-desc' ? value : 'manual';
}
export function readWatchSort(raw: string | null): Record<string, WatchSort> {
  try {
    const data = JSON.parse(raw || '{}');
    if (data?.v !== 1 || !data.lists || typeof data.lists !== 'object' || Array.isArray(data.lists)) return {};
    return Object.fromEntries(Object.entries(data.lists).filter(([id, mode]) => id.length > 0 && id.length <= 120 && watchSort(mode) !== 'manual').slice(-200).map(([id, mode]) => [id, watchSort(mode)]));
  } catch { return {}; }
}
export function sortedWatchItems<T>(items: readonly T[], mode: WatchSort, percent: (item: T) => number | null | undefined, pinned: (item: T) => boolean): T[] {
  return items.map((item, index) => ({ item, index, value: percent(item), pinned: pinned(item) })).sort((a, b) => {
    const pinOrder = Number(b.pinned) - Number(a.pinned);
    if (pinOrder) return pinOrder;
    if (mode === 'manual') return a.index - b.index;
    const validA = typeof a.value === 'number' && Number.isFinite(a.value), validB = typeof b.value === 'number' && Number.isFinite(b.value);
    if (validA !== validB) return validA ? -1 : 1;
    if (!validA || !validB) return a.index - b.index;
    const delta = a.value! - b.value!;
    return (mode === 'change-asc' ? delta : -delta) || a.index - b.index;
  }).map(row => row.item);
}
