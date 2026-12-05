import assert from 'node:assert/strict';
import { defaultParams, getIndicatorDef, sanitizeParams } from '../src/lib/chart/indicators/registry';
import { supportResistance } from '../src/lib/chart/indicators/support-resistance';
import { IndicatorSeries } from '../src/lib/chart/indicators/series';
import type { Candle, SeriesContext } from '../src/lib/chart/types';
import { IndicatorsController } from '../src/lib/chart/indicators/controller';
import dict from '../src/lib/i18n/dict/chartind';
const def = getIndicatorDef('auto_key_levels')!, defaults = defaultParams(def), p = { ...defaults, srStrength: 2, srZoneAtr: .1, srMinTouches: 2 };
const cs: Candle[] = Array.from({ length: 64 }, (_, i) => { const c = [100,102,104,102,100,98,96,98][i % 8]; return { t: Date.UTC(2026,10,1) + i * 3600_000, o: c, h: c+1, l: c-1, c, v: 0 }; });
assert.equal(def.usesPivotData, undefined); assert.ok(!def.params.some(p => /key(POC|VA|On)|keyStart/.test(p.key)));
for (const locale of ['ru', 'en', 'cn'] as const) {
 assert.ok(dict[locale]['ind.auto_key_levels.name']);
 for (const param of def.params) assert.ok(dict[locale][`ind.p.${param.key}`]);
 for (const key of ['srStrength','srLookback','srZoneAtr','srReactionAtr','srMinTouches','srMaxLevels']) assert.ok(dict[locale][`ind.sr.help.${key}`]);
}
assert.equal(dict.ru['ind.auto_key_levels.name'], 'Поддержки и сопротивления');
const result = supportResistance(cs, p);
assert.deepEqual(result.levels.map(l => [l.value,l.side]), [[95,'support'],[105,'resistance']]);
assert.ok(result.levels.every(l => l.touches >= 5 && l.confirmed < cs.length));
assert.deepEqual(supportResistance(cs.map(c => ({...c,v:1e9})),p),result); // ticker volume is irrelevant
const raw = def.compute(cs,p,{ flow:null,intervalMs:3600_000,pivotData: { readCandles:()=>{throw Error('must not fetch');} } as any });
assert.equal(raw.levels!.length,2); assert.ok(raw.levels!.every(l=>l.scale===false&&l.customDraw===true));
const forming = [...cs,{...cs[0],t:Date.now(),h:1000,l:-100,c:500}];
assert.deepEqual((def.compute(forming,p,{flow:null,intervalMs:3600_000}).extra as any).levels,result.levels); // unfinished candle cannot confirm a pivot
for (let n=15;n<cs.length;n++) {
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
assert.equal(series.range(cs,60,63),null); // zones never compress the candle price scale
assert.equal(series.title(),'Поддержки и сопротивления');
const segments:number[][]=[],rects:number[][]=[],texts:string[]=[],labelYs:number[]=[];let start:number[]=[];
const ctx=new Proxy({moveTo:(x:number,y:number)=>{start=[x,y];},lineTo:(x:number,y:number)=>segments.push([...start,x,y]),fillText:(s:string,_x:number,y:number)=>{texts.push(s);labelYs.push(y);},fillRect:(...values:number[])=>rects.push(values),measureText:(s:string)=>({width:s.length*6})},{get:(o,k)=>Reflect.get(o,k)??(()=>{}),set:(o,k,v)=>Reflect.set(o,k,v)});
const sc={ctx,candles:cs,from:0,to:63,x:(i:number)=>i*8,y:(v:number)=>600-v*4,paneWidth:600,paneHeight:300,barSpacing:8,options:{locale:'ru-RU',fontFamily:'Arial',maxLineWidth:0,showVolume:false},theme:{textMuted:'#777777'}} as unknown as SeriesContext;
series.draw(sc);assert.equal(segments.length,2);assert.ok(segments.every(([x,y,x2,y2])=>y===y2&&x>=0&&x2===600));
assert.ok(texts.some(s=>s.startsWith('Поддержка'))&&texts.some(s=>s.startsWith('Сопротивление')));
assert.ok(texts.every(s=>!/POC|VAH|VAL|OHLC/.test(s)));
texts.length=0;rects.length=0;def.drawExtra!(sc,{...p,srShowLabels:false},raw);assert.equal(texts.length,0);assert.equal(rects.length,2);
rects.length=0;def.drawExtra!(sc,{...p,srShowLabels:false,srShowZones:false},raw);assert.equal(rects.length,0);
labelYs.length=0;def.drawExtra!({...sc,y:()=>100},p,raw);assert.ok(labelYs.length===2&&Math.abs(labelYs[0]-labelYs[1])>=18);
const empty=def.compute(cs,{...p,srMinTouches:20});def.drawExtra!(sc,p,empty);assert.ok(texts.some(s=>s.includes('Нет подтверждённых')));
// An old one-turn layout is upgraded to the minimum of two independent tests.
assert.equal(sanitizeParams(def,{srLookback:500,srMinTouches:1,srMergePct:.15}).srMinTouches,2);
// Losing a support twice removes old tests even after price returns above it.
const broken=[...cs,...[90,89,100,101,100].map((c,i)=>({...cs[0],t:cs.at(-1)!.t+(i+1)*3600_000,o:c,c,h:c+1,l:c-1}))];
assert.ok(!supportResistance(broken,p).levels.some(l=>l.side==='support'&&l.value===95));
// A breached support is not automatically relabeled resistance with its old count.
assert.ok(!supportResistance(broken.slice(0,66),p).levels.some(l=>l.side==='resistance'&&l.value===95));
const retests=[...broken,...Array.from({length:48},(_,i)=>{const c=[90,92,94,92,90,88,86,88][i%8];return {...cs[0],t:broken.at(-1)!.t+(i+1)*3600_000,o:c,c,h:c+1,l:c-1};})];
const flipped=supportResistance(retests,p).levels.find(l=>l.side==='resistance'&&l.value===95);
assert.ok(flipped&&flipped.touches>=2&&flipped.first>=broken.length);
// A single swing is not a repeatedly defended level; small reactions are filtered.
assert.equal(supportResistance(cs.slice(0,24),p).levels.length,0);
assert.equal(supportResistance(cs,{...p,srReactionAtr:5}).levels.length,0);
// Neighboring reaction prices form one area rather than duplicate thin lines.
const near=cs.map((c,i)=>({...c,l:c.l+(i%16>=8?.05:0)}));
const nearResult=supportResistance(near,{...p,srZoneAtr:.35});
assert.equal(nearResult.levels.filter(l=>l.side==='support').length,1);
assert.ok(nearResult.levels[0].lo<=95&&nearResult.levels[0].hi>=95.05);
for(const factor of [1e-6,1e6]) {
 const scaled=supportResistance(cs.map(c=>({...c,o:c.o*factor,h:c.h*factor,l:c.l*factor,c:c.c*factor})),p);
 assert.deepEqual(scaled.levels.map(l=>[Math.round(l.value/factor),l.touches,l.side]),result.levels.map(l=>[l.value,l.touches,l.side]));
}
const large=Array.from({length:5000},(_,i)=>({...cs[i%cs.length],t:i*3600_000}));
const before=performance.now();supportResistance(large,{...defaults,srLookback:5000});const elapsed=performance.now()-before;assert.ok(elapsed<1000,`slow ${elapsed}ms`);
console.log(`PASS S/R: exact horizontal levels, side/touch filters, no volume/feed dependency, no future/open-bar pivots, legacy layout migration, unchanged candle scale, actual Canvas lines/labels/empty feedback; 5000 bars ${elapsed.toFixed(1)}ms`);
