/** Actual handlers/callbacks with an isolated database and fake upload/idea writes. Never publishes to production. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { build } from "esbuild";
import { NextRequest } from "next/server";
import { chartIdeaBody, chartPublishFrameUrl, chartTickerAliases, trustedChartParent, validChartDraft, CHART_PUBLISH_ORIGIN, CHART_PUBLISH_CHANNEL } from "../src/lib/chart/publish";
const require = createRequire(import.meta.url);
const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const draft = { image, ticker: "PLD1!", dataTicker: "PLD1!", name: "Палладий", source: "moex", interval: "15m" };
assert.ok(validChartDraft(draft));
for (const bad of [{ ...draft, image: "https://evil.test/chart.png" }, { ...draft, image: "data:image/svg+xml;base64,xxx" }, { ...draft, ticker: "" }, null]) assert.ok(!validChartDraft(bad));
assert.deepEqual(chartTickerAliases("PLD1!", "PLD1!"), ["PLD1!", "PLD"]);
assert.ok(chartPublishFrameUrl("draft", true, "cn").startsWith("https://fomo.spot/zh/chart-publish?"));
assert.ok(trustedChartParent("https://terminal.fomo.spot", "https://fomo.spot"));
for (const origin of ["https://terminal.fomo.spot.evil.test", "http://terminal.fomo.spot", "null"]) assert.ok(!trustedChartParent(origin, "https://fomo.spot"));
const body = chartIdeaBody({ title: "  Chart  ", text: '<script>alert(1)</script>\nA & B\n\nnext', channelId: "mine", instrumentId: "palladium", attachment: { url: "/uploads/ideas/me/chart.jpg", name: "chart.png" } });
assert.equal(body.title, "Chart"); assert.equal(body.channelId, "mine"); assert.equal(body.isPaid, false);
assert.ok(!body.content.includes("<script>")); assert.ok(body.content.includes("&lt;script&gt;")); assert.ok(body.content.includes("<br>"));
assert.equal(chartIdeaBody({ title: "x", text: "x", channelId: "", instrumentId: "", attachment: body.attachments[0] }).general, true);

async function main() {
  const state: any = { terminal: false, user: { id: "me", status: "APPROVED" }, queries: [], fail: false };
  const mocks: Record<string, string> = {
    "@/lib/auth": "export const auth=async()=>globalThis.__chartPublishTest.user?{user:globalThis.__chartPublishTest.user}:null",
    "@/lib/site-mode": "export const isTerminalSite=()=>globalThis.__chartPublishTest.terminal",
    "@/lib/prisma": `const s=globalThis.__chartPublishTest; export const prisma={subscriptionTariff:{findMany:async q=>{s.queries.push(q);if(s.fail)throw Error('db');return [{id:'own-hidden',name:'My group'}]}},instrument:{findMany:async q=>{s.queries.push(q);return [{id:'base',ticker:'PLD',name:'Palladium'},{id:'exact',ticker:'PLD1!',name:'Continuous'}]}}}`,
  };
  const compiled = await build({ entryPoints: ["src/app/api/ideas/chart-context/route.ts"], bundle: true, write: false, platform: "node", format: "cjs", packages: "external", plugins: [{ name: "context-fixture", setup(b) {
    b.onResolve({ filter: /^@\/lib\/(auth|prisma|site-mode)$/ }, a => ({ path: a.path, namespace: "fixture" }));
    b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: mocks[a.path], loader: "js" }));
  } }] });
  const mod = { exports: {} as any };
  vm.runInNewContext(compiled.outputFiles[0].text, { module: mod, exports: mod.exports, require, console, __chartPublishTest: state });
  const get = () => mod.exports.GET(new NextRequest("https://fomo.spot/api/ideas/chart-context?ticker=PLD1!&dataTicker=PLD1!"));
  state.user = null; assert.equal((await get()).status, 401); assert.equal(state.queries.length, 0);
  state.user = { id: "me", status: "BANNED" }; assert.equal((await get()).status, 403); assert.equal(state.queries.length, 0);
  state.terminal = true; assert.equal((await get()).status, 404); state.terminal = false;
  state.user = { id: "me", status: "APPROVED" }; const response = await get(); assert.equal(response.status, 200);
  assert.ok(response.headers.get("cache-control").includes("no-store"));
  const context = await response.json(); assert.equal(context.instrument.id, "exact"); assert.equal(context.channels[0].id, "own-hidden");
  assert.deepEqual(JSON.parse(JSON.stringify(state.queries[0].where)), { authorId: "me", parentId: null, archivedAt: null });
  assert.deepEqual(JSON.parse(JSON.stringify(state.queries[0].select)), { id: true, name: true });
  state.fail = true; assert.equal((await get()).status, 503);

  // Execute the REAL form submit callback, including upload order, retry reuse, double-click guard and expired-session handling.
  const path = "src/components/chart/ChartPublishForm.tsx", source = readFileSync(path, "utf8");
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX); let callback = "";
  function visit(n: ts.Node) { if (ts.isVariableDeclaration(n) && n.name.getText(ast) === "submit") callback = (n.initializer as ts.CallExpression).arguments[0].getText(ast); ts.forEachChild(n, visit); }
  visit(ast); assert.ok(callback);
  const runtime: any = { sending: { current: false }, attachment: { current: null }, published: null, context: { instrument: { id: "palladium" } }, status: "ready", title: "Palladium", text: "Scenario\nStop < 900", destination: "own-hidden", draft, File, FormData, chartIdeaBody, CHART_PUBLISH_MAX_IMAGE: 10 * 1024 * 1024, t: (k: string) => k, setBusy: () => {}, setError: (s: string) => { runtime.error = s; }, setStatus: (s: string) => { runtime.status = s; }, setPublished: (s: string) => { runtime.published = s; }, setDirty: () => {} };
  const calls: any[] = []; let failPost = true;
  runtime.fetch = async (url: string, init?: any) => {
    if (url.startsWith("data:")) return fetch(url);
    calls.push({ url, init });
    if (url === "/api/upload") { assert.equal(init.body.get("type"), "ideas"); assert.equal(init.body.get("file").type, "image/png"); return Response.json({ url: "/uploads/ideas/me/chart.jpg", name: "chart.png" }); }
    const sent = JSON.parse(init.body); assert.equal(sent.channelId, "own-hidden"); assert.deepEqual(sent.instrumentIds, ["palladium"]); assert.equal(sent.attachments.length, 1); assert.ok(sent.content.includes("&lt;"));
    return failPost ? Response.json({ error: "retryable" }, { status: 503 }) : Response.json({ id: "new-idea" }, { status: 201 });
  };
  const js = ts.transpileModule(`(${callback})`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const submit = vm.runInNewContext(js, runtime);
  await submit({ preventDefault() {} }); assert.equal(runtime.error, "retryable"); assert.ok(runtime.attachment.current);
  assert.deepEqual(calls.map(c => c.url), ["/api/upload", "/api/ideas"]);
  failPost = false; await Promise.all([submit({ preventDefault() {} }), submit({ preventDefault() {} })]);
  assert.equal(calls.filter(c => c.url === "/api/upload").length, 1, "Retry reuses its uploaded image");
  assert.equal(calls.filter(c => c.url === "/api/ideas").length, 2, "Double click sends only one retry"); assert.equal(runtime.published, "new-idea");
  runtime.published = null; runtime.status = "ready";
  runtime.fetch = async () => Response.json({ error: "Unauthorized" }, { status: 401 });
  await submit({ preventDefault() {} }); assert.equal(runtime.status, "login"); assert.equal(runtime.text, "Scenario\nStop < 900");

  const expression = (path: string, variable: string) => {
    const source = readFileSync(path, "utf8"), ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX); let found = "";
    function visit(n: ts.Node) { if (ts.isVariableDeclaration(n) && n.name.getText(ast) === variable) found = n.initializer!.getText(ast); ts.forEachChild(n, visit); } visit(ast); assert.ok(found);
    return ts.transpileModule(`(${found})`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  };
  const messages: any[] = [], frameWindow = { postMessage: (...args: any[]) => messages.push(args) };
  const parent: any = { CHART_PUBLISH_ORIGIN, CHART_PUBLISH_CHANNEL, frame: { current: { contentWindow: frameWindow } }, bridge: "nonce", draft,
    setReady: (v: boolean) => { parent.ready = v; }, setFrameError: () => {}, onState: (s: any) => { parent.state = s; }, closeRef: { current: () => { parent.closed = true; } } };
  const receive = vm.runInNewContext(expression("src/components/chart/ChartPublishDialog.tsx", "receive"), parent);
  const ready = { channel: CHART_PUBLISH_CHANNEL, bridge: "nonce", type: "ready" };
  for (const event of [{ origin: "https://evil.test", source: frameWindow, data: ready }, { origin: CHART_PUBLISH_ORIGIN, source: {}, data: ready }, { origin: CHART_PUBLISH_ORIGIN, source: frameWindow, data: { ...ready, bridge: "wrong" } }]) receive(event);
  assert.equal(messages.length, 0); receive({ origin: CHART_PUBLISH_ORIGIN, source: frameWindow, data: ready });
  assert.equal(messages.length, 1); assert.equal(messages[0][0].draft.image, image); assert.equal(messages[0][1], CHART_PUBLISH_ORIGIN);
  receive({ origin: CHART_PUBLISH_ORIGIN, source: frameWindow, data: { ...ready, type: "state", busy: true, dirty: true } }); assert.equal(parent.state.busy, true);
  const parentWindow = {}, child: any = { window: { parent: parentWindow }, location: { origin: CHART_PUBLISH_ORIGIN }, received: false, bridge: "nonce", peer: { current: null }, timer: 1,
    CHART_PUBLISH_CHANNEL, trustedChartParent, validChartDraft, clearInterval: () => {}, setDraft: (d: any) => { child.draft = d; } };
  const childReceive = vm.runInNewContext(expression("src/components/chart/ChartPublishEmbed.tsx", "receive"), child);
  const transfer = { ...ready, type: "draft", draft };
  for (const event of [{ origin: "https://evil.test", source: parentWindow, data: transfer }, { origin: "https://terminal.fomo.spot", source: {}, data: transfer }, { origin: "https://terminal.fomo.spot", source: parentWindow, data: { ...transfer, draft: { ...draft, image: "https://evil.test/img" } } }]) childReceive(event);
  assert.equal(child.draft, undefined); childReceive({ origin: "https://terminal.fomo.spot", source: parentWindow, data: transfer }); assert.equal(child.draft.image, image);
  childReceive({ origin: "https://terminal.fomo.spot", source: parentWindow, data: { ...transfer, draft: { ...draft, ticker: "OTHER" } } }); assert.equal(child.draft.ticker, "PLD1!");
  const capture: any = { activeControls: { getEngine: () => ({ getCandles: () => [{}], screenshot: () => image }), toolbar: { instrument: { ...draft, ticker: "AVAXUSDT", dataTicker: "AVAXUSDT", name: "Avalanche", source: "bybit" }, interval: "4h" } }, instName: (d: any) => d.name, t: (s: string) => s, validChartDraft, setPublish: (d: any) => { capture.result = d; } };
  const captureChart = vm.runInNewContext(expression("src/components/chart/TradingChart.tsx", "publishChart"), capture);
  captureChart(); assert.equal(capture.result.draft.ticker, "AVAXUSDT"); assert.equal(capture.result.draft.interval, "4h");
  capture.activeControls.getEngine = () => ({ getCandles: () => [] }); captureChart(); assert.equal(capture.result.draft, null);
  console.log("PASS: real context permissions/owned roots, actual active-pane capture, safe body, upload-before-idea, retry/double-click/session expiry; actual parent/child bridge rejects wrong origin/window/nonce/image and preserves accepted draft");
}
main().catch(e => { console.error(e); process.exitCode = 1; });
