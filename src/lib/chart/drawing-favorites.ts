import { openChannel, type Channel } from "./account-sync";

export const FAV_KEY = "fomo-draw-fav-v1";
export const FAV_EVENT = "fomo-draw-fav-changed";
let favChannel: Channel | null = null;
export function getFavChannel(): Channel {
  if (!favChannel) {
    favChannel = openChannel({
      kind: "drawing_favorites",
      key: "default",
      lsKey: FAV_KEY,
      current: () => {
        try { return localStorage.getItem(FAV_KEY) ?? ""; } catch { return ""; }
      },
      apply: (json) => {
        try {
          if (json) localStorage.setItem(FAV_KEY, json);
          else localStorage.removeItem(FAV_KEY);
          window.dispatchEvent(new Event(FAV_EVENT));
        } catch {}
      },
      isEmpty: (json) => {
        if (!json) return true;
        try {
          const value = JSON.parse(json) as { ids?: unknown; on?: unknown };
          return !Array.isArray(value?.ids) || value.ids.length === 0;
        } catch { return true; }
      },
      emptyJson: "",
    });
  }
  return favChannel;
}

export interface DrawingFavorites { ids: string[]; on: boolean; compact: boolean; pos?: { x: number; y: number } | null }
export function readDrawingFavorites(): DrawingFavorites {
  try {
    const value = JSON.parse(localStorage.getItem(FAV_KEY) || "{}");
    return { ids: Array.isArray(value?.ids) ? value.ids.filter((id: unknown): id is string => typeof id === "string") : [], on: value?.on !== false, compact: value?.compact === true, pos: value?.pos ?? null };
  } catch { return { ids: [], on: true, compact: false }; }
}
export function editDrawingFavorites(patch: Partial<DrawingFavorites>) {
  getFavChannel().changed(JSON.stringify({ ...readDrawingFavorites(), ...patch }));
  window.dispatchEvent(new Event(FAV_EVENT));
}
