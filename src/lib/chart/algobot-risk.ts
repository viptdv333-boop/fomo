/** Linear instruments only. Monetary inputs are in the account currency. */
export const RISK_FIELDS=[
  ['capital','Расчётный капитал',0,1e12,100],
  ['riskPercent','Риск на сделку, % капитала',0,100,.1],
  ['fixedRisk','Риск на сделку, сумма',0,1e12,1],
  ['dailyLossPercent','Лимит потерь за день, %',0,100,.1],
  ['weeklyLossPercent','Лимит потерь за неделю, %',0,100,.1],
  ['drawdownPercent','Максимальная просадка от пика, %',0,100,.1],
  ['totalRiskPercent','Совокупный открытый риск, %',0,100,.1],
  ['maxPositions','Максимум открытых позиций',0,10000,1],
  ['maxTradesDay','Максимум входов за день',0,10000,1],
  ['maxLossStreak','Максимум убыточных сделок подряд',0,10000,1],
  ['cooldownMinutes','Пауза после серии убытков, минут',0,10080,1],
  ['maxExposurePercent','Максимальная экспозиция, % капитала',0,100000,1],
  ['maxLeverage','Максимальное плечо',0,1000,.1],
  ['maxQuantity','Максимальный объём одной сделки',0,1e12,.001],
  ['commissionPerUnit','Комиссия за вход и выход на единицу объёма',0,1e9,.01],
  ['slippageTicks','Запас проскальзывания, тиков',0,10000,1],
] as const;
export type RiskNumber=typeof RISK_FIELDS[number][0];
export type RiskProfile=Record<RiskNumber,number>&{version:1;enabled:boolean;paused:boolean;currency:string;riskMode:'percent'|'fixed';allowLong:boolean;allowShort:boolean};
export const DEFAULT_RISK:RiskProfile={version:1,enabled:false,paused:false,currency:'RUB',riskMode:'percent',capital:0,riskPercent:1,fixedRisk:0,
  dailyLossPercent:3,weeklyLossPercent:6,drawdownPercent:15,totalRiskPercent:5,maxPositions:5,maxTradesDay:20,maxLossStreak:3,cooldownMinutes:60,
  maxExposurePercent:100,maxLeverage:1,maxQuantity:0,commissionPerUnit:0,slippageTicks:2,allowLong:true,allowShort:true};
