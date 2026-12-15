import 'server-only';
import crypto from 'crypto';
import connectDB from '@/lib/db';
import User from '@/models/User';
import { generateOtp, OTP_TTL_MS } from '@/lib/otp';
import { sendMail } from '@/lib/mail';

// Email one-time codes that confirm a sensitive action (deleting an uploaded sheet, ...).
// A code is bound to one target (e.g. "delete-sheet:<key>"), so it can't be reused for another
// sheet; only its hash is stored; it expires after 10 minutes and is burned after 5 wrong tries.

const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 30 * 1000;

const hash = (code: string) => crypto.createHash('sha256').update(code).digest('hex');

export type ActionOtpResult = { ok: true } | { ok: false; status: number; message: string };

export async function issueActionOtp(params: {
  userId: string;
  target: string;
  subject: string;
  /** What the code confirms, e.g. "delete the sheet OCT.xlsx (October 2026)". */
  purpose: string;
}): Promise<ActionOtpResult & { email?: string }> {
  await connectDB();
  const user = await User.findById(params.userId);
  if (!user) return { ok: false, status: 401, message: 'Your account was not found. Please log in again.' };

  const issuedAt = user.actionIssuedAt?.getTime() ?? 0;
  if (user.actionTarget === params.target && Date.now() - issuedAt < RESEND_COOLDOWN_MS) {
    const wait = Math.ceil((RESEND_COOLDOWN_MS - (Date.now() - issuedAt)) / 1000);
    return { ok: false, status: 429, message: `A code was just sent. Please wait ${wait} seconds before asking for another.` };
  }

  const code = generateOtp();
  user.actionCodeHash = hash(code);
  user.actionTarget = params.target;
  user.actionIssuedAt = new Date();
  user.actionExpiresAt = new Date(Date.now() + OTP_TTL_MS);
  user.actionAttempts = 0;
  await user.save();

  await sendMail({
    to: user.email,
    subject: params.subject,
    text:
      `Hi ${user.name || 'there'},\n\n` +
      `Someone signed in as you asked to ${params.purpose} in the Spinco Incentive Portal.\n\n` +
      `Your confirmation code is: ${code}\n\n` +
      `This code expires in 10 minutes. If this wasn't you, don't share the code, and change your password.`,
  });
  return { ok: true, email: user.email };
}

/** Checks the code for `target` and burns it on success (or after too many wrong tries). */
export async function consumeActionOtp(params: { userId: string; target: string; code: string }): Promise<ActionOtpResult> {
  await connectDB();
  const user = await User.findById(params.userId);
  if (!user) return { ok: false, status: 401, message: 'Your account was not found. Please log in again.' };

  if (!user.actionCodeHash || user.actionTarget !== params.target || !user.actionExpiresAt || user.actionExpiresAt < new Date()) {
    return { ok: false, status: 400, message: 'The code has expired or was not requested for this action. Please send a new code.' };
  }

  const clear = () => {
    user.actionCodeHash = undefined;
    user.actionTarget = undefined;
    user.actionIssuedAt = undefined;
    user.actionExpiresAt = undefined;
    user.actionAttempts = 0;
  };

  const given = hash(String(params.code).trim());
  const matches = crypto.timingSafeEqual(Buffer.from(given), Buffer.from(user.actionCodeHash));
  if (!matches) {
    user.actionAttempts = (user.actionAttempts || 0) + 1;
    if (user.actionAttempts >= MAX_ATTEMPTS) {
      clear();
      await user.save();
      return { ok: false, status: 429, message: 'Too many incorrect codes. Please send a new code.' };
    }
    await user.save();
    const left = MAX_ATTEMPTS - user.actionAttempts;
    return { ok: false, status: 400, message: `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.` };
  }

  clear();
  await user.save();
  return { ok: true };
}
