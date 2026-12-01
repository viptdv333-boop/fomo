import assert from "node:assert/strict";
import { calendarBucket, calendarBucketEnd, calendarInterval } from "../src/lib/calendar-interval";
import { aggregateCalendarSpan, type KlineBar } from "../src/lib/kline-aggregate";
import { parseTypedInterval, isValidInterval, timeframePlan, timeframeLabel, tfRowIds } from "../src/lib/chart/timeframes";
import { intervalToMs } from "../src/lib/chart/format";
import { bucketStartWall, isIntraday, liveTarget } from "../src/lib/chart/live-bar";
import { barCountdownMs } from "../src/lib/chart/bar-clock";
import { isDatedFortsContract, rollHistoryDelta } from "../src/lib/continuous-futures";
import { aggregateCandles } from "../src/lib/chart/intervals";

const t = (day: string) => Date.parse(day + "T00:00:00Z");
const bar = (day: string, n: number): KlineBar => ({ timestamp: t(day), open: 10+n, high: 20+n, low: 5+n, close: 15+n, volume: n+1 });
assert.deepEqual(["2d","3н","2M","2г","5w","48h"].map(s=>parseTypedInterval(s)), ["2880","3W","2M","2Y","5W","2880"]);
for (const id of ["D","W","M","Y","2D","2880","10W","3M","5Y"]) {
  assert(isValidInterval(id), id);
  assert(!isIntraday(id));
  for (const source of ["moex","forex","instaforex","yahoo","bybit","binance","databento","twelvedata"]) {
    assert.deepEqual(timeframePlan(id, source), {base:id,ratio:1,ms:0});
  }
  assert(intervalToMs(id) >= 86_400_000);
  assert.equal(bucketStartWall(t("2026-12-01"),id), calendarBucket(t("2026-12-01"),id));
}
for (const id of ["0W","1001M","-2Y","InfinityD","999999","0D"]) assert(!isValidInterval(id),id);
assert.equal(timeframeLabel("2Y","ru"),"2Г");
assert.equal(timeframeLabel("3M","en"),"3M");
assert.equal(intervalToMs("2M"),60*86_400_000);
assert.equal(intervalToMs("2Y"),730*86_400_000);
assert(tfRowIds("3M",["D","2W","3M","2Y"],"moex").shown.includes("2Y"));
const months = [bar("2025-11-01",0),bar("2025-12-01",1),bar("2026-01-01",2),bar("2026-02-01",3),bar("2026-03-01",4)];
const merged = aggregateCalendarSpan(months,"2M");
assert.deepEqual(merged,[
  {timestamp:t("2025-11-01"),open:10,high:21,low:5,close:16,volume:3},
  {timestamp:t("2026-01-01"),open:12,high:23,low:7,close:18,volume:7},
  {timestamp:t("2026-03-01"),open:14,high:24,low:9,close:19,volume:5},
]);
assert.deepEqual(aggregateCalendarSpan([bar("2025-12-01",1),...months.slice(2)],"2M",0,true),merged.slice(1));
assert.deepEqual(aggregateCalendarSpan([bar("2024-03-01",1),bar("2025-06-01",2),bar("2026-01-01",3)],"2Y").map(b=>b.timestamp),[t("2024-01-01"),t("2026-01-01")]);
assert.equal(calendarBucketEnd(t("2026-12-01"),"2M"),t("2027-01-01"));
assert.equal(calendarBucketEnd(t("2026-12-01"),"2Y"),t("2028-01-01"));
assert.equal(calendarBucketEnd(t("2024-02-29"),"M"),t("2024-03-01"));
for (const id of ["2D","2880","2W","3W","2M","3M","2Y"]) {
  const now = t("2026-12-01") + 3600000;
  const start = calendarBucket(now,id);
  const end = calendarBucketEnd(now,id);
  assert(start <= now && end > now);
  assert.equal(barCountdownMs(start,intervalToMs(id),now,0,id),end-now);
  const shift = 3*3600000;
  assert.equal(calendarBucket(now-shift,id,shift),start-shift);
  const last = {t:start,o:10,h:11,l:9,c:10,v:1};
  assert.deepEqual(liveTarget({interval:id,source:"bybit",now,tzMs:0,offsetMs:0,last}),{kind:"bar",t:start});
}
for (const id of ["PDH5_2015","SVH5_2015","GDM6_2006","MXZ6","SiH27","NGZ26","W4U2"]) assert(isDatedFortsContract(id),id);
for (const id of ["PDH5_2015/../../x","PDH5_2015?x=y","PDH5_15","NG1!","SBER"]) assert(!isDatedFortsContract(id),id);
assert.equal(rollHistoryDelta([{day:"2016-12-15",close:725,settlement:724}],[{day:"2016-12-15",close:707.95,settlement:708}],"2016-12-15"),707.95-725);
assert.equal(rollHistoryDelta([{day:"2026-01-01",settlement:10}],[{day:"2026-01-01",settlement:12}],"2026-01-01"),2);
assert.throws(()=>rollHistoryDelta([{day:"2026-01-01",close:10}],[{day:"2026-01-02",close:12}],"2026-01-01"));
assert.throws(()=>rollHistoryDelta([{day:"2026-01-01",settlement:0}],[{day:"2026-01-01",settlement:12}],"2026-01-01"));
const hours = Array.from({length:54},(_,i)=>({t:i*3600000,o:i+10,h:i+12,l:i+9,c:i+11,v:1}));
assert.deepEqual(aggregateCandles(hours,27*3600000),[
  {t:0,o:10,h:38,l:9,c:37,v:27},
  {t:27*3600000,o:37,h:65,l:36,c:64,v:27},
]);
assert.equal(barCountdownMs(27*3600000,27*3600000,30*3600000,0,"1620"),24*3600000);
console.log("Custom day/week/month/year grids, OHLCV, saved ids, all-source plans, live updates, leap dates, countdown and archive contract validation passed.");
