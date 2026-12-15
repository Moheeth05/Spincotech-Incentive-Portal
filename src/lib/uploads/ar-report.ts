import 'server-only';
import { ProcessingFailure, type ProcessContext, type ProcessResult } from './context';
import { isXlsx, readTable } from './table';

// SAP AR Collection Report. The column layout hasn't been confirmed from a real file yet, so this
// step stores the file, checks it can be read, and records its sheet / header row / columns. No
// payment data is extracted or used until the layout is configured (status: awaitingSetup).

export async function processArReport(ctx: ProcessContext): Promise<ProcessResult> {
  const { upload, bytes } = ctx;
  await ctx.setStatus('validating');
  if (!isXlsx(upload.fileName, bytes)) throw new ProcessingFailure('This is not a valid .xlsx workbook. Export the SAP report as Excel Workbook (.xlsx).');

  let table;
  try {
    // Header = first row with at least 3 filled cells (SAP exports often start with title rows).
    table = readTable(bytes, (cells) => cells.filter(Boolean).length >= 3);
  } catch {
    throw new ProcessingFailure('The workbook could not be read. It may be corrupted or password-protected.');
  }
  if (!table || table.headers.length === 0) throw new ProcessingFailure('No table was found in the first sheet.');
  if (table.rows.length === 0) throw new ProcessingFailure('The report has a header row but no data rows.');

  await ctx.setStatus('processing');
  return {
    status: 'awaitingSetup',
    message:
      'Stored and readable. Payment extraction and invoice matching are not active yet: they will be configured from this file’s actual SAP columns.',
    summary: { rows: table.rows.length, columns: table.headers.filter(Boolean).length, sheet: table.sheet, headerRow: table.headerRow },
    issues: [],
    warningCount: 0,
    detected: {
      sheetNames: table.sheetNames,
      sheet: table.sheet,
      headerRow: table.headerRow,
      headers: table.headers,
      dataRowCount: table.rows.length,
    },
  };
}
