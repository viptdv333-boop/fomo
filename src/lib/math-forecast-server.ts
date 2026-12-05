/** Immutable forecast journal + bounded CPU queue. No orders or broker credentials. */
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, open, link, unlink, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { NextRequest, NextResponse } from 'next/server';
import { canUseTestBots } from './algobots-policy';
import { scoreMathForecast, type MathRequest, type MathCalculation, type MathForecast, type MathPacket, type MathHistoryItem } from './chart/math-forecast';

const num = z.number().finite();
const schema = z.object({
  source: z.string().min(1).max(40).regex(/^[\w-]+$/), ticker: z.string().min(1).max(100),
  seconds: z.number().int().min(1).max(366 * 86400), horizon: z.number().int().min(5).max(120),
  history: z.number().int().min(300).max(5000), adjusted: z.boolean(),
  bars: z.array(z.object({t: num.positive(), o: num.positive(), h: num.positive(), l: num.positive(), c: num.positive(), v: num.nonnegative()})).min(250).max(5000),
}).strict();
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
type Runner = (input: MathRequest) => Promise<MathCalculation>;
type Job = {state: 'queued' | 'running'; input: MathRequest; requestedAt: number; file: string};
class ModelCalculationError extends Error {}

function modelRevision() {
  const root = path.join(process.cwd(), 'server/math-model');
  const files = ['run.py', ...readdirSync(path.join(root, 'vendor')).filter(f => f.endsWith('.py')).sort().map(f => 'vendor/' + f)];
  return hash(files.map(f => f + '\n' + hash(readFileSync(path.join(root, f), 'utf8'))).join('\n'));
}
const pointSchema = z.object({step: z.number().int().nonnegative(), median: num.positive(), low: num.positive(), high: num.positive()});
const outputSchema = z.object({
  modelVersion: z.string(), points: z.array(pointSchema).min(6).max(121), direction: z.string(),
  probabilities: z.object({p_up: num.min(0).max(1), p_down: num.min(0).max(1), p_flat: num.min(0).max(1)}),
  observations: z.number().int().positive(), trajectoryCount: z.number().int().positive(),
  probabilityKind: z.string(), warnings: z.array(z.string()), elapsedSeconds: num.nonnegative(),
});
export function validateMathCalculation(value: unknown, input: MathRequest): MathCalculation {
  const v = outputSchema.parse(value);
  if (v.points.length !== input.horizon + 1 || v.points.some((p,i) => p.step !== i || p.low > p.median || p.median > p.high)
    || Math.abs(v.points[0].median - input.bars.at(-1)!.c) > input.bars.at(-1)!.c * 1e-9
    || Math.abs(v.probabilities.p_up + v.probabilities.p_down + v.probabilities.p_flat - 1) > 1e-6) throw new Error('Invalid forecast distribution');
  return v;
}
function calculate(input: MathRequest): Promise<MathCalculation> {
  return new Promise((resolve, reject) => {
    const localPython = path.join(process.cwd(), process.platform === 'win32' ? '.venv-math/Scripts/python.exe' : '.venv-math/bin/python');
    const python = process.env.MATH_MODEL_PYTHON || (existsSync(localPython) ? localPython : process.platform === 'win32' ? 'python' : 'python3');
    const child = spawn(python, ['-I', '-X', 'utf8', path.join(process.cwd(), 'server/math-model/run.py')], {
      windowsHide: true, stdio: ['pipe','pipe','pipe'],
      env: {NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, TEMP: process.env.TEMP, TMP: process.env.TMP,
        OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1', MKL_NUM_THREADS: '1', NUMEXPR_NUM_THREADS: '1', PYTHONHASHSEED: '0'},
    });
    let out = '', done = false;
    const finish = (error?: Error, value?: MathCalculation) => {if(done)return; done=true; clearTimeout(timer); error ? reject(error) : resolve(value!);};
    const timer = setTimeout(() => {child.kill(); finish(new Error('Расчёт модели превысил 180 секунд'));},180000);
    child.stdout.on('data', b => {out += b.toString(); if(out.length > 150000) {child.kill(); finish(new Error('Некорректный ответ модели'));}});
    child.stderr.resume();
    child.on('error', () => finish(new Error('Не удалось запустить Python модели')));
    child.stdin.on('error', () => finish(new Error('Расчёт модели прерван')));
    child.on('close', code => {try {if(code)throw new Error(); finish(undefined,validateMathCalculation(JSON.parse(out),input));} catch {finish(new Error('Модель не рассчитана: проверьте историю и зависимости Python'));}});
    child.stdin.end(JSON.stringify(input));
  });
}

async function readJson<T>(file: string): Promise<T | undefined> {
  try {return JSON.parse(await readFile(file,'utf8'));} catch(e) {if((e as NodeJS.ErrnoException).code === 'ENOENT')return; throw e;}
}
/** Atomic first-writer-wins publication: a crash cannot leave half a forecast at the final path. */
async function publish(file: string, value: unknown) {
  await mkdir(path.dirname(file), {recursive: true, mode: 0o700});
  const tmp = path.join(path.dirname(file),randomUUID()+'.tmp'), h = await open(tmp,'wx',0o600);
  try {await h.writeFile(JSON.stringify(value)); await h.sync();} finally {await h.close();}
  try {await link(tmp,file);} catch(e) {if((e as NodeJS.ErrnoException).code !== 'EEXIST')throw e;} finally {await unlink(tmp);}
}

export class MathForecastService {
  private jobs = new Map<string, Job>();
  private errors = new Map<string, {at: number; message: string}>();
  private running = false;
  constructor(readonly root = path.resolve(process.env.MATH_FORECAST_ARCHIVE_DIR || '.data/math-forecasts'),
    private run: Runner = calculate, readonly revision = modelRevision(), private clock = Date.now) {}
  private identify(input: MathRequest) {
    const {source,ticker,seconds,horizon,history,adjusted} = input;
    const scope = hash(JSON.stringify({source,ticker,seconds,horizon,history,adjusted,revision:this.revision}));
    const origin = input.bars.at(-1)!.t, id = `${String(origin).padStart(13,'0')}-${scope}`;
    return {scope,origin,id,file:path.join(this.root,scope,id+'.json')};
  }
  private drain() {
    if(this.running)return;
    const entry = this.jobs.entries().next().value as [string,Job] | undefined;
    if(!entry)return;
    this.running = true;
    const [id,job] = entry; job.state = 'running';
    void (async () => {
      try {
        const calculation = validateMathCalculation(await this.run(job.input),job.input);
        const {scope,origin} = this.identify(job.input);
        const {source,ticker,seconds,horizon,history,adjusted} = job.input;
        const forecast: MathForecast = {...calculation,id,scope,revision:this.revision,source,ticker,seconds,horizon,history,adjusted,
          origin,originClose:origin+seconds*1000,issuedAt:this.clock(),requestedAt:job.requestedAt,
          inputHash:hash(JSON.stringify(job.input.bars)),originPrice:job.input.bars.at(-1)!.c};
        await publish(job.file,forecast);
      } catch(e) {
        this.errors.set(id,{at:this.clock(),message:e instanceof Error ? e.message : 'Ошибка модели'});
        if(this.errors.size>100)this.errors.delete(this.errors.keys().next().value!);
      } finally {this.jobs.delete(id); this.running=false; this.drain();}
    })();
  }
  async request(input: MathRequest): Promise<MathPacket> {
    const {scope,id,file} = this.identify(input);
    const saved = await readJson<MathForecast>(file);
    const error = this.errors.get(id);
    if(!saved && error && this.clock()-error.at<60000)throw new ModelCalculationError(error.message);
    if(!saved && !this.jobs.has(id)) {
      if(this.jobs.size>=32)throw new Error('Очередь модели заполнена. Повторите позже');
      this.jobs.set(id,{state:'queued',input,requestedAt:this.clock(),file}); this.drain();
    }
    let files: string[];
    try {files = (await readdir(path.join(this.root,scope))).filter(f => /^\d{13}-[a-f0-9]{64}\.json$/.test(f)).sort().reverse();}
    catch(e) {if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;files=[];}
    const history: MathHistoryItem[] = [];
    for(const name of files.slice(0,input.horizon+32)) {
      const record = await readJson<MathForecast>(path.join(this.root,scope,name)); if(!record)continue;
      const evidenceFile = path.join(this.root,scope,name+'.score');
      const completed = await readJson<{score:MathHistoryItem['score']}>(evidenceFile);
      const score = completed?.score || scoreMathForecast(record,input.bars,this.clock());
      if(!completed && score.complete) {
        const at = input.bars.findIndex(c => c.t === record.origin);
        await publish(evidenceFile,{score,scoredAt:this.clock(),actual:input.bars.slice(at+1,at+1+record.horizon)});
      }
      history.push({forecast:record,score});
    }
    const recent=history.slice(0,20);
    const finished=history.slice(20).filter(v=>v.score.complete).slice(0,10);
    return {state:saved?'ready':this.jobs.get(id)?.state || 'queued',forecast:saved,history:[...recent,...finished],archived:files.length};
  }
  async history(scope:string,before=Infinity) {
    if(!/^[a-f0-9]{64}$/.test(scope))throw new Error('Invalid archive scope');
    const dir=path.join(this.root,scope);
    let files:string[];
    try {files=(await readdir(dir)).filter(f=>/^\d{13}-[a-f0-9]{64}\.json$/.test(f)&&Number(f.slice(0,13))<before).sort().reverse();}
    catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;files=[];}
    const history:MathHistoryItem[]=[];
    for(const name of files.slice(0,30)){
      const forecast=await readJson<MathForecast>(path.join(dir,name));if(!forecast)continue;
      const evidence=await readJson<{score:MathHistoryItem['score']}>(path.join(dir,name+'.score'));
      history.push({forecast,score:evidence?.score||scoreMathForecast(forecast,[])});
    }
    return {history,hasMore:files.length>30};
  }
}
const g = globalThis as unknown as {__mathForecastService?: MathForecastService};
export function mathForecastService() {return g.__mathForecastService ??= new MathForecastService();}

