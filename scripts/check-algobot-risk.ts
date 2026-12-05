import assert from 'node:assert/strict';
import {DEFAULT_RISK,riskProfileError,sizeRisk,type RiskProfile,type RiskInstrument} from '../src/lib/chart/algobot-risk';
import {evaluatePreTradeRisk,reservePreTradeRisk,type BrokerRiskSnapshot,type RiskExecutionPort} from '../src/lib/algobot-risk-server';
import {isMirroredKind} from '../src/lib/userdata-sync';
async function main(){
  const p:RiskProfile={...DEFAULT_RISK,enabled:true,capital:100000,slippageTicks:0,commissionPerUnit:0,maxExposurePercent:0,maxLeverage:0};
  const instrument:RiskInstrument={model:'linear',currency:'RUB',pointValue:10,quantityStep:1,minQuantity:1,tick:.01,marginPerUnit:500};
  const intent={entry:100,stop:99,side:1 as const,riskScalePercent:100};
  assert.equal(sizeRisk(p,intent,instrument).quantity,100);
  assert.equal(sizeRisk(p,{...intent,side:-1,stop:101},instrument).quantity,100);
  assert.equal(sizeRisk(p,{...intent,riskScalePercent:50},instrument).quantity,50);
  assert.equal(sizeRisk({...p,commissionPerUnit:2,slippageTicks:5},intent,instrument).quantity,80);
  assert.equal(sizeRisk(p,intent,{...instrument,quantityStep:3}).quantity,99);
  assert.equal(sizeRisk({...p,maxQuantity:12},intent,instrument).quantity,12);
  assert.equal(sizeRisk({...p,maxLeverage:.1},intent,instrument).quantity,10);
  assert.equal(sizeRisk({...p,maxExposurePercent:5},intent,instrument).quantity,5);
  assert.equal(sizeRisk({...p,riskMode:'fixed',fixedRisk:200},intent,instrument).quantity,20);
  assert.equal(sizeRisk({...p,totalRiskPercent:.1},intent,instrument).quantity,10);
  assert.equal(sizeRisk({...p,riskMode:'fixed',fixedRisk:1},intent,{...instrument,pointValue:3,quantityStep:.1,minQuantity:.1}).quantity,.3,'decimal lot remains on its lattice');
  assert.ok(sizeRisk(p,intent,{...instrument,quantityStep:1e-30}).reason,'unrepresentable lot step fails without a rounding loop');
  for(const patch of [{enabled:false},{paused:true},{capital:0},{allowLong:false}])assert.ok(sizeRisk({...p,...patch},intent,instrument).reason);
  for(const patch of [{pointValue:0},{quantityStep:0},{currency:'USD'},{pointValue:NaN}])assert.ok(sizeRisk(p,intent,{...instrument,...patch}).reason);
  assert.ok(sizeRisk(p,{...intent,stop:100},instrument).reason);
  assert.ok(sizeRisk(p,{...intent,riskScalePercent:101},instrument).reason);
  assert.ok(riskProfileError({...p,maxPositions:1.5}));
  assert.ok(isMirroredKind('algobot_risk'));
  const now=Date.now(),snapshot:BrokerRiskSnapshot={owner:'user',account:'account',currency:'RUB',connected:true,verified:true,asOf:now,equity:100000,availableFunds:100000,
    dayStartEquity:100000,weekStartEquity:100000,peakEquity:100000,dayPnl:0,weekPnl:0,openRisk:0,pendingRisk:0,exposure:0,pendingExposure:0,positions:0,pendingPositions:0,tradesDay:0,lossStreak:0,lastLossAt:0};
  const check=(s:Partial<BrokerRiskSnapshot>={})=>evaluatePreTradeRisk(p,intent,instrument,{...snapshot,...s},'user','account',now);
  assert.equal(check().quantity,100);
  for(const patch of [{connected:false},{verified:false},{owner:'other'},{account:'other'},{asOf:now-16000},{asOf:now+1},{currency:'USD'},
    {dayPnl:-3000},{weekPnl:-6000},{peakEquity:120000},{positions:5},{pendingPositions:5},{tradesDay:20},{lossStreak:3,lastLossAt:now-60000},
    {openRisk:5000},{pendingRisk:5000},{availableFunds:0},{dayStartEquity:NaN},{pendingPositions:.5}])assert.ok(check(patch).reason,JSON.stringify(patch));
  assert.equal(check({openRisk:4500,pendingRisk:300}).quantity,20,'includes reserved risk');
  assert.equal(check({availableFunds:1000}).quantity,2,'available funds override manually entered capital');
  assert.equal(check({equity:50000,dayStartEquity:50000,weekStartEquity:50000,peakEquity:50000}).quantity,50,'live equity replaces reference capital');
  // A deterministic adapter exercises the transaction contract: simultaneous bot
  // entries cannot spend the same remaining account budget twice.
  let pendingRisk=0,tail=Promise.resolve(),reservations=0;
  const port:RiskExecutionPort={loadProfile:async()=>({...p,totalRiskPercent:1}),reserveAccount:async(owner,account,instrumentId,fn)=>{
    assert.equal(instrumentId,'FUTURE');const prior=tail;let unlock!:()=>void;tail=new Promise<void>(r=>{unlock=r;});await prior;
    try{return await fn({...snapshot,asOf:Date.now(),pendingRisk},instrument,async sizing=>{pendingRisk+=sizing.risk;return 'reservation-'+(++reservations);});}finally{unlock();}
  }};
  const results=await Promise.all([reservePreTradeRisk(port,'user','account','FUTURE',intent),reservePreTradeRisk(port,'user','account','FUTURE',intent)]);
  assert.equal(results.filter(r=>r.allowed).length,1);assert.equal(reservations,1);assert.equal(pendingRisk,1000);
  console.log('PASS risk: linear futures valuation, steps, fees/slippage, long/short, individual bot reduction, account loss/exposure/funds/pending limits, freshness/owner guards and serialized reservation port; no broker/order calls');
}
void main().catch(e=>{console.error(e);process.exitCode=1});
