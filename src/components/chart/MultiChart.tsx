"use client";

import { migrateMarketData } from "@/lib/retired-market-source";
import MacGlyph from "./MacGlyph";
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { useT } from "@/lib/i18n/client";
import TradingChart from "./TradingChart";
import MenuPopover from "./MenuPopover";
import type { AppChartHandle, AppChartState } from "./app-bridge";
import { ChartSyncHub } from "@/lib/chart/sync";
import { listUserData, saveUserData } from "@/lib/chart/userdata";
import { adHocInstrument, findInstrument, type ChartSource, type TerminalInstrument } from "@/lib/terminal-data";

import type { IndicatorsController } from "@/lib/chart/indicators/controller";

/* One workspace for floating charts and tiled layouts. Stable window IDs keep symbols,
   indicators and preferences when the layout changes; the watchlist stays shared. */

type LayoutId = "1" | "2c" | "2r" | "3" | "4";

const LAYOUTS: { id: LayoutId; panes: number; key: string }[] = [
  { id: "1", panes: 1, key: "cs.ml.one" },
  { id: "2c", panes: 2, key: "cs.ml.twoCols" },
  { id: "2r", panes: 2, key: "cs.ml.twoRows" },
  { id: "3", panes: 3, key: "cs.ml.three" },
  { id: "4", panes: 4, key: "cs.ml.four" },
];

interface PaneSym {
  source: ChartSource;
  ticker: string;
}

interface SyncFlags {
  symbol: boolean;
  interval: boolean;
  crosshair: boolean;
  range: boolean;
}

interface MultiState {
  v: 1;
  workspace?: boolean;
  single?: string;
  at: number;
  layout: LayoutId;
  /** Symbols of panes 1..3. */
  panes: (PaneSym | null)[];
  sync: SyncFlags;
}

const LS_KEY = "fomo-chart-multi-v1";
const DEFAULT_STATE: MultiState = { v: 1, at: 0, layout: "1", panes: [null, null, null], sync: { symbol: false, interval: false, crosshair: true, range: false } };

function normalize(raw: unknown): MultiState {
  raw=migrateMarketData(raw);
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<MultiState>;
  const layout = LAYOUTS.some((l) => l.id === r.layout) ? (r.layout as LayoutId) : "1";
  const panes = [0, 1, 2].map((i) => {
    const p = Array.isArray(r.panes) ? r.panes[i] : null;
    return p && typeof p.ticker === "string" && typeof p.source === "string" ? { source: p.source as ChartSource, ticker: p.ticker } : null;
  });
  const s = (r.sync && typeof r.sync === "object" ? r.sync : {}) as Partial<SyncFlags>;
  return {
    v: 1,
    workspace: r.workspace === true,
    single: typeof r.single === "string" && /^[a-z][a-z0-9]{0,11}$/.test(r.single) ? r.single : undefined,
    at: typeof r.at === "number" ? r.at : 0,
    layout,
    panes,
    sync: {
      symbol: !!s.symbol,
      interval: !!s.interval,
      crosshair: s.crosshair !== false,
      range: !!s.range,
    },
  };
}

function loadLocal(): MultiState {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return normalize(JSON.parse(raw));
  } catch {}
  return DEFAULT_STATE;
}

const I = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" width={26} height={26} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
const LAYOUT_ICONS: Record<LayoutId, ReactNode> = {
  "1": I(<rect x="3.5" y="4.5" width="17" height="15" rx="3" />),
  "2c": I(
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <path d="M12 4.5v15" />
    </>
  ),
  "2r": I(
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <path d="M3.5 12h17" />
    </>
  ),
  "3": I(
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <path d="M12 4.5v15M12 12h8.5" />
    </>
  ),
  "4": I(
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <path d="M12 4.5v15M3.5 12h17" />
    </>
  ),
};

interface Props {
  mobileInstruments?: TerminalInstrument[];
  ticker: string;
  source: ChartSource;
  name?: string;
  onSelectSymbol?: (inst: TerminalInstrument) => void;
  /** App-only terminal page: a single chart whose toolbar / bottom bar / phone nav are drawn by the page (see AppTerminal). */
  appPage?: boolean;
  appHandle?: MutableRefObject<AppChartHandle | null>;
  onAppState?: (s: AppChartState) => void;
  /** App terminal page, chart full screen (see TradingChart). */
  appFull?: boolean;
  appFullLead?: ReactNode;
  /** App terminal page on a wide window: the chart's top toolbar «full screen» opens the page's own full screen layer. */
  appExpand?: () => void;
  /** App terminal page, phone version of the new look (see TradingChart). */
  appMac?: boolean;
}

