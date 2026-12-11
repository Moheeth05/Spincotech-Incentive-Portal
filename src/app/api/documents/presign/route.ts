import { NextResponse, type NextRequest } from 'next/server';
import { requireInvoiceManager } from '@/lib/auth';
import { errorResponse } from '@/lib/api-errors';
import { knownInvoices } from '@/lib/invoice-lookup';
import { documentKey, listDocuments, presignDocumentPut } from '@/lib/invoice-store';
import { documentBaseName, MAX_DOCUMENT_BYTES, type PresignResponse } from '@/lib/invoice-types';

interface RequestedFile {
  name: string;
  size: number;
  type?: string;
  /** Set when replacing a specific row's document: the file is stored under this invoice whatever its name. */
  invoice?: string;
}

// POST { month: 'YYYY-MM', files: RequestedFile[] }
// Returns a 10-minute presigned PUT for each file whose name matches a Customer Invoice in that month's sheet.
export async function POST(req: NextRequest) {
  try {
    const session = requireInvoiceManager(req);
    const { month, files } = (await req.json()) as { month?: string; files?: RequestedFile[] };
    if (!Array.isArray(files) || files.length === 0) {
      return NextResponse.json({ message: 'No files selected.' }, { status: 400 });
    }
    if (files.length > 500) {
      return NextResponse.json({ message: 'Upload at most 500 files at a time.' }, { status: 400 });
    }

    const [invoices, existing] = await Promise.all([knownInvoices(month), listDocuments(true)]);
    const body: PresignResponse = { accepted: [], rejected: [] };
    const seen = new Set<string>();

    for (const f of files) {
      const name = String(f?.name ?? '');
      if (!/\.pdf$/i.test(name)) {
        body.rejected.push({ name, reason: 'Only PDF files can be uploaded.' });
        continue;
      }
      if (!(f.size > 0)) {
        body.rejected.push({ name, reason: 'The file is empty.' });
        continue;
      }
      if (f.size > MAX_DOCUMENT_BYTES) {
        body.rejected.push({ name, reason: `Larger than ${MAX_DOCUMENT_BYTES / 1024 / 1024} MB.` });
        continue;
      }
      const base = documentBaseName(f.invoice ?? name.replace(/\.pdf$/i, '')).toLowerCase();
      const invoice = invoices.get(base);
      if (!invoice) {
        body.rejected.push({
          name,
          reason: f.invoice
            ? `Invoice “${f.invoice}” is not in this month’s sheet.`
            : `No Customer Invoice “${name.replace(/\.pdf$/i, '')}” in this month’s sheet. Name the file <Customer Invoice>.pdf.`,
        });
        continue;
      }
      if (seen.has(base)) {
        body.rejected.push({ name, reason: 'Another selected file is for the same invoice.' });
        continue;
      }
      seen.add(base);
      const key = documentKey(invoice);
      const { url, headers } = await presignDocumentPut(key, session.email);
      body.accepted.push({ name, invoice, key, url, headers, replaces: existing.has(base) });
    }
    return NextResponse.json(body);
  } catch (err) {
    return errorResponse(err);
  }
}
