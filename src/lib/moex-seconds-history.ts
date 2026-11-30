/** Historical seconds come from REAL trades, never interpolated minute candles.
 * ISS's current/previous-session tape uses RECNO (FORTS) / TRADENO (shares), not
 * start offsets. The older history route is checked for a working cursor: some
 * ISS deployments silently repeat their first 5000 rows. Such a tape is rejected. */
import { ruCaFetch } from "./algopack-tls";
import { secondsArchive, exchangeDay, dayStart } from "./seconds-archive";
import { type SecWire } from "./moex-seconds";
import type { MoexSecurity } from "./moex-resolve";
import { algopackArchiveKey, getAlgopackRecorder } from "./algopack-recorder";

type Block = { columns: string[]; data: unknown[][] };
export type TapeFetch = (url: string) => Promise<{ trades: Block }>;
export const archiveKey = (s: Pick<MoexSecurity, "secid" | "classCode">, secret?: string) => secret ? algopackArchiveKey(s, secret) : `moex_${s.secid}_${s.classCode}`;

/** Keep exchange int64 identities exact; Number-rounded FORTS IDs can collapse distinct trades. */
export function parseTapeJson(text: string): { trades: Block } {
  return JSON.parse(text.replace(/([[:,]\s*)(-?\d{16,})(?=\s*[,}\]])/g, '$1"$2"'));
}

interface Tick { t: number; p: number; v: number; id: string }
function tapeRows(block: Block, sec: MoexSecurity): { ticks: Tick[]; cursor: string; field: string; fingerprint: string; count: number } {
  if (!Array.isArray(block?.columns) || !Array.isArray(block.data)) throw new Error("Missing ISS trade tape");
  const col = new Map(block.columns.map((k, i) => [k.toUpperCase(), i]));
  const field = col.has("RECNO") ? "recno" : "tradeno";
  for (const k of ["SECID", "TRADEDATE", "TRADETIME", "PRICE", "QUANTITY", field.toUpperCase()]) if (!col.has(k)) throw new Error("Invalid ISS trade schema");
  const at = (r: unknown[], k: string) => r[col.get(k)!];
  const ticks: Tick[] = [];
  let cursor = "0";
  for (const r of block.data) {
    const id = String(at(r, field.toUpperCase()));
    if (!/^\d+$/.test(id)) throw new Error("Invalid ISS trade cursor");
    if (BigInt(id) > BigInt(cursor)) cursor = id;
    if (String(at(r, "SECID")).toUpperCase() !== sec.secid.toUpperCase()) continue;
    const board = at(r, col.has("BOARDID") ? "BOARDID" : "BOARDNAME");
    if (board && String(board).toUpperCase() !== sec.board.toUpperCase()) continue;
    if (Number(at(r, "OFFMARKETDEAL") ?? 0)) continue;
    const t = Date.parse(`${at(r, "TRADEDATE")}T${at(r, "TRADETIME")}+03:00`);
    const p = Number(at(r, "PRICE")), v = Number(at(r, "QUANTITY"));
    if (!Number.isFinite(t) || !(p > 0) || !(v > 0)) throw new Error("Invalid ISS historical trade");
    ticks.push({ t, p, v, id });
  }
  return { ticks, cursor, field, count: block.data.length, fingerprint: JSON.stringify(block.data) };
}

