import { after, NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { ensureLegacyImported } from '@/lib/sales-data';
import { isUploadCategory, MAX_UPLOAD_BYTES } from '@/lib/upload-types';
import { failStaleUploads, processUpload, receiveUpload, toView, UploadRequestError } from '@/lib/uploads/pipeline';
import Upload from '@/models/Upload';

export const maxDuration = 300;

// GET /api/uploads?category=salesRegister|partMaster|arReport -> upload history, newest first
export async function GET(req: NextRequest) {
  try {
    requireInvoiceManager(req);
    await failStaleUploads();
    await ensureLegacyImported();
    const category = req.nextUrl.searchParams.get('category');
    const filter = isUploadCategory(category) ? { category } : {};
    const uploads = await Upload.find(filter, { issues: 0, statusHistory: 0, headerCheck: 0, detected: 0 }).sort({ createdAt: -1 }).limit(500).lean();
    return NextResponse.json(uploads.map(toView), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}

// POST multipart { category, file, period? (YYYY-MM), effectiveFrom? (YYYY-MM-DD) }
// Stores the original in B2 and records it (202), then validates / extracts / reconciles in the
// background. The page polls GET /api/uploads/:id for the live status.
export async function POST(req: NextRequest) {
  try {
    const session = requireInvoiceManager(req);
    if (Number(req.headers.get('content-length') ?? 0) > MAX_UPLOAD_BYTES + 64 * 1024) {
      return NextResponse.json({ message: `The file is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.` }, { status: 413 });
    }
    const form = await req.formData();
    const category = form.get('category');
    const file = form.get('file');
    if (!isUploadCategory(category)) return NextResponse.json({ message: 'Unknown upload category.' }, { status: 400 });
    if (!(file instanceof File)) return NextResponse.json({ message: 'No file was uploaded.' }, { status: 400 });

    const bytes = new Uint8Array(await file.arrayBuffer());
    const upload = await receiveUpload({
      category,
      fileName: file.name,
      bytes,
      period: (form.get('period') as string | null) ?? null,
      effectiveFrom: (form.get('effectiveFrom') as string | null) ?? null,
      session,
    });
    after(() => processUpload(upload._id, bytes));
    return NextResponse.json(toView(upload), { status: 202 });
  } catch (err) {
    if (err instanceof UploadRequestError) return NextResponse.json({ message: err.message }, { status: err.status });
    return errorResponse(err);
  }
}
