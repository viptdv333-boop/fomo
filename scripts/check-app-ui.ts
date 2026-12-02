/* App-only UI shell: tab mapping, header visibility, detection / preview switch, keyboard targets, relative age.
   Run: npx tsx scripts/check-app-ui.ts   (exit code 1 on a failed assertion) */
import {
  APP_TABS,
  APP_NAV_TABS,
  MAIN_NAV_TABS,
  TERMINAL_APP_TABS,
  activeAppTab,
  agoLabel,
  appHeaderHidden,
  appTabHref,
  badgeLabel,
  DOCK_DRAG_PX,
  dockDragScroll,
  dockKeyAction,
  dockKeyTarget,
  dockWheelDelta,
  isDockDrag,
  isTabSwipe,
  parseFontStep,
  raisesKeyboard,
  swipeAxis,
  swipeTargetTab,
} from "../src/lib/app-ui";
import { APP_TERM_RANGES, APP_TERM_TFS, appTopToolbar, changeTone, ideasHref, ideasTotal, pctLabel, pickBoardInstrument, showDelayNote } from "../src/lib/app-terminal";
import { MAC_TABS, filterWatch, macActiveTab, macGradFor, macIconKey, macTabAction, macTitle, macTone, sparkPath } from "../src/lib/app-mac";
import { collapseOnPop, fsPushState, fullscreenPlan, isFsHistoryState, FS_HISTORY_KEY } from "../src/lib/app-fullscreen";
import { resumeTime, videoFullscreenPlan, videoResumeFrom } from "../src/lib/video-fullscreen";
import {
  BACK_INDEX_KEY,
  backHome,
  backHrefFor,
  backLayerCount,
  backTarget,
  canStepBack,
  closeTopBackLayer,
  entryIndex,
  isMarkedScreenState,
  nextEntryIndex,
  parentHref,
  planBack,
  registerBackLayer,
  resetBackLayers,
  withEntryIndex,
} from "../src/lib/app-back";
import { isValidInterval } from "../src/lib/chart/intervals";
import {
  CAT_I18N,
  CHAT_BGS,
  DM_KEYS,
  bgCss,
  fontPx,
  parseFontLevel,
  parseIdList,
  pinnedLine,
  quoteDraft,
  roomMembers,
  toggleId,
  togglePin,
  buildRoomGroups,
  chatQuery,
  clockLabel,
  dayLabel,
  dialogPreviewLine,
  dmUnreadTotal,
  firstUnreadId,
  groupAssets,
  initials,
  listTimeLabel,
  messageHtml,
  parseChatRoute,
  roomPreviewLine,
  sortFilterDialogs,
  withDaySeparators,
  type AssetItem,
} from "../src/lib/app-chat";
import { APP_UI_BOOT_SCRIPT, appDesktopQuery, appUiClassMissing, appUiQuery, resolveAppUi, type AppUiInput } from "../src/lib/native-app";
import {
  avatarInitial,
  countValue,
  heroLine,
  ideaSubLine,
  minToTime,
  notifEventsFor,
  parseProfileScreen,
  pendingSalesCount,
  profileHref,
  quietTimeOptions,
  quietZones,
  ratingLabel,
  specLabels as profileSpecLabels,
  timeToMin,
  SPECIALIZATIONS,
} from "../src/lib/app-profile";
import {
  authorPath,
  authorPodium,
  authorSubline,
  buildSubIndex,
  channelEmoji,
  channelInstruments,
  channelPath,
  channelSlugOrId,
  channelStatus,
  channelSubEnd,
  channelTags,
  channelsWithInstrument,
  daysLabel,
  daysLeft,
  endDateLabel,
  filterAuthors,
  filterChannels,
  groupDigits,
  ideasLabel,
  isSubscribedToAuthor,
  pendingChannelIds,
  periodName,
  priceAndPeriod,
  priceLabel,
  ratingText,
  receiptProblem,
  safeDecode,
  sortAuthors,
  sortChannels,
  specLabels,
  subscribersLabel,
  topChannelRanks,
  validGrantDays,
  yearsOnExchangeText,
  type AuthorItem,
  type ChannelItem,
} from "../src/lib/app-channels";

let fails = 0;
function eq(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
}

// --- registered screens and the visible navigation order
eq("visible primary sections in the requested order", MAIN_NAV_TABS.map(t=>t.id), ["feed","chat","terminal","calendar","calculator","authors","channels","settings"]);
eq("channels follow authors, profile remains a separate utility", APP_NAV_TABS.map(t=>t.id), ["feed","chat","terminal","calendar","calculator","authors","channels","settings","me"]);
eq("nine tabs in order (the dock carousel): the calculator right after the terminal, settings before the profile, the profile last", APP_TABS.map((t) => t.id), ["feed", "terminal", "calculator", "chat", "calendar", "channels", "authors", "settings", "me"]);
eq("tab hrefs", APP_TABS.map((t) => t.href), ["/feed", "/terminal", "/calculator", "/chat", "/calendar", "/channels", "/authors", "/settings", "/profile"]);
eq("tab labels reuse existing keys", APP_TABS.map((t) => t.labelKey), ["nav.feed", "nav.terminal", "nav.calculator", "nav.chat", "nav.calendar", "nav.channels", "nav.authors", "appui.tab.settings", "profile.profile"]);
eq("terminal site dock: terminal, calculator, calendar, settings, profile", TERMINAL_APP_TABS.map((t) => t.id), ["terminal", "calculator", "calendar", "settings", "me"]);

// --- active tab
const cases: [string, ReturnType<typeof activeAppTab>][] = [
  ["/feed", "feed"], ["/feed/sber", "feed"], ["/ideas/abc", "feed"], ["/ideas/new", "feed"], ["/en/feed", "feed"], ["/zh/ideas/1", "feed"],
  ["/terminal", "terminal"], ["/terminal/features", "terminal"], ["/en/terminal?symbol=SBER", "terminal"],
  ["/chat", "chat"], ["/chat/sber", "chat"], ["/messages", "chat"], ["/zh/messages", "chat"],
  ["/calendar", "calendar"], ["/en/calendar", "calendar"],
  ["/calculator", "calculator"], ["/en/calculator", "calculator"], ["/zh/calculator?ticker=Si&entry=94.2&from=terminal", "calculator"], ["/calculatorx", null],
  ["/channels", "channels"], ["/channels/my-channel", "channels"], ["/en/channels", "channels"],
  ["/authors", "authors"], ["/profile", "me"], ["/payments", "me"], ["/help", null], ["/", null], ["", null],
  ["/feedback", null], ["/channelsx", null], ["/ideasx", null], ["/chatter", null],
];
for (const [p, want] of cases) eq(`active ${JSON.stringify(p)}`, activeAppTab(p), want);

// --- header hidden where the screen carries its own top bar: terminal and chat
eq("header hidden /terminal", appHeaderHidden("/terminal"), true);
eq("header hidden /chat", appHeaderHidden("/chat"), true);
eq("header hidden /en/messages", appHeaderHidden("/en/messages"), true);
eq("header hidden /rooms/abc (a private group in the chat)", appHeaderHidden("/rooms/abc"), true);
eq("header shown on the invitation page", appHeaderHidden("/rooms/join/tok"), false);
eq("header shown /chatter", appHeaderHidden("/chatter"), false);
eq("rooms/abc is the chat tab", activeAppTab("/rooms/abc"), "chat");
eq("header hidden /en/terminal/features", appHeaderHidden("/en/terminal/features"), true);
eq("header shown /feed", appHeaderHidden("/feed"), false);
eq("header shown /terminalx", appHeaderHidden("/terminalx"), false);

// --- locale-aware links
eq("href ru", appTabHref("ru", APP_TABS[0]), "/feed");
eq("href en", appTabHref("en", APP_TABS[3]), "/en/chat");
eq("href en calculator", appTabHref("en", APP_TABS[2]), "/en/calculator");
eq("href cn", appTabHref("cn", APP_TABS[5]), "/zh/channels");

// --- badge
eq("badge 0", badgeLabel(0), "");
eq("badge 5", badgeLabel(5), "5");
eq("badge 99", badgeLabel(99), "99");
eq("badge 100", badgeLabel(100), "99+");
eq("badge junk", badgeLabel("x"), "");
eq("badge NaN", badgeLabel(NaN), "");

// --- font step
eq("font s", parseFontStep("s"), "s");
eq("font junk", parseFontStep("huge"), "m");
eq("font null", parseFontStep(null), "m");

// --- keyboard targets
eq("kbd text input", raisesKeyboard({ tagName: "INPUT", type: "text" }), true);
eq("kbd textarea", raisesKeyboard({ tagName: "TEXTAREA" }), true);
eq("kbd contenteditable", raisesKeyboard({ tagName: "DIV", isContentEditable: true }), true);
eq("kbd checkbox", raisesKeyboard({ tagName: "INPUT", type: "checkbox" }), false);
eq("kbd button", raisesKeyboard({ tagName: "BUTTON" }), false);
eq("kbd readonly", raisesKeyboard({ tagName: "INPUT", type: "text", readOnly: true }), false);
eq("kbd null", raisesKeyboard(null), false);

// --- relative age
const NOW = Date.UTC(2026, 9, 6, 12, 0, 0);
const ago = (ms: number, loc = "ru") => agoLabel(new Date(NOW - ms), loc, NOW);
eq("ago now", ago(10_000), "только что");
eq("ago 5 min", ago(5 * 60_000), "5 мин");
eq("ago 2 h", ago(2 * 3600_000), "2 ч");
eq("ago 3 d", ago(3 * 86400_000), "3 дн");
eq("ago en", ago(2 * 3600_000, "en"), "2 h");
eq("ago future", agoLabel(new Date(NOW + 3600_000), "ru", NOW), "");
eq("ago junk", agoLabel("nope", "ru", NOW), "");

