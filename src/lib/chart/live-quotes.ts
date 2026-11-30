/** Accepted prices from the chart's existing trade stream, shared with visible lists. */
export interface ListQuote {
  price:number;change:number;changePercent:number;volume?:number;time?:string;
  open?:number;high?:number;low?:number;delayed?:boolean;tradeTime?:string;lagSec?:number;
  previousClose?:number;previousCloseDay?:string;changeDay?:string;changeBasis?:"previous-daily-close"|"unavailable";
}
export interface LiveQuote { source:string; ticker:string; price:number; time:number }
const FRESH_MS=6000;
const latest=new Map<string,LiveQuote & {seen:number}>();
const listeners=new Set<(quote:LiveQuote)=>void>();
export const liveQuoteKey=(q:Pick<LiveQuote,"source"|"ticker">)=>`${q.source}:${q.ticker}`;

export function publishLiveQuote(quote:LiveQuote):void {
  if(!Number.isFinite(quote.price) || quote.price<=0 || !Number.isFinite(quote.time) || quote.time<=0) return;
  const key=liveQuoteKey(quote),old=latest.get(key);
  if(old && old.time>quote.time) return;
  latest.delete(key);latest.set(key,{...quote,seen:Date.now()});
  if(latest.size>500) latest.delete(latest.keys().next().value!);
  for(const listener of listeners) listener(quote);
}
export function subscribeLiveQuotes(listener:(quote:LiveQuote)=>void):()=>void {
  listeners.add(listener);return ()=>{listeners.delete(listener);};
}
export function currentLiveQuote(key:string,now=Date.now()):LiveQuote|undefined {
  const q=latest.get(key);
  return q && now-q.seen<FRESH_MS ? q : undefined;
}
export function withLiveQuote(base:ListQuote|undefined,tick:LiveQuote):ListQuote {
  const previous=base?.changeBasis === "unavailable" ? 0 : base?.previousClose ?? (base ? base.price-base.change : 0);
  const change=previous>0 ? tick.price-previous : 0;
  const time=new Date(tick.time).toISOString();
  return {...base,price:tick.price,change,changePercent:previous>0 ? change/previous*100 : 0,time,tradeTime:time,lagSec:0,delayed:false};
}
/** ISS SYSTIME is the response clock, not the time of its last (delayed) trade. */
export function listQuoteTime(q:ListQuote):number {
  const trade=Date.parse(q.tradeTime ?? "");
  if(Number.isFinite(trade)) return trade;
  const time=Date.parse(q.time ?? "");
  return q.delayed ? time-(q.lagSec ?? 900)*1000 : time;
}
/** A quiet stream does not make an older trade newer after six seconds. */
export function newerListQuote(previous:ListQuote|undefined,next:ListQuote):ListQuote {
  if(!previous) return next;
  const before=listQuoteTime(previous),after=listQuoteTime(next);
  if(Number.isFinite(before) && (!Number.isFinite(after) || before>after || (before===after && !previous.delayed && next.delayed))) {
    // A slower quote may still carry the corrected daily reference. Keep the newer
    // trade and apply ONLY reference metadata belonging to that same exchange day.
    const day=new Date(before+10800000).toISOString().slice(0,10);
    if(next.previousClose && next.changeBasis === "previous-daily-close" && next.changeDay === day) {
      return withLiveQuote({...previous,previousClose:next.previousClose,previousCloseDay:next.previousCloseDay,changeDay:next.changeDay,changeBasis:next.changeBasis},{source:"moex",ticker:"",price:previous.price,time:before});
    }
    return previous;
  }
  return next;
}
export function sameListQuote(a:ListQuote|undefined,b:ListQuote):boolean {
  return !!a && (["price","change","changePercent","volume","time","open","high","low","delayed","tradeTime","lagSec","previousClose","previousCloseDay","changeDay","changeBasis"] as const).every(k=>a[k]===b[k]);
}
