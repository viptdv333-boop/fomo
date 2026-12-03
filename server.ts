import { createServer, IncomingMessage, ServerResponse } from "http";
import { URL } from "url";
import next from "next";
import { initSocket } from "./server/socket";
import { createReadStream, statSync, existsSync } from "fs";
import { pipeline } from "stream";
import path from "path";
import { routeAllowed, siteMode } from "./src/lib/site-mode";
import { marketApiAllowed } from "./server/market-api";

const dev = process.env.NODE_ENV !== "production";
const marketApi = process.env.FOMO_MARKET_API === "1";
const hostname = marketApi ? "127.0.0.1" : dev ? "localhost" : "0.0.0.0";
const port = parseInt(process.env.PORT || "3000", 10);

const app = next({ dev, hostname, port });
const handler = app.getRequestHandler();

const MIME_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".pdf": "application/pdf",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
};

function serveUploads(req: IncomingMessage, res: ServerResponse): boolean {
  const rawUrl = req.url || "";
  if (!rawUrl.startsWith("/uploads/")) return false;

  // Strip query string before resolving path
  const urlPath = rawUrl.split("?")[0];

  // Prevent directory traversal
  const decoded = decodeURIComponent(urlPath);
  if (decoded.includes("..") || decoded.includes("\\")) {
    res.writeHead(403);
    res.end("Forbidden");
    return true;
  }

  const filePath = path.join(process.cwd(), "public", decoded);

  try {
    if (!existsSync(filePath)) {
      console.log(`[uploads] 404: ${filePath}`);
      res.writeHead(404);
      res.end("Not Found");
      return true;
    }

    const stat = statSync(filePath);
    if (!stat.isFile()) {
      res.writeHead(404);
      res.end("Not Found");
      return true;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";

    // Range support: without it browsers cannot seek in a video, and Safari/iOS
    // refuses to play a video that is served without byte ranges at all.
    const baseHeaders = {
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=31536000, immutable",
    };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (range && (range[1] || range[2])) {
      let start = range[1] ? parseInt(range[1], 10) : stat.size - parseInt(range[2], 10);
      let end = range[1] && range[2] ? parseInt(range[2], 10) : stat.size - 1;
      start = Math.max(0, start);
      end = Math.min(end, stat.size - 1);
      if (start > end || start >= stat.size) {
        res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
        res.end();
        return true;
      }
      res.writeHead(206, {
        ...baseHeaders,
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Content-Length": end - start + 1,
      });
      // pipeline (not .pipe) closes the file when the browser drops the request: a player seeking in a big video aborts ranges all the time
      pipeline(createReadStream(filePath, { start, end }), res, () => {});
      return true;
    }

    res.writeHead(200, { ...baseHeaders, "Content-Length": stat.size });
    pipeline(createReadStream(filePath), res, () => {});
    return true;
  } catch (err) {
    console.error(`[uploads] Error serving ${filePath}:`, err);
    res.writeHead(500);
    res.end("Internal Server Error");
    return true;
  }
}

// terminal.fomo.spot (SITE_MODE=terminal): only the APIs of the terminal, the calendar, the notifications and the account exist.
// The page allowlist lives in the middleware; every /api request, also the ones the middleware does not see, is checked here.
const TERMINAL_SITE = siteMode() === "terminal";

function closedApi(req: IncomingMessage, res: ServerResponse): boolean {
  if (!TERMINAL_SITE) return false;
  const rawUrl = req.url || "";
  if (!rawUrl.startsWith("/api/")) return false;
  let pathname = rawUrl.split("?")[0];
  try {
    pathname = decodeURIComponent(pathname);
  } catch {
    // keep the raw path: routeAllowed refuses odd ones
  }
  if (routeAllowed("terminal", pathname, true)) return false;
  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify({ error: "Not found" }));
  return true;
}

app.prepare().then(() => {
  const httpServer = createServer((req, res) => {
    if (marketApi && !marketApiAllowed(req.method, req.url)) {
      res.writeHead(404, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: "Not found" }));
      return;
    }
    // Serve uploaded files directly (not through Next.js)
    if (serveUploads(req, res)) return;
    if (closedApi(req, res)) return;
    handler(req, res);
  });

  // Node cuts a request that has not arrived completely within 5 minutes by default; a 500 MB video upload (/api/upload/stream) on a slow link
  // takes longer. Raised to 2 hours; a stalled sender is cut by the route itself (idle timeout), header slowloris by headersTimeout.
  httpServer.requestTimeout = 2 * 60 * 60 * 1000;

  // The market worker shares this site's auth/database but starts no socket,
  // notification, subscription or reminder jobs. Those have one owner only.
  if (!marketApi) initSocket(httpServer);

  httpServer.listen(port, hostname, () => {
    console.log(`> Ready on http://${hostname}:${port}`);
  });
});
