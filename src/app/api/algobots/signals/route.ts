import { NextRequest } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { handleSignalRequest } from '@/lib/algobots-server';
import { withMoexKeys } from '@/lib/data/moex-access';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request:NextRequest) {
  return withMoexKeys(()=>handleSignalRequest(request,async()=>{
    const session=await auth();
    if(!session?.user?.id)return null;
    // Read the current role: an old session cannot retain revoked access.
    return prisma.user.findUnique({where:{id:session.user.id},select:{id:true,role:true}});
  }));
}
