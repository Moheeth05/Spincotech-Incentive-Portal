import { NextResponse, type NextRequest } from 'next/server';
import { AuthError, getSession } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { listOpenLines } from '@/lib/claims/service';

// GET /api/claims/open -> the Open to Claim tab: eligible lines of the salesperson's zone with units left.
export async function GET(req: NextRequest) {
  try {
    const session = getSession(req);
    if (session.role !== 'sales') throw new AuthError('Only salespeople can view Open to Claim.', 403);
    return NextResponse.json(await listOpenLines(session), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
