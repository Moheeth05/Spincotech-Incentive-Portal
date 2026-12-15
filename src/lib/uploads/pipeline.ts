import 'server-only';
import crypto from 'crypto';
import mongoose, { type ClientSession } from 'mongoose';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import connectDB from '@/lib/db';
import { b2, bucket } from '@/lib/b2';
import { deleteAllVersions } from '@/lib/invoice-store';
import { audit, systemActor, userActor } from '@/lib/audit';
import type { SessionPayload } from '@/lib/auth';
import { MONTH_KEY_RE, monthLabel } from '@/lib/excel-schema';
import {
  CATEGORY_LABELS,
  DATE_KEY_RE,
  IN_PROGRESS_STATUSES,
  MAX_UPLOAD_BYTES,
  type UploadCategory,
  type UploadDetail,
  type UploadStatus,
  type UploadView,
} from '@/lib/upload-types';
import Upload, { type IUpload } from '@/models/Upload';
import SalesInvoiceLine from '@/models/SalesInvoiceLine';
import PartMasterItem from '@/models/PartMasterItem';
import { ProcessingFailure, type ProcessContext, type ProcessResult } from './context';
import { isXlsx } from './table';
import { processSalesRegister } from './sales-register';
import { processPartMaster } from './part-master';
import { processArReport } from './ar-report';
import { processEmployeeMaster } from './employee-master';
import EmployeeRecord from '@/models/EmployeeRecord';

const PROCESSORS: Record<UploadCategory, (ctx: ProcessContext) => Promise<ProcessResult>> = {
  salesRegister: processSalesRegister,
  partMaster: processPartMaster,
  arReport: processArReport,
  employeeMaster: processEmployeeMaster,
};

export const UPLOAD_PREFIX = 'uploads/';
const STALE_MS = 15 * 60 * 1000;
const PIPELINE = 'upload-pipeline';

/** A request problem the user can fix (bad file, duplicate, missing month). */
export class UploadRequestError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function safeName(name: string) {
  return name.replace(/\.xlsx$/i, '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'file';
}

/** Runs fn in a MongoDB transaction (Atlas is a replica set); falls back to no transaction on a standalone server. */
async function withTransaction(fn: (session: ClientSession | null) => Promise<void>) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(() => fn(session));
  } catch (err) {
    const e = err as { code?: number; codeName?: string };
    if (e.code === 20 || e.codeName === 'IllegalOperation') await fn(null);
    else throw err;
  } finally {
    await session.endSession();
  }
}

async function setStatus(id: mongoose.Types.ObjectId, status: UploadStatus, note?: string, extra: Record<string, unknown> = {}, session: ClientSession | null = null) {
  await Upload.updateOne({ _id: id }, { $set: { status, ...extra }, $push: { statusHistory: { status, at: new Date(), ...(note ? { note } : {}) } } }, { session: session ?? undefined });
}

/**
 * The upload that is currently "in use" for a category + period (Sales Register / AR), Part Master
 * effective date, or the one current Employee Master snapshot.
 */
function slotFilter(u: Pick<IUpload, 'category' | 'period' | 'effectiveFrom'>) {
  if (u.category === 'employeeMaster') return { category: u.category };
  return u.category === 'partMaster' ? { category: u.category, effectiveFrom: u.effectiveFrom } : { category: u.category, period: u.period };
}

// ---- Step 1: receive ------------------------------------------------------------------------------

