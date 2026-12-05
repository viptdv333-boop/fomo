"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { useT } from "@/lib/i18n/client";
import type { FillStyle, IndicatorInstance, IndicatorStyle, LevelStyle, ParamValue, PlotStyle } from "@/lib/chart/contracts";
import type { IndicatorsController, PlotDesc, StyleDesc } from "@/lib/chart/indicators/controller";
import { defaultParams, getIndicatorDef } from "@/lib/chart/indicators/registry";
import type { IndicatorDef, NumberParam, ParamDef } from "@/lib/chart/indicators/registry";
import { TF_GROUPS, cloneStyle } from "@/lib/chart/indicators/style";
import { deleteUserData, isSignedInForUserData, listUserData, saveUserData } from "@/lib/chart/userdata";
import ColorPicker from "./ColorPicker";
import { IND_ICONS } from "./icons";
import { Toggle } from "./tv3-ui";
import ModalPortal from "./ModalPortal";
import SelectedIndicatorInputs from './SelectedIndicatorInputs';
import ReferenceIndicatorSettings from './ReferenceIndicatorSettings';
import { isSelectedReference } from '@/lib/chart/indicators/selected-reference';
import { PIVOT_LEVELS, PIVOT_PERIODS, selectedPivotPeriods, pivotLevelNames, pivotType } from "@/lib/chart/indicators/pivots";

/* TradingView-like indicator settings: Inputs / Style / Visibility tabs, live preview on the chart,
   Defaults, Template (save / apply) and OK / Cancel (Cancel restores what was there when the dialog opened). */

const TEMPLATE_KIND = "indicator_template";

const fieldCls =
  "h-7 rounded-[9px] border border-[var(--tv3-fill2)] bg-[var(--tv3-card)] px-1.5 text-xs text-[var(--tv3-text)] outline-none focus:border-[var(--tv3-accent)] focus:ring-1 focus:ring-[var(--tv3-accent)]";

type Tab = "inputs" | "style" | "visibility";

interface Template {
  key: string;
  name: string;
  params: Record<string, ParamValue>;
  style?: IndicatorStyle;
}

interface Props {
  controller: IndicatorsController;
  /** Instance to edit; null = closed. */
  uid: string | null;
  onClose: () => void;
  /** User scripts: opens the source editor (a button shows up in the header). */
  onEditSource?: (scriptId: string) => void;
}

export default function IndicatorSettingsDialog({ controller, uid, onClose, onEditSource }: Props) {
  if (!uid) return null;
  // on top of everything (also of the floating chart windows): the dialog must never open behind another window
  return (
    <ModalPortal>
      {isSelectedReference(controller.list().find(i => i.uid === uid)?.id ?? '')
        ? <ReferenceIndicatorSettings key={uid} controller={controller} uid={uid} onClose={onClose} />
        : <Body key={uid} controller={controller} uid={uid} onClose={onClose} onEditSource={onEditSource} />}
    </ModalPortal>
  );
}

/* ───────────── small controls ───────────── */

function NumField({ min, max, step, value, onCommit, className = "w-full" }: { min: number; max: number; step: number; value: number; onCommit: (v: number) => void; className?: string }) {
  const [draft, setDraft] = useState(String(value));
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (document.activeElement !== ref.current) setDraft(String(value));
  }, [value]);
  return (
    <input
      ref={ref}
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft}
      className={`${fieldCls} ${className}`}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = parseFloat(e.target.value);
        if (isFinite(n) && n >= min && n <= max) onCommit(n);
      }}
      onBlur={() => setDraft(String(value))}
    />
  );
}

function Check({ checked, onChange, label, title }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; title?: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--tv3-text2)]" title={title}>
      <Toggle sm checked={checked} onChange={onChange} />
      {label}
    </label>
  );
}

/* ───────────── dialog body ───────────── */

