import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { MAX_EXCEL_BYTES } from '@/lib/excel-schema';
import { processUpload, receiveUpload, UploadRequestError } from '@/lib/uploads/pipeline';
import type { UploadRejected, UploadSuccess } from '@/lib/invoice-types';

export const maxDuration = 300;

// POST multipart/form-data { file: .xlsx, month: YYYY-MM }
// The invoice dashboard's "Upload sheet" button. It runs the same Sales Register pipeline as the
// Uploads page (B2 + MongoDB + audit), and waits for processing so it can show the result.
export async function POST(req: NextRequest) {
  try {
    const session = requireInvoiceManager(req);
    const length = Number(req.headers.get('content-length') ?? 0);
    if (length > MAX_EXCEL_BYTES + 64 * 1024) {
      return NextResponse.json({ message: `The file is larger than ${MAX_EXCEL_BYTES / 1024 / 1024} MB.` }, { status: 413 });
    }
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return NextResponse.json({ message: 'No file was uploaded.' }, { status: 400 });

    const bytes = new Uint8Array(await file.arrayBuffer());
    const stored = await receiveUpload({ category: 'salesRegister', fileName: file.name, bytes, period: String(form.get('month') ?? ''), session });
    const done = await processUpload(stored._id, bytes);

    if (done.status !== 'ready') {
      const h = (done.headerCheck ?? { missing: [], extra: [], misplaced: [], typos: [] }) as UploadRejected['validation'];
      const fileErrors = done.headerCheck ? done.issues.filter((i) => i.level === 'error').map((i) => i.message) : [done.message ?? 'Processing failed.'];
      const body: UploadRejected = {
        message: done.message ?? 'The sheet could not be processed.',
        validation: { ok: false, fileErrors, dataRowCount: 0, missing: h.missing ?? [], extra: h.extra ?? [], misplaced: h.misplaced ?? [], typos: h.typos ?? [] },
      };
      return NextResponse.json(body, { status: 422 });
    }
    const body: UploadSuccess = {
      month: done.period!,
      rowCount: Number(done.summary?.rows ?? 0),
      warningCount: done.warningCount,
      warnings: done.issues.filter((i) => i.row != null).slice(0, 200).map((i) => ({ row: i.row!, column: i.column as UploadSuccess['warnings'][number]['column'], message: i.message })),
    };
    return NextResponse.json(body, { status: 201 });
  } catch (err) {
    if (err instanceof UploadRequestError) return NextResponse.json({ message: err.message }, { status: err.status });
    return errorResponse(err);
  }
}