// --- detection / preview switch (pure decision)
const base: AppUiInput = { userAgent: "Mozilla/5.0 Chrome/120", hasBridge: false, search: "", stored: null, storedDesktop: null };
const d = (o: Partial<AppUiInput>) => resolveAppUi({ ...base, ...o });
const ui = (o: Partial<AppUiInput>) => {
  const r = d(o);
  return { active: r.active, store: r.store };
};
const DESK_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140 Safari/537.36 FomoDesktop/1.0.0 Windows";
eq("plain browser: off", ui({}), { active: false, store: null });
eq("app UA: on", ui({ userAgent: "Mozilla/5.0 Chrome/120 FomoApp/1.0.0 Android" }), { active: true, store: null });
eq("bridge: on", ui({ hasBridge: true }), { active: true, store: null });
eq("?appui=1: on + store", ui({ search: "?appui=1" }), { active: true, store: "1" });
eq("?x=1&appui=1: on", ui({ search: "?x=1&appui=1" }), { active: true, store: "1" });
eq("stored flag: on", ui({ stored: "1" }), { active: true, store: null });
eq("?appui=0 clears the flag", ui({ search: "?appui=0", stored: "1" }), { active: false, store: "0" });
eq("?appui=0 does not switch the real app off", ui({ search: "?appui=0", hasBridge: true }), { active: true, store: "0" });
eq("?appui=2 ignored", ui({ search: "?appui=2" }), { active: false, store: null });
eq("?myappui=1 ignored", ui({ search: "?myappui=1" }), { active: false, store: null });
eq("last ?appui wins", appUiQuery("?appui=1&appui=0"), "0");
eq("FomoApp in a word is not the marker", ui({ userAgent: "MyFomoApp/1" }), { active: false, store: null });

// --- the desktop window (Electron app, UA marker FomoDesktop/)
eq("desktop app UA: app UI + desktop layout, no flags needed (an installed app gets it without reinstalling)", d({ userAgent: DESK_UA }), { active: true, store: null, desktop: true, storeDesktop: null });
eq("desktop app on the Mac", d({ userAgent: "Mozilla/5.0 (Macintosh) Chrome/140 FomoDesktop/1.0.0 Mac" }).desktop, true);
eq("desktop app: ?appui=0 is the escape hatch to the ordinary site", d({ userAgent: DESK_UA, search: "?appui=0" }), { active: false, store: "0", desktop: false, storeDesktop: null });
eq("desktop app: a stale ?appui flag does not matter", d({ userAgent: DESK_UA, stored: "1" }).desktop, true);
eq("plain desktop browser: no app UI, no desktop layout", d({}), { active: false, store: null, desktop: false, storeDesktop: null });
eq("?appdesktop=1 alone changes nothing in a browser", d({ search: "?appdesktop=1" }), { active: false, store: null, desktop: false, storeDesktop: "1" });
eq("?appui=1&appdesktop=1: the preview of the desktop window", d({ search: "?appui=1&appdesktop=1" }), { active: true, store: "1", desktop: true, storeDesktop: "1" });
eq("both flags are remembered for the session", d({ stored: "1", storedDesktop: "1" }), { active: true, store: null, desktop: true, storeDesktop: null });
eq("?appdesktop=0 clears the desktop flag", d({ search: "?appdesktop=0", stored: "1", storedDesktop: "1" }), { active: true, store: null, desktop: false, storeDesktop: "0" });
eq("mobile preview ?appui=1 stays the phone layout", d({ search: "?appui=1" }).desktop, false);
eq("Android app never gets the desktop layout", d({ userAgent: "x FomoApp/1.2 Android", search: "?appdesktop=1", storedDesktop: "1" }).desktop, false);
eq("Android bridge never gets the desktop layout", d({ hasBridge: true, storedDesktop: "1" }).desktop, false);
eq("last ?appdesktop wins", appDesktopQuery("?appdesktop=1&appdesktop=0"), "0");
eq("?myappdesktop=1 ignored", appDesktopQuery("?myappdesktop=1"), null);

// --- the inline boot script must make the same decision as resolveAppUi (both classes)
function runBoot(i: AppUiInput): { ui: boolean; desktop: boolean } {
  const added: string[] = [];
  const store: Record<string, string> = {};
  if (i.stored !== null) store["fomo-appui"] = i.stored;
  if (i.storedDesktop != null) store["fomo-appdesktop"] = i.storedDesktop;
  const doc = { documentElement: { classList: { add: (c: string) => added.push(c) } } };
  const ss = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
  new Function("document", "location", "navigator", "sessionStorage", "window", APP_UI_BOOT_SCRIPT)(doc, { search: i.search }, { userAgent: i.userAgent }, ss, i.hasBridge ? { FomoApp: {} } : {});
  return { ui: added.includes("app-ui"), desktop: added.includes("app-desktop") };
}
const scenarios: Partial<AppUiInput>[] = [
  {}, { userAgent: "x FomoApp/1.2 Android" }, { hasBridge: true }, { search: "?appui=1" }, { search: "?a=b&appui=1&c=d" }, { stored: "1" },
  { search: "?appui=0", stored: "1" }, { search: "?appui=0", hasBridge: true }, { search: "?appui=2" }, { search: "?myappui=1" }, { userAgent: "MyFomoApp/1" },
  { search: "?appui=1&appui=0", stored: "1" }, { search: "?appui=0&appui=1" },
  { userAgent: DESK_UA }, { userAgent: DESK_UA, search: "?appui=0" }, { userAgent: DESK_UA, stored: "1" }, { userAgent: "x MyFomoDesktop/1" },
  { search: "?appdesktop=1" }, { search: "?appui=1&appdesktop=1" }, { search: "?appui=1&appdesktop=0", storedDesktop: "1" }, { stored: "1", storedDesktop: "1" },
  { stored: "1", storedDesktop: "0" }, { search: "?appdesktop=1", hasBridge: true }, { userAgent: "x FomoApp/1.2 Android", storedDesktop: "1" }, { search: "?appui=1&appdesktop=2" },
];
for (const s of scenarios) {
  const i = { ...base, ...s };
  const r = resolveAppUi(i);
  eq(`boot script == resolveAppUi ${JSON.stringify(s)}`, runBoot(i), { ui: r.active, desktop: r.desktop });
}
eq("boot script has no backspace chars", APP_UI_BOOT_SCRIPT.includes("\b"), false);

// --- desktop window: keyboard / wheel / drag of the dock
eq("Ctrl+Right / Ctrl+Left: next / previous section", [dockKeyAction({ key: "ArrowRight", ctrlKey: true }), dockKeyAction({ key: "ArrowLeft", ctrlKey: true })], [{ kind: "step", dir: 1 }, { kind: "step", dir: -1 }]);
eq("Cmd+Right works on a Mac", dockKeyAction({ key: "ArrowRight", metaKey: true }), { kind: "step", dir: 1 });
eq("Ctrl+1 ... Ctrl+9 jump", [dockKeyAction({ key: "1", ctrlKey: true }), dockKeyAction({ key: "9", ctrlKey: true })], [{ kind: "jump", index: 0 }, { kind: "jump", index: 8 }]);
eq("Ctrl+0 is not ours (zoom reset)", dockKeyAction({ key: "0", ctrlKey: true }), null);
eq("Alt+Left / Alt+Right stay Back / Forward", [dockKeyAction({ key: "ArrowLeft", altKey: true }), dockKeyAction({ key: "ArrowRight", altKey: true })], [null, null]);
eq("plain arrows, Shift / Alt combinations and other keys are ignored", [dockKeyAction({ key: "ArrowRight" }), dockKeyAction({ key: "ArrowRight", ctrlKey: true, shiftKey: true }), dockKeyAction({ key: "ArrowRight", ctrlKey: true, altKey: true }), dockKeyAction({ key: "r", ctrlKey: true }), dockKeyAction({ key: "3" })], [null, null, null, null, null]);
const STEP = (dir: -1 | 1) => ({ kind: "step", dir }) as const;
eq("dock key: step from a tab", [dockKeyTarget(STEP(1), "/feed")?.id, dockKeyTarget(STEP(-1), "/terminal")?.id, dockKeyTarget(STEP(1), "/en/calendar")?.id], ["chat", "chat", "calculator"]);
eq("dock key: a pushed screen belongs to its tab", [dockKeyTarget(STEP(1), "/chat/room1")?.id, dockKeyTarget(STEP(-1), "/profile")?.id], ["terminal", "settings"]);
eq("dock key: the settings tab is part of the steps (Ctrl+8)", [dockKeyTarget(STEP(1), "/authors")?.id, dockKeyTarget({ kind: "jump", index: 7 }, "/feed")?.id], ["channels", "settings"]);
eq("dock key: calculator follows calendar; Ctrl+5 opens calculator", [dockKeyTarget(STEP(1), "/terminal")?.id, dockKeyTarget(STEP(-1), "/chat")?.id, dockKeyTarget(STEP(1), "/en/calculator")?.id, dockKeyTarget({ kind: "jump", index: 4 }, "/feed")?.id, dockKeyTarget({ kind: "jump", index: 4 }, "/calculator")], ["calendar", "feed", "authors", "calculator", null]);
eq("dock key: no wrap at the ends", [dockKeyTarget(STEP(-1), "/feed"), dockKeyTarget(STEP(1), "/profile")], [null, null]);
eq("dock key: a page of no tab has no neighbours", dockKeyTarget(STEP(1), "/help"), null);
eq("dock key: jump to a tab, not to the open one", [dockKeyTarget({ kind: "jump", index: 5 }, "/feed")?.id, dockKeyTarget({ kind: "jump", index: 0 }, "/feed")], ["authors", null]);
eq("dock key: jump past the dock does nothing", dockKeyTarget({ kind: "jump", index: 9 }, "/feed"), null);
eq("dock key on the terminal site (5 tabs): steps and jumps", [dockKeyTarget(STEP(1), "/terminal", TERMINAL_APP_TABS)?.id, dockKeyTarget({ kind: "jump", index: 2 }, "/terminal", TERMINAL_APP_TABS)?.id, dockKeyTarget({ kind: "jump", index: 3 }, "/terminal", TERMINAL_APP_TABS)?.id, dockKeyTarget({ kind: "jump", index: 4 }, "/terminal", TERMINAL_APP_TABS)?.id], ["calculator", "calendar", "settings", "me"]);
eq("wheel: vertical turns sideways", [dockWheelDelta(0, 100), dockWheelDelta(0, -53), dockWheelDelta(5, 100)], [100, -53, 100]);
eq("wheel: line / page modes are scaled", [dockWheelDelta(0, 3, 1), dockWheelDelta(0, 1, 2)], [72, 400]);
eq("wheel: a sideways gesture is left to the browser", [dockWheelDelta(120, 10), dockWheelDelta(50, 50), dockWheelDelta(0, 0), dockWheelDelta(NaN, 4)], [null, null, null, null]);
eq("drag: a click is not a drag", [isDockDrag(0), isDockDrag(DOCK_DRAG_PX - 1), isDockDrag(DOCK_DRAG_PX), isDockDrag(-40)], [false, false, true, true]);
eq("drag scroll follows the mouse and is clamped", [dockDragScroll(100, 300, 250, 400), dockDragScroll(100, 300, 400, 400), dockDragScroll(380, 300, 100, 400), dockDragScroll(10, 300, 900, 0)], [150, 0, 400, 0]);

