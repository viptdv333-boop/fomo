"use client";

import { useT } from "@/lib/i18n/client";
import { IND_ICONS } from "./icons";
import { TB_GLYPHS } from "./mac-glyph-data";

/** Compact control shared by the desktop bottom row and the phone's time scale. */
export default function ScaleSettingsButton({ onOpen }: { onOpen: (anchor: { x: number; y: number }) => void }) {
  const { t } = useT();
  return (
    <button type="button" data-price-scale-settings title={t("cs.scaleMenuTitle")} aria-label={t("cs.scaleMenuTitle")} aria-haspopup="menu"
      className="tv3-press flex h-7 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--tv3-fill2)] cursor-pointer"
      style={{ color: TB_GLYPHS.settings[1] }}
      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onOpen({ x: r.right, y: r.top }); }}>
      {IND_ICONS.gear(22)}
    </button>
  );
}
