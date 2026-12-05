"use client";
import { useEffect, useState } from 'react';
import { openChannel } from '@/lib/chart/account-sync';
import { readWatchSort, watchSort, WATCH_SORT_KEY, WATCH_SORT_KIND, type WatchSort } from '@/lib/chart/watchlist-sort';
import { useT } from '@/lib/i18n/client';
const EVENT = 'fomo-watchlist-sort-changed';
function read(): Record<string, WatchSort> { try { return readWatchSort(localStorage.getItem(WATCH_SORT_KEY)); } catch { return {}; } }
let sync: ReturnType<typeof openChannel> | undefined;
const channel = () => sync ??= openChannel({ kind: WATCH_SORT_KIND, key: 'default', lsKey: WATCH_SORT_KEY,
  current: () => { try { return localStorage.getItem(WATCH_SORT_KEY) ?? ''; } catch { return ''; } },
  apply: () => window.dispatchEvent(new Event(EVENT)), isEmpty: value => !value, emptyJson: '{"v":1,"lists":{}}' });
export function useWatchSort(listId: string) {
  const [modes, setModes] = useState<Record<string, WatchSort>>({});
  useEffect(() => {
    const load = () => setModes(read()), storage = (e: StorageEvent) => { if (e.key === WATCH_SORT_KEY || e.key === null) load(); };
    load(); void channel().start(); window.addEventListener(EVENT, load); window.addEventListener('storage', storage);
    return () => { window.removeEventListener(EVENT, load); window.removeEventListener('storage', storage); };
  }, []);
  const mode = watchSort(modes[listId]);
  const setMode = (value: WatchSort) => {
    const next = read(); delete next[listId];
    if (watchSort(value) !== 'manual') next[listId] = watchSort(value);
    const bounded = Object.fromEntries(Object.entries(next).slice(-200));
    channel().changed(JSON.stringify({ v: 1, lists: bounded })); setModes(bounded); window.dispatchEvent(new Event(EVENT));
  };
  return [mode, setMode] as const;
}
export default function WatchlistSort({ value, onChange }: { value: WatchSort; onChange: (value: WatchSort) => void }) {
  const { t } = useT();
  const next: WatchSort = value === 'manual' ? 'change-asc' : value === 'change-asc' ? 'change-desc' : 'manual';
  const label = `${t('wl.sort')}: ${t(value === 'manual' ? 'wl.sort.manual' : value === 'change-asc' ? 'wl.sort.asc' : 'wl.sort.desc')}`;
  return <button type="button" data-watch-sort={value} title={label} aria-label={label}
    onClick={() => onChange(next)}
    className="tv3-press flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tv3-accent)]"
    style={{ color: value === 'manual' ? 'var(--tv3-muted, var(--app-tx3))' : 'var(--tv3-accent, var(--app-accent))', background: value === 'manual' ? 'var(--tv3-fill, var(--app-card2))' : 'var(--tv3-accent-soft, var(--app-card2))' }}>
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {value === 'manual' ? <><path d="M9 5h11M9 12h11M9 19h11" /><path d="M4 5h.01M4 12h.01M4 19h.01" strokeWidth="3" /></> : <>
        <path d={value === 'change-asc' ? 'M6 19V5m-3 3 3-3 3 3' : 'M6 5v14m-3-3 3 3 3-3'} />
        <path d={value === 'change-asc' ? 'M12 6h3M12 12h5M12 18h8' : 'M12 6h8M12 12h5M12 18h3'} />
      </>}
    </svg>
  </button>;
}
