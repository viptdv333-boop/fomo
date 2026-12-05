/** Read-only broker calendars, on this requester's data keys. Never orders. */
import {tinkoffToken,keyId} from './data/moex-keys';
import {ruCaFetch} from './algopack-tls';
import {frontSecid} from './moex-contracts';

type Day=Record<string,unknown>;
const cache=new Map<string,{at:number;value:Record<string,Day>}>();
const API='https://invest-public-api.tinkoff.ru/rest/tinkoff.public.invest.api.contract.v1.InstrumentsService/';

export async function botSessions(input:{source?:string;ticker?:string;bots?:string[];bars:{t:number}[]},load:typeof fetch=ruCaFetch):Promise<Record<string,Day>> {
  if(!input.bots?.some(id=>id==='test7'||id==='test8')||input.source!=='moex'||!input.ticker||!input.bars.length)return {};
  const token=tinkoffToken();
  if(!token)return {};
  const first=new Date((input.bars[0].t+10800)*1000).toISOString().slice(0,10);
  const last=new Date((input.bars.at(-1)!.t+10800)*1000).toISOString().slice(0,10);
  const key=JSON.stringify([keyId(token),input.ticker,first,last]);
  const prior=cache.get(key);if(prior&&Date.now()-prior.at<300000)return prior.value;
  const post=async(method:'Futures'|'TradingSchedules',body:unknown)=>{
    const response=await load(API+method,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw new Error('Календарь торгов недоступен');
    return response.json();
  };
  try {
    const ticker=(await frontSecid(input.ticker))||input.ticker;
    // Catalogue data is cached independently of the requested calendar window.
    const catalogueKey='catalogue:'+keyId(token);
    const saved=cache.get(catalogueKey);
    const instruments=saved&&Date.now()-saved.at<3600000?saved.value:await post('Futures',{instrumentStatus:'INSTRUMENT_STATUS_BASE'});
    if(!saved||instruments!==saved.value)cache.set(catalogueKey,{at:Date.now(),value:instruments});
    const instrument=(instruments as {instruments?:{ticker:string;exchange:string}[]}).instruments?.find(v=>v.ticker.toUpperCase()===ticker.toUpperCase());
    if(!instrument?.exchange)return {};
    const to=new Date(last+'T00:00:00Z');to.setUTCDate(to.getUTCDate()+1);
    const schedules=await post('TradingSchedules',{exchange:instrument.exchange,from:first+'T00:00:00Z',to:to.toISOString()});
    const value:Record<string,Day>={};
    for(const venue of schedules.exchanges||[])if(String(venue.exchange).toLowerCase()===instrument.exchange.toLowerCase()){
      for(const day of venue.days||[])if(typeof day.date==='string')value[day.date.slice(0,10)]=day;
    }
    if(cache.size>=40)cache.clear();cache.set(key,{at:Date.now(),value});return value;
  }catch{return {};}
}
