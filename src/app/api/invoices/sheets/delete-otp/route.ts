import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { issueActionOtp } from '@/lib/action-otp';
import { describeMailError } from '@/lib/mail';
import { deleteTarget, findSheet } from '../find';

// POST { key } -> emails the signed-in user a code that confirms deleting this one sheet
export async function POST(req: NextRequest) {
  try {
    const session = requireInvoiceManager(req);
    const { key } = await req.json().catch(() => ({}));
    const sheet = await findSheet(key);
    if (!sheet) return NextResponse.json({ message: 'Sheet not found.' }, { status: 404 });

    let result;
    try {
      result = await issueActionOtp({
        userId: session.id,
        target: deleteTarget(sheet.key),
        subject: 'Confirm sheet deletion - Spinco Incentive Portal',
        purpose: `permanently delete the sheet "${sheet.fileName}" (${sheet.label})`,
      });
    } catch (err) {
      console.error('Delete-confirmation email failed:', describeMailError(err));
      return NextResponse.json({ message: 'Could not send the confirmation email. Please try again.' }, { status: 502 });
    }
    if (!result.ok) return NextResponse.json({ message: result.message }, { status: result.status });
    return NextResponse.json({ email: result.email });
  } catch (err) {
    return errorResponse(err);
  }
}
