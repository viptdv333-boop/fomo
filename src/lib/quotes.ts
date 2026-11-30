import { prisma } from "@/lib/prisma";
import { frontSecid } from "./moex-contracts";
import { issQuote, resolveMoex, type MoexSecurity } from "./moex-resolve";
import { parseBybitTicker, type BybitCategory } from "./bybit-symbol";
import { getForexQuotes } from "@/lib/forex";
import { binanceAllTickers } from "@/lib/binance";
import { tinkoffToken, algopackKey, keyId } from "@/lib/data/moex-keys";
import { cachedDailyReference, loadDailyReference, quoteDay, withDailyChange, type DailyReference } from "./moex-daily-reference";
import { ruCaFetch } from "@/lib/algopack-tls";
import { continuousSymbol } from "./continuous-futures";
import { yahooCandles } from "./data/yahoo";
import { getInstaQuote } from "./instaforex";
import { instaInstrument } from "./instaforex-meta";

/**
 * Batch quotes for the terminal watchlist.
 *
 * One Tinkoff GetLastPrices call covers every MOEX instrument, one Bybit tickers call covers every
 * crypto pair, and results are cached for a couple of seconds so any number of clients polling the
 * same list costs the upstream APIs the same handful of requests.
 * (Instrument resolution mirrors /api/quote, which stays untouched.)
 */

export interface BatchQuote {
  resolvedTicker?: string;
  previousClose?: number;
  previousCloseDay?: string;
  changeDay?: string;
  changeBasis?: "previous-daily-close" | "unavailable";
  price: number;
  change: number;
  changePercent: number;
  volume: number;
  time: string;
  open?: number;
  high?: number;
  low?: number;
  /** the feed is delayed (public MOEX ISS for guests, yahoo): the row shows a clock marker */
  delayed?: boolean;
  tradeTime?: string;
  lagSec?: number;
}

import type { QuoteRequest } from "./quote-requests";
export type { QuoteRequest } from "./quote-requests";

const TINKOFF_URL = "https://invest-public-api.tinkoff.ru/rest/tinkoff.public.invest.api.contract.v1";

const QUOTE_TTL_MS = 2000;

const FUTURES_PREFIX: Record<string, string> = {
  BR: "BR", GOLD: "GD", SILV: "SV", PLT: "PT", PLD: "PD", NG: "NG", WHEAT: "W4", COCOA: "CC", SUGAR: "SA",
  CU: "CE", Si: "Si", Eu: "Eu", CR: "CR", NASD: "NA", SPYF: "SF", MIX: "MX", RTS: "RI", BTCF: "BT",
};

/* ── shared helpers ── */

function parseQuotation(q?: { units?: string; nano?: number }): number {
  if (!q) return 0;
  return parseInt(q.units || "0") + (q.nano || 0) / 1_000_000_000;
}

