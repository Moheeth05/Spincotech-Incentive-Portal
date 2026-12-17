import { NextResponse, type NextRequest } from 'next/server';
import { AuthError, getSession } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { ClaimError, listClaims, submitClaim } from '@/lib/claims/service';

// GET  /api/claims -> the Claimed tab: claims on the salesperson's zone's invoices, and their own
// POST /api/claims -> submit a claim (every value re-checked on the server)
// Salespeople only; checked here, not just in the page.

function requireSalesperson(req: NextRequest) {
  const session = getSession(req);
  if (session.role !== 'sales') throw new AuthError('Only salespeople can view or submit claims.', 403);
  return session;
}

function fail(err: unknown) {
  if (err instanceof ClaimError) return NextResponse.json({ message: err.message }, { status: err.status });
  return errorResponse(err);
}

export async function GET(req: NextRequest) {
  try {
    return NextResponse.json(await listClaims(requireSalesperson(req)), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return fail(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = requireSalesperson(req);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') return NextResponse.json({ message: 'Invalid request.' }, { status: 400 });
    const claim = await submitClaim(session, body);
    return NextResponse.json(claim, { status: 201 });
  } catch (err) {
    return fail(err);
  }
}
