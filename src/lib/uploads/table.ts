import 'server-only';
import * as XLSX from 'xlsx';

// Generic reading of a workbook whose header row may not be the first row (SAP exports often have
// title rows above the table). Used by the Part Number Master and AR processors.

export interface Table {
  sheetNames: string[];
  sheet: string;
  /** 1-based Excel row of the header. */
  headerRow: number;
  headers: string[];
  /** Data rows below the header: Excel row number + the cell texts and raw values. */
  rows: { row: number; text: string[]; value: unknown[] }[];
}

export const normalizeHeader = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Reads the first sheet; the header is the first row (within the first 30) that `isHeader` accepts. */
export function readTable(bytes: Uint8Array, isHeader: (normalized: string[]) => boolean): Table | null {
  const wb = XLSX.read(bytes, { type: 'array', cellDates: false, cellNF: true, cellText: true });
  const sheet = wb.SheetNames[0];
  const ws = sheet ? wb.Sheets[sheet] : undefined;
  if (!ws || !ws['!ref']) return null;
  const range = XLSX.utils.decode_range(ws['!ref']);
  const cellAt = (r: number, c: number) => ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
  const textAt = (r: number, c: number) => {
    const cell = cellAt(r, c);
    return cell && cell.v != null ? String(cell.w ?? cell.v).trim() : '';
  };

  let headerR = -1;
  for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 29); r++) {
    const cells: string[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) cells.push(normalizeHeader(textAt(r, c)));
    if (isHeader(cells)) {
      headerR = r;
      break;
    }
  }
  if (headerR < 0) return { sheetNames: wb.SheetNames, sheet, headerRow: 0, headers: [], rows: [] };

  const headers: string[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) headers.push(textAt(headerR, c));
  const rows: Table['rows'] = [];
  for (let r = headerR + 1; r <= range.e.r; r++) {
    const text: string[] = [];
    const value: unknown[] = [];
    let any = false;
    for (let c = range.s.c; c <= range.e.c; c++) {
      const t = textAt(r, c);
      if (t) any = true;
      text.push(t);
      value.push(cellAt(r, c)?.v ?? null);
    }
    if (any) rows.push({ row: r + 1, text, value });
  }
  return { sheetNames: wb.SheetNames, sheet, headerRow: headerR + 1, headers, rows };
}

/** Number from a cell: real numbers as-is, text like "₹ 1,234.50" or "(120)" parsed. */
export function toNumber(value: unknown, text: string): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const cleaned = text.replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '');
  if (!cleaned) return null;
  const neg = /^\((.*)\)$/.exec(cleaned);
  const body = neg ? neg[1] : cleaned;
  if (!/^-?\d+(\.\d+)?$/.test(body)) return null;
  return neg ? -Number(body) : Number(body);
}

export function isXlsx(fileName: string, bytes: Uint8Array) {
  return /\.xlsx$/i.test(fileName.trim()) && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}
