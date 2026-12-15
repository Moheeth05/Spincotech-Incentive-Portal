import 'server-only';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import { monthLabel } from '@/lib/excel-schema';
import { listLegacySheets, readLegacyRows } from '@/lib/invoice-store';
import type { MonthSummary, ParsedSheet, RowWarning } from '@/lib/invoice-types';
import { audit, systemActor } from '@/lib/audit';
import Upload from '@/models/Upload';
import SalesInvoiceLine from '@/models/SalesInvoiceLine';
import { insertLines, lineToCells, sheetToLines } from '@/lib/uploads/sales-register';

// Sales Register data for the invoice dashboard, read from MongoDB. A month's data is the lines of
// its one "ready" Sales Register upload.

declare global {
  var _salesCache: { rows: Map<string, ParsedSheet & { search: string[] }>; legacyChecked: Promise<void> | null } | undefined;
}

function cache() {
  global._salesCache ??= { rows: new Map(), legacyChecked: null };
  return global._salesCache;
}

/** Every month with a ready Sales Register, newest month first. */
export async function listMonths(): Promise<MonthSummary[]> {
  await connectDB();
  await ensureLegacyImported();
  const uploads = await Upload.find({ category: 'salesRegister', status: 'ready' }, { issues: 0, statusHistory: 0 }).sort({ period: -1 }).lean();
  return uploads.map((u) => ({
    month: u.period!,
    label: monthLabel(u.period!),
    excelKey: u.storageKey,
    rowsKey: String(u._id), // cache key: a ready upload's lines never change
    fileName: u.fileName,
    uploadedBy: u.uploadedBy.email,
    uploadedAt: u.createdAt.toISOString(),
    rowCount: Number(u.summary?.rows ?? 0),
    warningCount: u.warningCount ?? 0,
  }));
}

/** A month's rows in dashboard column order, with a lowercase search string per row. */
export async function getMonthSheet(pointer: MonthSummary) {
  const c = cache();
  const hit = c.rows.get(pointer.rowsKey);
  if (hit) return hit;
  await connectDB();
  const lines = await SalesInvoiceLine.find({ uploadId: new mongoose.Types.ObjectId(pointer.rowsKey) }).sort({ rowNumber: 1 }).lean();
  const rows = lines.map(lineToCells);
  const warnings: RowWarning[] = lines.flatMap((l) =>
    (l.warnings ?? []).map((w) => ({ row: l.rowNumber, column: w.column as RowWarning['column'], message: w.message }))
  );
  const entry = {
    rows,
    rowNumbers: lines.map((l) => l.rowNumber),
    warnings,
    search: rows.map((r) => r.map((v) => (v == null ? '' : String(v))).join(' ').toLowerCase()),
  };
  if (c.rows.size >= 6) c.rows.delete(c.rows.keys().next().value!);
  c.rows.set(pointer.rowsKey, entry);
  return entry;
}

/**
 * Sheets uploaded before the MongoDB pipeline live only in B2 (excel/...). Import each one once, as an
 * upload record + structured lines, so nothing that was visible before disappears. Runs once per process.
 */
export function ensureLegacyImported(): Promise<void> {
  const c = cache();
  c.legacyChecked ??= importLegacy().catch((err) => {
    console.error('Legacy sheet import failed:', err);
    c.legacyChecked = null; // retry on a later request
  });
  return c.legacyChecked;
}

async function importLegacy() {
  const legacy = await listLegacySheets();
  if (legacy.length === 0) return;
  const known = new Set((await Upload.find({ storageKey: { $in: legacy.map((l) => l.key) } }, { storageKey: 1 }).lean()).map((u) => u.storageKey));
  for (const sheet of legacy) {
    if (known.has(sheet.key)) continue;
    const parsed = await readLegacyRows(sheet.rowsKey);
    if (!parsed) continue;
    // A month that already has a ready upload from the new pipeline keeps it.
    const hasReady = await Upload.exists({ category: 'salesRegister', period: sheet.month, status: 'ready' });
    const status = sheet.active && !hasReady ? 'ready' : 'superseded';
    const _id = new mongoose.Types.ObjectId();
    const at = new Date(sheet.meta.uploadedAt || Date.now());
    await insertLines(sheetToLines(parsed, _id, sheet.month));
    await Upload.create({
      _id,
      category: 'salesRegister',
      period: sheet.month,
      fileName: sheet.meta.fileName,
      size: sheet.size,
      sha256: `legacy:${sheet.key}`,
      storageKey: sheet.key,
      uploadedBy: { id: 'legacy', email: sheet.meta.uploadedBy || 'unknown', role: 'unknown' },
      status,
      statusHistory: [
        { status: 'ready', at, note: 'Uploaded before the processing pipeline' },
        { status, at: new Date(), note: 'Imported from earlier storage' },
      ],
      summary: { rows: parsed.rows.length },
      warningCount: parsed.warnings.length,
      issues: parsed.warnings.slice(0, 500).map((w) => ({ level: 'warning', ...w })),
      legacy: true,
      createdAt: at,
    });
    await audit({
      actor: systemActor('legacy-import'),
      action: 'upload.imported',
      entityType: 'upload',
      entityId: String(_id),
      reference: sheet.meta.fileName,
      after: { storageKey: sheet.key, month: sheet.month, status, rows: parsed.rows.length },
    });
  }
}