/** At most 86400 OHLC rows per exchange day, regardless of trade count. */
export async function readTape(sec: MoexSecurity, day: string, fetchTape: TapeFetch, session: 0 | 1 | null, now = Date.now()): Promise<{ bars: SecWire[]; from: number; to: number }> {
  const first = dayStart(day), end = Math.min(first + 86400000, Math.floor((now - 16 * 60000) / 1000) * 1000);
  const rows = new Map<number, { w: SecWire; open: number; close: number }>();
  let cursor = "0", field = sec.engine === "futures" ? "recno" : "tradeno", previous = "";
  // A day's tape is a finite cursor walk. Repeated pages / exhausted safeguards are ERRORS, never end-of-history.
  for (let page = 0; ; page++) {
    if (page >= 10000) throw new Error("ISS trade tape did not finish");
    const params = new URLSearchParams({ "iss.meta": "off", "iss.only": "trades", limit: "5000" });
    let path: string;
    if (session === null) {
      path = `/history/engines/${sec.engine}/markets/${sec.market}/trades.json`;
      params.set("date", day); params.set("start", String(page * 5000));
    } else {
      path = `/engines/${sec.engine}/markets/${sec.market}/boards/${sec.board}/securities/${sec.secid}/trades.json`;
      params.set(field, cursor); params.set("next_trade", "1");
      if (session === 1) params.set("previous_session", "1");
    }
    const parsed = tapeRows((await fetchTape(`https://iss.moex.com/iss${path}?${params}`)).trades, sec);
    if (parsed.ticks.some((t) => exchangeDay(t.t) !== day)) throw new Error("ISS ignored the requested trade date");
    if (!parsed.count) break;
    if (parsed.fingerprint === previous || BigInt(parsed.cursor) <= BigInt(cursor)) throw new Error("ISS historical pagination unavailable");
    const previousCursor = cursor;
    previous = parsed.fingerprint; cursor = parsed.cursor; field = parsed.field;
    for (const tr of parsed.ticks) {
      if (session !== null && BigInt(tr.id) <= BigInt(previousCursor)) continue;
      if (tr.t < first || tr.t >= end) continue;
      const t = Math.floor(tr.t / 1000) * 1000;
      const old = rows.get(t);
      if (!old) rows.set(t, { w: [t, tr.p, tr.p, tr.p, tr.p, tr.v], open: tr.t, close: tr.t });
      else {
        if (tr.t < old.open) { old.w[1] = tr.p; old.open = tr.t; }
        if (tr.t >= old.close) { old.w[4] = tr.p; old.close = tr.t; }
        old.w[2] = Math.max(old.w[2], tr.p); old.w[3] = Math.min(old.w[3], tr.p); old.w[5] += tr.v;
      }
    }
    // The documented 5000-row page can end short; an empty tape means no trades, not synthetic flat bars.
    if (parsed.count < 5000) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  return { bars: [...rows.values()].map((r) => r.w).sort((a, b) => a[0] - b[0]), from: first, to: end };
}

const g = globalThis as unknown as { __secondsBackfills?: Map<string, { task: Promise<void>; error?: string; at: number }> };
const jobs = (g.__secondsBackfills ??= new Map());

/** A bounded shared job per contract/day. Caller can poll without holding an HTTP request for minutes. */
export async function ensureSecondsDay(sec: MoexSecurity, day: string, until = Infinity, secret?: string): Promise<"ready" | "loading" | "unavailable"> {
  const key = archiveKey(sec, secret), begin = dayStart(day);
  const end = Math.min(begin + 86400000, until, Math.floor((Date.now() - (secret ? 15000 : 16 * 60000)) / 1000) * 1000);
  if (end <= begin) return "ready";
  if (await secondsArchive.covers(key, begin, end)) return "ready";
  const jobKey = `${key}|${day}`, hit = jobs.get(jobKey);
  if (hit && Date.now() - hit.at < (hit.error ? 60000 : 15 * 60000)) {
    if (hit.error) return "unavailable";
    return await Promise.race([hit.task.then(() => hit.error ? "unavailable" as const : "ready" as const), new Promise<"loading">((r) => setTimeout(() => r("loading"), 200))]);
  }
  if ([...jobs.values()].filter((j) => !j.error && j.at > Date.now() - 15 * 60000).length >= 2) return "loading";
  const today = exchangeDay(Date.now());
  const job = { task: Promise.resolve(), at: Date.now(), error: undefined as string | undefined };
  jobs.set(jobKey, job);
  job.task = (async () => {
    if (secret) {
      await getAlgopackRecorder(sec, secret, day).sync();
      if (!(await secondsArchive.covers(key, begin, end))) throw new Error("Archived session is not complete for this range");
      return;
    }
    const fetchTape: TapeFetch = async (url) => {
      const r = await ruCaFetch(url, { cache: "no-store", signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`ISS history HTTP ${r.status}`);
      return parseTapeJson(await r.text());
    };
    const data = await readTape(sec, day, fetchTape, day === today ? 0 : null);
    await secondsArchive.put(key, data.bars, data.from, data.to);
  })().catch((e: unknown) => { job.error = e instanceof Error ? e.message : "ISS history unavailable"; });
  // Only bounded job metadata is retained; completed jobs do not occupy a worker slot.
  void job.task.then(() => { job.at = 0; if (job.error) job.at = Date.now(); });
  for (const [k, j] of jobs) if (k !== jobKey && j.at < Date.now() - 15 * 60000) jobs.delete(k);
  return await Promise.race([job.task.then(() => job.error ? "unavailable" as const : "ready" as const), new Promise<"loading">((r) => setTimeout(() => r("loading"), 200))]);
}
