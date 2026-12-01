"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { formatInterval, intervalOrder, isSecondsInterval, pickerIntervals, secondsSupported } from "@/lib/chart/intervals";
import { parseTypedInterval } from "@/lib/chart/timeframes";
import { useBackLayer } from "@/components/app/useBackLayer";
import ModalPortal from "./ModalPortal";
import { CS_ICONS } from "./icons-cs";
import "./mobile-timeframe-picker.css";

const ROW_HEIGHT = 44;

export default function MobileTimeframePicker({ interval, favorites, source, onPick, onFavorites, onClose }: {
  interval: string;
  favorites: string[];
  source: string;
  onPick: (id: string) => void;
  onFavorites: (ids: string[]) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  useBackLayer(true, onClose);
  const ids = [...new Set([...pickerIntervals(source), interval, ...favorites])]
    .filter((id) => secondsSupported(source) || !isSecondsInterval(id))
    .sort((a, b) => intervalOrder(a) - intervalOrder(b));
  const [selected, setSelected] = useState(interval);
  const [typed, setTyped] = useState("");
  const wheel = useRef<HTMLDivElement>(null);
  const pending = useRef(interval);
  const initial = useRef(interval);
  const positioned = useRef(false);
  const frame = useRef(0);
  const typedId = typed ? parseTypedInterval(typed, source) : null;
  const activeId = typedId ?? selected;
  const favorite = favorites.includes(activeId);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  function rotate(index: number) {
    const next = Math.max(0, Math.min(ids.length - 1, index));
    pending.current = ids[next];
    setSelected(ids[next]);
    wheel.current?.scrollTo({ top: next * ROW_HEIGHT, behavior: "smooth" });
  }

  return (
    <ModalPortal>
      <div className="mtf-wrap" role="dialog" aria-modal="true" aria-label={t("appui.tf.title")} data-mobile-timeframe-picker>
        <button className="mtf-back" aria-label={t("common.cancel")} onClick={onClose} />
        <div className="mtf-sheet">
          <div className="mtf-head">
            <b>{t("appui.tf.title")}</b>
            <button type="button" onClick={onClose}>{t("common.cancel")}</button>
          </div>
          <div className="mtf-drum">
            <div className="mtf-selection" />
            <div className="mtf-wheel" ref={(node) => {
              wheel.current = node;
              if (node && !positioned.current) {
                positioned.current = true;
                node.scrollTop = Math.max(0, ids.indexOf(initial.current)) * ROW_HEIGHT;
                node.focus({ preventScroll: true });
              }
            }} role="listbox" tabIndex={0}
              aria-label={t("appui.tf.title")}
              aria-activedescendant={"mtf-" + selected}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  rotate(ids.indexOf(selected) + (event.key === "ArrowDown" ? 1 : -1));
                }
              }}
              onScroll={() => {
                cancelAnimationFrame(frame.current);
                frame.current = requestAnimationFrame(() => {
                  if (!wheel.current) return;
                  const index = Math.max(0, Math.min(ids.length - 1, Math.round(wheel.current.scrollTop / ROW_HEIGHT)));
                  pending.current = ids[index];
                  setSelected(ids[index]);
                });
              }}>
              {ids.map((id, index) => {
                const distance = Math.abs(index - ids.indexOf(selected));
                return (
                  <div key={id} id={"mtf-" + id} role="option" aria-selected={selected === id}
                    className="mtf-option" onClick={() => rotate(index)}
                    style={{ opacity: Math.max(0.2, 1 - distance * 0.3), transform: "scale(" + Math.max(0.8, 1 - distance * 0.08) + ")" }}>
                    {formatInterval(id, t)}
                  </div>
                );
              })}
            </div>
          </div>
          <button className="mtf-favorite" aria-pressed={favorite}
            onClick={() => onFavorites(favorite ? favorites.filter((id) => id !== activeId) : [...favorites, activeId])}>
            {favorite ? CS_ICONS.starFilled : CS_ICONS.star}
            {t(favorite ? "cs.iv.unfav" : "cs.iv.fav")}
          </button>
          <label className="mtf-custom">
            <span>{t("cs.iv.custom")}</span>
            <input value={typed} onChange={(event) => setTyped(event.target.value)}
              placeholder="15, 2h, 2d, 3w, 2M, 2y" autoComplete="off" spellCheck={false}
              onKeyDown={(event) => {
                if (event.key === "Enter" && typedId) {
                  if (!favorites.includes(typedId)) onFavorites([...favorites, typedId]);
                  onPick(typedId);
                  onClose();
                }
              }} />
          </label>
          <button className="mtf-done" disabled={!!typed && !typedId} onClick={() => {
            const id = typedId ?? pending.current;
            if (typedId && !favorites.includes(typedId)) onFavorites([...favorites, typedId]);
            onPick(id);
            onClose();
          }}>{t("appui.chat.done")}</button>
        </div>
      </div>
    </ModalPortal>
  );
}
