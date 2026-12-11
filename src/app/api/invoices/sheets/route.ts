import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { listSheetUploads } from '@/lib/invoice-store';

// GET /api/invoices/sheets -> every uploaded workbook (all months, all uploads)
export async function GET(req: NextRequest) {
  try {
    requireInvoiceManager(req);
    return NextResponse.json(await listSheetUploads(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