export async function handleMathForecastRequest(request: NextRequest, getUser:()=>Promise<{id:string;role:unknown}|null>, service?: MathForecastService) {
  const headers = {'Cache-Control':'private, no-store',Vary:'Cookie'};
  const user = await getUser();
  if(!user?.id)return NextResponse.json({error:'Требуется вход'},{status:401,headers});
  if(!canUseTestBots(user.role))return NextResponse.json({error:'Доступ только ADMIN и OWNER'},{status:403,headers});
  let input: MathRequest;
  try {
    if(Number(request.headers.get('content-length'))>1500000)throw new Error();
    const text=await request.text();if(text.length>1500000)throw new Error();
    input=schema.parse(JSON.parse(text));
    if(input.bars.some((b,i,a) => b.l>Math.min(b.o,b.c) || b.h<Math.max(b.o,b.c) || b.l>b.h || i>0&&b.t<=a[i-1].t))throw new Error();
    input.bars=input.bars.filter(b=>b.t+input.seconds*1000<=Date.now()).slice(-input.history);
    if(input.bars.length<250)throw new Error();
  } catch {return NextResponse.json({error:'Нужно минимум 250 закрытых свечей с корректными OHLCV'},{status:400,headers});}
  try {const packet=await (service||mathForecastService()).request(input);return NextResponse.json(packet,{status:packet.state==='ready'?200:202,headers});}
  catch(e) {return NextResponse.json({error:e instanceof Error?e.message:'Ошибка математической модели'},{status:e instanceof ModelCalculationError?422:503,headers});}
}
