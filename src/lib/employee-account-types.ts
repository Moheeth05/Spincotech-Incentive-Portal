// Shapes for "create Sales logins from the Employee Master" (safe for the browser).

export type AccountSkipReason = 'noEmail' | 'badEmail' | 'noMobile' | 'badMobile' | 'inactive' | 'exists' | 'duplicateEmail';

export const SKIP_LABELS: Record<AccountSkipReason, string> = {
  exists: 'Already has an account (left unchanged)',
  noEmail: 'No email in the master',
  badEmail: 'Email is not valid',
  noMobile: 'No mobile number in the master',
  badMobile: 'Mobile is not a 10-digit number',
  inactive: 'Status is inactive / left',
  duplicateEmail: 'Same email as another employee',
};

export interface AccountPlanRow {
  code: string;
  name: string;
  email: string | null;
  reason: AccountSkipReason | null; // null = will be / was created
}

export interface AccountPlanResponse {
  source: { fileName: string; version: number | null } | null;
  toCreate: number;
  skipped: Record<AccountSkipReason, number>;
  rows: AccountPlanRow[];
  /** Present after POST: how many were actually created. */
  created?: number;
}
