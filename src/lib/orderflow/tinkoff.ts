import { MinuteBook } from "./book";
import { ruCaFetch } from "../algopack-tls";
import { keyId, tinkoffToken } from "../data/moex-keys";
import { coversRange } from "./coverage";

/* Real-time MOEX trades from the Tinkoff Invest API (MarketDataService/GetLastTrades: the last hour, with the trade direction).
   The free MOEX ISS trade list is ~15 minutes late, so this fills the newest minutes. Needs TINKOFF_TOKEN (the same token
   /api/quote uses); without it nothing here runs. Quantities are in lots and are converted to shares / contracts. */

const BASE = "https://invest-public-api.tinkoff.ru/rest/tinkoff.public.invest.api.contract.v1";
const HOUR = 3_600_000;
const IDLE_MS = 10 * 60_000;

export function tinkoffEnabled(): boolean {
  return tinkoffToken().length > 0;
}

async function call(token: string, endpoint: string, body: object): Promise<any | null> {
  try {
    const res = await ruCaFetch(`${BASE}.${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const quotation = (q?: { units?: string; nano?: number }) => (q ? parseInt(q.units || "0", 10) + (q.nano || 0) / 1e9 : 0);

export class TinkoffFeed {
  book = new MinuteBook();
  /** First minute (UTC ms) the feed covers completely. */
  from = 0;
  ok = false;
  lastUse = Date.now();
  ready: Promise<void>;
  private lot = 1;
  private seen = new Map<string, { t: number; count: number }>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private stopped = false;
  private initializing = true;
  private lastSuccess = 0;
  private ranges: [number, number][] = [];
  /** the token this feed was opened with (the requester's own, or the server's for an admin): the feed keeps polling on it */
  private token = tinkoffToken();

  constructor(
    private secid: string,
    private classCode: string,
    startFrom: number,
  ) {
    this.from = Math.ceil(Math.max(startFrom, Date.now() - HOUR + 60_000) / 60_000) * 60_000;
    this.ready = this.init();
  }

  private async init() {
    const info = await call(this.token, "InstrumentsService/GetInstrumentBy", { idType: "INSTRUMENT_ID_TYPE_TICKER", classCode: this.classCode, id: this.secid });
    if (this.stopped) return;
    const lot = Number(info?.instrument?.lot);
    if (lot > 0) this.lot = lot;
    await this.poll(this.from);
    this.initializing = false;
    if (!this.stopped) this.startTimer();
  }

  private startTimer() {
    if (this.timer || this.stopped) return;
    this.timer = setInterval(() => void this.tick(), 3000);
    (this.timer as any).unref?.();
  }

  /** Restart an idle feed without discarding collected trades or creating duplicate pollers. */
  touch() {
    this.lastUse = Date.now();
    if (!this.timer && !this.initializing && !this.stopped) {
      this.startTimer();
      this.ready = this.tick();
    }
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  get live(): boolean {
    return !this.stopped && !!this.timer && this.lastSuccess > 0 && Date.now() - this.lastSuccess < 30_000;
  }

  coverage(): [number, number][] { return this.ranges.map(r => [r[0], r[1]]); }

  coveredMinute(minute: number): boolean {
    return coversRange(this.ranges, minute * 60_000, Math.min((minute + 1) * 60_000, this.lastSuccess));
  }

  private async tick() {
    if (this.stopped) return;
    if (Date.now() - this.lastUse > IDLE_MS) {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      return;
    }
    await this.poll(this.lastSuccess > 0 ? this.lastSuccess - 3000 : this.from);
  }

  private async poll(fromMs: number) {
    if (this.stopped || this.busy) return;
    this.busy = true;
    try {
      const now = Date.now();
      const from = Math.max(fromMs, now - HOUR + 5000);
      const data = await call(this.token, "MarketDataService/GetLastTrades", {
        instrumentId: `${this.secid}_${this.classCode}`,
        from: new Date(from).toISOString(),
        to: new Date(now).toISOString(),
        tradeSource: "TRADE_SOURCE_EXCHANGE",
      });
      const trades: any[] | undefined = data?.trades;
      if (this.stopped || !Array.isArray(trades)) return;
      this.ok = true;
      // Preserve multiplicity of identical executions; an overlap response must not count them twice.
      const batch = new Map<string, number>();
      for (const t of trades) {
        const ts = Date.parse(t.time);
        const price = quotation(t.price);
        const qty = parseInt(String(t.quantity ?? "0"), 10) * this.lot;
        if (!(ts >= from && ts <= now) || !(price > 0) || !(qty > 0)) continue;
        if (t.direction !== "TRADE_DIRECTION_BUY" && t.direction !== "TRADE_DIRECTION_SELL") continue;
        const key = `${ts}|${price}|${qty}|${t.direction}`;
        const count = (batch.get(key) ?? 0) + 1;
        batch.set(key, count);
        if (count <= (this.seen.get(key)?.count ?? 0)) continue;
        this.book.add(Math.floor(ts / 60_000), price, t.direction === "TRADE_DIRECTION_BUY", qty);
      }
      for (const [key, count] of batch) this.seen.set(key, { t: Number(key.split("|", 1)[0]), count: Math.max(count, this.seen.get(key)?.count ?? 0) });
      for (const [key, trade] of this.seen) if (trade.t < now - 3000) this.seen.delete(key);
      this.lastSuccess = now;
      const fullFrom = Math.ceil(from / 60_000) * 60_000;
      const last = this.ranges[this.ranges.length - 1];
      if (last && from <= last[1]) last[1] = now;
      else if (now > fullFrom) this.ranges.push([fullFrom, now]);
      // Gaps older than the one-hour recovery window are never advertised as covered.
      const retain = Math.floor(now / 60_000) - 3 * 1440;
      this.ranges = this.ranges.filter(r => r[1] >= retain * 60_000);
      this.book.dropBefore(retain);
      this.book.freezeBefore(this.book.maxMinute - 1);
    } finally {
      this.busy = false;
    }
  }
}

const G = globalThis as unknown as { __fomoTinkoff?: Map<string, TinkoffFeed> };
const feeds: Map<string, TinkoffFeed> = (G.__fomoTinkoff ??= new Map());

export function getTinkoffFeed(secid: string, classCode: string, startFrom: number): TinkoffFeed | null {
  if (!tinkoffEnabled()) return null;
  // one feed per instrument AND token: trades read on one person's token are not handed to another person
  const key = `${keyId(tinkoffToken())}:${classCode}:${secid}`;
  let f = feeds.get(key);
  if (!f) {
    if (feeds.size >= 40) {
      let oldest: string | undefined;
      for (const [key, feed] of feeds) if (!oldest || feed.lastUse < feeds.get(oldest)!.lastUse) oldest = key;
      if (oldest) { feeds.get(oldest)!.stop(); feeds.delete(oldest); }
    }
    f = new TinkoffFeed(secid, classCode, startFrom);
    feeds.set(key, f);
  }
  f.touch();
  return f;
}
