/* Terminal instrument list (hardcoded, not from DB) and helpers shared by the terminal page and the chart shell. */

import type { MarketGroup } from "./market-types";
import { FX_PAIRS, fxDigits, fxIcon, fxSlash } from "./forex-meta";
import { instaInstrument } from "./instaforex-meta";

export type ChartSource = "moex" | "bybit" | "binance" | "forex" | "instaforex" | "databento" | "twelvedata" | "yahoo" | "none";

export interface TerminalInstrument {
  ticker: string;
  name: string;
  source: ChartSource;
  dataTicker: string;
  /** Icon path (kept under its historical field name). Empty for ad-hoc symbols. */
  emoji: string;
  /** Market group of a symbol found through the exchange search (absent for the curated list) */
  group?: MarketGroup;
  /** Price unit when it is not money: bonds quote in % of par */
  unit?: "%";
}

export interface TerminalCategory {
  name: string;
  emoji: string;
  color: string;
  instruments: TerminalInstrument[];
}

export const CATEGORY_ICONS: Record<string, string> = {
  "Акции ММВБ": "/icons/categories/stocks-ru.svg",
  "Сырьё": "/icons/categories/commodities.svg",
  "Металлы": "/icons/categories/metals.svg",
  "Валюта": "/icons/categories/currencies.svg",
  "Индексы": "/icons/categories/indices.svg",
  "Криптовалюты": "/icons/categories/crypto.svg",
  "Форекс": "/icons/categories/forex.svg",
};

/** Category -> news feed category understood by /api/news (see RuNews). */
export const CATEGORY_NEWS: Record<string, string> = {
  "Акции ММВБ": "stocks_ru",
  "Сырьё": "commodities",
  "Металлы": "commodities",
  "Валюта": "general",
  "Индексы": "general",
  "Криптовалюты": "crypto",
  "Форекс": "general",
};

// Crypto pairs have no translation key and keep their own name.
export function instName(inst: TerminalInstrument, t: (key: string) => string): string {
  const key = `instname.${inst.dataTicker}`;
  const v = t(key);
  const name = v === key ? inst.name : v;
  // Some exchange metadata contains a full explanatory sentence rather than a
  // short name. Compact chart labels use its ticker; raw metadata stays intact.
  if (name.length > 64 && [inst.ticker, inst.dataTicker].some(code =>
    [" – ", " — ", " - "].some(separator => name.toUpperCase().startsWith(code.toUpperCase() + separator)))) return inst.ticker;
  // Existing synced watchlists may still hold the former continuous-series caption.
  return inst.source === "moex" && /[12]!$/.test(inst.dataTicker) ? name.split(/\s*·\s*(?:склейка|continuous)\s*\d*/i)[0] : name;
}

