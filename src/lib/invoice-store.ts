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
import { MONTH_KEY_RE, monthLabel } from './excel-schema';
import { documentBaseName, type DocumentInfo, type MonthPointer, type MonthSummary, type ParsedSheet, type SheetUpload } from './invoice-types';

// B2 layout (all invoice data lives here, none in MongoDB):
//   excel/latest.json                          -> MonthPointer of the most recent upload overall
//   excel/<YYYY-MM>/latest.json                -> MonthPointer: the active sheet for that month
//   excel/<YYYY-MM>/<timestamp>_<name>.xlsx    -> every uploaded workbook (history is kept)
//   excel/<YYYY-MM>/<timestamp>_<name>.rows.json -> parsed rows for that workbook
//   documents/<Customer Invoice>.pdf           -> invoice PDFs (metadata: uploadedby, uploadedat)

export const PUT_URL_TTL_SECONDS = 10 * 60;
export const GET_URL_TTL_SECONDS = 5 * 60;
const MONTHS_CACHE_MS = 60_000;
const DOCS_CACHE_MS = 60_000;

declare global {
  var _invoiceCache:
    | {
        rows: Map<string, ParsedSheet & { search: string[] }>;
        months: { at: number; value: MonthSummary[] } | null;
        docs: { at: number; value: Map<string, DocumentInfo> } | null;
      }
    | undefined;
}

function cache() {
  global._invoiceCache ??= { rows: new Map(), months: null, docs: null };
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

async function putJson(key: string, value: unknown) {
  await b2().send(
    new PutObjectCommand({ Bucket: bucket(), Key: key, Body: JSON.stringify(value), ContentType: 'application/json' })
  );
}

function safeFileName(name: string): string {
  return name.replace(/\.xlsx$/i, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'sheet';
}

/** Saves a validated + parsed upload as the new active sheet for `month`. Older uploads stay in the folder. */
export async function saveMonthUpload(params: {
  month: string;
  fileName: string;
  bytes: Uint8Array;
  parsed: ParsedSheet;
  uploadedBy: string;
}): Promise<MonthPointer> {
  const { month, fileName, bytes, parsed, uploadedBy } = params;
  if (!MONTH_KEY_RE.test(month)) throw new Error('Invalid month');
  const uploadedAt = new Date().toISOString();
  const stamp = uploadedAt.replace(/[:.]/g, '-');
  const base = `${EXCEL_PREFIX}${month}/${stamp}_${safeFileName(fileName)}`;
  const excelKey = `${base}.xlsx`;
  const rowsKey = `${base}.rows.json`;

  await b2().send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key: excelKey,
      Body: bytes,
      ContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      Metadata: {
        uploadedby: uploadedBy,
        uploadedat: uploadedAt,
        originalname: encodeURIComponent(fileName),
        rowcount: String(parsed.rows.length),
        warningcount: String(parsed.warnings.length),
      },
    })
  );
  await putJson(rowsKey, parsed);

  const pointer: MonthPointer = {
    month,
    excelKey,
    rowsKey,
    fileName,
    uploadedBy,
    uploadedAt,
    rowCount: parsed.rows.length,
    warningCount: parsed.warnings.length,
  };
  // Pointers last, so readers never see a pointer to files that aren't there yet.
  await putJson(`${EXCEL_PREFIX}${month}/latest.json`, pointer);
  await putJson(`${EXCEL_PREFIX}latest.json`, pointer);
  cache().months = null;
  return pointer;
}

/** Every month that has an active sheet, newest month first. */
export async function listMonths(): Promise<MonthSummary[]> {
  const c = cache();
  if (c.months && Date.now() - c.months.at < MONTHS_CACHE_MS) return c.months.value;

  const prefixes: string[] = [];
  let token: string | undefined;
  do {
    const res = await b2().send(
      new ListObjectsV2Command({ Bucket: bucket(), Prefix: EXCEL_PREFIX, Delimiter: '/', ContinuationToken: token })
    );
    for (const p of res.CommonPrefixes ?? []) if (p.Prefix) prefixes.push(p.Prefix);
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);

  const months = prefixes
    .map((p) => p.slice(EXCEL_PREFIX.length).replace(/\/$/, ''))
    .filter((m) => MONTH_KEY_RE.test(m))
    .sort()
    .reverse();
  const pointers = await Promise.all(months.map((m) => getJson<MonthPointer>(`${EXCEL_PREFIX}${m}/latest.json`)));
  const value = pointers.filter((p): p is MonthPointer => !!p).map((p) => ({ ...p, label: monthLabel(p.month) }));
  c.months = { at: Date.now(), value };
  return value;
}

