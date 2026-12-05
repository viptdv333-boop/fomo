/** Early desktop scale before hydration and compact exchange descriptions. No account or network access. */
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { APP_UI_BOOT_SCRIPT } from '../src/lib/native-app';
import { instName, type TerminalInstrument } from '../src/lib/terminal-data';
function boot(scale: string | null, search = '?appui=1&appdesktop=1', blocked = false) {
  const classes = new Set<string>(), style: Record<string,string> = {}, session = new Map<string,string>();
  vm.runInNewContext(APP_UI_BOOT_SCRIPT, {
    document: { documentElement: { classList: { add: (v:string)=>classes.add(v) }, style: { setProperty: (k:string,v:string)=>{style[k]=v;} } } },
    navigator: { userAgent: 'Test Browser', standalone: false }, window: { matchMedia: () => ({ matches: false }) }, matchMedia: () => ({ matches: false }),
    location: { search }, sessionStorage: { getItem:(k:string)=>session.get(k)??null, setItem:(k:string,v:string)=>session.set(k,v), removeItem:(k:string)=>session.delete(k) },
    localStorage: { getItem: (k:string) => { if(blocked) throw Error('blocked'); return k==='fomo-app-desktop-display-scale' ? scale : '80'; } },
  });
  return { classes, style };
}
for(const scale of ['60','70','80','90','100','110','120']) {
  const result=boot(scale);assert(result.classes.has('app-desktop'));assert.equal(result.style['--app-desktop-preferred-scale'],String(Number(scale)/100));
}
for(const scale of [null,'bad','0','10000']) assert.equal(boot(scale).style['--app-desktop-preferred-scale'],'1');
assert(boot('80','?appui=1&appdesktop=1',true).classes.has('app-desktop'));
assert.equal(boot('60','?appui=1&appdesktop=0').style['--app-desktop-preferred-scale'],undefined);
assert.equal(boot('60','?appui=0').classes.has('app-ui'),false);
const name='IMOEX2 – значения индекса МосБиржи за весь торговый день, включая дополнительные сессии';
const index={ticker:'IMOEX2',dataTicker:'IMOEX2',source:'moex',name} as TerminalInstrument;
assert.equal(instName(index,k=>k),'IMOEX2');assert.equal(index.name,name,'Raw catalogue metadata is unchanged');
assert.equal(instName({...index,ticker:'SBER',dataTicker:'SBER',name:'Сбербанк'},k=>k),'Сбербанк');
console.log('PASS desktop boot: 60-120, independent default100, invalid/blocked storage and phone/web isolation; oversized ticker-prefixed chart names compacted without metadata writes');
