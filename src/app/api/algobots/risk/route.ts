import {NextRequest,NextResponse} from 'next/server';
import {auth} from '@/lib/auth';
import {prisma} from '@/lib/prisma';
import {canUseTestBots} from '@/lib/algobots-policy';
import {DEFAULT_RISK,riskProfileError} from '@/lib/chart/algobot-risk';
import {upsertUserData} from '@/lib/userdata-store';
import {mirrorUserData} from '@/lib/account-mirror-client';
import {rateLimit} from '@/lib/rate-limit';
const kind='algobot_risk',key='default';
export async function GET(request:NextRequest){
  const s=await auth(),user=s?.user;
  if(!user?.id)return NextResponse.json({error:'Требуется вход'},{status:401});
  if(!canUseTestBots(user.role))return NextResponse.json({error:'Нет доступа к алгоботам'},{status:403});
  if(request.nextUrl.searchParams.get('owner')!==user.id)return NextResponse.json({error:'Аккаунт изменился. Откройте настройки заново'},{status:409});
  const row=await prisma.terminalUserData.findUnique({where:{userId_kind_key:{userId:user.id,kind,key}},select:{data:true}});
  if(row&&riskProfileError(row.data))return NextResponse.json({error:'Сохранённый риск-профиль повреждён'},{status:422});
  return NextResponse.json({uid:user.id,profile:row?.data??DEFAULT_RISK},{headers:{'Cache-Control':'no-store'}});
}
export async function PUT(request:NextRequest){
  const s=await auth(),user=s?.user;
  if(!user?.id)return NextResponse.json({error:'Требуется вход'},{status:401});
  if(!canUseTestBots(user.role))return NextResponse.json({error:'Нет доступа к алгоботам'},{status:403});
  const limit=await rateLimit('algobot-risk:'+user.id,30,60000);
  if(!limit.allowed)return NextResponse.json({error:'Слишком частое сохранение'},{status:429});
  let body;try{const raw=await request.text();if(raw.length>12000)throw new Error();body=JSON.parse(raw);}catch{return NextResponse.json({error:'Некорректный профиль'},{status:400});}
  if(!body||typeof body!=='object'||body.owner!==user.id)return NextResponse.json({error:'Аккаунт изменился. Откройте настройки заново'},{status:409});
  const error=riskProfileError(body.profile);if(error)return NextResponse.json({error},{status:422});
  // Only known, validated fields are persisted; no execution permission can be saved here.
  const profile=Object.fromEntries(Object.keys(DEFAULT_RISK).map(k=>[k,body.profile[k]]));
  const at=new Date();await upsertUserData(prisma,user.id,kind,key,profile,at);
  mirrorUserData(user.id,user.email,kind,key,{at:at.getTime(),data:profile});
  return NextResponse.json({uid:user.id,ok:true},{headers:{'Cache-Control':'no-store'}});
}
