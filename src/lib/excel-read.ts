// Shared (browser + server) reading of an uploaded invoice workbook with SheetJS.
// The browser runs validateExcelFile() before uploading; the server runs the exact same function
// again before saving anything, so a modified client can't bypass it.
import * as XLSX from 'xlsx';
import { MAX_EXCEL_BYTES, REQUIRED_COLUMNS, validateHeaders, type FileValidation } from './excel-schema';

export interface ReadSheet {
  sheet: XLSX.WorkSheet;
  range: XLSX.Range;
  headers: string[];
  /** Row indexes (0-based, sheet coordinates) of non-empty data rows. */
  dataRows: number[];
}

function cellText(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v == null) return '';
  return (cell.w ?? String(cell.v)).trim();
}

/** Reads the first sheet's header row and finds the non-blank data rows below it. */
export function readFirstSheet(data: ArrayBuffer | Uint8Array): ReadSheet | null {
  const wb = XLSX.read(data, { type: 'array', cellDates: false, cellNF: true, cellText: true, dense: false });
  const name = wb.SheetNames[0];
  const sheet = name ? wb.Sheets[name] : undefined;
  if (!sheet || !sheet['!ref']) return null;
  const range = XLSX.utils.decode_range(sheet['!ref']);
  const headers: string[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    headers.push(cellText(sheet[XLSX.utils.encode_cell({ r: range.s.r, c })]));
  }
  const dataRows: number[] = [];
  for (let r = range.s.r + 1; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      if (cellText(sheet[XLSX.utils.encode_cell({ r, c })]) !== '') {
        dataRows.push(r);
        break;
      }
    }
  }
  return { sheet, range, headers, dataRows };
}

const XLSX_ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]; // "PK\3\4": .xlsx files are zip archives

const emptyHeaderResult = { missing: [], extra: [], misplaced: [], typos: [] };

/**
 * Full pre-save check: file type, size, real .xlsx content, non-empty sheet and the exact header row.
 * `fileErrors` covers the file itself; the column lists cover the header row.
 */
export function validateExcelFile(fileName: string, size: number, data: ArrayBuffer | Uint8Array): FileValidation & { read: ReadSheet | null } {
  const fileErrors: string[] = [];
  if (!/\.xlsx$/i.test(fileName.trim())) {
    fileErrors.push(`“${fileName}” is not an .xlsx file. Save the sheet as Excel Workbook (.xlsx) and try again.`);
  }
  if (size > MAX_EXCEL_BYTES) {
    fileErrors.push(`The file is ${(size / 1024 / 1024).toFixed(1)} MB. The limit is ${MAX_EXCEL_BYTES / 1024 / 1024} MB.`);
  }
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const looksLikeXlsx = XLSX_ZIP_MAGIC.every((b, i) => bytes[i] === b);
  if (fileErrors.length === 0 && !looksLikeXlsx) {
    fileErrors.push('This file has an .xlsx name but is not a valid Excel workbook. Re-save it from Excel as .xlsx.');
  }
  if (fileErrors.length) {
    return { ok: false, fileErrors, dataRowCount: 0, read: null, ...emptyHeaderResult };
  }

  let read: ReadSheet | null = null;
  try {
    read = readFirstSheet(bytes);
  } catch {
    return { ok: false, fileErrors: ['The workbook could not be read. It may be corrupted or password-protected.'], dataRowCount: 0, read: null, ...emptyHeaderResult };
  }
  if (!read) {
    return { ok: false, fileErrors: ['The first sheet is empty.'], dataRowCount: 0, read: null, missing: [...REQUIRED_COLUMNS], extra: [], misplaced: [], typos: [] };
  }

  const headerResult = validateHeaders(read.headers);
  if (read.dataRows.length === 0) fileErrors.push('The first sheet has a header row but no data rows.');
  return {
    ...headerResult,
    ok: headerResult.ok && fileErrors.length === 0,
    fileErrors,
    dataRowCount: read.dataRows.length,
    read,
  };
}

/** Empty workbook containing just the required header row (for the "Download template" button). */
export function buildTemplateWorkbook(): XLSX.WorkBook {
  const ws = XLSX.utils.aoa_to_sheet([[...REQUIRED_COLUMNS]]);
  ws['!cols'] = REQUIRED_COLUMNS.map((c) => ({ wch: Math.max(12, c.length + 2) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Invoices');
  return wb;
}

export { XLSX };