// --- Terminal screen helpers
eq("terminal chips start as the favourites: 1м 5м 15м 1ч 4ч Д (the rest is behind the picker)", APP_TERM_TFS, ["1", "5", "15", "60", "240", "D"]);
eq("every chip is a valid chart interval", APP_TERM_TFS.every(isValidInterval), true);
eq("terminal ranges", APP_TERM_RANGES, ["1d", "5d", "1m", "3m", "6m", "ytd", "1y", "5y", "all"]);
eq("pct up (en)", pctLabel(1.236, "en"), "+1.24%");
eq("pct down (ru comma)", pctLabel(-0.4, "ru"), "-0,40%");
eq("pct zero has no sign", pctLabel(0, "en"), "0.00%");
eq("pct rounds to zero without a sign", pctLabel(-0.001, "en"), "0.00%");
eq("pct junk", pctLabel(NaN, "ru"), "—");
eq("pct undefined", pctLabel(undefined, "ru"), "—");
eq("tone up", changeTone(0), "up");
eq("tone down", changeTone(-0.01), "down");
eq("tone unknown", changeTone(undefined), null);
eq("board instrument: exact ticker, any case", pickBoardInstrument<{ id: string; ticker?: string | null }>([{ id: "1", ticker: "SBERP" }, { id: "2", ticker: "sber" }], "SBER")?.id, "2");
eq("board instrument: none", pickBoardInstrument([{ id: "1", ticker: "GAZP" }], "SBER"), null);
eq("board instrument: not a list", pickBoardInstrument({ error: "x" }, "SBER"), null);
eq("board instrument: junk rows", pickBoardInstrument([null, 5, { id: 3, ticker: "SBER" }], "SBER"), null);
eq("ideas link filtered (ru)", ideasHref("ru", "abc 1"), "/feed?instrumentId=abc%201");
eq("ideas link filtered (en)", ideasHref("en", "x"), "/en/feed?instrumentId=x");
eq("ideas link without instrument", ideasHref("cn", null), "/zh/feed");
eq("ideas total", ideasTotal({ data: [], total: 7 }), 7);
eq("ideas total missing", ideasTotal({ data: [] }), null);
eq("ideas total junk", ideasTotal({ total: -1 }), null);
eq("delay note: moex delayed", showDelayNote("moex", true, false), true);
eq("delay note: moex guest", showDelayNote("moex", false, true), true);
eq("delay note: moex realtime user", showDelayNote("moex", false, false), false);
eq("delay note: crypto never", showDelayNote("bybit", true, true), false);

// --- Chat screens (src/lib/app-chat.ts)
const T = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi, 0).getTime();
const CNOW = T(2026, 10, 6, 15, 30);
eq("clock", clockLabel(T(2026, 10, 6, 9, 5)), "09:05");
eq("clock junk", clockLabel("nope"), "");
eq("list time today", listTimeLabel(T(2026, 10, 6, 12, 4), "ru", CNOW), "12:04");
eq("list time yesterday", listTimeLabel(T(2026, 10, 5, 23, 59), "ru", CNOW), "вчера");
eq("list time weekday (2 days ago = Sunday 4 Oct 2026)", listTimeLabel(T(2026, 10, 4, 9, 0), "ru", CNOW), "вс");
eq("list time weekday en", listTimeLabel(T(2026, 10, 4, 9, 0), "en", CNOW), "Sun");
eq("list time older this year", listTimeLabel(T(2026, 9, 20), "ru", CNOW), "20.09");
eq("list time other year", listTimeLabel(T(2025, 12, 31), "ru", CNOW), "31.12.25");
eq("list time empty", listTimeLabel(null, "ru", CNOW), "");
eq("list time junk", listTimeLabel("x", "ru", CNOW), "");
eq("list time future clamps to the clock", listTimeLabel(T(2026, 10, 7, 8, 0), "ru", CNOW), "08:00");
eq("day label today", dayLabel(T(2026, 10, 6, 1), "ru", CNOW), "Сегодня");
eq("day label yesterday", dayLabel(T(2026, 10, 5, 23), "ru", CNOW), "Вчера");
eq("day label date", dayLabel(T(2026, 10, 1), "ru", CNOW), "1 октября");
eq("day label other year", dayLabel(T(2025, 3, 8), "ru", CNOW), "8 марта 2025");
eq("day label en", dayLabel(T(2026, 10, 1), "en", CNOW), "1 October");
eq("day label cn", dayLabel(T(2026, 10, 1), "cn", CNOW), "10月1日");
const sep = withDaySeparators(
  [
    { id: "a", createdAt: new Date(T(2026, 10, 5, 22)).toISOString() },
    { id: "b", createdAt: new Date(T(2026, 10, 5, 23)).toISOString() },
    { id: "c", createdAt: new Date(T(2026, 10, 6, 9)).toISOString() },
  ],
  "ru",
  CNOW,
);
eq("separators: one per day", sep.map((i) => (i.kind === "day" ? `day:${i.label}` : i.key)), ["day:Вчера", "a", "b", "day:Сегодня", "c"]);
eq("separators: empty", withDaySeparators([], "ru", CNOW), []);
const nm = [
  { id: "a", createdAt: new Date(T(2026, 10, 5, 10)).toISOString(), mine: false },
  { id: "b", createdAt: new Date(T(2026, 10, 6, 9)).toISOString(), mine: true },
  { id: "c", createdAt: new Date(T(2026, 10, 6, 10)).toISOString(), mine: false },
  { id: "d", createdAt: new Date(T(2026, 10, 6, 11)).toISOString(), mine: false },
];
eq("separators: «Новые сообщения» sits right above the first unread message", withDaySeparators(nm, "ru", CNOW, "c").map((i) => (i.kind === "msg" ? i.msg.id : i.kind)), ["day", "a", "day", "b", "new", "c", "d"]);
eq("separators: divider above the first message of a day comes after the day pill", withDaySeparators(nm, "ru", CNOW, "b").map((i) => (i.kind === "msg" ? i.msg.id : i.kind)), ["day", "a", "day", "new", "b", "c", "d"]);
eq("separators: no anchor / unknown anchor -> no divider", [withDaySeparators(nm, "ru", CNOW).some((i) => i.kind === "new"), withDaySeparators(nm, "ru", CNOW, "zz").some((i) => i.kind === "new")], [false, false]);
const mark = new Date(T(2026, 10, 6, 9, 30)).toISOString();
eq("first unread: oldest message of somebody else after the marker (mine skipped)", firstUnreadId(nm, mark), "c");
eq("first unread: my own message after the marker is not unread", firstUnreadId([{ id: "m", createdAt: nm[1].createdAt, mine: true }], new Date(T(2026, 10, 6, 8)).toISOString()), null);
eq("first unread: everything read", firstUnreadId(nm, new Date(T(2026, 10, 7)).toISOString()), null);
eq("first unread: never opened (no marker) / junk marker -> no divider", [firstUnreadId(nm, null), firstUnreadId(nm, undefined), firstUnreadId(nm, "nope")], [null, null, null]);
eq("first unread: all unread -> the very first of somebody else", firstUnreadId(nm, new Date(T(2020, 1, 1)).toISOString()), "a");
eq("first unread: deleted messages do not count", firstUnreadId([{ id: "x", createdAt: nm[2].createdAt, mine: false, deleted: true }, nm[3]], mark), "d");
eq("first unread: the marker itself is not after itself", firstUnreadId([{ id: "e", createdAt: mark, mine: false }], mark), null);
eq("dm unread total: muted dialogs do not count", dmUnreadTotal([{ id: "a", unreadCount: 3 }, { id: "b", unreadCount: 2 }, { id: "c", unread: true }], ["b"]), 4);
eq("dm unread total (counts, flags, junk)", [dmUnreadTotal([{ unreadCount: 3 }, { unread: true }, { unread: false }, { unreadCount: 0, unread: true }, { unreadCount: -4 }]), dmUnreadTotal([])], [4, 0]);
eq("badge label reused (99+)", [badgeLabel(100), badgeLabel(7)], ["99+", "7"]);
eq("initials two words", initials("Анна Кравец"), "АК");
eq("initials one word", initials("support"), "SU");
eq("initials empty", initials("  "), "?");
eq("room preview: other author", roomPreviewLine({ userId: "u1", author: "Анна", text: "Я в шорте\n от 68.40" }, "me", "Вы", "Файл"), "Анна: Я в шорте от 68.40");
eq("room preview: my own", roomPreviewLine({ userId: "me", author: "Михаил", text: "ок" }, "me", "Вы", "Файл"), "Вы: ок");
eq("room preview: file only", roomPreviewLine({ userId: "u1", author: "Анна", text: " ", fileName: "a.pdf" }, "me", "Вы", "Файл"), "Анна: \u{1F4CE} a.pdf");
eq("room preview: none", roomPreviewLine(undefined, "me", "Вы", "Файл"), "");
eq("dialog preview: mine", dialogPreviewLine({ text: "привет", senderId: "me" }, "me", "Вы: ", "Файл"), "Вы: привет");
eq("dialog preview: theirs, file", dialogPreviewLine({ text: "", senderId: "u" }, "me", "Вы: ", "Файл"), "\u{1F4CE} Файл");
eq("dialog preview: none", dialogPreviewLine(null, "me", "Вы: ", "Файл"), "");
eq("message html escapes tags", messageHtml('<b>x</b> & "q"'), "&lt;b&gt;x&lt;/b&gt; &amp; &quot;q&quot;");
const richMessage = messageHtml("hi @bob https://a.b/c :gold:");
eq("message html keeps mentions", richMessage.includes('<span class="ac-mention">@bob</span>'), true);
eq("message html keeps a safe link", richMessage.includes('href="https://a.b/c" target="_blank" rel="noopener noreferrer nofollow"'), true);
eq("message html resolves known ticker artwork", richMessage.includes('src="/icons/instruments/gold.svg"'), true);
eq("message html: script is inert", messageHtml("<script>alert(1)</script>").includes("<script"), false);

const conv = (id: string, name: string, last: string | null, upd = "2026-01-01T00:00:00Z") => ({ id, otherUser: { id: "u" + id, displayName: name }, lastMessage: last ? { createdAt: last } : null, updatedAt: upd });
eq(
  "dialogs: newest first",
  sortFilterDialogs([conv("1", "Борис", "2026-10-01T10:00:00Z"), conv("2", "Анна", "2026-10-05T10:00:00Z"), conv("3", "Анатолий", null, "2026-10-03T00:00:00Z")], "", "").map((c) => c.id),
  ["2", "3", "1"],
);
eq("dialogs: search is case-insensitive", sortFilterDialogs([conv("1", "Борис", null), conv("2", "Анна", null)], "АНН", "").map((c) => c.id), ["2"]);

