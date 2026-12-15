import 'server-only';
import type { IUpload } from '@/models/Upload';
import type { UploadIssue, UploadStatus } from '@/lib/upload-types';

/** What a category processor gets: the stored upload, its bytes, and a way to report progress. */
export interface ProcessContext {
  upload: IUpload;
  bytes: Uint8Array;
  setStatus: (status: Extract<UploadStatus, 'validating' | 'processing' | 'reconciling'>, note?: string) => Promise<void>;
}

/** A processor's successful outcome. Only "ready" data is ever used for incentive calculations. */
export interface ProcessResult {
  status: 'ready' | 'awaitingSetup';
  message?: string;
  summary: Record<string, number | string | null>;
  issues: UploadIssue[];
  errorCount?: number;
  warningCount: number;
  detected?: unknown;
}

/** Thrown by a processor when the file is rejected; the upload is marked failed with these details. */
export class ProcessingFailure extends Error {
  issues: UploadIssue[];
  headerCheck?: unknown;
  summary?: Record<string, number | string | null>;
  constructor(message: string, details: { issues?: UploadIssue[]; headerCheck?: unknown; summary?: Record<string, number | string | null> } = {}) {
    super(message);
    this.issues = details.issues ?? [];
    this.headerCheck = details.headerCheck;
    this.summary = details.summary;
  }
}

export const MAX_STORED_ISSUES = 500;

/** Upper-cased, trimmed part number used for matching between files. */
export const partKey = (v: unknown) => (v == null ? '' : String(v).trim().toUpperCase());
