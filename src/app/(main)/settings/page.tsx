"use client";

import { Suspense } from "react";
import AppProfile from "@/components/app/profile/AppProfile";

export default function SettingsPage() {
  return <Suspense fallback={null}><AppProfile /></Suspense>;
}