export function riskProfileError(value:unknown):string{
  if(!value||typeof value!=='object')return 'Некорректный риск-профиль';
  const p=value as RiskProfile;
  if(p.version!==1||!['percent','fixed'].includes(p.riskMode)||!/^([A-Z]{3,10})$/.test(p.currency)||
    ['enabled','paused','allowLong','allowShort'].some(k=>typeof p[k as keyof RiskProfile]!=='boolean'))return 'Проверьте режим, валюту и переключатели профиля';
  for(const [key,label,min,max,step] of RISK_FIELDS)if(typeof p[key]!=='number'||!Number.isFinite(p[key])||p[key]<min||p[key]>max||step===1&&!Number.isInteger(p[key]))return `Проверьте «${label}»`;
  if(!p.allowLong&&!p.allowShort)return 'Разрешите хотя бы одно направление';
  if(p.enabled&&(p.riskMode==='percent'?p.riskPercent<=0:p.fixedRisk<=0))return 'Риск на сделку должен быть больше нуля';
  return '';
}
export type RiskInstrument={model:'linear';currency:string;pointValue:number;quantityStep:number;minQuantity:number;tick:number;marginPerUnit:number};
export type RiskIntent={entry:number;stop:number;side:1|-1;riskScalePercent:number};
export type RiskSizing={quantity:number;risk:number;budget:number;notional:number;margin:number;reason:string};
const invalid=(reason:string):RiskSizing=>({quantity:0,risk:0,budget:0,notional:0,margin:0,reason});
export function sizeRisk(p:RiskProfile,intent:RiskIntent,instrument:RiskInstrument,limits?:{equity:number;remainingRisk:number;availableFunds:number;remainingExposure:number}):RiskSizing{
  const error=riskProfileError(p);if(error)return invalid(error);
  if(!p.enabled)return invalid('Включите риск-профиль');if(p.paused)return invalid('Новые входы приостановлены');
  const equity=limits?.equity??p.capital;
  if(!Number.isFinite(equity)||equity<=0)return invalid('Укажите капитал');
  if(instrument.model!=='linear'||instrument.currency!==p.currency)return invalid('Нужна стоимость пункта в валюте счёта для линейного инструмента');
  if(['pointValue','quantityStep','minQuantity','tick','marginPerUnit'].some(k=>!Number.isFinite(instrument[k as keyof RiskInstrument])||Number(instrument[k as keyof RiskInstrument])<0)||instrument.pointValue<=0||instrument.quantityStep<=0||instrument.tick<=0)return invalid('Укажите стоимость пункта, шаг объёма и шаг цены');
  if(![intent.entry,intent.stop,intent.riskScalePercent].every(Number.isFinite)||intent.entry<=0||intent.stop<=0||![1,-1].includes(intent.side)||intent.side*(intent.entry-intent.stop)<=0)return invalid('Стоп должен ограничивать убыток по выбранному направлению');
  if(intent.riskScalePercent<=0||intent.riskScalePercent>100)return invalid('Доля риска бота должна быть больше 0 и не больше 100%');
  if(!(intent.side===1?p.allowLong:p.allowShort))return invalid('Направление запрещено риск-профилем');
  const budget=(p.riskMode==='percent'?equity*p.riskPercent/100:p.fixedRisk)*intent.riskScalePercent/100;
  const remaining=limits?.remainingRisk??(p.totalRiskPercent?equity*p.totalRiskPercent/100:Infinity);
  const cap=Math.min(budget,remaining),lossPerUnit=(Math.abs(intent.entry-intent.stop)+p.slippageTicks*instrument.tick)*instrument.pointValue+p.commissionPerUnit;
  const notionalPerUnit=intent.entry*instrument.pointValue;
  const exposure=Math.min(p.maxExposurePercent?equity*p.maxExposurePercent/100:Infinity,p.maxLeverage?equity*p.maxLeverage:Infinity,limits?.remainingExposure??Infinity);
  const marginPerUnit=instrument.marginPerUnit||notionalPerUnit;
  const funds=limits?.availableFunds??equity;
  if(limits&&[remaining,funds,limits.remainingExposure].some(x=>!Number.isFinite(x)||x<0))return invalid('Некорректные остатки лимитов счёта');
  const raw=Math.min(cap/lossPerUnit,p.maxQuantity||Infinity,exposure/notionalPerUnit,funds/(marginPerUnit+p.commissionPerUnit));
  let units=Math.floor(raw/instrument.quantityStep);
  const [fraction,exponent]=instrument.quantityStep.toString().toLowerCase().split('e');
  const decimals=Math.max(0,(fraction.split('.')[1]?.length??0)-Number(exponent??0));
  if(!Number.isSafeInteger(units)||units>1e12||decimals>16)return invalid('Шаг объёма слишком мал для достоверного расчёта');
  const quantityFor=(n:number)=>Number((n*instrument.quantityStep).toFixed(decimals));
  let quantity=quantityFor(units),adjustments=0;
  // Never round up through a risk/funds boundary, including decimal lot steps.
  while(units>0&&(quantity*lossPerUnit>cap||quantity*notionalPerUnit>exposure||quantity*(marginPerUnit+p.commissionPerUnit)>funds)){
    if(++adjustments>4)return invalid('Не удалось округлить объём в пределах лимита');
    quantity=quantityFor(--units);
  }
  if(!Number.isFinite(quantity)||quantity<=0||quantity<instrument.minQuantity)return invalid('Лимита недостаточно для минимального объёма');
  return {quantity,risk:quantity*lossPerUnit,budget:cap,notional:quantity*notionalPerUnit,margin:quantity*marginPerUnit,reason:''};
}
