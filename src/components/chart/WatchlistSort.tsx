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
  return <label data-watch-sort className="flex w-full min-w-0 items-center gap-2 py-2 text-xs" style={{ color: 'var(--tv3-muted, var(--app-tx3))' }}>
    <span className="shrink-0">{t('wl.sort')}</span>
    <select value={value} onChange={e => onChange(watchSort(e.target.value))} aria-label={t('wl.sort')} className="h-9 min-w-0 flex-1 rounded-lg border px-2 text-xs font-semibold" style={{ color: 'var(--tv3-text, var(--app-tx))', background: 'var(--tv3-fill, var(--app-card2))', borderColor: 'var(--tv3-hair, var(--app-line))' }}>
      <option value="manual">{t('wl.sort.manual')}</option>
      <option value="change-asc">{t('wl.sort.asc')}</option>
      <option value="change-desc">{t('wl.sort.desc')}</option>
    </select>
  </label>;
}
