import type { IndicatorDef, IndResult } from './registry';
import type { MathForecast, MathView } from '../math-forecast';
import type { Candle, SeriesContext } from '../types';

function pick(view: MathView): MathForecast | undefined {
  return view.selected ? view.packet?.history.find(v => v.forecast.id === view.selected)?.forecast || view.selectedForecast : view.packet?.forecast;
}
function originIndex(candles: Candle[], f: MathForecast, offset: number) {return candles.findIndex(c => c.t === f.origin + offset);}
function paint(sc: SeriesContext, f: MathForecast, origin: number, line: string, band: string, alpha: number, fill: boolean) {
  if(origin<0)return;
  const {ctx}=sc;
  if(sc.x(origin)>sc.paneWidth || sc.x(origin+f.horizon)<0)return;
  ctx.save();ctx.globalAlpha=alpha;
  if(fill) {
    ctx.beginPath();
    f.points.forEach((p,i)=>{const x=sc.x(origin+p.step),y=sc.y(p.high);if(!i)ctx.moveTo(x,y);else ctx.lineTo(x,y);});
    for(let i=f.points.length-1;i>=0;i--)ctx.lineTo(sc.x(origin+f.points[i].step),sc.y(f.points[i].low));
    ctx.closePath();ctx.fillStyle=band;ctx.globalAlpha=alpha*.17;ctx.fill();ctx.globalAlpha=alpha;
    ctx.strokeStyle=band;ctx.lineWidth=1;ctx.setLineDash([3,4]);
    for(const key of ['low','high'] as const){ctx.beginPath();f.points.forEach((p,i)=>{const x=sc.x(origin+p.step),y=sc.y(p[key]);if(!i)ctx.moveTo(x,y);else ctx.lineTo(x,y);});ctx.stroke();}
  }
  ctx.setLineDash(alpha<1?[3,4]:[]);ctx.strokeStyle=line;ctx.lineWidth=alpha<1?1:2;
  ctx.beginPath();f.points.forEach((p,i)=>{const x=sc.x(origin+p.step),y=sc.y(p.median);if(!i)ctx.moveTo(x,y);else ctx.lineTo(x,y);});ctx.stroke();
  ctx.restore();
}
type Extra = {forecast: MathForecast; origin: number; old: {f:MathForecast;i:number}[]};
export const MATH_ROUTE_DEF: IndicatorDef = {
  id:'math_route',label:'Математик',category:'algobots',pane:'overlay',fixedPane:true,fmt:'price',
  keywords:'math markov hmm garch probability forecast route corridor математическая марков прогноз маршрут коридор',
  params:[
    {key:'forecastBars',type:'number',default:30,min:5,max:120,step:1},
    {key:'historyBars',type:'number',default:600,min:300,max:5000,step:50},
    {key:'showPastForecasts',type:'boolean',default:false},
    {key:'routeColor',type:'color',default:'#8b5cf6'},
    {key:'corridorColor',type:'color',default:'#0ea5e9'},
  ],styleParams:['routeColor','corridorColor'],title:()=> 'Математик',
  compute(candles,p,env):IndResult {
    const view=env?.math;
    if(!view?.allowed)return {plots:[],error:'🔒 Только ADMIN и OWNER'};
    const forecast=pick(view);
    if(!forecast)return {plots:[],pending:!view.error,error:view.error};
    const origin=originIndex(candles,forecast,view.offsetMs);
    if(origin<0)return {plots:[],error:'Прогноз относится к свечам вне загруженной истории'};
    const old=p.showPastForecasts?(view.packet?.history||[]).filter(v=>v.forecast.id!==forecast.id).slice(0,3).map(v=>({f:v.forecast,i:originIndex(candles,v.forecast,view.offsetMs)})):[];
    return {plots:[],forecastRange:{from:origin,to:origin+forecast.horizon,low:Math.min(...forecast.points.map(v=>v.low)),high:Math.max(...forecast.points.map(v=>v.high))},
      pending:view.packet?.state!=='ready',error:view.error,extra:{forecast,origin,old} satisfies Extra};
  },
  drawExtra(sc,p,res){
    const e=res?.extra as Extra|undefined;if(!e)return;
    const {ctx}=sc;ctx.save();ctx.beginPath();ctx.rect(0,0,sc.paneWidth,sc.paneHeight);ctx.clip();
    for(const old of e.old)paint(sc,old.f,old.i,String(p.routeColor),String(p.corridorColor),.25,false);
    paint(sc,e.forecast,e.origin,String(p.routeColor),String(p.corridorColor),1,true);
    const x=sc.x(e.origin),y=sc.y(e.forecast.originPrice);
    ctx.fillStyle=String(p.routeColor);ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2);ctx.fill();
    ctx.font='11px sans-serif';ctx.fillText('Модельный P10–P90',Math.max(4,Math.min(sc.paneWidth-155,x+8)),Math.max(14,y-9));
    ctx.restore();
  },
  legendItems(res,p){const e=res.extra as Extra|undefined;if(!e)return [];return [
    {text:`${e.forecast.horizon} свечей · ${e.forecast.observations} в расчёте`,color:String(p.routeColor)},
    {text:`↑ ${(e.forecast.probabilities.p_up*100).toFixed(0)}% · ↓ ${(e.forecast.probabilities.p_down*100).toFixed(0)}% · флэт ${(e.forecast.probabilities.p_flat*100).toFixed(0)}%`,color:String(p.corridorColor)},
  ];},
  legendTip(res){const e=res.extra as Extra|undefined;return e?`${e.forecast.modelVersion}. HMM + Монте-Карло/GARCH + смесь траекторий. Выдан ${new Date(e.forecast.issuedAt).toLocaleString()}. P10–P90 — побарные модельные квантили, не подтверждённая точность и не вероятность всего маршрута. Горизонт в следующих торговых свечах. ${e.forecast.warnings.join('; ')}`:undefined;},
};