export const TERMINAL_DATA: TerminalCategory[] = [
  {
    name: "Акции ММВБ", emoji: "", color: "#3b82f6",
    instruments: [
      { ticker: "SBER", name: "Сбербанк", source: "moex", dataTicker: "SBER", emoji: "/icons/instruments/sberbank.svg" },
      { ticker: "GAZP", name: "Газпром", source: "moex", dataTicker: "GAZP", emoji: "/icons/instruments/gazprom.svg" },
      { ticker: "LKOH", name: "ЛУКОЙЛ", source: "moex", dataTicker: "LKOH", emoji: "/icons/instruments/lukoil.svg" },
      { ticker: "YDEX", name: "Яндекс", source: "moex", dataTicker: "YDEX", emoji: "/icons/instruments/yandex.svg" },
      { ticker: "ROSN", name: "Роснефть", source: "moex", dataTicker: "ROSN", emoji: "/icons/instruments/rosneft.svg" },
      { ticker: "GMKN", name: "Норникель", source: "moex", dataTicker: "GMKN", emoji: "/icons/instruments/norilsk-nickel.svg" },
      { ticker: "NVTK", name: "Новатэк", source: "moex", dataTicker: "NVTK", emoji: "/icons/instruments/novatek.svg" },
      { ticker: "VTBR", name: "ВТБ", source: "moex", dataTicker: "VTBR", emoji: "/icons/instruments/vtb.svg" },
      { ticker: "TCSG", name: "Тинькофф", source: "moex", dataTicker: "TCSG", emoji: "/icons/instruments/tinkoff.svg" },
      { ticker: "MGNT", name: "Магнит", source: "moex", dataTicker: "MGNT", emoji: "/icons/instruments/magnit.svg" },
    ],
  },
  {
    name: "Сырьё", emoji: "", color: "#f59e0b",
    instruments: [
      { ticker: "BR", name: "Нефть Brent", source: "moex", dataTicker: "BR", emoji: "/icons/instruments/oil.svg" },
      { ticker: "NG", name: "Газ", source: "moex", dataTicker: "NG", emoji: "/icons/instruments/gas.svg" },
      { ticker: "NG1!", name: "Газ", source: "moex", dataTicker: "NG1!", emoji: "/icons/instruments/gas.svg", group: "future" },
      { ticker: "NG2!", name: "Газ", source: "moex", dataTicker: "NG2!", emoji: "/icons/instruments/gas.svg", group: "future" },
      { ticker: "COCOA", name: "Какао", source: "moex", dataTicker: "COCOA", emoji: "/icons/instruments/cocoa.svg" },
      { ticker: "KC", name: "Кофе", source: "moex", dataTicker: "KC", emoji: "/icons/instruments/coffee.svg" },
      { ticker: "SUGAR", name: "Сахар", source: "moex", dataTicker: "SUGAR", emoji: "/icons/instruments/sugar.svg" },
      { ticker: "WHEAT", name: "Пшеница", source: "moex", dataTicker: "WHEAT", emoji: "/icons/instruments/wheat.svg" },
    ],
  },
  {
    name: "Металлы", emoji: "", color: "#eab308",
    instruments: [
      { ticker: "GOLD", name: "Золото", source: "moex", dataTicker: "GOLD", emoji: "/icons/instruments/gold.svg" },
      { ticker: "SILV", name: "Серебро", source: "moex", dataTicker: "SILV", emoji: "/icons/instruments/silver.svg" },
      { ticker: "PLT", name: "Платина", source: "moex", dataTicker: "PLT", emoji: "/icons/instruments/platinum.svg" },
      { ticker: "PLD", name: "Палладий", source: "moex", dataTicker: "PLD", emoji: "/icons/instruments/palladium.svg" },
      { ticker: "CU", name: "Медь", source: "moex", dataTicker: "CU", emoji: "/icons/instruments/copper.svg" },
    ],
  },
  {
    name: "Валюта", emoji: "", color: "#10b981",
    instruments: [
      { ticker: "Si", name: "Доллар/Рубль", source: "moex", dataTicker: "Si", emoji: "/icons/instruments/usd-rub.svg" },
      { ticker: "CR", name: "Юань/Рубль", source: "moex", dataTicker: "CR", emoji: "/icons/instruments/cny-rub.svg" },
    ],
  },
  {
    name: "Индексы", emoji: "", color: "#8b5cf6",
    instruments: [
      { ticker: "MIX", name: "Фьючерс ММВБ", source: "moex", dataTicker: "MIX", emoji: "/icons/instruments/moex-index.svg" },
      { ticker: "RTS", name: "Фьючерс РТС", source: "moex", dataTicker: "RTS", emoji: "/icons/instruments/rts-index.svg" },
      { ticker: "SPYF", name: "Фьючерс S&P 500", source: "moex", dataTicker: "SPYF", emoji: "/icons/instruments/sp500.svg" },
      { ticker: "NASD", name: "Фьючерс NASDAQ", source: "moex", dataTicker: "NASD", emoji: "/icons/instruments/nasdaq100.svg" },
    ],
  },
  {
    name: "Криптовалюты", emoji: "", color: "#f97316",
    instruments: [
      { ticker: "BTCUSDT", name: "Bitcoin", source: "bybit", dataTicker: "BTCUSDT", emoji: "/icons/instruments/bitcoin.svg" },
      { ticker: "ETHUSDT", name: "Ethereum", source: "bybit", dataTicker: "ETHUSDT", emoji: "/icons/instruments/ethereum.svg" },
      { ticker: "SOLUSDT", name: "Solana", source: "bybit", dataTicker: "SOLUSDT", emoji: "/icons/instruments/solana.svg" },
      { ticker: "XRPUSDT", name: "XRP", source: "bybit", dataTicker: "XRPUSDT", emoji: "/icons/instruments/xrp.svg" },
      { ticker: "BNBUSDT", name: "BNB", source: "bybit", dataTicker: "BNBUSDT", emoji: "/icons/instruments/bnb.svg" },
      { ticker: "DOGEUSDT", name: "Dogecoin", source: "bybit", dataTicker: "DOGEUSDT", emoji: "/icons/instruments/dogecoin.svg" },
      { ticker: "ADAUSDT", name: "Cardano", source: "bybit", dataTicker: "ADAUSDT", emoji: "/icons/instruments/cardano.svg" },
      { ticker: "AVAXUSDT", name: "Avalanche", source: "bybit", dataTicker: "AVAXUSDT", emoji: "/icons/instruments/avalanche.svg" },
      { ticker: "TONUSDT", name: "Toncoin", source: "bybit", dataTicker: "TONUSDT", emoji: "/icons/instruments/toncoin.svg" },
      { ticker: "SUIUSDT", name: "Sui", source: "bybit", dataTicker: "SUIUSDT", emoji: "/icons/instruments/sui-crypto.svg" },
    ],
  },
  {
    // international currency pairs and metals vs USD (data: src/lib/forex.ts; names: instname.<PAIR> / fxName)
    name: "Форекс", emoji: "", color: "#06b6d4",
    instruments: FX_PAIRS.map((p) => ({ ticker: p.symbol, name: fxSlash(p), source: "forex" as const, dataTicker: p.symbol, emoji: fxIcon(p.symbol), group: "forex" as const })),
  },
];

