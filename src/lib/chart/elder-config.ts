import type {Params,ParamDef} from './indicators/registry';

export const ELDER_TIMEFRAMES={'1':60,'5':300,'15':900,'60':3600,'240':14400,D:86400,W:604800} as const;
export type ElderTimeframe=keyof typeof ELDER_TIMEFRAMES;
export interface ElderConfig {
  trendTf:ElderTimeframe; pullbackTf:ElderTimeframe; entryTf:Exclude<ElderTimeframe,'W'>;
  macdFast:number; macdSlow:number; macdSignal:number; forcePeriod:number; entryTicks:number;
  stopMode:'structure_atr'|'structure'|'atr'; atrPeriod:number; atrMultiplier:number; stopTicks:number; stopLookback:number;
}
export const ELDER_DEFAULTS:ElderConfig={trendTf:'240',pullbackTf:'60',entryTf:'15',macdFast:12,macdSlow:26,macdSignal:9,forcePeriod:2,entryTicks:1,stopMode:'structure_atr',atrPeriod:14,atrMultiplier:1,stopTicks:0,stopLookback:0};
export const elderTfLabel=(tf:ElderTimeframe)=>({'1':'1м','5':'5м','15':'15м','60':'1ч','240':'4ч',D:'1Д',W:'1Н'}[tf]);
export const elderSeconds=(tf:ElderTimeframe)=>ELDER_TIMEFRAMES[tf];
export function elderConfig(p:Params):ElderConfig {
  return Object.fromEntries(Object.entries(ELDER_DEFAULTS).map(([key,value])=>[key,p['elder'+key[0].toUpperCase()+key.slice(1)]??value])) as unknown as ElderConfig;
}
export function elderConfigError(c:ElderConfig):string {
  if(!(elderSeconds(c.trendTf)>elderSeconds(c.pullbackTf)&&elderSeconds(c.pullbackTf)>elderSeconds(c.entryTf)))return 'Таймфреймы должны идти от старшего к младшему: тренд > откат > вход';
  if(c.macdFast>=c.macdSlow)return 'Быстрый период MACD должен быть меньше медленного';
  if(c.stopMode!=='structure'&&c.atrMultiplier<=0)return 'Для стопа по ATR задайте множитель больше нуля';
  return '';
}
const tfOptions=Object.keys(ELDER_TIMEFRAMES).map(value=>({value,label:elderTfLabel(value as ElderTimeframe)}));
const n=(key:string,value:number,min:number,max:number,step=1):ParamDef=>({key,type:'number',min,max,step,default:value});
export const ELDER_PARAMS:ParamDef[]=[
  {key:'elderTrendTf',type:'select',default:'240',options:tfOptions},
  n('elderMacdFast',12,1,100),n('elderMacdSlow',26,2,200),n('elderMacdSignal',9,1,100),
  {key:'elderPullbackTf',type:'select',default:'60',options:tfOptions},n('elderForcePeriod',2,1,100),
  {key:'elderEntryTf',type:'select',default:'15',options:tfOptions.filter(o=>!['W','D'].includes(o.value))},n('elderEntryTicks',1,0,100),
  {key:'elderStopMode',type:'select',default:'structure_atr',options:[{value:'structure_atr',label:'Экстремум отката + ATR'},{value:'structure',label:'За экстремумом отката'},{value:'atr',label:'ATR от цены входа'}]},
  n('elderAtrPeriod',14,1,100),n('elderAtrMultiplier',1,0,10,.1),n('elderStopTicks',0,0,100),n('elderStopLookback',0,0,200),
];
export const ELDER_LABELS:Record<string,string>={elderTrendTf:'Таймфрейм тренда',elderMacdFast:'MACD: быстрый период',elderMacdSlow:'MACD: медленный период',elderMacdSignal:'MACD: сигнальный период',elderPullbackTf:'Таймфрейм отката',elderForcePeriod:'Force Index: период EMA',elderEntryTf:'Таймфрейм входа',elderEntryTicks:'Отступ пробоя, тиков',elderStopMode:'Способ установки стопа',elderAtrPeriod:'Период ATR на экране отката',elderAtrMultiplier:'Расстояние / буфер, ATR',elderStopTicks:'Дополнительный отступ стопа, тиков',elderStopLookback:'Экстремум за N свечей (0 — весь откат)'};
export const ELDER_GROUPS:Record<string,string>=Object.fromEntries(ELDER_PARAMS.map(p=>[p.key,['elderTrendTf','elderMacdFast','elderMacdSlow','elderMacdSignal'].includes(p.key)?'Экран 1 · направление тренда':['elderPullbackTf','elderForcePeriod'].includes(p.key)?'Экран 2 · откат':['elderEntryTf','elderEntryTicks'].includes(p.key)?'Экран 3 · подтверждение входа':'Защитный стоп']));
Object.assign(ELDER_GROUPS,{tickSize:'Общие настройки',botHorizon:'Общие настройки',showBotHistory:'Общие настройки'});
