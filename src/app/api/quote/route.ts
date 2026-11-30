import { getBatchQuotes } from "@/lib/quotes";
import { getAlgopackAccess } from "@/lib/algopack-access";
import { yahooCandles } from "@/lib/data/yahoo";
import { NextRequest, NextResponse } from "next/server";
import { parseBybitTicker } from "@/lib/bybit-symbol";
import { getForexQuote } from "@/lib/forex";
import { binanceTicker } from "@/lib/binance";
import { getUserKey } from "@/lib/data/user-key";
import { tinkoffToken } from "@/lib/data/moex-keys";
import { withMoexKeys } from "@/lib/data/moex-access";
import { tdQuote } from "@/lib/data/twelvedata";
import { dbQuote } from "@/lib/data/databento";
import { getInstaQuote } from "@/lib/instaforex";
import { instaInstrument } from "@/lib/instaforex-meta";

/**
 * Real-time quote proxy for MOEX instruments via Tinkoff Invest API (signed-in sessions; a guest gets the delayed ISS marketdata).
 * Usage: /api/quote?source=moex&ticker=SBER
 */

interface Quote {
  price: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  change: number;
  changePercent: number;
  time: string;
  ticker: string;
  /** the public ISS feed (15 minutes behind): the quote is not real time */
  delayed?: boolean;
  /** when the last trade happened (ISO) and how far the feed's clock is ahead of it, seconds (ISS only) */
  tradeTime?: string;
  lagSec?: number;
}

async function fetchBybitQuote(ticker: string): Promise<Quote | null> {
  try {
    // spot unless the ticker carries a category (BTCUSDT.P, BTC-26DEC25 ...)
    const bb = parseBybitTicker(ticker);
    const res = await fetch(`https://api.bybit.com/v5/market/tickers?category=${bb.category}&symbol=${encodeURIComponent(bb.symbol)}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    const item = data?.result?.list?.[0];
    if (!item) return null;

    const price = parseFloat(item.lastPrice || "0");
    const open = parseFloat(item.prevPrice24h || "0");
    const high = parseFloat(item.highPrice24h || "0");
    const low = parseFloat(item.lowPrice24h || "0");
    const volume = parseFloat(item.volume24h || "0");
    const change = price - open;
    const changePercent = open !== 0 ? (change / open) * 100 : 0;

    return { price, open, high, low, volume, change, changePercent, time: new Date().toISOString(), ticker };
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  // MOEX answers are served on the requester's own T-Invest token (data/moex-access.ts)
  return withMoexKeys(() => handle(request));
}

async function handle(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const source = searchParams.get("source") || "";
  const ticker = searchParams.get("ticker") || "";

  if (!["moex","bybit","binance","forex","instaforex","yahoo","databento","twelvedata"].includes(source)) {
    return NextResponse.json({error:"unsupported-source"}, {status:400,headers:{"Cache-Control":"no-store"}});
  }
  if (!ticker || !source) {
    return NextResponse.json({ error: "source and ticker required" }, { status: 400 });
  }

  let quote: Quote | null = null;

  if (source === "moex") {
    // real-time T-Invest quote for a signed-in session (or GUEST_REALTIME=1); a guest gets the ISS marketdata (15 min delayed)
    const realtime = tinkoffToken().length > 0;
    const quotes = await getBatchQuotes([{ source: "moex", ticker }], { realtime, algopack: (await getAlgopackAccess()).allowed });
    const q = quotes[`moex:${ticker}`];
    quote = q ? { ...q, ticker: q.resolvedTicker ?? ticker, open: q.open ?? q.price, high: q.high ?? q.price, low: q.low ?? q.price } : null;
  } else if (source === "bybit") {
    quote = await fetchBybitQuote(ticker);
  } else if (source === "binance") {
    const b = await binanceTicker(ticker.toUpperCase());
    quote = b ? { ...b, time: new Date().toISOString(), ticker } : null;
  } else if (source === "databento") {
    // the user's own Databento key; the answer is for him alone
    const uk = await getUserKey("databento");
    const priv = { "Cache-Control": "private, no-store", Vary: "Cookie" };
    if (!uk) return NextResponse.json({ error: "No quote data", provider: "databento", reason: "no-key" }, { status: 404, headers: priv });
    const db = await dbQuote(uk.userId, uk.key, ticker);
    if (!db.quote) return NextResponse.json({ error: "No quote data", provider: "databento", reason: db.error ?? "network" }, { status: 404, headers: priv });
    return NextResponse.json({ ...db.quote, provider: "databento" }, { headers: priv });
  } else if (source === "twelvedata") {
    // the user's own Twelve Data key; the answer is for him alone
    const uk = await getUserKey("twelvedata");
    if (!uk) return NextResponse.json({ error: "No quote data", provider: "twelvedata", reason: "no-key" }, { status: 404, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
    const td = await tdQuote(uk.userId, uk.key, ticker);
    if (!td.quote) return NextResponse.json({ error: "No quote data", provider: "twelvedata", reason: td.error ?? "network" }, { status: 404, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
    return NextResponse.json({ ...td.quote, provider: "twelvedata" }, { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
  } else if (source === "instaforex" || (source === "yahoo" && instaInstrument(ticker)?.group === "stock")) {
    const iq = await getInstaQuote(ticker);
    if (iq) return NextResponse.json({ ...iq, ticker, provider: "instaforex" }, { headers: { "Cache-Control": "no-store" } });
  } else if (source === "yahoo") {
    const {candles}=await yahooCandles(ticker,"D",2);
    const last=candles.at(-1), prev=candles.at(-2)?.close;
    if(last) quote={ticker,price:last.close,open:last.open,high:last.high,low:last.low,volume:last.volume,change:prev ? last.close-prev : 0,changePercent:prev ? (last.close-prev)/prev*100 : 0,time:new Date(last.timestamp).toISOString()};
  } else if (source === "forex") {
    // spot FX (provider layer: cached ~8 s, one upstream request shared by every client)
    const fx = await getForexQuote(ticker);
    if (fx) return NextResponse.json({ ...fx.quote, ticker, provider: fx.provider, ...(fx.proxy ? { proxy: fx.proxy } : {}) }, { headers: { "Cache-Control": "no-cache, no-store, must-revalidate" } });
  }

  if (!quote) {
    return NextResponse.json({ error: "No quote data" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json(quote, {
    headers: { "Cache-Control": "no-cache, no-store, must-revalidate", Vary: "Cookie" },
  });
}
