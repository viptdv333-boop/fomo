"use client";

import dynamic from "next/dynamic";
import { validChartDraft, type ChartIdeaDraft } from "@/lib/chart/publish";

import { publishLiveQuote } from "@/lib/chart/live-quotes";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { useSession } from "next-auth/react";
import { ChartEngine } from "@/lib/chart/engine";
import { DARK_THEME, LIGHT_THEME, type Candle, type ChartType } from "@/lib/chart/types";
import { formatPrice, intervalToMs } from "@/lib/chart/format";
import { useT } from "@/lib/i18n/client";
import { IndicatorsController } from "@/lib/chart/indicators/controller";
import AlgoBotMonitor from './AlgoBotMonitor';
import AlgoBotStatusPanel from './AlgoBotStatusPanel';
import MathForecastMonitor from './MathForecastMonitor';
import { DrawingsController } from "@/lib/chart/drawings/controller";
import { setDrawingUserStyle } from "@/lib/chart/drawings/tools";
import { AlertsLayer } from "@/lib/chart/alerts-layer";
import AlertQuickEdit from "./AlertQuickEdit";
import { IndicatorAlertDialog, IndicatorAlertToasts, useIndicatorAlerts } from "./IndicatorAlerts";
import { updateIndAlert } from "@/lib/chart/indicator-alerts";
import { EventsLayer } from "@/lib/chart/events-layer";
import { RollMarkersLayer } from "@/lib/chart/roll-markers-layer";
import { useCalPrefs } from "@/lib/calendar/prefs";
import CalendarRemindersHost from "@/components/chart/calendar/CalendarRemindersHost";
import { OrderFlowClient } from "@/lib/chart/orderflow/client";
import { AlgoClient } from "@/lib/chart/algopack/client";
import type { AlgoNeed } from "@/lib/chart/algopack/store";
import { delayedNow } from "@/lib/chart/algopack/delayed";
import { fxMarketOpen } from "@/lib/forex-meta";
import { getIndicatorDef } from "@/lib/chart/indicators/registry";
import { AnchoredVwapLayer } from "@/lib/chart/orderflow/avwap-layer";
import { VpLayer } from "@/lib/chart/orderflow/vpro-layer";
import { FLOW_DRAWING_TOOLS, FLOW_INDICATOR_IDS } from "@/lib/chart/orderflow/types";
import IndicatorsDialog from "@/components/chart/IndicatorsDialog";
import IndicatorLegend from "@/components/chart/IndicatorLegend";
import AppMacSheet from "@/components/chart/AppMacSheet";
import ChartWindows, { WindowFrame, useWindowsGeometry } from "@/components/chart/ChartWindows";
import type { WsWindow } from "@/lib/chart/windows-layout";
import { composeWindows } from "@/lib/chart/windows-shot";
import AlertsDialog, { type AlertDraft } from "@/components/chart/AlertsDialog";
import { useAlerts, type AlertsApi } from "@/components/chart/useAlerts";
import DrawingToolbar from "@/components/chart/DrawingToolbar";
import { appDisplayScale } from "@/lib/app-display-scale";
import DrawingStyleBar from "@/components/chart/DrawingStyleBar";
import DrawingSettingsDialog from "@/components/chart/DrawingSettingsDialog";
import TopToolbar, { CHART_TYPES, type ToggleKey, type TopToolbarProps } from "@/components/chart/TopToolbar";
import BottomBar, { type RangeId } from "@/components/chart/BottomBar";
import { ngContinuousRank, continuousDay } from "@/lib/continuous-futures";
import RightPanel, { type PanelTab } from "@/components/chart/RightPanel";
import type { AppChartHandle, AppChartState, AppChip } from "@/components/chart/app-bridge";
import { useAppTopToolbar } from "@/components/app/useAppUi";
import InstrumentSearchDialog from "@/components/chart/InstrumentSearchDialog";
import ReplayControls, { useReplay } from "@/components/chart/ReplayControls";
import ChartContextMenu, { type ChartMenuState } from "@/components/chart/ChartContextMenu";
import ChartSettingsDialog, { type SettingsTab } from "@/components/chart/ChartSettingsDialog";
import PriceScaleMenu from "@/components/chart/PriceScaleMenu";
import ScaleSettingsButton from "@/components/chart/ScaleSettingsButton";
import ShortcutsDialog from "@/components/chart/ShortcutsDialog";
import CompareLegend, { type CompareItem } from "@/components/chart/CompareLegend";
import { useChartSettings } from "@/components/chart/useChartSettings";
import { DESIGN_PATHS, DrawIcon, IND_ICONS, panelTabIcon, ui } from "@/components/chart/icons";
import { CS_ICONS } from "@/components/chart/icons-cs";
import { aggregateCandles, formatInterval, intervalPlan, isSecondsInterval, isValidInterval, secondsIntervalMs, secondsSupported, usableInterval } from "@/lib/chart/intervals";
import { BybitTradeStream, foldTrades, type StreamState } from "@/lib/chart/seconds-feed";
import { BinanceTradeStream } from "@/lib/chart/binance-stream";
import { MoexSecondsFeed, useMoexSeconds } from "@/lib/chart/moex-seconds-client";
import { fetchSecondsPage } from "@/lib/chart/seconds-history-client";
import { SecondsAgg, type SecReason, type SecSnapshot } from "@/lib/moex-seconds";
import { setMoexSeconds } from "@/lib/chart/timeframes";
import { openChannel, type Channel } from "@/lib/chart/account-sync";
import { listenDrawingSync } from "@/lib/chart/drawing-sync-events";
import { getSocket } from "@/lib/socket";
import { KIND_DRAWINGS, KIND_INDICATORS, KIND_PREFS, drawingsKey as drawingsAccountKey, fitDrawings, isEmptyDrawings, isEmptyIndicators, paneKey } from "@/lib/chart/sync-logic";
import { cleanCandles } from "@/lib/chart/candles";
import { hasInstrumentDrag, readInstrumentDrag } from "@/lib/chart/instrument-dnd";
import { aggregateTail, tailRefreshQueue, snapshotTail, preserveLoadedLive } from "@/lib/chart/live-tail";
import { gateQuote, isIntraday, keepLive, liveTarget, mergeQuote, quoteDelayed, quoteMoment, remember, retryDelayMs, secondsBasis, type LiveMemo } from "@/lib/chart/live-bar";
import { candleKey, clockLabel, freshness, peekBars, readBars, readHistory, writeBars, writeHistory, type BarsResult } from "@/lib/chart/candle-cache";
import { useOnline } from "@/lib/offline/useOnline";
import { DEFAULT_PREFS, parsePrefs, sanitizePrefs, shownInterval, type Prefs } from "@/lib/chart/prefs";
import { composeTheme, normalizeSettings, resolveZone, settingsToEngine } from "@/lib/chart/settings";
import type { ChartLayoutData, ChartTemplateData } from "@/lib/chart/templates";
import { isTransformedType, type HeadLegend, type ScaleMode } from "@/lib/chart/types";
import type { ChartSyncHub } from "@/lib/chart/sync";
import { saveBlobAsFile, saveDataUrlAsFile } from "@/lib/save-file";
import { adHocInstrument, exchangeLabel, findInstrument, instName, type TerminalInstrument } from "@/lib/terminal-data";
import "@/components/chart/terminal-v3.css";
import { ensureMacFont, useMacSkin } from "@/lib/chart/mac-skin";

const ChartPublishDialog = dynamic(() => import("./ChartPublishDialog"), { ssr: false });

export type { ChartSource } from "@/lib/terminal-data";
import type { ChartSource } from "@/lib/terminal-data";

interface SharedChartControls {
  toolbar: TopToolbarProps;
  bottom: ReactNode;
  drawings: DrawingsController;
  indicators: IndicatorsController;
  alertsApi: AlertsApi;
  calendarZone: string;
  getEngine: () => ChartEngine | null;
  appActions: AppChartHandle;
  appState: AppChartState;
}
type ChartControlsRef = { current: SharedChartControls | null };

interface Props {
  mobileInstruments?: TerminalInstrument[];
  ticker: string;
  source: ChartSource;
  name?: string;
  onSelectSymbol?: (inst: TerminalInstrument) => void;
  /** Native symbol drops are local to their explicit target, even when selection sync is enabled. */
  onDropSymbol?: (inst: TerminalInstrument) => void;
  onWorkspaceReady?: (controller: IndicatorsController | null) => void;
  syncSymbols?: boolean;
  controlsId?: string;
  onControls?: (id: string, controls: ChartControlsRef | null) => void;
  onControlsChanged?: () => void;
  sharedControls?: boolean;
  /* multi-chart layouts: a pane of a grid has no side panel and keeps its own preferences */
  embedded?: boolean;
  /** Hide the side panel only (the main pane of a multi-chart grid). */
  compact?: boolean;
  storageId?: string;
  /** false while another pane of the grid is the active one: hotkeys ignore this chart. */
  active?: boolean;
  /** Extra toolbar content (the layout picker). */
  toolbarExtra?: ReactNode;
  hub?: ChartSyncHub;
  /** Interval forced by the layout while intervals are synced. */
  syncInterval?: string | null;
  onIntervalChange?: (id: string) => void;
  /** App-only terminal page: the page draws the top bar, the timeframe chips, the range row and the tool row itself, so the chart hides its own toolbar / bottom bar / phone nav. */
  appPage?: boolean;
  /** App-only terminal page: filled with the chart's actions (open indicators / alerts / settings ...). */
  appHandle?: MutableRefObject<AppChartHandle | null>;
  /** App-only terminal page: told about the interval, the data delay and the badge counts. */
  onAppState?: (s: AppChartState) => void;
  /** App-only terminal page, chart full screen: own toolbar + bottom bar, no phone nav / right panel; `appFullLead` (the close button) goes first in the toolbar. The same chart instance keeps running across the switch. */
  appFull?: boolean;
  appFullLead?: ReactNode;
  /** App terminal page on a wide window (the web top toolbar is shown): the toolbar's «full screen» takes the page's chart to ITS full screen layer. */
  appExpand?: () => void;
  /** App terminal page, phone version of the new look (design "FOMO Terminal Mobile"): rounded cards on the canvas, the page draws the chips row and the bottom sheet of tools / indicators comes from here. */
  appMac?: boolean;
  /** Told about the engine of this chart (null when it goes away): a chart window lets the indicator windows linked to it follow it. */
  onEngine?: (engine: ChartEngine | null) => void;
  /** A chart window: a new number opens the instrument search of this chart (the window's title, a window that was just made a chart). */
  searchSignal?: number;
  /** The search was opened for that signal (the parent forgets it, so a remounted window does not open it again). */
  onSearchHandled?: () => void;
}

const PREFS_KEY = "fomo-chart-prefs-v1";
const INDICATORS_KEY = "fomo-chart-indicators";
const drawingsKey = (source: string, ticker: string) => `fomo-chart-drawings:${source}:${ticker}`;
const LOCALES: Record<string, string> = { ru: "ru-RU", en: "en-US", cn: "zh-CN" };
const MSK_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;
/** the background load of older history stops here (the exchange may have more: scrolling to the left keeps loading it) */
const HISTORY_CAP = 150_000;

function loadPrefs(key: string = PREFS_KEY, fallbackKey?: string): Prefs {
  try {
    const raw = localStorage.getItem(key) ?? (fallbackKey ? localStorage.getItem(fallbackKey) : null);
    return parsePrefs(raw);
  } catch {}
  return DEFAULT_PREFS;
}

/** the ?panel= deep link is applied once per page load */
let panelParamUsed = false;

/** Drawings of a symbol that are saved without a chart showing it (a layout applied to another symbol). */
function saveDrawingsFor(source: string, ticker: string, json: string) {
  const key = drawingsKey(source, ticker);
  const ch = openChannel({ kind: KIND_DRAWINGS, key: drawingsAccountKey(source, ticker), lsKey: key, current: () => "", apply: () => {}, isEmpty: isEmptyDrawings, emptyJson: "", fit: fitDrawings });
  ch.changed(json);
  ch.dispose();
}

function lsGet(key: string): string {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}
function lsSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

/** Why the klines API could not serve a symbol (keyed providers): shown instead of «Нет данных». */
type ProviderError = "limit" | "plan" | "network" | "key" | "symbol";

/** Spot FX facts of a /api/klines answer: who served the bars, what the volume is, a proxy instrument (metals). */
interface FxInfo {
  provider: string;
  volumeKind: string;
  proxy?: string;
}

async function fetchCandles(source: string, ticker: string, interval: string, limit: number, to?: number, adjusted = false): Promise<BarsResult> {
  if (source === "moex" && isSecondsInterval(interval)) {
    const page = await fetchSecondsPage(ticker, interval, limit, to, undefined, adjusted);
    return { candles: page.candles, tzMin: 0, delayed: undefined, fx: undefined, err: undefined, historyExhausted: page.exhausted, historyState: page.state };
  }
  let url = `/api/klines?source=${source}&ticker=${encodeURIComponent(ticker)}&interval=${interval}&limit=${limit}`;
  if (source === "moex" && ngContinuousRank(ticker)) url += `&backadjust=${adjusted ? 1 : 0}`;
  if (to) url += `&to=${to}`;
  const res = await fetch(url, to === undefined ? { cache: "no-store" } : undefined);
  if (!res.ok && source === "moex" && ngContinuousRank(ticker)) throw new Error("Continuous history unavailable");
  if (!res.ok) return { candles: [] as Candle[], tzMin: 0, delayed: undefined as boolean | undefined, fx: undefined as FxInfo | undefined, err: undefined as ProviderError | undefined };
  const j = await res.json();
  const rows: any[] = Array.isArray(j) ? j : j.candles ?? [];
  // isFinite(null) is true and null reads as 0: a bar with a null open used to get through and was drawn as a solid body
  // from its close down to the bottom of the pane (the scale only follows high / low). Repair or drop such bars here.
  const candles = cleanCandles(
    rows
      .filter((d) => d && typeof d === "object")
      .map((d) => ({ t: d.timestamp, o: d.open, h: d.high, l: d.low, c: d.close, v: d.volume }) as Candle),
    source === "moex" && !!ngContinuousRank(ticker) && adjusted,
  );
  // `delayed`: the newest bars are the 15-minute delayed ISS ones (no real-time tail was added); absent for scroll-back pages
  const fx: FxInfo | undefined = typeof j.provider === "string" ? { provider: j.provider, volumeKind: String(j.volumeKind ?? "none"), proxy: typeof j.proxy === "string" ? j.proxy : undefined } : undefined;
  // The keyed provider says why a chart is empty: the request limit is used up, the instrument is not in the plan, the provider does not answer
  // the providers of the user's own key (Twelve Data, Databento) add «the key is not accepted» and «no such symbol»
  const err: ProviderError | undefined = j.error === "limit" || j.error === "plan" || j.error === "network" || j.error === "key" || j.error === "symbol" ? j.error : undefined;
  return { candles, tzMin: typeof j.serverTzOffsetMin === "number" ? j.serverTzOffsetMin : 0, delayed: typeof j.delayed === "boolean" ? j.delayed : undefined, fx, err, resolved: typeof j.ticker === "string" ? j.ticker : undefined, adjustmentBoundary: typeof j.adjustmentBoundary === "string" ? j.adjustmentBoundary : undefined };
}

/** Bars of any interval: finer candles are fetched and merged on the client when the API has no such interval. */
async function fetchBars(source: string, ticker: string, interval: string, limit: number, to?: number, adjusted = false) {
  const plan = intervalPlan(interval, source);
  // second bars have no history: nothing to ask the server for, they are built live from the trade stream (seconds-feed.ts)
  if (plan.live && source !== "moex") return { candles: [] as Candle[], tzMin: 0, delayed: undefined as boolean | undefined, fx: undefined as FxInfo | undefined, err: undefined as ProviderError | undefined };
  if (plan.live) return fetchCandles(source, ticker, interval, limit, to, adjusted);
  if (plan.ratio === 1) return fetchCandles(source, ticker, plan.base, limit, to, adjusted);
  const r = await fetchCandles(source, ticker, plan.base, Math.min(limit * plan.ratio, 3000), to, adjusted);
  return { candles: aggregateCandles(r.candles, plan.ms), tzMin: r.tzMin, delayed: r.delayed, fx: r.fx, err: r.err, resolved: r.resolved, adjustmentBoundary: r.adjustmentBoundary };
}

/**
 * Idle warm-up of the terminal (the tab host calls it after the other screens have been pre-mounted): the last opened symbol's bars go from IndexedDB into
 * memory and a fresh answer is stored, so the chart opens from bars that are minutes old and without waiting for the database. Silent, bounded to one symbol.
 */
export async function warmLastSymbolBars(): Promise<void> {
  try {
    const last = JSON.parse(localStorage.getItem("fomo-terminal-last-v1") || "null") as { source?: unknown; dataTicker?: unknown } | null;
    if (!last || typeof last.source !== "string" || typeof last.dataTicker !== "string") return;
    if (last.source === "moex" && ngContinuousRank(last.dataTicker)) return;
    const iv = loadPrefs().interval;
    if (isSecondsInterval(iv)) return;
    await readBars(candleKey(last.source, last.dataTicker, iv, 600));
    const fresh = await fetchBars(last.source, last.dataTicker, iv, 600);
    if (fresh.candles.length > 0) await writeBars(last.source, last.dataTicker, iv, 600, fresh);
  } catch {
    /* offline / a hiccup: the stored bars stay */
  }
}

const COMPARE_COLORS = ["#f5a623", "#e91e63", "#9c27b0", "#00bcd4", "#8bc34a", "#ff5722"];

interface CompareState {
  id: string;
  source: string;
  ticker: string;
  label: string;
  color: string;
  mode: "percent" | "own";
  visible: boolean;
  loading?: boolean;
  failed?: boolean;
}

const RANGE_DAYS: Partial<Record<RangeId, number>> = { "1d": 1, "5d": 5, "1m": 30, "3m": 91, "6m": 182, "1y": 365, "5y": 1826 };

