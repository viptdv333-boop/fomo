/** A stalled account request must not delay the local terminal selection. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../src/app/(main)/terminal/page.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("page.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const page = ast.statements.find((n): n is ts.FunctionDeclaration => ts.isFunctionDeclaration(n) && n.name?.text === "TerminalPage")!;
const effect = page.body!.statements.find((n) => ts.isExpressionStatement(n) && ts.isCallExpression(n.expression) && n.getText(ast).includes("const revision=selectionRevision.current")) as ts.ExpressionStatement;
const call = effect.expression as ts.CallExpression;
assert.equal(call.expression.getText(ast), "useLayoutEffect", "restore must precede first paint");
const selected = { source: "bybit", dataTicker: "BTCUSDT", name: "Bitcoin" };
let current: unknown = null;
let syncStarted = false;
const ctx = vm.createContext({
  selectionRevision: { current: 0 },
  instrumentFromUrl: () => selected,
  setSelected: (fn: (old: unknown) => unknown) => { current = fn(current); },
  getLastChannel: () => ({ start: () => { syncStarted = true; return new Promise(() => {}); } }),
  withTimeout: () => new Promise(() => {}),
});
vm.runInContext(ts.transpileModule(`(${call.arguments[0].getText(ast)})()`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, ctx);
assert.equal(syncStarted, true);
assert.equal(current, selected, "cached instrument is selected while account sync is still pending");
console.log("PASS terminal first paint: local BTCUSDT restored before stalled account synchronization");
