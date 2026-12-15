import 'server-only';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { b2, bucket, DOCUMENTS_PREFIX, EXCEL_PREFIX } from './b2';
import { MONTH_KEY_RE } from './excel-schema';
import { documentBaseName, type DocumentInfo, type ParsedSheet } from './invoice-types';

// B2 layout:
//   uploads/<category>/<period>/<uploadId>_<name>.xlsx -> source files (see lib/uploads/pipeline.ts);
//                                                        their records live in MongoDB
//   documents/<Customer Invoice>.pdf                    -> invoice PDFs (metadata: uploadedby, uploadedat)
//   excel/<YYYY-MM>/...                                 -> LEGACY sheet uploads (before the MongoDB pipeline),
//                                                        imported once by lib/sales-data.ts

export const PUT_URL_TTL_SECONDS = 10 * 60;
export const GET_URL_TTL_SECONDS = 5 * 60;
const DOCS_CACHE_MS = 60_000;

declare global {
  var _invoiceCache: { docs: { at: number; value: Map<string, DocumentInfo> } | null } | undefined;
}

function cache() {
  global._invoiceCache ??= { docs: null };
  return global._invoiceCache;
}

async function getJson<T>(key: string): Promise<T | null> {
  try {
    const res = await b2().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
    const text = await res.Body?.transformToString('utf-8');
    return text ? (JSON.parse(text) as T) : null;
  } catch (err) {
    const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) return null;
    throw err;
  }
}

/** All uploaded documents, keyed by lowercase base name (without .pdf). */
export async function listDocuments(fresh = false): Promise<Map<string, DocumentInfo>> {
  const c = cache();
  if (!fresh && c.docs && Date.now() - c.docs.at < DOCS_CACHE_MS) return c.docs.value;
  const docs = new Map<string, DocumentInfo>();
  let token: string | undefined;
  do {
    const res = await b2().send(new ListObjectsV2Command({ Bucket: bucket(), Prefix: DOCUMENTS_PREFIX, ContinuationToken: token }));
    for (const o of res.Contents ?? []) {
      if (!o.Key || !/\.pdf$/i.test(o.Key)) continue;
      const base = o.Key.slice(DOCUMENTS_PREFIX.length).replace(/\.pdf$/i, '');
      docs.set(base.toLowerCase(), { key: o.Key, size: o.Size ?? 0, lastModified: o.LastModified?.toISOString() ?? null });
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  c.docs = { at: Date.now(), value: docs };
  return docs;
}

export function invalidateDocuments() {
  cache().docs = null;
}

export function documentKey(customerInvoice: string): string {
  return `${DOCUMENTS_PREFIX}${documentBaseName(customerInvoice)}.pdf`;
}

/** Presigned PUT for a document. The returned headers must be sent exactly as given (they are signed). */
export async function presignDocumentPut(key: string, uploadedBy: string) {
  const headers = {
    'content-type': 'application/pdf',
    'x-amz-meta-uploadedby': uploadedBy,
    'x-amz-meta-uploadedat': new Date().toISOString(),
  };
  const url = await getSignedUrl(
    b2(),
    new PutObjectCommand({
      Bucket: bucket(),
      Key: key,
      ContentType: headers['content-type'],
      Metadata: { uploadedby: headers['x-amz-meta-uploadedby'], uploadedat: headers['x-amz-meta-uploadedat'] },
    }),
    {
      expiresIn: PUT_URL_TTL_SECONDS,
      // Keep metadata + content type as signed headers (not query params) so they're stored as object metadata.
      unhoistableHeaders: new Set(['x-amz-meta-uploadedby', 'x-amz-meta-uploadedat']),
      signableHeaders: new Set(['content-type']),
    }
  );
  return { url, headers };
}

export async function presignDocumentGet(key: string, mode: 'view' | 'download') {
  const fileName = key.slice(DOCUMENTS_PREFIX.length);
  return getSignedUrl(
    b2(),
    new GetObjectCommand({
      Bucket: bucket(),
      Key: key,
      ResponseContentType: 'application/pdf',
      ResponseContentDisposition: `${mode === 'download' ? 'attachment' : 'inline'}; filename="${fileName.replace(/"/g, '')}"`,
    }),
    { expiresIn: GET_URL_TTL_SECONDS }
  );
}

export async function documentExists(key: string): Promise<boolean> {
  try {
    await b2().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Permanently deletes a document. B2 keeps every version of a file (a replace adds a version and a
 * plain delete only hides it), so each stored version is removed explicitly.
 */
export async function deleteDocument(key: string) {
  const versions = await b2().send(new ListObjectVersionsCommand({ Bucket: bucket(), Prefix: key }));
  const ids = [...(versions.Versions ?? []), ...(versions.DeleteMarkers ?? [])]
    .filter((v) => v.Key === key && v.VersionId)
    .map((v) => v.VersionId!);
  if (ids.length === 0) {
    await b2().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
  } else {
    for (const VersionId of ids) await b2().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key, VersionId }));
  }
  invalidateDocuments();
}

// ---- Uploaded sheets (history) ------------------------------------------------------------------

/** Permanently removes every stored version of `key` (B2 keeps old versions; a plain delete only hides). */
export async function deleteAllVersions(key: string) {
  const versions = await b2().send(new ListObjectVersionsCommand({ Bucket: bucket(), Prefix: key }));
  const ids = [...(versions.Versions ?? []), ...(versions.DeleteMarkers ?? [])]
    .filter((v) => v.Key === key && v.VersionId)
    .map((v) => v.VersionId!);
  if (ids.length === 0) {
    await b2().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
  } else {
    for (const VersionId of ids) await b2().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key, VersionId }));
  }
}

