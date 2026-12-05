import { NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { handleMathForecastRequest } from '@/lib/math-forecast-server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request: NextRequest) {
  return handleMathForecastRequest(request, async () => {
    const session = await auth();
    if(!session?.user?.id)return null;
    return prisma.user.findFirst({where:{id:session.user.id,status:'APPROVED'},select:{id:true,role:true}});
  });
}
