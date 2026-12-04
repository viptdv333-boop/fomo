import { prisma } from './prisma';
import { ideaAssetFilter, ideaAssetQuery } from './idea-asset';
import { TtlCache } from './fomo-ideas';

const cache = new TtlCache<ReturnType<typeof ideaAssetFilter>>(500);
const inflight = new Map<string, Promise<ReturnType<typeof ideaAssetFilter>>>();

/** Only public identity metadata is cached. Idea cards always retain the viewer's existing access checks. */
export async function resolveIdeaAsset(ticker: string, source: string, alt?: string | null) {
  const key = `${source}|${ticker}|${alt ?? ''}`;
  const hit = cache.get(key, Date.now());
  if (hit !== undefined) return hit;
  const busy = inflight.get(key); if (busy) return busy;
  const load = async () => {
    const find = async (input: string, alternative?: string | null) => {
      const { aliases, sources, preferredShare, assetSlugs } = ideaAssetQuery(input, source, alternative);
      const rows = await prisma.instrument.findMany({
        where: { AND: [
          { OR: [{ ticker: { in: aliases, mode: 'insensitive' as const } }, { dataTicker: { in: aliases, mode: 'insensitive' as const } }] },
          ...(sources ? [{ OR: [{ dataSource: { in: sources } }, ...(!sources.includes('bybit') && !aliases.some(a => a.length === 1) ? [{ dataSource: null }] : [])] }] : []),
        ] },
        select: { id: true, ticker: true, dataTicker: true, dataSource: true, asset: { select: { slug: true, name: true } } }, take: 100,
      });
      const spellings = [input, alternative].filter(Boolean).map(v => v!.toUpperCase());
      // APPF is Apple's MOEX future, but also an unrelated US company's share ticker.
      const eligible = preferredShare ? rows.filter(row => [row.ticker, row.dataTicker].includes(preferredShare) || row.dataSource === 'moex') : rows;
      const exact = eligible.filter(row => row.dataSource === source && [row.ticker, row.dataTicker].some(v => v && spellings.includes(v.toUpperCase())));
      const slugs = exact.length ? exact.flatMap(row => row.asset ? [row.asset.slug] : []) : assetSlugs;
      return slugs?.length ? eligible.filter(row => row.asset ? slugs.includes(row.asset.slug) : !['yahoo','fmp','twelvedata'].includes(row.dataSource ?? '')) : eligible;
    };
    let rows = await find(ticker);
    if (!rows.length && alt && alt !== ticker) rows = await find(alt);
    // Exact exchange metadata resolves uncommon/dated FORTS contracts without unsafe prefix guessing.
    if (!rows.length && source === 'moex') {
      const { getFortsFamilies, findFamily } = await import('./moex-contracts');
      const families = await getFortsFamilies();
      const family = findFamily(families, ticker, true) ?? (alt ? findFamily(families, alt, true) : null);
      if (family) rows = await find(family.asset);
    }
    const result = ideaAssetFilter(rows);
    cache.set(key, result, result ? 300_000 : 15_000, Date.now());
    return result;
  };
  const promise = load().finally(() => inflight.delete(key)); inflight.set(key, promise); return promise;
}