export async function receiveUpload(params: {
  category: UploadCategory;
  fileName: string;
  bytes: Uint8Array;
  period?: string | null;
  effectiveFrom?: string | null;
  session: SessionPayload;
}): Promise<IUpload> {
  const { category, fileName, bytes, session } = params;
  if (!isXlsx(fileName, bytes)) throw new UploadRequestError('Only Excel workbooks (.xlsx) can be uploaded.');
  if (bytes.length > MAX_UPLOAD_BYTES) throw new UploadRequestError(`The file is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`, 413);

  let period: string | undefined;
  let effectiveFrom: string | undefined;
  if (category === 'employeeMaster') {
    // A full snapshot: no month or date to choose; the newest ready upload is the current master.
  } else if (category === 'partMaster') {
    if (!params.effectiveFrom || !DATE_KEY_RE.test(params.effectiveFrom)) throw new UploadRequestError('Choose the date this Part Number Master is effective from.');
    effectiveFrom = params.effectiveFrom;
  } else {
    if (!params.period || !MONTH_KEY_RE.test(params.period)) {
      throw new UploadRequestError(category === 'salesRegister' ? 'Choose the sales month for this register.' : 'Choose the cutoff month for this AR report.');
    }
    period = params.period;
  }

  await connectDB();
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const duplicate = await Upload.findOne({ category, sha256, status: { $nin: ['failed', 'archived'] } }).lean();
  if (duplicate) {
    const where = duplicate.period ? ` for ${monthLabel(duplicate.period)}` : duplicate.effectiveFrom ? ` (effective ${duplicate.effectiveFrom})` : '';
    throw new UploadRequestError(
      `This exact file was already uploaded${where} on ${duplicate.createdAt.toLocaleDateString('en-IN')} by ${duplicate.uploadedBy.email}. Archive that upload first if you need to load it again.`,
      409
    );
  }

  let version: number | undefined;
  if (category === 'partMaster' || category === 'employeeMaster') {
    const last = await Upload.findOne({ category, version: { $ne: null } }).sort({ version: -1 }).lean();
    version = (last?.version ?? 0) + 1;
  }

  const _id = new mongoose.Types.ObjectId();
  const storageKey = `${UPLOAD_PREFIX}${category}/${period ?? effectiveFrom ?? new Date().toISOString().slice(0, 10)}/${_id}_${safeName(fileName)}.xlsx`;
  await Upload.create({
    _id,
    category,
    period,
    effectiveFrom,
    version,
    fileName,
    size: bytes.length,
    sha256,
    storageKey,
    uploadedBy: { id: session.id, email: session.email, role: session.role },
    status: 'uploading',
    statusHistory: [{ status: 'uploading', at: new Date() }],
  });

  try {
    await b2().send(
      new PutObjectCommand({
        Bucket: bucket(),
        Key: storageKey,
        Body: bytes,
        ContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        Metadata: { uploadid: String(_id), category, uploadedby: session.email, originalname: encodeURIComponent(fileName), sha256 },
      })
    );
  } catch (err) {
    await setStatus(_id, 'failed', 'Could not save the file to storage', { message: 'The file could not be saved to storage. Please try again.' });
    throw err;
  }
  await setStatus(_id, 'stored');
  await audit({
    actor: userActor(session),
    action: 'upload.received',
    entityType: 'upload',
    entityId: String(_id),
    reference: fileName,
    after: { category, period, effectiveFrom, version, size: bytes.length, sha256, storageKey },
  });
  return (await Upload.findById(_id).lean())!;
}

// ---- Step 2: process ------------------------------------------------------------------------------

