import 'server-only';
import type { Types } from 'mongoose';
import { validateExcelFile } from '@/lib/excel-read';
import { REQUIRED_COLUMNS, type ColumnName } from '@/lib/excel-schema';
import { parseInvoiceRows } from '@/lib/invoice-parse';
import type { CellValue, ParsedSheet } from '@/lib/invoice-types';
import type { UploadIssue } from '@/lib/upload-types';
import SalesInvoiceLine, { type ISalesInvoiceLine } from '@/models/SalesInvoiceLine';
import Upload from '@/models/Upload';
import PartMasterItem from '@/models/PartMasterItem';
import { getLocationIndex, LocationCleaner } from '@/lib/locations';
import { MAX_STORED_ISSUES, partKey, ProcessingFailure, type ProcessContext, type ProcessResult } from './context';

type LineField = Exclude<keyof ISalesInvoiceLine, 'uploadId' | 'month' | 'rowNumber' | 'partKey' | 'warnings'>;

/** Sheet column → structured field. The order of REQUIRED_COLUMNS is the dashboard's column order. */
export const SALES_FIELDS: Record<ColumnName, LineField> = {
  'Calendar Month': 'calendarMonth',
  'Customer Invoice': 'customerInvoice',
  'Invoice Date': 'invoiceDate',
  'Customer PO Date': 'customerPoDate',
  'Customer PO Reference Add': 'customerPoReference',
  Account: 'account',
  'SAC CODE': 'sacCode',
  'Postal Code': 'postalCode',
  'Nielsen ID': 'nielsenId',
  Zone: 'zone',
  SubRegion: 'subRegion',
  Branch: 'branch',
  'State (Account)': 'state',
  'PART NUMBER': 'partNumber',
  'Product Description': 'productDescription',
  'Product Category': 'productCategory',
  'HSN Code': 'hsnCode',
  DueDate: 'dueDate',
  'Invoice Document Quantity (Sales Unit of Measure)': 'quantity',
  GROSS: 'gross',
  'CGST Amount': 'cgst',
  'SGST Amount': 'sgst',
  'IGST Amount': 'igst',
  Tax: 'tax',
  'NET VALUE': 'netValue',
};

/** Structured line → cells in REQUIRED_COLUMNS order (what the invoice dashboard renders). */
export function lineToCells(line: Partial<ISalesInvoiceLine>): CellValue[] {
  return REQUIRED_COLUMNS.map((c) => (line[SALES_FIELDS[c]] as CellValue | undefined) ?? null);
}

/** Parsed sheet → line documents for one upload. Row warnings are stored on their line. */
export function sheetToLines(sheet: ParsedSheet, uploadId: Types.ObjectId, month: string, extraWarnings: UploadIssue[] = []) {
  const byRow = new Map<number, { column?: string; message: string }[]>();
  for (const w of [...sheet.warnings, ...extraWarnings]) {
    if (w.row == null) continue;
    const list = byRow.get(w.row) ?? [];
    list.push({ column: w.column, message: w.message });
    byRow.set(w.row, list);
  }
  return sheet.rows.map((cells, i) => {
    const line: Record<string, unknown> = { uploadId, month, rowNumber: sheet.rowNumbers[i], warnings: byRow.get(sheet.rowNumbers[i]) ?? [] };
    REQUIRED_COLUMNS.forEach((c, ci) => (line[SALES_FIELDS[c]] = cells[ci]));
    line.partKey = partKey(line.partNumber) || null;
    return line;
  });
}

export async function insertLines(lines: Record<string, unknown>[]) {
  for (let i = 0; i < lines.length; i += 1000) {
    await SalesInvoiceLine.insertMany(lines.slice(i, i + 1000), { ordered: false });
  }
}

const IDX = Object.fromEntries(REQUIRED_COLUMNS.map((c, i) => [c, i])) as Record<ColumnName, number>;
const num = (v: CellValue) => (typeof v === 'number' ? v : null);

