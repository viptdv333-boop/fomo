// Pure helpers of the app-only UI shell (bottom tab bar + compact header). No React, no DOM: scripts/check-app-ui.ts runs them.
import { stripLocale, localizedPath, type Locale } from "@/lib/i18n/locale-url";
import { isTerminalSite } from "@/lib/site-mode";

export type AppTabId = "feed" | "terminal" | "calculator" | "chat" | "calendar" | "channels" | "authors" | "me" | "settings";

export interface AppTabDef {
  id: AppTabId;
  /** path without a locale prefix */
  href: string;
  /** dictionary key of the label (existing nav.* strings) */
  labelKey: string;
  /** every path prefix that lights this tab up */
  match: string[];
}

/** The dock of the design: nine tabs in this order, five and a half visible at a time, the rest by swiping the bar sideways. */
export const MAIN_APP_TABS: readonly AppTabDef[] = [
  { id: "feed", href: "/feed", labelKey: "nav.feed", match: ["/feed", "/ideas"] },
  { id: "terminal", href: "/terminal", labelKey: "nav.terminal", match: ["/terminal"] },
  /* the position-size / risk calculator: a dock tab of its own, right after the terminal (it takes ?ticker / ?entry / ?from=terminal from the terminal's card) */
  { id: "calculator", href: "/calculator", labelKey: "nav.calculator", match: ["/calculator"] },
  { id: "chat", href: "/chat", labelKey: "nav.chat", match: ["/chat", "/messages", "/rooms"] },
  { id: "calendar", href: "/calendar", labelKey: "nav.calendar", match: ["/calendar"] },
  { id: "channels", href: "/channels", labelKey: "nav.channels", match: ["/channels"] },
  { id: "authors", href: "/authors", labelKey: "nav.authors", match: ["/authors"] },
  { id: "settings", href: "/settings", labelKey: "appui.tab.settings", match: [] },
  /* the profile is always the last tab (shown with the user's avatar) */
  { id: "me", href: "/profile", labelKey: "profile.profile", match: ["/profile", "/payments", "/subscriptions"] },
];

/**
 * Terminal dock: watchlist, calculator, calendar, settings and profile.
 * Calendar opens the terminal calendar segment (AppTabBar handles its selected state).
 */
export const TERMINAL_APP_TABS: readonly AppTabDef[] = MAIN_APP_TABS.filter((tab) => ["terminal", "calculator", "calendar", "settings", "me"].includes(tab.id)).map((tab) =>
  tab.id === "me" ? { ...tab, match: ["/profile"] } : tab.id === "calendar" ? { ...tab, href: "/terminal?panel=calendar", match: [] } : tab
);

/** The tabs of THIS site: the nine of the board site, or the four of the terminal site (SITE_MODE=terminal). */
export const APP_TABS: readonly AppTabDef[] = isTerminalSite() ? TERMINAL_APP_TABS : MAIN_APP_TABS;

/** Visible section order shared by the website and app. Channels remain registered
 * for routing and cached screens; the profile belongs to the separate utility group. */
const NAV_ORDER: readonly AppTabId[] = ["feed", "chat", "terminal", "calendar", "calculator", "authors", "settings"];
export const MAIN_NAV_TABS: readonly AppTabDef[] = NAV_ORDER.map(id => MAIN_APP_TABS.find(tab => tab.id === id)!);
export const APP_NAV_TABS: readonly AppTabDef[] = [...NAV_ORDER, "me"].flatMap(id => {
  const tab = APP_TABS.find(tab => tab.id === id);
  return tab ? [tab] : [];
});

function underPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(prefix + "/");
}

/** A user's public page (/profile/<id>): the author screen of the «Авторы» tab, not the own profile (/profile). */
function isAuthorPage(clean: string): boolean {
  return clean.startsWith("/profile/") && clean.split("/").filter(Boolean).length === 2;
}