function Body({ controller, uid, onClose, onEditSource }: { controller: IndicatorsController; uid: string; onClose: () => void; onEditSource?: (scriptId: string) => void }) {
  const { t } = useT();
  const [, force] = useState(0);
  const [tab, setTab] = useState<Tab>("inputs");
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => controller.subscribe(() => force((n) => n + 1)), [controller]);

  const inst: IndicatorInstance | undefined = controller.list().find((i) => i.uid === uid);
  const def: IndicatorDef | undefined = inst ? getIndicatorDef(inst.id) : undefined;

  // what to restore on Cancel
  const initial = useRef<{ params: Record<string, ParamValue>; style: IndicatorStyle | undefined } | null>(null);
  if (!initial.current && inst) initial.current = { params: { ...inst.params }, style: cloneStyle(inst.style) };

  // the instance vanished (removed elsewhere): close
  useEffect(() => {
    if (!inst) onClose();
  }, [inst, onClose]);

  const [style, setStyleState] = useState<IndicatorStyle>(() => cloneStyle(inst?.style) ?? {});
  const desc: StyleDesc = useMemo(
    () => controller.describe(uid),
    // re-describe when params change (plot list can depend on them: ribbon count)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [controller, uid, inst?.params],
  );

  const pushStyle = useCallback(
    (next: IndicatorStyle) => {
      setStyleState(next);
      controller.update(uid, { style: Object.keys(next).length ? next : null });
    },
    [controller, uid],
  );

  const cancel = useCallback(() => {
    const ini = initial.current;
    if (ini && controller.list().some((i) => i.uid === uid)) controller.update(uid, { params: ini.params, style: ini.style ?? null });
    onClose();
  }, [controller, uid, onClose]);

  // focus management
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    return () => prev?.focus?.();
  }, []);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      cancel();
      return;
    }
    if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && (e.target as HTMLInputElement).type !== "checkbox" && !(e.target as HTMLElement).closest("form")) {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "Tab" && panelRef.current) {
      const nodes = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      ).filter((n) => n.offsetParent !== null);
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const cur = document.activeElement;
      if (e.shiftKey && (cur === first || cur === panelRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && cur === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  if (!inst || !def) return null;

  const setParam = (key: string, value: ParamValue) => controller.update(uid, { params: { [key]: value } });
  const name = def.label ?? t(`ind.${def.id}.name`);

  const resetDefaults = () => {
    controller.update(uid, { params: defaultParams(def), style: null });
    setStyleState({});
  };

  const applyTemplate = (tpl: Template) => {
    const st = cloneStyle(tpl.style) ?? {};
    controller.update(uid, { params: tpl.params, style: Object.keys(st).length ? st : null });
    setStyleState(st);
  };

  const tabBtn = (id: Tab, label: string) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`relative px-3 py-2 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tv3-accent)] ${
        tab === id ? "text-[var(--tv3-text)]" : "text-[var(--tv3-muted)] hover:text-[var(--tv3-text)]"
      }`}
    >
      {label}
      {tab === id && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-lg bg-[var(--tv3-accent)]" />}
    </button>
  );

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-2 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
      onKeyDown={onKeyDown}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t("ind2.set.title", { name })}
        className="flex w-full max-w-[480px] flex-col overflow-hidden rounded-2xl bg-[var(--tv3-card)] text-[var(--tv3-text)] shadow-[var(--tv3-shadow-pop)] outline-none"
        style={{ height: `min(${def.id === "pivots" ? 760 : 640}px, 92vh)` }}
      >
        <div className="flex items-start gap-2 px-4 pb-1 pt-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold">{name}</h2>
            <p className="truncate font-mono text-[11px] text-[var(--tv3-muted)]">{def.title(inst.params)}</p>
          </div>
          {def.script && onEditSource && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditSource(def.id);
              }}
              className="mr-1 h-7 shrink-0 rounded-[9px] border border-[var(--tv3-fill2)] px-2 text-[11px] font-medium text-[var(--tv3-text2)] hover:bg-[var(--tv3-fill)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tv3-accent)]"
            >
              {t("isc.editSource")}
            </button>
          )}
          <button
            type="button"
            onClick={cancel}
            aria-label={t("ind2.set.close")}
            title={t("ind2.set.close")}
            className="-mr-1 rounded-lg p-1.5 text-[var(--tv3-muted)] hover:bg-[var(--tv3-fill)] hover:text-[var(--tv3-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tv3-accent)]"
          >
            {IND_ICONS.close(16)}
          </button>
        </div>

        <div role="tablist" className="flex gap-1 border-b border-[var(--tv3-hair)] px-2">
          {tabBtn("inputs", t("ind2.set.inputs"))}
          {tabBtn("style", t("ind2.set.style"))}
          {tabBtn("visibility", t("ind2.set.visibility"))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3" role="tabpanel">
          {tab==='inputs'&&def.id==='test10'&&<section className="mb-4 rounded-xl border border-[var(--tv3-hair)] bg-[var(--tv3-fill)] p-3 text-xs leading-relaxed text-[var(--tv3-text2)]" data-elder-rules>
            <h3 className="font-semibold text-[var(--tv3-text)]">Как работают три экрана</h3>
            <p className="mt-1">Откройте график <strong>15м</strong> и выберите <strong>«Интрадей»</strong>. Данные 4ч и 1ч загружаются автоматически.</p>
            <ol className="mt-2 space-y-1">
              <li><strong>1. Тренд · 4ч:</strong> наклон гистограммы MACD (12, 26, 9) задаёт направление.</li>
              <li><strong>2. Откат · 1ч:</strong> Force Index EMA (2) должен идти против этого направления.</li>
              <li><strong>3. Вход · 15м:</strong> свежая цена пробивает максимум или минимум закрытой свечи на один шаг цены.</li>
            </ol>
            <p className="mt-2"><strong>Стоп:</strong> за экстремумом часового отката + ATR (14). <strong>Выход:</strong> разворот наклона MACD 4ч или окончание срока удержания.</p>
            <p className="mt-2">Это фиксированная версия стратегии: периоды и условия выше заданы в алгоритме. Её состояние видно в панели «Алгоботы» над графиком; вход, стоп и события выхода появляются после сигнала.</p>
          </section>}
          {tab === "inputs" && <InputsTab def={def} params={inst.params} onSet={setParam} uid={uid} style={style} onStyle={pushStyle} />}
          {tab === "style" && (
            <StyleTab
              controller={controller}
              uid={uid}
              def={def}
              params={inst.params}
              desc={desc}
              style={style}
              onStyle={pushStyle}
              onParam={setParam}
            />
          )}
          {tab === "visibility" && <VisibilityTab style={style} onStyle={pushStyle} />}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--tv3-hair)] px-2 py-2.5 sm:flex-nowrap">
          <button
            type="button"
            onClick={resetDefaults}
            className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-[var(--tv3-text2)] hover:bg-[var(--tv3-fill)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tv3-accent)]"
          >
            {IND_ICONS.reset(14)}
            {t("ind2.set.defaults")}
          </button>
          <TemplateMenu defId={def.id} params={inst.params} style={style} onApply={applyTemplate} />
          <span className="flex-1" />
          <button
            type="button"
            onClick={cancel}
            className="h-8 rounded-[9px] border border-[var(--tv3-fill2)] px-3 text-xs font-medium text-[var(--tv3-text)] hover:bg-[var(--tv3-fill)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tv3-accent)]"
          >
            {t("ind2.set.cancel")}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg bg-[var(--tv3-accent)] px-4 text-xs font-semibold text-white hover:bg-[var(--tv3-accent-hover)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tv3-accent)] focus-visible:ring-offset-2"
          >
            {t("ind2.set.ok")}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ───────────── inputs ───────────── */