const asset = (slug: string, name: string, cat: string | null, room: string | null, archived = false): AssetItem => ({
  id: "a" + slug,
  name,
  slug,
  chatRoom: room ? { id: room, isArchived: archived } : null,
  category: cat ? { slug: cat, name: cat.toUpperCase() } : null,
});
const assets = [asset("gold", "Золото", "metals", "r1"), asset("silver", "Серебро", "metals", "r2"), asset("hidden", "Скрыт", "metals", "r9", true), asset("oil", "Нефть", "commodities", "r3"), asset("misc", "Прочее", null, "r4"), asset("noroom", "Без чата", "metals", null)];
const cats = groupAssets(assets, "Другое");
eq(
  "assets: grouped by category in first-seen order, hidden rooms dropped",
  cats.map((c) => [c.slug, c.name, c.assets.map((a) => a.slug)]),
  [["metals", "METALS", ["gold", "silver", "noroom"]], ["commodities", "COMMODITIES", ["oil"]], ["other", "Другое", ["misc"]]],
);
const gin = {
  categories: cats,
  privateRooms: [{ id: "p1", name: "Трейдеры", membersCount: 3, isOwner: true }],
  favorites: [{ roomId: "r2", name: "Серебро", isPrivate: false, assetSlug: "silver" }, { roomId: "p1", name: "Трейдеры", isPrivate: true, assetSlug: null }],
  generalRoomId: "g1",
  unread: { r1: 2, r2: 1, g1: 5, r3: 100 } as Record<string, number>,
  notify: new Set(["r1"]),
  openCats: new Set<string>(),
  query: "",
  labels: { general: "Общий чат", favorites: "Избранное", privateGroups: "Приватные группы", other: "Другое" },
  catTitle: (slug: string, name: string) => (CAT_I18N[slug] ? CAT_I18N[slug] : name),
};
const groups = buildRoomGroups(gin);
eq("groups: order (общий чат always first, Избранное, topics, private groups)", groups.map((g) => g.key), ["general", "fav", "cat:metals", "cat:commodities", "cat:other", "private"]);
eq("groups: only topics fold", groups.map((g) => g.collapsible), [false, false, true, true, true, false]);
eq("groups: topics start folded, the count is the rooms that have a chat", groups.filter((g) => g.kind === "cat").map((g) => [g.open, g.count]), [[false, 2], [false, 1], [false, 1]]);
eq("groups: unread of a folded topic is the sum of its rooms", groups.filter((g) => g.kind === "cat").map((g) => g.unread), [3, 100, 0]);
eq("groups: favourites keep the tile of their own group", groups[1].rows.map((r) => [r.id, r.tile, r.fav]), [["r2", "\u{1F947}", true], ["p1", "\u{1F512}", true]]);
eq("groups: general chat has no heading and its unread", [groups[0].title, groups[0].rows[0].id, groups[0].rows[0].unread], [null, "g1", 5]);
eq("groups: bells come from the notify set", groups[2].rows.map((r) => [r.id, r.bell]), [["r1", true], ["r2", false]]);
const opened = buildRoomGroups({ ...gin, openCats: new Set(["metals"]) });
eq("groups: an opened topic", opened.filter((g) => g.kind === "cat").map((g) => g.open), [true, false, false]);
const found = buildRoomGroups({ ...gin, query: "нефт" });
eq("groups: search keeps matching rooms only and opens their topic", found.map((g) => [g.key, g.open, g.rows.map((r) => r.id)]), [["cat:commodities", true, ["r3"]]]);
eq("groups: no match -> no groups", buildRoomGroups({ ...gin, query: "zzzz" }), []);
eq("groups: no favourites, no private groups -> those groups vanish", buildRoomGroups({ ...gin, favorites: [], privateRooms: [] }).map((g) => g.key), ["general", "cat:metals", "cat:commodities", "cat:other"]);
const gm = buildRoomGroups({ ...gin, mentions: { r1: 1, r2: 9, g1: 2 } });
eq("groups: mention marker per row (never more than the unread of that row)", [gm[0].rows[0].mention, gm[2].rows.map((r) => r.mention)], [2, [1, 1]]);
eq("groups: mentions of a folded topic are summed", gm.filter((g) => g.kind === "cat").map((g) => g.mention), [2, 0, 0]);
eq("groups: no mentions given -> none", [groups[0].rows[0].mention, groups[2].mention], [0, 0]);
eq("groups: 99+ cap on a row and on a folded topic", [badgeLabel(groups[3].unread), badgeLabel(buildRoomGroups({ ...gin, unread: { r3: 250 } }).find((g) => g.key === "cat:commodities")!.rows[0].unread)], ["99+", "99+"]);
eq("groups: unknown general id falls back to 'general'", buildRoomGroups({ ...gin, generalRoomId: null, favorites: [] })[0].rows[0].id, "general");

// --- old «Личные» marks and look settings (kept under the old localStorage keys)
eq("old localStorage keys", DM_KEYS, { favorites: "fomo-favorites", pinned: "fomo-pinned-chats", muted: "fomo-muted-chats", bg: "fomo-chat-bg", notif: "fomo-chat-notif", font: "fomo-chat-font-v2" });
eq("toggleId adds and removes", [toggleId(["a"], "b"), toggleId(["a", "b"], "a")], [["a", "b"], ["b"]]);
eq("pin: at most five", [togglePin(["1", "2", "3", "4"], "5"), togglePin(["1", "2", "3", "4", "5"], "6"), togglePin(["1", "2", "3", "4", "5"], "3")], [["1", "2", "3", "4", "5"], ["1", "2", "3", "4", "5"], ["1", "2", "4", "5"]]);
eq("id list parse", [parseIdList('["a","b"]'), parseIdList("nope"), parseIdList('{"a":1}'), parseIdList(null), parseIdList('["a",3,null]')], [["a", "b"], [], [], [], ["a"]]);
const dl = [conv("1", "Борис", "2026-10-05T10:00:00Z"), conv("2", "Анна", "2026-10-04T10:00:00Z"), conv("3", "Вера", "2026-10-03T10:00:00Z"), conv("4", "Глеб", "2026-10-06T10:00:00Z")];
eq("dialogs: pinned first, then starred people, then newest", sortFilterDialogs(dl, "", "", { pinned: ["3"], favorites: ["u2"], muted: [] }).map((c) => c.id), ["3", "2", "4", "1"]);
eq("dialogs: two pinned keep the time order", sortFilterDialogs(dl, "", "", { pinned: ["2", "3"], favorites: [], muted: [] }).map((c) => c.id), ["2", "3", "4", "1"]);
eq("font level parse", [parseFontLevel(null), parseFontLevel(""), parseFontLevel("x"), parseFontLevel("7"), parseFontLevel("99"), parseFontLevel("-3"), parseFontLevel("0")], [1, 1, 1, 7, 10, 0, 0]);
eq("font px: 15 at the default level, 2px per step", [fontPx(1), fontPx(0), fontPx(10), fontPx(50)], [15, 13, 33, 33]);
eq("backgrounds: default has none, ids are unique", [bgCss("default"), bgCss("zzz"), bgCss(null), bgCss("purple").startsWith("linear-gradient"), new Set(CHAT_BGS.map((b) => b.id)).size === CHAT_BGS.length], ["", "", "", true, true]);
eq("pinned banner like the old page", pinnedLine([{ text: "первое", isPinned: true }, { text: "x", isPinned: false }, { text: "", isPinned: true }, { text: "удалено", isPinned: true, isDeleted: true }, { text: "а".repeat(50), isPinned: true }], "Файл"), "первое, \u{1F4CE} Файл, " + "а".repeat(40));
eq("quote draft", quoteDraft("Анна", "привет"), "> Анна: привет\n\n");
eq("room members: unique, newest speaker first", roomMembers([{ user: { id: "a", displayName: "A", avatarUrl: null } }, { user: { id: "b", displayName: "B", avatarUrl: null } }, { user: { id: "a", displayName: "A", avatarUrl: null } }]).map((u) => u.id), ["a", "b"]);

// --- chat route <-> URL
const P = (qs: string) => new URLSearchParams(qs);
eq("route: /chat opens General synchronously", parseChatRoute("/chat", P("")), { seg: "rooms", room: "general", dm: null, with: null, groups: false });
eq("route: repeated dock entry opens General", parseChatRoute("/chat", P("appui=1")).room, "general");
eq("route: localized entry opens General", parseChatRoute("/en/chat", P("")).room, "general");
eq("route: Back can explicitly open the room list", parseChatRoute("/chat", P("seg=rooms")).room, null);
eq("route: ?room=", parseChatRoute("/chat", P("room=abc")), { seg: "rooms", room: "abc", dm: null, with: null, groups: false });
eq("route: /messages is the personal list", parseChatRoute("/messages", P("")).seg, "dms");
eq("route: /en/messages too", parseChatRoute("/en/messages", P("")).seg, "dms");
eq("route: ?conversation= (old link)", parseChatRoute("/messages", P("conversation=c1")), { seg: "dms", room: null, dm: "c1", with: null, groups: false });
eq("route: ?startWith= (old link)", parseChatRoute("/messages", P("startWith=u1")).with, "u1");
eq("route: ?seg=dms", parseChatRoute("/chat", P("seg=dms")).seg, "dms");
eq("route: /rooms/<id> is a private group", parseChatRoute("/rooms/xyz", P("")).room, "xyz");
eq("route: /zh/rooms/<id> too", parseChatRoute("/zh/rooms/xyz", P("")).room, "xyz");
eq("route: the invitation page is not a group", parseChatRoute("/rooms/join", P("")).room, null);
eq("route: ?groups=1", parseChatRoute("/chat", P("groups=1")).groups, true);
eq("query: list", chatQuery({ seg: "rooms" }), "seg=rooms");
eq("query: dms list", chatQuery({ seg: "dms" }), "seg=dms");
eq("query: room", chatQuery({ room: "a b" }), "room=a%20b");
eq("query: dm", chatQuery({ dm: "c1" }), "seg=dms&dm=c1");
eq("query: with", chatQuery({ with: "u1" }), "seg=dms&with=u1");
eq("query: groups", chatQuery({ groups: true }), "groups=1");
eq("query round-trips", ["room=r1", "seg=dms&dm=c1", "groups=1", "seg=dms"].map((q) => chatQuery(parseChatRoute("/chat", P(q)))), ["room=r1", "seg=dms&dm=c1", "groups=1", "seg=dms"]);