/** Which tab a pathname belongs to (locale prefix, query and hash ignored); null for pages that belong to no tab (profile, help, authors ...). */
export function activeAppTab(pathname: string): AppTabId | null {
  const clean = stripLocale((pathname || "/").split(/[?#]/)[0]).path;
  if (clean === "/settings") return "settings";
  if (isAuthorPage(clean)) return "authors";
  for (const tab of APP_TABS) if (tab.match.some((p) => underPrefix(clean, p))) return tab.id;
  return null;
}

/** The «Каналы» / «Авторы» screens of the design: the lists, a channel, an author (their own title / bar). /channels/create and /channels/edit/<id> stay the site's forms and keep the header. */
function isChannelsScreen(clean: string): boolean {
  const seg = clean.split("/").filter(Boolean);
  if (seg[0] === "channels") return seg.length === 1 || (seg.length === 2 && seg[1] !== "create" && seg[1] !== "edit");
  if (seg[0] === "authors") return seg.length <= 2;
  return isAuthorPage(clean);
}

/** The own profile tab (/profile and its pushed screens, /subscriptions): the design's profile screens carry their own large title / bar. */
function isProfileScreen(clean: string): boolean {
  return clean === "/profile" || clean === "/subscriptions" || clean === "/settings";
}

/** The compact header is hidden where the screen has its own top bar: the terminal (the chart takes the whole screen), the chat, the channels / authors screens, the calculator tab (its own bar) and the profile tab (the design's screens carry their own title / thread bar). */
export function appHeaderHidden(pathname: string): boolean {
  const clean = stripLocale((pathname || "/").split(/[?#]/)[0]).path;
  // /rooms/<id> is a private group (a link from a notification) shown inside the chat screens; /rooms/join/<token> is the invitation page and keeps the header
  return underPrefix(clean, "/terminal") || underPrefix(clean, "/calculator") || isChannelsScreen(clean) || isProfileScreen(clean) || underPrefix(clean, "/chat") || underPrefix(clean, "/messages") || (underPrefix(clean, "/rooms") && !underPrefix(clean, "/rooms/join"));
}

/** Locale-aware link of a tab ("/en/feed", "/zh/feed", "/feed"). */
export function appTabHref(locale: Locale, tab: AppTabDef): string {
  return localizedPath(locale, tab.href);
}

/** Horizontal swipe between the dock sections. The gesture fires while the finger is still down, as soon as it is clearly sideways and long enough. */
export const SWIPE_MIN_DX = 56;
export function isTabSwipe(dx: number, dy: number): boolean {
  return Math.abs(dx) >= SWIPE_MIN_DX && Math.abs(dx) >= 1.5 * Math.abs(dy);
}

/** Which way a touch is going once it has moved a little: "h" sideways (a swipe candidate), "v" vertical (a scroll: never a swipe), null undecided. */
export function swipeAxis(dx: number, dy: number): "h" | "v" | null {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < 10 && ay < 10) return null;
  return ax > 1.3 * ay ? "h" : "v";
}

/**
 * The tab a sideways swipe leads to: dir -1 = swipe right (previous tab), +1 = swipe left (next tab). Only from the root screen of a tab
 * (no query, not a pushed screen) and never around the ends; the «Настройки» tab (a native screen / a pushed profile screen) is not a swipe target.
 */
export function swipeTargetTab(pathname: string, search: string, dir: -1 | 1, tabs: readonly AppTabDef[] = APP_NAV_TABS): AppTabDef | null {
  if (search && search !== "?") return null;
  const clean = stripLocale((pathname || "/").split(/[?#]/)[0]).path.replace(/\/+$/, "") || "/";
  const order = tabs.filter((t) => t.id !== "settings" && t.match.length > 0); // (a tab without paths of its own, the terminal site's «Календарь», is no swipe target either)
  const i = order.findIndex((t) => t.href.split("?")[0] === clean);
  if (i < 0) return null;
  return order[i + dir] ?? null;
}

/** "99+" cap of the red badges. 0 / negative / junk -> "". */
export function badgeLabel(n: unknown): string {
  const v = typeof n === "number" && Number.isFinite(n) ? Math.floor(n) : 0;
  return v <= 0 ? "" : v > 99 ? "99+" : String(v);
}

/** Text-size steps of the app UI (the design's "Размер шрифта"): a multiplier applied to the board cards. */
export const APP_FONT_STEPS = ["s", "m", "l", "xl"] as const;
export type AppFontStep = (typeof APP_FONT_STEPS)[number];
export const APP_FONT_KEY = "fomo-app-fz";
export function parseFontStep(v: unknown): AppFontStep {
  return typeof v === "string" && (APP_FONT_STEPS as readonly string[]).includes(v) ? (v as AppFontStep) : "m";
}

/** True for focus targets that raise the soft keyboard (the tab bar hides while one is focused). */
export function raisesKeyboard(el: { tagName?: string; type?: string; isContentEditable?: boolean; readOnly?: boolean; disabled?: boolean } | null | undefined): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = (el.tagName || "").toUpperCase();
  if (tag === "TEXTAREA") return !el.readOnly && !el.disabled;
  if (tag === "INPUT") {
    const t = (el.type || "text").toLowerCase();
    if (["checkbox", "radio", "button", "submit", "reset", "file", "image", "range", "color"].includes(t)) return false;
    return !el.readOnly && !el.disabled;
  }
  return false;
}

const AGO: Record<string, { now: string; min: string; h: string; d: string }> = {
  ru: { now: "только что", min: "мин", h: "ч", d: "дн" },
  en: { now: "just now", min: "min", h: "h", d: "d" },
  cn: { now: "刚刚", min: "分钟", h: "小时", d: "天" },
};

/** Short relative age of the design cards: "только что" / "5 мин" / "2 ч" / "3 дн". Junk or future dates -> "". */
export function agoLabel(iso: string | number | Date, locale: string, now: number = Date.now()): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const s = AGO[locale] ?? AGO.ru;
  const mins = Math.floor((now - t) / 60000);
  if (mins < 0) return "";
  if (mins < 1) return s.now;
  if (mins < 60) return `${mins} ${s.min}`;
  if (mins < 1440) return `${Math.round(mins / 60)} ${s.h}`;
  return `${Math.round(mins / 1440)} ${s.d}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Desktop window (html.app-desktop: the Windows / macOS app, or the ?appui=1&appdesktop=1 preview): mouse and keyboard navigation of the dock.
// ---------------------------------------------------------------------------------------------------------------------

/** The key combinations that move between the dock sections. Alt+← / Alt+→ stay the browser's / the shell's Back and Forward. */
export type DockKeyAction = { kind: "step"; dir: -1 | 1 } | { kind: "jump"; index: number };

export interface DockKeyEvent {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

/**
 * Ctrl+← / Ctrl+→ (⌘ on a Mac): the previous / next section; Ctrl+1 … Ctrl+9: the n-th section of the dock (index 0 … 8). Anything else, and any
 * combination with Alt or Shift (Alt+← is Back, Ctrl+Shift+… belongs to the shell), is null.
 */
export function dockKeyAction(e: DockKeyEvent): DockKeyAction | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return null;
  if (e.key === "ArrowLeft") return { kind: "step", dir: -1 };
  if (e.key === "ArrowRight") return { kind: "step", dir: 1 };
  if (/^[1-9]$/.test(e.key)) return { kind: "jump", index: Number(e.key) - 1 };
  return null;
}

/**
 * The dock section a key action leads to from the current page (null: nothing to do). A step goes from the tab the page belongs to and stops at the ends;
 * a page that belongs to no tab (help, a form) has no neighbours. A jump to the tab that is already open is null too.
 */
export function dockKeyTarget(action: DockKeyAction, pathname: string, tabs: readonly AppTabDef[] = APP_NAV_TABS): AppTabDef | null {
  const cur = activeAppTab(pathname);
  const i = tabs.findIndex((t) => t.id === cur);
  if (action.kind === "jump") {
    const t = tabs[action.index] ?? null;
    return t && t.id !== cur ? t : null;
  }
  if (i < 0) return null;
  return tabs[i + action.dir] ?? null;
}

/** Wheel over the dock → sideways scroll in pixels. A mostly-vertical wheel turns into horizontal movement; a sideways gesture (touchpad) is left to the browser (null). */
export function dockWheelDelta(dx: number, dy: number, deltaMode: number = 0): number | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || dy === 0 || Math.abs(dx) >= Math.abs(dy)) return null;
  return deltaMode === 1 ? dy * 24 : deltaMode === 2 ? dy * 400 : dy;
}

/** The mouse has moved far enough with the button down to be a drag of the dock (and not a click on a tab). */
export const DOCK_DRAG_PX = 5;
export function isDockDrag(dx: number): boolean {
  return Math.abs(dx) >= DOCK_DRAG_PX;
}

/** The scrollLeft of a dock that is being dragged by the mouse, clamped to the scrollable range. */
export function dockDragScroll(startLeft: number, startX: number, x: number, max: number): number {
  return Math.min(Math.max(0, max), Math.max(0, startLeft - (x - startX)));
}