function InputsTab({ def, params, onSet, uid, style, onStyle }: { def: IndicatorDef; params: Record<string, ParamValue>; onSet: (k: string, v: ParamValue) => void; uid: string; style: IndicatorStyle; onStyle: (value: IndicatorStyle) => void }) {
  const { t } = useT();
  if (def.id === 'pivots') return <PivotInputs params={params} style={style} onParam={onSet} onStyle={onStyle} uid={uid} />;
  if (def.id === 'auto_key_levels' || def.id === 'auto_pitchfork') return <SelectedIndicatorInputs def={def} params={params} onSet={onSet} />;
  const list = def.params.filter((p) => p.type !== "color" && !(def.hiddenParams ?? []).includes(p.key));
  if (list.length === 0) return <p className="py-6 text-center text-xs text-[var(--tv3-muted)]">{t("ind2.set.noInputs")}</p>;
  const idOf = (k: string) => `indset-${uid}-${k}`;
  return (
    <div className="flex flex-col gap-2.5">
      {list.map((p: ParamDef, idx: number) => {
        const v = params[p.key] ?? p.default;
        // sections of the Inputs tab (definitions with many parameters name a group per key)
        const grp = def.paramGroup?.[p.key];
        const head = grp && grp !== (idx > 0 ? def.paramGroup?.[list[idx - 1].key] : undefined) ? <h3 key={`h-${p.key}`} className="mb-0.5 mt-2 border-b border-[var(--tv3-hair)] pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--tv3-muted)] first:mt-0">{t(grp)}</h3> : null;
        if (p.type === "boolean") {
          return [head, (
            <div key={p.key} className="flex items-center gap-2">
              <Toggle sm checked={Boolean(v)} onChange={(c) => onSet(p.key, c)} label={def.paramLabels?.[p.key] ?? t(`ind.p.${p.key}`)} />
              <label htmlFor={idOf(p.key)} className="text-xs text-[var(--tv3-text2)]">
                {def.paramLabels?.[p.key] ?? t(`ind.p.${p.key}`)}
              </label>
            </div>
          )];
        }
        return [head, (
          <div key={p.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-3">
            <label htmlFor={idOf(p.key)} className="text-xs text-[var(--tv3-text2)]">
              {def.paramLabels?.[p.key] ?? t(`ind.p.${p.key}`)}
            </label>
            {p.type === "number" ? (
              <NumField min={(p as NumberParam).min} max={(p as NumberParam).max} step={(p as NumberParam).step} value={Number(v)} onCommit={(n) => onSet(p.key, n)} />
            ) : p.type === "select" ? (
              <select id={idOf(p.key)} value={String(v)} onChange={(e) => onSet(p.key, e.target.value)} className={`${fieldCls} w-full`}>
                {p.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label.startsWith("ind") ? t(o.label) : o.label}
                  </option>
                ))}
              </select>
            ) : p.type === "text" ? (
              <input id={idOf(p.key)} type="text" maxLength={200} value={String(v)} onChange={(e) => onSet(p.key, e.target.value)} className={`${fieldCls} w-full`} />
            ) : null}
          </div>
        )];
      })}
    </div>
  );
}

