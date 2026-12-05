import type {BotInput} from './algobots';
import type {Candle} from './types';

const cache=new Map<string,{at:number;rows:Candle[]}>();
let generation=0;

/** Existing authenticated market endpoint; never accepts a caller-controlled URL. */
export async function addBotContext(input:BotInput,signal:AbortSignal,load:typeof fetch=fetch):Promise<BotInput['body']> {
  const body={...input.body,bots:input.ids};
  const owner=generation;
  if(!input.ids.includes('test10')||body.seconds!==900||!body.source||!body.ticker)return body;
  const fetchTimeframe=async(interval:string)=>{
    const key=JSON.stringify([body.source,body.ticker,body.adjusted,interval,Math.floor(Date.now()/3600000)]);
    const saved=cache.get(key);
    if(saved&&Date.now()-saved.at<60000)return saved.rows;
    const query=new URLSearchParams({source:body.source!,ticker:body.ticker!,interval,limit:'300'});
    if(body.adjusted)query.set('backadjust','1');
    const response=await load('/api/klines?'+query,{signal});
    const value=await response.json();
    if(!response.ok||!Array.isArray(value.candles))throw new Error('Не получены старшие ТФ Элдера');
    const shift=body.source==='moex'?10800000-Number(value.serverTzOffsetMin||0)*60000:0;
    const seconds=interval==='240'?14400:3600,now=Date.now();
    const rows:Candle[]=value.candles.map((c:{timestamp:number;open:number;high:number;low:number;close:number;volume:number})=>
      ({t:(c.timestamp-shift)/1000,o:c.open,h:c.high,l:c.low,c:c.close,v:c.volume}))
      .filter((c:Candle)=>c.t*1000+seconds*1000<=now);
    if(signal.aborted||generation!==owner)throw new Error('Контекст счёта изменился');
    if(cache.size>30)cache.clear();cache.set(key,{at:Date.now(),rows});
    return rows;
  };
  const [fourHour,hourly]=await Promise.all([fetchTimeframe('240'),fetchTimeframe('60')]);
  return {...body,contexts:{fourHour,hourly}};
}

export function clearBotContext():void {generation++;cache.clear();}
