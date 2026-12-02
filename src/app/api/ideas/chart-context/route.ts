import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isTerminalSite } from "@/lib/site-mode";
import { chartTickerAliases } from "@/lib/chart/publish";

/** Minimal, private publishing context. Includes the author's hidden channels, never tariff plans or archived channels. */
export async function GET(request: NextRequest) {
  if (isTerminalSite()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if ((session.user as { status?: string }).status !== "APPROVED") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const q = request.nextUrl.searchParams;
  const aliases = chartTickerAliases((q.get("ticker") ?? "").slice(0, 40), (q.get("dataTicker") ?? "").slice(0, 40));
  try {
    const [channels, instruments] = await Promise.all([
      prisma.subscriptionTariff.findMany({
        where: { authorId: session.user.id, parentId: null, archivedAt: null },
        select: { id: true, name: true }, orderBy: { createdAt: "asc" },
      }),
      aliases.length ? prisma.instrument.findMany({
        where: { OR: aliases.map((ticker) => ({ ticker: { equals: ticker, mode: "insensitive" as const } })) },
        select: { id: true, ticker: true, name: true }, take: 20,
      }) : [],
    ]);
    instruments.sort((a, b) => aliases.indexOf((a.ticker ?? "").toUpperCase()) - aliases.indexOf((b.ticker ?? "").toUpperCase()));
    return NextResponse.json({ channels, instrument: instruments[0] ?? null }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Publishing context unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