// --- full-screen chart: the system Back closes it, the orientation is never forced, the app / browser / old app each get their plan
eq("fs: marker key", FS_HISTORY_KEY, "fomoChartFs");
eq("fs: marker detection", [isFsHistoryState({ fomoChartFs: true }), isFsHistoryState({ fomoChartFs: 1 }), isFsHistoryState({}), isFsHistoryState(null), isFsHistoryState("x"), isFsHistoryState(undefined)], [true, false, false, false, false, false]);
eq("fs: pushed state keeps the router's data", fsPushState({ __NA: true, tree: [1] }), { __NA: true, tree: [1], fomoChartFs: true });
eq("fs: pushed state from junk", [fsPushState(null), fsPushState("s"), fsPushState([1])], [{ fomoChartFs: true }, { fomoChartFs: true }, { fomoChartFs: true }]);
eq("fs: pop to an entry without the marker collapses", collapseOnPop(true, { __NA: true }), true);
eq("fs: pop to a marked entry does not", collapseOnPop(true, { fomoChartFs: true }), false);
eq("fs: pop when not expanded does nothing", [collapseOnPop(false, null), collapseOnPop(false, { a: 1 })], [false, false]);
eq("fs: new app hides the system bars", fullscreenPlan({ native: true, nativeImmersive: true, apiAvailable: true }), { immersive: true, api: false });
eq("fs: old app has only the CSS layer", fullscreenPlan({ native: true, nativeImmersive: false, apiAvailable: true }), { immersive: false, api: false });
eq("fs: browser / PWA uses the Fullscreen API", fullscreenPlan({ native: false, nativeImmersive: false, apiAvailable: true }), { immersive: false, api: true });
eq("fs: browser without the API has only the CSS layer", fullscreenPlan({ native: false, nativeImmersive: false, apiAvailable: false }), { immersive: false, api: false });
// --- the shared video player (src/components/shared/VideoPlayer.tsx): fullscreen path and the overlay's resume state
eq("video fs: app build with the capability -> the native Fullscreen API", videoFullscreenPlan({ native: true, nativeVideoFs: true, apiAvailable: false }), "api");
eq("video fs: old app build -> the in-page overlay even if the WebView claims the API", videoFullscreenPlan({ native: true, nativeVideoFs: false, apiAvailable: true }), "overlay");
eq("video fs: browser / desktop app with the API -> api", videoFullscreenPlan({ native: false, nativeVideoFs: false, apiAvailable: true }), "api");
eq("video fs: browser without the API -> overlay", videoFullscreenPlan({ native: false, nativeVideoFs: false, apiAvailable: false }), "overlay");
eq("video resume: a playing clip keeps time, rate, volume", videoResumeFrom({ currentTime: 12.5, paused: false, ended: false, playbackRate: 1.5, volume: 0.4, muted: false }), { time: 12.5, playing: true, rate: 1.5, volume: 0.4, muted: false });
eq("video resume: paused / ended do not resume playing", [videoResumeFrom({ currentTime: 3, paused: true }).playing, videoResumeFrom({ currentTime: 3, paused: false, ended: true }).playing], [false, false]);
eq("video resume: junk -> a safe start", [videoResumeFrom(null), videoResumeFrom({ currentTime: NaN, playbackRate: 99, volume: -2, muted: "x" })], [{ time: 0, playing: false, rate: 1, volume: 1, muted: false }, { time: 0, playing: false, rate: 4, volume: 0, muted: false }]);
eq("video resume: seek stays inside the clip", [resumeTime(10, 60), resumeTime(100, 60), resumeTime(-5, 60), resumeTime(7, NaN), resumeTime(7, 0)], [10, 59.95, 0, 7, 7]);

