// Upload categories and statuses shared by the upload API and the Uploads page (safe for the browser).

export const UPLOAD_CATEGORIES = ['salesRegister', 'partMaster', 'arReport', 'employeeMaster'] as const;
export type UploadCategory = (typeof UPLOAD_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<UploadCategory, string> = {
  salesRegister: 'Monthly Sales Register',
  partMaster: 'Part Number Master',
  arReport: 'AR File (SAP AR Collection Report)',
  employeeMaster: 'Employee Master',
};

export function isUploadCategory(v: unknown): v is UploadCategory {
  return typeof v === 'string' && (UPLOAD_CATEGORIES as readonly string[]).includes(v);
}

/**
 * Processing pipeline: uploading → stored → validating → processing → reconciling → ready | failed.
 * awaitingSetup: the file is stored and read, but its column layout isn't configured yet, so its data
 * is NOT used. superseded / archived: no longer used (kept for history).
 */
export const UPLOAD_STATUSES = [
  'uploading',
  'stored',
  'validating',
  'processing',
  'reconciling',
  'ready',
  'failed',
  'awaitingSetup',
  'superseded',
  'archived',
] as const;
export type UploadStatus = (typeof UPLOAD_STATUSES)[number];

export const STATUS_LABELS: Record<UploadStatus, string> = {
  uploading: 'Uploading',
  stored: 'Uploaded to B2',
  validating: 'Validating',
  processing: 'Processing',
  reconciling: 'Reconciling',
  ready: 'Ready for use',
  failed: 'Failed',
  awaitingSetup: 'Stored · format setup needed',
  superseded: 'Superseded',
  archived: 'Archived',
};

export const IN_PROGRESS_STATUSES: readonly UploadStatus[] = ['uploading', 'stored', 'validating', 'processing', 'reconciling'];
export const PIPELINE_STEPS: readonly UploadStatus[] = ['uploading', 'stored', 'validating', 'processing', 'reconciling', 'ready'];

export interface UploadIssue {
  level: 'error' | 'warning';
  row?: number;
  column?: string;
  message: string;
}

export interface UploadStatusEvent {
  status: UploadStatus;
  at: string;
  note?: string;
}

/** Numbers shown for a processed upload. Keys depend on the category. */
export type UploadSummary = Record<string, number | string | null>;

export interface UploadView {
  id: string;
  category: UploadCategory;
  period: string | null; // YYYY-MM (sales month / AR cutoff month)
  periodLabel: string | null;
  effectiveFrom: string | null; // YYYY-MM-DD (part master)
  version: number | null; // part master / employee master
  fileName: string;
  size: number;
  status: UploadStatus;
  uploadedBy: string;
  uploadedAt: string;
  updatedAt: string;
  summary: UploadSummary;
  errorCount: number;
  warningCount: number;
  message: string | null;
  archivedReason: string | null;
  fileDeleted: boolean;
  legacy: boolean;
}

export interface UploadDetail extends UploadView {
  statusHistory: UploadStatusEvent[];
  issues: UploadIssue[];
  /** Header problems for the Sales Register (same shape as the invoice-sheet column check). */
  headerCheck: { missing: string[]; extra: string[]; misplaced: { position: number; expected: string; found: string }[]; typos: { found: string; expected: string; position: number }[] } | null;
  /** What was found in a file whose layout isn't configured yet (AR report). */
  detected: { sheetNames: string[]; sheet: string; headerRow: number; headers: string[]; dataRowCount: number } | null;
}

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const DATE_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
