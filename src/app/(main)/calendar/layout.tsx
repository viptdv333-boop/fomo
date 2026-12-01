import type { Metadata } from "next";
import { sectionMetadata } from "@/lib/i18n/seo-metadata";
import { isTerminalSite } from "@/lib/site-mode";

// Localized title/description/keywords + canonical and hreflang for /calendar, /en/calendar and /zh/calendar
// (copy lives in src/lib/i18n/dict/econcal.ts as seo.calendar.*).
export function generateMetadata(): Promise<Metadata> {
  // The terminal calendar is behind sign-in; keep it out of search indexes.
  if (isTerminalSite()) return Promise.resolve({ robots: { index: false, follow: false } });
  return sectionMetadata("calendar", "/calendar");
}

export default function CalendarLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
