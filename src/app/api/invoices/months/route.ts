import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceViewer } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { listMonths } from '@/lib/invoice-store';

export async function GET(req: NextRequest) {
  try {
    requireInvoiceViewer(req);
    return NextResponse.json(await listMonths());
  } catch (err) {
    return errorResponse(err);
  }
}
