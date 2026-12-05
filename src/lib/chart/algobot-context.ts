import type {BotInput} from './algobots';
import type {Candle} from './types';
import {ELDER_DEFAULTS,elderConfigError,elderSeconds,elderTfLabel,type ElderTimeframe} from './elder-config';

const cache=new Map<string,{at:number;rows:Candle[]}>();
let generation=0;

/** Existing authenticated market endpoint; never accepts a caller-controlled URL. */
export async function addBotContext(input:BotInput,signal:AbortSignal,load:typeof fetch=fetch):Promise<BotInput['body']> {
  const body={...input.body,bots:input.ids};
  const owner=generation;
  if(!input.ids.includes('test10')||!body.source||!body.ticker)return body;
  const config=body.elder??ELDER_DEFAULTS,error=elderConfigError(config);
  if(error)throw new Error(error);
  const fetchTimeframe=async(interval:string)=>{
    const seconds=elderSeconds(interval as ElderTimeframe);
    const key=JSON.stringify([body.source,body.ticker,body.adjusted,interval,Math.floor(Date.now()/(seconds*1000))]);
    const saved=cache.get(key);
    if(saved&&Date.now()-saved.at<60000)return saved.rows;
    const query=new URLSearchParams({source:body.source!,ticker:body.ticker!,interval,limit:'600'});
    if(body.adjusted)query.set('backadjust','1');
    const response=await load('/api/klines?'+query,{signal});
    const value=await response.json();
    if(!response.ok||!Array.isArray(value.candles))throw new Error(`Не получены свечи Элдера ${elderTfLabel(interval as ElderTimeframe)}`);
    const shift=body.source==='moex'?10800000-Number(value.serverTzOffsetMin||0)*60000:0;
    const now=Date.now();
    const rows:Candle[]=value.candles.map((c:{timestamp:number;open:number;high:number;low:number;close:number;volume:number})=>
      ({t:(c.timestamp-shift)/1000,o:c.open,h:c.high,l:c.low,c:c.close,v:c.volume}))
      .filter((c:Candle)=>c.t*1000+seconds*1000<=now);
    if(signal.aborted||generation!==owner)throw new Error('Контекст счёта изменился');
    if(cache.size>30)cache.clear();cache.set(key,{at:Date.now(),rows});
    return rows;
  };
  const [fourHour,hourly,bars]=await Promise.all([fetchTimeframe(config.trendTf),fetchTimeframe(config.pullbackTf),
    body.seconds===elderSeconds(config.entryTf)?Promise.resolve(body.bars):fetchTimeframe(config.entryTf)]);
  return {...body,elder:config,bars,seconds:elderSeconds(config.entryTf),contexts:{fourHour,hourly}};
}

export function clearBotContext():void {generation++;cache.clear();}
