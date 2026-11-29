/** Real ChatRoom state/effects replayed as React Activity sleeps and wakes them. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../src/components/chat/ChatRoom.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("ChatRoom.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const component = ast.statements.find((n): n is ts.FunctionDeclaration => ts.isFunctionDeclaration(n) && n.name?.text === "ChatRoom")!;
const statements = component.body!.statements;
const end = statements.findIndex((n) => n.getText(ast).includes("writeRoomMessageCache(roomId, messages)"));
assert.ok(end > 0);
const setup = statements.slice(0, end + 1).map((n) => n.getText(ast)).join("\n");
const code = ts.transpileModule(`function room(roomId: string) { ${setup}\n return {messages, setMessages}; }`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

for (const roomId of ["general", "topic-a"]) {
  let cursor = 0;
  const state: any[] = [];
  let effects: Array<() => void> = [];
  let saved = roomId === "general" ? [{ id: "cached" }] : [];
  const ctx = vm.createContext({
    useT: () => ({}), useSession: () => ({}), useRouter: () => ({}),
    useState: (init: any) => {
      const i = cursor++;
      if (!(i in state)) state[i] = typeof init === "function" ? init() : init;
      return [state[i], (next: any) => { state[i] = typeof next === "function" ? next(state[i]) : next; }];
    },
    useRef: (init: any) => { const i = cursor++; return state[i] ??= { current: init }; },
    useEffect: (effect: () => void) => { effects.push(effect); },
    RoomMessageHistory: class { select() {} },
    readRoomMessageCache: () => saved,
    writeRoomMessageCache: (_id: string, messages: any[]) => { if (roomId === "general") saved = messages; },
  });
  vm.runInContext(code, ctx);
  const render = () => { cursor = 0; effects = []; return ctx.room(roomId); };
  let room = render();
  assert.equal(room.messages.length, roomId === "general" ? 1 : 0, "saved General history is present before any effects/network");
  effects.forEach((f) => f());
  room.setMessages([{ id: "live-message" }]);
  room = render();
  // Activity keeps state but re-runs effects on return. Network is still stalled.
  effects.forEach((f) => f());
  room = render();
  assert.equal(room.messages[0]?.id, "live-message", `${roomId}: waking must preserve already rendered history`);
}

// Exercise the actual service-worker handler with an indefinitely slow network.
const worker = vm.createContext({
  self: { addEventListener() {} }, importScripts() {}, Response, Request, Headers,
  URL, setTimeout, clearTimeout, console,
  caches: { open: async () => ({}) }, fetch: () => new Promise(() => {}),
});
vm.runInContext(readFileSync(new URL("../public/sw-cache-rules.js", import.meta.url), "utf8"), worker);
vm.runInContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), worker);
vm.runInContext(`lookup = async () => ({ res: new Response('[{"id":"stored"}]'), age: 3600000, writtenBeforeWrite: true, mismatch: true });`, worker);
async function main() {
  let timer: ReturnType<typeof setTimeout>;
  const result = await Promise.race([
    worker.swr({ waitUntil() {} }, new Request("https://fomo.spot/api/assets", { cache: "no-store" }), "key", { fresh: 0, live: true }, {}, "api"),
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("cached API waited for network")), 150); }),
  ]).finally(() => clearTimeout(timer));
  assert.equal(result.headers.get("x-fomo-from-cache"), "1");
  assert.deepEqual(await result.json(), [{ id: "stored" }]);
  console.log("PASS instant chat: cached first render, General/topic Activity wake, expired API cache with stalled network");
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
