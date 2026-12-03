/** Read-only market endpoints that may run outside the page/chat process. */
const READS = new Set([
  "/api/version", "/api/quote", "/api/quotes", "/api/klines",
  "/api/orderbook", "/api/continuous-rolls",
]);

export function marketApiAllowed(method: string | undefined, url: string | undefined): boolean {
  const path = (url || "").split("?")[0];
  if (method === "GET" || method === "HEAD") return READS.has(path);
  return method === "POST" && path === "/api/orderflow";
}