/* ───────────── style ───────────── */

const PLOT_TYPES = ["line", "step", "area", "histogram", "columns", "circles"] as const;
const LINE_STYLES = ["solid", "dashed", "dotted"] as const;
const WIDTHS = [1, 2, 3, 4];

function StyleTab({
  controller,
  uid,
  def,
  params,
  desc,
  style,
  onStyle,
  onParam,
}: {
  controller: IndicatorsController;
  uid: string;
  def: IndicatorDef;
  params: Record<string, ParamValue>;
  desc: StyleDesc;
  style: IndicatorStyle;
  onStyle: (s: IndicatorStyle) => void;
  onParam: (k: string, v: ParamValue) => void;
}) {
  const { t } = useT();
  const labels = { opacity: t("ind2.color.opacity"), custom: t("ind2.color.custom"), recent: t("ind2.color.recent") };
  const patchPlot = (key: string, patch: PlotStyle) => onStyle({ ...style, plots: { ...style.plots, [key]: { ...style.plots?.[key], ...patch } } });
  const patchFill = (i: number, patch: FillStyle) => onStyle({ ...style, fills: { ...style.fills, [String(i)]: { ...style.fills?.[String(i)], ...patch } } });
  const patchLevel = (i: number, patch: LevelStyle) => onStyle({ ...style, levels: { ...style.levels, [String(i)]: { ...style.levels?.[String(i)], ...patch } } });
  const patchBand = (patch: FillStyle) => onStyle({ ...style, band: { ...style.band, ...patch } });

  if (def.id === 'pivots') return <div className='flex flex-col gap-3'>
    <PivotCheck checked={style.scaleLabels !== false} onChange={v => onStyle({ ...style, scaleLabels: v ? undefined : false })} label={t('ind2.st.scaleAll')} />
    <PivotCheck checked={style.lineCaptions !== false} onChange={v => onStyle({ ...style, lineCaptions: v ? undefined : false })} label={t('audit.captions')} />
  </div>;

  const canMove = controller.canMove(uid);
  const pane = style.pane === "own" ? "own" : "main";

  const section = (title: string, children: ReactNode) => (
    <section className="mb-4 last:mb-0">
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--tv3-muted)]">{title}</h3>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );

  return (
    <div className="pb-40">
      <div className="mb-4 rounded border border-[var(--tv3-hair)] px-2 py-2">
        <Check
          checked={style.scaleLabels !== false}
          onChange={(v) => {
            const next: IndicatorStyle = { ...style };
            if (v) delete next.scaleLabels;
            else next.scaleLabels = false;
            onStyle(next);
          }}
          label={t("ind2.st.scaleAll")}
        />
        <Check checked={style.lineCaptions !== false} onChange={v => onStyle({ ...style, lineCaptions: v ? undefined : false })} label={t("audit.captions")} />
      </div>

      {desc.plots.length > 0 &&
        section(
          t("ind2.st.plots"),
          desc.plots.map((pd) => (
            <PlotRow key={pd.key} pd={pd} st={style.plots?.[pd.key] ?? {}} params={params} onPatch={(patch) => patchPlot(pd.key, patch)} onParam={onParam} labels={labels} />
          )),
        )}

      {def.styleParams &&
        def.styleParams.length > 0 &&
        section(
          t("ind2.st.colors"),
          def.styleParams.map((k, i) => {
            const grp = def.paramGroup?.[k];
            const sp = def.styleParams as string[];
            const head = grp && grp !== (i > 0 ? def.paramGroup?.[sp[i - 1]] : undefined) ? <h4 key={`h-${k}`} className="mt-1.5 text-[10.5px] font-semibold text-[var(--tv3-muted)]">{t(grp)}</h4> : null;
            return [head, (
              <div key={k} className="flex items-center gap-2">
                <ColorPicker value={String(params[k] ?? "#2962ff")} onChange={(c) => onParam(k, c)} opacity={false} title={def.paramLabels?.[k] ?? t(`ind.p.${k}`)} labels={labels} />
                <span className="text-xs text-[var(--tv3-text2)]">{def.paramLabels?.[k] ?? t(`ind.p.${k}`)}</span>
              </div>
            )];
          }),
        )}

      {desc.fills.length > 0 &&
        section(
          t("ind2.st.fills"),
          desc.fills.map((fd) => {
            const st = style.fills?.[String(fd.index)] ?? {};
            return (
              <div key={fd.index} className="flex items-center gap-2">
                <Check checked={st.visible !== false} onChange={(v) => patchFill(fd.index, { visible: v })} />
                <ColorPicker value={st.color ?? fd.color} onChange={(c) => patchFill(fd.index, { color: c })} title={fd.name} labels={labels} />
                <span className="min-w-0 flex-1 truncate text-xs text-[var(--tv3-text2)]">{fd.name.startsWith("ind") ? t(fd.name) : fd.name}</span>
              </div>
            );
          }),
        )}

      {desc.levels.length > 0 &&
        section(
          t("ind2.st.levels"),
          desc.levels.map((ld) => {
            const st = style.levels?.[String(ld.index)] ?? {};
            return (
              <div key={ld.index} className="flex flex-wrap items-center gap-2">
                <Check checked={st.visible !== false} onChange={(v) => patchLevel(ld.index, { visible: v })} />
                <span className="w-24 min-w-0 truncate text-xs text-[var(--tv3-text2)]">{ld.name.startsWith("ind") ? t(ld.name) : ld.name}</span>
                <NumField
                  min={-1e9}
                  max={1e9}
                  step={def.fmt === "price" ? 0.01 : 1}
                  value={st.value ?? ld.value}
                  onCommit={(n) => patchLevel(ld.index, { value: n })}
                  className="w-20"
                />
                <ColorPicker value={st.color ?? ld.color} onChange={(c) => patchLevel(ld.index, { color: c })} title={t("ind2.st.lineStyle")} labels={labels} />
                <select
                  value={st.lineStyle ?? ld.lineStyle}
                  onChange={(e) => patchLevel(ld.index, { lineStyle: e.target.value as LevelStyle["lineStyle"] })}
                  className={`${fieldCls} w-24`}
                  aria-label={t("ind2.st.lineStyle")}
                >
                  {LINE_STYLES.map((s) => (
                    <option key={s} value={s}>
                      {t(`ind2.ls.${s}`)}
                    </option>
                  ))}
                </select>
              </div>
            );
          }),
        )}

      {desc.band &&
        section(
          t("ind2.st.bg"),
          <div className="flex items-center gap-2">
            <Check checked={style.band?.visible !== false} onChange={(v) => patchBand({ visible: v })} />
            <ColorPicker value={style.band?.color ?? desc.band.color} onChange={(c) => patchBand({ color: c })} title={t("ind2.st.bg")} labels={labels} />
            <span className="text-xs text-[var(--tv3-text2)]">{t("ind2.st.bg")}</span>
          </div>,
        )}

      {canMove &&
        section(
          t("ind2.st.pane"),
          <select
            value={pane}
            onChange={(e) => {
              const next: IndicatorStyle = { ...style };
              if (e.target.value === "own") next.pane = "own";
              else delete next.pane;
              onStyle(next);
            }}
            className={`${fieldCls} w-full`}
            aria-label={t("ind2.st.pane")}
          >
            <option value="main">{t("ind2.st.paneMain")}</option>
            <option value="own">{t("ind2.st.paneOwn")}</option>
          </select>,
        )}
    </div>
  );
}

