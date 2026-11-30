import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { migrateMarketData, migrateMarketStorage, migratedMarketKey, previousMarketKeys } from "../src/lib/retired-market-source";
import { instrumentIcon } from "../src/lib/instrument-icons";
import { restoredSelection } from "../src/lib/terminal-selection";
import { parseWorkspace } from "../src/lib/chart/windows-layout";

const at = new Date("2026-11-30T06:00:00Z");
const original = {
  key: "fmp:NGUSD:15",
  updatedAt: at,
  data: { source: "fmp", dataTicker: "NGUSD", ticker: "NG", price: 3.45,
    points: [{ price: 3.1, timestamp: 1796000000000 }],
    note: "My FMP comparison is user text" },
};
const moved = migrateMarketData(original);
assert.equal(moved.key, "yahoo:NG=F:15");
assert.equal(moved.updatedAt, at, "account timestamps must remain Date objects");
assert.equal(moved.data.source, "yahoo");
assert.equal(moved.data.dataTicker, "NG=F");
assert.equal(moved.data.ticker, "NG");
assert.equal(moved.data.price, 3.45);
assert.deepEqual(moved.data.points, original.data.points);
assert.equal(moved.data.note, original.data.note);
assert.equal(original.data.source, "fmp", "migration does not mutate the caller's record");
assert.deepEqual(migrateMarketData(moved), moved, "migration is idempotent");
assert.deepEqual(migrateMarketData({source:"fmp",dataTicker:"EURUSD"}), {source:"forex",dataTicker:"EURUSD"});
assert.deepEqual(migrateMarketData({dataSource:"fmp",dataTicker:"AAPL"}), {dataSource:"yahoo",dataTicker:"AAPL"});
assert.deepEqual(migrateMarketData(["fmp:NGUSD","moex:NG1!","yahoo:GC=F"]), ["yahoo:NG=F","moex:NG1!","yahoo:GC=F"]);
assert.equal(migratedMarketKey("fomo-chart-sync:fomo-chart-drawings:fmp:NGUSD"), "fomo-chart-sync:fomo-chart-drawings:yahoo:NG=F");
assert.ok(previousMarketKeys("yahoo:NG=F:15").includes("fmp:NGUSD:15"));
assert.deepEqual(restoredSelection(null,"?source=fmp&symbol=NGUSD"), {source:"yahoo",symbol:"NG=F"});
assert.deepEqual(migrateMarketData({source:"fmp",dataTicker:"XPTUSD"}),{source:"yahoo",dataTicker:"PL=F"});
assert.deepEqual(migrateMarketData({source:"fmp",dataTicker:"XPDUSD"}),{source:"instaforex",dataTicker:"XPDUSD"});
const ws = parseWorkspace({wins:[{id:"main",kind:"chart",x:0,y:0,w:1,h:1,z:0,link:"main"}, {id:"chart2",kind:"chart",x:0,y:0,w:0.5,h:0.5,z:1,link:"chart2",src:"fmp",tk:"NGUSD"}]});
assert.equal(ws?.wins.find(w=>w.id==="chart2")?.src,"yahoo");
assert.equal(ws?.wins.find(w=>w.id==="chart2")?.tk,"NG=F");
const store = new Map<string,string>([
  ["fomo-terminal-last-v1", JSON.stringify({source:"fmp",dataTicker:"NGUSD"})],
  ["fomo-chart-drawings:fmp:NGUSD", JSON.stringify({points:[{price:3}]})],
  ["fomo-chart-drawings:yahoo:NG=F", JSON.stringify({points:[{price:4}]})],
  ["unrelated", "keep"],
]);
const storage = {get length(){return store.size;}, key:(n:number)=>[...store.keys()][n]??null, getItem:(k:string)=>store.get(k)??null, setItem:(k:string,v:string)=>{store.set(k,v);}} as Storage;
migrateMarketStorage(storage);
assert.equal(JSON.parse(store.get("fomo-terminal-last-v1")!).dataTicker,"NG=F");
assert.equal(JSON.parse(store.get("fomo-chart-drawings:yahoo:NG=F")!).points[0].price,4,"never overwrite existing drawings");
assert.equal(store.get("unrelated"),"keep");
assert.ok(/gas|natural/i.test(instrumentIcon({source:"yahoo",dataTicker:"NG=F",ticker:"NG"})), "migrated gas keeps its underlying artwork");
const packages=JSON.parse(readFileSync("package.json","utf8")).dependencies;
assert.ok(!packages.klinecharts && !packages["@klinecharts/pro"]);
for(const path of ["src/lib/fmp-gate.ts","src/lib/fmp-futures.ts","src/app/api/fmp-stats/route.ts","src/components/instruments/KlineChartWidget.tsx"]) assert.ok(!existsSync(path),path);
console.log("Retired source migration, saved charts/drawings/pins and removed dependencies: passed.");
