import 'server-only';
import connectDB from '@/lib/db';
import AuditLog, { type IAuditLog } from '@/models/AuditLog';
import type { SessionPayload } from '@/lib/auth';

export type AuditActor = IAuditLog['actor'];

export const userActor = (s: SessionPayload): AuditActor => ({ type: 'user', id: s.id, email: s.email, role: s.role });
/** Automatic decisions are attributed to the system and the rule that made them, never to a person. */
export const systemActor = (rule: string): AuditActor => ({ type: 'system', rule });

export async function audit(entry: Omit<IAuditLog, 'at'>) {
  await connectDB();
  await AuditLog.create({ ...entry, at: new Date() });
}
