import assert from 'node:assert/strict';
import {IndicatorsController} from '../src/lib/chart/indicators/controller';
import {getIndicatorDef,defaultParams} from '../src/lib/chart/indicators/registry';
import type {BotResponse} from '../src/lib/chart/algobots';
// Exercise the production controller grouping/result routing without a canvas.
const controller=Object.create(IndicatorsController.prototype) as any;
const now=Date.now(),bars=Array.from({length:250},(_,i)=>({t:now-(251-i)*900000,o:100,h:101,l:99,c:100,v:100}));
const engine={getIntervalMs:()=>900000,getCandles:()=>bars,getPrecision:()=>2,isTransformed:()=>false,flow:{sourceName:'bybit',nativeTick:.01,wallShiftMs:0},opts:{scaleSymbol:'BTCUSDT',intervalLabel:'15м'}};
Object.assign(controller,{botAllowed:true,botUser:'owner',mathAdjusted:false,botRequestTargets:new Map(),botResults:new Map(),mathResults:new Map(),refresh:()=>{},emit:()=>{},dataOf:()=>engine});
const make=(id:string,uid=id,params={})=>{const def=getIndicatorDef(id)!;return {inst:{id,uid,params:{...defaultParams(def),...params},visible:true},def,series:{invalidate:()=>{}}};};
controller.items=Array.from({length:8},(_,i)=>make('test'+(i+2)));
let inputs=controller.botInputs();assert.equal(inputs.length,1,'eight shared histories must be one request');assert.equal(Object.keys(inputs[0].body.strategies!).length,8);
const firstKey=inputs[0].key;controller.items.push(make('test3','rsi-custom',{strategyRsiPeriod:7}));
inputs=controller.botInputs();assert.equal(inputs.length,2,'same strategy with conflicting config gets its own batch');
assert.equal(inputs[0].key,firstKey);assert.equal(inputs[1].body.strategies!.test3.rsiPeriod,7);
for(const input of inputs){const response:BotResponse={version:'test',evaluatedAt:1,bots:Object.fromEntries(input.ids.map((id:string)=>[id,{active:null,events:[],status:'',dynamicLevel:null,rule:String(input.body.strategies![id as 'test3']?.rsiPeriod??id)}]))};controller.setBotResult(input.key,{response});}
const rsi=controller.items.find((i:any)=>i.inst.uid==='test3'),custom=controller.items.find((i:any)=>i.inst.uid==='rsi-custom');
assert.equal(controller.botView(rsi).response.bots.test3.rule,'2');assert.equal(controller.botView(custom).response.bots.test3.rule,'7');
assert.deepEqual(Object.keys(controller.botView(rsi).response.bots),['test3'],'per-instance result excludes unrelated bots/history');
controller.items[0].inst.params.strategyNoiseDays=5;
inputs=controller.botInputs();assert.notEqual(inputs[0].key,firstKey,'config affects request identity');
controller.setBotAccess('different-user','OWNER');assert.equal(controller.botResults.size,0);assert.equal(controller.botRequestTargets.size,0);
console.log('PASS actual controller: eight bots in one request, conflicting same-bot config isolated, per-instance results routed correctly, config identities and account reset');
