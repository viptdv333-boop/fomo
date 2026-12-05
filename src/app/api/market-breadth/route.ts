import { NextRequest, NextResponse } from 'next/server';
import { moexBreadth } from '@/lib/market-breadth';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest) {
  const to = request.nextUrl.searchParams.get('to') ?? new Date().toISOString().slice(0, 10);
  const date = Date.parse(`${to}T12:00:00Z`), age = Date.now() - date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(to) || !Number.isFinite(date) || age < -86400_000 || age > 370 * 86400_000) return NextResponse.json({ error: 'Invalid date' }, { status: 400 });
  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  try { return NextResponse.json({ market: 'MOEX', board: 'TQBR', interval: 'D', universe: 'currently listed ordinary/preferred shares and depositary receipts; excludes funds', days: await moexBreadth(to > today ? today : to) }, { headers: { 'Cache-Control': 'public, max-age=300' } }); }
  catch { return NextResponse.json({ error: 'Market breadth temporarily unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } }); }
}