export const ALL_INSTRUMENTS: TerminalInstrument[] = TERMINAL_DATA.flatMap((c) => c.instruments);

/** Instruments met at runtime (found through the exchange search, a contract picked in the toolbar, a saved watchlist row, a URL). */
const RUNTIME = new Map<string, TerminalInstrument>();

/** Remembers an instrument that is not in the curated list, so findInstrument() returns its proper ticker, name and icon. */
export function rememberInstrument(inst: TerminalInstrument): void {
  if (!inst.dataTicker) return;
  if (RUNTIME.size > 2000) RUNTIME.clear();
  RUNTIME.set(`${inst.source}:${inst.dataTicker.toLowerCase()}`, inst);
}

export function findInstrument(source: string, ticker: string): TerminalInstrument | undefined {
  const row = source === "instaforex" ? instaInstrument(ticker) : undefined;
  if (row) return {ticker:row.id,dataTicker:row.id,name:row.name,source:"instaforex",group:row.group,emoji:""};
  return (
    ALL_INSTRUMENTS.find((i) => i.source === source && i.dataTicker.toLowerCase() === ticker.toLowerCase()) ??
    RUNTIME.get(`${source}:${ticker.toLowerCase()}`)
  );
}

export function categoryOf(inst: { source: string; dataTicker: string }): TerminalCategory | undefined {
  return TERMINAL_DATA.find((c) => c.instruments.some((i) => i.source === inst.source && i.dataTicker === inst.dataTicker));
}

/** An instrument that is not in the curated list (opened from a link or typed into the search). */
export function adHocInstrument(source: ChartSource, ticker: string): TerminalInstrument {
  return { ticker, name: ticker, source, dataTicker: ticker, emoji: "" };
}

export function exchangeLabel(source: string): string {
  return source === "moex" ? "MOEX" : source === "bybit" ? "Bybit" : source === "binance" ? "Binance" : "";
}

/** A catalogue's venue may be a feed vendor rather than an exchange. Public UI shows exchanges only. */
export function visibleExchangeName(value?: string | null): string {
  const label = value?.trim() ?? "";
  return /^(instaforex|yahoofinance|yahoo|databento|twelvedata|tinvest|tinkoff|algopack|iss|tradingview|finnhub|forexfactory|fmp|eodhd|alphavantage|polygon|massive)$/i.test(label.replace(/[\s_-]/g, "")) ? "" : label;
}

