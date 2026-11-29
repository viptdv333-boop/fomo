"use client";

import { Suspense, useLayoutEffect } from "react";
import AppProfile from "@/components/app/profile/AppProfile";
import { useAppUi } from "@/components/app/useAppUi";
import { holdHtmlClass } from "@/lib/html-class";
import "@/components/app/profile/web-settings.css";

export default function SettingsPage() {
  const appUi = useAppUi();
  useLayoutEffect(() => !appUi ? holdHtmlClass(["web-settings"]) : undefined, [appUi]);
  return <Suspense fallback={null}><AppProfile /></Suspense>;
}
