import type {IndicatorDef,LevelSpec} from './registry';
import {STRATEGY_BOTS} from '../../algobots-policy';
import type {BotResult} from '../algobots';
import {formatPrice,inferPrecision} from '../format';
import {botRequirement} from '../algobot-status';
import {ELDER_PARAMS,ELDER_LABELS,ELDER_GROUPS,elderConfig,elderConfigError,elderTfLabel} from '../elder-config';
import {isStrategyId,strategyParams,strategyLabels,strategyGroups,strategyConfig,strategyConfigError} from '../strategy-config';

const tags=['NA','RSI2','BB','DS','IBS','ORB','IM','TSM','ELD'];
type Extra={bot:BotResult;indices:number[];trades:{from:number;to:number;entry:number;stop:number;exit:number}[];exitIndex?:number;precision:number};

export const QUANT_BOT_DEFS:IndicatorDef[]=STRATEGY_BOTS.map(({id,name},k)=>({
  id,category:'algobots',pane:'overlay',fixedPane:true,fmt:'price',
  label:name,keywords:`algo ${name} ${id} ${tags[k]}`,
  params:[
    ...(id==='test10'?ELDER_PARAMS:isStrategyId(id)?strategyParams(id):[]),
    {key:'botRiskScalePct',type:'number',min:0,max:100,step:1,default:100},
    {key:'tickSize',type:'number',min:0,max:100000,step:.00000001,default:0},
    {key:'botHorizon',type:'select',default:'auto',options:[{value:'auto',label:id==='test10'?'Авто: по таймфрейму экрана входа':'По ТФ: до 1ч интрадей, от 1ч свинг'},{value:'intraday',label:'Интрадей'},{value:'swing',label:'Свинг'}]},
    {key:'showBotHistory',type:'boolean',default:true},
    {key:'botEntryColor',type:'color',default:'#f59e0b'},
    {key:'botStopColor',type:'color',default:'#ef4444'},
    {key:'botExitColor',type:'color',default:'#0ea5e9'},
  ],styleParams:['botEntryColor','botStopColor','botExitColor'],
  paramLabels:{...(id==='test10'?ELDER_LABELS:isStrategyId(id)?strategyLabels(id):{}),botRiskScalePct:'Доля риска от общего профиля, %'},
  paramGroup:{...(id==='test10'?ELDER_GROUPS:isStrategyId(id)?strategyGroups(id):{}),botRiskScalePct:'Риск-менеджмент',tickSize:'Общие настройки',botHorizon:'Общие настройки',showBotHistory:'Общие настройки'},
  title:p=>{
    if(id==='test10'){const c=elderConfig(p);return `Элдер · ${[c.trendTf,c.pullbackTf,c.entryTf].map(elderTfLabel).join(' / ')}`;}
    if(isStrategyId(id)){const c=strategyConfig(id,p);
      if(id==='test3')return `RSI(${c.rsiPeriod}) · откат по тренду`;
      if(id==='test4')return `Bollinger (${c.bbPeriod}; ${c.bbDeviation})`;
      if(id==='test5')return `Double Seven · ${c.extremeEntryPeriod}/${c.extremeExitPeriod}`;
      if(id==='test9')return `Time-series momentum · ${c.momentumPeriod} свечей`;
    }
    return name;
  },
  legendTip(res){const b=(res.extra as Extra|undefined)?.bot;return b?`${b.context||''} ${b.rule}. Сигналы и реконструкция по OHLCV; заявки не отправляются. Фиксированного тейка нет.`:undefined;},
  legendItems(res){const e=res.extra as Extra|undefined,b=e?.bot;if(!b)return [];
    const price=(v:number)=>formatPrice(v,e!.precision,'ru-RU');
    return [...(b.active?[{text:`Вход ${price(b.active.entry)} · стоп ${price(b.active.stop)}`,color:'#f59e0b'}]:[]),
      {text:b.dynamicLevel!==null?`Динамический выход ${price(b.dynamicLevel)}`:
        b.active?.exitAt?`Выход по времени ${new Date(b.active.exitAt*1000).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow'})} МСК`:`Выход: ${b.rule}`,color:'#0ea5e9'}];
  },
  compute(candles,p,env){
    const view=env?.bot;
    if(!view?.allowed)return {plots:[],error:'🔒 Только ADMIN и OWNER'};
    if(view.error)return {plots:[],error:view.error};
    const seconds=(env?.intervalMs||900000)/1000;
    const horizon=p.botHorizon==='auto'?(seconds>=3600?'swing':'intraday'):String(p.botHorizon);
    const requirement=id==='test10'?elderConfigError(elderConfig(p)):isStrategyId(id)?strategyConfigError(id,strategyConfig(id,p))||botRequirement(id,seconds,horizon):botRequirement(id,seconds,horizon);
    if(requirement)return {plots:[],error:requirement};
    const bot=view.response?.bots[id];if(!bot)return {plots:[],pending:true};
    const precision=env?.pricePrecision??inferPrecision(candles),price=(v:number)=>formatPrice(v,precision,'ru-RU');
    const index=(t:number)=>{
      const at=t*1000+view.offsetMs;
      if(id!=='test10')return candles.findIndex(c=>Math.abs(c.t-at)<1);
      // A signal from another entry TF belongs to its containing chart candle,
      // never the previous session or an unrelated nearest bar across a gap.
      let lo=0,hi=candles.length-1,found=-1;
      while(lo<=hi){const mid=(lo+hi)>>1;if(candles[mid].t<=at){found=mid;lo=mid+1;}else hi=mid-1;}
      return found>=0&&at<candles[found].t+(env?.intervalMs||900000)?found:-1;
    };
    const levels:LevelSpec[]=[];
    if(bot.active){
      const fromIndex=Math.max(0,index(bot.active.t));
      levels.push({styleKey:'entry',value:bot.active.entry,color:String(p.botEntryColor),label:`${tags[k]} ВХОД ${price(bot.active.entry)}`,fromIndex,width:2},
        {styleKey:'stop',value:bot.active.stop,color:String(p.botStopColor),label:`${tags[k]} СТОП ${price(bot.active.stop)}`,fromIndex,width:2});
      if(bot.dynamicLevel!==null)levels.push({styleKey:'exit',value:bot.dynamicLevel,color:String(p.botExitColor),
        label:`${tags[k]} ВЫХОД ПО ЗАКРЫТИЮ ${price(bot.dynamicLevel)}`,fromIndex:Math.max(0,candles.length-2),width:2,dashed:true});
    }
    const last=candles.at(-1);
    const at=bot.active?.exitAt;
    const exitIndex=at!==undefined&&last?candles.length-1+(at*1000+view.offsetMs-last.t)/(seconds*1000):undefined;
    return {plots:[],levels,error:bot.status||undefined,extra:{bot,precision,exitIndex,
      indices:bot.events.map(e=>index(e.t)),
      trades:p.showBotHistory?(bot.trades||[]).map(t=>({from:index(t.t),to:index(t.endT),entry:t.entry,stop:t.stop,exit:t.exit})):[]} satisfies Extra};
  },
  drawTop(sc,p,res){
    const e=res?.extra as Extra|undefined;if(!e)return;
    const {ctx}=sc;ctx.save();ctx.beginPath();ctx.rect(0,0,sc.paneWidth,sc.paneHeight);ctx.clip();ctx.font='11px sans-serif';
    const segment=(a:number,b:number,value:number,color:string)=>{
      ctx.strokeStyle=color;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(sc.x(a),sc.y(value));ctx.lineTo(sc.x(Math.max(a+.5,b)),sc.y(value));ctx.stroke();
    };
    ctx.globalAlpha=.6;ctx.setLineDash([3,3]);
    for(const t of e.trades){if(t.from<0||t.to<sc.from||t.from>sc.to)continue;
      segment(t.from,t.to,t.entry,String(p.botEntryColor));segment(t.from,t.to,t.stop,String(p.botStopColor));
      segment(Math.max(t.from,t.to-.5),t.to,t.exit,String(p.botExitColor));
    }
    ctx.globalAlpha=1;ctx.setLineDash([]);
    const text=(label:string,x:number,y:number,color:string)=>{ctx.fillStyle=color;ctx.fillText(label,
      Math.max(4,Math.min(x+6,sc.paneWidth-ctx.measureText(label).width-8)),Math.max(13,Math.min(sc.paneHeight-8,y)));};
    for(let j=0;j<e.bot.events.length;j++){
      const event=e.bot.events[j],i=e.indices[j];if(i<sc.from||i>sc.to||i<0)continue;
      if(!p.showBotHistory&&(!e.bot.active||event.t!==e.bot.active.t))continue;
      const x=sc.x(i),y=sc.y(event.price),color=event.kind==='entry'?String(p.botEntryColor):event.kind==='stop'?String(p.botStopColor):String(p.botExitColor);
      ctx.fillStyle=color;ctx.fillText(event.kind==='entry'?(event.side===1?'▲':'▼'):'×',x-4,y-5);
      // The active entry already has a labelled horizontal line; avoid printing it twice.
      if(event.kind!=='entry'||!e.bot.active||event.t!==e.bot.active.t)
        text(`${tags[k]} ${event.kind==='entry'?'Вход':event.kind==='stop'?'Стоп':'Выход'} ${formatPrice(event.price,e.precision,'ru-RU')}`,x,y-5,color);
    }
    if(e.exitIndex!==undefined&&e.bot.active&&sc.x(e.exitIndex)>=0&&sc.x(e.exitIndex)<=sc.paneWidth){
      const x=sc.x(e.exitIndex);ctx.setLineDash([4,4]);ctx.strokeStyle=String(p.botExitColor);ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,sc.paneHeight);ctx.stroke();
      text(`${tags[k]} выход по времени`,x,sc.paneHeight-10-(k%3)*14,String(p.botExitColor));
    }
    ctx.restore();
  },
}));
