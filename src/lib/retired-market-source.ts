/** Data-only migration of saved identities. No requests or adapter for the retired feed. */
import { parseFxSymbol } from "./forex-meta";

const FUTURES: Record<string,string> = {
  "CLUSD": "CL=F",
  "BZUSD": "BZ=F",
  "NGUSD": "NG=F",
  "HOUSD": "HO=F",
  "RBUSD": "RB=F",
  "GCUSD": "GC=F",
  "MGCUSD": "MGC=F",
  "SIUSD": "SI=F",
  "SILUSD": "SIL=F",
  "HGUSD": "HG=F",
  "PLUSD": "PL=F",
  "PAUSD": "PA=F",
  "ALIUSD": "ALI=F",
  "ESUSD": "ES=F",
  "NQUSD": "NQ=F",
  "YMUSD": "YM=F",
  "RTYUSD": "RTY=F",
  "ZTUSD": "ZT=F",
  "ZFUSD": "ZF=F",
  "ZNUSD": "ZN=F",
  "ZBUSD": "ZB=F",
  "ZQUSD": "ZQ=F",
  "DXUSD": "DX=F",
  "ZCUSX": "ZC=F",
  "ZSUSX": "ZS=F",
  "ZMUSD": "ZM=F",
  "ZLUSX": "ZL=F",
  "ZOUSX": "ZO=F",
  "ZRUSD": "ZR=F",
  "KEUSX": "KE=F",
  "SBUSX": "SB=F",
  "CCUSD": "CC=F",
  "KCUSX": "KC=F",
  "CTUSX": "CT=F",
  "OJUSX": "OJ=F",
  "LBUSD": "LB=F",
  "LEUSX": "LE=F",
  "GFUSX": "GF=F",
  "HEUSX": "HE=F",
  "DCUSD": "DC=F",
  "CL": "CL=F",
  "BZ": "BZ=F",
  "NG": "NG=F",
  "HO": "HO=F",
  "RB": "RB=F",
  "GC": "GC=F",
  "MGC": "MGC=F",
  "SI": "SI=F",
  "SIL": "SIL=F",
  "HG": "HG=F",
  "PL": "PL=F",
  "PA": "PA=F",
  "ALI": "ALI=F",
  "ES": "ES=F",
  "NQ": "NQ=F",
  "YM": "YM=F",
  "RTY": "RTY=F",
  "ZT": "ZT=F",
  "ZF": "ZF=F",
  "ZN": "ZN=F",
  "ZB": "ZB=F",
  "ZQ": "ZQ=F",
  "DX": "DX=F",
  "ZC": "ZC=F",
  "ZS": "ZS=F",
  "ZM": "ZM=F",
  "ZL": "ZL=F",
  "ZO": "ZO=F",
  "ZR": "ZR=F",
  "KE": "KE=F",
  "SB": "SB=F",
  "CC": "CC=F",
  "KC": "KC=F",
  "CT": "CT=F",
  "OJ": "OJ=F",
  "LB": "LB=F",
  "LE": "LE=F",
  "GF": "GF=F",
  "HE": "HE=F",
  "DC": "DC=F",
  "WTIUSD": "CL=F",
  "BRTUSD": "BZ=F",
  "XCUUSD": "HG=F",
  "XPTUSD": "PL=F"
};

export function migratedMarketIdentity(source: string, symbol: string): {source:string;symbol:string} {
  if (source !== "fmp") return {source,symbol};
  const id=symbol.toUpperCase();
  if (id === "XPDUSD") return {source:"instaforex",symbol:id};
  if (parseFxSymbol(id)) return {source:"forex",symbol:id};
  return {source:"yahoo",symbol:FUTURES[id] ?? symbol};
}

/** Keys keep the suffix (interval/window id) when a saved instrument moves provider. */
export function migratedMarketKey(key: string): string {
  return key.replace(/fmp([:|])([^:|]+)/g, (_all,sep,symbol) => {
    const next=migratedMarketIdentity("fmp",symbol);
    return `${next.source}${sep}${next.symbol}`;
  });
}

export function previousMarketKeys(key: string): string[] {
  const out=new Set([key]);
  const match=/(yahoo|forex|instaforex)([:|])([^:|]+)/.exec(key);
  if(!match) return [...out];
  for(const symbol of new Set([...Object.keys(FUTURES),match[3]])) {
    const next=migratedMarketIdentity("fmp",symbol);
    if(next.source===match[1] && next.symbol===match[3]) out.add(key.replace(match[0],`fmp${match[2]}${symbol}`));
  }
  return [...out];
}

/** Convert only explicit identities and identity keys; prices, drawings and user text are untouched. */
export function migrateMarketData<T>(value: T): T {
  function visit(v: unknown, depth: number): unknown {
    if (depth>40) return v;
    if (Array.isArray(v)) return v.map(x=>visit(x,depth+1));
    if (typeof v === "string") {
      if (/^[{[]/.test(v)) {
        try { return JSON.stringify(visit(JSON.parse(v),depth+1)); } catch { return v; }
      }
      return /^(?:fmp[:|])/.test(v) ? migratedMarketKey(v) : v;
    }
    if (!v || typeof v !== "object") return v;
    if (Object.getPrototypeOf(v)!==Object.prototype && Object.getPrototypeOf(v)!==null) return v;
    const out: Record<string,unknown> = Object.fromEntries(Object.entries(v).map(([k,x])=>[migratedMarketKey(k),visit(x,depth+1)]));
    for (const [src,keys] of [["source",["dataTicker","secid","symbol","ticker"]],["dataSource",["dataTicker"]],["src",["tk"]]] as const) {
      if(out[src]!=="fmp") continue;
      const field=keys.find(k=>typeof out[k]==="string");
      if(!field) continue;
      const next=migratedMarketIdentity("fmp",out[field] as string);
      out[src]=next.source;out[field]=next.symbol;
    }
    return out;
  }
  return visit(value,0) as T;
}

/** Local copies are migrated before any chart/watchlist loader runs. Never overwrite an existing current-provider drawing. */
export function migrateMarketStorage(storage: Storage): void {
  try {
    const keys=Array.from({length:storage.length},(_,i)=>storage.key(i)).filter((k):k is string=>!!k && k.startsWith("fomo-"));
    for(const key of keys) {
      const raw=storage.getItem(key); if(raw===null) continue;
      let next=raw;
      try { next=JSON.stringify(migrateMarketData(JSON.parse(raw))); } catch {}
      const target=migratedMarketKey(key);
      if(target===key) { if(next!==raw) storage.setItem(key,next); }
      else if(storage.getItem(target)===null) storage.setItem(target,next);
    }
  } catch { /* private browsing / full storage: existing data stays intact */ }
}
