"use client";

import { useT } from "@/lib/i18n/client";

export const PROJECT_DEVELOPMENT_URL = "https://t.tb.ru/pm_short/ABmcdzfWjN2";

/** One destination and caption in the terminal header and desktop app dock. */
export default function ProjectDevelopmentLink({ dock = false }: { dock?: boolean }) {
  const { t } = useT();
  return (
    <a
      href={PROJECT_DEVELOPMENT_URL}
      target="_blank"
      rel="noopener noreferrer"
      data-project-development
      className={dock ? "app-development-link" : "inline-flex items-center justify-center gap-2 rounded-lg border border-green-600/25 bg-green-50 px-3 py-2 text-xs font-semibold text-green-700 transition hover:bg-green-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-600 dark:bg-green-950/40 dark:text-green-300 dark:hover:bg-green-900/50"}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
        <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />
      </svg>
      <span>{t("appui.projectDevelopment")}</span>
    </a>
  );
}
