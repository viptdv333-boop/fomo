import { NextRequest, NextResponse } from "next/server";
import { getViewer, getAlgopackAccess, PRIVATE_HEADERS, ipOf, overLimit } from "@/lib/algopack-access";
import { withMoexKeys } from "@/lib/data/moex-access";
import { tinkoffToken, algopackKey } from "@/lib/data/moex-keys";
import { resolveMoex } from "@/lib/moex-resolve";
import { MOEX_STREAM_TICKER, moexSecondsOn, MSK_MS } from "@/lib/moex-seconds";
import { secondsIntervalMs, SECOND_INTERVALS } from "@/lib/chart/timeframes";
import { secondsArchive, exchangeDay, dayStart } from "@/lib/seconds-archive";
import { archiveKey, ensureSecondsDay } from "@/lib/moex-seconds-history";
import { chainSegments, continuousSymbol, nextDay } from "@/lib/continuous-futures";
import { getCatalogue, getDelta } from "@/lib/moex-continuous";
import type { Candle } from "@/lib/chart/types";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) { return withMoexKeys(() => handle(req)); }
async function handle(req: NextRequest) {
  const headers = PRIVATE_HEADERS;
  if (!moexSecondsOn() || !(await getViewer()).signedIn) return NextResponse.json({ error: "forbidden" }, { status: 403, headers });
  const secret = (await getAlgopackAccess()).allowed ? algopackKey() : undefined;
  if (!secret && !tinkoffToken()) return NextResponse.json({ error: "forbidden" }, { status: 403, headers });
  if (overLimit(`seconds-history:${ipOf(req)}`, 120, 60000)) return NextResponse.json({ error: "limit" }, { status: 429, headers });
  const p = req.nextUrl.searchParams, ticker = p.get("ticker") || "", iv = p.get("interval") || "";
  const to = p.has("to") ? Number(p.get("to")) : Date.now() + MSK_MS;
  const limit = p.has("limit") ? Number(p.get("limit")) : 600;
  if (!MOEX_STREAM_TICKER.test(ticker) || !SECOND_INTERVALS.includes(iv) || !Number.isFinite(to) || !Number.isInteger(limit) || limit < 1 || limit > 5000) return NextResponse.json({ error: "invalid-request" }, { status: 400, headers });
  try {
    const sec = await resolveMoex(ticker);
    if (!sec || sec.group === "index") return NextResponse.json({ error: "unsupported" }, { status: 400, headers });
    const sym = continuousSymbol(ticker);
    const segments = sym ? chainSegments(await getCatalogue(sym.asset), sym.rank, exchangeDay(Date.now())) : null;
    const adjusted = p.get("backadjust") === "1";
    const shifts = new Map<number, number>();
    let day = exchangeDay(to - MSK_MS);
    const candles: Candle[] = [];
    let state = "ready", exhausted = false;
    // Bounded request work; the cursor continues across weekends and exchange holidays.
    for (let days = 0; days < 7 && candles.length < limit; days++, day = nextDay(day, -1)) {
      const segment = segments?.find((s) => s.from <= day && s.till >= day);
      if (segments && !segment) {
        if (!segments.length || day < segments[0].from) { exhausted = true; break; }
        continue;
      }
      const exact = segment ? { ...sec, secid: segment.contract.secid } : sec;
      const key = archiveKey(exact, secret), bound = Math.min(to, dayStart(day) + 86400000 + MSK_MS - 1);
      let rows = (await secondsArchive.page(key, secondsIntervalMs(iv), bound, limit - candles.length)).filter((b) => exchangeDay(b.t - MSK_MS) === day);
      // Full prior pages need no upstream call. A sparse / missing day is backfilled, never replaced with flat candles.
      if (rows.length < limit - candles.length) {
        const period = secondsIntervalMs(iv);
        state = await ensureSecondsDay(exact, day, (Math.floor((bound - MSK_MS) / period) + 1) * period, secret);
        if (state === "ready") rows = (await secondsArchive.page(key, secondsIntervalMs(iv), bound, limit - candles.length)).filter((b) => exchangeDay(b.t - MSK_MS) === day);
      }
      let shift = 0;
      if (adjusted && segment && segments) {
        const index = segments.indexOf(segment);
        const hit = shifts.get(index);
        if (hit !== undefined) shift = hit;
        else {
          for (let i = segments.length - 2; i >= index; i--) shift += await getDelta(segments[i].contract.secid, segments[i + 1].contract.secid, segments[i].till);
          shifts.set(index, shift);
        }
      }
      candles.unshift(...rows.map((b) => shift ? { ...b, o: b.o + shift, h: b.h + shift, l: b.l + shift, c: b.c + shift } : b));
      if (state !== "ready") break;
    }
    const result = { candles: candles.map((b) => ({ timestamp: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })), history: { state, exhausted, nextTo: dayStart(day) + MSK_MS - 1 }, serverTzOffsetMin: 0 };
    return NextResponse.json(result, { status: candles.length ? 200 : state === "loading" ? 202 : state === "unavailable" ? 503 : 200, headers });
  } catch {
    return NextResponse.json({ error: "history-unavailable" }, { status: 503, headers });
  }
}
