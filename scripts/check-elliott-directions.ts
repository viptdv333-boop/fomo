import assert from 'node:assert/strict';
import { project, type Phase, type WaveCount, type ElliottResult } from '../src/lib/chart/analysis/elliott';
import { ELLIOTT_DEF } from '../src/lib/chart/indicators/elliott-defs';
import { defaultParams } from '../src/lib/chart/indicators/registry';
import { setIndTranslator } from '../src/lib/chart/indicators/ind-text';
import dict from '../src/lib/i18n/dict/elliott';
import { LIGHT_THEME, type SeriesContext } from '../src/lib/chart/types';

// The expected next move is stated relative to an UP first leg (1 / A / W).
// Mirror every case, and use the real projector: completed ABC and WXY carry
// different Projection.dir conventions, so simply negating it is incorrect.
const cases: [Phase, WaveCount['kind'], number, boolean, 1 | -1][] = [
  ['w2','impulse',2,true,1], ['w3','impulse',3,true,-1],
  ['w4','impulse',4,true,1], ['w5','impulse',5,true,-1],
  ['w5done','impulse',5,false,-1], ['wB','zigzag',2,true,1],
  ['wC','zigzag',3,true,-1], ['wCdone','zigzag',3,false,-1],
  ['wX','double_zigzag',2,true,1], ['wY','double_zigzag',3,true,-1],
  ['wYdone','double_zigzag',3,false,-1], ['wXX','triple_zigzag',4,true,1],
  ['wZ','triple_zigzag',5,true,-1], ['wZdone','triple_zigzag',5,false,-1],
  ['wD','triangle',4,true,-1], ['wE','triangle',5,true,-1],
  ['wEdone','triangle',5,false,-1],
];
const params = {...defaultParams(ELLIOTT_DEF), ewTargets:false, ewInvalid:false, ewChannel:false};
let checked = 0;
try {
  for (const lang of ['ru','en','cn'] as const) {
    const messages = dict[lang];
    setIndTranslator((key, vars) => (messages[key] ?? key).replace(/\{(\w+)\}/g, (token, name) => String(vars?.[name] ?? token)));
    const direction = (d:number) => `${d > 0 ? '▲' : '▼'} ${messages[d > 0 ? 'ind.ew.up' : 'ind.ew.down']}`;
    for (const [phase,kind,m,forming,next] of cases) for (const dir of [1,-1] as const) {
      const count:WaveCount = {
        key:phase, degree:'intermediate', kind, dir, forming, complete:!forming,
        pivots:[0,10,4,18,12,22].slice(0,m+1).map((n,i)=>({i:i*10,t:i*3600_000,p:100+dir*n,type:(i%2===1)===(dir===1)?'H':'L',confirmed:i<m || !forming})),
        labels:kind==='impulse'?['1','2','3','4','5'].slice(0,m):['A','B','C','D','E'].slice(0,m),
        score:80,conf:54,ratios:[],startK:0,endK:m,
      };
      const proj=project(count);
      assert.equal(proj.phase,phase);
      const data:ElliottResult={degrees:[{degree:'intermediate',pivotCount:m+1,counts:[count],alt:null,live:{count,proj}}],focus:0,precision:2,analysed:60,minConfidence:40,multi:true};
      const result={plots:[],extra:data};
      const legend=ELLIOTT_DEF.legendItems!(result,params,lang)[0].text;
      assert.ok(legend.includes(direction(forming?proj.dir:dir)),`${lang} ${phase} state: ${legend}`);
      const tip=ELLIOTT_DEF.legendTip!(result,params,lang)!;
      const nextLine=tip.split('\n').find(line=>line.startsWith(messages['ind.ew.nextLabel']+':'))!;
      assert.ok(nextLine.includes(direction(next*dir)),`${lang} ${phase} next: ${nextLine}`);
      assert.ok(!nextLine.includes(direction(-next*dir)),`contradictory next direction: ${nextLine}`);
      assert.ok(!/\{dir\}/.test(legend+tip));
      // Exercise the actual canvas card at the minimum supported chart width.
      // Its complete, wrapped lines must retain both directions inside the card.
      const painted:{text:string;x:number}[]=[];
      const ctx=new Proxy({measureText:(s:string)=>({width:[...s].reduce((n,c)=>n+(c.charCodeAt(0)>255?11:6),0)}),fillText:(text:string,x:number)=>painted.push({text,x})},{get:(o,k)=>Reflect.get(o,k)??(()=>{}),set:(o,k,v)=>Reflect.set(o,k,v)});
      const candles=Array.from({length:60},(_,i)=>({t:i*3600_000,o:100,h:101,l:99,c:100,v:1}));
      const sc={ctx,candles,from:0,to:59,x:(i:number)=>i*10,y:(p:number)=>500-(p-90)*10,paneWidth:640,paneHeight:600,barSpacing:10,options:{locale:lang,fontFamily:'Arial'},theme:LIGHT_THEME} as unknown as SeriesContext;
      ELLIOTT_DEF.drawExtra!(sc,params,result);
      const title=painted.findIndex(l=>l.text===messages['ind.ew.short']);
      assert.ok(title>=0,`missing card: ${phase}`);
      const card=painted.slice(title);
      assert.ok(card.every(l=>ctx.measureText(l.text).width<=300),`clipped card text: ${lang} ${phase}`);
      const cardText=card.map(l=>l.text).join(' ');
      assert.ok(cardText.includes(direction(forming?proj.dir:dir)));
      assert.ok(cardText.includes(direction(next*dir)));
      checked++;
    }
  }
} finally { setIndTranslator(null); }
console.log(`PASS Elliott directions: ${checked} mirrored phase/language cases, real projections, legend, tooltip and narrow canvas card`);
