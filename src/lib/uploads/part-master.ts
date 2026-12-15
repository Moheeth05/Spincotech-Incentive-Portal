import 'server-only';
import type { UploadIssue } from '@/lib/upload-types';
import PartMasterItem from '@/models/PartMasterItem';
import { MAX_STORED_ISSUES, partKey, ProcessingFailure, type ProcessContext, type ProcessResult } from './context';
import { isXlsx, normalizeHeader, readTable, toNumber } from './table';

// Columns are found by name (case, spaces and punctuation ignored), wherever they are in the sheet.
// Required: a part number column and a 2nd Salary Amount column. Optional: description, list price
// (needed later for the 9% discount rule) and an eligibility flag. Every other column is kept as-is.
const isPart = (h: string) => ['partnumber', 'partno', 'partnum', 'partcode'].includes(h);
const isAmount = (h: string) => h.includes('2ndsalary') || h.includes('secondsalary');
const isDescription = (h: string) => ['productdescription', 'partdescription', 'description', 'materialdescription'].includes(h);
const isListPrice = (h: string) => h.startsWith('listprice');
const isEligible = (h: string) => ['eligible', 'schemeeligible', 'eligibility', 'schemeeligibility'].includes(h);

const YES = new Set(['yes', 'y', 'true', '1', 'eligible']);
const NO = new Set(['no', 'n', 'false', '0', 'noteligible', 'ineligible']);

