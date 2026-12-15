import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { presignUploadDownload } from '@/lib/uploads/pipeline';
import { findUpload } from '../find';

// GET /api/uploads/:id/file -> 302 to a 5-minute presigned download of the original file
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireInvoiceManager(req);
    const upload = await findUpload((await params).id);
    if (!upload || upload.fileDeleted) return NextResponse.json({ message: 'File not found.' }, { status: 404 });
    return NextResponse.redirect(await presignUploadDownload(upload), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