export default function TradingChart({ ticker, source, name, onSelectSymbol, onDropSymbol, onWorkspaceReady, syncSymbols, controlsId, onControls, onControlsChanged, sharedControls, embedded, compact, storageId, active, toolbarExtra, hub, syncInterval, onIntervalChange, appPage, appHandle, onAppState, appFull, appFullLead, appExpand, appMac, onEngine, searchSignal, onSearchHandled, mobileInstruments }: Props) {
  const { t, locale } = useT();
  const prefsKey = storageId ? `${PREFS_KEY}:${storageId}` : PREFS_KEY;
  const indKey = storageId ? `${INDICATORS_KEY}:${storageId}` : INDICATORS_KEY;
  /** A chart window was clicked last: the hotkeys go to that chart, not to this one (null: this chart). */
  const [focusWin, setFocusWin] = useState<string | null>(null);
  const windowControls = useRef(new Map<string, ChartControlsRef>());
  const ownControlsRef = useRef<SharedChartControls | null>(null);
  const [, setControlsRevision] = useState(0);
  const refreshControls = useCallback(() => setControlsRevision((n) => n + 1), []);
  const registerControls = useCallback((id: string, value: ChartControlsRef | null) => {
    if (value) windowControls.current.set(id, value);
    else windowControls.current.delete(id);
    setControlsRevision((n) => n + 1);
  }, []);
  useEffect(() => {
    if (!controlsId || !onControls) return;
    onControls(controlsId, ownControlsRef);
    return () => onControls(controlsId, null);
  }, [controlsId, onControls]);
  const onEngineRef = useRef(onEngine);
  onEngineRef.current = onEngine;
  const activeRef = useRef(active !== false);
  activeRef.current = active !== false && focusWin === null;
  const wrapRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  /** The chart area (between the toolbar and the bottom bar): the price chart and the extra windows are tiles in it. */
  const areaRef = useRef<HTMLDivElement>(null);
  const [favoritesHost, setFavoritesHost] = useState<HTMLDivElement | null>(null);
  const engineRef = useRef<ChartEngine | null>(null);
  const shiftRef = useRef({ tzMs: 0, displayShiftMs: 0, offsetMs: 0 });
  const genRef = useRef(0);
  /** "source|ticker|interval" of the bars that are on the chart now ("" until the first load): the live updates wait for it. */
  const dataKeyRef = useRef("");
  /** Last displayed series survives Activity sleep; a waking engine paints it before any I/O. */
  const sleepingBars = useRef<{ key: string; res: BarsResult; stored: number | null } | null>(null);
  /** the last quote drawn into the newest bar (the server's refresh of that bar keeps its price) */
  const liveMemoRef = useRef<LiveMemo | null>(null);
  /** Actual real-time trade already drawn, scoped to this symbol / interval. */
  const realtimeTailRef = useRef({ key: "", at: 0 });
  /** the live poll of the current chart: called when new bars were put on the chart, so the newest bar gets the live price at once */
  const livePokeRef = useRef<((key: string) => void) | null>(null);
  const streamPokeRef = useRef<((key: string) => void) | null>(null);
  const liveSeedRef = useRef("");
  /** failed live loads in a row for the chart key (the pause before the next try grows) */
  const retryRef = useRef(0);
  const retryKeyRef = useRef("");
  const loadingHistory = useRef(false);

  const [drawings] = useState(() => new DrawingsController(() => activeRef.current));
  const [indicators] = useState(() => new IndicatorsController());
  const [alertsLayer] = useState(() => new AlertsLayer());
  const [eventsLayer] = useState(() => new EventsLayer());
  const [rollLayer] = useState(() => new RollMarkersLayer());
  const [calPrefs, updateCalPrefs] = useCalPrefs();
  const [avwapLayer] = useState(() => new AnchoredVwapLayer(indicators));
  const [vpLayer] = useState(() => new VpLayer(indicators));
  const alertsApi = useAlerts();

  // read from the local mirror in the very first render (the chart is client only): the toolbar and the interval are right from the first paint, no flash of the defaults
  const [prefs, setPrefs] = useState<Prefs>(() => (typeof window === "undefined" ? DEFAULT_PREFS : loadPrefs(prefsKey, storageId ? PREFS_KEY : undefined)));
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [empty, setEmpty] = useState(false);
  /** why a keyed-provider chart is empty (limit / plan / network), null: no reason given */
  const [emptyWhy, setEmptyWhy] = useState<ProviderError | null>(null);
  /** bumped to reload the bars of a keyed-provider chart that was empty because of a limit / outage (the server keeps its own cooldown: a retry is free) */
  const [reloadTick, setReloadTick] = useState(0);
  /** MOEX bars up to the 15-minute delay of the public ISS (no online feed for this requester) */
  const [candlesDelayed, setCandlesDelayed] = useState(false);
  /** the live quote itself is the public delayed one (any interval, daily bars included) */
  const [quoteDelayedMark, setQuoteDelayedMark] = useState(false);
  /** when the bars on the chart were stored, while they are the stored ones (a live answer replaces them and clears this): drives the «Данные на HH:MM» badge */
  const [storedAt, setStoredAt] = useState<number | null>(null);
  const online = useOnline();
  /** live seconds: the state of the trade stream (null on every other interval) */
  const [secState, setSecState] = useState<StreamState | null>(null);
  const [secSource, setSecSource] = useState<"algopack" | "tinkoff" | null>(null);
  /** live seconds: the first trade has opened a bar */
  const [secBars, setSecBars] = useState(false);
  /** MOEX seconds: what to tell instead of / next to the bars (i18n key): loading, no trades in the last hour, the server's refusal */
  const [secMsg, setSecMsg] = useState<string | null>(null);
  /** MOEX seconds exist for this viewer (the server's answer; null = not known yet) */
  const moexSec = useMoexSeconds(source);
  const { data: authSession, status: sessionStatus } = useSession();
  const sessionUserId = (authSession?.user as { id?: string } | undefined)?.id;
  /** spot FX: provider / volume kind of the bars on the chart (drives the "no exchange volume" badge) */
  const [fxInfo, setFxInfo] = useState<FxInfo | null>(null);
  const [adjustmentBoundary, setAdjustmentBoundary] = useState<string | null>(null);
  const [autoScale, setAutoScale] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const onSearchHandledRef = useRef(onSearchHandled);
  onSearchHandledRef.current = onSearchHandled;
  useEffect(() => {
    if (!searchSignal) return;
    setSearchOpen(true);
    onSearchHandledRef.current?.();
  }, [searchSignal]);
  const [indOpen, setIndOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [alertDraft, setAlertDraft] = useState<AlertDraft | null>(null);
  const [indCount, setIndCount] = useState(0);
  const [toolsOpen, setToolsOpen] = useState(false);
  /** New look (phone): the bottom sheet «Инструменты и индикаторы» (null = closed) and the indicator chips of the price pane that the page shows above the chart. */
  const [macSheet, setMacSheet] = useState<"tools" | "inds" | null>(null);
  const [macChips, setMacChips] = useState<AppChip[]>([]);
  const [mobilePanel, setMobilePanel] = useState(false);
  const [isDesktop, setIsDesktop] = useState(true);
  // app UI on a wide window with a mouse: the web terminal's own top toolbar (the same component) instead of the phone-style header of the page
  const appTb = useAppTopToolbar() && !!appPage && !appFull;
  const [hasSelection, setHasSelection] = useState(false);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [rangeBusy, setRangeBusy] = useState(false);
  const [menu, setMenu] = useState<ChartMenuState | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  /* chart settings (gear dialog), price scale menu, compare, shortcuts */
  const csApi = useChartSettings();
  const cs = csApi.settings;
  const [siteDark, setSiteDark] = useState(false);
  const [engineReady, setEngineReady] = useState(false);
  const [csOpen, setCsOpen] = useState(false);
  const [csTab, setCsTab] = useState<SettingsTab>("symbol");
  const [scaleMenu, setScaleMenu] = useState<{ x: number; y: number; paneId: string; anchor?: boolean } | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [gotoSignal, setGotoSignal] = useState(0);
  const [offsetMs, setOffsetMs] = useState(0);
  const [transformBox, setTransformBox] = useState(0);
  const [compares, setCompares] = useState<CompareState[]>([]);
  const [comparePick, setComparePick] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const compareData = useRef(new Map<string, Candle[]>());
  const compareShift = useRef(new Map<string, number>());
  const compareList = useRef<CompareState[]>([]);
  const compareExtending = useRef(new Set<string>());
  const extendComparesRef = useRef<() => void>(() => {});
  const csRef = useRef(csApi);
  csRef.current = csApi;
  const logMigrated = useRef(false);

  const instrument: TerminalInstrument = findInstrument(source, ticker) ?? adHocInstrument(source, ticker);
  const continuous = source === "moex" && ngContinuousRank(ticker) !== null;
  const adjusted = continuous && prefs.backAdjust;
  const [chainDay, setChainDay] = useState(continuousDay);
  useEffect(() => {
    if (!continuous) return;
    const check = () => setChainDay(continuousDay());
    check();
    const timer = setInterval(check, 1000);
    return () => clearInterval(timer);
  }, [continuous]);

  /* saved preferences */
  useEffect(() => {
    setPrefs(loadPrefs(prefsKey, storageId ? PREFS_KEY : undefined));
    setPrefsLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const update = useCallback(
    (patch: Partial<Prefs>) => {
      setPrefs((p) => {
        const next = { ...p, ...patch };
        lsSet(prefsKey, JSON.stringify(next));
        return next;
      });
    },
    [prefsKey]
  );

  /* the preferences follow the account: local copy first, then the newer of the two wins (see lib/chart/account-sync.ts) */
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const prefsChan = useRef<Channel | null>(null);
  useEffect(() => {
    if (!prefsLoaded) return;
    const ch = openChannel({
      kind: KIND_PREFS,
      key: paneKey(storageId),
      lsKey: prefsKey,
      current: () => JSON.stringify(prefsRef.current),
      apply: (json) => {
        try {
          const next = sanitizePrefs(JSON.parse(json));
          prefsRef.current = next;
          setPrefs(next);
        } catch {}
      },
      isEmpty: () => false,
      emptyJson: JSON.stringify(DEFAULT_PREFS),
    });
    prefsChan.current = ch;
    // /terminal?panel=calendar (the old /calendar address, a calendar reminder link): open the calendar tab of the right panel once the
    // account copy of the preferences has been applied, so it is not overwritten by it
    void ch.start().then(() => {
      if (embedded || appPage || panelParamUsed) return;
      let want: string | null = null;
      try {
        want = new URLSearchParams(window.location.search).get("panel");
      } catch {}
      if (want !== "calendar") return;
      panelParamUsed = true;
      if (window.matchMedia("(min-width: 768px)").matches) update({ panelOpen: true, panelTab: "calendar" });
      else {
        update({ panelTab: "calendar" });
        setMobilePanel(true);
      }
    });
    return () => {
      prefsChan.current = null;
      ch.dispose();
    };
  }, [prefsLoaded, prefsKey, storageId]);
  useEffect(() => {
    if (prefsLoaded) prefsChan.current?.changed(JSON.stringify(prefs));
  }, [prefs, prefsLoaded]);

  /* the layout forces one interval on all charts while intervals are synced */
  useEffect(() => {
    if (prefsLoaded && syncInterval && syncInterval !== prefs.interval) update({ interval: syncInterval });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncInterval, prefsLoaded]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const on = () => setIsDesktop(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  /* indicators must be recomputed after every change of the candles */
  const refreshInd = useCallback(() => {
    try {
      indicators.refresh();
    } catch {}
  }, [indicators]);

  const getEngine = useCallback(() => engineRef.current, []);

  /* extra windows with indicators (not in the panes of a multi-chart grid, not on bars built from the candles) */
  const [winBroken, setWinBroken] = useState(false);
  /** A chart (the price chart: null, or a chart window) was clicked: the keyboard goes to it and a new indicator window is linked to it. */
  const focusChart = useCallback(
    (id: string | null) => {
      indicators.setFocusChart(id ?? "main");
      const chart = indicators.focusedChart();
      setFocusWin(chart === "main" ? null : chart);
    },
    [indicators],
  );
  /** «The chart of N indicator windows was closed: they follow the price chart now» (a few seconds). */
  const [winNotice, setWinNotice] = useState<number | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = indicators.subscribeNotice((n) => {
      setWinNotice(n);
      clearTimeout(timer);
      timer = setTimeout(() => setWinNotice(null), 6000);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [indicators]);
  const winGeo = useWindowsGeometry(indicators, areaRef, !embedded && !compact && engineReady && !winBroken);
  const chartsEmpty = !!winGeo.ws && !winGeo.ws.wins.some(w => w.id === "main" || w.kind === "chart");
  const [emptyDrop, setEmptyDrop] = useState(false);
  useEffect(() => { const clear=()=>setEmptyDrop(false);window.addEventListener("dragend",clear);return()=>window.removeEventListener("dragend",clear); }, []);
  useEffect(() => indicators.subscribeLayout(() => {
    const id = indicators.focusedChart();
    setFocusWin(id === "main" ? null : id);
  }), [indicators]);
  useEffect(() => {
    if (!engineReady) return;
    onWorkspaceReady?.(indicators);
    return () => onWorkspaceReady?.(null);
  }, [engineReady, indicators, onWorkspaceReady]);
  const pickWindowSymbol = (id: string, inst: TerminalInstrument) => {
    indicators.setChartSymbol(id, inst.source, inst.dataTicker);
    if (syncSymbols) onSelectSymbol?.(inst);
  };
  /* new look (phone): the indicators of the price pane as chips above the chart (a coloured dot + the name), kept in step with the list */
  useEffect(() => {
    if (!appMac) return;
    const read = () => {
      const n = engineRef.current?.getCandles().length ?? 0;
      const next: AppChip[] = [];
      for (const inst of indicators.list()) {
        if (indicators.paneOf(inst.uid) !== "main") continue;
        const info = indicators.legendInfo(inst.uid, Math.max(0, n - 1));
        if (!info) continue;
        next.push({ uid: inst.uid, title: info.title, color: info.items.find((it) => it.color)?.color ?? null, visible: inst.visible });
      }
      setMacChips((prev) => (prev.length === next.length && prev.every((p, i) => p.uid === next[i].uid && p.title === next[i].title && p.color === next[i].color && p.visible === next[i].visible) ? prev : next));
    };
    read();
    return indicators.subscribe(read);
  }, [indicators, appMac, engineReady]);
  const [winCount, setWinCount] = useState(0);
  /** The indicator window the catalogue was opened from (null: from the toolbar). */
  const [indTarget, setIndTarget] = useState<string | null>(null);
  /** Chart windows whose instrument search should open (window id -> a number that changes with every request). */
  const [pickSignals, setPickSignals] = useState<Record<string, number>>({});
  const askInstrument = useCallback((id: string) => setPickSignals((p) => ({ ...p, [id]: (p[id] ?? 0) + 1 })), []);
  /** «Платина · 15м»: the asset (its display name) and the timeframe of the price chart, live. */
  const mainTitle = `${instName(instrument, t)} · ${formatInterval(shownInterval(prefs.interval, source), t)}`;
  // optional macOS look: only the full terminal (not a grid pane, the app or a phone layout) wears it
  const macSkin = useMacSkin();
  const macPage = !embedded && !compact && !appPage && !appFull;
  const mac = macSkin.on && macPage;
  useEffect(() => {
    const read = () => setWinCount(indicators.windowCount());
    read();
    return indicators.subscribeLayout(read);
  }, [indicators]);
  /** A window with a chart of its own: the embedded chart of the multi-chart grid (own instrument picker, interval, indicators, drawings). */
  const renderChartWindow = (w: WsWindow) => {
    const src = (w.src ?? source) as ChartSource;
    const tk = w.tk ?? ticker;
    const inst = findInstrument(src, tk) ?? adHocInstrument(src, tk);
    return (
      <TradingChart
        ticker={tk}
        source={src}
        name={instName(inst, t)}
        embedded
        storageId={/^p[1-3]$/.test(w.id) ? w.id : `cw-${w.id}`}
        active={active !== false && indicators.focusedChart() === w.id}
        controlsId={w.id}
        onControls={registerControls}
        onControlsChanged={refreshControls}
        sharedControls
        hub={hub}
        syncInterval={syncInterval}
        onIntervalChange={onIntervalChange}
        onEngine={(e) => indicators.setChartEngine(w.id, e)}
        searchSignal={pickSignals[w.id]}
        onSearchHandled={() =>
          setPickSignals((p) => {
            const { [w.id]: _gone, ...rest } = p;
            return rest;
          })
        }
        onSelectSymbol={(i) => pickWindowSymbol(w.id, i)}
        onDropSymbol={(i) => indicators.setChartSymbol(w.id, i.source, i.dataTicker)}
      />
    );
  };
  /** The «+» of a window opens the catalog: the indicators added now land in that window. */
  const openIndicatorsFor = useCallback(
    (winId: string) => {
      indicators.setAddTarget(winId);
      setIndTarget(winId);
      setIndOpen(true);
    },
    [indicators],
  );
  const replay = useReplay(getEngine, refreshInd);
  const replayRef = useRef(replay);
  replayRef.current = replay;
  const replayActive = replay.mode !== "off";

  /* the catalog is closed: the next indicators go to the price chart again */
  useEffect(() => {
    if (!indOpen) {
      indicators.setAddTarget(null);
      setIndTarget(null);
    }
  }, [indOpen, indicators]);

  /* engine lifetime */
  useEffect(() => {
    if (!hostRef.current) return;
    const dark = document.documentElement.classList.contains("dark");
    const engine = new ChartEngine(hostRef.current, { theme: dark ? DARK_THEME : LIGHT_THEME });
    engine.onAutoScaleChange = setAutoScale;
    engineRef.current = engine;
    drawings.attach(engine);
    alertsLayer.attach(engine);
    eventsLayer.attach(engine);
    rollLayer.attach(engine);
    indicators.attach(engine);
    avwapLayer.attach(engine);
    vpLayer.attach(engine);

    const savedInd = lsGet(indKey);
    if (savedInd) indicators.restore(savedInd);
    setIndCount(indicators.list().length);
    // the indicator list follows the account (an indicator of a script this device does not have yet stays in the list and just shows "script not found")
    const indChan = openChannel({
      kind: KIND_INDICATORS,
      key: paneKey(storageId),
      lsKey: indKey,
      current: () => indicators.serialize(),
      apply: (json) => indicators.restore(json),
      isEmpty: isEmptyIndicators,
      emptyJson: "[]",
    });
    void indChan.start();
    let indTimer: ReturnType<typeof setTimeout> | undefined;
    const flushInd = (closing: boolean) => {
      if (indTimer === undefined) return;
      clearTimeout(indTimer);
      indTimer = undefined;
      indChan.changed(indicators.serialize(), closing);
    };
    const onHide = () => flushInd(true);
    window.addEventListener("pagehide", onHide);
    const unsubCount = indicators.subscribe(() => setIndCount(indicators.list().length));
    // only what is stored goes to the account (a window becoming too narrow to show its tiles is not a change)
    const unsubSaved = indicators.subscribeSaved(() => {
      clearTimeout(indTimer);
      indTimer = setTimeout(() => {
        indTimer = undefined;
        indChan.changed(indicators.serialize());
      }, 200);
    });
    const unsubInd = () => {
      unsubCount();
      unsubSaved();
    };
    const unsubDraw = drawings.subscribe(() => setHasSelection(!!drawings.getSelection()));

    setSiteDark(dark);
    engine.onBaselineChange = (pct) => csRef.current.update((x) => ({ ...x, baselinePercent: Math.round(pct) }));
    engine.onPriceAxisMenu = ({ clientX, clientY, paneId, touch }) => {
      if (!touch) { setScaleMenu({ x: clientX, y: clientY, paneId }); return; }
      const y = (clientY - hostRef.current!.getBoundingClientRect().top) / appDisplayScale();
      const price = paneId === "main" ? engine.yToPrice("main", y) : NaN;
      setMenu({ clientX, clientY, local: null, drawingId: null,
        price: Number.isFinite(price) ? price : null,
        priceText: Number.isFinite(price) ? formatPrice(price, engine.getPrecision(), engine.opts.locale) : "", time: null });
    };
    setEngineReady(true);
    onEngineRef.current?.(engine);

    const mo = new MutationObserver(() => {
      setSiteDark(document.documentElement.classList.contains("dark"));
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      if (sleepingBars.current?.key === dataKeyRef.current) {
        sleepingBars.current.res = { ...sleepingBars.current.res, candles: engine.getCandles().slice() };
      }
      liveSeedRef.current = "";
      dataKeyRef.current = ""; // the next engine is empty even though this component's state survives
      mo.disconnect();
      window.removeEventListener("pagehide", onHide);
      flushInd(false);
      indChan.dispose();
      unsubInd();
      unsubDraw();
      drawings.detach();
      alertsLayer.detach();
      eventsLayer.detach();
      rollLayer.detach();
      avwapLayer.detach();
      vpLayer.detach();
      indicators.detach();
      onEngineRef.current?.(null);
      engine.destroy();
      engineRef.current = null;
      setEngineReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawings, indicators, alertsLayer, eventsLayer, avwapLayer, vpLayer, indKey]);

  useEffect(() => {
    avwapLayer.hint = t("of.avwap.pick");
    vpLayer.hint = t("vp.pick");
  }, [avwapLayer, vpLayer, t]);

  /* drawings are saved per symbol */
  useEffect(() => {
    const key = drawingsKey(source, ticker);
    const accountKey = drawingsAccountKey(source, ticker);
    let queued = false;
    let disposed = false;
    let armed = false;
    // the drawings of this symbol follow the account (the newest 200 symbols are kept there)
    const chan = openChannel({
      kind: KIND_DRAWINGS,
      key: accountKey,
      lsKey: key,
      current: () => drawings.serialize(),
      apply: (json) => drawings.restore(json),
      isEmpty: isEmptyDrawings,
      emptyJson: "",
      fit: fitDrawings,
    });
    // The channel already debounces network writes. Stamp local edits in the
    // current task, before socket replies from another chart can replace them.
    const flush = (closing: boolean) => chan.changed(drawings.serialize(), closing);
    const onHide = () => flush(true);
    drawings.restore(lsGet(key));
    void chan.start();
    const stopLiveSync = sessionUserId && accountKey ? listenDrawingSync(getSocket(sessionUserId), chan, accountKey) : () => {};
    const unsub = drawings.subscribe(() => {
      if (!armed || queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        // Remote apply() notifies too; by this point its channel baseline is set.
        if (!disposed) flush(false);
      });
    });
    armed = true;
    window.addEventListener("pagehide", onHide);
    return () => {
      disposed = true;
      window.removeEventListener("pagehide", onHide);
      flush(false);
      stopLiveSync();
      chan.dispose();
      unsub();
    };
  }, [source, ticker, drawings, sessionUserId]);

  /* options that do not need a reload */
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setOptions({
      chartType: prefs.chartType,
      showVolume: prefs.showVolume,
      showGrid: prefs.showGrid,
      showWatermark: prefs.showWatermark,
      denseCandles: prefs.denseCandles,
    });
    setTransformBox(engine.getTransformBox());
  }, [engineReady, prefs.chartType, prefs.showVolume, prefs.showGrid, prefs.showWatermark, prefs.denseCandles]);

  /* the macOS look: big price header and rounded indicator cards inside the chart */
  useEffect(() => {
    engineRef.current?.setOptions({ macLook: mac });
  }, [engineReady, mac]);

  /* the phone version of the look (app UI terminal): the panes are rounded cards on a card-coloured canvas */
  const macCards = !!appMac && !!appPage && !appFull;
  useEffect(() => {
    engineRef.current?.setOptions({ macCards });
  }, [engineReady, macCards]);
  /* the phone app (page or full screen, not the wide window with the web toolbar): indicator flags of the scale are coloured text, no plates */
  const wideApp = useAppTopToolbar();
  const phoneTags = (!!appPage || !!appFull) && !wideApp;
  /* the phone's full-screen chart wears the PC's dialog / menu styling too (the same fonts, colours and glyphs): the skin's `html[data-tvmac]` rules apply while it is open */
  const phoneFs = !!appFull && !wideApp;
  useEffect(() => {
    if (!phoneFs) return;
    const on = (e: Event) => {
      const k = (e as CustomEvent<string>).detail;
      if (k !== "ind") setIndOpen(false);
      if (k !== "alerts") setAlertsOpen(false);
      if (k !== "settings") setCsOpen(false);
      if (k !== "asset") setSearchOpen(false);
    };
    window.addEventListener("fomo:ph-open", on);
    return () => window.removeEventListener("fomo:ph-open", on);
  }, [phoneFs]);
  useEffect(() => {
    if (!phoneFs) return;
    document.documentElement.setAttribute("data-tvmac", "");
    ensureMacFont();
    return () => document.documentElement.removeAttribute("data-tvmac");
  }, [phoneFs]);
  useEffect(() => {
    engineRef.current?.setOptions({ phoneTags });
  }, [engineReady, phoneTags]);
  /* desktop, macOS look with the window title bar: the price / change / OHLC / volume line sits in that bar, right after the chart's name */
  const [headLegend, setHeadLegend] = useState<HeadLegend | null>(null);
  const legendInHead = mac && !!winGeo.px.main && !phoneTags;
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.onLegend = legendInHead ? setHeadLegend : null;
    engine.setOptions({ legendInHead });
  }, [engineReady, legendInHead]);

  /* chart settings: theme, candles, scales, labels ... */
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const opts = settingsToEngine(cs, siteDark);
    // app terminal page: the design's chart sits on the page background; a canvas colour the user chose themselves is kept
    if (appPage && opts.theme && cs.preset === "classic" && cs.bgType === "solid" && !cs.colors.bg) opts.theme = { ...opts.theme, bg: macCards ? (siteDark ? "#1a1a1e" : "#ffffff") : siteDark ? "#0a0a0a" : "#f4f4f5" };
    setDrawingUserStyle(cs.drawDefaults.color, cs.drawDefaults.width);
    engine.setOptions(opts);
    setTransformBox(engine.getTransformBox());
  }, [engineReady, cs, siteDark, appPage, macCards]);

  /* time zone of the axis and crosshair */
  useEffect(() => {
    engineRef.current?.setOptions({ timeZone: resolveZone(cs.tz, source), clockOffsetMs: offsetMs });
  }, [engineReady, cs.tz, source, offsetMs]);

  /* the old "log" preference lives in the scale mode now */
  useEffect(() => {
    if (!prefsLoaded || !csApi.ready || logMigrated.current) return;
    logMigrated.current = true;
    if (prefs.logScale) {
      if (cs.scale.mode === "regular") csApi.update((x) => ({ ...x, scale: { ...x.scale, mode: "log" } }));
      update({ logScale: false });
    }
  }, [prefsLoaded, csApi, cs.scale.mode, prefs.logScale, update]);

  /* a keyed-provider chart emptied by the request limit or an outage tries again by itself */
  useEffect(() => {
    if (emptyWhy !== "limit" && emptyWhy !== "network") return;
    const id = setTimeout(() => setReloadTick((x) => x + 1), 45_000);
    return () => clearTimeout(id);
  }, [emptyWhy, reloadTick]);

  /* the network is back while stored bars are on the chart: load the live ones now */
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current && storedAt !== null) setReloadTick((x) => x + 1);
    wasOnline.current = online;
  }, [online, storedAt]);

  // Configure the lazy pivot feed before indicators see bars of a new symbol.
  useLayoutEffect(() => {
    if (!engineReady) return;
    engineRef.current?.pivotData.configure(source === "none" ? null : { source, ticker, adjusted });
  }, [engineReady, source, ticker, adjusted]);

  useEffect(() => {
    if (!engineReady) return;
    return engineRef.current?.pivotData.subscribe(refreshInd);
  }, [engineReady, refreshInd]);

  // A symbol chip must never spend a paint showing the previous symbol's candles.
  useLayoutEffect(() => {
    if(!prefsLoaded) return;
    const key=`${source}|${ticker}|${prefs.interval}|${adjusted}|${continuous ? chainDay : ""}`;
    if(dataKeyRef.current && dataKeyRef.current!==key) {
      dataKeyRef.current="";
      liveSeedRef.current="";
      engineRef.current?.setData([]);
      setHeadLegend(null);
      setLoading(true);
    }
  },[prefsLoaded,source,ticker,prefs.interval,adjusted,continuous,chainDay]);

  /* data for the current symbol and timeframe */
  useEffect(() => {
    if (!prefsLoaded) return;
    const engine = engineRef.current;
    if (!engine || source === "none") return;
    let cancelled = false;
    const gen = ++genRef.current;
    replayRef.current.exit(false);
    const iv = prefs.interval;
    // the candle store is keyed by the symbol; a continuous (склейка) series is keyed by its chain day as well: the bars of another day's
    // chain are never painted over today's (the chain is fixed for a trading day, continuousDay())
    const cacheTicker = continuous ? `${ticker}@${chainDay}` : ticker;
    // stored bars in memory paint at once: no spinner over them
    if (!peekBars(candleKey(source, cacheTicker, iv, 600))) setLoading(true);
    setEmpty(false);
    setEmptyWhy(null);
    const label = formatInterval(iv, t);
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    if (retryKeyRef.current !== `${source}|${ticker}|${iv}|${adjusted}|${continuous ? chainDay : ""}`) {
      retryKeyRef.current = `${source}|${ticker}|${iv}|${adjusted}|${continuous ? chainDay : ""}`;
      retryRef.current = 0;
    }

    /** One page of older bars in front of the series. quiet: the caller refreshes indicators itself (a long background load does not redo them per page).
     *  Returns the number of bars added, 0 when the history has ended, -1 when nothing was done (busy / replay / gone). */
    // The background load keeps its pages OFF the chart and puts them in a few big batches (3 s, 9 s, 27 s ... after the start, and at the end):
    // every page used to move the view, the indicators and, above all, the drawings (a point older than the loaded bars is placed by calendar time,
    // so each page shifted a drawing to its real place: «the line creeps every second»).
    let held: Candle[] = [];
    const flushHeld = () => {
      if (held.length === 0) return false;
      const h = held;
      held = [];
      engine.prependCandles(h);
      return true;
    };
    const loadOlder = async (quiet: boolean): Promise<number> => {
      if (loadingHistory.current || cancelled || replayRef.current.mode !== "off") return -1;
      if (!quiet && flushHeld()) {
        refreshInd();
        extendComparesRef.current();
      }
      const first = (quiet && held[0]) || engine.getCandles()[0];
      if (!first) return -1;
      loadingHistory.current = true;
      try {
        const page = await fetchBars(source, ticker, iv, 500, first.t - 1, adjusted);
        const { candles } = page;
        if (cancelled || gen !== genRef.current) return -1;
        if (page.adjustmentBoundary) setAdjustmentBoundary(page.adjustmentBoundary);
        if (source === "moex" && isSecondsInterval(iv)) {
          const seconds = page as BarsResult;
          if (seconds.historyState !== "ready") setSecMsg("chart.sec.historyUnavailable");
          if (!candles.length && !seconds.historyExhausted) return -1;
        }
        if (quiet) {
          const older = candles.filter((c) => c.t < first.t);
          if (older.length === 0) {
            flushHeld();
            engine.prependCandles([]); // the history ends here
            return 0;
          }
          held = older.concat(held);
          return older.length;
        }
        const before = engine.getCandles().length;
        engine.prependCandles(candles);
        if (!quiet) {
          refreshInd();
          extendComparesRef.current();
        }
        return Math.max(0, engine.getCandles().length - before);
      } finally {
        loadingHistory.current = false;
      }
    };

    (async () => {
      // the picture goes up from the stored bars (if any), the live answer replaces it as soon as it is here; the live feed waits for the live bars
      const apply = (res: BarsResult, stored: number | null) => {
      const { tzMin, delayed, fx, err, resolved } = res;
      const key = `${source}|${ticker}|${iv}|${adjusted}|${continuous ? chainDay : ""}`;
      const sameLive = dataKeyRef.current===key && realtimeTailRef.current.key===key && realtimeTailRef.current.at>0;
      const candles = stored===null && sameLive ? preserveLoadedLive(res.candles,engine.getCandles(),liveMemoRef.current,Date.now()) : res.candles;
      resolvedRef.current = resolved ?? "";
      const tzMs = source === "moex" ? tzMin * 60_000 : 0;
      // labels show the exchange's wall clock: MOEX as parsed on the server, others in the viewer's zone
      const displayShiftMs = source === "moex" ? tzMs : -new Date().getTimezoneOffset() * 60_000;
      // chart time = real UTC ms + offsetMs (MOEX candles carry Moscow wall time minus the server's zone)
      const offsetMs = (source === "moex" ? MSK_MS : 0) - tzMs;
      shiftRef.current = { tzMs, displayShiftMs, offsetMs };
      setCandlesDelayed(delayedNow(source, delayed, candles[candles.length - 1]?.t, offsetMs, iv, Date.now(), sameLive ? realtimeTailRef.current.at : 0));
      setFxInfo(fx ?? null);
      setAdjustmentBoundary(res.adjustmentBoundary ?? null);
      // sessions / days of the order flow indicators follow the exchange clock
      engine.flow.wallShiftMs = source === "moex" ? tzMs : 0;
      engine.flow.sourceName = source;
      engine.algo.setTz(tzMs);
      alertsLayer.setTimeOffset(offsetMs);
      setOffsetMs(offsetMs);
      engine.setOptions({
        allowZeroPrices: adjusted,
        symbolLabel: name || ticker,
        scaleSymbol: ticker,
        intervalLabel: label,
        intervalId: iv,
        intervalMs: intervalToMs(iv),
        timeShiftMs: displayShiftMs,
        timeZone: resolveZone(csRef.current.settings.tz, source),
        clockOffsetMs: offsetMs,
        locale: LOCALES[locale] ?? "ru-RU",
      });
      // the live answer replaces the stored bars of the SAME series (or a retry refreshes the picture): the user's view stays where it is —
      // zoom, position, scales; a new symbol / interval / chain day opens with the default view
      engine.setData(candles, dataKeyRef.current === key);
      drawings.setHistoryPending(false);
      // the live quote is merged into these bars from now on, stored ones too: a stored picture must not sit on an old last price
      dataKeyRef.current = key;
      sleepingBars.current = { key: dataKeyRef.current, res, stored };
      if(!sameLive) {
        liveMemoRef.current = null;
        realtimeTailRef.current = { key, at: 0 };
      }
      if(stored===null && delayed!==true && candles.length) liveSeedRef.current=key;
      streamPokeRef.current?.(key);
      refreshInd();
      setEmpty(candles.length === 0);
      setEmptyWhy(candles.length === 0 && (continuous || source === "twelvedata" || source === "databento") ? err ?? null : null);
      setStoredAt(stored);
      setLoading(false);
      setTransformBox(engine.getTransformBox());
      setDataVersion((v) => v + 1);
      // the newest bar gets the live price right away (not at the next poll): a stored or a cached answer is minutes behind
      livePokeRef.current?.(`${source}|${ticker}|${iv}|${adjusted}|${continuous ? chainDay : ""}`);
      };
      const resume = sleepingBars.current;
      const resumed = !dataKeyRef.current && resume?.key === `${source}|${ticker}|${iv}|${adjusted}|${continuous ? chainDay : ""}`;
      if (resumed) apply({ ...resume.res, candles: resume.res.candles.slice() }, resume.stored);
      // Seconds start with the stream snapshot; its handler then prepends persistent history.
      if (isSecondsInterval(iv)) {
        if (!resumed) apply({ candles: [], tzMin: 0, delayed: undefined, fx: undefined, err: undefined }, null);
        setEmpty(false);
        return;
      }
      // a reload of the picture that is already on the chart (a retry, the day changed on an aggregated interval) does not paint stored bars over it
      const reload = dataKeyRef.current === `${source}|${ticker}|${iv}|${adjusted}|${continuous ? chainDay : ""}`;
      const hit = reload ? null : await readBars(candleKey(source, cacheTicker, iv, 600)).catch(() => null);
      if (cancelled) return;
      // the chart gets its own copy of the series: the live quote appends / replaces bars in it, the stored answer must stay what the server said
      if (hit) apply({ ...hit.res, candles: hit.res.candles.slice() }, hit.savedAt);
      let fresh: BarsResult | null = null;
      try {
        fresh = await fetchBars(source, ticker, iv, 600, undefined, adjusted);
      } catch {
        fresh = null; // no network: the stored bars stay (with the badge)
      }
      if (cancelled) return;
      if (fresh && (fresh.candles.length > 0 || (!hit && !resumed))) {
        void writeBars(source, cacheTicker, iv, 600, { ...fresh, candles: fresh.candles.slice() });
        apply(fresh, null);
        retryRef.current = 0;
        // The first answer is only a window of the history (a synthesised MOEX interval, 15m / 5m, is built from 1-minute rows: ~3 days, ~220 bars),
        // and the rest used to come only while scrolling left: long indicators (ALMA / SMA 200) started a few bars before the end. Load ALL the
        // older history in the background, page after page, until the exchange has no more (or HISTORY_CAP bars); the view stays where it is.
        // only for the free public feeds: the keyed ones (Twelve Data, Databento, forex) count every page against a quota, they keep loading on scroll
        if (!continuous && (source === "moex" || source === "bybit" || source === "binance")) void (async () => {
          let pages = 0;
          drawings.setHistoryPending(true);
          let flushGap = 3000;
          let nextFlush = Date.now() + flushGap;
          // what an earlier visit already loaded (kept on the device): put in as soon as the series has grown back to it, no download for that part
          let stored: Candle[] | null = await readHistory(source, ticker, iv).catch(() => null);
          for (;;) {
            // a page the chart asked for itself (the view reached the left edge) may be on its way: let it finish first
            for (let w = 0; w < 100 && loadingHistory.current && !cancelled; w++) await new Promise((r) => setTimeout(r, 150));
            if (cancelled || gen !== genRef.current) {
              if (!cancelled) drawings.setHistoryPending(false);
              return;
            }
            if (engine.getCandles().length === 0 || engine.getCandles().length + held.length >= HISTORY_CAP) break;
            if (stored) {
              const firstT = (held[0] ?? engine.getCandles()[0]).t;
              if (firstT <= stored[stored.length - 1].t) {
                const older = stored.filter((c) => c.t < firstT);
                stored = null;
                if (older.length > 0) {
                  held = older.concat(held);
                  flushHeld();
                  refreshInd();
                  extendComparesRef.current();
                  continue;
                }
              }
            }
            if (replayRef.current.mode !== "off") {
              await new Promise((r) => setTimeout(r, 1000));
              continue;
            }
            const added = await loadOlder(true);
            if (added === 0) break; // the history ends here
            if (added > 0) pages++;
            // a drawing reaches back to the loaded part: show it now (once, in its final place) instead of waiting for the next batch
            const ep = drawings.earliestPointT();
            const need = added > 0 && ep !== null && held.length > 0 && held[0].t <= ep && engine.getCandles()[0] && engine.getCandles()[0].t > ep;
            if (added > 0 && (need || Date.now() >= nextFlush) && flushHeld()) {
              refreshInd();
              extendComparesRef.current();
              flushGap = Math.min(30000, flushGap * 3);
              nextFlush = Date.now() + flushGap;
              // an interrupted visit keeps what it has loaded so far
              void writeHistory(source, ticker, iv, engine.getCandles());
            }
            await new Promise((r) => setTimeout(r, 120));
          }
          drawings.setHistoryPending(false);
          if (!cancelled && gen === genRef.current) {
            flushHeld();
            refreshInd();
            extendComparesRef.current();
            // nothing new was downloaded (everything came from the device): nothing to write back
            if (pages > 0) void writeHistory(source, ticker, iv, engine.getCandles());
          }
        })();
      } else if (!hit && !reload) {
        apply({ candles: [], tzMin: 0, delayed: undefined, fx: undefined, err: continuous ? "network" : undefined }, null);
      }
      // the live answer did not come (a hiccup, a timeout, an empty answer) while old bars are on the chart: try again, the picture must not stay stale for good
      if ((!fresh || fresh.candles.length === 0) && (hit || reload) && !cancelled) {
        const delay = retryDelayMs(retryRef.current++);
        retryTimer = setTimeout(() => {
          if (!cancelled && (typeof navigator === "undefined" || navigator.onLine !== false)) setReloadTick((x) => x + 1);
        }, delay);
      }
    })();

    engine.onNeedHistory = async () => {
      try { await loadOlder(false); } catch { /* Keep loaded bars; a subsequent scroll retries the failed page. */ }
    };

    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      engine.onNeedHistory = null;
    };
  }, [prefsLoaded, source, ticker, name, prefs.interval, adjusted, continuous, chainDay, locale, t, refreshInd, alertsLayer, reloadTick]);

  const badQuoteRef = useRef(0);
  const tickAtRef = useRef(0);
  /* the browser tab shows the live quote («XAGUSD 52,596 ▲»): the price now, an arrow against the previous close the quote reported */
  const refCloseRef = useRef(0);
  /** the contract the server served for the chart's ticker (BRZ6 for BR) */
  const resolvedRef = useRef("");
  const tabTitleRef = useRef<{ base: string | null; at: number; prev: number; dir: number }>({ base: null, at: 0, prev: 0, dir: 0 });
  const tabQuoteRef = useRef<(price: number) => void>(() => {});
  tabQuoteRef.current = (price: number) => {
    const engine = engineRef.current;
    // only the chart that is in use writes the title (several chart windows: the active one)
    if (typeof document === "undefined" || !engine || !activeRef.current || !(price > 0)) return;
    const now = Date.now();
    const st = tabTitleRef.current;
    if (now - st.at < 1000) return;
    st.at = now;
    if (st.base === null) st.base = document.title;
    const ref = refCloseRef.current;
    const arrow = ref > 0 ? (price >= ref ? " ▲" : " ▼") : "";
    // the dot follows the last move of the price (a tab cannot carry coloured text): green up, red down; before the first move the day's direction
    if (st.prev > 0 && price !== st.prev) st.dir = price > st.prev ? 1 : -1;
    else if (st.dir === 0) st.dir = ref > 0 && price < ref ? -1 : 1;
    st.prev = price;
    const dot = st.dir > 0 ? "🟢" : "🔴";
    // the price comes first (a narrow tab shows only the start), then the instrument's name and the exchange. The code is the contract the chart shows
    // (BRZ6, CCX6), the name is said once: not when it only repeats the code
    const code = resolvedRef.current || ticker;
    const label = name && name.toLowerCase() !== code.toLowerCase() && name.toLowerCase() !== ticker.toLowerCase() ? ` · ${name}` : "";
    const venue = exchangeLabel(source);
    document.title = `${dot} ${code} ${formatPrice(price, engine.getPrecision(), engine.opts.locale)}${arrow}${label}${venue ? ` · ${venue}` : ""}`;
  };
  // leaving the chart gives the tab its own title back
  useEffect(
    () => () => {
      const st = tabTitleRef.current;
      if (st.base !== null && typeof document !== "undefined") document.title = st.base;
      tabTitleRef.current = { base: null, at: 0, prev: 0, dir: 0 };
    },
    [],
  );
  /* live price: quotes for the forming bar of EVERY interval, real bars from the API now and then */
  useEffect(() => {
    if (!prefsLoaded || source === "none" || replayActive) return;
    const iv = prefs.interval;
    if (isSecondsInterval(iv)) return; // seconds are driven by the trade stream, not by the quote poll
    const intraday = isIntraday(iv);
    const pollMs = intraday ? 4000 : 12000;
    const hotTail = source === "moex" || source === "bybit" || source === "binance";
    const dataKey = `${source}|${ticker}|${iv}|${adjusted}|${continuous ? chainDay : ""}`;
    let stopped = false;
    let quoteBusy = false;
    let barsBusy = false;
    let lastReloadAt = 0;
    badQuoteRef.current = 0;
    refCloseRef.current = 0;
    setQuoteDelayedMark(false);

    const pollQuote = async () => {
      const engine = engineRef.current;
      // the chart still shows the previous symbol / interval until its bars have been loaded: its bars must not get this one's price
      if (stopped || quoteBusy || !engine || document.hidden || dataKeyRef.current !== dataKey || (continuous && chainDay !== continuousDay())) return;
      // the trade stream moved the bar a moment ago: a polled price would only be older than it
      // (once per chart the poll still runs, to learn the previous close for the tab title's arrow)
      if (Date.now() - tickAtRef.current < 6000 && refCloseRef.current !== 0) return;
      // spot FX is closed on the weekend: a quote then would only draw flat bars; during the Sunday evening open the daily / weekly
      // bar is the Monday one (the data layer merges the short Sunday bar into Monday)
      if ((source === "forex" || source === "instaforex") && !fxMarketOpen(new Date())) return;
      quoteBusy = true;
      try {
        const r = await fetch(`/api/quote?source=${source}&ticker=${encodeURIComponent(ticker)}&_t=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) return;
        const q = await r.json();
        const price: unknown = q?.price;
        if (typeof price !== "number" || !Number.isFinite(price) || price <= 0 || stopped || dataKeyRef.current !== dataKey) return;
        const now = Date.now();
        const at = source === "moex" ? quoteMoment(Date.parse(q?.tradeTime ?? q?.time), now) : now;
        // In-flight ISS / REST answers older than the drawn real-time trade cannot change its price or delayed badge.
        if (realtimeTailRef.current.key === dataKey && at < realtimeTailRef.current.at) return;
        // the public ISS quote is 15 minutes behind: say so on every interval, not only where the bars themselves are known to be late
        setQuoteDelayedMark(source === "moex" && q?.delayed === true && quoteDelayed(q?.lagSec));
        // the newest bar as it is NOW: the bar refresh or the previous quote may have replaced it while this request was on its way
        const engineCandles = engine.getCandles();
        const last = engineCandles[engineCandles.length - 1];
        if (!last) return;
        // A single bad print (a quote far from the previous close) must not stretch the forming bar with a huge wick:
        // a jump of more than 3% is only accepted when the next quote confirms it.
        const gate = gateQuote(price, last.c, badQuoteRef.current);
        badQuoteRef.current = gate.pending;
        if (!gate.accept) return;
        const { tzMs, offsetMs: off } = shiftRef.current;
        // a MOEX quote belongs to the bar of its last trade (the delayed feed: the delayed bar); the others are live
        const target = liveTarget({ interval: iv, source, now: at, tzMs, offsetMs: off, last });
        if (target.kind === "reload") {
          // an aggregated interval and a new day: the bars are anchored to the first candle of the day, which only the server knows. Load them again
          // (yesterday's last bar must not take today's price)
          if (now - lastReloadAt > 20_000) {
            lastReloadAt = now;
            setReloadTick((x) => x + 1);
          }
          return;
        }
        // the quote is older than the newest bar (a delayed quote next to a bar that already knows better): nothing to add
        if (target.t < last.t) return;
        // the public delayed quote is never fresher than the delayed bars of the same feed: it may open a bar the bars do not have yet (the hour that
        // is not in the answer), but must not be written over a bar the answer already has
        if (q?.delayed === true && target.t === last.t) return;
        // A first quote has no opening price. Wait for a covered snapshot/HTTP tail before opening this series' live bars.
        if(source==="moex" && target.t>last.t && liveSeedRef.current!==dataKey) {
          tabQuoteRef.current(price);
          return;
        }
        const bar = mergeQuote(last, target.t, price);
        engine.upsertCandle(bar);
        if (hotTail && target.t > last.t) tailQueue.request();
        liveMemoRef.current = remember(liveMemoRef.current, bar, price, now);
        refCloseRef.current = Number.isFinite(Number(q?.change)) ? price - Number(q.change) : -1;
        if (q?.delayed !== true) {
          realtimeTailRef.current = { key: dataKey, at };
          setCandlesDelayed(false);
          setQuoteDelayedMark(false);
          publishLiveQuote({source,ticker,price,time:at});
          if (typeof q?.ticker === "string" && q.ticker !== ticker) publishLiveQuote({source,ticker:q.ticker,price,time:at});
        }
        tabQuoteRef.current(price);
        refreshInd();
      } catch {
      } finally {
        quoteBusy = false;
      }
    };

    const refreshBars = async () => {
      const engine = engineRef.current;
      if (stopped || barsBusy || !engine || document.hidden || dataKeyRef.current !== dataKey) return;
      barsBusy = true;
      try {
        const plan = intervalPlan(iv, source);
        const response = plan.ratio > 1
          ? await fetchCandles(source, ticker, plan.base, Math.min(4 * plan.ratio, 3000), undefined, adjusted)
          : await fetchBars(source, ticker, iv, 3, undefined, adjusted);
        if (stopped || dataKeyRef.current !== dataKey) return;
        const { delayed } = response;
        const candles = plan.ratio > 1 ? aggregateTail(response.candles, plan.ms, engine.getCandles()) : response.candles;
        if (delayed !== undefined) setCandlesDelayed(delayedNow(source, delayed, candles.at(-1)?.t, shiftRef.current.offsetMs, iv, Date.now(), realtimeTailRef.current.key === dataKey ? realtimeTailRef.current.at : 0));
        if(response.delayed!==true && candles.length) liveSeedRef.current=dataKey;
        const now = Date.now();
        // the last few bars: the newest one is replaced, the one that closed a moment ago gets its final numbers; the newest keeps the live price
        // a moment (the server's bar may be older than the quote on the chart)
        engine.upsertTail(candles.map(c=>keepLive(c,liveMemoRef.current,now,pollMs*2.5)));
        refreshInd();
      } catch {
      } finally {
        barsBusy = false;
      }
    };

    const tailQueue = tailRefreshQueue(refreshBars, () => !stopped && !document.hidden && dataKeyRef.current === dataKey);
    const wake = () => {
      void pollQuote();
      if (hotTail) tailQueue.request();
    };
    const q = setInterval(pollQuote, pollMs);
    const b = setInterval(tailQueue.request, hotTail ? 15_000 : 60_000);
    const first = setTimeout(wake, 300);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    window.addEventListener("focus", wake);
    livePokeRef.current = (key) => {
      if (key === dataKey) wake();
    };
    return () => {
      stopped = true;
      clearInterval(q);
      clearInterval(b);
      clearTimeout(first);
      tailQueue.dispose();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("focus", wake);
      livePokeRef.current = null;
    };
  }, [prefsLoaded, source, ticker, prefs.interval, adjusted, continuous, chainDay, replayActive, refreshInd]);

  /* the forming bar tick by tick: the exchange's trade stream moves the newest bar of every minute-or-longer timeframe as trades happen (Bybit and
     Binance: the public WebSocket of the browser; MOEX: the server's T-Invest trade feed, the same socket the second candles use). The 4-second quote
     poll above stays as the fallback; the short HTTP tail repairs missed bars with the exchange's own numbers. */
  useEffect(() => {
    const iv = prefs.interval;
    if (!prefsLoaded || !engineReady || replayActive || isSecondsInterval(iv)) return;
    const moexLive = source === "moex" && moexSec === true && sessionStatus === "authenticated" && !!sessionUserId;
    if (source !== "bybit" && source !== "binance" && !moexLive) return;
    const dataKey = `${source}|${ticker}|${iv}|${adjusted}|${continuous ? chainDay : ""}`;
    let stopped = false;
    const liveTickers=new Set([ticker]);
    // ticks of one frame are folded into one move of the bar: the last price, the extremes and the volume
    let acc: { price: number; open: number; hi: number; lo: number; vol: number; at: number } | null = null;
    let frame: ReturnType<typeof requestAnimationFrame> | undefined;
    let latestTradeAt = 0;
    let latestPrice = 0;
    let lastInd = 0;
    const flush = () => {
      frame = undefined;
      const a = acc;
      acc = null;
      const engine = engineRef.current;
      if (stopped || !a || !engine || dataKeyRef.current !== dataKey) return;
      const last = engine.getCandles().at(-1);
      if (!last) return;
      const gate = gateQuote(a.price, last.c, badQuoteRef.current);
      badQuoteRef.current = gate.pending;
      if (!gate.accept) return;
      const { tzMs, offsetMs: off } = shiftRef.current;
      const now = Date.now();
      const target = liveTarget({ interval: iv, source, now: a.at, tzMs, offsetMs: off, last });
      // a new day on an aggregated interval needs the server's bars: the quote poll above reloads them
      if (target.kind === "reload" || target.t < last.t) return;
      if(source==="moex" && target.t>last.t && liveSeedRef.current!==dataKey) return;
      let bar = mergeQuote(last, target.t, a.price);
      if(target.t>last.t) bar={...bar,o:a.open,h:Math.max(bar.h,a.open),l:Math.min(bar.l,a.open)};
      if (a.hi > bar.h) bar = { ...bar, h: a.hi };
      if (a.lo < bar.l) bar = { ...bar, l: a.lo };
      if (a.vol > 0) bar = { ...bar, v: bar.v + a.vol };
      engine.upsertCandle(bar);
      liveMemoRef.current = remember(liveMemoRef.current, bar, a.price, now);
      tickAtRef.current = now;
      realtimeTailRef.current = { key: dataKey, at: a.at };
      setCandlesDelayed(false);
      setQuoteDelayedMark(false);
      for(const liveTicker of liveTickers) publishLiveQuote({source,ticker:liveTicker,price:a.price,time:a.at});
      tabQuoteRef.current(a.price);
      // the indicators follow the newest bar a few times a second, not on every trade
      if (now - lastInd >= 250) {
        lastInd = now;
        refreshInd();
      }
    };
    const tick = (price: number, hi: number, lo: number, vol: number, at = Date.now(), open = price) => {
      if (!(price > 0) || !Number.isFinite(at)) return;
      if(at < latestTradeAt) {
        const last=engineRef.current?.getCandles().at(-1);
        const {tzMs,offsetMs}=shiftRef.current;
        if(!last) return;
        const previous=liveTarget({interval:iv,source,now:at,tzMs,offsetMs,last});
        const newest=liveTarget({interval:iv,source,now:latestTradeAt,tzMs,offsetMs,last});
        if(previous.kind!=="bar" || newest.kind!=="bar" || previous.t!==newest.t) return;
        price=latestPrice; // Same-minute delayed OHLC/volume is useful, but cannot rewind the latest trade.
      }
      if(acc) {
        const last=engineRef.current?.getCandles().at(-1);
        const {tzMs,offsetMs}=shiftRef.current;
        if(last) {
          const before=liveTarget({interval:iv,source,now:acc.at,tzMs,offsetMs,last});
          const next=liveTarget({interval:iv,source,now:at,tzMs,offsetMs,last});
          if(before.kind!==next.kind || (before.kind==="bar" && next.kind==="bar" && before.t!==next.t)) {
            if(frame!==undefined) cancelAnimationFrame(frame);
            flush();
          }
        }
      }
      if (at >= latestTradeAt) { latestPrice = price; latestTradeAt = at; }
      else price = latestPrice;
      if (!acc) acc = { price, open, hi: Math.max(hi, price), lo: Math.min(lo, price), vol, at: latestTradeAt };
      else acc = { price, open: acc.open, hi: Math.max(acc.hi, hi, price), lo: Math.min(acc.lo, lo, price), vol: acc.vol + vol, at: latestTradeAt };
      if (frame === undefined) frame = requestAnimationFrame(flush);
    };
    let stop: () => void = () => {};
    if (source === "bybit" || source === "binance") {
      const onTrades = (trades: { t: number; p: number; v: number }[]) => {
        for (const tr of trades) tick(tr.p, tr.p, tr.p, tr.v, tr.t);
      };
      const stream = source === "bybit" ? new BybitTradeStream(ticker, onTrades, () => {}) : new BinanceTradeStream(ticker, onTrades, () => {});
      stream.start();
      stop = () => stream.stop();
    } else if (sessionUserId) {
      // the trade feed delivers 1-second bars: every update carries the second's close, extremes and (cumulative) volume
      const seenVol = new Map<number, number>();
      let pending: SecSnapshot | null=null;
      const applySnapshot=(key:string) => {
        const engine=engineRef.current;
        if(stopped || key!==dataKey || dataKeyRef.current!==dataKey || !engine || !pending || !engine.getCandles().length) return;
        const snapshot=pending;
        pending=null;
        const bars=snapshotTail(snapshot,iv,engine.getCandles(),shiftRef.current.tzMs);
        if(!bars.length) return;
        liveSeedRef.current=dataKey;
        const now=Date.now();
        engine.upsertTail(bars.map(c=>keepLive(c,liveMemoRef.current,now,60_000)));
        const last=engine.getCandles().at(-1)!;
        if(bars.at(-1)!.t===last.t) {
          liveMemoRef.current={t:last.t,price:last.c,hi:last.h,lo:last.l,at:now};
          if(realtimeTailRef.current.key!==dataKey || snapshot.last>realtimeTailRef.current.at) realtimeTailRef.current={key:dataKey,at:snapshot.last};
          if(now-snapshot.last<60_000) { setCandlesDelayed(false);setQuoteDelayedMark(false); }
        }
        refreshInd();
      };
      streamPokeRef.current=applySnapshot;
      const feed = new MoexSecondsFeed(ticker, sessionUserId, {
        onSnapshot: snapshot => {
          const split=snapshot.key.lastIndexOf("_");
          if(split>0) liveTickers.add(snapshot.key.slice(0,split));
          for(const w of snapshot.bars.slice(-400)) seenVol.set(w[0],Math.max(seenVol.get(w[0])??0,Number(w[5])||0));
          const last=snapshot.bars.at(-1);
          if(last && last[4]>0 && snapshot.last>latestTradeAt) {
            latestTradeAt=snapshot.last;
            latestPrice=last[4];
            if(acc && acc.at<snapshot.last) acc=null;
          }
          pending=snapshot;
          applySnapshot(dataKey);
        },
        onQuote: q => tick(q.price, q.price, q.price, 0, q.time),
        onBars: (wire) => {
          for (const w of wire) {
            if (!Array.isArray(w) || !(w[4] > 0)) continue;
            const prev = seenVol.get(w[0]) ?? 0;
            const vol = Math.max(0, (Number(w[5]) || 0) - prev);
            seenVol.set(w[0], Number(w[5]) || 0);
            if (seenVol.size > 400) seenVol.delete(seenVol.keys().next().value as number);
            tick(w[4], w[2], w[3], vol, w[0], w[1]);
          }
        },
        onState: () => {},
        onRefused: () => {},
      });
      feed.start();
      stop = () => {
        feed.stop();
        if(streamPokeRef.current===applySnapshot) streamPokeRef.current=null;
      };
    }
    return () => {
      stopped = true;
      if (frame !== undefined) cancelAnimationFrame(frame);
      stop();
    };
  }, [prefsLoaded, engineReady, source, ticker, prefs.interval, adjusted, continuous, chainDay, replayActive, refreshInd, moexSec, sessionStatus, sessionUserId]);

  /* seconds (1s ... 30s) exist only for instruments with a trade stream; on any other symbol the chart goes back to one minute */
  useEffect(() => {
    if (!prefsLoaded) return;
    const usable = usableInterval(prefs.interval, source);
    if (usable !== prefs.interval) update({ interval: usable });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsLoaded, source, prefs.interval, moexSec]);

  /* live second candles: the public trade stream of the exchange folded into N-second bars, from the moment the chart is open (no history exists) */
  useEffect(() => {
    const iv = prefs.interval;
    setSecState(null);
    setSecBars(false);
    if (!prefsLoaded || !engineReady || replayActive || !isSecondsInterval(iv) || source !== "bybit") return;
    const periodMs = secondsIntervalMs(iv);
    const dataKey = `${source}|${ticker}|${iv}|${adjusted}|${continuous ? chainDay : ""}`;
    let lastRefresh = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refreshSoon = () => {
      // the indicators follow the newest bar a few times a second, not on every trade
      const wait = 250 - (Date.now() - lastRefresh);
      if (wait <= 0) {
        lastRefresh = Date.now();
        refreshInd();
      } else if (!timer) {
        timer = setTimeout(() => {
          timer = undefined;
          lastRefresh = Date.now();
          refreshInd();
        }, wait);
      }
    };
    const stream = new BybitTradeStream(
      ticker,
      (trades) => {
        const engine = engineRef.current;
        // the chart still shows another symbol / interval until its (empty) series is set: trades wait for it
        if (!engine || dataKeyRef.current !== dataKey) return;
        const cs = engine.getCandles();
        const bars = foldTrades(cs[cs.length - 1], trades, periodMs);
        if (bars.length === 0) return;
        for (const b of bars) engine.seedCandle(b);
        if (cs.length === 0) {
          setEmpty(false);
          setSecBars(true);
          setDataVersion((v) => v + 1);
        }
        refreshSoon();
      },
      setSecState,
    );
    stream.start();
    return () => {
      stream.stop();
      clearTimeout(timer);
      setSecState(null);
    };
  }, [prefsLoaded, engineReady, source, ticker, prefs.interval, adjusted, continuous, chainDay, replayActive, refreshInd]);

  /* live second candles of MOEX shares and futures: the last hour of 1-second bars comes from the server (T-Invest trades, folded there),
     then the socket keeps adding; the chart's N-second bars are merged from them here. No bar for a second without trades. */
  useEffect(() => {
    if (source !== "moex") return;
    const iv = prefs.interval;
    setSecState(null);
    setSecBars(false);
    setSecMsg(null);
    if (!prefsLoaded || !engineReady || replayActive || !isSecondsInterval(iv) || moexSec !== true) return;
    if (sessionStatus !== "authenticated" || !sessionUserId) return;
    const periodMs = secondsIntervalMs(iv);
    const dataKey = `${source}|${ticker}|${iv}|${adjusted}|${continuous ? chainDay : ""}`;
    const agg = new SecondsAgg(periodMs, secondsBasis(source).offsetMs);
    setSecSource(null);
    const archiveAbort = new AbortController();
    let archiveLoading = false;
    let stopped = false;
    let lastRefresh = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let waitTimer: ReturnType<typeof setTimeout> | undefined;
    setSecMsg("chart.sec.loadingMoex");
    const refreshSoon = () => {
      const wait = 250 - (Date.now() - lastRefresh);
      if (wait <= 0) {
        lastRefresh = Date.now();
        refreshInd();
      } else if (!timer) {
        timer = setTimeout(() => {
          timer = undefined;
          lastRefresh = Date.now();
          refreshInd();
        }, wait);
      }
    };
    /** the chart still shows the previous symbol / interval until its (empty) series is set by the data effect: wait for it */
    const whenReady = (fn: (engine: ChartEngine) => void, tries = 0) => {
      if (stopped) return;
      const engine = engineRef.current;
      if (engine && dataKeyRef.current === dataKey) return fn(engine);
      if (tries < 40) waitTimer = setTimeout(() => whenReady(fn, tries + 1), 150);
    };
    const loadArchive = (engine: ChartEngine) => {
      if (archiveLoading) return;
      archiveLoading = true;
      const first = engine.getCandles()[0];
      void fetchSecondsPage(ticker, iv, 600, first ? first.t - 1 : undefined, archiveAbort.signal, adjusted).then((page) => {
        if (stopped || dataKeyRef.current !== dataKey) return;
        const before = engine.getCandles()[0];
        const older = page.candles.filter((b) => !before || b.t < before.t);
        if (older.length) {
          if (!before) engine.setData(older); else engine.prependCandles(older);
          setEmpty(false);
          setSecBars(true);
          setSecMsg(null);
          setDataVersion((v) => v + 1);
          refreshInd();
        }
        if (page.state !== "ready") setSecMsg("chart.sec.historyUnavailable");
      }).catch((e) => {
        if (!stopped && e?.name !== "AbortError") setSecMsg("chart.sec.historyUnavailable");
      }).finally(() => { archiveLoading = false; });
    };
    const feed = new MoexSecondsFeed(ticker, sessionUserId, {
      onSnapshot: (snap) =>
        whenReady((engine) => {
          setSecSource(snap.source ?? "tinkoff");
          agg.setSince(snap.since);
          const bars = agg.apply(snap.bars);
          const cs = engine.getCandles();
          if (cs.length === 0) {
            if (bars.length > 0) engine.setData(bars);
          } else {
            // The archive can finish BEFORE the first live snapshot. Merge the WHOLE
            // snapshot, including missing middle bars; seedCandle only updates the tail.
            const merged = new Map(cs.map((b) => [b.t, b]));
            for (const b of bars) merged.set(b.t, b);
            engine.setData([...merged.values()].sort((a, b) => a.t - b.t), true);
          }
          setSecMsg(bars.length > 0 || engine.getCandles().length > 0 ? null : "chart.sec.none");
          if (bars.length > 0) {
            setEmpty(false);
            setSecBars(true);
            setDataVersion((v) => v + 1);
          }
          refreshInd();
          loadArchive(engine);
        }),
      onBars: (wire) =>
        whenReady((engine) => {
          const bars = agg.apply(wire);
          if (bars.length === 0) return;
          const hadBars = engine.getCandles().length > 0;
          for (const b of bars) engine.seedCandle(b);
          if (!hadBars) {
            setEmpty(false);
            setSecBars(true);
            setSecMsg(null);
            setDataVersion((v) => v + 1);
          }
          refreshSoon();
        }),
      onState: setSecState,
      onQuote: (quote) => { publishLiveQuote({ source: "moex", ticker, price: quote.price, time: quote.time }); },
      onRefused: (reason: SecReason) => {
        if (stopped) return;
        // switched off / not for this viewer: the group goes away and the chart returns to one minute
        if (reason === "off" || reason === "guest") {
          setMoexSeconds(false);
          return;
        }
        setSecMsg(`chart.sec.r.${reason}`);
      },
    });
    feed.start();
    whenReady(loadArchive);
    return () => {
      stopped = true;
      archiveAbort.abort();
      feed.stop();
      clearTimeout(timer);
      clearTimeout(waitTimer);
      setSecState(null);
      setSecMsg(null);
    };
  }, [prefsLoaded, engineReady, source, ticker, prefs.interval, adjusted, continuous, chainDay, replayActive, refreshInd, moexSec, sessionStatus, sessionUserId]);

  /* order flow (footprint, volume profile, VWAP / CVD from trades): fetches the trades of what the chart shows */
  const flowClientRef = useRef<OrderFlowClient | null>(null);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !engineReady || !prefsLoaded || source === "none") return;
    // the server keeps trades per minute: a bar shorter than that cannot be split, the flow numbers stay the candle approximation
    if (isSecondsInterval(prefs.interval)) {
      engine.flow.reset();
      engine.flow.avail = "none";
      engine.flow.emit();
      return;
    }
    const client = new OrderFlowClient({
      engine,
      source,
      ticker,
      getOffsetMs: () => shiftRef.current.offsetMs,
      getFootprint: () => csRef.current.settings.footprint,
    });
    flowClientRef.current = client;
    client.start();
    // the indicators' legend values follow the trades too
    const offFlow = engine.flow.subscribe(refreshInd);
    return () => {
      offFlow();
      client.stop();
      flowClientRef.current = null;
    };
  }, [engineReady, prefsLoaded, source, ticker, prefs.interval, refreshInd]);

  /* who needs trade data: the footprint chart type, order flow indicators, volume profile / VWAP drawings */
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !engineReady) return;
    const sync = () => {
      const needs = engine.flow.needs;
      const set = (k: string, on: boolean) => {
        if (on) needs.add(k);
        else needs.delete(k);
      };
      set("footprint", prefs.chartType === "footprint");
      set("ind", indicators.list().some((i) => i.visible && FLOW_INDICATOR_IDS.includes(i.id)));
      set("draw", drawings.listAll().some((d) => FLOW_DRAWING_TOOLS.includes(d.tool)));
      set("big", indicators.list().some((i) => i.visible && i.id === "bigtrades"));
      flowClientRef.current?.kick(120);
    };
    sync();
    const u1 = indicators.subscribe(sync);
    const u2 = drawings.subscribe(sync);
    return () => {
      u1();
      u2();
    };
  }, [engineReady, prefs.chartType, indicators, drawings, source, ticker, prefs.interval]);

  useEffect(() => {
    flowClientRef.current?.kick(200);
  }, [cs.footprint.stepTicks]);

  /* MOEX ALGOPACK (Promo datasets for the FUTOI / SuperCandles / Mega Alerts / HI2 indicators): the server serves them to entitled requesters only */
  const algoClientRef = useRef<AlgoClient | null>(null);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !engineReady || !prefsLoaded || source === "none") return;
    const client = new AlgoClient({ engine, source, ticker, getTzMs: () => shiftRef.current.tzMs });
    algoClientRef.current = client;
    client.start();
    const off = engine.algo.subscribe(refreshInd);
    return () => {
      off();
      client.stop();
      algoClientRef.current = null;
    };
  }, [engineReady, prefsLoaded, source, ticker, prefs.interval, refreshInd]);

  /* which ALGOPACK datasets the indicators on the chart need */
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !engineReady) return;
    const sync = () => {
      const want = new Set<AlgoNeed>();
      for (const i of indicators.list()) if (i.visible) for (const n of getIndicatorDef(i.id)?.algo ?? []) want.add(n);
      const needs = engine.algo.needs;
      let changed = false;
      for (const n of Array.from(needs)) if (!want.has(n)) (needs.delete(n), (changed = true));
      for (const n of want) if (!needs.has(n)) (needs.add(n), (changed = true));
      if (changed) algoClientRef.current?.kick(150);
    };
    sync();
    return indicators.subscribe(sync);
  }, [engineReady, indicators, source, ticker, prefs.interval]);

  /* the footprint needs wide bars: zoom in once when it is picked */
  useEffect(() => {
    if (prefs.chartType === "footprint") engineRef.current?.ensureMinSpacing(64);
  }, [engineReady, prefs.chartType]);

  /* alerts: a fixed-level alert dragged with the mouse saves its new level (a refused save puts the line back) */
  const alertUpdate = alertsApi.update;
  useEffect(() => {
    // an alert on an indicator value lives in this terminal (localStorage): its new level is saved here; a price alert goes to the server
    alertsLayer.onMove = async (id, price) => {
      if (id.startsWith("ind:")) {
        updateIndAlert(id, { level: price, lastSide: 0, status: "active" });
        return true;
      }
      return (await alertUpdate(id, { price })).ok;
    };
    return () => {
      alertsLayer.onMove = null;
    };
  }, [alertsLayer, alertUpdate]);

  /* alerts: pinned ones (kept on this device) cannot be dragged; a double click on an alert's line opens its editor */
  const [lockedAlerts, setLockedAlerts] = useState<string[]>([]);
  const [alertEdit, setAlertEdit] = useState<{ id: string; x: number; y: number } | null>(null);
  /* alerts on indicator values (RSI = 20 ...): the terminal's own, evaluated here on the values it computes */
  const [indAlertUi, setIndAlertUi] = useState<{ uid: string | null; editId: string | null } | null>(null);
  const indAlerts = useIndicatorAlerts(indicators, source, ticker, engineReady);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem("fomo-alert-locks") || "[]");
      if (Array.isArray(v)) setLockedAlerts(v.filter((x): x is string => typeof x === "string"));
    } catch {
      /* no storage */
    }
  }, []);
  const setAlertLock = useCallback((id: string, on: boolean) => {
    setLockedAlerts((cur) => {
      const next = on ? [...new Set([...cur, id])] : cur.filter((x) => x !== id);
      try {
        localStorage.setItem("fomo-alert-locks", JSON.stringify(next));
      } catch {
        /* no storage */
      }
      return next;
    });
  }, []);
  useEffect(() => {
    alertsLayer.setLocked(lockedAlerts);
  }, [alertsLayer, lockedAlerts]);
  useEffect(() => {
    alertsLayer.onEdit = (id, x, y) => (id.startsWith("ind:") ? setIndAlertUi({ uid: null, editId: id }) : setAlertEdit({ id, x, y }));
    return () => {
      alertsLayer.onEdit = null;
    };
  }, [alertsLayer]);

  /* alerts: paint the active ones of this symbol on the chart */
  const { alerts: allAlerts } = alertsApi;
  useEffect(() => {
    alertsLayer.setMarks(
      allAlerts
        .filter((a) => a.status === "active" && a.source === source && a.dataTicker === ticker)
        .map((a) => ({ id: a.id, kind: a.kind, price: a.price, line: a.line }))
        .concat(
          indAlerts.here
            .filter((a) => a.status === "active")
            .map((a) => ({ id: a.id, kind: "price", price: a.level, line: null, paneId: indicators.indicatorValues().find((v) => v.id === a.indId)?.pane ?? "main" })),
        ),
    );
  }, [allAlerts, source, ticker, alertsLayer, indAlerts.here, indicators, indKey]);

  /* economic calendar events on the time axis (chart time = real UTC + offsetMs; the layer fetches the visible range lazily) */
  useEffect(() => {
    eventsLayer.setLabels({ act: t("ec.act"), fcst: t("ec.fcst"), prev: t("ec.prev"), more: t("ec.ov.more", { n: "{n}" }) });
  }, [eventsLayer, t]);
  useEffect(() => {
    eventsLayer.setTimeOffset(offsetMs);
  }, [eventsLayer, offsetMs]);
  useEffect(() => {
    eventsLayer.setZone(resolveZone(cs.tz, source), LOCALES[locale] ?? "ru-RU");
  }, [eventsLayer, cs.tz, source, locale]);
  useEffect(() => {
    eventsLayer.setFilter(calPrefs.chart.impacts, calPrefs.countries, calPrefs.moex, calPrefs.commodities, calPrefs.russia);
    eventsLayer.setEnabled(calPrefs.chart.on);
  }, [eventsLayer, calPrefs.chart.on, calPrefs.chart.impacts, calPrefs.countries, calPrefs.moex, calPrefs.commodities, calPrefs.russia]);
  // roll marks on a continuous futures series: where the chain switched contracts
  useEffect(() => {
    rollLayer.setTimeOffset(offsetMs);
  }, [rollLayer, offsetMs]);
  useEffect(() => {
    rollLayer.setSeries(ticker, source);
  }, [rollLayer, ticker, source]);
  useEffect(() => {
    rollLayer.setLabel(t("cs.rollMark"));
  }, [rollLayer, t]);

  const openAlerts = useCallback((draft: AlertDraft | null) => {
    setAlertDraft(draft);
    setAlertsOpen(true);
  }, []);

  /** Alert at a price: the one under the pointer when it is over the chart, else the last close. */
  const openAlertAtCursor = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const candles = engine.getCandles();
    const raw = alertsLayer.getPointerPrice() ?? candles[candles.length - 1]?.c;
    if (raw === undefined || !Number.isFinite(raw)) {
      openAlerts(null);
      return;
    }
    openAlerts({ price: Number(raw.toFixed(engine.getPrecision())) });
  }, [alertsLayer, openAlerts]);

  /** Alert that follows the selected line; anchors go from chart time back to real UTC ms. */
  const openAlertFromDrawing = useCallback(() => {
    const g = drawings.getSelectedGeometry();
    if (!g || g.points.length === 0) return;
    const { offsetMs } = shiftRef.current;
    const pts = g.points.map((pt) => ({ t: Math.round(pt.t - offsetMs), p: pt.p }));
    const p1 = pts[0];
    openAlerts({ price: p1.p, line: { tool: g.tool, p1, p2: pts[1] ?? p1 } });
  }, [drawings, openAlerts]);

  // Alt+A: alert at the cursor price
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (!ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.code !== "KeyA" || ev.defaultPrevented || !activeRef.current) return;
      const el = document.activeElement as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable) return;
      ev.preventDefault();
      openAlertAtCursor();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openAlertAtCursor]);

  /* context menu: right click, or a long press on a drawing (touch); the browser menu never shows over the chart */
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let lastOpen = 0;
    let lastPointerType = "mouse";
    const onPointer = (e: PointerEvent) => { lastPointerType = e.pointerType || "mouse"; };
    const open = (clientX: number, clientY: number, forcedId?: string | null, pointerType = "mouse") => {
      const engine = engineRef.current;
      if (!engine) return;
      const r = host.getBoundingClientRect();
      const scale = appDisplayScale();
      const x = (clientX - r.left) / scale - engine.getPlotOffsetX();
      const y = (clientY - r.top) / scale;
      const inMain = engine.getPaneAtY(y) === "main" && x >= 0 && x <= engine.getPlotSize().width && y <= engine.getPlotSize().height;
      let id: string | null = null;
      if (forcedId !== undefined) id = forcedId;
      else if (inMain) id = drawings.selectAtPoint(x, y, pointerType);
      const price = inMain ? engine.yToPrice("main", y) : NaN;
      const time = inMain ? engine.xToTime(x) : NaN;
      const okPrice = Number.isFinite(price) && Number.isFinite(time);
      lastOpen = Date.now();
      setMenu({
        clientX,
        clientY,
        local: inMain ? { x, y } : null,
        drawingId: id,
        price: okPrice ? price : null,
        priceText: okPrice ? formatPrice(price, engine.getPrecision(), engine.opts.locale) : "",
        time: okPrice ? time : null,
      });
    };
    const onCtx = (e: MouseEvent) => {
      e.preventDefault();
      if ((e as PointerEvent).pointerType === "touch" || lastPointerType === "touch") return;
      // a touch long press fires both the controller callback and this event: keep the first
      if (Date.now() - lastOpen < 900) return;
      open(e.clientX, e.clientY, undefined, (e as PointerEvent).pointerType || "mouse");
    };
    host.addEventListener("contextmenu", onCtx);
    host.addEventListener("pointerdown", onPointer, true);
    drawings.setContextMenuHandler(({ x, y, id }) => {
      if (lastPointerType === "touch") return;
      const r = host.getBoundingClientRect();
      const scale = appDisplayScale();
      open(r.left + ((engineRef.current?.getPlotOffsetX() ?? 0) + x) * scale, r.top + y * scale, id);
    });
    return () => {
      host.removeEventListener("contextmenu", onCtx);
      host.removeEventListener("pointerdown", onPointer, true);
      drawings.setContextMenuHandler(null);
    };
  }, [drawings]);

  /* drawing properties dialog: the style bar gear, a double click and the context menu ask the controller for it */
  useEffect(() => {
    drawings.setSettingsHandler((id) => setSettingsId(id));
    return () => drawings.setSettingsHandler(null);
  }, [drawings]);
  useEffect(() => {
    drawings.setLabels({ qty: t("draw.lbl.qty"), risk: t("draw.lbl.risk"), reward: t("draw.lbl.reward") });
  }, [drawings, t]);

  /* fullscreen */
  useEffect(() => {
    const onFs = () => {
      const on = document.fullscreenElement === wrapRef.current;
      setFullscreen(on);
      if (!on) setFocusMode(false); // left the browser's full screen (Esc): the chart-only mode goes with it
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);
  const toggleFullscreen = () => {
    if (appPage && !wideApp && appExpand) { appExpand(); return; }
    if (document.fullscreenElement) document.exitFullscreen();
    else wrapRef.current?.requestFullscreen?.();
  };
  /* chart-only mode (the ⛶ of the price chart's window): the toolbar, the drawing tools and the right panel go away, the chart takes the whole screen (the browser's full screen too where it exists). Esc or the same button brings everything back. */
  const [focusMode, setFocusMode] = useState(false);
  const zen = focusMode && !appFull && !appPage && !embedded;
  const toggleFocus = () => {
    // App pages keep their navigation/toolbar when a chart window is expanded.
    if (appPage && appExpand) { appExpand(); return; }
    if (focusMode) {
      setFocusMode(false);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    } else {
      setFocusMode(true);
      try {
        void wrapRef.current?.requestFullscreen?.()?.catch(() => {});
      } catch {}
    }
  };
  useEffect(() => {
    if (!focusMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || [...document.querySelectorAll('[role="dialog"]')].some((d) => d.getClientRects().length > 0)) return;
      setFocusMode(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [focusMode]);

  /** Candles on the chart as a CSV file: time is exchange time for MOEX (Moscow) and UTC for crypto. */
  const exportCandlesCsv = () => {
    const candles = engineRef.current?.getCandles() ?? [];
    if (!candles.length) return;
    const pad = (n: number) => String(n).padStart(2, "0");
    const stamp = (ms: number) => {
      const d = new Date(ms);
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    };
    const head = source === "moex" ? "time_msk" : "time_utc";
    const rows = candles.map((c) => `${stamp(c.t)},${c.o},${c.h},${c.l},${c.c},${c.v}`);
    const blob = new Blob([`${head},open,high,low,close,volume\n${rows.join("\n")}\n`], { type: "text/csv;charset=utf-8" });
    void saveBlobAsFile(blob, `${instrument.ticker}_${prefs.interval}.csv`);
  };

  const [publish, setPublish] = useState<{ draft: ChartIdeaDraft | null; error?: string } | null>(null);

  /** The picture of the chart: with extra windows on screen they are put together with the price chart as they are laid out. */
  const snapshotUrl = (): string | undefined => {
    const eng = engineRef.current;
    if (!eng) return undefined;
    const stack = indicators.windowsOn() ? indicators.windowStack() : [];
    return stack.length > 1 ? composeWindows(eng, stack) : eng.screenshot();
  };

  const screenshot = () => {
    const url = snapshotUrl();
    if (!url) return;
    void saveDataUrlAsFile(url, `${ticker}-${prefs.interval}.png`);
  };

  /** Share the chart: its picture through the system share sheet when it can take files, else the link, else the link goes to the clipboard. */
  const shareChart = async () => {
    const link = typeof location !== "undefined" ? location.href : "";
    try {
      const url = snapshotUrl();
      if (url && typeof navigator.canShare === "function") {
        const blob = await (await fetch(url)).blob();
        const file = new File([blob], `${ticker}-${prefs.interval}.png`, { type: "image/png" });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: mainTitle, url: link });
          return;
        }
      }
      if (typeof navigator.share === "function") {
        await navigator.share({ title: mainTitle, url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
    } catch {
      /* cancelled or not allowed */
    }
  };

  const copyScreenshot = async () => {
    const url = snapshotUrl();
    if (!url) return;
    try {
      const blob = await (await fetch(url)).blob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    } catch {
      screenshot();
    }
  };

  /* visible range buttons: load enough history if needed, then zoom to the last N bars */
  const applyRange = async (r: RangeId) => {
    const engine = engineRef.current;
    if (!engine || rangeBusy || replay.mode !== "off") return;
    let candles = engine.getCandles();
    if (candles.length === 0) return;
    const gen = genRef.current;
    const iv = prefs.interval;
    const lastT = candles[candles.length - 1].t;
    let target: number;
    if (r === "all") target = -Infinity;
    else if (r === "ytd") target = Date.UTC(new Date(lastT).getUTCFullYear(), 0, 1);
    else target = lastT - (RANGE_DAYS[r] ?? 30) * DAY_MS;

    setRangeBusy(true);
    try {
      const maxRounds = r === "all" ? 40 : 25;
      for (let round = 0; round < maxRounds; round++) {
        if (gen !== genRef.current) return;
        const first = engine.getCandles()[0];
        if (!first || first.t <= target || !engine.hasMoreHistory) break;
        let waited = 0;
        while (loadingHistory.current && waited < 3000) {
          await new Promise((res) => setTimeout(res, 100));
          waited += 100;
        }
        if (gen !== genRef.current) return;
        loadingHistory.current = true;
        try {
          const { candles: older } = await fetchBars(source, ticker, iv, 500, first.t - 1, adjusted);
          if (gen !== genRef.current) return;
          engine.prependCandles(older);
          refreshInd();
          extendComparesRef.current();
          if (older.length === 0) break;
        } finally {
          loadingHistory.current = false;
        }
      }
      candles = engine.getCandles();
      const n = candles.length;
      let bars = n;
      if (r !== "all") {
        let idx = n - 1;
        while (idx > 0 && candles[idx - 1].t >= target) idx--;
        bars = n - idx;
      }
      engine.showLastBars(Math.max(10, bars));
    } finally {
      setRangeBusy(false);
    }
  };

  /* go to a date: load older bars when needed, then centre on it */
  const goToDate = async (iso: string) => {
    const engine = engineRef.current;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!engine || !m || rangeBusy || replay.mode !== "off") return;
    const wall = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    const target = wall - engine.getTimeShiftAt(wall);
    const gen = genRef.current;
    const iv = prefs.interval;
    setRangeBusy(true);
    try {
      for (let round = 0; round < 40; round++) {
        if (gen !== genRef.current) return;
        const first = engine.getCandles()[0];
        if (!first || first.t <= target || !engine.hasMoreHistory) break;
        let waited = 0;
        while (loadingHistory.current && waited < 3000) {
          await new Promise((res) => setTimeout(res, 100));
          waited += 100;
        }
        if (gen !== genRef.current) return;
        loadingHistory.current = true;
        try {
          const { candles: older } = await fetchBars(source, ticker, iv, 500, first.t - 1, adjusted);
          if (gen !== genRef.current) return;
          engine.prependCandles(older);
          refreshInd();
          extendComparesRef.current();
          if (older.length === 0) break;
        } finally {
          loadingHistory.current = false;
        }
      }
      const cs2 = engine.getCandles();
      if (cs2.length && target >= cs2[cs2.length - 1].t) engine.scrollToLatest();
      else engine.centerOn(target);
    } finally {
      setRangeBusy(false);
    }
  };

  /* compare / overlay symbols */
  const loadCompare = useCallback(
    async (c: CompareState, iv: string, token: { cancelled: boolean }) => {
      const engine = engineRef.current;
      if (!engine) return;
      try {
        const { candles, tzMin } = await fetchBars(c.source, c.ticker, iv, 600);
        if (token.cancelled) return;
        // bring the other exchange's clock onto the main chart's clock
        const cmpTz = c.source === "moex" ? tzMin * 60_000 : 0;
        const cmpOffset = (c.source === "moex" ? MSK_MS : 0) - cmpTz;
        const shift = shiftRef.current.offsetMs - cmpOffset;
        const mapped = shift === 0 ? candles : candles.map((k) => ({ ...k, t: k.t + shift }));
        compareData.current.set(c.id, mapped);
        compareShift.current.set(c.id, shift);
        engine.setCompareData(c.id, mapped);
        setCompares((list) => list.map((x) => (x.id === c.id ? { ...x, loading: false, failed: mapped.length === 0 } : x)));
      } catch {
        if (!token.cancelled) setCompares((list) => list.map((x) => (x.id === c.id ? { ...x, loading: false, failed: true } : x)));
      }
    },
    []
  );

  const addCompare = (inst: TerminalInstrument) => {
    const engine = engineRef.current;
    if (!engine || inst.source === "none") return;
    const id = `${inst.source}:${inst.dataTicker}`;
    if (compares.some((c) => c.id === id) || (inst.source === source && inst.dataTicker === ticker)) return;
    const color = COMPARE_COLORS[compares.length % COMPARE_COLORS.length];
    const state: CompareState = { id, source: inst.source, ticker: inst.dataTicker, label: inst.ticker, color, mode: "percent", visible: true, loading: true };
    setCompares((l) => [...l, state]);
    engine.addCompare({ id, label: inst.ticker, color, mode: "percent", candles: [] });
    // same scale as percent, like TradingView
    if (cs.scale.mode === "regular") csApi.update((x) => ({ ...x, scale: { ...x.scale, mode: "percent" } }));
    void loadCompare(state, prefs.interval, { cancelled: false });
  };

  // older history of the main symbol was loaded: compared symbols reach back as far
  extendComparesRef.current = async () => {
    const engine = engineRef.current;
    const mainFirst = engine?.getCandles()[0]?.t;
    if (!engine || mainFirst === undefined) return;
    const iv = prefs.interval;
    for (const c of compareList.current) {
      const cur = compareData.current.get(c.id);
      if (!cur || cur.length === 0 || cur[0].t <= mainFirst || compareExtending.current.has(c.id)) continue;
      compareExtending.current.add(c.id);
      try {
        const shift = compareShift.current.get(c.id) ?? 0;
        const { candles } = await fetchBars(c.source, c.ticker, iv, 500, cur[0].t - shift - 1);
        const fresh = candles.map((k) => ({ ...k, t: k.t + shift })).filter((k) => k.t < cur[0].t);
        const now = compareData.current.get(c.id);
        if (fresh.length && now && now[0].t === cur[0].t) {
          const next = fresh.concat(now);
          compareData.current.set(c.id, next);
          engine.setCompareData(c.id, next);
        }
      } catch {
      } finally {
        compareExtending.current.delete(c.id);
      }
    }
  };
  compareList.current = compares;

  const toggleCompare = (id: string) => {
    const c = compareList.current.find((x) => x.id === id);
    if (!c) return;
    engineRef.current?.updateCompare(id, { visible: !c.visible });
    setCompares((l) => l.map((x) => (x.id === id ? { ...x, visible: !x.visible } : x)));
  };
  const setCompareMode = (id: string, mode: "percent" | "own") => {
    engineRef.current?.updateCompare(id, { mode });
    setCompares((l) => l.map((x) => (x.id === id ? { ...x, mode } : x)));
  };

  const removeCompare = (id: string) => {
    engineRef.current?.removeCompare(id);
    compareData.current.delete(id);
    setCompares((l) => l.filter((c) => c.id !== id));
  };

  // the interval or the main symbol changed: compared symbols follow
  useEffect(() => {
    if (dataVersion === 0 || compares.length === 0) return;
    const token = { cancelled: false };
    for (const c of compares) void loadCompare({ ...c, loading: false }, prefs.interval, token);
    return () => {
      token.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  // compared symbols get their newest bars now and then
  useEffect(() => {
    if (compares.length === 0 || replayActive) return;
    const iv = prefs.interval;
    const id = setInterval(async () => {
      if (document.hidden) return;
      const engine = engineRef.current;
      if (!engine) return;
      for (const c of compares) {
        const cur = compareData.current.get(c.id);
        if (!cur || cur.length === 0) continue;
        try {
          const { candles, tzMin } = await fetchBars(c.source, c.ticker, iv, 3);
          const cmpTz = c.source === "moex" ? tzMin * 60_000 : 0;
          const shift = shiftRef.current.offsetMs - ((c.source === "moex" ? MSK_MS : 0) - cmpTz);
          const next = cur.slice();
          for (const k of candles) {
            const kk = { ...k, t: k.t + shift };
            const last = next[next.length - 1];
            if (kk.t === last.t) next[next.length - 1] = kk;
            else if (kk.t > last.t) next.push(kk);
          }
          compareData.current.set(c.id, next);
          engine.setCompareData(c.id, next);
        } catch {}
      }
    }, 60_000);
    return () => clearInterval(id);
  }, [compares, prefs.interval, replayActive]);

  /** The compared symbol as a candlestick chart in a window of its own (the chart windows of «Окно»). */
  const compareToWindow = (id: string) => {
    const c = compareList.current.find((x) => x.id === id);
    if (!c || !indicators.canAddWindow() || !indicators.canMakeChart()) return;
    const wid = indicators.addWindow();
    if (wid) indicators.makeChart(wid, c.source, c.ticker);
  };
  const compareToWindowOk = winGeo.available && indicators.canAddWindow() && indicators.canMakeChart();

  const compareLegend = (inline: boolean) => (
    <CompareLegend
      inline={inline}
      items={compareItems}
      right={cs.scale.side === "left" ? 12 : 84}
      onToggle={toggleCompare}
      onWindow={compareToWindowOk ? compareToWindow : undefined}
      onRemove={removeCompare}
      onColor={(id, color) => {
        engineRef.current?.updateCompare(id, { color });
        setCompares((l) => l.map((x) => (x.id === id ? { ...x, color } : x)));
      }}
      onMode={setCompareMode}
    />
  );

  const compareItems: CompareItem[] = compares.map((c) => ({ id: c.id, label: c.label, color: c.color, mode: c.mode, visible: c.visible, loading: c.loading, failed: c.failed }));

  /* layouts and templates */
  const getTemplate = (withDrawings: boolean): ChartTemplateData => ({
    v: 1,
    settings: cs,
    chartType: prefs.chartType,
    showVolume: prefs.showVolume,
    showGrid: prefs.showGrid,
    showWatermark: prefs.showWatermark,
    indicators: indicators.serializeTemplate(),
    drawings: withDrawings ? drawings.serialize() : undefined,
  });
  const applyTemplate = (d: ChartTemplateData) => {
    // the interval favourites belong to the user, not to a template
    csApi.replace({ ...normalizeSettings(d.settings), ui: csApi.settings.ui });
    update({ chartType: d.chartType, showVolume: d.showVolume, showGrid: d.showGrid, showWatermark: d.showWatermark });
    if (d.indicators) indicators.restoreTemplate(d.indicators);
    if (d.drawings) drawings.restore(d.drawings);
  };
  const getLayout = (): ChartLayoutData => ({ v: 1, source, ticker, name: instrument.name, interval: prefs.interval, template: getTemplate(true) });
  const applyLayout = (l: ChartLayoutData) => {
    const same = l.source === source && l.ticker === ticker;
    if (l.template.drawings && !same) saveDrawingsFor(l.source, l.ticker, l.template.drawings);
    applyTemplate(same ? l.template : { ...l.template, drawings: undefined });
    update({ interval: l.interval });
    if (!same) handleSelectRef.current(findInstrument(l.source, l.ticker) ?? adHocInstrument(l.source as ChartSource, l.ticker));
  };

  const openSettings = useCallback((tab?: SettingsTab) => {
    if (tab) setCsTab(tab);
    setCsOpen(true);
  }, []);

  /* linked charts: crosshair and visible time range travel through the layout's hub */
  useEffect(() => {
    const engine = engineRef.current;
    if (!hub || !engine || !engineReady) return;
    const id = storageId ?? "main";
    let lastKey = "";
    let quiet = 0;
    engine.onCrosshairMove = (t) => hub.emitCrosshair(id, t);
    engine.onViewChange = () => {
      if (!hub.range || Date.now() < quiet) return;
      const r = engine.getVisibleTimeRange();
      const key = `${Math.round(r.from / 1000)}:${Math.round(r.to / 1000)}`;
      if (key === lastKey) return;
      lastKey = key;
      hub.emitRange(id, r);
    };
    const u1 = hub.onCrosshair((from, tm) => {
      if (from !== id) engine.setExternalCrosshair(hub.crosshair ? tm : null);
    });
    const u2 = hub.onRange((from, r) => {
      if (from === id || !hub.range) return;
      lastKey = `${Math.round(r.from / 1000)}:${Math.round(r.to / 1000)}`;
      quiet = Date.now() + 120;
      engine.setVisibleTimeRange(r.from, r.to);
    });
    return () => {
      u1();
      u2();
      engine.onCrosshairMove = null;
      engine.onViewChange = null;
      engine.setExternalCrosshair(null);
    };
  }, [hub, engineReady, storageId]);

  /* hotkeys: zoom, scroll, help, settings ... */
  const modalOpenRef = useRef(false);
  modalOpenRef.current = csOpen || shortcutsOpen || searchOpen || indOpen || alertsOpen || comparePick;
  const hotkeyActions = useRef({ toggleFullscreen: () => {}, screenshot: () => {} });
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.defaultPrevented) return;
      if (!activeRef.current) return;
      const el = document.activeElement as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable) return;
      const engine = engineRef.current;
      const mod = ev.ctrlKey || ev.metaKey;
      if (ev.key === "?" || (ev.shiftKey && ev.code === "Slash")) {
        ev.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (modalOpenRef.current || mod) return;
      if (ev.altKey) {
        if (ev.code === "KeyR") engine?.resetView();
        else if (ev.code === "KeyG") setGotoSignal((n) => n + 1);
        else if (ev.code === "KeyP") setCsOpen(true);
        else if (ev.code === "KeyS") hotkeyActions.current.screenshot();
        else return;
        ev.preventDefault();
        return;
      }
      if (!engine) return;
      if (ev.shiftKey && ev.code === "KeyF") {
        ev.preventDefault();
        hotkeyActions.current.toggleFullscreen();
        return;
      }
      switch (ev.key) {
        case "+":
        case "=":
          engine.zoomBy(1.25);
          break;
        case "-":
        case "_":
          engine.zoomBy(0.8);
          break;
        case "ArrowLeft":
          engine.scrollBy(ev.shiftKey ? -10 : -1);
          break;
        case "ArrowRight":
          engine.scrollBy(ev.shiftKey ? 10 : 1);
          break;
        case "End":
          engine.scrollToLatest();
          break;
        case "Home":
          engine.scrollToStart();
          break;
        default:
          return;
      }
      ev.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const handleSelect = (inst: TerminalInstrument) => {
    // Run on the click, including a click on the already selected symbol.
    if (indicators.openMainIfEmpty()) focusChart(null);
    onSelectSymbol?.(inst);
    if (!isDesktop) setMobilePanel(false);
  };

  const handleDropSymbol = (inst: TerminalInstrument) => {
    indicators.openMainIfEmpty();
    focusChart(null);
    (onDropSymbol ?? onSelectSymbol)?.(inst);
    if (!isDesktop) setMobilePanel(false);
  };

  const focusedWindow = winGeo.ws?.wins.find((w) => w.id === indicators.focusedChart() && w.id !== "main" && w.kind === "chart");
  const panelInstrument = focusedWindow
    ? findInstrument((focusedWindow.src ?? source) as ChartSource, focusedWindow.tk ?? ticker) ?? adHocInstrument((focusedWindow.src ?? source) as ChartSource, focusedWindow.tk ?? ticker)
    : instrument;
  const handlePanelSelect = (inst: TerminalInstrument) => {
    if (focusedWindow) pickWindowSymbol(focusedWindow.id, inst);
    else handleSelect(inst);
    if (!isDesktop) setMobilePanel(false);
  };

  const onTab = (tab: PanelTab) => {
    if (!isDesktop) {
      update({ panelTab: tab });
      setMobilePanel(true);
    } else if (prefs.panelOpen && prefs.panelTab === tab) update({ panelOpen: false });
    else update({ panelOpen: true, panelTab: tab });
  };

  const panelVisible = isDesktop ? prefs.panelOpen : mobilePanel;
  /* app-only terminal page: hand the page the chart's actions and keep it told about the interval / delay / badges */
  const ownAppActions: AppChartHandle = {
      setInterval: (id) => {
        update({ interval: id });
        onIntervalChange?.(id);
      },
      applyRange: (r) => void applyRange(r),
      openSearch: () => setSearchOpen(true),
      openAlerts: () => openAlerts(null),
      openIndicators: () => setIndOpen(true),
      toggleIndicators: () => setIndOpen((v) => !v),
      openSettings: () => openSettings(),
      addWindow: () => void indicators.addWindow(),
      toggleDrawTools: () => setToolsOpen((v) => !v),
      openWatchlist: () => onTab("watchlist"),
      setFavIntervals: (list) => csApi.update((x) => ({ ...x, ui: { ...x.ui, favIntervals: list } })),
      openCompare: () => setComparePick(true),
      openMacSheet: (seg) => setMacSheet(seg ?? "tools"),
    };
  const onAppStateRef = useRef(onAppState);
  onAppStateRef.current = onAppState;
  const sideWatch = !!appPage && prefsLoaded && isDesktop;
  const handleSelectRef = useRef(handleSelect);
  handleSelectRef.current = handleSelect;
  hotkeyActions.current = { toggleFullscreen, screenshot };
  const scaleModeNow = cs.scale.mode;
  const setScaleMode = (m: ScaleMode) => csApi.update((x) => ({ ...x, scale: { ...x.scale, mode: m } }));

  const ownToolbarElement = (
      <TopToolbar
        emptySymbol={chartsEmpty}
        indicators={indicators}
        mobileInstruments={mobileInstruments}
        instrument={instrument}
        interval={prefs.interval}
        onInterval={(id) => {
          update({ interval: id });
          onIntervalChange?.(id);
        }}
        chartType={prefs.chartType}
        onChartType={(c) => update({ chartType: c })}
        onOpenSearch={() => (phoneFs ? setSearchOpen((v) => !v) : setSearchOpen(true))}
        onPickInstrument={handleSelect}
        onOpenIndicators={() => (phoneFs ? setIndOpen((v) => !v) : setIndOpen(true))}
        windows={{ available: winGeo.available, count: winCount, canAdd: indicators.canAddWindow(), onAdd: () => void indicators.addWindow() }}
        onOpenAlerts={() => (phoneFs && alertsOpen ? setAlertsOpen(false) : isDesktop && !embedded && !compact ? onTab("alerts") : openAlerts(null))}
        alertCount={alertsApi.activeCount}
        indicatorCount={indCount}
        replay={replay}
        drawings={drawings}
        toggles={{ showVolume: prefs.showVolume, showGrid: prefs.showGrid, showWatermark: prefs.showWatermark }}
        onToggle={(k: ToggleKey, v: boolean) => update({ [k]: v } as Partial<Prefs>)}
        onResetView={() => engineRef.current?.resetView()}
        onScreenshot={screenshot}
        onFullscreen={appTb && appExpand ? appExpand : toggleFullscreen}
        fullscreen={fullscreen}
        onToggleTools={() => setToolsOpen((v) => !v)}
        toolsOpen={toolsOpen}
        onTogglePanel={() => setMobilePanel((v) => !v)}
        panelOpen={mobilePanel}
        favIntervals={cs.ui.favIntervals}
        onFavIntervals={(list) => csApi.update((x) => ({ ...x, ui: { ...x.ui, favIntervals: list } }))}
        onOpenSettings={() => (phoneFs && csOpen ? setCsOpen(false) : openSettings())}
        onOpenCompare={() => setComparePick(true)}
        compareCount={compares.length}
        compareMenu={{
          items: compareItems,
          onToggle: toggleCompare,
          onRemove: removeCompare,
          onMode: setCompareMode,
          onWindow: compareToWindow,
          canWindow: compareToWindowOk,
          onClear: () => compares.forEach((c) => removeCompare(c.id)),
        }}
        settingsApi={csApi}
        transformBox={transformBox}
        templates={{ getTemplate, applyTemplate, getLayout, applyLayout, applyIndicators: (json) => indicators.restoreTemplate(json) }}
        onScreenshotCopy={copyScreenshot}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        extra={toolbarExtra}
        appFull={appFull}
        phone={!!appFull && !wideApp}
        phOpen={indOpen ? "ind" : alertsOpen ? "alerts" : csOpen ? "settings" : searchOpen ? "asset" : null}
        onExportCsv={exportCandlesCsv}
        onShare={() => void shareChart()}
        lead={appFull ? appFullLead : undefined}
      />
  );
  const ownBottomElement = (
          <BottomBar
            source={source}
            autoScale={autoScale}
            logScale={scaleModeNow === "log"}
            onAuto={() => engineRef.current?.setAutoScale(!autoScale)}
            onLog={() => setScaleMode(scaleModeNow === "log" ? "regular" : "log")}
            backAdjust={adjusted}
            onBackAdjust={continuous ? () => update({ backAdjust: !prefs.backAdjust }) : undefined}
            denseCandles={prefs.denseCandles}
            onDenseCandles={() => update({ denseCandles: !prefs.denseCandles })}
            onRange={applyRange}
            rangeBusy={rangeBusy || replayActive}
            scaleMode={scaleModeNow}
            onScaleMode={setScaleMode}
            tz={cs.tz}
            zone={resolveZone(cs.tz, source)}
            onTz={(tz) => csApi.update((x) => ({ ...x, tz }))}
            onGoToDate={goToDate}
            gotoSignal={gotoSignal}
          />
  );
  ownControlsRef.current = { toolbar: ownToolbarElement.props, bottom: ownBottomElement, drawings, indicators, alertsApi, calendarZone: resolveZone(cs.tz, source), getEngine, appActions: ownAppActions, appState: { interval: shownInterval(prefs.interval, source), delayed: candlesDelayed || quoteDelayedMark, sideWatch, favIntervals: cs.ui.favIntervals, source, chips: appMac ? macChips : undefined } };
  const activeControls = (focusWin && windowControls.current.get(focusWin)?.current) || ownControlsRef.current;
  if (appHandle) appHandle.current = { ...activeControls.appActions, addWindow: ownAppActions.addWindow, toggleDrawTools: ownAppActions.toggleDrawTools, openWatchlist: ownAppActions.openWatchlist, openMacSheet: ownAppActions.openMacSheet };
  const activeAppState = activeControls.appState;
  const publishChart = () => {
    try {
      const engine = activeControls.getEngine();
      if (!engine || !engine.getCandles().length) throw new Error("empty chart");
      const chosen = activeControls.toolbar.instrument;
      const draft: ChartIdeaDraft = {
        image: engine.screenshot(), ticker: chosen.ticker, dataTicker: chosen.dataTicker,
        name: instName(chosen, t), source: chosen.source, interval: activeControls.toolbar.interval,
      };
      if (!validChartDraft(draft)) throw new Error("invalid picture");
      setPublish({ draft });
    } catch { setPublish({ draft: null, error: t("chart.publish.captureError") }); }
  };

  useEffect(() => {
    onAppStateRef.current?.({ ...activeAppState, sideWatch, windows: winGeo.available ? { count: winCount, canAdd: indicators.canAddWindow() } : undefined, sheetOpen: !!macSheet });
  }, [activeAppState.interval, activeAppState.delayed, activeAppState.favIntervals, activeAppState.source, activeAppState.chips, sideWatch, winGeo.available, winCount, indicators, macSheet]);

  useEffect(() => { onControlsChanged?.(); }, [onControlsChanged, prefs, cs, source, ticker, name, indCount, compares, alertsApi.activeCount, replay.mode, indOpen, searchOpen, alertsOpen, csOpen, fullscreen, candlesDelayed, quoteDelayedMark, macChips, autoScale, rangeBusy, replayActive, gotoSignal]);

  return (
    <div ref={wrapRef} data-tv="wrap" className="flex flex-col w-full h-full min-h-0 bg-[var(--tv3-canvas)] text-[var(--tv3-text)] select-none">
      {/* design v3: floating cards on the canvas: [drawing tools] [chart card: toolbar + chart + bottom bar] [right panel] */}
      <div data-tv="row" className={`relative isolate flex flex-1 min-h-0 ${embedded ? "" : compact ? "md:gap-2" : "md:gap-2 md:p-2"}`}>
          {!embedded && !zen && <div ref={setFavoritesHost} className="pointer-events-none absolute inset-0 z-[60]" />}
        {/* drawing tools (the toolbar is its own card; on a phone it is a drawer under the top toolbar) */}
        <div
          data-tv="rail"
          className={`${embedded || zen ? "!hidden " : ""}${toolsOpen ? "flex" : "hidden"} md:flex absolute md:static left-0 ${appPage ? "top-0" : "top-[46px]"} md:top-auto bottom-0 z-30 md:z-auto shrink-0 min-h-0 bg-[var(--tv3-card)] md:bg-transparent border-r border-[var(--tv3-hair)] md:border-0`}
        >
          <DrawingToolbar controller={activeControls.drawings} favoritesHost={favoritesHost} />
        </div>

        {/* chart card */}
        <div data-tv="card" className="flex flex-col flex-1 min-w-0 min-h-0 md:rounded-2xl bg-[var(--tv3-card)] overflow-hidden">
      {!sharedControls && (!appPage || appTb) && !zen && (
      <TopToolbar {...activeControls.toolbar}
        windows={ownToolbarElement.props.windows}
        extra={toolbarExtra}
        onToggleTools={() => setToolsOpen((v) => !v)} toolsOpen={toolsOpen}
        onTogglePanel={() => setMobilePanel((v) => !v)} panelOpen={mobilePanel}
        onFullscreen={focusWin ? () => indicators.toggleMaximize(focusWin) : ownToolbarElement.props.onFullscreen}
        fullscreen={focusWin ? winGeo.maxId === focusWin : fullscreen}
        lead={appFull ? appFullLead : undefined} appFull={appFull}
      />
      )}

          <AlgoBotStatusPanel controller={indicators} active={engineReady&&!replayActive} user={authSession?.user?.id||''} />
          {/* chart area: with extra windows the price chart is a floating window too (header to move, edges to resize); with none nothing changes */}
          <div ref={areaRef} data-tv="area" className="relative isolate flex flex-col flex-1 min-h-0"
            onDragOver={e => {if(chartsEmpty && hasInstrumentDrag(e.dataTransfer) && !(e.target as Element).closest("[data-chart-window]")){e.preventDefault();e.dataTransfer.dropEffect="copy";setEmptyDrop(true);}}}
            onDragLeave={e => {if(!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))setEmptyDrop(false);}}
            onDrop={e => {if(!chartsEmpty || !hasInstrumentDrag(e.dataTransfer) || (e.target as Element).closest("[data-chart-window]"))return;e.preventDefault();e.stopPropagation();setEmptyDrop(false);const inst=readInstrumentDrag(e.dataTransfer);if(inst)handleDropSymbol(inst);}}>
          {emptyDrop && chartsEmpty && <div data-instrument-drop-hint className="pointer-events-none absolute inset-0 z-[60] flex items-center justify-center rounded-xl border-2 border-[var(--tv3-accent)] bg-[var(--tv3-accent-soft)]/80"><span className="rounded-xl bg-[var(--tv3-card)] px-4 py-3 text-sm font-semibold text-[var(--tv3-accent)] shadow-lg">{t("is.dropToChart")}</span></div>}
          <WindowFrame
            id="main"
            onSymbolDrop={handleDropSymbol}
            controller={indicators}
            rect={winGeo.px.main ?? null}
            hidden={!!winGeo.ws && !winGeo.px.main}
            size={winGeo.size}
            z={winGeo.ws?.wins.find((w) => w.id === "main")?.z ?? 1}
            maximized={winGeo.maxId === "main"}
            onFocus={focusChart}
            onScreen={appFull ? undefined : appPage && appExpand ? appExpand : toggleFocus}
            screenOn={zen}
            title={
              <>
                <span className="truncate">{mainTitle}</span>
                {legendInHead && headLegend && (
                  <span className="flex min-w-0 items-center gap-2.5 overflow-hidden whitespace-nowrap text-[12px] font-normal" data-head-legend>
                    <span className="text-[14px] font-semibold" style={{ color: headLegend.color }}>{headLegend.price}</span>
                    <span className="rounded-full px-1.5 py-px text-[11px] font-semibold" style={{ color: headLegend.color, background: `${headLegend.color}29` }}>{headLegend.pct}</span>
                    {headLegend.ohlc && (["O", "H", "L", "C"] as const).map((k, i) => (
                      <span key={k}>
                        <span style={{ color: headLegend.muted }}>{k} </span>
                        <span className="font-semibold" style={{ color: headLegend.color }}>{headLegend.ohlc![i]}</span>
                      </span>
                    ))}
                    {headLegend.chg && <span className="font-semibold" style={{ color: headLegend.color }}>{headLegend.chg}</span>}
                    {headLegend.vol && (
                      <span>
                        <span style={{ color: headLegend.muted }}>Vol </span>
                        <span className="font-semibold" style={{ color: headLegend.text }}>{headLegend.vol}</span>
                      </span>
                    )}
                    {headLegend.volMa && (
                      <span>
                        <span style={{ color: headLegend.muted }}>{headLegend.volMa.label} </span>
                        <span className="font-semibold" style={{ color: headLegend.volMa.color }}>{headLegend.volMa.val}</span>
                      </span>
                    )}
                  </span>
                )}
              </>
            }
            titleText={mainTitle}
            onClose={() => indicators.closeWindow("main")}
            closeTitle={t("win.closeMain")}
            actions={null}
          >
          <div className="group relative flex-1 min-h-0">
            <div ref={hostRef} className="absolute inset-0" />
            {adjustmentBoundary && adjusted && !loading && (
              <div className="absolute top-1.5 left-1/2 -translate-x-1/2 z-10 rounded bg-amber-500/15 px-2 py-1 text-[11px] text-amber-600 max-w-[85%]" data-adjustment-boundary>
                {t("chart.bAdjBoundary", {date:adjustmentBoundary})}
              </div>
            )}
            {loading && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <span className="inline-block w-6 h-6 border-2 border-[var(--tv3-hair)] border-t-[var(--tv3-accent)] rounded-full animate-spin" />
              </div>
            )}
            {storedAt !== null && !loading && !empty && freshness(storedAt, Date.now(), intervalToMs(prefs.interval), online) !== "live" && (
              <div className={`absolute ${appPage ? "top-1.5" : "top-7"} left-1/2 -translate-x-1/2 z-10 pointer-events-none rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-500`} data-stored-bars>
                {t(online ? "chart.staleAt" : "chart.offlineAt", { time: clockLabel(storedAt) })}
              </div>
            )}
            {isSecondsInterval(prefs.interval) && secondsSupported(source) && !loading && (
              <>
                {!secBars && (
                  <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-[var(--tv3-muted)] pointer-events-none" data-seconds-wait>
                    {t(secMsg ?? "chart.sec.wait")}
                  </div>
                )}
              </>
            )}
            {(candlesDelayed || quoteDelayedMark) && !loading && !empty && (!appPage || appTb) && (
              <div className="absolute top-1.5 left-1/2 -translate-x-1/2 z-10 pointer-events-none rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-500" title={t("ap.delayed.tip")}>
                {t("ap.delayed")}
              </div>
            )}
            {!loading && empty && (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-[var(--tv3-muted)] pointer-events-none">{t(continuous && emptyWhy ? "chart.chainUnavailable" : source === "forex" ? "fx.noData" : (source === "twelvedata" || source === "databento") && emptyWhy ? `pv.err.${emptyWhy}` : "chart.noData")}</div>
            )}
            {hasSelection && <DrawingStyleBar controller={drawings} onCreateAlert={openAlertFromDrawing} />}
            {!isTransformedType(prefs.chartType) && <IndicatorLegend controller={indicators} getEngine={getEngine} hostRef={hostRef} ready={engineReady} onAlert={(uid) => setIndAlertUi({ uid, editId: null })} trailing={compareItems.length > 0 ? compareLegend(true) : undefined} />}
            {isTransformedType(prefs.chartType) && compareLegend(false)}
              <div className={`absolute bottom-0 z-50 flex w-16 justify-center ${cs.scale.side === "right" ? "right-0" : "left-0"}`}>
                <ScaleSettingsButton onOpen={(p) => setScaleMenu({ ...p, paneId: "main", anchor: true })} />
              </div>
            {false && cs.navButtons !== "never" && !(appFull && !wideApp) && (
              <div
                className={`tv3-pop absolute bottom-2.5 z-10 flex items-center overflow-hidden rounded-xl shadow-[0_2px_12px_rgba(0,0,0,.14)] transition-opacity ${
                  cs.scale.side === "left" ? "left-[76px]" : "left-2.5"
                } ${cs.navButtons === "hover" ? "opacity-0 group-hover:opacity-100 focus-within:opacity-100" : ""}`}
              >
                {(
                  [
                    ["zoomOut", CS_ICONS.zoomOut, "cs.nav.zoomOut", () => engineRef.current?.zoomBy(0.8)],
                    ["zoomIn", CS_ICONS.zoomIn, "cs.nav.zoomIn", () => engineRef.current?.zoomBy(1.25)],
                    ["toLatest", CS_ICONS.toLatest, "cs.nav.toLatest", () => engineRef.current?.scrollToLatest()],
                    ["resetView", CS_ICONS.resetView, "cs.nav.resetView", () => engineRef.current?.resetView()],
                  ] as const
                ).map(([k, glyph, label, fn]) => (
                  <button key={k} onClick={fn} title={t(label)} aria-label={t(label)} className="tv3-press w-[39px] h-[35px] inline-flex items-center justify-center text-[var(--tv3-text2)] hover:bg-[var(--tv3-hover)] cursor-pointer">
                    {glyph}
                  </button>
                ))}
              </div>
            )}
            <ReplayControls api={replay} hostRef={hostRef} getEngine={getEngine} />
          </div>
          </WindowFrame>
          <ChartWindows
            onDropChartSymbol={(id, inst) => {const w=winGeo.ws?.wins.find(w=>w.id===id);if(w?.kind==="new")indicators.makeChart(id,inst.source,inst.dataTicker);else indicators.setChartSymbol(id,inst.source,inst.dataTicker);focusChart(id);}}
            controller={indicators}
            geo={winGeo}
            onAddIndicator={openIndicatorsFor}
            onIndicatorAlert={(uid) => setIndAlertUi({ uid, editId: null })}
            onPickChart={(id) => {
              indicators.makeChart(id, source, ticker);
              focusChart(id);
              // a new chart window starts on the current instrument as a placeholder and asks which one the user wants (the price chart coming back does not)
              if (indicators.getWorkspace().wins.some((w) => w.id === id && w.kind === "chart")) askInstrument(id);
            }}
            onPickInstrument={askInstrument}
            onPickIndicator={(id) => {
              indicators.makeIndicator(id);
              openIndicatorsFor(id);
            }}
            onReset={() => indicators.resetWindows()}
            onBroken={() => setWinBroken(true)}
            onFocus={focusChart}
            renderChart={renderChartWindow}
          />
          {winNotice !== null && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 z-[200] -translate-x-1/2 rounded-lg bg-[var(--tv3-text)] px-3 py-1.5 text-xs font-medium text-[var(--tv3-card)] shadow-lg" role="status">
              {t("win.relinked", { n: winNotice })}
            </div>
          )}
          </div>
          {!sharedControls && !appPage && !(appFull && !wideApp) && (
          activeControls.bottom
          )}
          {!embedded && !compact && !appPage && !appFull && (
            <nav className="md:hidden shrink-0 flex items-stretch border-t border-[var(--tv3-hair)] bg-[var(--tv3-card)] pb-[env(safe-area-inset-bottom)]">
              {(
                [
                  ["watchlist", "mnav.watchlist", panelTabIcon("watchlist", mobilePanel, 25), () => onTab("watchlist"), mobilePanel],
                  ["indicators", "mnav.indicators", ui(<path d={DESIGN_PATHS.indicators} />, 25), () => setIndOpen(true), false],
                  ["tools", "mnav.tools", <DrawIcon key="d" id="trend" size={25} filled={toolsOpen} />, () => setToolsOpen((v) => !v), toolsOpen],
                  ["alerts", "mnav.alerts", ui(<path d={DESIGN_PATHS.alert} />, 25), () => openAlerts(null), false],
                  ["settings", "mnav.settings", ui(<path d={DESIGN_PATHS.gear} />, 25), () => openSettings(), false],
                  ["windows", "mnav.windows", IND_ICONS.pane(25), () => void indicators.addWindow(), winCount > 0],
                ] as const
              )
                .filter(([k]) => k !== "windows" || winGeo.available)
                .map(([k, label, icon, fn, on]) => (
                <button
                  key={k}
                  type="button"
                  onClick={fn}
                  aria-label={t(label)}
                  aria-pressed={on}
                  className={`tv3-press flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] leading-tight cursor-pointer ${on ? "text-[var(--tv3-accent)]" : "text-[var(--tv3-muted)]"}`}
                >
                  {icon}
                  <span className="truncate max-w-full">{t(label)}</span>
                </button>
              ))}
            </nav>
          )}
        </div>

        <div className={embedded || appFull || zen ? "hidden" : "contents"}>
        <RightPanel
          open={prefs.panelOpen}
          mobileOpen={mobilePanel}
          visible={panelVisible && !appFull && !zen}
          tab={prefs.panelTab}
          onTab={onTab}
          onCollapse={() => update({ panelOpen: false })}
          onCloseMobile={() => setMobilePanel(false)}
          selected={panelInstrument}
          onSelect={handlePanelSelect}
          drawings={activeControls.drawings}
          indicators={activeControls.indicators}
          calendarZone={activeControls.calendarZone}
          alertsApi={activeControls.alertsApi}
          onOpenAlerts={activeControls.toolbar.onOpenAlerts}
          onPublish={publishChart}
          appPage={appPage}
        />
        </div>
      </div>

      {publish && <ChartPublishDialog draft={publish.draft} error={publish.error} onClose={() => setPublish(null)} />}

      <ChartContextMenu
        state={menu}
        controller={drawings}
        onClose={closeMenu}
        onResetView={() => engineRef.current?.resetView()}
        onExportCsv={exportCandlesCsv}
        onAlertAtPrice={(price) => openAlerts({ price: Number(price.toFixed(engineRef.current?.getPrecision() ?? 2)) })}
        onCreateAlertFromDrawing={openAlertFromDrawing}
        onOpenChartSettings={() => openSettings()}
        eventsOn={calPrefs.chart.on}
        onToggleEvents={() => updateCalPrefs((p) => ({ ...p, chart: { ...p.chart, on: !p.chart.on } }))}
      />
      <ChartSettingsDialog
        open={csOpen}
        onClose={() => setCsOpen(false)}
        api={csApi}
        theme={composeTheme(cs, siteDark)}
        autoScale={autoScale}
        onAutoScale={(a) => engineRef.current?.setAutoScale(a)}
        toggles={{ showVolume: prefs.showVolume, showGrid: prefs.showGrid, showWatermark: prefs.showWatermark }}
        onToggle={(k, v) => update({ [k]: v } as Partial<Prefs>)}
        initialTab={csTab}
      />
      <PriceScaleMenu
        pos={scaleMenu}
        paneId={scaleMenu?.paneId ?? "main"}
        onClose={() => setScaleMenu(null)}
        api={csApi}
        autoScale={autoScale}
        onAuto={(a) => engineRef.current?.setAutoScale(a)}
        onSettings={() => openSettings("scales")}
        denseCandles={prefs.denseCandles}
        onDenseCandles={() => update({ denseCandles: !prefs.denseCandles })}
        backAdjust={adjusted}
        onBackAdjust={continuous ? () => update({ backAdjust: !prefs.backAdjust }) : undefined}
      />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      {!embedded && <CalendarRemindersHost />}
      <InstrumentSearchDialog open={comparePick} mode="compare" onClose={() => setComparePick(false)} onPick={addCompare} current={{ source, ticker }} />
      <DrawingSettingsDialog controller={drawings} id={settingsId} onClose={() => setSettingsId(null)} />
      <InstrumentSearchDialog open={searchOpen} fullScreen={phoneFs || (!!appPage && !isDesktop)} mode="symbol" onClose={() => setSearchOpen(false)} onPick={handleSelect} current={{ source, ticker }} />
      {alertEdit && (() => {
        const a = allAlerts.find((x) => x.id === alertEdit.id);
        return a ? (
          <AlertQuickEdit alert={a} x={alertEdit.x} y={alertEdit.y} locked={lockedAlerts.includes(a.id)} onLock={(v) => setAlertLock(a.id, v)} onSave={alertsApi.update} onDelete={alertsApi.remove} onClose={() => setAlertEdit(null)} />
        ) : null;
      })()}
      <IndicatorAlertToasts fired={indAlerts.fired} onDismiss={indAlerts.dismiss} />
      <AlgoBotMonitor controller={indicators} user={sessionUserId||''} role={(authSession?.user as {role?:string}|undefined)?.role} active={engineReady&&!replayActive} />
      <MathForecastMonitor controller={indicators} user={sessionUserId||''} role={(authSession?.user as {role?:string}|undefined)?.role} adjusted={adjusted} active={engineReady&&!replayActive} />
      <IndicatorAlertDialog open={!!indAlertUi} onClose={() => setIndAlertUi(null)} controller={indicators} source={source} dataTicker={ticker} ticker={instrument.ticker} presetUid={indAlertUi?.uid} editId={indAlertUi?.editId} />
      <IndicatorsDialog onAlertFor={(uid) => { setIndOpen(false); setIndAlertUi({ uid, editId: null }); }} controller={indicators} open={indOpen} onClose={() => setIndOpen(false)} windowId={indTarget} />
      {appMac && appPage && (
        <AppMacSheet
          seg={macSheet}
          onSeg={setMacSheet}
          onClose={() => setMacSheet(null)}
          drawings={activeControls.drawings}
          indicators={activeControls.indicators}
          getEngine={activeControls.getEngine}
          onAddIndicator={() => {
            setMacSheet(null);
            activeControls.toolbar.onOpenIndicators();
          }}
        />
      )}
      <AlertsDialog
        open={alertsOpen}
        onClose={() => setAlertsOpen(false)}
        api={alertsApi}
        symbol={{ ticker: instrument.ticker, name: name || instrument.name, source, dataTicker: ticker }}
        draft={alertDraft}
      />
    </div>
  );
}