export async function processSalesRegister(ctx: ProcessContext): Promise<ProcessResult> {
  const { upload, bytes } = ctx;

  // 1. Validate: real .xlsx, exact 25-column header row, at least one data row.
  await ctx.setStatus('validating');
  const { read, ...validation } = validateExcelFile(upload.fileName, upload.size, bytes);
  if (!validation.ok || !read) {
    const { missing, extra, misplaced, typos } = validation;
    throw new ProcessingFailure(validation.fileErrors[0] ?? 'The sheet does not match the required Sales Register columns.', {
      issues: validation.fileErrors.map((message) => ({ level: 'error' as const, message })),
      headerCheck: { missing, extra, misplaced, typos },
    });
  }

  // 2. Extract typed rows, then the business checks on each row.
  await ctx.setStatus('processing');
  const parsed = parseInvoiceRows(read);

  // Rows with a negative NET VALUE (credit notes / returns) are removed: they are not stored,
  // not counted in totals and never offered for claims. Their row numbers are kept in the results.
  const negative = parsed.rows.map((r) => {
    const net = num(r[IDX['NET VALUE']]);
    return net != null && net < 0;
  });
  const removed: { row: number; net: number }[] = [];
  parsed.rows.forEach((r, i) => negative[i] && removed.push({ row: parsed.rowNumbers[i], net: r[IDX['NET VALUE']] as number }));
  const removedRows = new Set(removed.map((x) => x.row));
  const sheet = {
    rows: parsed.rows.filter((_, i) => !negative[i]),
    rowNumbers: parsed.rowNumbers.filter((_, i) => !negative[i]),
    warnings: parsed.warnings.filter((w) => !removedRows.has(w.row)),
  };
  if (sheet.rows.length === 0) {
    throw new ProcessingFailure('Every row in this sheet has a negative NET VALUE, so nothing is left to use.', {
      summary: { rows: 0, negativeNetRemoved: removed.length },
    });
  }
  const removedIssues: UploadIssue[] = removed.slice(0, 100).map((x) => ({
    level: 'warning',
    row: x.row,
    column: 'NET VALUE',
    message: `Removed: negative NET VALUE (${x.net})`,
  }));

  // Location names → the Branch/Region/Zone master's spelling (case, spaces, punctuation).
  const locations = new LocationCleaner(await getLocationIndex());
  for (const r of sheet.rows) {
    r[IDX.Zone] = locations.clean('zone', r[IDX.Zone], 'Zone') as CellValue;
    r[IDX.SubRegion] = locations.clean('subRegion', r[IDX.SubRegion], 'SubRegion') as CellValue;
    r[IDX.Branch] = locations.clean('branch', r[IDX.Branch], 'Branch') as CellValue;
  }
  const locationIssues = locations.issues();

  const extra: UploadIssue[] = [];
  const seenRows = new Map<string, number>();
  let duplicateRows = 0;
  let netMismatch = 0;
  sheet.rows.forEach((r, i) => {
    const row = sheet.rowNumbers[i];
    const qty = num(r[IDX['Invoice Document Quantity (Sales Unit of Measure)']]);
    const gross = num(r[IDX.GROSS]);
    const tax = num(r[IDX.Tax]);
    const net = num(r[IDX['NET VALUE']]);
    if (!r[IDX['PART NUMBER']]) extra.push({ level: 'warning', row, column: 'PART NUMBER', message: 'PART NUMBER is blank, so the line can’t be checked for the scheme' });
    if (!r[IDX['Invoice Date']]) extra.push({ level: 'warning', row, column: 'Invoice Date', message: 'Invoice Date is blank, so the 120-day period can’t be calculated' });
    if (qty == null || qty <= 0) extra.push({ level: 'warning', row, column: 'Invoice Document Quantity (Sales Unit of Measure)', message: 'Quantity is missing or not positive' });
    if (gross != null && tax != null && net != null && Math.abs(gross + tax - net) > 1) {
      netMismatch++;
      extra.push({ level: 'warning', row, column: 'NET VALUE', message: `NET VALUE (${net}) ≠ GROSS + Tax (${(gross + tax).toFixed(2)})` });
    }
    const key = JSON.stringify(r);
    const first = seenRows.get(key);
    if (first != null) {
      duplicateRows++;
      extra.push({ level: 'warning', row, message: `Exact duplicate of row ${first}` });
    } else seenRows.set(key, row);
  });

  await insertLines(sheetToLines(sheet, upload._id, upload.period!, extra));

  // 3. Reconcile against the other data already in the portal.
  await ctx.setStatus('reconciling');
  const invoices = [...new Set(sheet.rows.map((r) => r[IDX['Customer Invoice']]).filter(Boolean).map(String))];
  const otherReady = await Upload.find({ category: 'salesRegister', status: 'ready', period: { $ne: upload.period } }, { _id: 1, period: 1 }).lean();
  const inOtherMonths: string[] = otherReady.length
    ? await SalesInvoiceLine.distinct('customerInvoice', { uploadId: { $in: otherReady.map((u) => u._id) }, customerInvoice: { $in: invoices } })
    : [];
  const fileIssues: UploadIssue[] = inOtherMonths.slice(0, 50).map((inv) => ({
    level: 'warning',
    message: `Invoice ${inv} also appears in another month’s Sales Register`,
  }));

  // Part coverage against the latest ready Part Number Master (informational at this stage).
  const master = await Upload.findOne({ category: 'partMaster', status: 'ready' }).sort({ effectiveFrom: -1, version: -1 }).lean();
  let partsNotInMaster: number | null = null;
  if (master) {
    const keys = [...new Set(sheet.rows.map((r) => partKey(r[IDX['PART NUMBER']])).filter(Boolean))];
    const known = new Set<string>(await PartMasterItem.distinct('partKey', { uploadId: master._id, partKey: { $in: keys } }));
    partsNotInMaster = keys.filter((k) => !known.has(k)).length;
  }

  const warnings = [...sheet.warnings.map((w) => ({ level: 'warning' as const, ...w })), ...extra];
  const sum = (col: ColumnName) => sheet.rows.reduce((s, r) => s + (num(r[IDX[col]]) ?? 0), 0);
  return {
    status: 'ready',
    summary: {
      rows: sheet.rows.length,
      invoices: invoices.length,
      gross: Math.round(sum('GROSS') * 100) / 100,
      tax: Math.round(sum('Tax') * 100) / 100,
      netValue: Math.round(sum('NET VALUE') * 100) / 100,
      negativeNetRemoved: removed.length,
      duplicateRows,
      netMismatch,
      invoicesInOtherMonths: inOtherMonths.length,
      partsNotInMaster,
      locationsRespelled: locations.fixed,
      locationsNotInMaster: locations.unknownCount,
    },
    issues: [...locationIssues, ...removedIssues, ...fileIssues, ...warnings].slice(0, MAX_STORED_ISSUES),
    warningCount: removed.length + warnings.length + inOtherMonths.length + locationIssues.length,
  };
}
