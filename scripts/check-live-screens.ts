/** Exercise actual screen loaders against changing server responses, without writing production data. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

type Node = { type?: string; props?: Record<string, any> };
function screen(path: string, answer: (url: string) => unknown) {
  let cursor = 0;
  const slots: any[] = [];
  let pending: Array<() => unknown> = [];
  let live: (() => unknown) | undefined;
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const events = new EventTarget();
  const react = {
    useState: (initial: any) => {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === "function" ? initial() : initial;
      return [slots[i], (next: any) => { slots[i] = typeof next === "function" ? next(slots[i]) : next; }];
    },
    useRef: (current: unknown) => { const i = cursor++; return slots[i] ??= { current }; },
    useMemo: (fn: () => unknown) => { cursor++; return fn(); },
    useCallback: (fn: unknown) => { cursor++; return fn; },
    useEffect: (fn: () => unknown, deps: unknown[] = []) => {
      const i = cursor++;
      const old = slots[i];
      if (!old || deps.some((value, j) => !Object.is(value, old.deps[j]))) {
        slots[i] = { deps }; pending.push(fn);
      }
    },
  };
  const mocks: Record<string, any> = {
    react,
    "react/jsx-runtime": { jsx: (type: string, props: unknown) => ({ type, props }), jsxs: (type: string, props: unknown) => ({ type, props }), Fragment: "fragment" },
    "@/lib/site-mode": { isTerminalSite: () => false },
    "@/lib/live-refresh": { useLiveRefresh: (fn: () => unknown, enabled = true) => { if (enabled) live = fn; } },
    "next-auth/react": { useSession: () => ({ data: { user: { id: "me", role: "OWNER", displayName: "Me" } }, status: "authenticated" }) },
    "@/lib/i18n/client": { useT: () => ({ t: (key: string) => key, locale: "ru" }) },
    "@/lib/outbox/useOutbox": { useOutboxItems: () => [], useOutboxAll: () => [], useOutboxSent: () => {} },
    "@/lib/outbox/outbox": { outboxUid: () => "me", OUTBOX_SENT_EVENT: "outbox-sent" },
    "@/lib/app-unread": { pickCommentToShow: () => null },
    "@/lib/format-message-time": { formatMessageTime: () => "12:00" },
  };
  const module = { exports: {} as { default: (props: any) => Node } };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../" + path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    module, exports: module.exports,
    require: (name: string) => mocks[name] ?? { __esModule: true, default: name },
    fetch: async (url: string, init?: RequestInit) => { requests.push({ url, init }); return { ok: true, json: async () => answer(url) }; },
    window: Object.assign(events, { location: { search: "", hash: "" } }),
    document: { getElementById: () => null },
    setTimeout: () => 0,
  });
  return {
    requests,
    render: async (props = {}) => {
      cursor = 0; pending = []; live = undefined;
      const node = module.exports.default(props);
      for (const effect of pending) effect();
      for (let i = 0; i < 12; i++) await Promise.resolve();
      return node;
    },
    refresh: async () => { assert.ok(live, "screen must register automatic refresh"); await live(); },
  };
}
function find(node: any, predicate: (node: Node) => boolean): Node | undefined {
  if (!node || typeof node !== "object") return;
  if (predicate(node)) return node;
  const children = node.props?.children;
  for (const child of Array.isArray(children) ? children.flat(Infinity) : [children]) {
    const found = find(child, predicate); if (found) return found;
  }
}

async function main() {
  let users = 394;
  const dash = screen("src/app/admin/page.tsx", () => ({ totalUsers: users, pendingUsers: 0, approvedUsers: users, bannedUsers: 0, totalIdeas: 2, ideasThisWeek: 1, totalRevenue: 0, history: {} }));
  await dash.render();
  let node = await dash.render();
  assert.ok(find(node, (n) => n.props?.children === 394));
  users = 396; await dash.refresh(); node = await dash.render();
  assert.ok(find(node, (n) => n.props?.children === 396), "394 -> 396 must render without reload");
  assert.ok(dash.requests.every((r) => r.init?.cache === "no-store"));

  let comments: any[] = [];
  const thread = screen("src/components/ideas/IdeaComments.tsx", (url) => url.endsWith("/comments") ? comments : { ids: [], likes: {}, marked: 0 });
  await thread.render({ ideaId: "idea-a" });
  node = await thread.render({ ideaId: "idea-a" });
  const composer = find(node, (n) => n.type === "@/components/shared/ComposerInput");
  assert.ok(composer); composer.props!.onChange("мой неотправленный ответ");
  comments = [{ id: "comment-1", text: "Новый чужой комментарий", createdAt: new Date().toISOString(), user: { id: "other", displayName: "Other", avatarUrl: null } }];
  await thread.refresh(); node = await thread.render({ ideaId: "idea-a" });
  assert.ok(find(node, (n) => n.props?.id === "comment-comment-1"), "new remote comment appears");
  assert.equal(find(node, (n) => n.type === "@/components/shared/ComposerInput")?.props?.value, "мой неотправленный ответ", "refresh must preserve unsent text");

  let config = { baseRating: 1, ideaWeight: 0.1, ideaBonusCap: 5, subscriberWeight: 0.1, likeWeight: 0.1, dislikeWeight: 0.1, inactivityPenalty: 0.1, inactivityThresholdDays: 30, paidTiers: [] };
  const rating = screen("src/app/admin/rating/page.tsx", () => config);
  await rating.render(); node = await rating.render();
  config = { ...config, baseRating: 3 };
  await rating.refresh(); node = await rating.render();
  assert.ok(find(node, (n) => n.type === "input" && n.props?.value === 3), "clean settings reflect a remote change");
  find(node, (n) => n.type === "input" && n.props?.value === 3)!.props!.onChange({ target: { value: "2" } });
  await rating.render();
  config = { ...config, baseRating: 4 };
  await rating.refresh(); node = await rating.render();
  assert.ok(find(node, (n) => n.type === "input" && n.props?.value === 2), "remote refresh must never overwrite an edited settings form");
  console.log("PASS real screens: dashboard 394 -> 396, remote comments, preserved composer/settings drafts, clean settings refresh, uncached reads");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
