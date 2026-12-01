import assert from "node:assert/strict";
import { aggregateCalendar, aggregateYearly, calendarPeriodStart, type KlineBar } from "../src/lib/kline-aggregate";
import { getInstaCandles } from "../src/lib/instaforex";

const time = (day: string) => Date.parse(day + "T00:00:00Z");
const days = ["2025-12-29", "2025-12-30", "2025-12-31", "2026-01-01", "2026-01-02", "2026-01-05", "2026-01-06"];
const daily: KlineBar[] = days.map((day, i) => ({ timestamp: time(day), open: 10 + i, high: 20 + i, low: 5 + i, close: 15 + i, volume: i + 1 }));
const weekly = aggregateCalendar(daily, "W");
assert.deepEqual(weekly, [
  { timestamp: time("2025-12-29"), open: 10, high: 24, low: 5, close: 19, volume: 15 },
  { timestamp: time("2026-01-05"), open: 15, high: 26, low: 10, close: 21, volume: 13 },
]);
const monthly = aggregateCalendar(daily, "M");
assert.deepEqual(monthly, [
  { timestamp: time("2025-12-01"), open: 10, high: 22, low: 5, close: 17, volume: 6 },
  { timestamp: time("2026-01-01"), open: 13, high: 26, low: 8, close: 21, volume: 22 },
]);
assert.equal(calendarPeriodStart(time("2026-03-01"), "W"), time("2026-02-23"));
assert.equal(calendarPeriodStart(time("2024-02-29"), "M"), time("2024-02-01"));
assert.deepEqual(aggregateCalendar([], "W"), []);
assert.deepEqual(aggregateYearly(monthly, 0, false).map(c => c.timestamp), [time("2025-01-01"), time("2026-01-01")]);

async function main() {
  const realFetch = globalThis.fetch;
  let soap = false;
  const requests: { url: string; body?: string }[] = [];
  globalThis.fetch = (async (input, init) => {
    const url = String(input);
    requests.push({ url, body: init?.body?.toString() });
    if (url.includes("datafeed/history")) {
      assert.equal(new URL(url).searchParams.get("resolution"), "1D");
      if (soap) return new Response("unavailable", { status: 503 });
      // The upstream returns DAILY rows even for a nominal W/M query. Also tolerate duplicate/out-of-order rows.
      const rows = [...daily.slice().reverse(), daily[0]];
      return Response.json({ s: "ok", t: rows.map(c => c.timestamp / 1000), o: rows.map(c => c.open), h: rows.map(c => c.high), l: rows.map(c => c.low), c: rows.map(c => c.close), v: rows.map(c => c.volume) });
    }
    assert.match(init!.body!.toString(), /<Type>D1<\/Type>/);
    return new Response(daily.map(c => `<Candle><Timestamp>${c.timestamp / 1000}</Timestamp><Open>${c.open}</Open><High>${c.high}</High><Low>${c.low}</Low><Close>${c.close}</Close><Volume>${c.volume}</Volume></Candle>`).join(""));
  }) as typeof fetch;
  try {
    assert.deepEqual((await getInstaCandles("XAUUSD", "W", 2, time("2026-01-06"))).candles, weekly);
    assert.deepEqual((await getInstaCandles("XAUUSD", "M", 1, time("2026-01-06"))).candles, monthly.slice(-1));
    const firstRequest = new URL(requests[0].url);
    assert.equal(new Date(Number(firstRequest.searchParams.get("from")) * 1000).getUTCDay(), 1);
    assert.deepEqual((await getInstaCandles("XAUUSD", "W", 2, time("2026-01-06"), time("2026-01-05"))).candles, weekly.slice(-1));
    // No daily row after the historical end can leak into the period's OHLCV.
    assert.deepEqual((await getInstaCandles("XAUUSD", "W", 1, time("2026-01-01"))).candles,
      [{ timestamp: time("2025-12-29"), open: 10, high: 23, low: 5, close: 18, volume: 10 }]);
    soap = true;
    assert.deepEqual((await getInstaCandles("XAGUSD", "W", 2, time("2026-01-06"))).candles, weekly);
    assert.deepEqual((await getInstaCandles("XAGUSD", "M", 2, time("2026-01-06"))).candles, monthly);
    assert.equal((await getInstaCandles("XAGUSD", "M", 2, time("2026-01-06"))).volume, "tick");
  } finally { globalThis.fetch = realFetch; }
  console.log("Calendar OHLCV, year/week boundary, leap day, trimming, historical bounds, modern feed and SOAP fallback passed.");
  if (process.argv.includes("--live")) {
    for (const id of ["XAUUSD", "XPDUSD", "EURUSD", "IBM"]) {
      const reference = (await getInstaCandles(id, "D", 100)).candles;
      for (const interval of ["W", "M"] as const) {
        const result = await getInstaCandles(id, interval, 12);
        assert.equal(result.candles.length, 12, `${id} ${interval}: enough history`);
        for (const c of result.candles) assert.equal(c.timestamp, calendarPeriodStart(c.timestamp, interval));
        for (let i = 1; i < result.candles.length; i++) assert(result.candles[i].timestamp > result.candles[i - 1].timestamp);
        const closed = result.candles[result.candles.length - 2];
        assert.deepEqual(closed, aggregateCalendar(reference, interval).find(c => c.timestamp === closed.timestamp), `${id} ${interval}: closed period OHLCV equals actual daily history`);
        const dates = result.candles.slice(-3).map(c => new Date(c.timestamp).toISOString().slice(0, 10));
        console.log(`${id} ${interval}: ${result.candles.length} real calendar candles, last ${dates.join(", ")}`);
      }
    }
    const months = (await getInstaCandles("XAUUSD", "M", 1500)).candles;
    const years = aggregateYearly(months, 0, months.length >= 1500);
    assert(years.length > 5, "Yearly history available");
    console.log(`XAUUSD Y: ${years.length} calendar years from ${months.length} months`);
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
