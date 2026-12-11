// Types shared by the invoice API routes and the dashboard UI.
import type { ColumnName, FilterColumn, FileValidation } from './excel-schema';

export type CellValue = string | number | null;

export interface RowWarning {
  /** 1-based row number as shown in Excel. */
  row: number;
  column?: ColumnName;
  message: string;
}

/** Stored next to each uploaded workbook as <name>.rows.json. Rows are arrays in REQUIRED_COLUMNS order. */
export interface ParsedSheet {
  rows: CellValue[][];
  /** Excel row number of each entry in `rows`. */
  rowNumbers: number[];
  warnings: RowWarning[];
}

/** excel/<month>/latest.json — which upload is the active sheet for a month. */
export interface MonthPointer {
  month: string; // YYYY-MM
  excelKey: string;
  rowsKey: string;
  fileName: string;
  uploadedBy: string;
  uploadedAt: string; // ISO
  rowCount: number;
  warningCount: number;
}

export interface MonthSummary extends MonthPointer {
  label: string;
}

export interface DocumentInfo {
  key: string;
  size: number;
  lastModified: string | null;
}

export interface InvoiceRowView {
  rowNumber: number;
  cells: CellValue[];
  hasWarning: boolean;
  document: DocumentInfo | null;
}

export interface InvoiceKpis {
  netValue: number;
  gross: number;
  tax: number;
  invoiceCount: number;
  documentsUploaded: number;
  documentsMissing: number;
  rowCount: number;
}

export interface InvoicePageResponse {
  month: MonthSummary | null;
  rows: InvoiceRowView[];
  total: number;
  page: number;
  pageSize: number;
  kpis: InvoiceKpis;
  filterOptions: Record<FilterColumn, string[]>;
  warnings: RowWarning[];
  canManage: boolean;
}

export interface UploadSuccess {
  month: string;
  rowCount: number;
  warningCount: number;
  warnings: RowWarning[];
}

export interface UploadRejected {
  message: string;
  validation: FileValidation;
}

export interface PresignAccepted {
  name: string;
  invoice: string;
  key: string;
  url: string;
  headers: Record<string, string>;
  replaces: boolean;
}

export interface PresignResponse {
  accepted: PresignAccepted[];
  rejected: { name: string; reason: string }[];
}

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024; // 25 MB per PDF

/** File-name-safe form of a Customer Invoice ("INV/24/001" → "INV_24_001"). Documents are stored as <this>.pdf. */
export function documentBaseName(customerInvoice: string): string {
  return customerInvoice.trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
}

/** One uploaded workbook (every upload is kept; one per month is the active sheet). */
export interface SheetUpload {
  key: string;
  month: string; // YYYY-MM
  label: string;
  fileName: string;
  uploadedBy: string;
  uploadedAt: string; // ISO
  size: number;
  rowCount: number | null;
  /** The sheet the dashboard currently uses for this month. */
  active: boolean;
}
