import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { issueActionOtp } from '@/lib/action-otp';
import { describeMailError } from '@/lib/mail';
import { CATEGORY_LABELS } from '@/lib/upload-types';
import { findUpload, removeTarget } from '../find';

// POST { action: 'archive' | 'delete' } -> emails the signed-in user a code confirming that action on this upload
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = requireInvoiceManager(req);
    const { action } = await req.json().catch(() => ({}));
    if (action !== 'archive' && action !== 'delete') return NextResponse.json({ message: 'Unknown action.' }, { status: 400 });
    const upload = await findUpload((await params).id);
    if (!upload) return NextResponse.json({ message: 'Upload not found.' }, { status: 404 });

    let result;
    try {
      result = await issueActionOtp({
        userId: session.id,
        target: removeTarget(action, String(upload._id)),
        subject: `Confirm ${action === 'archive' ? 'archiving' : 'deleting'} an upload - Spinco Incentive Portal`,
        purpose: `${action === 'archive' ? 'archive' : 'permanently delete'} the ${CATEGORY_LABELS[upload.category]} file "${upload.fileName}"`,
      });
    } catch (err) {
      console.error('Confirmation email failed:', describeMailError(err));
      return NextResponse.json({ message: 'Could not send the confirmation email. Please try again.' }, { status: 502 });
    }
    if (!result.ok) return NextResponse.json({ message: result.message }, { status: result.status });
    return NextResponse.json({ email: result.email });
  } catch (err) {
    return errorResponse(err);
  }
}
