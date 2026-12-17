// Claim shapes and the approval workflow, safe for the browser.

/**
 * The approval workflow, in order. A claim starts at pendingAccounts. The later steps are defined here so
 * every screen uses the same names; the Accounts / RM / NSM / Payroll screens that move claims along are
 * a later milestone.
 */
export const CLAIM_STATUSES = [
  'pendingAccounts', // 2. Accounts – first verification
  'onHoldAccounts', //    held by Accounts (partial / no full payment yet)
  'pendingRM', // 3–4. Regional Manager review
  'pendingAccountsFinal', // 5. Accounts – final verification and batch freeze
  'pendingNSM', // 6. National Sales Manager – regional batch approval
  'approvedForPayroll', // 7. NSM approved; Accounts generates the Payroll export
  'exportedToPayroll', // 8. Payroll processes payment outside the portal
  'paid', // 9. Paid – locked
  'rejected', // rejected at any stage, with a reason
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const CLAIM_STATUS_LABELS: Record<ClaimStatus, string> = {
  pendingAccounts: 'Submitted – Accounts verification',
  onHoldAccounts: 'On hold with Accounts',
  pendingRM: 'Regional Manager review',
  pendingAccountsFinal: 'Accounts final verification',
  pendingNSM: 'National Sales Manager approval',
  approvedForPayroll: 'Approved – awaiting Payroll export',
  exportedToPayroll: 'With Payroll',
  paid: 'Paid',
  rejected: 'Rejected',
};

/** The department a claim is waiting on, shown to the salesperson. */
export const CLAIM_PENDING_WITH: Record<ClaimStatus, string | null> = {
  pendingAccounts: 'Accounts',
  onHoldAccounts: 'Accounts',
  pendingRM: 'Regional Manager',
  pendingAccountsFinal: 'Accounts',
  pendingNSM: 'National Sales Manager',
  approvedForPayroll: 'Accounts',
  exportedToPayroll: 'Payroll',
  paid: null,
  rejected: null,
};

/** Statuses whose quantity no longer counts as claimed (it returns to Open to Claim). */
export const RELEASING_STATUSES: readonly ClaimStatus[] = ['rejected'];

export interface ClaimEmployee {
  code: string;
  name: string;
  zone: string | null;
  region: string | null;
}

/** An invoice line the salesperson can claim, with what is left on it. */
export interface OpenLine {
  lineId: string;
  customerInvoice: string;
  invoiceDate: string | null;
  partNumber: string;
  productDescription: string | null;
  sacCode: string | null;
  account: string | null;
  zone: string | null;
  subRegion: string | null;
  region: string | null; // from the Branch/Region/Zone master, via the sub-region
  invoiceQuantity: number;
  gross: number | null;
  tax: number | null;
  netValue: number | null;
  incentivePerUnit: number;
  claimedQuantity: number;
  availableQuantity: number;
  /** Set once a first claim was made on the line: later claims must use the same date (read-only). */
  paymentReceiptDate: string | null;
  lastClaimDay: string; // after this no claim can be made (payment on day 120 + deadline)
}

export interface OpenLinesResponse {
  employee: ClaimEmployee | null;
  /** Why nothing can be claimed (no employee link / zone / master), or null. */
  blocked: string | null;
  lines: OpenLine[];
  summary: { lines: number; units: number; incentive: number };
}

export interface ClaimView {
  id: string;
  customerInvoice: string;
  invoiceDate: string | null;
  partNumber: string;
  productDescription: string | null;
  account: string | null;
  zone: string | null;
  quantity: number;
  incentivePerUnit: number;
  totalIncentive: number;
  paymentReceiptDate: string;
  submittedAt: string;
  status: ClaimStatus;
  statusLabel: string;
  pendingWith: string | null;
  claimant: { name: string; employeeCode: string };
  /** Claimed by someone other than the viewer. */
  byOther: boolean;
}

export interface ClaimsResponse {
  claims: ClaimView[];
  summary: { claims: number; units: number; incentive: number; mine: number; myIncentive: number };
}

export interface SubmitClaimBody {
  lineId: string;
  employeeCode: string;
  quantity: number;
  paymentReceiptDate: string;
  declarations: { notClaimedEarlier: boolean; informationTrue: boolean };
  /** Random id per submit attempt: a double click or retry can't create two claims. */
  requestId: string;
}
