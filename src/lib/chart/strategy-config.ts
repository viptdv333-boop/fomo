import schema from './strategy-config.json';
import type {ParamDef,Params} from './indicators/registry';
import type {ParamValue} from './contracts';

export type StrategyId=keyof typeof schema.bots;
export type StrategyValues=Record<string,ParamValue>;
export type StrategiesConfig=Partial<Record<StrategyId,StrategyValues>>;
type Field={key:string;label:string;group:string;type:'number'|'boolean'|'select';default:ParamValue;min?:number;max?:number;step?:number;options?:{value:string;label:string}[]};
export const isStrategyId=(id:string):id is StrategyId=>Object.prototype.hasOwnProperty.call(schema.bots,id);
export const strategyFields=(id:StrategyId):Field[]=>{
  const fields=[...schema.bots[id].fields,...schema.common] as Field[];
  return ['Параметры стратегии','Общие условия','Фильтры качества входа','Защитный стоп'].flatMap(group=>
    fields.filter(f=>f.group===group).sort((a,b)=>Number(b.type==='boolean')-Number(a.type==='boolean')));
};
export const strategyParamKey=(key:string)=>'strategy'+key[0].toUpperCase()+key.slice(1);
export function strategyDefaults(id:StrategyId):StrategyValues {
  return {...Object.fromEntries(strategyFields(id).map(f=>[f.key,f.default])),...schema.bots[id].overrides};
}
export function strategyConfig(id:StrategyId,p:Params):StrategyValues {
  const defaults=strategyDefaults(id);
  return Object.fromEntries(strategyFields(id).map(f=>[f.key,p[strategyParamKey(f.key)]??defaults[f.key]]));
}
export function strategyConfigError(id:StrategyId,values:StrategyValues):string {
  const fields=strategyFields(id),c={...strategyDefaults(id),...values};
  if(Object.keys(values).some(k=>!fields.some(f=>f.key===k)))return 'Неизвестный параметр стратегии';
  for(const f of fields){const value=c[f.key];
    if(f.type==='boolean'&&typeof value!=='boolean'||f.type==='select'&&!f.options?.some(o=>o.value===value)||
      f.type==='number'&&(typeof value!=='number'||!Number.isFinite(value)||value<f.min!||value>f.max!||f.step===1&&!Number.isInteger(value)))return `Проверьте параметр «${f.label}»`;
  }
  if(!c.allowLong&&!c.allowShort)return 'Разрешите хотя бы одно направление торговли';
  if(c.stopMode!=='structure'&&Number(c.stopAtr)<=0)return 'Множитель ATR для стопа должен быть больше нуля';
  if(id==='test9'&&Number(c.momentumExitAtr)>=Number(c.momentumEntryAtr))return 'Порог выхода должен быть меньше порога входа';
  if(id==='test8'&&Number(c.signalMinutes)<=Number(c.sessionExitMinutes)+Number(c.minMinutesLeft))return 'Сигнальная свеча должна предшествовать обязательному выходу с выбранным запасом времени';
  return '';
}
export function strategyParams(id:StrategyId):ParamDef[]{const defaults=strategyDefaults(id);return strategyFields(id).map(f=>({...f,key:strategyParamKey(f.key),default:defaults[f.key]})) as ParamDef[];}
export const strategyLabels=(id:StrategyId)=>Object.fromEntries(strategyFields(id).map(f=>[strategyParamKey(f.key),f.label]));
export const strategyGroups=(id:StrategyId)=>Object.fromEntries(strategyFields(id).map(f=>[strategyParamKey(f.key),f.group]));
export function unusedStrategyParams(id:StrategyId,p:Params):string[]{
  const c=strategyConfig(id,p),unused:string[]=[];
  if(!c.trendEnabled)unused.push('trendPeriod');
  if(c.stopMode==='atr')unused.push('stopLookback');
  if(c.stopMode==='structure')unused.push('stopAtr');
  if(!c.qualityEnabled)unused.push(...strategyFields(id).filter(f=>f.group==='Фильтры качества входа'&&f.key!=='qualityEnabled').map(f=>f.key));
  if(['test7','test8','test9'].includes(id))unused.push('qualityEnabled');
  return unused.map(strategyParamKey);
}