/** Validates, extracts and reconciles a stored upload. Never throws: failures are recorded on the upload. */
export async function processUpload(uploadId: mongoose.Types.ObjectId, bytes: Uint8Array): Promise<IUpload> {
  await connectDB();
  const upload = (await Upload.findById(uploadId).lean())!;
  const ctx: ProcessContext = { upload, bytes, setStatus: (status, note) => setStatus(uploadId, status, note) };

  let result: ProcessResult;
  try {
    result = await PROCESSORS[upload.category](ctx);
  } catch (err) {
    const failure = err instanceof ProcessingFailure ? err : null;
    if (!failure) console.error(`Upload ${uploadId} processing crashed:`, err);
    await cleanupRecords(upload);
    const message = failure?.message ?? 'Processing stopped because of an unexpected server error. Nothing from this file is used.';
    await setStatus(uploadId, 'failed', message, {
      message,
      issues: failure?.issues ?? [],
      errorCount: failure ? Math.max(1, failure.issues.filter((i) => i.level === 'error').length) : 1,
      warningCount: failure?.issues.filter((i) => i.level === 'warning').length ?? 0,
      headerCheck: failure?.headerCheck,
      summary: failure?.summary ?? {},
    });
    await audit({ actor: systemActor(PIPELINE), action: 'upload.failed', entityType: 'upload', entityId: String(uploadId), reference: upload.fileName, reason: message });
    return (await Upload.findById(uploadId).lean())!;
  }

  // Make it the one in use for its month / effective date, superseding the previous one atomically.
  const superseded: string[] = [];
  await withTransaction(async (session) => {
    superseded.length = 0;
    const previous = await Upload.find({ ...slotFilter(upload), _id: { $ne: uploadId }, status: { $in: ['ready', 'awaitingSetup'] } }, { _id: 1 }, { session: session ?? undefined }).lean();
    for (const p of previous) {
      await setStatus(p._id, 'superseded', `Replaced by ${upload.fileName}`, {}, session);
      superseded.push(String(p._id));
    }
    await setStatus(uploadId, result.status, result.message, {
      message: result.message ?? null,
      summary: result.summary,
      issues: result.issues,
      errorCount: result.errorCount ?? 0,
      warningCount: result.warningCount,
      detected: result.detected,
    }, session);
  });

  await audit({
    actor: systemActor(PIPELINE),
    action: result.status === 'ready' ? 'upload.ready' : 'upload.awaitingSetup',
    entityType: 'upload',
    entityId: String(uploadId),
    reference: upload.fileName,
    after: { summary: result.summary, warningCount: result.warningCount },
  });
  for (const id of superseded) {
    await audit({ actor: systemActor(PIPELINE), action: 'upload.superseded', entityType: 'upload', entityId: id, reason: `Replaced by upload ${uploadId} (${upload.fileName})` });
  }
  return (await Upload.findById(uploadId).lean())!;
}

async function cleanupRecords(upload: Pick<IUpload, '_id' | 'category'>) {
  if (upload.category === 'salesRegister') await SalesInvoiceLine.deleteMany({ uploadId: upload._id });
  if (upload.category === 'partMaster') await PartMasterItem.deleteMany({ uploadId: upload._id });
  if (upload.category === 'employeeMaster') await EmployeeRecord.deleteMany({ uploadId: upload._id });
}

/** Uploads stuck in a processing state (server restarted mid-way) are marked failed. */
export async function failStaleUploads() {
  await connectDB();
  const stale = await Upload.find({ status: { $in: IN_PROGRESS_STATUSES }, updatedAt: { $lt: new Date(Date.now() - STALE_MS) } }).lean();
  for (const u of stale) {
    await cleanupRecords(u);
    const message = 'Processing was interrupted (the server may have restarted). Nothing from this file is used; upload it again.';
    await setStatus(u._id, 'failed', message, { message, errorCount: 1 });
    await audit({ actor: systemActor(PIPELINE), action: 'upload.failed', entityType: 'upload', entityId: String(u._id), reference: u.fileName, reason: message });
  }
}

// ---- Archive / delete -----------------------------------------------------------------------------

/**
 * Archiving takes an upload out of use but keeps the file, its records and its history.
 * TODO(claims milestone): refuse when claims or approvals reference this upload's data.
 */
