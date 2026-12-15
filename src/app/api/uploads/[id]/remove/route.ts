import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { consumeActionOtp } from '@/lib/action-otp';
import { archiveUpload, deleteFailedUploadFile, UploadRequestError } from '@/lib/uploads/pipeline';
import { findUpload, removeTarget } from '../find';

// POST { action: 'archive', code, reason } | { action: 'delete', code }
// Archive: out of use, file + records + history kept. Delete: only the stored file of a failed upload.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = requireInvoiceManager(req);
    const { action, code, reason } = await req.json().catch(() => ({}));
    if (action !== 'archive' && action !== 'delete') return NextResponse.json({ message: 'Unknown action.' }, { status: 400 });
    if (!code || !/^\d{6}$/.test(String(code).trim())) return NextResponse.json({ message: 'Enter the 6-digit code from your email.' }, { status: 400 });
    const why = typeof reason === 'string' ? reason.trim() : '';
    if (action === 'archive' && why.length < 5) return NextResponse.json({ message: 'Give a reason for archiving (at least 5 characters).' }, { status: 400 });

    const upload = await findUpload((await params).id);
    if (!upload) return NextResponse.json({ message: 'Upload not found.' }, { status: 404 });

    const check = await consumeActionOtp({ userId: session.id, target: removeTarget(action, String(upload._id)), code: String(code) });
    if (!check.ok) return NextResponse.json({ message: check.message }, { status: check.status });

    if (action === 'archive') {
      const { restored } = await archiveUpload(String(upload._id), why, session);
      return NextResponse.json({ ok: true, restored });
    }
    await deleteFailedUploadFile(String(upload._id), session);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof UploadRequestError) return NextResponse.json({ message: err.message }, { status: err.status });
    return errorResponse(err);
  }
}
