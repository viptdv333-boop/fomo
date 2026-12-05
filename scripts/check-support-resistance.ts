import assert from 'node:assert/strict';
import { defaultParams, getIndicatorDef, sanitizeParams } from '../src/lib/chart/indicators/registry';
import { supportResistance } from '../src/lib/chart/indicators/support-resistance';
import { IndicatorSeries } from '../src/lib/chart/indicators/series';
import type { Candle, SeriesContext } from '../src/lib/chart/types';
import { IndicatorsController } from '../src/lib/chart/indicators/controller';
import dict from '../src/lib/i18n/dict/chartind';
const def = getIndicatorDef('auto_key_levels')!, defaults = defaultParams(def), p = { ...defaults, srStrength: 2, srMergePct: 0, srMinTouches: 2 };
const cs: Candle[] = Array.from({ length: 64 }, (_, i) => { const c = [100,102,104,102,100,98,96,98][i % 8]; return { t: Date.UTC(2026,10,1) + i * 3600_000, o: c, h: c+1, l: c-1, c, v: 0 }; });
assert.equal(def.usesPivotData, undefined); assert.ok(!def.params.some(p => /key(POC|VA|On)|keyStart/.test(p.key)));
for (const locale of ['ru', 'en', 'cn'] as const) {
 assert.ok(dict[locale]['ind.auto_key_levels.name']);
 for (const param of def.params) assert.ok(dict[locale][`ind.p.${param.key}`]);
 for (const key of ['srStrength','srLookback','srMergePct','srMinTouches','srMaxLevels']) assert.ok(dict[locale][`ind.sr.help.${key}`]);
}
assert.equal(dict.ru['ind.auto_key_levels.name'], 'Поддержки и сопротивления');
const result = supportResistance(cs, p);
assert.deepEqual(result.levels.map(l => [l.value,l.side]), [[95,'support'],[105,'resistance']]);
assert.ok(result.levels.every(l => l.touches >= 7 && l.confirmed < cs.length));
assert.deepEqual(supportResistance(cs.map(c => ({...c,v:1e9})),p),result); // ticker volume is irrelevant
const raw = def.compute(cs,p,{ flow:null,intervalMs:3600_000,pivotData: { readCandles:()=>{throw Error('must not fetch');} } as any });
assert.equal(raw.levels!.length,2); assert.ok(raw.levels!.every(l=>l.scale===true&&l.customDraw===true));
const forming = [...cs,{...cs[0],t:Date.now(),h:1000,l:-100,c:500}];
assert.deepEqual((def.compute(forming,p,{flow:null,intervalMs:3600_000}).extra as any).levels,result.levels); // unfinished candle cannot confirm a pivot
for (let n=10;n<cs.length;n++) {
 const before=supportResistance(cs.slice(0,n),p).turns;
 assert.deepEqual(before,result.turns.filter(t=>t.confirmed<n)); // no unconfirmed future extrema
}
assert.equal(supportResistance(cs,{...p,srMinTouches:20}).notice,'filtered');
assert.equal(supportResistance(cs,{...p,srShowSupport:false,srShowResistance:false}).notice,'hidden');
assert.equal(supportResistance(cs.slice(0,3),p).notice,'history');
assert.equal(supportResistance(cs.map((c,i)=>({...c,c:i,h:i+1,l:i-1})),p).notice,'turns');
assert.equal(supportResistance(cs,{...p,srShowSupport:false}).levels.every(l=>l.side==='resistance'),true);
assert.doesNotThrow(()=>def.compute([],defaults,{flow:null,intervalMs:3600_000}));
assert.equal(sanitizeParams(def,{keyOn_d:true} as any).srLookback,defaults.srLookback);
const controller = new IndicatorsController();
controller.restore(JSON.stringify([{id:'auto_key_levels',params:{keyOn_d:true},style:{levels:{'0':{value:9999}},tf:{days:false}}}]));
assert.equal(controller.list()[0].params.srLookback,defaults.srLookback);
assert.equal(controller.list()[0].style?.levels,undefined); assert.equal(controller.list()[0].style?.tf?.days,false);
const series=new IndicatorSeries('sr',def,p,{getCandles:()=>cs,getPrecision:()=>2,getIntervalMs:()=>3600_000});
assert.deepEqual(series.range(cs,60,63),[95,105]); // levels remain in the visible price scale
assert.equal(series.title(),'Поддержки и сопротивления');
const segments:number[][]=[],texts:string[]=[];let start:number[]=[];
const ctx=new Proxy({moveTo:(x:number,y:number)=>{start=[x,y];},lineTo:(x:number,y:number)=>segments.push([...start,x,y]),fillText:(s:string)=>texts.push(s),measureText:(s:string)=>({width:s.length*6})},{get:(o,k)=>Reflect.get(o,k)??(()=>{}),set:(o,k,v)=>Reflect.set(o,k,v)});
const sc={ctx,candles:cs,from:0,to:63,x:(i:number)=>i*8,y:(v:number)=>600-v*4,paneWidth:600,paneHeight:300,barSpacing:8,options:{locale:'ru-RU',fontFamily:'Arial',maxLineWidth:0,showVolume:false},theme:{textMuted:'#777777'}} as unknown as SeriesContext;
series.draw(sc);assert.equal(segments.length,2);assert.ok(segments.every(([x,y,x2,y2])=>y===y2&&x>=0&&x2===600));
assert.ok(texts.some(s=>s.startsWith('Поддержка'))&&texts.some(s=>s.startsWith('Сопротивление')));
assert.ok(texts.every(s=>!/POC|VAH|VAL|OHLC/.test(s)));
texts.length=0;def.drawExtra!(sc,{...p,srShowLabels:false},raw);assert.equal(texts.length,0);
const empty=def.compute(cs,{...p,srMinTouches:20});def.drawExtra!(sc,p,empty);assert.ok(texts.some(s=>s.includes('Нет уровней')));
const large=Array.from({length:5000},(_,i)=>({...cs[i%cs.length],t:i*3600_000}));
const before=performance.now();supportResistance(large,{...defaults,srLookback:5000});const elapsed=performance.now()-before;assert.ok(elapsed<1000,`slow ${elapsed}ms`);
console.log(`PASS S/R: exact horizontal levels, side/touch filters, no volume/feed dependency, no future/open-bar pivots, legacy layout migration, visible autoscale, actual Canvas lines/labels/empty feedback; 5000 bars ${elapsed.toFixed(1)}ms`);
