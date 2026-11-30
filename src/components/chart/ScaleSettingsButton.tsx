"use client";

import { useT } from "@/lib/i18n/client";

/** Compact control shared by the desktop bottom row and the phone's time scale. */
export default function ScaleSettingsButton({ onOpen }: { onOpen: (anchor: { x: number; y: number }) => void }) {
  const { t } = useT();
  return (
    <button type="button" data-price-scale-settings title={t("cs.scaleMenuTitle")} aria-label={t("cs.scaleMenuTitle")} aria-haspopup="menu"
      className="tv3-press flex h-6 w-7 shrink-0 items-center justify-center rounded-[9px] bg-[var(--tv3-fill2)] text-[#338bd0] hover:text-[#176eb6] cursor-pointer"
      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onOpen({ x: r.right, y: r.top }); }}>
      <svg viewBox="0 0 32 32" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 7H6a2 2 0 0 0-2 2v12h24v-8M2 24h28a2 2 0 0 1-2 3H4a2 2 0 0 1-2-3Z" />
        <path d="M23 3a6 6 0 0 0-5.3 8.8L13 16.5a2 2 0 0 0 2.8 2.8l4.7-4.7A6 6 0 0 0 28 7l-3.6 3.2-2.9-.7-.7-2.9L24 3.1A6 6 0 0 0 23 3Z" />
      </svg>
    </button>
  );
}
