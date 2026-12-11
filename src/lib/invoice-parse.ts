import 'server-only';
import { XLSX, type ReadSheet } from './excel-read';
import { DATE_COLUMNS, NUMBER_COLUMNS, REQUIRED_COLUMNS, type ColumnName } from './excel-schema';
import type { CellValue, ParsedSheet, RowWarning } from './invoice-types';

const DATE_SET = new Set<string>(DATE_COLUMNS);
const NUMBER_SET = new Set<string>(NUMBER_COLUMNS);
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function iso(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Text dates: dd-mm-yyyy, dd/mm/yyyy, dd.mm.yyyy, yyyy-mm-dd, dd-MMM-yyyy (Indian day-first order). */
function parseDateText(s: string): string | null {
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[-/\s]([a-z]{3})[a-z]*[-/\s,]+(\d{2}|\d{4})$/i);
  if (m) {
    const mi = MONTHS.indexOf(m[2].toLowerCase());
    if (mi >= 0) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], mi + 1, +m[1]);
  }
  return null;
}

function parseNumberText(s: string): number | null {
  const cleaned = s.replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '');
  const neg = /^\((.*)\)$/.exec(cleaned);
  const body = neg ? neg[1] : cleaned;
  if (!/^-?\d+(\.\d+)?$/.test(body)) return null;
  const n = Number(body);
  return neg ? -n : n;
}

/** Turns the validated sheet into typed rows. Problems are flagged as warnings; rows are never dropped. */
export function parseInvoiceRows(read: ReadSheet): ParsedSheet {
  const { sheet, range, dataRows } = read;
  const rows: CellValue[][] = [];
  const rowNumbers: number[] = [];
  const warnings: RowWarning[] = [];

  for (const r of dataRows) {
    const excelRow = r + 1;
    const out: CellValue[] = [];
    REQUIRED_COLUMNS.forEach((column, i) => {
      const cell = sheet[XLSX.utils.encode_cell({ r, c: range.s.c + i })] as XLSX.CellObject | undefined;
      const text = cell && cell.v != null ? String(cell.w ?? cell.v).trim() : '';
      const warn = (message: string) => warnings.push({ row: excelRow, column: column as ColumnName, message });

      if (DATE_SET.has(column)) {
        if (!text) return out.push(null);
        let value: string | null = null;
        if (cell?.t === 'n' && typeof cell.v === 'number') {
          const d = XLSX.SSF.parse_date_code(cell.v);
          value = d ? iso(d.y, d.m, d.d) : null;
        } else if (cell?.t === 'd' && cell.v instanceof Date) {
          value = iso(cell.v.getFullYear(), cell.v.getMonth() + 1, cell.v.getDate());
        } else {
          value = parseDateText(text);
        }
        if (!value) warn(`“${text}” is not a valid date`);
        return out.push(value);
      }

      if (NUMBER_SET.has(column)) {
        if (!text) return out.push(null);
        const value = cell?.t === 'n' && typeof cell.v === 'number' ? cell.v : parseNumberText(text);
        if (value === null || !Number.isFinite(value)) {
          warn(`“${text}” is not a number`);
          return out.push(null);
        }
        return out.push(value);
      }

      // Text columns (incl. Postal Code, HSN, PART NUMBER, Customer Invoice): the displayed text, so
      // leading zeros kept by a text cell or a custom number format survive.
      out.push(text || null);
    });

    if (!out[REQUIRED_COLUMNS.indexOf('Customer Invoice')]) {
      warnings.push({ row: excelRow, column: 'Customer Invoice', message: 'Customer Invoice is blank, so no document can be linked' });
    }
    rows.push(out);
    rowNumbers.push(excelRow);
  }

  return { rows, rowNumbers, warnings };
}
