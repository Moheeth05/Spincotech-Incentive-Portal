import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { UPLOAD_CATEGORIES, UPLOAD_STATUSES, type UploadCategory, type UploadIssue, type UploadStatus } from '@/lib/upload-types';

// One uploaded source file (Sales Register, Part Number Master or SAP AR report): where it is in B2,
// who uploaded it, and every status it went through. The file itself lives in B2; the extracted
// records live in their own collections, linked by uploadId.

export interface IUpload {
  _id: Types.ObjectId;
  category: UploadCategory;
  period?: string;
  effectiveFrom?: string;
  version?: number;
  fileName: string;
  size: number;
  sha256: string;
  storageKey: string;
  uploadedBy: { id: string; email: string; role: string };
  status: UploadStatus;
  statusHistory: { status: UploadStatus; at: Date; note?: string }[];
  message?: string;
  summary: Record<string, unknown>;
  issues: UploadIssue[];
  errorCount: number;
  warningCount: number;
  headerCheck?: unknown;
  detected?: unknown;
  archived?: { at: Date; by: string; reason: string };
  fileDeleted: boolean;
  legacy: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const uploadSchema = new Schema<IUpload>(
  {
    category: { type: String, enum: UPLOAD_CATEGORIES, required: true, index: true },
    period: { type: String },
    effectiveFrom: { type: String },
    version: { type: Number },
    fileName: { type: String, required: true },
    size: { type: Number, required: true },
    sha256: { type: String, required: true, index: true },
    storageKey: { type: String, required: true },
    uploadedBy: {
      id: { type: String, required: true },
      email: { type: String, required: true },
      role: { type: String, required: true },
    },
    status: { type: String, enum: UPLOAD_STATUSES, required: true, index: true },
    statusHistory: [{ _id: false, status: { type: String, enum: UPLOAD_STATUSES }, at: Date, note: String }],
    message: { type: String },
    summary: { type: Schema.Types.Mixed, default: {} },
    issues: { type: [{ _id: false, level: { type: String, enum: ['error', 'warning'] }, row: Number, column: String, message: String }], default: [] },
    errorCount: { type: Number, default: 0 },
    warningCount: { type: Number, default: 0 },
    headerCheck: { type: Schema.Types.Mixed },
    detected: { type: Schema.Types.Mixed },
    archived: { at: Date, by: String, reason: String },
    fileDeleted: { type: Boolean, default: false },
    legacy: { type: Boolean, default: false },
  },
  { timestamps: true, minimize: false }
);
uploadSchema.index({ category: 1, period: 1, status: 1 });

if (process.env.NODE_ENV !== 'production' && mongoose.models.Upload) mongoose.deleteModel('Upload');
export default (mongoose.models.Upload as Model<IUpload>) || mongoose.model<IUpload>('Upload', uploadSchema, 'uploads');
