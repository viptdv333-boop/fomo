/** Exact underlying aliases, never substring search (BR must not match BRK.B, BTC must not match WBTC). */
import { STOCK_FUTURES, US_STOCK_FUTURES } from './instrument-family';

const GROUPS = [
  ['BTC', 'BTCF', 'BT', 'BTCUSDT', 'BTCUSDC', 'BTCUSD', 'BTCPERP'],
  ['ETH', 'ETHF', 'ET', 'ETHUSDT', 'ETHUSDC', 'ETHUSD', 'ETHPERP'],
  ['SOL', 'SOLUSDT', 'SOLUSDC', 'SOLUSD'], ['XRP', 'XRPUSDT', 'XRPUSDC', 'XRPUSD'], ['TRX', 'TRXUSDT', 'TRXUSDC', 'TRXUSD'],
  ['GOLD', 'GOLDM', 'GL', 'GLDRUBF', 'XAUUSD', 'GC', 'GD', 'GN', 'GC=F'],
  ['SILV', 'SILVM', 'SL', 'SLVRUBF', 'XAGUSD', 'SI=F', 'SV'],
  ['PLD', 'PLDM', 'XPDUSD', 'PALLADIUM', 'PA=F', 'PD'],
  ['PLT', 'PLTM', 'XPTUSD', 'PLATINUM', 'PL=F', 'PT'],
  ['BR', 'BRM', 'BRN', 'BRENT', 'BZ=F', 'BZUSD'],
  ['WTI', 'CL', 'CL=F', 'CLUSD'], ['NG', 'NGM', 'NATGAS', 'NG=F'],
  ['COPPER', 'XCUUSD', 'HG', 'HG=F', 'CU', 'CE'],
  ['COCOA', 'CC', 'CC=F'], ['COFFEE', 'KC', 'KC=F'], ['SUGAR', 'SUGR', 'SB', 'SB=F'],
  ['WHEAT', 'ZW', 'ZW=F'], ['CORN', 'ZC', 'ZC=F'], ['SOY', 'ZS', 'ZS=F'],
  ['IMOEX', 'IMOEXF', 'MIX', 'MXI', 'MX'], ['RTS', 'RTSM', 'RI'],
  ['NASD', 'NASDAQ100', 'US100', 'NQ', 'NQ=F', '^NDX', 'NA'],
  ['SPYF', 'SP500', 'US500', 'ES', 'ES=F', '^GSPC', 'SF'],
  ['USDRUB', 'SI', 'USDM'], ['EURRUB', 'EU', 'EURM'], ['CNYRUB', 'CNY'], ['EURUSD', 'ED'],
];
const STOCK_PREFIX: Record<string, string> = { SR:'SBRF', GZ:'GAZR', LK:'LKOH', RN:'ROSN', GM:'GMKN', VB:'VTBR', MG:'MGNT', AF:'AFLT', AL:'ALRS' };
const sourcesUS = ['yahoo', 'instaforex', 'forex', 'fmp', 'databento', 'twelvedata'];
const ASSET_SLUGS: Record<string, string[]> = {
  BTC:['bitcoin','btc'], ETH:['ethereum','eth'], SOL:['solana','sol'], XRP:['xrp','ripple'], TRX:['tron','trx'],
  GOLD:['gold'], SILV:['silver'], PLD:['palladium'], PLT:['platinum'], BR:['oil','brent'], WTI:['wti'], NG:['gas','natural-gas'],
  COPPER:['copper'], COCOA:['cocoa'], COFFEE:['coffee'], SUGAR:['sugar'], WHEAT:['wheat'], CORN:['corn'], SOY:['soy','soybeans'],
};

export interface IdeaAssetQuery { aliases: string[]; sources?: string[]; preferredShare?: string; assetSlugs?: string[] }
export function ideaAssetQuery(ticker: string, source = '', alt?: string | null): IdeaAssetQuery {
  const raw = [...new Set([ticker, alt].filter((v): v is string => !!v).map(v => v.trim().toUpperCase()))];
  const aliases = new Set(raw);
  let shared = false, stock = false, preferredShare: string | undefined, assetSlugs: string[] | undefined;
  const cryptoVenue = source === 'bybit' || source === 'binance';
  for (const spelling of raw) {
    let base = spelling.replace(/^#/, '').replace(/\.(?:P|I)$/i, '').replace(/\d+!$/, '').replace(/\.F$/, '');
    const dated = base.replace(/-\d{1,2}\.\d{2,4}$/, '').replace(/[FGHJKMNQUVXZ]\d{1,2}$/, '');
    if (source === 'moex' || source === 'databento' || GROUPS.some(g => g.includes(dated))) base = dated;
    if (source === 'bybit' || source === 'binance') {
      base = base.replace(/_\d{6,8}$/, '').replace(/-\d{1,2}[A-Z]{3}\d{2}$/, '').replace(/(USD)[FGHJKMNQUVXZ]\d{2}$/, '$1').replace(/PERP$/, '');
      base = base.replace(/(?:USDT|USDC|USD|BTC|ETH|BNB)$/, '') || base;
      // Exchange contract multipliers represent the same token, not a separate underlying.
      base = base.replace(/^1000(?=[A-Z])/, '');
      for (const suffix of ['', 'USDT', 'USDC', 'USD']) aliases.add(base + suffix);
      shared = true;
    }
    aliases.add(base);
    const cryptoRoots = ['BTC', 'ETH', 'SOL', 'XRP', 'TRX'];
    const group = GROUPS.find(g => g.includes(base) && (!cryptoVenue || cryptoRoots.includes(g[0])) &&
      (source !== 'yahoo' || /[=!^]/.test(spelling)));
    if (group) { group.forEach(v => aliases.add(v)); shared = true; assetSlugs = ASSET_SLUGS[group[0]]; }
    const underlying = STOCK_PREFIX[base] ?? base;
    for (const [share, future] of Object.entries(STOCK_FUTURES)) {
      if (share === underlying || future === underlying) { aliases.add(share); aliases.add(future); stock = true; }
    }
    for (const [share, future] of Object.entries(US_STOCK_FUTURES)) {
      if (share === underlying || (source === 'moex' && future === underlying)) {
        aliases.add(share); aliases.add(future); preferredShare = share;
      }
    }
  }
  // Equal company tickers on different markets are not the same asset (MOEX T vs NYSE T).
  const scoped = !shared || stock;
  const knownCrypto = GROUPS.slice(0, 5).some(g => g.some(a => aliases.has(a)));
  return { aliases: [...aliases].slice(0, 60), preferredShare, assetSlugs,
    sources: preferredShare ? ['moex', ...sourcesUS] : cryptoVenue && !knownCrypto ? ['bybit', 'binance'] : scoped && source ? source === 'moex' ? ['moex'] : sourcesUS.includes(source) ? sourcesUS : [source] : undefined };
}

export interface IdeaAssetRow { id: string; asset: { slug: string; name: string } | null }
export function ideaAssetFilter(rows: IdeaAssetRow[]) {
  const slugs = [...new Set(rows.flatMap(row => row.asset ? [row.asset.slug] : []))];
  const ids = rows.filter(row => !row.asset).map(row => row.id);
  if (!slugs.length && !ids.length) return null;
  return { slugs, ids, name: rows.find(row => row.asset)?.asset?.name ?? '', slug: slugs[0] ?? null };
}
