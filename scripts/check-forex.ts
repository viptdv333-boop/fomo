/* Live diagnostics for the current public FX feed. Run: npx tsx scripts/check-forex.ts */
import { readFileSync } from "node:fs";
import { FOREX_PROVIDERS, forexDenied, getForexCandles, getForexQuote, type ForexProvider } from "../src/lib/forex";
import { fxMarketOpen, parseFxSymbol } from "../src/lib/forex-meta";

const args = process.argv.slice(2);
const arg = (name: string, def = "") => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};

/* Optional forex cache settings only. */
const envFile = arg("env");
if (envFile) {
  try {
    for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*(FOREX_[A-Z_]+)\s*=\s*(.*?)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {
    console.log(`cannot read ${envFile}`);
  }
}

let fails = 0;
let warns = 0;
let passes = 0;
function line(kind: "PASS" | "FAIL" | "WARN" | "INFO", name: string, note = "") {
  if (kind === "FAIL") fails++;
  else if (kind === "WARN") warns++;
  else if (kind === "PASS") passes++;
  console.log(`${kind.padEnd(4)}  ${name.padEnd(34)} ${note}`);
}
const ms = (v: number) => `${v} ms`;
const ageText = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000);
  return m < 120 ? `${m} min` : m < 2880 ? `${(m / 60).toFixed(1)} h` : `${(m / 1440).toFixed(1)} d`;
};
const open = fxMarketOpen(new Date());
const tlsHint = (e: unknown) => {
  const msg = String((e as { cause?: { code?: string }; message?: string })?.cause?.code ?? (e as Error)?.message ?? e);
  return /CERT|TLS|SSL|issuer|self.signed/i.test(msg) ? `${msg}  (TLS: run with NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt)` : msg;
};

async function probeProvider(p: ForexProvider, symbol: string) {
  const tag = `${p.name} ${symbol}`;
  /* quote */
  if (p.quote) {
    const t0 = Date.now();
    try {
      const r = await p.quote(symbol);
      if (r.ok) {
        const age = Date.now() - Date.parse(r.data.time);
        // a quote older than 30 min while the market is open is stale; closed market: expected
        const stale = open && age > 30 * 60_000;
        line(stale ? "WARN" : "PASS", `${tag} quote`, `price=${r.data.price} chg=${r.data.changePercent}% age=${ageText(Date.parse(r.data.time))} ${ms(Date.now() - t0)}${r.proxy ? `  PROXY: ${r.proxy}` : ""}${stale ? "  STALE while the market is open" : ""}`);
      } else line(r.reason === "error" ? "FAIL" : "WARN", `${tag} quote`, `${r.reason}${r.status ? ` (HTTP ${r.status})` : ""}${r.wide ? " [whole endpoint]" : ""} ${ms(Date.now() - t0)}`);
    } catch (e) {
      line("FAIL", `${tag} quote`, tlsHint(e));
    }
  }
  /* candles: one intraday and one daily probe */
  if (p.candles) {
    for (const [iv, label, limit] of [["60", "1h", 200], ["5", "5m", 300], ["D", "daily", 300]] as const) {
      const t0 = Date.now();
      try {
        const r = await p.candles(symbol, iv, undefined, undefined, limit);
        if (r.ok && r.data.candles.length) {
          const c = r.data.candles;
          const last = c[c.length - 1];
          const age = Date.now() - last.timestamp;
          const intraday = iv !== "D";
          const stale = open && ((intraday && age > 3 * 3_600_000) || (!intraday && age > 4 * 86_400_000));
          const vol = r.data.volume === "tick" ? `tick volume (last ${last.volume})` : "no volume";
          line(stale ? "WARN" : "PASS", `${tag} ${label}`, `${c.length} bars, newest ${new Date(last.timestamp).toISOString().slice(0, 16)}Z (${ageText(last.timestamp)} ago), ${vol} ${ms(Date.now() - t0)}${r.proxy ? `  PROXY: ${r.proxy}` : ""}${stale ? "  STALE while the market is open" : ""}`);

        } else if (r.ok) line("WARN", `${tag} ${label}`, `empty answer ${ms(Date.now() - t0)}`);
        else line(r.reason === "error" ? "FAIL" : "WARN", `${tag} ${label}`, `${r.reason}${r.status ? ` (HTTP ${r.status})` : ""}${r.wide ? " [whole endpoint: not in the plan / switched off]" : ""} ${ms(Date.now() - t0)}`);
      } catch (e) {
        line("FAIL", `${tag} ${label}`, tlsHint(e));
      }
    }
  }
}

async function main() {
  const pairs = arg("pairs", "EURUSD,USDJPY,XAUUSD,USDRUB").split(",").map((s) => s.trim().toUpperCase()).filter((s) => parseFxSymbol(s));
  console.log(`FOREX provider check  ${new Date().toISOString()}  market ${open ? "OPEN (Sun 21:00 - Fri 21:00 UTC)" : "CLOSED (weekend): stale data is expected"}`);
  console.log("Active public feed: InstaForex");

  for (const sym of pairs) {
    for (const p of [FOREX_PROVIDERS.instaforex]) await probeProvider(p, sym);
    console.log("");
  }

  if (!args.includes("--quiet-layer")) {
    console.log("-- the layer the terminal uses (provider order above, denied-memory, caching) --");
    for (const sym of pairs) {
      const q = await getForexQuote(sym);
      line(q ? "PASS" : "FAIL", `layer quote ${sym}`, q ? `${q.provider} price=${q.quote.price}${q.proxy ? `  PROXY: ${q.proxy}` : ""}` : "no provider answered");
      for (const iv of ["1", "15", "60", "240", "D", "W"]) {
        const r = await getForexCandles(sym, iv, undefined, undefined, 300);
        const last = r.candles[r.candles.length - 1];
        line(r.candles.length ? "PASS" : "FAIL", `layer ${sym} ${iv}`, r.candles.length ? `${r.provider} ${r.candles.length} bars, newest ${ageText(last.timestamp)} ago, volume ${r.volume}` : `none (${r.reason})`);
      }
      // scroll-back page: bars before the oldest we have
      const first = (await getForexCandles(sym, "60", undefined, undefined, 300)).candles[0];
      if (first) {
        const back = await getForexCandles(sym, "60", undefined, first.timestamp - 1, 300);
        line(back.candles.length && back.candles[back.candles.length - 1].timestamp < first.timestamp ? "PASS" : "WARN", `layer ${sym} 1h scroll-back`, `${back.provider} ${back.candles.length} older bars`);
      }
    }
    const den = forexDenied();
    line("INFO", "switched off right now", Object.keys(den).length ? Object.entries(den).map(([k, s]) => `${k} (${s}s)`).join(", ") : "nothing");
  }

  console.log(`\n${passes} PASS, ${warns} WARN, ${fails} FAIL`);
  process.exit(fails ? 1 : 0);
}
main();
