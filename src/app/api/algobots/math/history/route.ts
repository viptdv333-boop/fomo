import {NextRequest,NextResponse} from 'next/server';
import {auth} from '@/lib/auth';
import {prisma} from '@/lib/prisma';
import {canUseTestBots} from '@/lib/algobots-policy';
import {mathForecastService} from '@/lib/math-forecast-server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:NextRequest){
  const headers={'Cache-Control':'private, no-store',Vary:'Cookie'};
  const session=await auth();
  if(!session?.user?.id)return NextResponse.json({error:'Требуется вход'},{status:401,headers});
  const user=await prisma.user.findFirst({where:{id:session.user.id,status:'APPROVED'},select:{role:true}});
  if(!canUseTestBots(user?.role))return NextResponse.json({error:'Доступ только ADMIN и OWNER'},{status:403,headers});
  const scope=request.nextUrl.searchParams.get('scope')||'',raw=request.nextUrl.searchParams.get('before'),before=raw===null?Infinity:Number(raw);
  if(!/^[a-f0-9]{64}$/.test(scope)||raw!==null&&(!Number.isSafeInteger(before)||before<=0))return NextResponse.json({error:'Некорректный курсор'},{status:400,headers});
  try{return NextResponse.json(await mathForecastService().history(scope,before),{headers});}
  catch{return NextResponse.json({error:'Архив недоступен'},{status:503,headers});}
}
