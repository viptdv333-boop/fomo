import assert from 'node:assert/strict';
import {botRequirement,botStatus} from '../src/lib/chart/algobot-status';
import type {BotResult,BotView} from '../src/lib/chart/algobots';
import {defaultParams,getIndicatorDef} from '../src/lib/chart/indicators/registry';

const waiting:BotView={allowed:true,offsetMs:0};
assert.equal(botStatus(waiting,'test10',3600,'intraday').state,'loading','Elder fetches its own configured entry timeframe');
assert.equal(botStatus(waiting,'test7',3600,'intraday').state,'blocked','ORB retains its fixed working TF');
assert.match(botStatus(waiting,'test7',900,'swing').message,/Интрадей/);
assert.equal(botStatus(waiting,'test10',900,'intraday').state,'loading');
assert.match(botRequirement('test9',900,'intraday'),/1ч/);
assert.match(botRequirement('test3',900,'intraday',true),/временные/);
assert.equal(botStatus({...waiting,allowed:false},'test10',900,'intraday').state,'blocked');
assert.equal(botStatus({...waiting,error:'Недоступны данные'},'test10',900,'intraday').message,'Недоступны данные');
const bot:BotResult={active:null,events:[],trades:[],rule:'MACD 4ч',status:'',dynamicLevel:null};
const view:BotView={...waiting,response:{bots:{test10:bot},version:'test',evaluatedAt:0}};
assert.equal(botStatus(view,'test10',900,'intraday').state,'waiting','no entry must not masquerade as loading or missing drawing');
bot.status='Нужна история 4ч';assert.equal(botStatus(view,'test10',900,'intraday').message,bot.status);bot.status='';
for(const side of [1,-1]){
  bot.active={side,entry:100,stop:99,t:0,at:0};
  const status=botStatus(view,'test10',900,'intraday');
  assert.equal(status.state,'active');assert.match(status.message,side===1?/ЛОНГ/:/ШОРТ/);
}
const def=getIndicatorDef('test10')!,params=defaultParams(def);
const wrong=def.compute([],params,{flow:null,intervalMs:3600000,bot:waiting});
assert.equal(wrong.error,undefined);assert.equal(wrong.pending,true);assert.equal(wrong.levels,undefined);
console.log('PASS bot status: immediate TF/horizon guidance, loading, missing data, waiting, active long/short, access and transformed candles');