export async function processPartMaster(ctx: ProcessContext): Promise<ProcessResult> {
  const { upload, bytes } = ctx;
  await ctx.setStatus('validating');
  if (!isXlsx(upload.fileName, bytes)) throw new ProcessingFailure('This is not a valid .xlsx workbook. Save the file as Excel Workbook (.xlsx).');

  let table;
  try {
    table = readTable(bytes, (cells) => cells.some(isPart) && cells.some(isAmount));
  } catch {
    throw new ProcessingFailure('The workbook could not be read. It may be corrupted or password-protected.');
  }
  if (!table || table.headers.length === 0) {
    throw new ProcessingFailure('Required columns not found. The first sheet needs a “Part Number” column and a “2nd Salary Amount” column.', {
      issues: [{ level: 'error', message: 'No header row with both “Part Number” and “2nd Salary Amount” was found in the first 30 rows of the first sheet.' }],
    });
  }

  const norm = table.headers.map(normalizeHeader);
  const col = {
    part: norm.findIndex(isPart),
    amount: norm.findIndex(isAmount),
    description: norm.findIndex(isDescription),
    listPrice: norm.findIndex(isListPrice),
    eligible: norm.findIndex(isEligible),
  };
  const used = new Set(Object.values(col).filter((i) => i >= 0));
  const fileIssues: UploadIssue[] = [];
  if (col.listPrice < 0) fileIssues.push({ level: 'warning', message: 'No “List Price” column: the 9% discount rule can’t be checked against this master.' });
  if (col.description < 0) fileIssues.push({ level: 'warning', message: 'No “Product Description” column found.' });
  if (table.rows.length === 0) throw new ProcessingFailure('The sheet has a header row but no parts below it.');

  await ctx.setStatus('processing');
  const errors: UploadIssue[] = [];
  const warnings: UploadIssue[] = [];
  const items = new Map<string, Record<string, unknown>>();
  const firstRow = new Map<string, number>();
  let blankAmounts = 0;

  for (const r of table.rows) {
    const part = r.text[col.part];
    if (!part) {
      warnings.push({ level: 'warning', row: r.row, message: 'Row has no part number and was skipped' });
      continue;
    }
    const key = partKey(part);
    // A blank 2nd Salary Amount means the part carries no incentive: kept as 0 (not eligible), not an error.
    const blankAmount = !r.text[col.amount];
    if (blankAmount) blankAmounts++;
    const amount = blankAmount ? 0 : toNumber(r.value[col.amount], r.text[col.amount]);
    if (amount == null || amount < 0) {
      errors.push({ level: 'error', row: r.row, column: table.headers[col.amount], message: `“${r.text[col.amount] || '(blank)'}” is not a valid amount for ${part}` });
      continue;
    }
    let listPrice: number | null = null;
    if (col.listPrice >= 0 && r.text[col.listPrice]) {
      listPrice = toNumber(r.value[col.listPrice], r.text[col.listPrice]);
      if (listPrice == null || listPrice <= 0) {
        errors.push({ level: 'error', row: r.row, column: table.headers[col.listPrice], message: `“${r.text[col.listPrice]}” is not a valid list price for ${part}` });
        continue;
      }
    }
    let eligible = amount > 0;
    if (col.eligible >= 0) {
      const flag = normalizeHeader(r.text[col.eligible]);
      if (YES.has(flag)) eligible = true;
      else if (NO.has(flag)) eligible = false;
      else {
        errors.push({ level: 'error', row: r.row, column: table.headers[col.eligible], message: `“${r.text[col.eligible] || '(blank)'}” is not Yes/No for ${part}` });
        continue;
      }
    }
    const previous = items.get(key);
    if (previous) {
      if (previous.secondSalaryAmount !== amount || previous.listPrice !== listPrice || previous.eligible !== eligible) {
        errors.push({ level: 'error', row: r.row, message: `${part} is listed again (first on row ${firstRow.get(key)}) with a different amount, price or eligibility` });
      } else {
        warnings.push({ level: 'warning', row: r.row, message: `${part} is listed again (same as row ${firstRow.get(key)}); the duplicate was ignored` });
      }
      continue;
    }
    const extra: Record<string, string> = {};
    table.headers.forEach((h, i) => {
      if (!used.has(i) && h && r.text[i]) extra[h] = r.text[i];
    });
    firstRow.set(key, r.row);
    items.set(key, {
      uploadId: upload._id,
      version: upload.version,
      effectiveFrom: upload.effectiveFrom,
      rowNumber: r.row,
      partNumber: part,
      partKey: key,
      description: col.description >= 0 ? r.text[col.description] || null : null,
      secondSalaryAmount: amount,
      listPrice,
      eligible,
      extra,
    });
  }

  if (blankAmounts > 0) {
    fileIssues.push({
      level: 'warning',
      message: `${blankAmounts.toLocaleString('en-IN')} part${blankAmounts === 1 ? '' : 's'} had a blank 2nd Salary Amount and were saved with ₹0 (no incentive).`,
    });
  }

  // Any error could pay the wrong incentive, so the whole version is rejected rather than half-loaded.
  if (errors.length) {
    throw new ProcessingFailure(`${errors.length} row${errors.length === 1 ? '' : 's'} must be fixed before this master can be used.`, {
      issues: [...errors, ...fileIssues, ...warnings].slice(0, MAX_STORED_ISSUES),
      summary: { rows: table.rows.length, errors: errors.length },
    });
  }
  if (items.size === 0) throw new ProcessingFailure('No parts were found in the file.');

  const docs = [...items.values()];
  for (let i = 0; i < docs.length; i += 1000) await PartMasterItem.insertMany(docs.slice(i, i + 1000), { ordered: true });

  await ctx.setStatus('reconciling');
  const eligibleCount = docs.filter((d) => d.eligible).length;
  return {
    status: 'ready',
    summary: {
      rows: table.rows.length,
      parts: docs.length,
      eligibleParts: eligibleCount,
      ineligibleParts: docs.length - eligibleCount,
      blankAmountParts: blankAmounts,
      withListPrice: docs.filter((d) => d.listPrice != null).length,
      sheet: table.sheet,
      headerRow: table.headerRow,
    },
    issues: [...fileIssues, ...warnings].slice(0, MAX_STORED_ISSUES),
    warningCount: fileIssues.length + warnings.length,
  };
}