async function tinkoff(endpoint: string, body: object): Promise<any> {
  try {
    const res = await ruCaFetch(`${TINKOFF_URL}.${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tinkoffToken()}` },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/* ── which MOEX tickers are shares (TQBR) rather than futures (SPBFUT) ── */

let shareTickers: Set<string> | null = null;
let shareTickersAt = 0;

async function getShareTickers(): Promise<Set<string>> {
  if (shareTickers && Date.now() - shareTickersAt < 10 * 60_000) return shareTickers;
  try {
    const rows = await prisma.instrument.findMany({
      where: { dataSource: "moex", instrumentType: "stock", dataTicker: { not: null } },
      select: { dataTicker: true },
    });
    shareTickers = new Set(rows.map((r) => r.dataTicker!));
    shareTickersAt = Date.now();
  } catch {
    shareTickers = shareTickers ?? new Set();
  }
  return shareTickers;
}

/* ── active futures contract (front month) ── */

let futuresList: { at: number; rows: [string, string][] } | null = null;
const contractCache = new Map<string, { contract: string; at: number }>();

async function loadFuturesList(): Promise<[string, string][]> {
  if (futuresList && Date.now() - futuresList.at < 3600_000) return futuresList.rows;
  try {
    const res = await fetch(
      "https://iss.moex.com/iss/engines/futures/markets/forts/boards/RFUD/securities.json?iss.meta=off&iss.only=securities&securities.columns=SECID,SHORTNAME,LASTTRADEDATE",
      { cache: "no-store" }
    );
    if (!res.ok) return futuresList?.rows ?? [];
    const data = await res.json();
    const rows: [string, string][] = (data.securities?.data ?? []).map((r: any[]) => [r[0], r[2]]);
    futuresList = { at: Date.now(), rows };
    return rows;
  } catch {
    return futuresList?.rows ?? [];
  }
}

async function findActiveContract(base: string): Promise<string | null> {
  const front = await frontSecid(base);
  if (front) return front;
  const prefix = FUTURES_PREFIX[base];
  if (!prefix) return null;
  const cached = contractCache.get(base);
  if (cached && Date.now() - cached.at < 3600_000) return cached.contract;
  const rows = await loadFuturesList();
  const today = new Date().toISOString().slice(0, 10);
  const candidates = rows
    .filter(([id, last]) => id.startsWith(prefix) && id !== base && last && last >= today)
    .sort((a, b) => a[1].localeCompare(b[1]));
  const contract = candidates[0]?.[0] ?? null;
  if (contract) contractCache.set(base, { contract, at: Date.now() });
  return contract;
}

/* ── Tinkoff instrument uid (resolved once per ticker+class) ── */

const uidCache = new Map<string, string>();

async function resolveUid(ticker: string, classCode: string): Promise<string | null> {
  const key = `${ticker}_${classCode}`;
  const hit = uidCache.get(key);
  if (hit) return hit;
  const data = await tinkoff("InstrumentsService/GetInstrumentBy", {
    idType: "INSTRUMENT_ID_TYPE_TICKER",
    classCode,
    id: ticker,
  });
  const uid: string | undefined = data?.instrument?.uid;
  if (uid) uidCache.set(key, uid);
  return uid ?? null;
}

async function fetchMoex(tickers: string[], realtime = true, ap = false): Promise<Map<string, BatchQuote>> {
  const out = new Map<string, BatchQuote>();
  const shares = realtime ? await getShareTickers() : new Set<string>();

  // ticker -> uid
  const uidByTicker = new Map<string, string>();
  const secByTicker = new Map<string, MoexSecurity>();
  await Promise.all(
    tickers.map(async (ticker) => {
      let resolved = ticker;
      let classCode = "SPBFUT";
      if (shares.has(ticker)) {
        classCode = "TQBR";
        const sec = await resolveMoex(ticker);
        if (sec) secByTicker.set(ticker, sec);
      }
      else {
        if (continuousSymbol(ticker)) {
          const contract = await frontSecid(ticker);
          if (!contract) return;
          resolved = contract;
          const contractSecurity = await resolveMoex(contract);
          if (contractSecurity) {
            secByTicker.set(ticker, contractSecurity);
            classCode = contractSecurity.classCode;
          }
          if (!realtime) {
            return;
          }
        } else {
          // any MOEX id: exact futures contract / perpetual as is, generic futures ticker -> front contract, everything else
          // (shares of any board, bonds, funds, currency) on its primary board from ISS
          const sec = await resolveMoex(ticker);
          if (sec) {
            secByTicker.set(ticker, sec);
            resolved = sec.secid;
            classCode = sec.classCode;
          } else if (!realtime) {
            return; // delayed feed: only what ISS knows
          } else if (FUTURES_PREFIX[ticker]) {
            const contract = await findActiveContract(ticker);
            if (!contract) return;
            resolved = contract;
          }
        }
      }
      if (!realtime) return; // no T-Invest lookup for a guest: the ISS fallback below answers
      const uid = await resolveUid(resolved, classCode);
      if (uid) uidByTicker.set(ticker, uid);
    })
  );
  if (uidByTicker.size > 0) await fillFromTinkoff(out, uidByTicker);

  // Instruments Tinkoff did not answer for (no token, an id it does not list): ISS marketdata, 15 minutes delayed
  const missing = [...secByTicker.entries()].filter(([t]) => !out.has(t));
  for (let i = 0; i < missing.length; i += 6) {
    await Promise.all(
      missing.slice(i, i + 6).map(async ([ticker, sec]) => {
        const q = await issQuote(sec);
        if (q) out.set(ticker, { ...q, delayed: true });
      })
    );
  }
  // Deliver prices immediately. Cold daily history is metadata, not a gate
  // for current prices; until it arrives the UI already renders change as —.
  const entries = [...out.entries()];
  const scope = quoteScope(realtime, ap);
  for (const [ticker, q] of entries) {
    const sec = secByTicker.get(ticker);
    const ref = sec ? cachedDailyReference(sec, quoteDay(q.tradeTime ?? q.time), { ap, realtime }) : null;
    out.set(ticker, normalizeMoexQuote(q, ticker, sec, ref));
  }
  let next = 0;
  void Promise.all(Array.from({ length: Math.min(6, entries.length) }, async () => {
    while (next < entries.length) {
      const [ticker, q] = entries[next++];
      const sec = secByTicker.get(ticker) ?? await resolveMoex(ticker);
      const day = quoteDay(q.tradeTime ?? q.time);
      const ref = sec ? await loadDailyReference(sec, day, { ap, realtime }) : null;
      if (!ref) continue;
      const key = `${scope}:moex:${ticker}`, current = cache.get(key);
      // History may finish after another price request. Enrich that current
      // price, and only on the same exchange day; never restore an older tick.
      if (current?.q && quoteDay(current.q.tradeTime ?? current.q.time) === day) {
        cache.set(key, { ...current, q: normalizeMoexQuote(current.q, ticker, sec, ref) });
      }
    }
  })).catch(() => {});
  return out;
}

function quoteScope(realtime: boolean, ap: boolean): string {
  return `${realtime ? keyId(tinkoffToken()) : "delayed"}:${ap ? keyId(algopackKey()) : "public"}`;
}

function normalizeMoexQuote(q: BatchQuote, ticker: string, sec: MoexSecurity | null | undefined, ref: DailyReference | null): BatchQuote {
  const normalized: BatchQuote = { ...withDailyChange(q, ref), resolvedTicker: sec?.secid ?? ticker, changeBasis: ref ? "previous-daily-close" : "unavailable" };
  if (!ref) { normalized.change = 0; normalized.changePercent = 0; }
  if (ref?.current) {
    normalized.open = ref.current.open;
    normalized.high = Math.max(ref.current.high, q.price);
    normalized.low = Math.min(ref.current.low, q.price);
    normalized.volume = ref.current.volume;
  }
  return normalized;
}

async function fillFromTinkoff(out: Map<string, BatchQuote>, uidByTicker: Map<string, string>): Promise<void> {

  const uids = [...new Set(uidByTicker.values())];
  const prices = await tinkoff("MarketDataService/GetLastPrices", { instrumentId: uids, lastPriceType: "LAST_PRICE_EXCHANGE" });
  const priceByUid = new Map<string, { price: number; time: string }>();
  for (const lp of prices?.lastPrices ?? []) {
    const p = parseQuotation(lp.price);
    if (lp.instrumentUid && p > 0) priceByUid.set(lp.instrumentUid, { price: p, time: lp.time || new Date().toISOString() });
  }

  for (const [ticker, uid] of uidByTicker) {
    const lp = priceByUid.get(uid);
    if (!lp) continue;
    // Filled from the canonical daily candle below, never a broker auction close.
    out.set(ticker, {
      price: lp.price,
      change: 0,
      changePercent: 0,
      volume: 0,
      time: lp.time,
    });
  }
}

/* ── Bybit: one tickers request per category covers every pair ── */

const bybitAll: Partial<Record<BybitCategory, { at: number; map: Map<string, BatchQuote> }>> = {};
const bybitInflight: Partial<Record<BybitCategory, Promise<Map<string, BatchQuote>>>> = {};

async function loadBybit(category: BybitCategory = "spot"): Promise<Map<string, BatchQuote>> {
  const cached = bybitAll[category];
  if (cached && Date.now() - cached.at < QUOTE_TTL_MS) return cached.map;
  const running = bybitInflight[category];
  if (running) return running;
  const p = (async () => {
    try {
      const res = await fetch(`https://api.bybit.com/v5/market/tickers?category=${category}`, { cache: "no-store" });
      if (!res.ok) return bybitAll[category]?.map ?? new Map();
      const data = await res.json();
      const map = new Map<string, BatchQuote>();
      const time = new Date().toISOString();
      for (const it of data?.result?.list ?? []) {
        const price = parseFloat(it.lastPrice || "0");
        if (!(price > 0)) continue;
        const prev = parseFloat(it.prevPrice24h || "0");
        const change = prev > 0 ? price - prev : 0;
        map.set(it.symbol, {
          price,
          change,
          changePercent: prev > 0 ? (change / prev) * 100 : 0,
          volume: parseFloat(it.volume24h || "0"),
          time,
          open: prev > 0 ? prev : undefined,
          high: parseFloat(it.highPrice24h || "0") || undefined,
          low: parseFloat(it.lowPrice24h || "0") || undefined,
        });
      }
      bybitAll[category] = { at: Date.now(), map };
      return map;
    } catch {
      return bybitAll[category]?.map ?? new Map();
    } finally {
      delete bybitInflight[category];
    }
  })();
  bybitInflight[category] = p;
  return p;
}

/* ── public entry ── */

const cache = new Map<string, { at: number; q: BatchQuote | null }>();

/** Yahoo quotes use the same candle source as their charts. */
async function fetchYahooOne(ticker: string): Promise<BatchQuote | null> {
  const { candles } = await yahooCandles(ticker, "D", 2);
  const last = candles[candles.length - 1];
  if (!last || !(last.close > 0)) return null;
  const previous = candles[candles.length - 2]?.close ?? 0;
  const change = previous > 0 ? last.close - previous : 0;
  return {
    price: last.close,
    change,
    changePercent: previous > 0 ? (change / previous) * 100 : 0,
    volume: last.volume,
    time: new Date(last.timestamp).toISOString(),
    open: last.open,
    high: last.high,
    low: last.low,
  };
}
const moexInflight = new Map<string, Promise<BatchQuote | null>>();

/**
 * `opts.realtime === false` (a guest): MOEX quotes come from the delayed ISS marketdata only, never from T-Invest, and are
 * cached apart from the real-time ones so a delayed answer is never served as real time or the other way round.
 */
export async function getBatchQuotes(items: QuoteRequest[], opts: { realtime?: boolean; algopack?: boolean } = {}): Promise<Record<string, BatchQuote>> {
  const realtime = opts.realtime !== false;
  const ap = opts.algopack === true;
  const scope = quoteScope(realtime, ap);
  const moexKey = (ticker: string) => `${scope}:moex:${ticker}`;
  const out: Record<string, BatchQuote> = {};
  const now = Date.now();
  // Continuous futures (NASD1!) and Twelve Data symbols have no direct quote feed: resolve them to a
  // fetchable quote (front contract / yahoo) and remap the answer back to the requested key.
  const TD_TO_YAHOO: Record<string, string> = { SPX: "^GSPC", NDX: "^NDX", IXIC: "^IXIC", DJI: "^DJI", RUT: "^RUT", VIX: "^VIX", GDAXI: "^GDAXI", FTSE: "^FTSE", HSI: "^HSI", N225: "^N225", STOXX50E: "^STOXX50E", KS11: "^KS11", TWII: "^TWII", AXJO: "^AXJO", BSESN: "^BSESN" };
  const req: QuoteRequest[] = [];
  const back = new Map<string, Set<string>>();
  for (const it of items) {
    let src: QuoteRequest["source"] = it.source;
    let tick = it.ticker;
    if (it.source === "moex" && /[12]!$/.test(it.ticker)) {
      const front = await frontSecid(it.ticker).catch(() => null);
      if (front) tick = front;
    } else if (it.source === "twelvedata") {
      src = "yahoo";
      tick = TD_TO_YAHOO[it.ticker] ?? it.ticker;
    }
    if (src === "yahoo" && instaInstrument(tick)?.group === "stock") src = "instaforex";
    const fetchKey=`${src}:${tick}`;
    if (!back.has(fetchKey)) { req.push({source:src,ticker:tick}); back.set(fetchKey,new Set()); }
    back.get(fetchKey)!.add(`${it.source}:${it.ticker}`);
  }
  const staleMoex: string[] = [];
  const staleYahoo: string[] = [];
  const fxTickers: string[] = [];
  const instaTickers: string[] = [];
  let needBybit = false;
  let needBinance = false;

  for (const it of req) {
    const key = `${it.source}:${it.ticker}`;
    if (it.source === "instaforex") { instaTickers.push(it.ticker); continue; }
    if (it.source === "forex") {
      fxTickers.push(it.ticker); // cached inside the forex layer (about 8 s, shared in-flight requests)
      continue;
    }
    const hit = cache.get(it.source === "moex" ? moexKey(it.ticker) : key);
    if (hit && now - hit.at < QUOTE_TTL_MS) {
      if (hit.q) out[key] = hit.q;
      continue;
    }
    if (it.source === "moex") staleMoex.push(it.ticker);
    else if (it.source === "yahoo") staleYahoo.push(it.ticker);
    else if (it.source === "binance") needBinance = true;
    else needBybit = true;
  }

  const jobs: Promise<void>[] = [];
  if (instaTickers.length) {
    jobs.push((async () => {
      const list = [...new Set(instaTickers)]; let next = 0;
      await Promise.all(Array.from({ length: Math.min(4, list.length) }, async () => {
        while (next < list.length) { const ticker = list[next++]; const quote = await getInstaQuote(ticker); if (quote) out[`instaforex:${ticker}`] = quote; }
      }));
    })());
  }

  if (staleMoex.length) {
    const list = [...new Set(staleMoex)].sort();
    // Share work per instrument and credential scope even for overlapping
    // lists (A,B and B,C). Keep one batched broker call for the new subset.
    const missing = list.filter(ticker => !moexInflight.has(moexKey(ticker)));
    if (missing.length) {
      const batch = fetchMoex(missing, realtime, ap).catch(() => new Map<string, BatchQuote>());
      for (const ticker of missing) {
        const key = moexKey(ticker);
        const pending = batch.then(map => map.get(ticker) ?? null).finally(() => {
          if (moexInflight.get(key) === pending) moexInflight.delete(key);
        });
        moexInflight.set(key, pending);
      }
    }
    const requests = list.map(ticker => ({ ticker, pending: moexInflight.get(moexKey(ticker))! }));
    jobs.push(
      (async () => {
        await Promise.all(requests.map(async ({ ticker, pending }) => {
          const q = await pending;
          const at = Date.now();
          // A failed fetch keeps serving the previous value for a while instead of blanking the row.
          const prev = cache.get(moexKey(ticker))?.q ?? null;
          const keep = q ?? (prev && at - (cache.get(moexKey(ticker))?.at ?? 0) < 60_000 ? prev : null);
          cache.set(moexKey(ticker), { at, q: keep });
          if (keep) out[`moex:${ticker}`] = keep;
        }));
      })()
    );
  }

  if (staleYahoo.length) {
    jobs.push(
      (async () => {
        const list = [...new Set(staleYahoo)].slice(0, 30);
        const res = await Promise.all(list.map((t) => fetchYahooOne(t).catch(() => null)));
        const at = Date.now();
        list.forEach((t, i) => {
          const key = `yahoo:${t}`;
          const prev = cache.get(key);
          const keep = res[i] ?? (prev?.q && at - prev.at < 5 * 60_000 ? prev.q : null);
          cache.set(key, { at, q: keep });
          if (keep) out[key] = keep;
        });
      })()
    );
  }

  if (fxTickers.length) {
    jobs.push(
      (async () => {
        const res = await getForexQuotes(fxTickers);
        for (const t of fxTickers) {
          const r = res[t.toUpperCase()];
          if (r) out[`forex:${t}`] = { ...r.quote };
        }
      })()
    );
  }

  if (needBybit) {
    jobs.push(
      (async () => {
        // BTCUSDT is spot, BTCUSDT.P / BTC-26DEC25 linear, BTCUSD.I inverse: one tickers request per category in use
        const cats = [...new Set(req.filter((i) => i.source === "bybit").map((i) => parseBybitTicker(i.ticker).category))];
        const maps = new Map<BybitCategory, Map<string, BatchQuote>>();
        await Promise.all(cats.map(async (c) => maps.set(c, await loadBybit(c))));
        const at = Date.now();
        for (const it of req) {
          if (it.source !== "bybit") continue;
          const key = `bybit:${it.ticker}`;
          const hit = cache.get(key);
          if (hit && at - hit.at < QUOTE_TTL_MS) continue; // already answered from cache above
          const bb = parseBybitTicker(it.ticker);
          const q = maps.get(bb.category)?.get(bb.symbol) ?? null;
          cache.set(key, { at, q });
          if (q) out[key] = q;
        }
      })()
    );
  }

  if (needBinance) {
    jobs.push(
      (async () => {
        // one 24 h ticker request covers every pair
        const all = await binanceAllTickers();
        const at = Date.now();
        const time = new Date(at).toISOString();
        for (const it of req) {
          if (it.source !== "binance") continue;
          const key = `binance:${it.ticker}`;
          const hit = cache.get(key);
          if (hit && at - hit.at < QUOTE_TTL_MS) continue;
          const t = all.get(it.ticker.toUpperCase());
          const q: BatchQuote | null = t ? { price: t.price, change: t.change, changePercent: t.changePercent, volume: t.volume, time, open: t.open, high: t.high, low: t.low } : null;
          cache.set(key, { at, q });
          if (q) out[key] = q;
        }
      })()
    );
  }

  await Promise.all(jobs);
  const final: Record<string, BatchQuote> = {};
  for (const [fetchKey, originalKeys] of back) if (out[fetchKey]) for (const original of originalKeys) final[original] = out[fetchKey];
  return final;
}
