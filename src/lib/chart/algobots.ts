import type { Candle } from './types';
export type BotEvent = {at:number;t:number;side:number;price:number;kind:'entry'|'stop'|'exit';stop?:number;reason?:string};
export type BotResult = {events:BotEvent[];active:{t:number;at:number;side:number;entry:number;stop:number}|null;rule:string;status:string;dynamicLevel:number|null};
export type BotResponse = {bots:Record<string,BotResult>;evaluatedAt:number;version:string};
export type BotView = {allowed:boolean;response?:BotResponse;error?:string;offsetMs:number};
export type BotInput = {key:string;fingerprint:string;label:string;ids:string[];offsetMs:number;body:{bars:Candle[];seconds:number;tick:number;horizon:'intraday'|'swing';moex:boolean}};
export function botInput(candles:Candle[], seconds:number, offsetMs:number, tick:number, horizon:'intraday'|'swing', moex:boolean, identity:string, now=Date.now()):BotInput {
  const bars=candles.filter(c=>c.t-offsetMs+seconds*1000<=now).slice(-20000).map(c=>({...c,t:(c.t-offsetMs)/1000}));
  const body={bars,seconds,tick,horizon,moex};
  // Include corrected historical OHLCV, not only the last timestamp.
  const value=JSON.stringify(body);let hash=2166136261;
  for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619);
  return {key:identity,fingerprint:`${bars.length}:${hash>>>0}`,body,label:identity,ids:[],offsetMs};
}
/** Historical reconstruction must not send alerts on first attachment/reload. */
export function freshBotEvents(previous:number|undefined, events:BotEvent[], now=Date.now()/1000):BotEvent[] {
  return previous===undefined?[]:events.filter(e=>e.at>previous && now-e.at>=0 && now-e.at<=90);
}
