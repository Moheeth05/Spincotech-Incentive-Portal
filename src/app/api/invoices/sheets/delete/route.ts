import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { consumeActionOtp } from '@/lib/action-otp';
import { deleteSheetUpload } from '@/lib/invoice-store';
import { deleteTarget, findSheet } from '../find';

// POST { key, code } -> deletes the sheet only if the emailed code for this sheet is correct
export async function POST(req: NextRequest) {
  try {
    const session = requireInvoiceManager(req);
    const { key, code } = await req.json().catch(() => ({}));
    if (!code || !/^\d{6}$/.test(String(code).trim())) {
      return NextResponse.json({ message: 'Enter the 6-digit code from your email.' }, { status: 400 });
    }
    const sheet = await findSheet(key);
    if (!sheet) return NextResponse.json({ message: 'Sheet not found. It may already have been deleted.' }, { status: 404 });

    const check = await consumeActionOtp({ userId: session.id, target: deleteTarget(sheet.key), code: String(code) });
    if (!check.ok) return NextResponse.json({ message: check.message }, { status: check.status });

    const result = await deleteSheetUpload(sheet.key);
    console.info(`Sheet deleted by ${session.email}: ${sheet.key}`);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return errorResponse(err);
  }
}
