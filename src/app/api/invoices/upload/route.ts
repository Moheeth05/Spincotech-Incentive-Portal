import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { validateExcelFile } from '@/lib/excel-read';
import { MAX_EXCEL_BYTES, MONTH_KEY_RE } from '@/lib/excel-schema';
import { parseInvoiceRows } from '@/lib/invoice-parse';
import { saveMonthUpload } from '@/lib/invoice-store';
import type { UploadRejected, UploadSuccess } from '@/lib/invoice-types';

// POST multipart/form-data { file: .xlsx, month: YYYY-MM }
// The browser has already validated the file, but it is validated again here before anything is saved.
export async function POST(req: NextRequest) {
  try {
    const session = requireInvoiceManager(req);

    const length = Number(req.headers.get('content-length') ?? 0);
    if (length > MAX_EXCEL_BYTES + 64 * 1024) {
      return NextResponse.json({ message: `The file is larger than ${MAX_EXCEL_BYTES / 1024 / 1024} MB.` }, { status: 413 });
    }

    const form = await req.formData();
    const file = form.get('file');
    const month = String(form.get('month') ?? '');
    if (!(file instanceof File)) {
      return NextResponse.json({ message: 'No file was uploaded.' }, { status: 400 });
    }
    if (!MONTH_KEY_RE.test(month)) {
      return NextResponse.json({ message: 'Pick the month this sheet belongs to.' }, { status: 400 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const { read, ...validation } = validateExcelFile(file.name, file.size, bytes);
    if (!validation.ok || !read) {
      const body: UploadRejected = { message: 'The sheet does not match the required format.', validation };
      return NextResponse.json(body, { status: 422 });
    }

    const parsed = parseInvoiceRows(read);
    const pointer = await saveMonthUpload({ month, fileName: file.name, bytes, parsed, uploadedBy: session.email });

    const body: UploadSuccess = {
      month: pointer.month,
      rowCount: pointer.rowCount,
      warningCount: pointer.warningCount,
      warnings: parsed.warnings.slice(0, 200),
    };
    return NextResponse.json(body, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
