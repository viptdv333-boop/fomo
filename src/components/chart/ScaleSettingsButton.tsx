"use client";

import { useT } from "@/lib/i18n/client";

/** Compact control shared by the desktop bottom row and the phone's time scale. */
export default function ScaleSettingsButton({ onOpen }: { onOpen: (anchor: { x: number; y: number }) => void }) {
  const { t } = useT();
  return (
    <button type="button" data-price-scale-settings title={t("cs.scaleMenuTitle")} aria-label={t("cs.scaleMenuTitle")} aria-haspopup="menu"
      className="tv3-press flex h-7 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--tv3-fill2)] text-[var(--tv3-text)] hover:text-[var(--tv3-accent)] cursor-pointer"
      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onOpen({ x: r.right, y: r.top }); }}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m9.5 3-.6 2.3-1.7 1L5 5.7 2.5 10l1.7 1.7v2L2.5 15.4 5 19.7l2.2-.6 1.7 1 .6 2.3h5l.6-2.3 1.7-1 2.2.6 2.5-4.3-1.7-1.7v-2L21.5 10 19 5.7l-2.2.6-1.7-1L14.5 3Z" transform="translate(0 -1)" />
        <circle cx="12" cy="11.7" r="3.2" />
      </svg>
    </button>
  );
}
