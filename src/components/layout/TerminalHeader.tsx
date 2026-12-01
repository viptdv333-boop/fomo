"use client";

import { useEffect, useRef, useState } from "react";
import { useSession, signOut } from "next-auth/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { stripLocale } from "@/lib/i18n/locale-url";
import FomoLogo from "@/components/brand/FomoLogo";
import ThemeToggle from "./ThemeToggle";
import NotificationBell from "./NotificationBell";
import LanguageSelector from "./LanguageSelector";
import ProjectDevelopmentLink from "./ProjectDevelopmentLink";
import { useT } from "@/lib/i18n/client";
import { ensurePushSubscription } from "@/lib/push-client";
import { unregisterNativePush } from "@/lib/native-push";
import { useAppUi } from "@/components/app/useAppUi";

type SessionUser = { id?: string; name?: string | null; email?: string | null; image?: string | null; fomoId?: string | number | null };

/**
 * Header of the terminal site (terminal.fomo.spot, SITE_MODE=terminal; the main site uses Header.tsx): «FOMO Terminal» brand, then left to
 * right Терминал / Календарь / Калькулятор / Настройки and the profile avatar with its menu (as on fomo.spot: the profile page, sign-out); language,
 * theme and the bell on the right. Data providers live inside the settings. No messenger, no
 * admin link (the admin panel stays reachable by address for ADMIN / OWNER), no board, chat, channels or authors.
 */
export default function TerminalHeader() {
  const { data: session } = useSession();
  const user = session?.user as SessionUser | undefined;
  const userId = user?.id;
  const pathname = stripLocale(usePathname() || "/").path;
  const { t } = useT();
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  // in the app UI the compact AppHeader owns the bell (this header is hidden by CSS): no double polling
  const appUi = useAppUi();

  // same as the main header: a signed-in visitor is (re)subscribed to Web Push on load, see ensurePushSubscription
  useEffect(() => {
    if (!userId) return;
    ensurePushSubscription();
  }, [userId]);

  // the profile menu closes on a press outside it
  useEffect(() => {
    if (!profileOpen) return;
    function handleClick(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [profileOpen]);

  // the menu, left to right: terminal, calendar, calculator, settings; the profile is the avatar on the right
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");
  const links = [
    { href: "/terminal", label: t("nav.terminal") },
    { href: "/calendar", label: t("nav.calendar") },
    ...(session ? [{ href: "/calculator", label: t("nav.calculator") }] : []),
    { href: "/settings", label: t("appui.tab.settings") },
  ];
  const avatarUrl = user?.image || null;
  const avatarLetter = user?.name?.trim()?.[0] || "?";
  const userIdentity = user?.fomoId ? `#${user.fomoId}` : user?.email || null;

  return (
    <header data-app-hide data-terminal-header className="bg-white dark:bg-gray-900 shadow-sm sticky top-0 z-50">
      <div className="w-full px-3 sm:px-4 py-1 flex items-center gap-2 sm:gap-6">
        <Link href="/terminal" aria-label={t("termsite.name")} className="flex items-center gap-2 shrink-0">
          <FomoLogo product="terminal" />
        </Link>

        <nav className="flex items-center gap-3 sm:gap-6 flex-1 min-w-0 overflow-x-auto [scrollbar-width:none] sm:justify-center" aria-label={t("termsite.name")}>
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={`text-sm font-medium whitespace-nowrap transition ${
                isActive(link.href)
                  ? "text-green-600 dark:text-green-400"
                  : "text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
              }`}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          <ProjectDevelopmentLink />
          <div className="hidden sm:block">
            <LanguageSelector />
          </div>
          <ThemeToggle />
          {session && !appUi && <NotificationBell />}
          {session ? (
            // the profile avatar and its menu, as in the main header
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={profileOpen}
                onClick={() => setProfileOpen(!profileOpen)}
                className={`flex items-center gap-2 px-2 sm:px-3 py-1.5 rounded-lg text-sm transition hover:bg-gray-100 dark:hover:bg-gray-800 ${
                  profileOpen || isActive("/profile")
                    ? "text-green-600 dark:text-green-400"
                    : "text-gray-600 dark:text-gray-400 dark:hover:text-gray-100"
                }`}
              >
                <span className="w-7 h-7 rounded-full bg-green-100 dark:bg-green-900/40 flex items-center justify-center text-green-600 dark:text-green-400 font-bold text-xs overflow-hidden">
                  {avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    avatarLetter
                  )}
                </span>
                <span className="hidden sm:inline">{t("profile.profile")}</span>
                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
              </button>

              {profileOpen && (
                <div role="menu" className="absolute right-0 top-full mt-1 w-60 bg-white dark:bg-gray-800 rounded-xl shadow-lg border dark:border-gray-700 py-2 z-50">
                  <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800/30">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-full bg-green-100 dark:bg-green-900/40 flex items-center justify-center text-green-600 dark:text-green-400 font-bold text-sm overflow-hidden shrink-0">
                        {avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={avatarUrl} alt="" className="w-full h-full object-cover" />
                        ) : (
                          avatarLetter
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{user?.name}</div>
                        {userIdentity && <div className="text-xs text-gray-500 dark:text-gray-400 truncate">{userIdentity}</div>}
                      </div>
                    </div>
                  </div>
                  <Link
                    href="/profile"
                    role="menuitem"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-3 px-4 py-2.5 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                    {t("profile.profile")}
                  </Link>
                  <div className="border-t border-gray-100 dark:border-gray-800/30 mt-1 pt-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false);
                        void unregisterNativePush().finally(() => signOut({ callbackUrl: "/" }));
                      }}
                      className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/></svg>
                      {t("profile.logout")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <Link href="/login" className="bg-green-600 text-white px-3 sm:px-4 py-1.5 rounded-lg text-sm font-medium hover:bg-green-700 transition whitespace-nowrap">
              {t("nav.login")}
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