function PivotCheck({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: ReactNode }) {
  return <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--tv3-text2)]">
    <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} style={{ width: 14, height: 14, accentColor: 'var(--tv3-accent)' }} />{label}
  </label>;
}

function PivotInputs({ params, style, onParam, onStyle, uid }: {
  params: Record<string, ParamValue>; style: IndicatorStyle; uid: string;
  onParam: (key: string, value: ParamValue) => void; onStyle: (value: IndicatorStyle) => void;
}) {
  const { t } = useT(), [open, setOpen] = useState(false), selected = selectedPivotPeriods(params);
  const typeDef = getIndicatorDef('pivots')!.params.find(p => p.key === 'pivotType');
  const toggle = (period: typeof PIVOT_PERIODS[number]) => {
    const next = PIVOT_PERIODS.filter(k => k === period ? !selected.includes(k) : selected.includes(k));
    if (!next.length) return;
    onParam('pivotPeriods', next.join(',')); onParam('pivotPeriod', next[0]);
  };
  return <div className="flex flex-col gap-4" data-pivot-input-settings onKeyDown={e => {
    if (open && e.key === 'Escape') {
      e.stopPropagation(); e.preventDefault(); setOpen(false);
      document.getElementById(`pivot-periods-${uid}`)?.focus();
    }
  }}>
    <section className="flex flex-col gap-3">
      <label className="grid grid-cols-2 items-center gap-3 text-xs text-[var(--tv3-text2)]">{t('ind.p.pivotType')}
        <select className={fieldCls} value={String(params.pivotType)} onChange={e => onParam('pivotType', e.target.value)}>
          {typeDef?.type === 'select' && typeDef.options.map(o => <option value={o.value} key={o.value}>{t(o.label)}</option>)}
        </select>
      </label>
      <div className="grid grid-cols-2 items-center gap-3 text-xs text-[var(--tv3-text2)]">
        <label htmlFor={`pivot-periods-${uid}`}>{t('ind.p.pivotPeriods')}</label>
        <button type="button" id={`pivot-periods-${uid}`} title={selected.map(k => t(`ind.pivot.period.${k}`)).join(', ')} aria-expanded={open} aria-controls={`pivot-options-${uid}`} onClick={() => setOpen(v => !v)} className={`${fieldCls} flex min-w-0 items-center justify-between gap-2 text-left`}>
          <span className="truncate">{selected.map(k => t(`ind.pivot.period.${k}`)).join(', ')}</span><span aria-hidden>⌄</span>
        </button>
      </div>
      {open && <fieldset id={`pivot-options-${uid}`} data-pivot-period-options className="grid max-h-48 grid-cols-3 gap-x-2 gap-y-2 overflow-y-auto rounded-lg border border-[var(--tv3-hair)] bg-[var(--tv3-card)] p-3">
        <legend className="px-1 text-[11px] text-[var(--tv3-muted)]">{t('ind.pivot.multiHint')}</legend>
        {PIVOT_PERIODS.map(k => <PivotCheck key={k} checked={selected.includes(k)} onChange={() => toggle(k)} label={t(`ind.pivot.period.${k}`)} />)}
      </fieldset>}
      <label className="grid grid-cols-2 items-center gap-3 text-xs text-[var(--tv3-text2)]">{t('ind.p.pivotBack')}
        <NumField min={1} max={500} step={1} value={Number(params.pivotBack)} onCommit={n => onParam('pivotBack', n)} />
      </label>
      <PivotCheck checked={params.pivotDailyBased !== false} onChange={v => onParam('pivotDailyBased', v)} label={t('ind.p.pivotDailyBased')} />
    </section>
    <PivotVisualSettings params={params} style={style} onParam={onParam} onStyle={onStyle} />
  </div>;
}

