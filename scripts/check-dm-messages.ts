/** Exact DM correlation and actual API handlers; no database/network writes. */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { mergeDmMessages } from "../src/lib/dm-messages";

const row = (id: string, clientId?: string, pending?: "queued") => ({ id, clientId, pending, text: "скрин", createdAt: "2026-11-30T14:30:00Z" });
const pending = row("pending:request-a", "request-a", "queued");
assert.equal(mergeDmMessages([row("old")], [pending], []).length, 2, "same text must not acknowledge another request");
assert.equal(mergeDmMessages([row("server-a", "request-a")], [pending], []).length, 1, "server-first echo acknowledges the exact pending request");
assert.equal(mergeDmMessages([], [row("server-a", "request-a")], []).length, 1, "old history cannot erase an accepted local message");
assert.equal(mergeDmMessages([], [pending], [pending]).length, 1, "outbox handoff cannot duplicate a message");
assert.equal(mergeDmMessages([row("server-a", "request-a")], [pending], [pending]).length, 1);
assert.equal(mergeDmMessages([row("old")], [pending, row("pending:b", "request-b", "queued")], []).length, 3);
assert.equal(mergeDmMessages([row("server-a")], [row("server-a", "request-a")], []).length, 1, "legacy server rows still deduplicate by message ID");
console.log("PASS DM merge: exact identity, repeated text, two pending writes, stale history, server-first echo, outbox handoff");

async function api() {
  const dir = await mkdtemp(join(tmpdir(), "fomo-dm-api-"));
  const state: any = { after: [], created: 0, requests: [], notifications: 0, allowed: true, signedIn: true, duplicate: false };
  const originalIo = (globalThis as any).io;
  (globalThis as any).__dmApiTest = state;
  (globalThis as any).io = { to: () => ({ emit: (_: string, m: any) => { state.emitted = m; } }) };
  const mocks: Record<string, string> = {
    "next/server": `export const NextResponse={json:(data,init)=>new Response(JSON.stringify(data),{status:init?.status||200})};export const after=fn=>globalThis.__dmApiTest.after.push(fn);`,
    "@/lib/auth": `export const auth=async()=>globalThis.__dmApiTest.signedIn?{user:{id:'me',name:'Tester'}}:null;`,
    "@/lib/prisma": `const s=globalThis.__dmApiTest;export const prisma={directConversationParticipant:{findUnique:async()=>s.allowed?{lastReadAt:null}:null,update:async()=>{},updateMany:async()=>{},findMany:async()=>[{userId:'other'}]},directConversation:{update:async()=>{}},directMessage:{findMany:async()=>[{id:'other-message',senderId:'other'},{id:'own-message',senderId:'me'}],create:async({data})=>{s.created++;return {id:'saved-message',...data,sender:{displayName:'Tester'}}}},clientRequest:{findMany:async q=>{s.requests.push(q);return [{resourceId:'own-message',clientId:'own-request'}]}}};`,
    "@/lib/client-request": `export const parseClientId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{8,64}$/.test(id)?id:null;export const claimClientRequest=async()=>globalThis.__dmApiTest.duplicate?{kind:'duplicate',resourceId:'saved-message'}:{kind:'new',attach:async()=>{},release:async()=>{}};`,
    "@/lib/notifications": `export const createNotification=async()=>{globalThis.__dmApiTest.notifications++;};`,
    "@/lib/notify-text": `export const toPlainText=s=>s;export const imageUrlsFromAttachments=()=>[];`,
  };
  try {
    const output = join(dir, "route.cjs");
    await build({ entryPoints: [resolve("src/app/api/messages/conversations/[id]/messages/route.ts")], bundle: true, platform: "node", format: "cjs", outfile: output, plugins: [{ name: "dm-fixtures", setup(b) {
      b.onResolve({ filter: /^(next\/server|@\/lib\/)/ }, a => a.path in mocks ? { path: a.path, namespace: "mock" } : undefined);
      b.onLoad({ filter: /.*/, namespace: "mock" }, a => ({ contents: mocks[a.path], loader: "js" }));
    } }] });
    const { GET, POST } = createRequire(import.meta.url)(output);
    const context = { params: Promise.resolve({ id: "fixture-conv" }) };
    const incoming = new Request("https://fixture/api/messages/conversations/fixture-conv/messages");
    const history = await (await GET(incoming, context)).json();
    assert.equal(history.messages.find((m: any) => m.id === "own-message").clientId, "own-request");
    assert.equal(history.messages.find((m: any) => m.id === "other-message").clientId, undefined);
    assert.deepEqual(state.requests[0].where, { userId: "me", kind: "dm_message", resourceId: { in: ["own-message"] } });
    const request = () => new Request(incoming.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "скрин", clientId: "fixture-request-id" }) });
    const sent = await POST(request(), context);
    assert.equal(sent.status, 201);
    assert.equal((await sent.json()).clientId, "fixture-request-id");
    assert.equal(state.emitted.clientId, "fixture-request-id");
    assert.equal(state.emitted.conversationId, "fixture-conv");
    assert.equal(state.notifications, 0, "notification delivery must follow acknowledgement");
    state.duplicate = true;
    assert.equal((await (await POST(request(), context)).json()).duplicate, true);
    assert.equal(state.created, 1);
    state.allowed = false;
    assert.equal((await GET(incoming, context)).status, 403);
    state.signedIn = false;
    assert.equal((await GET(incoming, context)).status, 401);
    console.log("PASS actual DM API: owner-only correlation, correlated echo, deferred notifications, idempotency and participant checks");
  } finally {
    (globalThis as any).io = originalIo;
    delete (globalThis as any).__dmApiTest;
    await rm(dir, { recursive: true, force: true });
  }
}
api().catch(e => { console.error(e); process.exitCode = 1; });
