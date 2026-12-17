import 'server-only';
import connectDB from './db';
import type { SessionPayload } from './auth';
import User from '@/models/User';
import Upload from '@/models/Upload';
import EmployeeRecord from '@/models/EmployeeRecord';
import type { DataRestriction } from './invoice-types';

// Which Sales Register rows a signed-in user may see. Enforced in the API, never only in the browser.
// Sales users see only their own zone, taken from the current Employee Master (linked by employee
// code, or by email when the login was made by hand). Everyone else sees every zone.

const RESTRICTED_ROLES = new Set(['sales']);

/** Normalised zone for comparisons: "South ", "SOUTH" and "south" are the same zone. */
export const zoneKey = (v: unknown) => (v == null ? '' : String(v).trim().replace(/\s+/g, ' ').toUpperCase());

export interface DataScope {
  /** null: no restriction. Otherwise the zone keys the user may see (may be empty: sees nothing). */
  zones: Set<string> | null;
  restriction: DataRestriction | null;
}

export async function dataScopeFor(session: SessionPayload): Promise<DataScope> {
  if (!RESTRICTED_ROLES.has(session.role)) return { zones: null, restriction: null };

  await connectDB();
  const none = (reason: string): DataScope => ({ zones: new Set(), restriction: { zones: [], region: null, reason } });

  const user = await User.findById(session.id, { employeeCode: 1, email: 1 }).lean();
  const master = await Upload.findOne({ category: 'employeeMaster', status: 'ready' }, { _id: 1 }).sort({ createdAt: -1 }).lean();
  if (!user || !master) return none('Your login is not linked to the Employee Master yet, so no sales data can be shown. Please contact the admin.');

  const code = user.employeeCode?.trim().toUpperCase();
  const employee =
    (code && (await EmployeeRecord.findOne({ uploadId: master._id, codeKey: code }, { zone: 1, region: 1 }).lean())) ||
    (await EmployeeRecord.findOne({ uploadId: master._id, email: new RegExp(`^${escapeRe(user.email)}$`, 'i') }, { zone: 1, region: 1 }).lean());
  if (!employee) return none('You are not in the current Employee Master, so no sales data can be shown. Please contact the admin.');

  const zone = employee.zone?.trim();
  if (!zone) return none('No zone is set for you in the Employee Master, so no sales data can be shown. Please contact the admin.');
  return { zones: new Set([zoneKey(zone)]), restriction: { zones: [zone], region: employee.region?.trim() || null, reason: null } };
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
