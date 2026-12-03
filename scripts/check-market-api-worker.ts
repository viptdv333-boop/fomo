/** Exercise the real server bootstrap in both roles without sockets, jobs or a database. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { marketApiAllowed } from '../server/market-api';
const require = createRequire(import.meta.url);
const code = ts.transpileModule(readFileSync(new URL('../server.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
async function boot(worker: boolean) {
 let handler: any, jobs = 0, calls = 0, options: any, bind: any;
 const server: any = { listen: (...args: any[]) => { bind = args; } };
 const nextHandler = (_req: any, res: any) => { calls++; res.end('market response'); };
 const mod = { exports: {} };
 const mocks: Record<string, unknown> = {
  http: { createServer: (fn: any) => { handler = fn; return server; } },
  next: (opts: any) => { options = opts; return { prepare: async () => {}, getRequestHandler: () => nextHandler }; },
  './server/socket': { initSocket: () => { jobs++; } },
  './server/market-api': { marketApiAllowed },
  './src/lib/site-mode': { siteMode: () => 'main', routeAllowed: () => true },
 };
 vm.runInNewContext(code, { module: mod, exports: mod.exports, require: (id: string) => mocks[id] ?? require(id), process: { env: { NODE_ENV: 'production', PORT: worker ? '3101' : '3000', FOMO_MARKET_API: worker ? '1' : '' }, cwd: () => '/opt/fomo' }, console: { log() {}, error() {} } });
 await new Promise(setImmediate);
 assert.equal(jobs, worker ? 0 : 1, 'Only the main server owns sockets and scheduled jobs');
 assert.equal(options.hostname, worker ? '127.0.0.1' : '0.0.0.0');
 assert.equal(bind[0], worker ? 3101 : 3000);
  assert.equal(bind[1], worker ? '127.0.0.1' : '0.0.0.0', 'HTTP socket binds to the intended interface');
 const request = (method: string, url: string) => { let status = 200; const res = { writeHead(n: number) { status = n; }, end() {} }; handler({ method, url, headers: {} }, res); return status; };
 assert.equal(request('GET', '/api/quotes?symbols=BR'), 200);
 assert.equal(request('POST', '/api/orderflow'), 200);
 assert.equal(request('HEAD', '/api/version'), 200);
 if (worker) { const before = calls; for (const [method, path] of [['PUT', '/api/terminal/userdata'], ['POST', '/api/messages'], ['GET', '/uploads/file'], ['GET', '/api/quotes/../messages']]) assert.equal(request(method, path), 404); assert.equal(calls, before); }
 else assert.equal(request('GET', '/api/terminal/userdata'), 200);
}
async function main() {
 await boot(false); await boot(true);
 console.log('Main/market server roles: existing Next handler retained; market worker loopback/read-only; socket/jobs have one owner PASS.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
