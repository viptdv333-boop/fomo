import { NextRequest, NextResponse } from "next/server";
import { cleanCandle } from "@/lib/chart/candles";
import { autoContinuousSymbol, frontSecid } from "@/lib/moex-contracts";
import { issSecurityPath, resolveMoex, type MoexSecurity } from "@/lib/moex-resolve";
import { parseBybitTicker } from "@/lib/bybit-symbol";
import { applyTinkoffTail, type TailResult } from "@/lib/tinkoff-candles";
import { algopackEnabled } from "@/lib/algopack";
import { getIssJson, labelTail, type Feed } from "@/lib/algopack-feed";
import { getAlgopackAccess, getViewer, PRIVATE_HEADERS } from "@/lib/algopack-access";
import { guestRealtimeFlag } from "@/lib/guest-delay";
import { getForexCandles, type ForexCandlesResult } from "@/lib/forex";
import { aggregateYearly, aggregateCalendarSpan } from "@/lib/kline-aggregate";
import { calendarInterval } from "@/lib/calendar-interval";
import { isSecondsInterval, serverIntervals } from "@/lib/chart/timeframes";
import { binanceCandles } from "@/lib/binance";
import { getUserKey } from "@/lib/data/user-key";
import { withMoexKeys } from "@/lib/data/moex-access";
import { tdCandles, type TdError } from "@/lib/data/twelvedata";
import { dbCandles } from "@/lib/data/databento";
import { yahooCandles } from "@/lib/data/yahoo";
import { getInstaCandles } from "@/lib/instaforex";
import { instaInstrument } from "@/lib/instaforex-meta";
import { UpstreamCache, issCacheTtl, bybitCacheTtl, LIVE_TTL_MS } from "@/lib/kline-cache";
import { continuousDay, ngContinuousRank } from "@/lib/continuous-futures";
import { getNgCatalogue, getNgContinuous } from "@/lib/moex-continuous";
import { rememberDailyReference } from "@/lib/moex-daily-reference";
import { wallDay } from "@/lib/continuous-futures";

// Server-side proxy for market data (avoids CORS issues with MOEX)

const MOEX_INTERVALS: Record<string, number> = {
  "1": 1, "10": 10, "60": 60,
  "D": 24, "W": 7, "M": 31,
};

// MOEX ISS has no native 5m/15m/4h candles — like terminal-3 (a reference
// project by the same author), synthesize them by resampling the nearest
// native interval it does support (1m for 5m/15m, 60m for 4h) with plain
// OHLCV aggregation (open=first, high=max, low=min, close=last,
// volume=sum). The 4h bars are anchored to the first MOEX candle of each
// exchange day, matching the chart's session-based aggregation and avoiding
// UTC-midnight buckets that cut the trading session in the wrong places.
const MOEX_SYNTHESIZE: Record<string, { native: string; bucketMs: number }> = {
  "5": { native: "1", bucketMs: 5 * 60_000 },
  "15": { native: "1", bucketMs: 15 * 60_000 },
  "240": { native: "60", bucketMs: 4 * 3_600_000 },
};

// MOEX boards to try in order for candles
const MOEX_CANDLE_BOARDS = [
  { engine: "stock", market: "shares", board: "TQBR" },       // Russian shares
  { engine: "stock", market: "bonds", board: "TQOB" },        // OFZ bonds
  { engine: "stock", market: "bonds", board: "TQCB" },        // Corporate bonds
  { engine: "currency", market: "selt", board: "CETS" },      // Currency
  { engine: "futures", market: "forts", board: "RFUD" },       // Ruble futures
];

// Futures base tickers → 2-letter prefix for contract codes on MOEX
const FUTURES_PREFIX: Record<string, string> = {
  // Commodities
  "BR": "BR",        // Brent
  "GOLD": "GD",      // Gold
  "SILV": "SV",      // Silver
  "PLT": "PT",       // Platinum
  "PLD": "PD",       // Palladium
  "NG": "NG",        // Natural gas
  "WHEAT": "W4",     // Wheat
  "COCOA": "CC",     // Cocoa
  "SUGAR": "SA",     // Sugar
  "CU": "CE",        // Copper
  // Currency
  "Si": "Si",        // USD/RUB
  "Eu": "Eu",        // EUR/RUB
  "CR": "CR",        // CNY/RUB
  // Indices
  "NASD": "NA",      // NASDAQ 100
  "SPYF": "SF",      // S&P 500
  "MIX": "MX",       // MOEX Index
  "RTS": "RI",       // RTS Index
  "BTCF": "BT",      // Bitcoin futures MOEX
};

// Cache for resolved futures contracts (base ticker → {contract, expiry})
const contractCache = new Map<string, { contract: string; resolved: number }>();
const CONTRACT_CACHE_TTL = 3600_000; // 1 hour