{
// --- «Каналы» / «Авторы» screens (src/lib/app-channels.ts)
const NB = " ";
const NOW = Date.UTC(2026, 9, 6, 12, 0, 0);
eq("digits: thousands group with a no-break space", [groupDigits(0), groupDigits(990), groupDigits(1500), groupDigits(12000), groupDigits(1234567)], ["0", "990", `1${NB}500`, `12${NB}000`, `1${NB}234${NB}567`]);
eq("digits: en uses a comma, a fraction keeps two decimals", [groupDigits(12000, "en"), groupDigits(990.5), groupDigits(990.5, "en"), groupDigits(NaN)], ["12,000", "990,50", "990.50", "0"]);
eq("price label", [priceLabel(1500), priceLabel(700, "en")], [`1${NB}500 ₽`, "700 ₽"]);
eq("days label: ru plurals", [1, 2, 4, 5, 11, 12, 21, 30, 365].map((n) => daysLabel(n)), ["1 день", "2 дня", "4 дня", "5 дней", "11 дней", "12 дней", "21 день", "30 дней", "365 дней"]);
eq("days label: en / cn", [daysLabel(1, "en"), daysLabel(30, "en"), daysLabel(30, "cn")], ["1 day", "30 days", "30天"]);
eq("price and period (the bold part of «от …»)", [priceAndPeriod(1500, 30), priceAndPeriod(990, 30, "en"), priceAndPeriod(12000, 365, "cn")], [`1${NB}500 ₽ / 30 дней`, "990 ₽ / 30 days", "12,000 ₽ / 365天"]);
eq("subscribers label", [subscribersLabel(1), subscribersLabel(2), subscribersLabel(5), subscribersLabel(21), subscribersLabel(214), subscribersLabel(-3), subscribersLabel(1, "en"), subscribersLabel(64, "en"), subscribersLabel(7, "cn")], ["1 подписчик", "2 подписчика", "5 подписчиков", "21 подписчик", "214 подписчиков", "0 подписчиков", "1 subscriber", "64 subscribers", "7 位订阅者"]);
eq("ideas label", [ideasLabel(1), ideasLabel(3), ideasLabel(12), ideasLabel(1, "en"), ideasLabel(2, "en")], ["1 идея", "3 идеи", "12 идей", "1 idea", "2 ideas"]);
eq("period name of a tariff", [periodName(30), periodName(90), periodName(365), periodName(14), periodName(30, "en"), periodName(365, "cn")], ["Месяц", "Квартал", "Год", "14 дней", "Month", "一年"]);
eq("rating text", [ratingText(6.4), ratingText("7.86"), ratingText(5), ratingText(null), ratingText(undefined), ratingText("x")], ["6.4", "7.9", "5.0", "0.0", "0.0", "0.0"]);
eq("end date: the card's «до 4 ноября»", [endDateLabel("2026-11-04T10:00:00", "ru", NOW), endDateLabel("2026-11-04T10:00:00", "en", NOW), endDateLabel("2026-11-04T10:00:00", "cn", NOW)], ["4 ноября", "Nov 4", "11月4日"]);
eq("end date: another year is spelled out, junk is empty", [endDateLabel("2027-01-15T10:00:00", "ru", NOW), endDateLabel("2027-01-15T10:00:00", "en", NOW), endDateLabel("junk"), endDateLabel(null), endDateLabel("")], ["15 января 2027", "Jan 15, 2027", "", "", ""]);
eq("days left", [daysLeft("2026-10-09T12:00:00Z", NOW), daysLeft("2026-10-09T13:00:00Z", NOW), daysLeft("2026-10-01T00:00:00Z", NOW), daysLeft("junk", NOW), daysLeft(null, NOW)], [3, 4, 0, 0, 0]);
eq("status pill: own > active > pending > buy", [channelStatus({ own: true, endDate: "2026-11-04", pending: true }).kind, channelStatus({ own: false, endDate: "2026-11-04", pending: true }), channelStatus({ own: false, pending: true }).kind, channelStatus({ own: false }).kind, channelStatus({ own: false, endDate: "" }).kind], ["own", { kind: "active", endDate: "2026-11-04" }, "pending", "buy", "buy"]);

const idx = buildSubIndex([
  { id: "s1", type: "paid", tariffId: "c1", endDate: "2026-11-04T00:00:00Z", telegramNotify: true, author: { id: "a1" } },
  { id: "s1b", type: "paid", tariffId: "c1", endDate: "2026-12-04T00:00:00Z", author: { id: "a1" } },
  { id: "s2", type: "paid", tariffId: null, endDate: "2026-10-30T00:00:00Z", author: { id: "a2" } },
  { id: "f1", type: "free", tariffId: null, endDate: null, author: { id: "a3" } },
  { id: "bad" },
  null,
] as unknown);
const chOf = (id: string, author: string) => ({ id, author: { id: author } });
eq("subscriptions: own channel, longest end date wins", channelSubEnd(idx, chOf("c1", "a1")), "2026-12-04T00:00:00Z");
eq("subscriptions: the old author-wide one covers every channel of the author", [channelSubEnd(idx, chOf("c9", "a2")), channelSubEnd(idx, chOf("c9", "a1")), channelSubEnd(idx, chOf("c9", "zz"))], ["2026-10-30T00:00:00Z", "", ""]);
eq("subscriptions: telegram row of a channel", idx.subByChannel.get("c1"), { id: "s1b", telegramNotify: false, planId: null });
eq("authors: followed (free) or paid", [isSubscribedToAuthor(idx, "a1"), isSubscribedToAuthor(idx, "a2"), isSubscribedToAuthor(idx, "a3"), isSubscribedToAuthor(idx, "a4")], [true, true, true, false]);
eq("subscriptions: junk input", [buildSubIndex(null).follows.size, buildSubIndex("x").paidByChannel.size], [0, 0]);
eq("pending payments are the PENDING ones of a channel", [...pendingChannelIds([{ status: "PENDING", tariffId: "c3" }, { status: "CONFIRMED", tariffId: "c4" }, { status: "PENDING", tariffId: null }, null])], ["c3"]);

eq("exchange years: a bare number becomes the sentence", [yearsOnExchangeText("8"), yearsOnExchangeText("8 лет"), yearsOnExchangeText("12"), yearsOnExchangeText("3 года"), yearsOnExchangeText("1"), yearsOnExchangeText("21"), yearsOnExchangeText(" 5  лет ")], ["8 лет на бирже", "8 лет на бирже", "12 лет на бирже", "3 года на бирже", "1 год на бирже", "21 год на бирже", "5 лет на бирже"]);
eq("exchange years: en / cn", [yearsOnExchangeText("1", "en"), yearsOnExchangeText("8 years", "en"), yearsOnExchangeText("8", "cn")], ["1 year on the exchange", "8 years on the exchange", "8年交易经验"]);
eq("exchange years: free text stays as written, empty is empty", [yearsOnExchangeText("с 2019 года"), yearsOnExchangeText("более 5 лет"), yearsOnExchangeText(""), yearsOnExchangeText(null), yearsOnExchangeText("   "), yearsOnExchangeText("x".repeat(60)).length], ["с 2019 года", "более 5 лет", "", "", "", 40]);
eq("author line: specialization · experience", [authorSubline(["Фьючерсы", "сырьё"], "8 лет на бирже"), authorSubline([], "8 лет на бирже"), authorSubline(["Нефть"], ""), authorSubline([], ""), authorSubline(["Нефть"], "12 лет на бирже", "Москва")], ["Фьючерсы, сырьё · 8 лет на бирже", "8 лет на бирже", "Нефть", "", "Нефть · Москва · 12 лет на бирже"]);
eq("specialization codes -> labels (unknown as typed)", specLabels(["trader", "custom", ""], (k) => `[${k}]`), ["[feed2.spec.trader]", "custom"]);

const mkCh = (id: string, name: string, author: string, rating: number, price: number, subs: number, extra: Partial<ChannelItem> = {}): ChannelItem => ({ id, slug: null, name, description: null, price, durationDays: 30, subscribersCount: subs, author: { id: author, displayName: author, avatarUrl: null, rating }, ...extra });
const chans = [
  mkCh("c1", "Нефть и газ", "Анна Кравец", 7.8, 1500, 214, { description: "Разбор Brent", instruments: [{ id: "i1", name: "Нефть", ticker: "BRX6" }] }),
  mkCh("c2", "Индекс и фьючерсы", "Михаил", 6.4, 990, 37, { slug: "indeks", instruments: [{ id: "i2", name: "IMOEXF", ticker: "IMOEXF" }] }),
  mkCh("c3", "Акции РФ", "Дмитрий Орлов", 5.1, 700, 64),
];
eq("channel search: name, author, description, tag, slug", [filterChannels(chans, "нефть").map((c) => c.id), filterChannels(chans, "михаил").map((c) => c.id), filterChannels(chans, "brent").map((c) => c.id), filterChannels(chans, "#imoexf").map((c) => c.id), filterChannels(chans, "indeks").map((c) => c.id), filterChannels(chans, "  ").length, filterChannels(chans, "zzz").length], [["c1"], ["c2"], ["c1"], ["c2"], ["c2"], 3, 0]);
eq("channel sort: subscribers / rating / price, both ways", [sortChannels(chans, "subscribers", "desc").map((c) => c.id), sortChannels(chans, "rating", "asc").map((c) => c.id), sortChannels(chans, "price", "desc").map((c) => c.id), sortChannels(chans, "price", "asc").map((c) => c.id)], [["c1", "c3", "c2"], ["c3", "c2", "c1"], ["c1", "c2", "c3"], ["c3", "c2", "c1"]]);
eq("sorting does not touch the input", chans.map((c) => c.id), ["c1", "c2", "c3"]);
eq("channel tags: ticker, else name; no duplicates", [channelTags({ instruments: [{ id: "1", name: "Нефть", ticker: "BRX6" }, { id: "2", name: "газ" }, { id: "3", name: "газ" }, { id: "4", name: "  " }] }), channelTags({})], [["#BRX6", "#газ"], []]);
eq("instrument filter and the instrument list", [channelsWithInstrument(chans, "i2").map((c) => c.id), channelsWithInstrument(chans, "").length, channelInstruments(chans).map((i) => i.id)], [["c2"], 3, ["i1", "i2"]]);
eq("emoji of a channel is stable", [channelEmoji("c1") === channelEmoji("c1"), channelEmoji("c1").length > 0], [true, true]);
eq("top-3 ranks need three channels", [[...topChannelRanks(chans)].map(([id, r]) => `${id}:${r}`), topChannelRanks(chans.slice(0, 2)).size], [["c1:1", "c3:2", "c2:3"], 0]);

const mkAu = (id: string, name: string, rating: number, extra: Partial<AuthorItem> = {}): AuthorItem => ({ id, displayName: name, avatarUrl: null, fomoId: `${id}x`, rating, ideasCount: 1, subscribersCount: 1, bio: null, createdAt: "2025-01-01T00:00:00Z", ...extra });
const auths = [
  mkAu("a1", "Анна Кравец", 7.8, { specializations: ["analyst"], bio: "нефть и газ", createdAt: "2025-01-01T00:00:00Z", ideasCount: 12, subscribersCount: 342 }),
  mkAu("a2", "Михаил", 6.4, { role: "OWNER", specializations: ["trader"], exchangeExperience: "8", createdAt: "2025-03-01T00:00:00Z", ideasCount: 9, subscribersCount: 128 }),
  mkAu("a3", "Дмитрий Орлов", 5.1, { createdAt: "2025-02-01T00:00:00Z", ideasCount: 4, subscribersCount: 86 }),
  mkAu("a4", "Вера Лис", 4.3, { createdAt: "2025-04-01T00:00:00Z", ideasCount: 2, subscribersCount: 51 }),
];
eq("author search: name, #id, bio, specialization text", [filterAuthors(auths, "анна").map((a) => a.id), filterAuthors(auths, "#a3x").map((a) => a.id), filterAuthors(auths, "нефть").map((a) => a.id), filterAuthors(auths, "трейдер", (a) => (a.specializations ?? []).map((s) => (s === "trader" ? "Трейдер" : s)).join(" ")).map((a) => a.id), filterAuthors(auths, "").length], [["a1"], ["a3"], ["a1"], ["a2"], 4]);
eq("author sort: rating / date / popularity / ideas", [sortAuthors(auths, "rating", "desc").map((a) => a.id), sortAuthors(auths, "createdAt", "desc").map((a) => a.id), sortAuthors(auths, "subscribersCount", "asc").map((a) => a.id), sortAuthors(auths, "ideasCount", "desc").map((a) => a.id)], [["a1", "a2", "a3", "a4"], ["a4", "a2", "a3", "a1"], ["a4", "a3", "a2", "a1"], ["a1", "a2", "a3", "a4"]]);
eq("author podium: owner first, then top three by rating", [[...authorPodium(auths)].map(([id, r]) => `${id}:${r}`), authorPodium(auths.slice(0, 2)).size], [["a2:0", "a1:1", "a3:2", "a4:3"], 0]);

eq("paths: channel by slug or id, author by #id or user id", [channelPath({ id: "c1", slug: null }), channelPath({ id: "c2", slug: "my chan" }), channelSlugOrId({ id: "c2", slug: "abc" }), authorPath({ id: "u1", fomoId: "nevrotrader" }), authorPath({ id: "u1", fomoId: null })], ["/channels/c1", "/channels/my%20chan", "abc", "/authors/nevrotrader", "/profile/u1"]);
eq("route params: decoded, a bad escape stays as typed", [safeDecode("a%20b"), safeDecode("100%"), safeDecode(undefined), safeDecode(["x"])], ["a b", "100%", "", "x"]);
eq("grant days: whole days 1..3650 only", [validGrantDays("30"), validGrantDays(1), validGrantDays(3650), validGrantDays(0), validGrantDays(3651), validGrantDays("1.5"), validGrantDays(""), validGrantDays("x")], [30, 1, 3650, null, null, null, null, null]);
eq("receipt: images up to 10 MB", [receiptProblem({ type: "image/png", size: 1000 }), receiptProblem({ type: "application/pdf", size: 1000 }), receiptProblem({ type: "image/jpeg", size: 11 * 1024 * 1024 }), receiptProblem({ type: "image/jpeg", size: 10 * 1024 * 1024 })], [null, "type", "size", null]);

// --- the channel / author screens carry their own bar; the forms of the old site keep the header
eq("header hidden: channels list, a channel, authors list, an author, a user page", ["/channels", "/en/channels", "/channels/c1", "/channels/some-slug", "/authors", "/authors/nevrotrader", "/zh/profile/u1"].map(appHeaderHidden), [true, true, true, true, true, true, true]);
eq("header shown: create / edit forms, deeper paths", ["/channels/create", "/channels/edit", "/channels/edit/c1", "/profile/u1/x", "/channelsx", "/authorsx"].map(appHeaderHidden), [false, false, false, false, false, false]);
eq("dock: a user's page lights «Авторы», the own profile stays «Профиль»", [activeAppTab("/profile/u1"), activeAppTab("/en/profile/u1"), activeAppTab("/profile"), activeAppTab("/authors/x"), activeAppTab("/channels/c1")], ["authors", "authors", "me", "authors", "channels"]);
}