/** ISO country code → its flag emoji (regional indicators). "" for a non-2-letter code. */
export function flagOf(iso: string): string {
  if (!/^[A-Za-z]{2}$/.test(iso)) return "";
  return String.fromCodePoint(...[...iso.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/** Yahoo ticker suffix → listing country (the watchlist stores only the id, not the exchange). */
const Y_SUFFIX: Record<string, string> = {
  T: "JP", HK: "HK", DE: "DE", F: "DE", MU: "DE", BE: "DE", DU: "DE", HM: "DE", SG: "DE", L: "GB",
  SS: "CN", SZ: "CN", KS: "KR", KQ: "KR", TW: "TW", TWO: "TW", AX: "AU", NZ: "NZ", TO: "CA", V: "CA",
  PA: "FR", AS: "NL", BR: "BE", LS: "PT", MI: "IT", MC: "ES", ST: "SE", HE: "FI", CO: "DK", OL: "NO", BO: "IN", NS: "IN",
};
const Y_INDEX: Record<string, string> = {
  "^GSPC": "US", "^DJI": "US", "^IXIC": "US", "^RUT": "US", "^VIX": "US", "^TNX": "US", "^TYX": "US",
  "^N225": "JP", "^GDAXI": "DE", "^FTSE": "GB", "^STOXX50E": "DE", "^HSI": "HK", "^KS11": "KR", "^TWII": "TW", "^AXJO": "AU", "^BSESN": "IN", "000001.SS": "CN",
};
function yahooCountry(id: string): string {
  if (Y_INDEX[id]) return Y_INDEX[id];
  if (id.endsWith("=F")) return "US";
  if (id.startsWith("^")) return "US";
  const dot = id.lastIndexOf(".");
  if (dot > 0) return Y_SUFFIX[id.slice(dot + 1)] || "";
  return "US";
}

/** The badge beside a watchlist ticker: the flag of the exchange's country (SVG image, renders on every OS),
 *  or (crypto / forex) the exchange name. `iso` is the lowercase country code for /flags/{iso}.svg. */
export function venueBadge(inst: { source: string; dataTicker: string; group?: string }): { iso?: string; text?: string } {
  const s = inst.source;
  if (s === "bybit" || s === "binance" || inst.group === "crypto") return { text: exchangeLabel(s) || "Crypto" };
  if (s === "forex") return {};
  if (s === "instaforex") return instaInstrument(inst.dataTicker)?.group === "stock" ? {iso:"us"} : {};
  if (s === "moex") return { iso: "ru" };
  if (s === "yahoo") return { iso: (yahooCountry(inst.dataTicker) || "US").toLowerCase() };
  if (s === "databento" || s === "twelvedata") return { iso: "us" };
  return {};
}

/** Decimals a price of this instrument is shown with when they are fixed by the market (forex pips); undefined = by magnitude. */
export function priceDigits(inst: { source: string; dataTicker: string }): number | undefined {
  if (inst.source === "instaforex") return instaInstrument(inst.dataTicker)?.digits;
  return inst.source === "forex" ? fxDigits(inst.dataTicker) : undefined;
}

/* ── price formatting shared by the watchlist and the info card ── */

const LOCALES: Record<string, string> = { ru: "ru-RU", en: "en-US", cn: "zh-CN" };
const nfCache = new Map<string, Intl.NumberFormat>();

/** `digits`: fixed decimals (forex pip precision, see fxDigits); without it the count follows the magnitude of the price. */
export function fmtPrice(p: number, locale: string, fixedDigits?: number): string {
  if (!isFinite(p)) return "-";
  const abs = Math.abs(p);
  const digits = fixedDigits ?? (abs >= 10 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 5 : 7);
  const loc = LOCALES[locale] ?? "ru-RU";
  const key = `${loc}|${digits}`;
  let nf = nfCache.get(key);
  if (!nf) {
    nf = new Intl.NumberFormat(loc, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    nfCache.set(key, nf);
  }
  return nf.format(p);
}

export function fmtSigned(v: number, digits: number, locale: string): string {
  const loc = LOCALES[locale] ?? "ru-RU";
  const s = new Intl.NumberFormat(loc, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Math.abs(v));
  return `${v > 0 ? "+" : v < 0 ? "-" : ""}${s}`;
}

export function fmtCompact(v: number, locale: string): string {
  const loc = LOCALES[locale] ?? "ru-RU";
  const abs = Math.abs(v);
  const f = (n: number, d: number) => new Intl.NumberFormat(loc, { maximumFractionDigits: d }).format(n);
  if (abs >= 1e9) return `${f(v / 1e9, 2)}B`;
  if (abs >= 1e6) return `${f(v / 1e6, 2)}M`;
  if (abs >= 1e3) return `${f(v / 1e3, 1)}K`;
  return f(v, 2);
}