/** Pivot levels are calculated prices, not editable fixed horizontal lines. */
function PivotVisualSettings({ params, style, onParam, onStyle }: {
  params: Record<string, ParamValue>; style: IndicatorStyle;
  onParam: (key: string, value: ParamValue) => void; onStyle: (value: IndicatorStyle) => void;
}) {
  const { t } = useT();
  const labels = { opacity: t('ind2.color.opacity'), custom: t('ind2.color.custom'), recent: t('ind2.color.recent') };
  const supported = pivotLevelNames(pivotType(params.pivotType));
  const clearOverride = (name: string, field: keyof LevelStyle) => {
    const index = String(PIVOT_LEVELS.indexOf(name as typeof PIVOT_LEVELS[number]));
    const levels = { ...style.levels }, next = { ...levels[index] };
    delete next[field]; levels[index] = next; onStyle({ ...style, levels });
  };
  const level = (name: typeof PIVOT_LEVELS[number]) => {
    const st = style.levels?.[String(PIVOT_LEVELS.indexOf(name))];
    const enabled = supported.includes(name);
    return <div key={name} className="flex min-w-0 items-center gap-2" style={{ opacity: enabled ? 1 : .35 }}>
      <fieldset disabled={!enabled} className="flex min-w-0 items-center gap-2" aria-label={name}>
        <span className="w-5 text-xs text-[var(--tv3-text2)]">{name}</span>
        <ColorPicker value={st?.color ?? String(params[`pivotColor${name}`])} title={name} labels={labels} onChange={color => {
          const index = String(PIVOT_LEVELS.indexOf(name));
          onStyle({ ...style, levels: { ...style.levels, [index]: { ...style.levels?.[index], color } } });
        }} />
        <PivotCheck checked={params[`pivotShow${name}`] !== false && st?.visible !== false} onChange={value => {
          onParam(`pivotShow${name}`, value); clearOverride(name, 'visible');
        }} label={<span className="sr-only">{name}</span>} />
      </fieldset>
    </div>;
  };
  return <div className="flex flex-col gap-4" data-pivot-visual-settings>
    <section className="flex flex-col gap-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--tv3-muted)]">{t('ind.pivot.labels')}</h3>
      <PivotCheck checked={params.pivotShowLabels !== false} onChange={v => onParam('pivotShowLabels', v)} label={t('ind.p.pivotShowLabels')} />
      <PivotCheck checked={params.pivotShowPrices !== false} onChange={v => onParam('pivotShowPrices', v)} label={t('ind.p.pivotShowPrices')} />
      <label className="grid grid-cols-2 items-center gap-3 text-xs text-[var(--tv3-text2)]">{t('ind.p.pivotLabelPosition')}
        <select className={fieldCls} value={String(params.pivotLabelPosition)} onChange={e => onParam('pivotLabelPosition', e.target.value)}>
          <option value="left">{t('ind.pivot.left')}</option><option value="right">{t('ind.pivot.right')}</option>
        </select>
      </label>
    </section>
    <section className="flex flex-col gap-3 border-t border-[var(--tv3-hair)] pt-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--tv3-muted)]">{t('ind2.st.levels')}</h3>
      <label className="grid grid-cols-2 items-center gap-3 text-xs text-[var(--tv3-text2)]">{t('ind.p.pivotLineWidth')}
        <NumField min={.5} max={4} step={.5} value={Number(params.pivotLineWidth)} onCommit={value => {
          onParam('pivotLineWidth', value);
          onStyle({ ...style, levels: Object.fromEntries(Object.entries(style.levels ?? {}).map(([key, old]) => { const next = { ...old }; delete next.width; return [key, next]; })) });
        }} />
      </label>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        {level('P')}<span />
        {([1, 2, 3, 4, 5] as const).map(n => [level(`S${n}`), level(`R${n}`)])}
      </div>
      <p className="text-[11px] leading-relaxed text-[var(--tv3-muted)]">{t('ind.pivot.levelHint')}</p>
    </section>

  </div>;
}

