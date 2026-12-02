import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isTerminalSite } from "@/lib/site-mode";
import ChartPublishEmbed from "@/components/chart/ChartPublishEmbed";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function ChartPublishPage() {
  if (isTerminalSite()) notFound();
  return <ChartPublishEmbed />;
}
