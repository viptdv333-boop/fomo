import { NextRequest, NextResponse } from "next/server";
import { getAlgopackAccess } from "@/lib/algopack-access";
import { getBatchQuotes } from "@/lib/quotes";
import { parseQuoteRequests } from "@/lib/quote-requests";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { tinkoffToken } from "@/lib/data/moex-keys";
import { withMoexKeys } from "@/lib/data/moex-access";

/**
 * Batch quotes for the terminal watchlist.
 * GET /api/quotes?items=moex:SBER,moex:GAZP,bybit:BTCUSDT
 *   -> { "moex:SBER": { price, change, changePercent, volume, time }, ... }
 * Instruments without a quote are simply absent from the response. MOEX quotes are real time (T-Invest) for a signed-in
 * session; a guest gets the delayed ISS marketdata (GUEST_REALTIME=1 restores real time for everybody).
 */

export async function GET(request: NextRequest) {
  // MOEX quotes are real time on the requester's own T-Invest token (data/moex-access.ts), delayed ISS otherwise
  return withMoexKeys(() => handle(request));
}

async function handle(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("items") || "";
  const items = parseQuoteRequests(raw);
  if (items.length === 0) {
    return NextResponse.json({ error: "items required (source:ticker,...)" }, { status: 400 });
  }

  // Independent provider batches poll every 2 s; allow several open lists/tabs.
  const rl = await rateLimit(`quotes:${clientIp(request)}`, 480, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  const realtime = tinkoffToken().length > 0;
  const quotes = await getBatchQuotes(items, { realtime, algopack: items.some((i) => i.source === "moex") && (await getAlgopackAccess()).allowed });
  return NextResponse.json(quotes, {
    headers: { "Cache-Control": "no-store", Vary: "Cookie" },
  });
}
