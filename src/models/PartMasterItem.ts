import mongoose, { Schema, type Model, type Types } from 'mongoose';

// One part from a Part Number Master version. Versions are never edited: a new upload adds a new
// version with its own effective date, so amounts used by earlier claims stay as they were.

export interface IPartMasterItem {
  uploadId: Types.ObjectId;
  version: number;
  effectiveFrom: string; // YYYY-MM-DD
  rowNumber: number;
  partNumber: string;
  partKey: string; // trimmed, upper-case: what Sales Register PART NUMBERs are matched on
  description: string | null;
  secondSalaryAmount: number; // fixed incentive per unit
  listPrice: number | null; // for the 9% discount rule, when the file has it
  eligible: boolean;
  extra: Record<string, string>; // other columns in the file, kept as-is
}

const itemSchema = new Schema<IPartMasterItem>(
  {
    uploadId: { type: Schema.Types.ObjectId, required: true, index: true },
    version: { type: Number, required: true },
    effectiveFrom: { type: String, required: true },
    rowNumber: { type: Number, required: true },
    partNumber: { type: String, required: true },
    partKey: { type: String, required: true, index: true },
    description: { type: String, default: null },
    secondSalaryAmount: { type: Number, required: true },
    listPrice: { type: Number, default: null },
    eligible: { type: Boolean, required: true },
    extra: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: false, minimize: false }
);
itemSchema.index({ uploadId: 1, partKey: 1 }, { unique: true });

if (process.env.NODE_ENV !== 'production' && mongoose.models.PartMasterItem) mongoose.deleteModel('PartMasterItem');
export default (mongoose.models.PartMasterItem as Model<IPartMasterItem>) ||
  mongoose.model<IPartMasterItem>('PartMasterItem', itemSchema, 'part_master_items');
