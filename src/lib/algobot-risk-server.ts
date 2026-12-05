/** Server execution port for a future broker adapter. No order transport exists here.
 * The adapter must load authoritative account data and reserve within one account
 * transaction; client-provided balances/profile/metadata must never enter this port.
 */
import {riskProfileError,sizeRisk,type RiskProfile,type RiskInstrument,type RiskIntent,type RiskSizing} from './chart/algobot-risk';
export type BrokerRiskSnapshot={owner:string;account:string;currency:string;connected:boolean;verified:boolean;asOf:number;
  equity:number;availableFunds:number;dayStartEquity:number;weekStartEquity:number;peakEquity:number;dayPnl:number;weekPnl:number;
  openRisk:number;pendingRisk:number;exposure:number;pendingExposure:number;positions:number;pendingPositions:number;tradesDay:number;
  lossStreak:number;lastLossAt:number};
export function evaluatePreTradeRisk(profile:RiskProfile,intent:RiskIntent,instrument:RiskInstrument,s:BrokerRiskSnapshot,owner:string,account:string,now=Date.now()):RiskSizing{
  const fail=(reason:string):RiskSizing=>({quantity:0,risk:0,budget:0,notional:0,margin:0,reason});
  const error=riskProfileError(profile);if(error)return fail(error);
  if(!s.connected||!s.verified||s.owner!==owner||s.account!==account||s.currency!==profile.currency)return fail('Нет подтверждённого брокерского счёта');
  if(!Number.isFinite(s.asOf)||s.asOf>now||now-s.asOf>15000)return fail('Данные счёта устарели');
  const amounts=['equity','availableFunds','dayStartEquity','weekStartEquity','peakEquity','openRisk','pendingRisk','exposure','pendingExposure','positions','pendingPositions','tradesDay','lossStreak','lastLossAt'] as const;
  if(amounts.some(k=>!Number.isFinite(s[k])||s[k]<0)||!Number.isFinite(s.dayPnl)||!Number.isFinite(s.weekPnl)||s.equity<=0||s.dayStartEquity<=0||s.weekStartEquity<=0||s.peakEquity<s.equity||s.lastLossAt>now||['positions','pendingPositions','tradesDay','lossStreak'].some(k=>!Number.isInteger(s[k as keyof BrokerRiskSnapshot])))return fail('Неполные данные риска счёта');
  if(profile.dailyLossPercent&&-s.dayPnl>=s.dayStartEquity*profile.dailyLossPercent/100)return fail('Достигнут дневной лимит потерь');
  if(profile.weeklyLossPercent&&-s.weekPnl>=s.weekStartEquity*profile.weeklyLossPercent/100)return fail('Достигнут недельный лимит потерь');
  if(profile.drawdownPercent&&(s.peakEquity-s.equity)>=s.peakEquity*profile.drawdownPercent/100)return fail('Достигнут лимит просадки');
  if(profile.maxPositions&&s.positions+s.pendingPositions>=profile.maxPositions)return fail('Достигнут лимит позиций');
  if(profile.maxTradesDay&&s.tradesDay+s.pendingPositions>=profile.maxTradesDay)return fail('Достигнут лимит входов за день');
  if(profile.maxLossStreak&&s.lossStreak>=profile.maxLossStreak&&(!profile.cooldownMinutes||now-s.lastLossAt<profile.cooldownMinutes*60000))return fail('Пауза после серии убытков');
  const exposure=Math.min(profile.maxExposurePercent?s.equity*profile.maxExposurePercent/100:Infinity,profile.maxLeverage?s.equity*profile.maxLeverage:Infinity);
  return sizeRisk(profile,intent,instrument,{equity:s.equity,availableFunds:s.availableFunds,
    remainingRisk:Math.max(0,(profile.totalRiskPercent?s.equity*profile.totalRiskPercent/100:Number.MAX_VALUE)-s.openRisk-s.pendingRisk),
    remainingExposure:Math.max(0,(Number.isFinite(exposure)?exposure:Number.MAX_VALUE)-s.exposure-s.pendingExposure)});
}
export interface RiskExecutionPort{
  loadProfile(owner:string,account:string):Promise<RiskProfile>;
  // Transaction serializes ALL manual/bot entries on this account, including pending orders.
  reserveAccount<T>(owner:string,account:string,instrumentId:string,check:(s:BrokerRiskSnapshot,instrument:RiskInstrument,reserve:(sizing:RiskSizing)=>Promise<string>)=>Promise<T>):Promise<T>;
}
export async function reservePreTradeRisk(port:RiskExecutionPort,owner:string,account:string,instrumentId:string,intent:RiskIntent){
  return port.reserveAccount(owner,account,instrumentId,async(snapshot,instrument,reserve)=>{
    const profile=await port.loadProfile(owner,account);
    const sizing=evaluatePreTradeRisk(profile,intent,instrument,snapshot,owner,account);
    if(sizing.reason)return {allowed:false as const,sizing};
    const reservation=await reserve(sizing);
    if(!reservation)throw new Error('Не удалось зарезервировать лимит риска');
    return {allowed:true as const,sizing,reservation};
  });
}
