/** Quote identities shared by the list and its API. Futures such as NG=F are valid. */
export type QuoteSource = "moex" | "bybit" | "binance" | "forex" | "instaforex" | "yahoo" | "twelvedata";
export interface QuoteRequest { source: QuoteSource; ticker: string }
const SOURCES = new Set<QuoteSource>(["moex","bybit","binance","forex","instaforex","yahoo","twelvedata"]);
export const QUOTE_BATCH_SIZE = 80;
export const LIST_QUOTE_POLL_MS = 2000;
const TICKER = /^(?:\^[A-Za-z0-9_.=-]{1,23}|[A-Za-z0-9_.=-]{1,24}|[A-Za-z][A-Za-z0-9]{0,19}[12]!)$/;

export function parseQuoteRequests(raw: string, max = QUOTE_BATCH_SIZE): QuoteRequest[] {
  const out: QuoteRequest[] = [], seen = new Set<string>();
  for (const part of raw.split(",")) {
    const [source,ticker,extra] = part.trim().split(":");
    if (extra !== undefined || !SOURCES.has(source as QuoteSource) || !ticker || !TICKER.test(ticker)) continue;
    const key=`${source}:${ticker}`;
    if(seen.has(key)) continue;
    seen.add(key);out.push({source:source as QuoteSource,ticker});
    if(out.length>=max) break;
  }
  return out;
}

/** Independent requests keep a slow provider from holding back the rest of a list. */
export function quoteRequestBatches(raw: string): string[] {
  const groups=new Map<QuoteSource,string[]>();
  for(const item of parseQuoteRequests(raw,1000)) {
    const rows=groups.get(item.source) ?? [];
    rows.push(`${item.source}:${item.ticker}`);groups.set(item.source,rows);
  }
  return [...groups.values()].flatMap(rows=> {
    const chunks:string[]=[];
    for(let i=0;i<rows.length;i+=QUOTE_BATCH_SIZE) chunks.push(rows.slice(i,i+QUOTE_BATCH_SIZE).join(","));
    return chunks;
  });
}
