import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { presignSheetGet } from '@/lib/invoice-store';
import { findSheet } from '../find';

// GET /api/invoices/sheets/file?key=excel/2026-10/... -> 302 to a 5-minute presigned download URL
export async function GET(req: NextRequest) {
  try {
    requireInvoiceManager(req);
    const sheet = await findSheet(req.nextUrl.searchParams.get('key'));
    if (!sheet) return NextResponse.json({ message: 'Sheet not found.' }, { status: 404 });
    const url = await presignSheetGet(sheet.key, sheet.fileName);
    return NextResponse.redirect(url, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
