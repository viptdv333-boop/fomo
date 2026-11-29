import type { IndicatorDef, LevelSpec } from './registry';
import { TEST_BOTS } from '../../algobots-policy';
import type { BotResult } from '../algobots';
const names=['Noise Area + VWAP','RSI(2)','Bollinger','Double Seven','IBS'];
const price=(v:number)=>v.toLocaleString('ru-RU',{maximumFractionDigits:8});
export const QUANT_BOT_DEFS:IndicatorDef[]=TEST_BOTS.map((id,k)=>({
  id,category:'algobots',pane:'overlay',fixedPane:true,fmt:'price',
  label:`test ${k+2}`,keywords:`algo ${names[k]}`,
  params:[{key:'tickSize',type:'number',min:0,max:100000,step:.00000001,default:0},
    {key:'botHorizon',type:'select',default:'auto',options:[{value:'auto',label:'По ТФ: до 1ч интрадей, от 1ч свинг'},{value:'intraday',label:'Интрадей'},{value:'swing',label:'Свинг'}]}],
  title:()=>`test ${k+2} · ${names[k]}`,
  legendTip(res){const b=(res.extra as {bot?:BotResult}|undefined)?.bot;return b?`${b.rule}. Проверка на закрытии свечи. Без отправки заявок.`:undefined;},
  legendItems(res){const b=(res.extra as {bot?:BotResult}|undefined)?.bot;return b?.active?[
    {text:`Вход ${price(b.active.entry)} · стоп ${price(b.active.stop)}`,color:'#f59e0b'},
    {text:b.rule,color:'#0ea5e9'}]:[];},
  compute(candles,_p,env){
    const view=env?.bot;
    if(!view?.allowed)return {plots:[],error:'🔒 Только ADMIN и OWNER'};
    if(view.error)return {plots:[],error:view.error};
    const bot=view.response?.bots[id];
    if(!bot)return {plots:[],pending:true};
    const index=(t:number)=>candles.findIndex(c=>Math.abs(c.t-(t*1000+view.offsetMs))<1);
    const levels:LevelSpec[]=[];
    if(bot.active){
      const fromIndex=Math.max(0,index(bot.active.t));
      levels.push({value:bot.active.entry,color:'#f59e0b',label:`${k+2} ВХОД ${price(bot.active.entry)}`,fromIndex,labelOffset:-k*13},
        {value:bot.active.stop,color:'#ef4444',label:`${k+2} СТОП ${price(bot.active.stop)}`,fromIndex,labelOffset:-k*13});
      if(bot.dynamicLevel!==null)levels.push({value:bot.dynamicLevel,color:'#0ea5e9',label:`${k+2} ВЫХОД ПО ЗАКРЫТИЮ ${price(bot.dynamicLevel)}`,fromIndex:Math.max(0,candles.length-2),dashed:true,labelOffset:-k*13});
    }
    return {plots:[],levels,error:bot.status||undefined,extra:{bot,indices:bot.events.map(e=>index(e.t))}};
  },
  drawTop(sc,_p,res){
    const extra=res?.extra as {bot:BotResult;indices:number[]}|undefined;if(!extra)return;
    const {ctx}=sc;ctx.save();ctx.font='11px sans-serif';
    for(let j=0;j<extra.bot.events.length;j++){
      const e=extra.bot.events[j],i=extra.indices[j];if(i<sc.from||i>sc.to||i<0)continue;
      const x=sc.x(i),y=sc.y(e.price);ctx.fillStyle=e.kind==='entry'?(e.side===1?'#00a878':'#ef4444'):'#f59e0b';
      ctx.fillText(e.kind==='entry'?(e.side===1?'▲':'▼'):'×',x-4,y-5);
      const label=`${k+2} ${e.kind==='entry'?'Вход':e.kind==='stop'?'Стоп':'Выход'} ${price(e.price)}`;
      ctx.fillText(label,Math.min(x+6,sc.paneWidth-ctx.measureText(label).width-140),y-5-k*13);
    }
    ctx.restore();
  },
}));
