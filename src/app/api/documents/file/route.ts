import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager, requireInvoiceViewer } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { deleteDocument, documentExists, documentKey, presignDocumentGet } from '@/lib/invoice-store';
import { knownInvoices } from '@/lib/invoice-lookup';
import { documentBaseName } from '@/lib/invoice-types';
import { audit, userActor } from '@/lib/audit';

async function resolveKey(req: NextRequest) {
  const invoice = req.nextUrl.searchParams.get('invoice')?.trim();
  if (!invoice) return null;
  // Only invoices that appear in an uploaded sheet can be addressed (no arbitrary bucket keys).
  const known = await knownInvoices();
  const original = known.get(documentBaseName(invoice).toLowerCase());
  return original ? documentKey(original) : null;
}

// GET /api/documents/file?invoice=INV123&mode=view|download -> 302 to a 5-minute presigned GET URL
export async function GET(req: NextRequest) {
  try {
    requireInvoiceViewer(req);
    const key = await resolveKey(req);
    if (!key || !(await documentExists(key))) {
      return NextResponse.json({ message: 'No document has been uploaded for this invoice.' }, { status: 404 });
    }
    const mode = req.nextUrl.searchParams.get('mode') === 'download' ? 'download' : 'view';
    const url = await presignDocumentGet(key, mode);
    return NextResponse.redirect(url, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}

// DELETE /api/documents/file?invoice=INV123 -> removes the PDF (all stored versions) from B2
export async function DELETE(req: NextRequest) {
  try {
    const session = requireInvoiceManager(req);
    const key = await resolveKey(req);
    if (!key) return NextResponse.json({ message: 'Unknown invoice.' }, { status: 404 });
    await deleteDocument(key);
    await audit({ actor: userActor(session), action: 'document.deleted', entityType: 'document', entityId: key, reference: req.nextUrl.searchParams.get('invoice') ?? key });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