// Upstream candle caches: closed history for hours, the live edge for seconds (see kline-cache.ts).
// Keys carry the full upstream request incl. the feed path; personalization happens after the cache.
const gKline = globalThis as unknown as {
  __issRowsCache?: UpstreamCache<any[][]>;
  __bybitPageCache?: UpstreamCache<any[][]>;
};
const issRowsCache = (gKline.__issRowsCache ??= new UpstreamCache<any[][]>(300));
const bybitPageCache = (gKline.__bybitPageCache ??= new UpstreamCache<any[][]>(200));

// `anchorMs` is "now" for a live/initial load, or the chart's requested
// `to` timestamp when paging further back into history — without it every
// history request resolved to the same "now − N bars" window, so scrolling
// back just re-fetched and re-drew the same recent chunk (looked like the
// chart repeating/tiling itself).
function getDateFrom(count: number, interval: string, anchorMs?: number): string {
  const d = anchorMs ? new Date(anchorMs) : new Date();
  switch (interval) {
    case "M": d.setMonth(d.getMonth() - count); break;
    case "W": d.setDate(d.getDate() - count * 7); break;
    case "D": d.setDate(d.getDate() - count); break;
    default: d.setDate(d.getDate() - Math.max(7, Math.ceil((count * 5) / 300))); break;
  }
  return d.toISOString().slice(0, 10);
}