function PlotRow({
  pd,
  st,
  params,
  onPatch,
  onParam,
  labels,
}: {
  pd: PlotDesc;
  st: PlotStyle;
  params: Record<string, ParamValue>;
  onPatch: (p: PlotStyle) => void;
  onParam: (k: string, v: ParamValue) => void;
  labels: { opacity: string; custom: string; recent: string };
}) {
  const { t } = useT();
  const type = st.type ?? pd.shape;
  const isLineish = type === "line" || type === "step" || type === "area";
  const color = st.color ?? pd.color;
  return (
    <div className="rounded border border-transparent px-1 py-1 hover:border-[var(--tv3-hair)]">
      <div className="flex flex-wrap items-center gap-2">
        <Check checked={st.visible !== false} onChange={(v) => onPatch({ visible: v })} />
        <span className="w-20 min-w-0 truncate text-xs font-medium text-[var(--tv3-text)]" title={pd.key}>
          {pd.key}
        </span>
        {pd.perBar && pd.colorParams ? (
          <span className="flex items-center gap-1">
            {pd.colorParams.map((k, i) => (
              <ColorPicker key={k} value={String(params[k] ?? pd.color)} onChange={(c) => onParam(k, c)} opacity={false} title={t(pd.colorParams?.length === 4 ? ["audit.macdUp", "ind.p.colorUpFalling", "audit.macdDown", "ind.p.colorDownRising"][i] : i === 0 ? "ind2.st.up" : "ind2.st.down")} labels={labels} />
            ))}
          </span>
        ) : pd.perBar ? null : (
          <ColorPicker value={color} onChange={(c) => onPatch({ color: c })} title={pd.key} labels={labels} />
        )}
        <select value={type} onChange={(e) => onPatch({ type: e.target.value as PlotStyle["type"] })} className={`${fieldCls} w-[112px]`} aria-label={t("ind2.st.type")} title={t("ind2.st.type")}>
          {PLOT_TYPES.map((k) => (
            <option key={k} value={k}>
              {t(`ind2.type.${k}`)}
            </option>
          ))}
        </select>
        {isLineish && (
          <>
            <select
              value={Math.round(st.width ?? pd.width) > 4 ? 4 : Math.max(1, Math.round(st.width ?? pd.width))}
              onChange={(e) => onPatch({ width: +e.target.value })}
              className={`${fieldCls} w-14`}
              aria-label={t("ind2.st.width")}
              title={t("ind2.st.width")}
            >
              {WIDTHS.map((w) => (
                <option key={w} value={w}>
                  {w}px
                </option>
              ))}
            </select>
            <select
              value={st.lineStyle ?? pd.lineStyle}
              onChange={(e) => onPatch({ lineStyle: e.target.value as PlotStyle["lineStyle"] })}
              className={`${fieldCls} w-[92px]`}
              aria-label={t("ind2.st.lineStyle")}
              title={t("ind2.st.lineStyle")}
            >
              {LINE_STYLES.map((s) => (
                <option key={s} value={s}>
                  {t(`ind2.ls.${s}`)}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 pl-6">
        <Check checked={st.priceLine ?? pd.priceLine} onChange={(v) => onPatch({ priceLine: v })} label={t("ind2.st.priceLine")} />
        <Check checked={st.lastValue ?? pd.lastValue} onChange={(v) => onPatch({ lastValue: v })} label={t("ind2.st.lastValue")} />
        <Check checked={st.legendValue ?? pd.legendValue} onChange={(v) => onPatch({ legendValue: v })} label={t("ind2.st.legendValue")} />
      </div>
    </div>
  );
}

/* ───────────── visibility ───────────── */

function VisibilityTab({ style, onStyle }: { style: IndicatorStyle; onStyle: (s: IndicatorStyle) => void }) {
  const { t } = useT();
  const setGroup = (g: (typeof TF_GROUPS)[number], on: boolean) => {
    const tf = { ...(style.tf ?? {}) };
    if (on) delete tf[g];
    else tf[g] = false;
    const next: IndicatorStyle = { ...style, tf };
    if (Object.keys(tf).length === 0) delete next.tf;
    onStyle(next);
  };
  return (
    <div>
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--tv3-muted)]">{t("ind2.vis.title")}</h3>
      <div className="flex flex-col gap-2.5">
        {TF_GROUPS.map((g) => (
          <Check key={g} checked={style.tf?.[g] !== false} onChange={(v) => setGroup(g, v)} label={t(`ind2.vis.${g}`)} />
        ))}
      </div>
      <p className="mt-4 text-[11px] leading-relaxed text-[var(--tv3-muted)]">{t("ind2.vis.hint")}</p>
    </div>
  );
}

/* ───────────── templates ───────────── */

function TemplateMenu({ defId, params, style, onApply }: { defId: string; params: Record<string, ParamValue>; style: IndicatorStyle; onApply: (t: Template) => void }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Template[]>([]);
  const [name, setName] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const all = await listUserData<{ id?: string; name?: string; params?: Record<string, ParamValue>; style?: IndicatorStyle }>(TEMPLATE_KIND);
    const mine: Template[] = [];
    for (const it of all) {
      const d = it.data;
      if (!d || d.id !== defId || typeof d.name !== "string" || !d.params) continue;
      mine.push({ key: it.key, name: d.name, params: d.params, style: d.style });
    }
    mine.sort((a, b) => a.name.localeCompare(b.name));
    setItems(mine);
  }, [defId]);

  useEffect(() => {
    if (!open) return;
    void load();
    const close = (e: MouseEvent | TouchEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
    };
  }, [open, load]);

  const save = async () => {
    const n = name.trim().slice(0, 40);
    if (!n) return;
    const ok = await saveUserData(TEMPLATE_KIND, `${defId}::${n}`, { id: defId, name: n, params, style: Object.keys(style).length ? style : undefined });
    setNote(ok ? t("ind2.tpl.saved") : t("ind2.tpl.failed"));
    if (ok) {
      setName("");
      await load();
    }
  };

  const remove = async (key: string) => {
    await deleteUserData(TEMPLATE_KIND, key);
    await load();
  };

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => {
          setNote(null);
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        className={`flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--tv3-accent)] ${
          open ? "bg-[var(--tv3-fill)]" : "hover:bg-[var(--tv3-fill)]"
        } text-[var(--tv3-text2)]`}
      >
        {IND_ICONS.template(14)}
        {t("ind2.set.template")}
        {IND_ICONS.chevronUp(12)}
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-[80] mb-1 w-64 rounded-xl tv3-pop p-2 text-[var(--tv3-text)] shadow-[var(--tv3-shadow-pop)]">
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder={t("ind2.tpl.name")} aria-label={t("ind2.tpl.name")} className={`${fieldCls} min-w-0 flex-1`} />
            <button
              type="submit"
              disabled={!name.trim()}
              className="h-7 shrink-0 rounded-lg bg-[var(--tv3-accent)] px-2.5 text-xs font-medium text-white hover:bg-[var(--tv3-accent-hover)] disabled:opacity-40"
            >
              {t("ind2.tpl.save")}
            </button>
          </form>
          {note && <p className="mt-1.5 text-[11px] text-[var(--tv3-muted)]">{note}</p>}
          <div className="mt-2 max-h-48 overflow-y-auto">
            {items.length === 0 ? (
              <p className="px-1 py-2 text-[11px] text-[var(--tv3-muted)]">{t("ind2.tpl.none")}</p>
            ) : (
              items.map((tpl) => (
                <div key={tpl.key} className="group flex items-center rounded-lg hover:bg-[var(--tv3-fill)]">
                  <button
                    type="button"
                    onClick={() => {
                      onApply(tpl);
                      setOpen(false);
                    }}
                    className="min-w-0 flex-1 truncate px-2 py-1.5 text-left text-xs"
                  >
                    {tpl.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(tpl.key)}
                    title={t("ind2.tpl.delete")}
                    aria-label={t("ind2.tpl.delete")}
                    className="mr-1 rounded-lg p-1 text-[var(--tv3-muted)] opacity-0 hover:text-[var(--tv3-down)] focus:opacity-100 group-hover:opacity-100"
                  >
                    {IND_ICONS.trash(13)}
                  </button>
                </div>
              ))
            )}
          </div>
          {isSignedInForUserData() === false && <p className="mt-2 border-t border-[var(--tv3-hair)] pt-2 text-[10px] text-[var(--tv3-muted)]">{t("ind2.tpl.local")}</p>}
        </div>
      )}
    </div>
  );
}
