import { NextRequest, NextResponse } from 'next/server';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { canUseTestBots } from '@/lib/algobots-policy';
import { TEST_BOTS } from '@/lib/algobots-policy';
import { botSessions } from '@/lib/algobot-sessions';
import {elderConfigError,elderSeconds} from '@/lib/chart/elder-config';
import {isStrategyId,strategyConfigError,strategyDefaults} from '@/lib/chart/strategy-config';

const num = z.number().finite();
const candle=z.object({t:num,o:num.positive(),h:num.positive(),l:num.positive(),c:num.positive(),v:num.nonnegative()});
const tf=z.enum(['1','5','15','60','240','D','W']);
const elderSchema=z.object({
  trendTf:tf.default('240'),pullbackTf:tf.default('60'),entryTf:z.enum(['1','5','15','60','240','D']).default('15'),
  macdFast:num.int().min(1).max(100).default(12),macdSlow:num.int().min(2).max(200).default(26),macdSignal:num.int().min(1).max(100).default(9),
  forcePeriod:num.int().min(1).max(100).default(2),entryTicks:num.int().min(0).max(100).default(1),
  stopMode:z.enum(['structure_atr','structure','atr']).default('structure_atr'),atrPeriod:num.int().min(1).max(100).default(14),
  atrMultiplier:num.min(0).max(10).default(1),stopTicks:num.int().min(0).max(100).default(0),stopLookback:num.int().min(0).max(200).default(0),
}).superRefine((value,ctx)=>{const error=elderConfigError(value);if(error)ctx.addIssue({code:z.ZodIssueCode.custom,message:error});});
const schema = z.object({
  seconds: z.number().int().min(60).max(86400), tick: num.positive(),
  horizon: z.enum(['intraday', 'swing']), moex: z.boolean(),
  bars: z.array(candle).min(1).max(20000),
  source:z.string().regex(/^[a-z0-9_-]{1,30}$/).optional(),
  ticker:z.string().min(1).max(80).optional(),
  adjusted:z.boolean().optional(),
  bots:z.array(z.enum(TEST_BOTS)).max(9).optional(),
  contexts:z.object({hourly:z.array(candle).max(1000),fourHour:z.array(candle).max(1000)}).optional(),
  live:z.object({price:num.positive(),time:num.positive()}).optional(),
  elder:elderSchema.optional(),
  strategies:z.record(z.string(),z.record(z.string(),z.union([num,z.string(),z.boolean()]))).superRefine((values,ctx)=>{
    for(const [id,config] of Object.entries(values)){
      const error=isStrategyId(id)?strategyConfigError(id,config):'Неизвестная стратегия';
      if(error)ctx.addIssue({code:z.ZodIssueCode.custom,message:error,path:[id]});
    }
  }).transform(values=>Object.fromEntries(Object.entries(values).sort(([a],[b])=>a.localeCompare(b)).map(([id,c])=>[id,{...strategyDefaults(id as Parameters<typeof strategyDefaults>[0]),...c}]))).optional(),
});
const cache = new Map<string, { at:number; value:unknown; input:z.infer<typeof schema>; owner:string; calendar:string }>();
const pending = new Map<string, Promise<unknown>>();
const requests = new Map<string, number>();

/** Native TF appends preserve a virtual live entry; historical corrections rebuild it. */
export function compatibleBotContext(old:z.infer<typeof schema>['contexts'],next:z.infer<typeof schema>['contexts']):boolean {
  if(!old||!next)return old===next;
  return (['hourly','fourHour'] as const).every(tf=>{
    const current=new Map(next[tf].map(b=>[b.t,b]));
    const overlap=old[tf].filter(b=>current.has(b.t));
    return (!old[tf].length&&!next[tf].length)||!!overlap.length&&
      overlap.every(b=>['o','h','l','c','v'].every(k=>b[k as keyof typeof b]===current.get(b.t)![k as keyof typeof b]))&&
      (next[tf].at(-1)?.t??0)>=(old[tf].at(-1)?.t??0);
  });
}

function calculate(input: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.ALGOBOTS_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
      ['-I', '-X', 'utf8', path.join(process.cwd(), 'server/algobots/run.py')],
      { stdio:['pipe','pipe','pipe'], windowsHide:true, env:{NODE_ENV:process.env.NODE_ENV, PATH:process.env.PATH, SYSTEMROOT:process.env.SYSTEMROOT} });
    let out = ''; let done = false;
    const finish = (error?: Error, value?: unknown) => { if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(value); };
    const timer = setTimeout(() => { child.kill(); finish(new Error('Расчёт превысил 45 секунд')); },45000);
    child.stdout.on('data', chunk => {out+=chunk.toString();if(out.length>1_500_000){child.kill();finish(new Error('Слишком большой ответ'));}});
    child.stderr.resume(); // Do not expose server paths or environment to a browser.
    child.on('error', () => finish(new Error('Не удалось запустить расчёт')));
    child.stdin.on('error', () => finish(new Error('Расчёт прерван')));
    child.on('close', code => {try{if(code!==0)throw new Error('Ошибка расчёта');finish(undefined,JSON.parse(out));}catch{finish(new Error('Ошибка расчёта'));}});
    child.stdin.end(JSON.stringify(input));
  });
}