/** The active sheet for a month, with a lowercase search string per row. Cached by rows key (immutable). */
export async function getMonthSheet(pointer: MonthPointer) {
  const c = cache();
  const hit = c.rows.get(pointer.rowsKey);
  if (hit) return hit;
  const parsed = await getJson<ParsedSheet>(pointer.rowsKey);
  if (!parsed) throw new Error(`Parsed rows missing for ${pointer.month}`);
  const entry = { ...parsed, search: parsed.rows.map((r) => r.map((v) => (v == null ? '' : String(v))).join(' ').toLowerCase()) };
  // Keep a handful of months in memory.
  if (c.rows.size >= 6) c.rows.delete(c.rows.keys().next().value!);
  c.rows.set(pointer.rowsKey, entry);
  return entry;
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
async function deleteAllVersions(key: string) {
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

/** Every uploaded workbook, newest month first and newest upload first within a month. */
export async function listSheetUploads(): Promise<SheetUpload[]> {
  const [objects, months] = await Promise.all([listSheetKeys(EXCEL_PREFIX), listMonths()]);
  const active = new Map(months.map((p) => [p.excelKey, p]));
  const metas = await Promise.all(objects.map((o) => sheetMeta(o.key).catch(() => null)));
  return objects
    .map((o, i) => {
      const month = sheetMonth(o.key)!;
      const meta = metas[i];
      const pointer = active.get(o.key);
      return {
        key: o.key,
        month,
        label: monthLabel(month),
        fileName: pointer?.fileName ?? meta?.fileName ?? o.key,
        uploadedBy: pointer?.uploadedBy ?? meta?.uploadedBy ?? '',
        uploadedAt: pointer?.uploadedAt ?? meta?.uploadedAt ?? o.lastModified ?? '',
        size: o.size,
        rowCount: pointer?.rowCount ?? meta?.rowCount ?? null,
        active: !!pointer,
      };
    })
    .sort((a, b) => b.month.localeCompare(a.month) || b.uploadedAt.localeCompare(a.uploadedAt));
}

export async function presignSheetGet(key: string, fileName: string) {
  return getSignedUrl(
    b2(),
    new GetObjectCommand({
      Bucket: bucket(),
      Key: key,
      ResponseContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ResponseContentDisposition: `attachment; filename="${fileName.replace(/["\r\n]/g, '')}"`,
    }),
    { expiresIn: GET_URL_TTL_SECONDS }
  );
}

/**
 * Permanently deletes an uploaded workbook and its parsed rows. If it was the month's active sheet,
 * the month falls back to its newest remaining upload, or disappears from the dashboard if none is left.
 */
export async function deleteSheetUpload(key: string): Promise<{ month: string; monthRemoved: boolean }> {
  const month = sheetMonth(key);
  if (!month) throw new Error('Invalid sheet key');
  const monthPrefix = `${EXCEL_PREFIX}${month}/`;
  const rowsKey = key.replace(/\.xlsx$/, '.rows.json');

  await deleteAllVersions(key);
  await deleteAllVersions(rowsKey).catch(() => undefined);
  cache().rows.delete(rowsKey);

  let monthRemoved = false;
  const pointer = await getJson<MonthPointer>(`${monthPrefix}latest.json`);
  if (pointer?.excelKey === key) {
    // Keys start with the upload timestamp, so the last one sorted is the newest.
    const remaining = (await listSheetKeys(monthPrefix)).map((o) => o.key).sort();
    const next = remaining.at(-1);
    if (next) {
      const meta = await sheetMeta(next);
      const nextRowsKey = next.replace(/\.xlsx$/, '.rows.json');
      const parsed = await getJson<ParsedSheet>(nextRowsKey);
      const replacement: MonthPointer = {
        month,
        excelKey: next,
        rowsKey: nextRowsKey,
        fileName: meta.fileName,
        uploadedBy: meta.uploadedBy,
        uploadedAt: meta.uploadedAt,
        rowCount: parsed?.rows.length ?? meta.rowCount ?? 0,
        warningCount: parsed?.warnings.length ?? meta.warningCount ?? 0,
      };
      await putJson(`${monthPrefix}latest.json`, replacement);
    } else {
      await deleteAllVersions(`${monthPrefix}latest.json`);
      monthRemoved = true;
    }
  }

  // Keep excel/latest.json pointing at the most recent active upload overall.
  cache().months = null;
  const months = await listMonths();
  const newest = months.slice().sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))[0];
  if (newest) {
    const { label: _label, ...p } = newest;
    void _label;
    await putJson(`${EXCEL_PREFIX}latest.json`, p);
  } else {
    await deleteAllVersions(`${EXCEL_PREFIX}latest.json`).catch(() => undefined);
  }
  return { month, monthRemoved };
}