function dateFromDays(days: number, anchorMs?: number): string {
  const d = anchorMs ? new Date(anchorMs) : new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

// MOEX ISS paginates candles.json in pages of up to 500 rows via `start`
// (row offset). Loop until a short/empty page signals the end of what's
// available in the [from, till] window, then dedupe by timestamp — the
// same defensive merge the reference terminal-3 project uses whenever it
// combines pages, so a retried/overlapping page can never double a bar.
async function fetchIssCandlesPage(
  url: string,
  moexInterval: number,
  from: string,
  till: string | undefined,
  feed: Feed
): Promise<any[][]> {
  const rows: any[][] = [];
  let start = 0;
  for (let page = 0; page < 30; page++) {
    const params = new URLSearchParams({
      interval: String(moexInterval),
      from,
      start: String(start),
      "iss.meta": "off",
    });
    if (till) params.set("till", till);
    const data = await getIssJson(`${url}?${params}`, feed);
    if (!data) break;
    const batch: any[][] = data.candles?.data;
    if (!batch || batch.length === 0) break;
    rows.push(...batch);
    if (batch.length < 500) break;
    start += batch.length;
  }
  return rows;
}

// A request for a few bars (the chart's 60 s refresh asks for 3) must not page days of ISS history: take the NEWEST rows only.
// `iss.reverse=true` returns the candles newest-first, so one 500-row page is enough for up to 500 native bars; further pages are
// read only while fewer than `needRows` rows came back. The result is ascending, like fetchIssCandlesPage.
async function fetchIssRecent(
  url: string,
  moexInterval: number,
  needRows: number,
  from: string,
  till: string | undefined,
  feed: Feed
): Promise<any[][]> {
  const rows: any[][] = [];
  let start = 0;
  for (let page = 0; page < 8; page++) {
    const params = new URLSearchParams({
      interval: String(moexInterval),
      from,
      start: String(start),
      "iss.meta": "off",
      "iss.reverse": "true",
    });
    if (till) params.set("till", till);
    const data = await getIssJson(`${url}?${params}`, feed);
    if (!data) break;
    const batch: any[][] = data.candles?.data;
    if (!batch || batch.length === 0) break;
    rows.push(...batch);
    if (batch.length < 500 || rows.length >= needRows) break;
    start += batch.length;
  }
  return rows.reverse();
}

/** Up to this many bars requested = "a refresh", served by the newest-rows path (and nothing else) */
const SMALL_LIMIT = 60;

// How far back (calendar days) the newest `needRows` native bars can be, with a margin for weekends and holidays.
function smallFromDate(needRows: number, moexInterval: number, anchorMs?: number): string {
  let days: number;
  if (moexInterval === 1) days = Math.ceil(needRows / 300) + 5;
  else if (moexInterval === 10) days = Math.ceil(needRows / 30) + 5;
  else if (moexInterval === 60) days = Math.ceil(needRows / 6) + 5;
  else if (moexInterval === 24) days = needRows * 2 + 6;
  else if (moexInterval === 7) days = needRows * 7 + 10;
  else days = needRows * 31 + 31;
  return dateFromDays(Math.min(days, 500), anchorMs);
}

// Find nearest active futures contract for a base ticker
async function findActiveContract(baseTicker: string): Promise<string | null> {
  // classified FORTS list (any generic ticker, "<ASSET>.F"); the prefix scan below stays as the fallback
  const front = await frontSecid(baseTicker);
  if (front) return front;
  const prefix = FUTURES_PREFIX[baseTicker];
  if (!prefix) return null;

  // Check in-memory cache
  const cached = contractCache.get(baseTicker);
  if (cached && Date.now() - cached.resolved < CONTRACT_CACHE_TTL) {
    return cached.contract;
  }

  try {
    const url = `https://iss.moex.com/iss/engines/futures/markets/forts/boards/RFUD/securities.json?iss.meta=off&iss.only=securities&securities.columns=SECID,SHORTNAME,LASTTRADEDATE`;
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;

    const data = await res.json();
    const rows = data.securities?.data;
    if (!rows) return null;

    const today = new Date().toISOString().slice(0, 10);
    const candidates = rows
      .filter((r: any[]) => {
        const secId = r[0] as string;
        const expiry = r[2] as string;
        return secId.startsWith(prefix) && secId !== baseTicker && expiry && expiry >= today;
      })
      .sort((a: any[], b: any[]) => (a[2] as string).localeCompare(b[2] as string));

    const contract = candidates.length > 0 ? candidates[0][0] as string : null;
    if (contract) {
      contractCache.set(baseTicker, { contract, resolved: Date.now() });
    }
    return contract;
  } catch {
    return null;
  }
}

function parseCandles(candles: any[][]) {
  return cleanRows(
    candles.map((c: any[]) => ({
      timestamp: new Date(c[6]).getTime(),
      open: c[0],
      high: c[2],
      low: c[3],
      close: c[1],
      volume: c[5] || 0,
    }))
  );
}

interface KlineRow {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

// An exchange feed can deliver a bar without an open (null) or with a close a tick outside the high / low while the bar is still
// forming. JSON turns NaN into null as well, and the client draws a null open as 0: a solid body from the close down to the bottom
// of the pane. Rows go out drawable: a missing open becomes the previous close, high / low cover open and close, a row without a
// time or a close is dropped (rows are ascending).
function cleanRows(rows: KlineRow[], allowZero = false): KlineRow[] {
  const out: KlineRow[] = [];
  let prev: number | undefined;
  for (const r of rows) {
    const c = cleanCandle({ t: r.timestamp, o: r.open, h: r.high, l: r.low, c: r.close, v: r.volume }, prev, allowZero);
    if (!c) continue;
    out.push({ timestamp: c.t, open: c.o, high: c.h, low: c.l, close: c.c, volume: c.v });
    prev = c.c;
  }
  return out;
}

function toDateStr(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

// Filter to the requested window and dedupe by timestamp (keep-last —
// cheap insurance against ISS's day-granularity `till` overlapping an
// adjacent request). Returns ascending, untrimmed — trimming to `limit`
// happens after synthesis (below), since aggregation must run first.
function filterAndDedupe(rawRows: any[][], toMs: number | undefined) {
  let parsed = parseCandles(rawRows);
  if (toMs !== undefined) {
    parsed = parsed.filter((c) => c.timestamp <= toMs);
  }
  const byTs = new Map<number, (typeof parsed)[number]>();
  for (const c of parsed) byTs.set(c.timestamp, c);
  return Array.from(byTs.values()).sort((a, b) => a.timestamp - b.timestamp);
}

// Groups native-granularity candles (must be ascending) into fixed-size
// buckets and reduces each with plain OHLCV aggregation — the same
// open/high/low/close/volume rule terminal-3 uses when it resamples 1m
// candles into 5m/15m bars (or 1H into 4H).
function aggregateCandles(candles: ReturnType<typeof filterAndDedupe>, bucketMs: number) {
  const buckets = new Map<number, (typeof candles)[number]>();
  for (const c of candles) {
    const bucketTs = Math.floor(c.timestamp / bucketMs) * bucketMs;
    const b = buckets.get(bucketTs);
    if (!b) {
      buckets.set(bucketTs, { timestamp: bucketTs, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume });
    } else {
      b.high = Math.max(b.high, c.high);
      b.low = Math.min(b.low, c.low);
      b.close = c.close; // candles arrive in ascending order, so the last write is the true close
      b.volume += c.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.timestamp - b.timestamp);
}

/** Resample MOEX intraday candles from the first source candle of each exchange day. */
function aggregateSessionCandles(candles: ReturnType<typeof filterAndDedupe>, bucketMs: number) {
  const buckets = new Map<number, (typeof candles)[number]>();
  let day = NaN;
  let anchor = 0;
  for (const c of candles) {
    const nextDay = Math.floor(c.timestamp / 86_400_000);
    if (nextDay !== day) {
      day = nextDay;
      anchor = c.timestamp;
    }
    const bucketTs = anchor + Math.floor((c.timestamp - anchor) / bucketMs) * bucketMs;
    const b = buckets.get(bucketTs);
    if (!b) {
      buckets.set(bucketTs, { ...c, timestamp: bucketTs });
    } else {
      b.high = Math.max(b.high, c.high);
      b.low = Math.min(b.low, c.low);
      b.close = c.close;
      b.volume += c.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.timestamp - b.timestamp);
}

// How many calendar days of native-granularity history to request in order
// to synthesize `limit` bars of a coarser interval. Capped (not simply
// `limit * multiplier` days of history) so a 24h-traded futures contract
// can never fill the ISS pagination cap with only the oldest slice of the
// window and never reach `till`/now — 1440 (a full day of 1-minute bars)
// is the safe density to size the cap against.
function synthDaysNeeded(limit: number, nativeIntervalMinutes: number, bucketMs: number): number {
  const multiplier = bucketMs / (nativeIntervalMinutes * 60_000);
  const rawLimit = Math.min(limit * multiplier, 3000);
  return Math.max(3, Math.ceil((rawLimit * nativeIntervalMinutes) / 1440));
}

interface MoexResult {
  candles: any[];
  resolvedTicker: string;
  /** what the ticker turned out to be (board, group, % unit for bonds) */
  sec?: MoexSecurity;
  /** where the real-time tail came from (undefined: not applicable, e.g. a scroll-back page) */
  tail?: TailResult;
}

async function fetchMoexCandles(ticker: string, interval: string, limit: number, toMs: number | undefined, feed: Feed, realtime: boolean): Promise<MoexResult> {
  const datedNg = /^NG[FGHJKMNQUVXZ]\d{1,2}$/.test(ticker);
  if (datedNg && toMs === undefined) {
    const contract = (await getNgCatalogue()).find((c) => c.secid === ticker);
    // Opening an expired contract starts at its own last session, not an empty window near today.
    if (contract && contract.expiry < continuousDay()) toMs = new Date(contract.expiry + "T23:59:59.999").getTime();
  }
  const synth = MOEX_SYNTHESIZE[interval];
  const fetchInterval = synth ? synth.native : interval;
  const moexInterval = MOEX_INTERVALS[fetchInterval] || 24;

  const from = synth
    ? dateFromDays(synthDaysNeeded(limit, MOEX_INTERVALS[fetchInterval], synth.bucketMs), toMs)
    : getDateFrom(limit, interval, toMs);
  // Live/initial load: omit `till` so today's still-forming candle isn't
  // excluded. Scroll-back load: bound `till` to toMs's calendar day — ISS's
  // `till` is date-granularity only, so this is a broad net; the exact
  // `timestamp <= toMs` cut happens below.
  const till = toMs !== undefined ? toDateStr(toMs) : undefined;

  // A refresh-sized request needs only the newest native rows: (limit + 1) bars of the requested interval, plus one more bucket of
  // slack so the oldest (possibly partial) synthesized bar falls outside the trimmed result.
  // (a scroll-back page ending in the past keeps the regular window: ISS `till` is date-granular, so the newest rows could all be later)
  // The live edge of a refresh-sized request, and of every request in a native intraday interval (1, 10, 60): the newest rows first. ISS returns the oldest
  // rows first from `from`, and the page cap (30 x 500) ran out before it reached «now» for a long window of 1-minute rows (a 3-minute chart = 1800 of them).
  const small = toMs === undefined && (limit <= SMALL_LIMIT || (!synth && (moexInterval === 1 || moexInterval === 10 || moexInterval === 60)));
  const ratio = synth ? synth.bucketMs / (MOEX_INTERVALS[fetchInterval] * 60_000) : 1;
  const needRows = synth ? (limit + 2) * ratio : limit + 2;
  const smallFrom = small ? smallFromDate(needRows, moexInterval, toMs) : from;

  async function issRows(url: string): Promise<any[][]> {
    const ttl = issCacheTtl(till, moexInterval);
    const feedKey = feed.ap ? 1 : 0;
    if (small) {
      const key = `recent|${url}|${moexInterval}|${needRows}|${smallFrom}|${till ?? ""}|${feedKey}`;
      const rows = await issRowsCache.get(key, (r) => (r.length ? ttl : LIVE_TTL_MS), () => fetchIssRecent(url, moexInterval, needRows, smallFrom, till, feed));
      if (rows.length > 0) return rows;
      // nothing in the short window (a long holiday?): the regular wide window
    }
    const key = `page|${url}|${moexInterval}|${from}|${till ?? ""}|${feedKey}`;
    return issRowsCache.get(key, (r) => (r.length ? ttl : LIVE_TTL_MS), () => fetchIssCandlesPage(url, moexInterval, from, till, feed));
  }

  let tail: TailResult | undefined;
  async function finalize(rawRows: any[][], withTail?: MoexSecurity) {
    let candles = filterAndDedupe(rawRows, toMs);
    // Real-time tail: ISS is ~15 minutes behind. Only for the live edge (not for a scroll-back page ending in the past).
    if (withTail && toMs === undefined && candles.length > 0) {
      // a requester without a session (and no GUEST_REALTIME=1) gets the public delayed ISS rows only, no T-Invest tail
      tail = realtime ? labelTail(await applyTinkoffTail(withTail, moexInterval, candles), feed) : { rows: candles, tail: "iss", reason: "guest-delayed" };
      candles = tail.rows;
    }
    if (withTail && moexInterval === 24 && toMs === undefined && candles.length > 1) {
      rememberDailyReference(withTail, candles, wallDay(candles[candles.length - 1].timestamp), { ap: feed.ap, realtime });
    }
    if (synth) candles = interval === "240"
      ? aggregateSessionCandles(candles, synth.bucketMs)
      : aggregateCandles(candles, synth.bucketMs);
    return candles.slice(-limit);
  }

  // 0. Resolve the id: an exact futures contract (MXZ6, IMOEXF), a generic futures ticker (-> front contract) or any other
  // instrument on its primary board (TQBR / TQOB / TQCB / TQTF / TQBD / CETS ...). The fixed board list below is the fallback.
  const sec = await resolveMoex(ticker);
  if (sec) {
    try {
      const rows = await issRows(`${issSecurityPath(sec)}/candles.json`);
      if (rows.length > 0) {
        const candles = await finalize(rows, sec);
        if (candles.length > 0) return { candles, resolvedTicker: sec.secid, sec, tail };
      }
    } catch {
      // fall through to the fixed board list
    }
  }

  // 1. Try all standard boards with the exact ticker
  for (const { engine, market, board } of MOEX_CANDLE_BOARDS) {
    try {
      const url = `https://iss.moex.com/iss/engines/${engine}/markets/${market}/boards/${board}/securities/${ticker}/candles.json`;
      const rows = await issRows(url);
      if (rows.length > 0) {
        const candles = await finalize(rows);
        if (candles.length > 0) return { candles, resolvedTicker: ticker };
      }
    } catch {
      continue;
    }
  }

  // 2. If exact ticker failed, it might be a futures base ticker (BR, GOLD, Si, NG, etc.)
  const activeContract = datedNg ? null : await findActiveContract(ticker);
  if (activeContract) {
    try {
      const url = `https://iss.moex.com/iss/engines/futures/markets/forts/boards/RFUD/securities/${activeContract}/candles.json`;
      const rows = await issRows(url);
      if (rows.length > 0) {
        const candles = await finalize(rows);
        if (candles.length > 0) return { candles, resolvedTicker: activeContract };
      }
    } catch {
      // fall through
    }
  }

  return { candles: [], resolvedTicker: ticker };
}

async function fetchBybitCandles(ticker: string, interval: string, limit: number, toMs?: number) {
  // spot unless the ticker carries a category (BTCUSDT.P linear perpetual, BTC-26DEC25 dated future, ...: see bybit-symbol.ts)
  const bb = parseBybitTicker(ticker);
  try {
    // the interval was checked against the Bybit set in GET (1 3 5 15 30 60 120 240 360 720 D W M): Bybit's own names are the ids
    const bybitInterval = interval;
    const PAGE = 200; // Bybit max per request
    const pages = Math.ceil(Math.min(limit, 1000) / PAGE);
    let allCandles: any[] = [];
    let endTime: number | undefined = toMs;

    for (let i = 0; i < pages; i++) {
      let url = `https://api.bybit.com/v5/market/kline?category=${bb.category}&symbol=${encodeURIComponent(bb.symbol)}&interval=${bybitInterval}&limit=${PAGE}`;
      if (endTime) url += `&end=${endTime}`;
      const list = await bybitPageCache.get(
        url,
        (rows) => (rows.length ? bybitCacheTtl(endTime, bybitInterval) : LIVE_TTL_MS),
        async () => {
          const res = await fetch(url, { cache: "no-store" });
          if (!res.ok) return [];
          const data = await res.json();
          return (data?.result?.list || []) as any[][];
        }
      );
      if (list.length === 0) break;

      const parsed = list.map((c: any[]) => {
        const ts = Number(c[0]);
        return {
          timestamp: ts > 1e12 ? ts : ts * 1000,
          open: parseFloat(c[1]), high: parseFloat(c[2]), low: parseFloat(c[3]),
          close: parseFloat(c[4]), volume: parseFloat(c[5]) || 0,
        };
      });
      // list is newest-first; oldest item is last
      allCandles = [...parsed, ...allCandles];
      // Next page: fetch candles before the oldest one we got
      endTime = Number(list[list.length - 1][0]) - 1;
      if (list.length < PAGE) break; // no more data
    }

    // Sort chronologically (oldest first) and deduplicate
    allCandles.sort((a, b) => a.timestamp - b.timestamp);
    return allCandles;
  } catch {
    return [];
  }
}

export async function GET(request: NextRequest) {
  // MOEX bars are served on the requester's own keys (data/moex-access.ts); the other sources do not look at them
  return withMoexKeys(() => handle(request));
}

// A scroll-back page (`to` in the past) of a free feed is the same for everybody and does not change. The chart now loads the whole older history in the
// background, page after page, so the same pages would otherwise go to the exchange again for every chart that opens: kept in memory (and concurrent
// identical requests share one fetch). The page that ends within the last day or so may still get bars: a short life only.
const PAGE_MEMO = new Map<string, { at: number; ttl: number; v: Promise<unknown> }>();
const PAGE_MEMO_MAX = 800;
function pageMemo<T>(key: string, toMs: number, make: () => Promise<T>, worth: (v: T) => boolean): Promise<T> {
  const now = Date.now();
  const hit = PAGE_MEMO.get(key);
  if (hit && now - hit.at < hit.ttl) {
    PAGE_MEMO.delete(key); // LRU: re-insert at the end
    PAGE_MEMO.set(key, hit);
    return hit.v as Promise<T>;
  }
  const ttl = now - toMs > 36 * 3_600_000 ? 12 * 3_600_000 : 10 * 60_000;
  const p = make();
  PAGE_MEMO.set(key, { at: now, ttl, v: p });
  p.then(
    (v) => {
      if (!worth(v)) PAGE_MEMO.delete(key); // an empty / failed answer is asked for again
    },
    () => PAGE_MEMO.delete(key),
  );
  while (PAGE_MEMO.size > PAGE_MEMO_MAX) {
    const first = PAGE_MEMO.keys().next().value;
    if (first === undefined) break;
    PAGE_MEMO.delete(first);
  }
  return p;
}

async function handle(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const source = searchParams.get("source") || "";
  let ticker = searchParams.get("ticker") || "";
  const interval = searchParams.get("interval") || "D";
  const limit = Math.min(Math.max(parseInt(searchParams.get("limit") || "300") || 300, 1), 5000);
  const toParam = searchParams.get("to");
  const toMs = toParam ? parseInt(toParam) : undefined;

  if (!["moex","bybit","binance","forex","instaforex","yahoo","databento","twelvedata"].includes(source)) {
    return NextResponse.json({error:"unsupported-source"}, {status:400,headers:{"Cache-Control":"no-store"}});
  }
  if (!ticker || !source) {
    return NextResponse.json({ error: "source and ticker required" }, { status: 400 });
  }
  // «Авто (текущий)» of a FORTS family is its continuous front {ASSET}1!, not the dated front month: resolve the generic
  // auto ticker (NG, GOLD, BR …) to the continuous series so every auto instrument — new or already stored — shows the склейка.
  if (source === "moex") {
    const ac = await autoContinuousSymbol(ticker);
    if (ac) ticker = ac;
  }
  // MOEX seconds use persistent trade history (also available directly for scroll-back clients).
  if (isSecondsInterval(interval)) {
    if (source === "moex") {
      const { GET } = await import("../seconds-history/route");
      return GET(request);
    }
    return NextResponse.json({ error: "seconds-unsupported", detail: "no upstream serves second candles" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  // what the source serves itself (timeframes.ts): the chart asks for these and merges the rest on the client. Anything else used to fall back
  // to daily bars silently.
  if (!serverIntervals(source).includes(interval) && !calendarInterval(interval)) {
    return NextResponse.json({ error: "unsupported-interval", interval, supported: serverIntervals(source) }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  let candles: any[] = [];
  let adjustmentBoundary: string | undefined;
  let resolvedTicker = ticker;
  let sec: MoexSecurity | undefined;
  let tail: TailResult | undefined;
  let fx: ForexCandlesResult | undefined;
  /** a feed read with the requester's own provider key: the answer is for him alone */
  let userFeed: { provider: string; error?: TdError | string; errorDetail?: string; live?: string } | undefined;

  // ALGOPACK (online ISS gateway) is for entitled requesters only: admins, or everyone with ALGOPACK_PUBLIC=1. Decided here, on
  // the server. Without the key none of this runs (the session is not even read) and the route behaves exactly as before.
  const apActive = source === "moex" && algopackEnabled();
  const privileged = apActive && (await getAlgopackAccess()).allowed;
  // real-time MOEX data (the T-Invest tail) is for a signed-in session; a guest gets the delayed ISS feed (GUEST_REALTIME=1: everybody)
  const realtime = source === "moex" ? (await getViewer()).realtime : true;
  const feed: Feed = { ap: privileged, apHits: 0, apMiss: 0, apReason: "" };

  // Yearly bars («1Г», "Y") are the monthly bars of the source merged by calendar year, for every source. The monthly request is sized for `limit` years (+1 for the cut one).
  const yearly = interval === "Y";
  const customCalendar = !["D", "W", "M", "Y"].includes(interval) ? calendarInterval(interval) : null;
  const srcInterval = customCalendar ? customCalendar.unit === "Y" ? "M" : customCalendar.unit : yearly ? "M" : interval;
  const factor = customCalendar ? customCalendar.count * (customCalendar.unit === "Y" ? 12 : 1) : 1;
  const srcLimit = customCalendar ? Math.min((limit + 2) * factor, 5000) : yearly ? Math.min(Math.max(limit, 1) * 12 + 12, 1500) : limit;

  if (source === "moex") {
    if (ngContinuousRank(ticker)) {
      try {
        candles = await getNgContinuous({ ticker, interval: srcInterval, limit: srcLimit, to: toMs, adjusted: searchParams.get("backadjust") === "1", onAdjustmentBoundary: expiry => { adjustmentBoundary = expiry; } }, feed, { realtime, onTail: result => { tail = result; } });
        tail = tail ? { ...tail, rows: candles } : { rows: candles, tail: feed.apHits > 0 && feed.apMiss === 0 ? "algopack" : "iss", reason: "continuous-expiry" };
        const current = await resolveMoex(ticker);
        if (current) { resolvedTicker = current.secid; sec = current; }
      } catch (e) {
        console.error("[NG continuous]", e instanceof Error ? e.message : "unavailable");
        return NextResponse.json({ error: "network", candles: [], detail: "Continuous futures data temporarily unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
      }
    } else {
      const result =
        toMs !== undefined && !privileged
          ? await pageMemo(`moex|${ticker}|${srcInterval}|${srcLimit}|${toMs}`, toMs, () => fetchMoexCandles(ticker, srcInterval, srcLimit, toMs, feed, realtime), (r) => r.candles.length > 0)
          : await fetchMoexCandles(ticker, srcInterval, srcLimit, toMs, feed, realtime);
      candles = result.candles;
      resolvedTicker = result.resolvedTicker;
      sec = result.sec;
      tail = result.tail;
    }
  } else if (source === "bybit") {
    candles =
      toMs !== undefined
        ? await pageMemo(`bybit|${ticker}|${srcInterval}|${srcLimit}|${toMs}`, toMs, () => fetchBybitCandles(ticker, srcInterval, srcLimit, toMs), (c) => c.length > 0)
        : await fetchBybitCandles(ticker, srcInterval, srcLimit, toMs);
  } else if (source === "binance") {
    candles =
      toMs !== undefined
        ? await pageMemo(`binance|${ticker}|${srcInterval}|${srcLimit}|${toMs}`, toMs, () => binanceCandles(ticker.toUpperCase(), srcInterval, srcLimit, toMs), (c) => c.length > 0)
        : await binanceCandles(ticker.toUpperCase(), srcInterval, srcLimit, toMs);
  } else if (source === "yahoo") {
    if (instaInstrument(ticker)?.group === "stock") {
      const data = await getInstaCandles(ticker, srcInterval, Math.min(Math.max(srcLimit, 1), 5000), toMs);
      fx = { ...data, provider: "instaforex" };
      candles = data.candles;
    } else {
    // Yahoo chart (US stocks/futures, LSE, HKEX, Xetra, Tokyo; ~15 min delayed, no key). 4h is resampled from 60m,
    // anchored to the first bar of each exchange day like the MOEX 4h; the upstream cache lives in data/yahoo.ts.
    const yi = srcInterval === "240" ? "60" : srcInterval;
    const yl = srcInterval === "240" ? Math.min(srcLimit * 4 + 4, 5000) : srcLimit;
    const y = await yahooCandles(ticker, yi, yl, toMs);
    candles = srcInterval === "240" ? aggregateSessionCandles(y.candles, 4 * 3_600_000).slice(-Math.max(srcLimit, 1)) : y.candles;
    resolvedTicker = y.symbol || ticker;
    }
  } else if (source === "databento") {
    // the user's own Databento key; without one the chart is not served (the client shows the connect window instead)
    const uk = await getUserKey("databento");
    if (!uk) return NextResponse.json({ error: "no-key", provider: "databento" }, { status: 401, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
    const db = await dbCandles(uk.userId, uk.key, ticker, srcInterval, Math.min(Math.max(srcLimit, 1), 5000), toMs);
    candles = db.candles;
    userFeed = { provider: "databento", ...(db.live ? { live: db.live } : {}), ...(db.error ? { error: db.error, errorDetail: db.detail } : {}) };
  } else if (source === "twelvedata") {
    // the user's own Twelve Data key; without one the chart is not served (the client shows the connect window instead)
    const uk = await getUserKey("twelvedata");
    if (!uk) return NextResponse.json({ error: "no-key", provider: "twelvedata" }, { status: 401, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
    const td = await tdCandles(uk.userId, uk.key, ticker, srcInterval, Math.min(Math.max(srcLimit, 1), 5000), toMs);
    candles = td.candles;
    userFeed = { provider: "twelvedata", ...(td.error ? { error: td.error, errorDetail: td.detail } : {}) };
  } else if (source === "instaforex") {
    const data = await getInstaCandles(ticker, srcInterval, Math.min(Math.max(srcLimit, 1), 5000), toMs);
    fx = { ...data, provider: "instaforex" };
    candles = data.candles;
  } else if (source === "forex") {
    // spot FX through the provider layer (InstaForex): UTC epoch bars, continuous 24x5, tick volume or none
    fx = await getForexCandles(ticker, srcInterval, undefined, toMs, Math.min(Math.max(srcLimit, 1), 5000));
    candles = fx.candles;
  }

  candles = cleanRows(candles, source === "moex" && !!ngContinuousRank(ticker) && searchParams.get("backadjust") === "1");
  if (customCalendar) {
    const off = source === "moex" ? -new Date().getTimezoneOffset() * 60_000 : 0;
    candles = aggregateCalendarSpan(candles, interval, off, candles.length >= srcLimit)
      .filter(c => toMs === undefined || c.timestamp <= toMs).slice(-limit);
  }
  if (yearly) {
    // MOEX monthly bars are Moscow wall clocks parsed in the server's zone (its offset is the wall clock shift); the others are real UTC
    const off = source === "moex" ? -new Date().getTimezoneOffset() * 60_000 : 0;
    candles = aggregateYearly(candles, off, candles.length >= srcLimit)
      .filter((c) => toMs === undefined || c.timestamp <= toMs)
      .slice(-Math.max(limit, 1));
  }

  if (adjustmentBoundary) candles = candles.filter(c => wallDay(c.timestamp) > adjustmentBoundary!);

  // Return object with metadata + candles
  // No cache for realtime (limit<=5), short cache for full loads
  const headers: Record<string, string> = userFeed
    ? // data read with the requester's own provider key: never in a shared cache
      { ...PRIVATE_HEADERS }
    : privileged
    ?// online data of a personal subscription: for this requester only, never in a shared cache (and the public answer below
      // never serves a privileged one: `Vary: Cookie`)
      { ...PRIVATE_HEADERS }
    : limit <= 5
      ? { "Cache-Control": "no-cache, no-store, must-revalidate" }
      : fx
        ? // FX bars move every second: a shared cache may hold them briefly; an empty answer is not cached at all
          { "Cache-Control": candles.length === 0 ? "no-store" : /^[DWMY]$/.test(interval) ? "public, s-maxage=60, stale-while-revalidate=30" : "public, s-maxage=10, stale-while-revalidate=10" }
      : tail?.tail === "tinkoff"
        ? // a real-time tail must not be served from a shared cache for a minute; and never to a guest (licensing): only with
          // GUEST_REALTIME=1 (everybody is entitled, the old behaviour) may it sit in a shared cache for a moment
          guestRealtimeFlag()
          ? { "Cache-Control": "public, s-maxage=2, stale-while-revalidate=3" }
          : { "Cache-Control": "private, no-store" }
        : // the newest bar of an intraday answer moves every few seconds: a minute-old copy of M1 next to a fresher M15 is the «different prices on
          // different timeframes» (the chart's live quote only fixes the last price); day / week / month bars may be held a minute
          { "Cache-Control": toMs !== undefined || /^[DWMY]$/.test(interval) ? "public, s-maxage=60, stale-while-revalidate=30" : "public, s-maxage=10, stale-while-revalidate=10" };
  // the answer of a MOEX request differs by who asks (real-time tail / online gateway / delayed): a shared cache must key it by the session cookie
  if (source === "moex") headers["Vary"] = "Cookie";
  // diagnostics: which feed provided the last minutes of a MOEX chart
  if (fx) {
    headers["X-Forex-Provider"] = fx.provider;
    if (fx.reason) headers["X-Forex-Reason"] = fx.reason.replace(/[^ -~]/g, "?").slice(0, 200);
  }
  if (tail) {
    headers["X-Candle-Tail"] = tail.tail;
    headers["X-Candle-Tail-Reason"] = tail.reason.replace(/[^\x20-\x7e]/g, "?").slice(0, 200);
  }

  return NextResponse.json(
    {
      ticker: resolvedTicker,
      source,
      // MOEX candle times are Moscow wall-clock strings parsed in the server's zone; the chart
      // needs that zone's offset (minutes east of UTC) to show them as the exchange's time.
      serverTzOffsetMin: -new Date().getTimezoneOffset(),
      // instrument facts for the legend / price axis (bonds quote in % of par)
      ...(sec ? { group: sec.group, board: sec.board, unit: sec.unit, auto: sec.auto } : {}),
      // where the live edge of a MOEX chart came from: "algopack" (online gateway), "tinkoff" (T-Invest) or "iss" (delayed ISS only)
      ...(tail ? { tail: tail.tail, tailReason: tail.reason } : {}),
      ...(adjustmentBoundary ? { adjustmentBoundary } : {}),
      // the newest bars are the 15-minute delayed ISS ones (nothing real-time was added): the chart shows a small "delayed" badge
      ...(tail ? { delayed: tail.tail === "iss" && !/no-new-data/.test(tail.reason) } : {}),
      // spot FX: who served the bars, whether the volume is a tick count ("tick") or absent ("none"), and a proxy instrument (metals)
      ...(fx ? { provider: fx.provider, volumeKind: fx.volume, ...(fx.proxy ? { proxy: fx.proxy } : {}) } : {}),
      // data through the user's own provider key: who served it and, when empty, why ("key" | "limit" | "plan" | "symbol" | "network")
      ...(userFeed ? { provider: userFeed.provider, ...(userFeed.live ? { live: userFeed.live } : {}), ...(userFeed.error ? { error: userFeed.error, errorDetail: userFeed.errorDetail } : {}) } : {}),
      candles,
    },
    { headers }
  );
}
