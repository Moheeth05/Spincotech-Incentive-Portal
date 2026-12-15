import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { toDetail } from '@/lib/uploads/pipeline';
import { findUpload } from './find';

// GET /api/uploads/:id -> status history, results and issues (polled while processing)
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireInvoiceManager(req);
    const upload = await findUpload((await params).id);
    if (!upload) return NextResponse.json({ message: 'Upload not found.' }, { status: 404 });
    return NextResponse.json(toDetail(upload), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