// --- the Профиль tab: the design's profile screen and the screens pushed from it
{
  eq("profile: the own profile and the subscriptions page have their own bar (no compact header)", ["/profile", "/en/profile", "/zh/profile", "/subscriptions", "/en/subscriptions"].map(appHeaderHidden), [true, true, true, true, true]);
  eq("profile: the dock lights «Профиль» for /profile, /payments, /subscriptions", [activeAppTab("/profile"), activeAppTab("/payments"), activeAppTab("/subscriptions"), activeAppTab("/en/profile")], ["me", "me", "me", "me"]);
  eq("screens: ?tab= of the old page keeps opening the same thing", ["profile", "finance", "subs", "ideas", "rooms", "notifications", "security", "app"].map((tab) => parseProfileScreen("/profile", tab)), ["edit", "finance", "subs", "ideas", "rooms", "notifications", "security", "app"]);
  eq("screens: no tab / junk / prototype keys fall back to the list", [parseProfileScreen("/profile", null), parseProfileScreen("/profile", ""), parseProfileScreen("/profile", "nope"), parseProfileScreen("/profile", "constructor"), parseProfileScreen("/profile", ["finance"])], ["home", "home", "home", "home", "home"]);
  eq("screens: /subscriptions is the channels-and-subscriptions screen, locale prefix ignored", [parseProfileScreen("/subscriptions", null), parseProfileScreen("/en/subscriptions", "finance"), parseProfileScreen("/zh/profile", "ideas")], ["subs", "subs", "ideas"]);
  eq("screens: urls (locale, tab, the ?appui preview flag rides along)", [profileHref("ru", "home"), profileHref("ru", "finance"), profileHref("en", "edit"), profileHref("cn", "notifications", { appui: "1" }), profileHref("ru", "home", { appui: "1" }), profileHref("ru", "subs", { appui: "" })], ["/profile", "/profile?tab=finance", "/en/profile?tab=profile", "/zh/profile?tab=notifications&appui=1", "/profile?appui=1", "/profile?tab=subs"]);
  eq(
    "screens: url -> screen round-trips for every screen",
    (["edit", "finance", "subs", "ideas", "rooms", "notifications", "inbox", "security", "app"] as const).map((sc) => parseProfileScreen("/profile", new URLSearchParams(profileHref("ru", sc).split("?")[1]).get("tab"))),
    ["edit", "finance", "subs", "ideas", "rooms", "notifications", "inbox", "security", "app"],
  );
  eq("screens: the «Уведомления» list is /profile?tab=inbox (the settings stay ?tab=notifications); Back from it is the profile list", [profileHref("ru", "inbox"), profileHref("en", "inbox", { appui: "1" }), parentHref("/profile", "?tab=inbox"), parentHref("/en/profile", "?tab=inbox&appui=1")], ["/profile?tab=inbox", "/en/profile?tab=inbox&appui=1", "/profile", "/profile"]);
  eq("hero: third line joins the non-empty parts with a dot", [heroLine(["Фьючерсы, сырьё", "Москва", "8 лет"]), heroLine(["", null, "Москва"]), heroLine([undefined, "  ", ""]), heroLine([" Трейдер ", "Казань"])], ["Фьючерсы, сырьё · Москва · 8 лет", "Москва", "", "Трейдер · Казань"]);
  eq("hero: rating tile and avatar initial", [ratingLabel(6.4), ratingLabel("7.84"), ratingLabel(null), ratingLabel("abc"), avatarInitial("михаил"), avatarInitial("  "), avatarInitial(null)], ["★ 6.4", "★ 7.8", "★ 0.0", "★ 0.0", "М", "?", "?"]);
  eq("specializations: labels in the form's order, unknown dropped", [profileSpecLabels(["algotrader", "trader", "x"], (k) => k.replace("profile2.spec", "")), profileSpecLabels(null, (k) => k), SPECIALIZATIONS.map((s) => s.value)], [["Trader", "Algotrader"], [], ["trader", "analyst", "investor", "scalper", "algotrader"]]);
  eq("«Финансы» badge: pending sales that carry a receipt", [pendingSalesCount([{ status: "PENDING", receiptUrl: "u" }, { status: "PENDING", receiptUrl: null }, { status: "CONFIRMED", receiptUrl: "u" }, { status: "PENDING", receiptUrl: "v" }]), pendingSalesCount([]), pendingSalesCount(null)], [2, 0, 0]);
  eq("row counters: 0 / junk show nothing", [countValue(4), countValue(0), countValue(-1), countValue(NaN), countValue("3"), countValue(2.9)], ["4", "", "", "", "", "2"]);
  eq("idea sub line: votes, age, archive mark", [ideaSubLine(23, "2 ч", null), ideaSubLine(0, "только что", "в архиве"), ideaSubLine(NaN, "", null)], ["❤️ 23 · 2 ч", "❤️ 0 · только что · в архиве", "❤️ 0"]);
  eq("quiet hours: minutes <-> HH:MM", [minToTime(0), minToTime(1380), minToTime(480), minToTime(1439), minToTime(-5), minToTime(1440), timeToMin("07:30"), timeToMin("24:00"), timeToMin("7:30"), timeToMin("23:59")], ["00:00", "23:00", "08:00", "23:59", "00:00", "00:00", 450, null, null, 1439]);
  eq("quiet hours picker: every hour, plus the stored odd value in order", [quietTimeOptions(480).length, quietTimeOptions(485).includes(485), quietTimeOptions(485).indexOf(485), quietTimeOptions(485).length, quietTimeOptions(9999).length], [24, true, 9, 25, 24]);
  eq("time zones: the stored zone is always offered", [quietZones("Europe/Moscow").includes("Europe/Moscow"), quietZones("Mars/Olympus")[0], quietZones(null).length > 20], [true, "Mars/Olympus", true]);
  eq(
    "notification settings on the terminal site: system + terminal alerts only",
    [notifEventsFor(true, [{ id: "mention" }, { id: "system" }, { id: "price_alert" }, { id: "dm" }, { id: "line_alert" }, { id: "calendar_reminder" }]).map((e) => e.id), notifEventsFor(false, [{ id: "mention" }, { id: "system" }]).map((e) => e.id)],
    [["system", "price_alert", "line_alert", "calendar_reminder"], ["mention", "system"]],
  );
}


// --- the Android Back button (window.FomoBack): path -> parent, the history ledger, the priority of the rules
{
  eq("back: pushed screens go one level up", [parentHref("/ideas/42", ""), parentHref("/ideas/new", ""), parentHref("/feed/some-slug", ""), parentHref("/ideas/42/edit", "")], ["/feed", "/feed", "/feed", "/ideas/42"]);
  eq("back: channels and authors", [parentHref("/channels/7", ""), parentHref("/channels/create", ""), parentHref("/channels/edit/7", ""), parentHref("/authors/zed", ""), parentHref("/profile/u1", "")], ["/channels", "/channels", "/channels/7", "/authors", "/authors"]);
  eq("back: chat thread -> the list, a dialog -> the dialogs list", [parentHref("/chat", "?room=r1"), parentHref("/chat", "?seg=dms&dm=c1"), parentHref("/chat", "?with=u9"), parentHref("/chat", "?groups=1"), parentHref("/chat/btc", ""), parentHref("/rooms/g1", ""), parentHref("/rooms/join/tok", ""), parentHref("/messages", "?conversation=c1"), parentHref("/messages", "")], ["/chat", "/chat?seg=dms", "/chat?seg=dms", "/chat", "/chat", "/chat", "/chat", "/chat?seg=dms", null]);
  eq("back: profile sub-screens -> the profile list", [parentHref("/profile", "?tab=finance"), parentHref("/profile", "?tab=notifications&appui=1"), parentHref("/subscriptions", ""), parentHref("/payments", ""), parentHref("/profile", ""), parentHref("/profile", "?tab=zzz")], ["/profile", "/profile", "/profile", "/profile", null, null]);
  eq("back: section roots have no parent", [parentHref("/feed", ""), parentHref("/chat", ""), parentHref("/chat", "?seg=dms"), parentHref("/calendar", ""), parentHref("/channels", ""), parentHref("/authors", ""), parentHref("/terminal", ""), parentHref("/", ""), parentHref("/help", "")], [null, null, null, null, null, null, null, null, null]);
  eq("back: the calculator is a dock tab (no parent), pushed over the terminal only with ?from=terminal", [parentHref("/calculator", ""), parentHref("/en/calculator", ""), parentHref("/calculator", "?from=terminal"), parentHref("/calculator", "?appui=1")], [null, null, "/terminal", null]);
  eq("back target: the calculator is a root tab (home section), pushed over the terminal when it came from the card", [backTarget("/calculator", "", false), backTarget("/calculator", "", true), backTarget("/calculator", "?from=terminal", true)], [{ href: "/feed", level: "home" }, { href: "/terminal", level: "home" }, { href: "/terminal", level: "up" }]);
  eq("calculator has its own bar (no compact header)", ["/calculator", "/en/calculator", "/zh/calculator"].map(appHeaderHidden), [true, true, true]);
  eq("calculator header: lookalike paths keep the header", ["/calculatorx"].map(appHeaderHidden), [false]);
  eq("back: other pages", [parentHref("/terminal/features", ""), parentHref("/instruments/category/crypto", ""), parentHref("/instruments/btc", ""), parentHref("/instruments", "")], ["/terminal", "/instruments", "/instruments", null]);
  eq("back: the locale prefix is ignored", [parentHref("/en/ideas/42", ""), parentHref("/zh/channels/7", ""), parentHref("/en/chat", "?room=r1")], ["/feed", "/channels", "/chat"]);
  eq("back target: up from a pushed screen, home from a section root, nothing at home", [backTarget("/ideas/1", "", false), backTarget("/calendar", "", false), backTarget("/chat", "?seg=dms", false), backTarget("/feed", "", false), backTarget("/", "", false)], [{ href: "/feed", level: "up" }, { href: "/feed", level: "home" }, { href: "/feed", level: "home" }, null, null]);
  eq("back target on the terminal site: home is the terminal", [backHome(true), backHome(false), backTarget("/profile", "", true), backTarget("/terminal", "", true), backTarget("/profile", "?tab=notifications", true)], ["/terminal", "/feed", { href: "/terminal", level: "home" }, null, { href: "/profile", level: "up" }]);
  eq("back target: the main site's terminal is a section, a legal page too", [backTarget("/terminal", "", false), backTarget("/help", "", false), backTarget("/en/calendar", "", false)], [{ href: "/feed", level: "home" }, { href: "/feed", level: "home" }, { href: "/feed", level: "home" }]);
  eq("back href: locale prefix and the preview flags are put back", [backHrefFor("/feed", "ru", ""), backHrefFor("/feed", "en", "?appui=1"), backHrefFor("/chat?seg=dms", "cn", "?room=x&appui=1&appdesktop=1"), backHrefFor("/profile", "ru", "?tab=finance")], ["/feed", "/en/feed?appui=1", "/zh/chat?seg=dms&appui=1&appdesktop=1", "/profile"]);

  eq("ledger: index of a state (junk-safe)", [entryIndex(null), entryIndex("x"), entryIndex({}), entryIndex({ [BACK_INDEX_KEY]: 3 }), entryIndex({ [BACK_INDEX_KEY]: -2 }), entryIndex({ [BACK_INDEX_KEY]: "4" }), entryIndex({ [BACK_INDEX_KEY]: 2.9 })], [0, 0, 0, 3, 0, 0, 2]);
  eq("ledger: a push is one past the current entry, a replace keeps it", [nextEntryIndex("push", { [BACK_INDEX_KEY]: 2 }, {}), nextEntryIndex("push", null, null), nextEntryIndex("replace", { [BACK_INDEX_KEY]: 2 }, { appChat: 1 }), nextEntryIndex("replace", { [BACK_INDEX_KEY]: 2 }, { [BACK_INDEX_KEY]: 5 }), nextEntryIndex("replace", null, {})], [3, 1, 2, 5, 0]);
  eq("ledger: the index is written into plain objects only", [withEntryIndex({ appChat: 1 }, 2), withEntryIndex(null, 2), withEntryIndex([1], 2), withEntryIndex("s", 2)], [{ appChat: 1, [BACK_INDEX_KEY]: 2 }, null, null, null]);
  eq("ledger: a step back needs an in-app entry behind and a real history", [canStepBack({ [BACK_INDEX_KEY]: 1 }, 3), canStepBack({ [BACK_INDEX_KEY]: 1 }, 1), canStepBack({}, 5), canStepBack(null, 5)], [true, false, false, false]);
  eq("marked screens: chat thread, profile screen", [isMarkedScreenState({ appChat: 1 }), isMarkedScreenState({ appProf: 1 }), isMarkedScreenState({ __NA: true }), isMarkedScreenState(null)], [true, true, false, false]);

  const snap = (over: Partial<Parameters<typeof planBack>[0]> = {}) => ({ layers: 0, overlay: false, fullscreen: false, state: {}, historyLength: 1, target: null as ReturnType<typeof backTarget>, ...over });
  const idea = backTarget("/ideas/1", "", false);
  const cal = backTarget("/calendar", "", false);
  eq("planBack: a sheet is closed first, then an overlay, then the full-screen chart", [planBack(snap({ layers: 1, overlay: true, fullscreen: true, target: idea })), planBack(snap({ overlay: true, fullscreen: true, target: idea })), planBack(snap({ fullscreen: true, target: idea }))], ["layer", "overlay", "fullscreen"]);
  eq("planBack: a deep screen with an in-app entry behind it steps back", planBack(snap({ target: idea, state: { [BACK_INDEX_KEY]: 2 }, historyLength: 4 })), "history");
  eq("planBack: a deep screen opened from a notification (no entry behind) goes to its parent", [planBack(snap({ target: idea, state: {}, historyLength: 1 })), planBack(snap({ target: idea, state: {}, historyLength: 6 }))], ["parent", "parent"]);
  eq("planBack: a marked screen (chat thread) steps back even without a ledger", planBack(snap({ target: backTarget("/chat", "?room=1", false), state: { appChat: 1 }, historyLength: 2 })), "history");
  eq("planBack: a section root goes to the home section whatever the history is", [planBack(snap({ target: cal, state: { [BACK_INDEX_KEY]: 3 }, historyLength: 9 })), planBack(snap({ target: cal }))], ["home", "home"]);
  eq("planBack: home does nothing (the app minimises)", [planBack(snap()), planBack(snap({ state: { [BACK_INDEX_KEY]: 4 }, historyLength: 9 }))], ["none", "none"]);

  resetBackLayers();
  const closed: string[] = [];
  const offA = registerBackLayer(() => closed.push("a"));
  const offB = registerBackLayer(() => closed.push("b"));
  const offFs = registerBackLayer(() => closed.push("fs"), "screen");
  eq("layers: counted per kind, the last registered is closed first", [backLayerCount("sheet"), backLayerCount("screen"), closeTopBackLayer("sheet"), closed.join("")], [2, 1, true, "b"]);
  offB();
  eq("layers: an unregistered layer is gone", [backLayerCount("sheet"), closeTopBackLayer("sheet"), closed.join("")], [1, true, "ba"]);
  offA();
  eq("layers: nothing left -> false, the screen layer is separate", [closeTopBackLayer("sheet"), closeTopBackLayer("screen"), closed.join("")], [false, true, "bafs"]);
  offFs();
  const stuck = registerBackLayer(() => {});
  for (let i = 0; i < 3; i++) closeTopBackLayer("sheet");
  eq("layers: one that ignores Back three times is left alone (Back never gets stuck)", [backLayerCount("sheet"), closeTopBackLayer("sheet")], [0, false]);
  stuck();
  const throwing = registerBackLayer(() => {
    throw new Error("boom");
  });
  eq("layers: a failing close handler does not break Back", closeTopBackLayer("sheet"), true);
  throwing();
  resetBackLayers();
}

