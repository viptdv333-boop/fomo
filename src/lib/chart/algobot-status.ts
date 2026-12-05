import type { BotResult, BotView } from './algobots';

export function botRequirement(id:string, seconds:number, horizon:string, transformed=false):string {
  if(transformed)return 'Выберите обычные временные свечи';
  if(id==='test9'&&(seconds!==3600||horizon!=='swing'))return 'Выберите график 1ч и срок удержания «Свинг»';
  if(['test7','test8'].includes(id)&&(seconds!==900||horizon!=='intraday'))return 'Выберите график 15м и срок удержания «Интрадей»';
  return '';
}

export interface BotStatus {
  uid:string; id:string; name:string; chart:string; precision:number;
  state:'blocked'|'loading'|'waiting'|'active'; message:string;
  bot?:Pick<BotResult,'active'|'rule'|'screens'>; history:boolean; entryCount?:number; riskScalePercent?:number;tick?:number;
}

export function botStatus(view:BotView,id:string,seconds:number,horizon:string,transformed=false):Pick<BotStatus,'state'|'message'>&{bot?:BotResult} {
  if(!view.allowed)return {state:'blocked',message:'Доступ только ADMIN и OWNER'};
  const requirement=botRequirement(id,seconds,horizon,transformed);
  if(requirement)return {state:'blocked',message:requirement};
  if(view.error)return {state:'blocked',message:view.error};
  const bot=view.response?.bots[id];
  if(!bot)return {state:'loading',message:'Загрузка данных и расчёт…'};
  if(bot.status)return {state:'blocked',message:bot.status,bot};
  if(bot.active)return {state:'active',message:bot.active.side===1?'Активный сигнал: ЛОНГ ▲':'Активный сигнал: ШОРТ ▼',bot};
  return {state:'waiting',message:'Ожидание: условия входа пока не совпали',bot};
}
