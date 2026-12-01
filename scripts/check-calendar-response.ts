import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { gzipSync } from "node:zlib";
import ts from "typescript";

const require = createRequire(import.meta.url);
const rows = Array.from({ length: 200 }, (_, i) => ({ id: String(i), ts: i, event: "Calendar event", actual: null }));
class NextResponse extends Response {
  static json(data: unknown, init?: ResponseInit) { return new NextResponse(JSON.stringify(data), { ...init, headers: { ...init?.headers, "Content-Type": "application/json" } }); }
}
const mocks: Record<string, unknown> = {
  "next/server": { NextResponse },
  "@/lib/calendar/glossary": { localizeCalEvent: (e: unknown) => e },
  "@/lib/calendar/normalize": { filterEvents: (e: unknown) => e },
  "@/lib/calendar/source": { getCalendarRange: async () => ({ events: rows, reason: "ok", source: "tradingview", tried: ["tradingview:ok"] }) },
  "@/lib/calendar/time": { MAX_RANGE_DAYS: 31, addDays: () => "2026-12-06", daySpan: () => 7 },
};
const compiled = ts.transpileModule(readFileSync("src/app/api/economic-calendar/route.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const route = { exports: {} as { GET: (request: unknown) => Promise<Response> } };
vm.runInNewContext(compiled, { module: route, exports: route.exports, require: (id: string) => mocks[id] ?? require(id), Date, Headers, Uint8Array });
async function main() {
for (const encoding of ["gzip, deflate, br", "identity", ""]) {
  const headers = new Headers(encoding ? { "Accept-Encoding": encoding } : {});
  const res = await route.exports.GET({ headers, nextUrl: new URL("https://fomo.spot/api/economic-calendar?from=2026-11-30&to=2026-12-06") });
  assert.equal(res.headers.get("Content-Encoding"), null);
  assert.equal((await res.json()).length, rows.length, "JSON must remain readable even when Next strips encoding headers");
}

const context = vm.createContext({
  self: { FomoSwRules: require("../public/sw-cache-rules.js"), FomoOutboxCore: {}, location: { origin: "https://fomo.spot" }, addEventListener() {} },
  importScripts() {}, URL, Request, Response, Headers, Uint8Array, Date, console, setTimeout, clearTimeout,
});
vm.runInContext(readFileSync("public/sw.js", "utf8"), context);
const lookup = vm.runInContext("lookup", context) as (cache: unknown, key: string, state: unknown) => Promise<unknown>;
const url = "https://fomo.spot/api/economic-calendar?from=2026-11-30&to=2026-12-06";
let removed = 0;
const header = { "content-type": "application/json", "x-fomo-uid": "fixture", "x-fomo-cached-at": String(Date.now()) };
const broken = new Response(gzipSync(JSON.stringify(rows)), { headers: header });
const invalid = { match: async () => broken.clone(), delete: async () => { removed++; return true; } };
assert.equal(await lookup(invalid, url, { uid: "fixture" }), null);
assert.equal(removed, 1, "Only corrupt compressed calendar snapshots are evicted");
const valid = new Response(JSON.stringify(rows), { headers: header });
const good = await lookup({ match: async () => valid.clone(), delete: async () => { throw Error("Valid cache deleted"); } }, url, { uid: "fixture" }) as { res: Response };
assert.equal((await good.res.json()).length, 200);
assert.ok(await lookup(invalid, "https://fomo.spot/api/ideas", { uid: "fixture" }), "Other API snapshots are unchanged");
assert.equal(removed, 1);
console.log("Calendar: uncompressed route JSON, corrupt gzip cache repair, valid/other cache retention passed.");

}
main().catch(e => { console.error(e); process.exitCode = 1; });
