import assert from "node:assert/strict";
import { rollingLsma, autoVwapStart, pivotHighLow } from "../src/lib/chart/indicators/classic-extra-defs";
import { getIndicatorDef, defaultParams, INDICATOR_DEFS } from "../src/lib/chart/indicators/registry";
const candle = (i: number, close = i + 1) => ({ t: Date.UTC(2026, 0, 1) + i * 60_000, o: close, h: close + 1, l: close - 1, c: close, v: i + 1 });
let checks = 0;
const near = (a: number, b: number) => { checks++; assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`); };
function reference(x: number[], n: number, off: number) {
  const out = new Array(x.length).fill(NaN);
  for (let i = n - 1; i < x.length; i++) {
    const ys = x.slice(i - n + 1, i + 1); if (ys.some(v => !Number.isFinite(v))) continue;
    const mx = (n - 1) / 2, my = ys.reduce((a,b) => a+b,0)/n;
    let cov = 0, variance = 0; for (let j = 0; j < n; j++) { cov += (j-mx)*(ys[j]-my); variance += (j-mx)**2; }
    const slope = variance ? cov/variance : 0; out[i] = my + slope * (n - 1 - off - mx);
  } return out;
}
for (const n of [1,2,5,25,100]) for (const off of [-3,0,2,30]) {
  const x = Array.from({length:160},(_,i)=>Math.sin(i)*3+i/4); x[41]=NaN;
  const got = rollingLsma(x,n,off), want=reference(x,n,off);
  for(let i=0;i<x.length;i++) if(Number.isNaN(want[i])) assert.ok(Number.isNaN(got[i])); else near(got[i],want[i]);
}
const cs=Array.from({length:150},(_,i)=>candle(i,Math.sin(i)*3+100));
for(const left of [1,2,5,17])for(const right of [1,3,9]) {
  const got=pivotHighLow(cs,left,right);
  for(let i=0;i<cs.length;i++) {
    const valid=i>=left&&i+right<cs.length;
    const hi=valid&&cs.slice(i-left,i).every(c=>c.h<=cs[i].h)&&cs.slice(i+1,i+right+1).every(c=>c.h<cs[i].h);
    const lo=valid&&cs.slice(i-left,i).every(c=>c.l>=cs[i].l)&&cs.slice(i+1,i+right+1).every(c=>c.l>cs[i].l);
    assert.equal(Number.isFinite(got.high[i]),hi);assert.equal(Number.isFinite(got.low[i]),lo);checks+=2;
  }
  // Appending bars cannot move already confirmed markers.
  const extended=pivotHighLow([...cs,candle(150)],left,right);
  for(let i=0;i<cs.length-right;i++) assert.ok(Object.is(got.high[i],extended.high[i]));
}
for(const id of ['lsma','vwap_auto','pivots_hl','open_interest']) {const d=getIndicatorDef(id);assert.ok(d,id);assert.equal(INDICATOR_DEFS.filter(x=>x.id===id).length,1);}
assert.equal(autoVwapStart(cs,'highest',20,60_000,0),cs.map(c=>c.h).slice(-20).lastIndexOf(Math.max(...cs.slice(-20).map(c=>c.h)))+130);
assert.equal(autoVwapStart(cs,'volume',20,60_000,0),149);
const months=[{...candle(0),t:Date.UTC(2026,0,31,20,30)},{...candle(1),t:Date.UTC(2026,0,31,21,30)}];
assert.equal(autoVwapStart(months,'month',10,86400_000,3*3600_000),1);
assert.equal(autoVwapStart(months,'auto',10,86400_000,3*3600_000),1);
const vd=getIndicatorDef('vwap_auto')!, p={...defaultParams(vd),vaAnchor:'volume',length:3,vaBands:1,source:'close'};
const v=vd.compute([candle(0,10),candle(1,20),candle(2,30)],p,{flow:null,intervalMs:60_000});assert.ok(Number.isNaN(v.plots[0].data[1]));near(v.plots[0].data[2],30);
const zero=vd.compute([ {...candle(0),v:0} ],p,{flow:null,intervalMs:60_000});assert.ok(Number.isNaN(zero.plots[0].data[0]));
const oi=getIndicatorDef('open_interest')!, oiP=defaultParams(oi);
const tb={n:2,t:new Float64Array([cs[0].t,cs[1].t]),col:{fiz_long:new Float64Array([10,NaN]),yur_long:new Float64Array([30,50])}};
const result=oi.compute(cs.slice(0,2),oiP,{flow:null,intervalMs:60_000,algo:{futoi:tb} as any});
assert.equal(result.plots.length,1);near(result.plots[0].data[0],40);near(result.plots[0].data[1],40);assert.ok(!Array.from(result.plots[0].data).includes(80),'No long+short double count');
assert.equal(oi.compute(cs,oiP,{flow:null,intervalMs:60_000}).plots.length,0,'No access/data is not a zero OI');
console.log(`${checks} mathematical/pivot comparisons + registry, exchange-time VWAP, no-volume and family OI checks PASS`);
