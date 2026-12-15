import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import connectDB from '@/lib/db';
import Upload from '@/models/Upload';
import PartMasterItem from '@/models/PartMasterItem';
import type { PartsResponse } from '@/lib/part-types';

// GET /api/parts -> the current (ready) Part Number Master version.
// Search, filters and sorting run in the browser: a master is a few thousand parts.
export async function GET(req: NextRequest) {
  try {
    requireInvoiceManager(req);
    await connectDB();
    const upload = await Upload.findOne({ category: 'partMaster', status: 'ready' }, { issues: 0, statusHistory: 0 }).sort({ createdAt: -1 }).lean();
    if (!upload) return NextResponse.json({ source: null, parts: [] } satisfies PartsResponse);

    const rows = await PartMasterItem.find({ uploadId: upload._id }).sort({ rowNumber: 1 }).lean();
    const body: PartsResponse = {
      source: {
        id: String(upload._id),
        fileName: upload.fileName,
        version: upload.version ?? null,
        effectiveFrom: upload.effectiveFrom ?? null,
        uploadedAt: upload.createdAt.toISOString(),
        uploadedBy: upload.uploadedBy.email,
        parts: rows.length,
      },
      parts: rows.map((r) => ({
        key: r.partKey,
        partNumber: r.partNumber,
        description: r.description,
        secondSalaryAmount: r.secondSalaryAmount,
        listPrice: r.listPrice,
        eligible: r.eligible,
        extra: r.extra ?? {},
      })),
    };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
