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
      className={dock ? "app-development-link" : "inline-flex max-w-32 items-center justify-center gap-1.5 rounded-lg border border-green-600/25 bg-green-50 px-2 py-1.5 text-xs leading-4 font-semibold text-green-700 transition hover:bg-green-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-600 dark:bg-green-950/40 dark:text-green-300 dark:hover:bg-green-900/50"}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
        <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
      </svg>
      <span>{t("appui.projectDevelopment")}</span>
    </a>
  );
}
