import { NextRequest, NextResponse } from 'next/server';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { canUseTestBots } from '@/lib/algobots-policy';

const num = z.number().finite();
const schema = z.object({
  seconds: z.number().int().min(60).max(86400), tick: num.positive(),
  horizon: z.enum(['intraday', 'swing']), moex: z.boolean(),
  bars: z.array(z.object({t:num, o:num.positive(), h:num.positive(), l:num.positive(), c:num.positive(), v:num.nonnegative()})).min(1).max(20000),
});
const cache = new Map<string, { at:number; value:unknown; input:z.infer<typeof schema> }>();
const pending = new Map<string, Promise<unknown>>();
const requests = new Map<string, number>();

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

export async function handleSignalRequest(request: NextRequest, getUser:()=>Promise<{id:string;role:unknown}|null>, run=calculate) {
  const user = await getUser();
  if (!user?.id) return NextResponse.json({error:'Требуется вход'},{status:401});
  if (!canUseTestBots(user?.role)) return NextResponse.json({error:'Доступ только ADMIN и OWNER'},{status:403});
  if(Number(request.headers.get('content-length'))>4_000_000) return NextResponse.json({error:'Слишком много данных'},{status:413});
  let input: z.infer<typeof schema>;
  try {
    const text=await request.text();if(text.length>4_000_000)throw new Error();
    input=schema.parse(JSON.parse(text));
  } catch { return NextResponse.json({error:'Некорректные свечи или ТФ'},{status:400}); }
  const now=Date.now()/1000;
  const bars=input.bars.filter(b=>b.t+input.seconds<=now).map(b=>({...b,isComplete:true}));
  const key=createHash('sha256').update(JSON.stringify({...input,bars})).digest('hex');
  const hit=cache.get(key);
  const response=(value:unknown)=>NextResponse.json(value,{headers:{'Cache-Control':'no-store'}});
  if(hit)return response(hit.value);
  if(!pending.has(key)) {
    if(pending.size>=2 || now-(requests.get(user.id)||0)<2)
      return NextResponse.json({error:'Расчёт занят. Повтор через несколько секунд'},{status:429});
    if(requests.size>256)requests.clear();requests.set(user.id,now);
    let resume:unknown;let start=200;
    for(const prior of [...cache.values()].reverse()){
      const old=prior.input;
      if(old.seconds!==input.seconds||old.tick!==input.tick||old.horizon!==input.horizon||old.moex!==input.moex||!old.bars.length)continue;
      const last=bars.findIndex(b=>b.t===old.bars[old.bars.length-1].t);
      const shift=old.bars.findIndex(b=>b.t===bars[0]?.t);
      if(last<200||last>=bars.length-1||shift<0||old.bars.length-shift!==last+1)continue;
      if(!bars.slice(0,last+1).every((b,i)=>['t','o','h','l','c','v'].every(k=>b[k as keyof typeof b]===old.bars[i+shift][k as keyof typeof old.bars[0]])))continue;
      resume=prior.value;start=last+1;break;
    }
    pending.set(key,run({...input,bars,now,_resume:resume,_start:start}).then(value=>{
      if(cache.size>=8)cache.delete(cache.keys().next().value!);
      cache.set(key,{at:now,value,input:{...input,bars}});return value;
    }).finally(()=>pending.delete(key)));
  }
  try{return response(await pending.get(key));}
  catch{return NextResponse.json({error:'Не удалось рассчитать алгоботов. Повторите позже'},{status:503});}
}
