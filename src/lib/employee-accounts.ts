import 'server-only';
import bcrypt from 'bcryptjs';
import connectDB from './db';
import Upload from '@/models/Upload';
import EmployeeRecord from '@/models/EmployeeRecord';
import User from '@/models/User';
import type { AccountPlanResponse, AccountPlanRow, AccountSkipReason } from './employee-account-types';

// Sales logins for everyone in the current Employee Master.
// Login is by email, so an employee needs an email; the first password is "<10-digit mobile>@123".
// Existing accounts are never touched (no password or role overwrite).

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INACTIVE = /\b(inactive|left|resigned|relieved|exit(ed)?|terminated|separated)\b/i;

/** "+91 98765 43210", "098765 43210", "9876543210" → "9876543210"; anything else → null. */
export function tenDigitMobile(raw: string | null): string | null {
  if (!raw) return null;
  let d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d.length === 10 ? d : null;
}

export const initialPassword = (mobile: string) => `${mobile}@123`;

interface Planned extends AccountPlanRow {
  mobile: string | null;
}

async function plan() {
  await connectDB();
  const upload = await Upload.findOne({ category: 'employeeMaster', status: 'ready' }, { issues: 0, statusHistory: 0 }).sort({ createdAt: -1 }).lean();
  if (!upload) return { upload: null, rows: [] as Planned[] };

  const employees = await EmployeeRecord.find({ uploadId: upload._id }).sort({ rowNumber: 1 }).lean();
  const emails = employees.map((e) => e.email?.trim().toLowerCase()).filter((e): e is string => !!e);
  const existing = new Set((await User.find({ email: { $in: emails } }, { email: 1 }).lean()).map((u) => u.email));

  const seen = new Set<string>();
  const rows: Planned[] = employees.map((e) => {
    const email = e.email?.trim().toLowerCase() || null;
    const mobile = tenDigitMobile(e.mobile);
    let reason: AccountSkipReason | null = null;
    if (e.status && INACTIVE.test(e.status)) reason = 'inactive';
    else if (!email) reason = 'noEmail';
    else if (!EMAIL_RE.test(email)) reason = 'badEmail';
    else if (existing.has(email)) reason = 'exists';
    else if (seen.has(email)) reason = 'duplicateEmail';
    else if (!e.mobile) reason = 'noMobile';
    else if (!mobile) reason = 'badMobile';
    if (email) seen.add(email);
    return { code: e.employeeCode, name: e.name, email, mobile, reason };
  });
  return { upload, rows };
}

function summarize(upload: { fileName: string; version?: number } | null, rows: Planned[]): AccountPlanResponse {
  const skipped = { exists: 0, noEmail: 0, badEmail: 0, noMobile: 0, badMobile: 0, inactive: 0, duplicateEmail: 0 } as Record<AccountSkipReason, number>;
  for (const r of rows) if (r.reason) skipped[r.reason]++;
  return {
    source: upload ? { fileName: upload.fileName, version: upload.version ?? null } : null,
    toCreate: rows.filter((r) => !r.reason).length,
    skipped,
    // Never send mobiles/passwords to the browser.
    rows: rows.map(({ code, name, email, reason }) => ({ code, name, email, reason })),
  };
}

export async function previewEmployeeAccounts(): Promise<AccountPlanResponse> {
  const { upload, rows } = await plan();
  return summarize(upload, rows);
}

export async function createEmployeeAccounts(): Promise<AccountPlanResponse & { createdEmails: string[] }> {
  const { upload, rows } = await plan();
  const todo = rows.filter((r) => !r.reason);

  const createdEmails: string[] = [];
  for (let i = 0; i < todo.length; i += 10) {
    const batch = todo.slice(i, i + 10);
    const docs = await Promise.all(
      batch.map(async (r) => ({
        name: r.name,
        email: r.email!,
        passwordHash: await bcrypt.hash(initialPassword(r.mobile!), 10),
        role: 'sales' as const,
        isVerified: true,
        employeeCode: r.code,
      }))
    );
    try {
      const inserted = await User.insertMany(docs, { ordered: false });
      createdEmails.push(...inserted.map((u) => u.email));
    } catch (err) {
      // An account created meanwhile (unique email): keep the ones that did go in, mark the rest.
      const e = err as { insertedDocs?: { email: string }[] };
      createdEmails.push(...(e.insertedDocs ?? []).map((u) => u.email));
    }
  }

  const created = new Set(createdEmails);
  for (const r of todo) if (!created.has(r.email!)) r.reason = 'exists';
  return { ...summarize(upload, rows), created: createdEmails.length, createdEmails };
}