export async function handleSignalRequest(request: NextRequest, getUser:()=>Promise<{id:string;role:unknown}|null>, run=calculate,calendar=botSessions) {
  const user = await getUser();
  if (!user?.id) return NextResponse.json({error:'Требуется вход'},{status:401});
  if (!canUseTestBots(user?.role)) return NextResponse.json({error:'Доступ только ADMIN и OWNER'},{status:403});
  if(Number(request.headers.get('content-length'))>4_000_000) return NextResponse.json({error:'Слишком много данных'},{status:413});
  let input: z.infer<typeof schema>;
  try {
    const text=await request.text();if(text.length>4_000_000)throw new Error();
    input=schema.parse(JSON.parse(text));
  } catch { return NextResponse.json({error:'Некорректные свечи или ТФ'},{status:400}); }
  if(input.elder&&input.seconds!==elderSeconds(input.elder.entryTf))return NextResponse.json({error:'Свечи должны соответствовать настроенному экрану входа Элдера'},{status:422});
  const now=Date.now()/1000;
  const bars=input.bars.filter(b=>b.t+input.seconds<=now).map(b=>({...b,isComplete:true}));
  const contexts=input.contexts?{hourly:input.contexts.hourly.filter(b=>b.t+(input.elder?elderSeconds(input.elder.pullbackTf):3600)<=now).map(b=>({...b,isComplete:true})),
    fourHour:input.contexts.fourHour.filter(b=>b.t+(input.elder?elderSeconds(input.elder.trendTf):14400)<=now).map(b=>({...b,isComplete:true}))}:undefined;
  input={...input,bars,...(contexts?{contexts}:{})};
  // Broker calendar reads use this request's keys; errors affect only session bots.
  const session_days=await calendar(input);
  const calendarKey=JSON.stringify(session_days);
  const key=createHash('sha256').update(JSON.stringify([user.id,input,session_days])).digest('hex');
  const hit=cache.get(key);
  const response=(value:unknown)=>NextResponse.json(value,{headers:{'Cache-Control':'no-store'}});
  // Live Elder state must resume from the latest quote, not an older no-quote
  // snapshot with identical closed bars that predates a virtual entry.
  if(hit&&!input.bots?.includes('test10'))return response(hit.value);
  if(!pending.has(key)) {
    if(pending.size>=2 || now-(requests.get(user.id)||0)<2)
      return NextResponse.json({error:'Расчёт занят. Повтор через несколько секунд'},{status:429});
    if(requests.size>256)requests.clear();requests.set(user.id,now);
    let resume:unknown;let start=200;
    for(const prior of [...cache.values()].reverse()){
      const old=prior.input;
      if(prior.owner!==user.id||prior.calendar!==calendarKey||old.source!==input.source||old.ticker!==input.ticker||old.adjusted!==input.adjusted||
         JSON.stringify(old.elder)!==JSON.stringify(input.elder)||
         JSON.stringify(old.strategies)!==JSON.stringify(input.strategies)||
         !compatibleBotContext(old.contexts,input.contexts)||
         old.seconds!==input.seconds||old.tick!==input.tick||old.horizon!==input.horizon||old.moex!==input.moex||!old.bars.length)continue;
      const last=bars.findIndex(b=>b.t===old.bars[old.bars.length-1].t);
      const shift=old.bars.findIndex(b=>b.t===bars[0]?.t);
      if(last<200||last>=bars.length||shift<0||old.bars.length-shift!==last+1)continue;
      if(!bars.slice(0,last+1).every((b,i)=>['t','o','h','l','c','v'].every(k=>b[k as keyof typeof b]===old.bars[i+shift][k as keyof typeof old.bars[0]])))continue;
      resume=prior.value;start=last+1;break;
    }
    pending.set(key,run({...input,bars,now,session_days,_resume:resume,_start:start}).then(value=>{
      if(cache.size>=8)cache.delete(cache.keys().next().value!);
      cache.delete(key);cache.set(key,{at:now,value,input:{...input,bars},owner:user.id,calendar:calendarKey});return value;
    }).finally(()=>pending.delete(key)));
  }
  try{return response(await pending.get(key));}
  catch{return NextResponse.json({error:'Не удалось рассчитать алгоботов. Повторите позже'},{status:503});}
}
