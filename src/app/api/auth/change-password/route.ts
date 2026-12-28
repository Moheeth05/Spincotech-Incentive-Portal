import { NextResponse, type NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import connectDB from '@/lib/db';
import User from '@/models/User';
import { requireAuth } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';

// Same minimum as signup and the forgot-password reset.
const MIN_PASSWORD_LENGTH = 6;

// Lets any signed-in account (every role) change its own password from the profile page.
// The current password is required, so a hijacked or left-open session can't silently take over the account.
export async function POST(req: NextRequest) {
  try {
    const session = requireAuth(req);
    const body = await req.json().catch(() => ({}));
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!currentPassword || !newPassword) {
      return NextResponse.json({ message: 'Current password and new password are required' }, { status: 400 });
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return NextResponse.json(
        { message: `New password must be at least ${MIN_PASSWORD_LENGTH} characters` },
        { status: 400 }
      );
    }

    await connectDB();
    const user = await User.findById(session.id);
    if (!user) {
      return NextResponse.json({ message: 'Account not found' }, { status: 404 });
    }

    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      return NextResponse.json({ message: 'Current password is incorrect' }, { status: 400 });
    }
    if (currentPassword === newPassword) {
      return NextResponse.json(
        { message: 'New password must be different from your current password' },
        { status: 400 }
      );
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    await user.save();

    return NextResponse.json({ message: 'Password updated successfully.' });
  } catch (err) {
    return errorResponse(err);
  }
}
