/** Real room sender/view and API handler with delayed mocked transport; no real messages. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { build } from "esbuild";

async function sender() {
  const source = readFileSync("src/components/chat/ChatRoom.tsx", "utf8");
  const ast = ts.createSourceFile("ChatRoom.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const component = ast.statements.find((n): n is ts.FunctionDeclaration => ts.isFunctionDeclaration(n) && n.name?.text === "ChatRoom")!;
  const send = component.body!.statements.find((n): n is ts.FunctionDeclaration => ts.isFunctionDeclaration(n) && n.name?.text === "sendMessage")!;
  let view!: ts.CallExpression;
  for (const n of component.body!.statements) if (ts.isVariableStatement(n)) for (const d of n.declarationList.declarations) {
    if (d.name.getText(ast) === "shown") view = d.initializer as ts.CallExpression;
  }
  const code = ts.transpileModule(`const send = ((roomId) => (${send.getText(ast)}))(roomId); const render = ${view.arguments[0].getText(ast)};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  for (const mode of ["sent", "queued", "rejected", "new-draft", "switch-room", "socket-first"]) {
    let complete!: (r: any) => void;
    let request: any;
    const ctx: any = {
      roomId: "fixture-room", myId: "me", myName: "Tester", myImage: null,
      session: { user: { id: "me" } }, input: "Instant room message", messages: [], queued: [], sendingMessages: [],
      pendingAttachment: { url: "/uploads/test.png", name: "test.png", fileType: "image" }, replyTo: null, editingId: null,
      inputRef: { current: { textContent: "", innerHTML: "" } }, activeRoomRef: { current: "fixture-room" }, outboxTarget: "room:fixture-room",
      crypto: { randomUUID: () => "fixture-client-id" }, getInputText: () => ctx.input,
      setShowEmojiPicker: () => {}, showToast: () => {}, t: (s: string) => s, isOnline: () => true,
      sendOrQueue: (r: any) => { request = r; return new Promise(resolve => { complete = resolve; }); },
      loadMessages: () => {}, pendingToMessage: (it: any) => ({ id: `pending:${it.clientId}`, text: "Instant room message" }),
      history: { current: { live: (room: string) => room === ctx.activeRoomRef.current } },
    };
    for (const [setter, key] of Object.entries({ setInput: "input", setSendingMessages: "sendingMessages", setMessages: "messages", setPendingAttachment: "pendingAttachment", setReplyTo: "replyTo" })) {
      ctx[setter] = (value: any) => { ctx[key] = typeof value === "function" ? value(ctx[key]) : value; };
    }
    vm.createContext(ctx); vm.runInContext(code, ctx);
    const sending = vm.runInContext("send({preventDefault(){}})", ctx);
    assert.equal(ctx.sendingMessages.length, 1, `${mode}: bubble must exist before HTTP resolves`);
    assert.equal(ctx.input, "");
    assert.equal(vm.runInContext("render()[0].text", ctx), "Instant room message");
    assert.equal(request.clientId, "fixture-client-id");
    const saved = { ...ctx.sendingMessages[0], id: "saved-message", pending: undefined };
    if (mode === "socket-first") { ctx.messages = [saved]; assert.equal(vm.runInContext("render().length", ctx), 1); }
    if (mode === "queued") { ctx.queued = [{ clientId: request.clientId }]; assert.equal(vm.runInContext("render().length", ctx), 1); }
    if (mode === "new-draft") { ctx.input = "Keep newer draft"; ctx.inputRef.current.textContent = ctx.input; }
    if (mode === "switch-room") { ctx.activeRoomRef.current = "next-room"; ctx.roomId = "next-room"; assert.equal(vm.runInContext("render().length", ctx), 0); }
    complete(mode === "queued" ? { state: "queued" } : ["rejected", "new-draft", "switch-room"].includes(mode) ? { state: "rejected" } : { state: "sent", data: saved });
    await sending;
    assert.equal(ctx.sendingMessages.length, 0);
    if (mode === "rejected") { assert.equal(ctx.input, "Instant room message"); assert.equal(ctx.pendingAttachment.url, "/uploads/test.png"); }
    if (mode === "new-draft") assert.equal(ctx.input, "Keep newer draft");
    if (mode === "switch-room") assert.equal(ctx.input, "");
    if (["sent", "socket-first"].includes(mode)) assert.equal(ctx.messages.length, 1);
    console.log("PASS room sender:", mode);
  }
}

async function response() {
  const dir = await mkdtemp(join(tmpdir(), "fomo-room-response-"));
  let release!: () => void;
  const state = { after: [] as (() => Promise<void>)[], notifications: 0, created: 0, duplicate: false, emitted: null as any, gate: new Promise<void>(r => { release = r; }) };
  (globalThis as any).__roomResponseTest = state;
  const mocks: Record<string, string> = {
    "next/server": `export const NextResponse={json:(data,init)=>new Response(JSON.stringify(data),{status:init?.status||200})};export const after=fn=>globalThis.__roomResponseTest.after.push(fn);`,
    "@/lib/auth": `export const auth=async()=>({user:{id:'me'}});`,
    "@/lib/prisma": `export const prisma={user:{findUnique:async()=>({status:'APPROVED'})},chatRoom:{findUnique:async()=>({id:'fixture-room',name:'Room'})},chatMessage:{create:async({data})=>{globalThis.__roomResponseTest.created++;return {id:'saved-message',...data,user:{id:'me',displayName:'Tester'}}}},subscriptionTariff:{findFirst:async()=>null}};`,
    "@/lib/rate-limit": `export const rateLimit=async()=>({allowed:true});`,
    "@/lib/channel-access": `export const canAccessRoom=async()=>true;export const channelPathForRoom=async()=>null;`,
    "@/lib/telegram": `export const notifyChannelTelegramSubscribers=async()=>{};`,
    "@/lib/i18n/server": `export const getT=async()=>({t:s=>s});`,
    "@/lib/client-request": `export const parseClientId=id=>id;export const claimClientRequest=async()=>globalThis.__roomResponseTest.duplicate?{kind:'duplicate',resourceId:'saved-message'}:{kind:'new',attach:async()=>{},release:async()=>{}};`,
    "@/lib/notifications": `export const createNotification=async()=>{};export const notifyRoomSubscribers=async()=>{globalThis.__roomResponseTest.notifications++;await globalThis.__roomResponseTest.gate};`,
    "@/lib/notify-text": `export const toPlainText=s=>s;export const imageUrlsFromAttachments=()=>[];`,
    "@/lib/room-message-history": `export const ROOM_HISTORY_ORDER={};`,
  };
  const oldIo = (globalThis as any).io;
  (globalThis as any).io = { to: () => ({ emit: (_: string, m: any) => { state.emitted = m; } }) };
  try {
    const output = join(dir, "route.cjs");
    await build({ entryPoints: [resolve("src/app/api/chat/messages/route.ts")], bundle: true, platform: "node", format: "cjs", outfile: output, plugins: [{ name: "room-fixtures", setup(b) {
      b.onResolve({ filter: /^(next\/server|@\/lib\/)/ }, a => a.path in mocks ? { path: a.path, namespace: "mock" } : undefined);
      b.onLoad({ filter: /.*/, namespace: "mock" }, a => ({ contents: mocks[a.path], loader: "js" }));
    } }] });
    const { POST } = createRequire(import.meta.url)(output);
    const req = { json: async () => ({ roomId: "fixture-room", text: "A message", clientId: "fixture-client-id" }) };
    let timer: ReturnType<typeof setTimeout>;
    const res = await Promise.race([POST(req), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Room response waited for notification")), 700); })]);
    clearTimeout(timer!);
    assert.equal((await res.json()).clientId, "fixture-client-id");
    assert.equal(state.emitted.clientId, "fixture-client-id");
    assert.equal(state.notifications, 0); assert.equal(state.after.length, 1);
    const delivery = state.after[0]();
    for (let i = 0; i < 10 && !state.notifications; i++) await Promise.resolve();
    assert.equal(state.notifications, 1); release(); await delivery;
    state.duplicate = true; assert.equal((await (await POST(req)).json()).duplicate, true);
    assert.equal(state.created, 1); assert.equal(state.after.length, 1);
    console.log("PASS room API: immediate acknowledgement, correlated echo, deferred delivery and idempotent retry");
  } finally { (globalThis as any).io = oldIo; delete (globalThis as any).__roomResponseTest; await rm(dir, { recursive: true, force: true }); }
}
sender().then(response).catch(e => { console.error(e); process.exitCode = 1; });