export default function MultiChart(props: Props) {
  const { t } = useT();
  const { ticker, source, onSelectSymbol, appPage, appFull } = props;
  const [state, setState] = useState<MultiState>(() => (typeof window === "undefined" ? DEFAULT_STATE : loadLocal()));
  const [controller, setController] = useState<IndicatorsController | null>(null);
  const [sharedInterval, setSharedInterval] = useState<string | null>(null);
  const hub = useMemo(() => new ChartSyncHub(), []);
  hub.crosshair = state.sync.crosshair;
  hub.range = state.sync.range;
  const stateRef = useRef(state);
  stateRef.current = state;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const commit = useCallback((fn: (s: MultiState) => MultiState) => {
    const next = { ...fn(stateRef.current), at: Date.now() };
    stateRef.current = next;
    setState(next);
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(next));
    } catch {}
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveUserData("chart_settings", "multi", stateRef.current), 900);
  }, []);

  // the account copy follows the user across devices
  useEffect(() => {
    let cancelled = false;
    listUserData("chart_settings", "multi").then((items) => {
      if (cancelled || !items[0]) return;
      const remote = normalize(items[0].data);
      if (remote.at > stateRef.current.at) {
        stateRef.current = remote;
        setState(remote);
        try {
          localStorage.setItem(LS_KEY, JSON.stringify(remote));
        } catch {}
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // The layout picker and floating-window controls edit the same saved workspace.
  // Older grid panes keep their p1..p3 storage keys when imported.
  useEffect(() => {
    if (!controller || state.workspace || appPage || appFull) return;
    const count = LAYOUTS.find((l) => l.id === state.layout)?.panes ?? 1;
    if (count > 1) {
      controller.importGridCharts(state.panes.slice(0, count - 1).map((p) => p ?? { source, ticker }));
      controller.arrangeWindows(state.layout, source, ticker);
    }
    commit((s) => ({ ...s, workspace: true }));
  }, [controller, state.workspace, state.layout, appPage, appFull, commit, source, ticker]);

  useEffect(() => {
    if (!controller || !state.single || appPage || appFull) return;
    controller.setFocusChart(state.single);
    controller.arrangeWindows("1", source, ticker);
  }, [controller, state.single, appPage, appFull]);

  const setLayout = (layout: LayoutId) => {
    if (!controller) return;
    controller.arrangeWindows(layout, source, ticker);
    commit((s) => ({ ...s, layout, workspace: true, single: layout === "1" ? controller.focusedChart() : undefined }));
  };

  const broadcastSymbol = (inst: TerminalInstrument) => {
    if (stateRef.current.sync.symbol && controller) {
      for (const w of controller.getWorkspace().wins) {
        if (w.kind === "chart" && w.id !== "main") controller.setChartSymbol(w.id, inst.source, inst.dataTicker);
      }
    }
    onSelectSymbol?.(inst);
  };
  const setSyncFlag = (k: keyof SyncFlags, v: boolean) => {
    commit((s) => ({ ...s, sync: { ...s.sync, [k]: v } }));
    if (k === "symbol" && v && controller) {
      const id = controller.focusedChart();
      const w = controller.getWorkspace().wins.find((w) => w.id === id);
      const src = (w?.src ?? source) as ChartSource;
      const tk = w?.tk ?? ticker;
      broadcastSymbol(findInstrument(src, tk) ?? adHocInstrument(src, tk));
    }
    if (k === "interval" && !v) setSharedInterval(null);
  };

  const picker = (
    <MenuPopover
      title={t("cs.ml.title")}
      className="tb-layout tv3-press min-h-[31px] min-w-[44px] px-3 py-[5px] inline-flex items-center justify-center rounded-[11px] bg-[var(--tv3-fill)] text-[13.5px] font-semibold shrink-0 cursor-pointer text-[var(--tv3-text)] hover:brightness-95 dark:hover:brightness-125"
      width={250}
      align="right"
      trigger={<><span className="inline-flex h-[20px] w-[20px] items-center justify-center"><span className="scale-[0.77] inline-flex shrink-0">{LAYOUT_ICONS[state.layout]}</span></span><MacGlyph set="tb" k="layout" alpha="55" width={1.8} /></>}
    >
      {() => (
        <div className="px-3 py-2">
          <div className="text-[11px] font-semibold uppercase tracking-[0.3px] text-[var(--tv3-muted)] mb-1.5">{t("cs.ml.layout")}</div>
          <div className="flex gap-1">
            {LAYOUTS.map((l) => (
              <button
                key={l.id}
                onClick={() => setLayout(l.id)}
                title={t(l.key)}
                aria-pressed={state.layout === l.id}
                className={`w-10 h-10 inline-flex items-center justify-center rounded-[10px] cursor-pointer ${
                  state.layout === l.id ? "bg-[var(--tv3-accent-soft)] text-[var(--tv3-accent)]" : "text-[var(--tv3-text2)] hover:bg-[var(--tv3-fill)]"
                }`}
              >
                {LAYOUT_ICONS[l.id]}
              </button>
            ))}
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.3px] text-[var(--tv3-muted)] mt-3 mb-1">{t("cs.ml.sync")}</div>
          {(
            [
              ["symbol", "cs.ml.syncSymbol"],
              ["interval", "cs.ml.syncInterval"],
              ["crosshair", "cs.ml.syncCrosshair"],
              ["range", "cs.ml.syncRange"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className={`flex items-center gap-2 h-8 text-[13px] text-[var(--tv3-text)] cursor-pointer`}>
              <input type="checkbox" checked={state.sync[k]} onChange={(e) => setSyncFlag(k, e.target.checked)} className="w-4 h-4 accent-[var(--tv3-accent)]" />
              {t(label)}
            </label>
          ))}
        </div>
      )}
    </MenuPopover>
  );

  return (
    <div className="w-full h-full min-h-0 flex flex-col">
      <TradingChart
        {...props}
        onSelectSymbol={broadcastSymbol}
        onDropSymbol={onSelectSymbol}
        onWorkspaceReady={setController}
        toolbarExtra={!appFull && !appPage ? picker : undefined}
        hub={hub}
        syncSymbols={state.sync.symbol}
        syncInterval={state.sync.interval ? sharedInterval : null}
        onIntervalChange={(id) => { if (state.sync.interval) setSharedInterval(id); }}
      />
    </div>
  );
}
