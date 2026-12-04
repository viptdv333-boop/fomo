import assert from 'node:assert/strict';
import { ideaAssetQuery, ideaAssetFilter } from '../src/lib/idea-asset';
import { cleanTicker, normalizeIdeas } from '../src/lib/fomo-ideas';
let checks = 0;
const eq = (a: unknown, b: unknown) => { assert.deepEqual(a, b); checks++; };
for (const [ticker, source, expected] of [
  ['BTC1!', 'moex', 'BTCUSDT'], ['BTZ6', 'moex', 'BTCF'], ['BTC-12.26', 'moex', 'BTCUSDT'],
  ['BTCUSDT.P', 'bybit', 'BTCF'], ['BTC-26DEC26', 'bybit', 'BTCUSDT'], ['BTCUSDZ26.I', 'bybit', 'BTCF'],
  ['BTCUSDT_261225', 'binance', 'BTCF'], ['ETHUSDC.P', 'bybit', 'ETH'],
  ['GOLD1!', 'moex', 'XAUUSD'], ['GNZ6', 'moex', 'XAUUSD'], ['XAUUSD', 'instaforex', 'GLDRUBF'], ['GCZ6', 'databento', 'GOLD'],
  ['PLD1!', 'moex', 'XPDUSD'], ['PDZ6', 'moex', 'PLD'], ['XAGUSD', 'forex', 'SILV'],
  ['BR1!', 'moex', 'BRENT'], ['BRZ6', 'moex', 'BZ=F'], ['NG2!', 'moex', 'NG=F'],
  ['SBRF1!', 'moex', 'SBER'], ['SRZ6', 'moex', 'SBER'], ['GZZ6', 'moex', 'GAZP'],
  ['APPF1!', 'moex', 'AAPL'], ['Si1!', 'moex', 'USDRUB'], ['NASD1!', 'moex', '^NDX'],
] as const) { const q = ideaAssetQuery(ticker, source); assert(q.aliases.includes(expected), `${ticker} lacks ${expected}`); checks++; }
eq(ideaAssetQuery('T', 'moex').sources, ['moex']);
assert(!ideaAssetQuery('T', 'yahoo').sources!.includes('moex')); checks++;
assert(!ideaAssetQuery('BR1!', 'moex').aliases.includes('BRK.B')); checks++;
assert(!ideaAssetQuery('BTC1!', 'moex').aliases.includes('WBTC')); checks++;
assert(!ideaAssetQuery('NG1!', 'moex').aliases.includes('GAZP')); checks++;
eq(ideaAssetQuery('BTC1!', 'moex').sources, undefined);
eq(ideaAssetQuery('MIXUSDT', 'bybit').sources, ['bybit','binance']);
assert(!ideaAssetQuery('APPF', 'yahoo').aliases.includes('AAPL')); checks++;
eq(ideaAssetQuery('APPF1!', 'moex').preferredShare, 'AAPL');
eq(ideaAssetQuery('BR1!', 'moex').assetSlugs, ['oil','brent']);
eq(ideaAssetFilter([{ id:'spot',asset:{slug:'bitcoin',name:'Bitcoin'} },{id:'future',asset:{slug:'bitcoin',name:'Bitcoin'}},{id:'old',asset:null}]),{slugs:['bitcoin'],ids:['old'],name:'Bitcoin',slug:'bitcoin'});
eq(ideaAssetFilter([]),null);
eq(['BTC1!','^NDX','GC=F','BTCUSDT.P','NG2!'].map(cleanTicker),['BTC1!','^NDX','GC=F','BTCUSDT.P','NG2!']);
eq(['../evil','https://evil','a b','', 'A'.repeat(21)].map(cleanTicker),[null,null,null,null,null]);
const result = normalizeIdeas({ data:[{id:'i1',title:'Gold',preview:'Some\npreview',isPaid:true,editedAt:'2026-12-04T00:00:00Z',author:{displayName:'Alice',avatarUrl:'/uploads/alice.jpg'}},{id:'../evil',title:'Bad'}],total:7 });
eq(result.count,7); eq(result.ideas.length,1); eq(result.ideas[0].preview,'Some preview'); eq(result.ideas[0].url,'https://fomo.spot/ideas/i1');
eq(result.ideas[0].authorAvatar,'https://fomo.spot/uploads/alice.jpg'); eq(result.ideas[0].isPaid,true);
eq(normalizeIdeas({ data:[{id:'i2',title:'Safe',author:{avatarUrl:'https://evil.test/track'}}] }).ideas[0].authorAvatar,undefined);
console.log(`PASS asset ideas: ${checks} underlying, market separation, validation and preview assertions`);