const SHEET_KEY_RE = /^excel\/(\d{4}-\d{2})\/[^/]+\.xlsx$/;

/** The month a sheet key belongs to, or null if the key isn't an uploaded workbook. */
export function sheetMonth(key: string): string | null {
  const m = SHEET_KEY_RE.exec(key);
  return m && MONTH_KEY_RE.test(m[1]) ? m[1] : null;
}

async function listSheetKeys(prefix: string) {
  const objects: { key: string; size: number; lastModified: string | null }[] = [];
  let token: string | undefined;
  do {
    const res = await b2().send(new ListObjectsV2Command({ Bucket: bucket(), Prefix: prefix, ContinuationToken: token }));
    for (const o of res.Contents ?? []) {
      if (o.Key && sheetMonth(o.Key)) objects.push({ key: o.Key, size: o.Size ?? 0, lastModified: o.LastModified?.toISOString() ?? null });
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);
  return objects;
}

async function sheetMeta(key: string) {
  const head = await b2().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
  const m = head.Metadata ?? {};
  const num = (v?: string) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  let fileName = key.slice(key.lastIndexOf('/') + 1).replace(/^[^_]+_/, '');
  try {
    if (m.originalname) fileName = decodeURIComponent(m.originalname);
  } catch {
    // keep the name derived from the key
  }
  return {
    fileName,
    uploadedBy: m.uploadedby ?? '',
    uploadedAt: m.uploadedat ?? head.LastModified?.toISOString() ?? '',
    rowCount: num(m.rowcount),
    warningCount: num(m.warningcount),
  };
}

/** Legacy (pre-MongoDB) sheet uploads still in B2, with which one each month's pointer marked active. */
export async function listLegacySheets() {
  const objects = await listSheetKeys(EXCEL_PREFIX);
  const months = [...new Set(objects.map((o) => sheetMonth(o.key)!))];
  const pointers = await Promise.all(months.map((m) => getJson<{ excelKey: string }>(`${EXCEL_PREFIX}${m}/latest.json`)));
  const active = new Set(pointers.filter(Boolean).map((p) => p!.excelKey));
  return Promise.all(
    objects.map(async (o) => ({
      key: o.key,
      size: o.size,
      month: sheetMonth(o.key)!,
      rowsKey: o.key.replace(/\.xlsx$/, '.rows.json'),
      active: active.has(o.key),
      meta: await sheetMeta(o.key),
    }))
  );
}

export async function readLegacyRows(rowsKey: string) {
  return getJson<ParsedSheet>(rowsKey);
}
