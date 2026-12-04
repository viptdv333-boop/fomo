// Shared asset idea feed. Main mode keeps the board's normal viewer permissions;
// terminal mode proxies PUBLIC main-site previews without forwarding cookies or credentials.
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isTerminalSite } from "@/lib/site-mode";
import { GET as listIdeas } from "@/app/api/ideas/route";
import { ipOf, overLimit } from "@/lib/mem-rate-limit";
import {
  FOMO_CACHE_MS, FOMO_FAIL_CACHE_MS, FOMO_IDEAS_LIMIT, FOMO_ORIGIN, FOMO_TIMEOUT_MS,
  FOMO_UNAVAILABLE, TtlCache, boardUrl, cleanTicker, normalizeIdeas, type FomoIdeasAnswer,
} from "@/lib/fomo-ideas";
export const dynamic = "force-dynamic";
const cache = new TtlCache<FomoIdeasAnswer>();
const inflight = new Map<string, Promise<FomoIdeasAnswer>>();

function answer(data: unknown, page: number): FomoIdeasAnswer {
  const raw = data as { asset?: { slug?: string; name?: string }; totalPages?: number } | null;
  const n = normalizeIdeas(data);
  const slug = raw?.asset?.slug;
  const board = slug ? `${FOMO_ORIGIN}/feed?assetSlug=${encodeURIComponent(slug)}&utm_source=terminal&utm_medium=ideas` : boardUrl(null);
  return { ok: true, ...n, page, hasMore: typeof raw?.totalPages === 'number' && page < raw.totalPages,
    assetName: typeof raw?.asset?.name === 'string' ? raw.asset.name : '', boardUrl: board };
}

export async function GET(request: NextRequest) {
  const terminal = isTerminalSite();
  if (terminal && !(await auth())?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (overLimit(`asset-ideas:${ipOf(request)}`, 120)) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  const sp = request.nextUrl.searchParams, ticker = cleanTicker(sp.get('ticker'));
  const altRaw = sp.get('alt'), alt = altRaw ? cleanTicker(altRaw) : null, source = sp.get('source') ?? '';
  const pageRaw = Number(sp.get('page') ?? 1);
  if (!ticker || (altRaw && !alt) || !Number.isInteger(pageRaw) || pageRaw < 1 || pageRaw > 1000 ||
      !/^(?:moex|bybit|binance|forex|instaforex|yahoo|fmp|databento|twelvedata)?$/.test(source)) return NextResponse.json({ error: 'Invalid instrument' }, { status: 400 });
  const qs = new URLSearchParams({ assetTicker: ticker, source, limit: String(FOMO_IDEAS_LIMIT), page: String(pageRaw) });
  if (alt) qs.set('alt', alt);
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!terminal) {
    // No self-HTTP request and no shared cache of permission-dependent cards.
    const response = await listIdeas(new NextRequest(`${FOMO_ORIGIN}/api/ideas?${qs}`));
    if (!response.ok) return NextResponse.json(FOMO_UNAVAILABLE, { status: response.status, headers });
    return NextResponse.json(answer(await response.json(), pageRaw), { headers });
  }
  const key = qs.toString(), hit = cache.get(key, Date.now());
  if (hit && !(sp.get('refresh') === '1' && !hit.ok)) return NextResponse.json(hit, { headers });
  let load = inflight.get(key);
  if (!load) {
    load = (async () => {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), FOMO_TIMEOUT_MS);
      try {
        const response = await fetch(`${FOMO_ORIGIN}/api/ideas?${qs}`, { signal: ctl.signal, cache: 'no-store', credentials: 'omit',
          headers: { Accept: 'application/json', 'User-Agent': 'FOMO-Terminal/1' } });
        if (!response.ok) return FOMO_UNAVAILABLE;
        return answer(await response.json(), pageRaw);
      } catch { return FOMO_UNAVAILABLE; } finally { clearTimeout(timer); }
    })().then(result => { cache.set(key, result, result.ok ? FOMO_CACHE_MS : FOMO_FAIL_CACHE_MS, Date.now()); return result; })
      .finally(() => inflight.delete(key));
    inflight.set(key, load);
  }
  return NextResponse.json(await load, { headers });
}