// --- self-heal: the Android app's <html> must carry app-ui (AppUiGuard)
{
  const APP_UA = "Mozilla/5.0 (Linux; Android 13) Chrome/130 Mobile Safari/537.36 FomoApp/1.0.3 Android";
  eq("app-ui class missing in the Android app (UA marker): heal", appUiClassMissing(false, APP_UA, false), true);
  eq("app-ui class missing in the Android app (bridge only): heal", appUiClassMissing(false, "Mozilla/5.0 Chrome/130", true), true);
  eq("class present: nothing to do", appUiClassMissing(true, APP_UA, true), false);
  eq("ordinary browser / PWA / desktop shell: never forced", [appUiClassMissing(false, "Mozilla/5.0 Chrome/130", false), appUiClassMissing(false, "Mozilla/5.0 FomoDesktop/1.0 Windows", false)], [false, false]);
}

if (fails) {
  console.log(`\n${fails} FAILED`);
  process.exit(1);
}
console.log("\nall ok");

// --- swipe between the dock sections
eq("swipe: a clear sideways move counts", [isTabSwipe(-120, 10), isTabSwipe(60, -20), isTabSwipe(-56, 0)], [true, true, true]);
eq("swipe: short / diagonal moves do not", [isTabSwipe(-40, 5), isTabSwipe(-100, 90), isTabSwipe(55, 0)], [false, false, false]);
eq("swipe axis: sideways / vertical / undecided", [swipeAxis(14, 3), swipeAxis(4, -18), swipeAxis(5, 4), swipeAxis(-30, 28)], ["h", "v", null, "v"]);
eq("swipe: left goes to the next tab, right to the previous", [swipeTargetTab("/feed", "", 1)?.id, swipeTargetTab("/terminal", "", -1)?.id, swipeTargetTab("/terminal", "", 1)?.id], ["chat", "chat", "calendar"]);
eq("swipe: no wrap at the ends", [swipeTargetTab("/feed", "", -1), swipeTargetTab("/profile", "", 1)], [null, null]);
eq("swipe: calculator follows calendar and precedes authors", [swipeTargetTab("/terminal", "", 1)?.id, swipeTargetTab("/chat", "", -1)?.id, swipeTargetTab("/calculator", "", -1)?.id, swipeTargetTab("/en/calculator", "", 1)?.id], ["calendar", "feed", "calendar", "authors"]);
eq("swipe: the calculator with a query (?from=terminal) is a pushed screen: no swipe", [swipeTargetTab("/calculator", "?from=terminal", 1), swipeTargetTab("/calculator", "?from=terminal", -1)], [null, null]);
eq("swipe on the terminal site: terminal <-> calculator, the settings tab is skipped, then the profile", [swipeTargetTab("/terminal", "", 1, TERMINAL_APP_TABS)?.id, swipeTargetTab("/calculator", "", 1, TERMINAL_APP_TABS)?.id, swipeTargetTab("/profile", "", -1, TERMINAL_APP_TABS)?.id, swipeTargetTab("/terminal", "", -1, TERMINAL_APP_TABS)], ["calculator", "me", "calculator", null]);
eq("swipe: the settings tab is skipped", swipeTargetTab("/channels", "", 1)?.id, "me");
eq("swipe: not from a pushed screen, a query screen or a deep page", [swipeTargetTab("/chat/room1", "", 1), swipeTargetTab("/profile", "?tab=finance", -1), swipeTargetTab("/ideas/123", "", 1)], [null, null, null]);
eq("swipe: locale prefix is ignored", swipeTargetTab("/en/feed", "", 1)?.id, "chat");
// --- the web terminal toolbar in the app UI: a wide window with a mouse only
eq("app toolbar: wide window + mouse in the app UI", appTopToolbar({ appUi: true, width: 1500, finePointer: true }), true);
eq("app toolbar: 900 is wide enough, 899 is not", [appTopToolbar({ appUi: true, width: 900, finePointer: true }), appTopToolbar({ appUi: true, width: 899, finePointer: true })], [true, false]);
eq("app toolbar: a phone / a touch tablet keeps the phone-style header", [appTopToolbar({ appUi: true, width: 412, finePointer: false }), appTopToolbar({ appUi: true, width: 1200, finePointer: false })], [false, false]);
eq("app toolbar: the desktop window of the app shows it whatever the pointer reports", [appTopToolbar({ appUi: true, width: 1200, finePointer: false, desktopUi: true }), appTopToolbar({ appUi: true, width: 600, finePointer: false, desktopUi: true })], [true, false]);
eq("app toolbar: never outside the app UI (the site has its own toolbar)", appTopToolbar({ appUi: false, width: 1500, finePointer: true, desktopUi: true }), false);
// --- the phone version of the new look (src/lib/app-mac.ts)
eq("mac: five tabs in the design's order", MAC_TABS.map((x) => x.id), ["term", "list", "tools", "alerts", "profile"]);
eq("mac: tab actions", MAC_TABS.map((x) => macTabAction(x.id)), ["screen:term", "screen:list", "sheet:tools", "alerts", "profile"]);
eq("mac: the lit tab", [macActiveTab("term", false), macActiveTab("list", false), macActiveTab("list", true), macActiveTab("term", true)], ["term", "list", "tools", "tools"]);
eq("mac: icon key of a ticker / a futures contract / unknown", [macIconKey("BR"), macIconKey("brx6"), macIconKey("NGZ26"), macIconKey("USDRUBF"), macIconKey("SBER")], ["BR", "BR", "NG", "USDRUBF", null]);
eq("mac: gradient is stable per ticker", macGradFor("SBER"), macGradFor("SBER"));
eq("mac: sparkline needs two points", [sparkPath([1]), sparkPath(undefined), sparkPath([1, 2, NaN]).startsWith("M0.0 22.0L60.0 2.0")], ["", "", true]);
eq("mac: sparkline goes up for a rising series", sparkPath([1, 2, 3]), "M0.0 22.0L30.0 12.0L60.0 2.0");
eq("mac: pill colours", [macTone("up").fg, macTone("down").fg, macTone(null).fg], ["#2E7D55", "#B8473F", "#6e6e73"]);
const wl = [{ ticker: "BR", dataTicker: "BRZ6", n: "Нефть Брент" }, { ticker: "SBER", dataTicker: "SBER", n: "Сбербанк" }];
eq("mac: filter by ticker / name / data ticker / empty", [filterWatch(wl, "sb", (i) => i.n).length, filterWatch(wl, "нефть", (i) => i.n).length, filterWatch(wl, "brz", (i) => i.n).length, filterWatch(wl, " ", (i) => i.n).length, filterWatch(wl, "zzz", (i) => i.n).length], [1, 1, 1, 2, 0]);
eq("mac: header title", [macTitle("BR", "Нефть Brent"), macTitle("BRZ6", "BR Dec-26 · BRZ6"), macTitle("SBER", "SBER Сбер"), macTitle("X", "")], ["BR · Нефть Brent", "BRZ6 · BR Dec-26", "SBER Сбер", "X"]);

eq("settings has its own dock tab", activeAppTab("/settings"), "settings");
eq("settings root and sections", [parseProfileScreen("/settings", null), parseProfileScreen("/settings", "notifications"), parseProfileScreen("/settings", "security")], ["app", "notifications", "security"]);
eq("settings section Back returns to settings", parentHref("/settings", "?tab=notifications"), "/settings");