export async function archiveUpload(id: string, reason: string, session: SessionPayload) {
  await connectDB();
  const upload = await Upload.findById(id).lean();
  if (!upload) throw new UploadRequestError('Upload not found.', 404);
  if (upload.status === 'archived') throw new UploadRequestError('This upload is already archived.', 409);
  if (IN_PROGRESS_STATUSES.includes(upload.status)) throw new UploadRequestError('This upload is still being processed.', 409);

  let restored: IUpload | null = null;
  await withTransaction(async (s) => {
    restored = null;
    await setStatus(upload._id, 'archived', reason, { archived: { at: new Date(), by: session.email, reason } }, s);
    // If it was the one in use, the newest earlier upload for the same slot takes over again.
    if (upload.status === 'ready' || upload.status === 'awaitingSetup') {
      const previous = await Upload.findOne({ ...slotFilter(upload), status: 'superseded' }, null, { session: s ?? undefined }).sort({ createdAt: -1 }).lean();
      if (previous) {
        const next = previous.category === 'arReport' ? 'awaitingSetup' : 'ready';
        await setStatus(previous._id, next, `Back in use after ${upload.fileName} was archived`, {}, s);
        restored = previous;
      }
    }
  });

  await audit({ actor: userActor(session), action: 'upload.archived', entityType: 'upload', entityId: id, reference: upload.fileName, before: { status: upload.status }, after: { status: 'archived' }, reason });
  const back = restored as IUpload | null;
  if (back) {
    await audit({ actor: systemActor(PIPELINE), action: 'upload.restored', entityType: 'upload', entityId: String(back._id), reference: back.fileName, reason: `Previous upload back in use after ${upload.fileName} was archived` });
  }
  return { restored: back ? back.fileName : null };
}

/** Permanent removal of the stored file, only for uploads whose data was never used (failed). */
export async function deleteFailedUploadFile(id: string, session: SessionPayload) {
  await connectDB();
  const upload = await Upload.findById(id).lean();
  if (!upload) throw new UploadRequestError('Upload not found.', 404);
  if (upload.status !== 'failed') throw new UploadRequestError('Only failed uploads can be deleted. Archive an upload that was used.', 409);
  if (upload.fileDeleted) throw new UploadRequestError('The file was already deleted.', 409);
  await deleteAllVersions(upload.storageKey);
  await cleanupRecords(upload);
  await Upload.updateOne({ _id: upload._id }, { $set: { fileDeleted: true } });
  await audit({ actor: userActor(session), action: 'upload.fileDeleted', entityType: 'upload', entityId: id, reference: upload.fileName, before: { storageKey: upload.storageKey } });
}

export async function presignUploadDownload(upload: Pick<IUpload, 'storageKey' | 'fileName'>) {
  return getSignedUrl(
    b2(),
    new GetObjectCommand({
      Bucket: bucket(),
      Key: upload.storageKey,
      ResponseContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ResponseContentDisposition: `attachment; filename="${upload.fileName.replace(/["\r\n]/g, '')}"`,
    }),
    { expiresIn: 5 * 60 }
  );
}

// ---- Views ----------------------------------------------------------------------------------------

export function toView(u: IUpload): UploadView {
  return {
    id: String(u._id),
    category: u.category,
    period: u.period ?? null,
    periodLabel: u.period ? monthLabel(u.period) : null,
    effectiveFrom: u.effectiveFrom ?? null,
    version: u.version ?? null,
    fileName: u.fileName,
    size: u.size,
    status: u.status,
    uploadedBy: u.uploadedBy.email,
    uploadedAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString(),
    summary: (u.summary ?? {}) as UploadView['summary'],
    errorCount: u.errorCount ?? 0,
    warningCount: u.warningCount ?? 0,
    message: u.message ?? null,
    archivedReason: u.archived?.reason ?? null,
    fileDeleted: !!u.fileDeleted,
    legacy: !!u.legacy,
  };
}

export function toDetail(u: IUpload): UploadDetail {
  return {
    ...toView(u),
    statusHistory: (u.statusHistory ?? []).map((h) => ({ status: h.status, at: new Date(h.at).toISOString(), note: h.note })),
    issues: u.issues ?? [],
    headerCheck: (u.headerCheck as UploadDetail['headerCheck']) ?? null,
    detected: (u.detected as UploadDetail['detected']) ?? null,
  };
}

export const categoryLabel = (c: UploadCategory) => CATEGORY_LABELS[c];
