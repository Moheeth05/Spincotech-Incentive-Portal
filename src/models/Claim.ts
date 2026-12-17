import mongoose, { Schema, type Model, type Types } from 'mongoose';
import { CLAIM_STATUSES, type ClaimStatus } from '@/lib/claims/types';

// One incentive claim on one Sales Register line. Claims are never edited away or deleted: every
// status change is appended to statusHistory, and the invoice values, incentive per unit and declared
// payment date are copied in at submission so later uploads can't change what was claimed.

export interface IClaim {
  lineKey: string; // stable id of the invoice line across re-uploads of the month
  lineId: Types.ObjectId;
  salesUploadId: Types.ObjectId;
  month: string;
  customerInvoice: string;
  invoiceDate: string | null;
  partNumber: string;
  partKey: string;
  productDescription: string | null;
  sacCode: string | null;
  account: string | null;
  zone: string | null;
  subRegion: string | null;
  region: string | null;
  invoiceQuantity: number;
  gross: number | null;
  tax: number | null;
  netValue: number | null;

  claimant: { userId: Types.ObjectId; email: string; name: string; employeeCode: string; zone: string | null; region: string | null };
  quantity: number;
  incentivePerUnit: number;
  totalIncentive: number;
  partMasterUploadId: Types.ObjectId;
  partMasterVersion: number | null;
  discountCheck: 'passed' | 'notChecked';
  paymentReceiptDate: string; // declared by the salesperson; never an SAP date
  declarations: { notClaimedEarlier: boolean; informationTrue: boolean; acceptedAt: Date };

  status: ClaimStatus;
  statusHistory: { status: ClaimStatus; at: Date; by: { type: 'user' | 'system'; id?: string; email?: string; role?: string; rule?: string }; note?: string }[];
  requestId: string;
  submittedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const S = { type: String, default: null };
const N = { type: Number, default: null };

const claimSchema = new Schema<IClaim>(
  {
    lineKey: { type: String, required: true, index: true },
    lineId: { type: Schema.Types.ObjectId, required: true },
    salesUploadId: { type: Schema.Types.ObjectId, required: true },
    month: { type: String, required: true },
    customerInvoice: { type: String, required: true, index: true },
    invoiceDate: S,
    partNumber: { type: String, required: true },
    partKey: { type: String, required: true },
    productDescription: S,
    sacCode: S,
    account: S,
    zone: { type: String, default: null, index: true },
    subRegion: S,
    region: S,
    invoiceQuantity: { type: Number, required: true },
    gross: N,
    tax: N,
    netValue: N,
    claimant: {
      userId: { type: Schema.Types.ObjectId, required: true, index: true },
      email: { type: String, required: true },
      name: { type: String, default: '' },
      employeeCode: { type: String, required: true },
      zone: S,
      region: S,
    },
    quantity: { type: Number, required: true, min: 1 },
    incentivePerUnit: { type: Number, required: true },
    totalIncentive: { type: Number, required: true },
    partMasterUploadId: { type: Schema.Types.ObjectId, required: true },
    partMasterVersion: N,
    discountCheck: { type: String, enum: ['passed', 'notChecked'], required: true },
    paymentReceiptDate: { type: String, required: true },
    declarations: {
      notClaimedEarlier: { type: Boolean, required: true },
      informationTrue: { type: Boolean, required: true },
      acceptedAt: { type: Date, required: true },
    },
    status: { type: String, enum: CLAIM_STATUSES, required: true, index: true },
    statusHistory: [
      {
        _id: false,
        status: { type: String, enum: CLAIM_STATUSES, required: true },
        at: { type: Date, required: true },
        by: { type: Schema.Types.Mixed, required: true },
        note: String,
      },
    ],
    requestId: { type: String, required: true, unique: true },
    submittedAt: { type: Date, required: true },
  },
  { timestamps: true }
);

// Claims are history: deleting them is refused at the model level.
for (const op of ['deleteOne', 'deleteMany', 'findOneAndDelete'] as const) {
  claimSchema.pre(op, function () {
    throw new Error('Claims cannot be deleted; change their status instead.');
  });
}

if (process.env.NODE_ENV !== 'production' && mongoose.models.Claim) mongoose.deleteModel('Claim');
export default (mongoose.models.Claim as Model<IClaim>) || mongoose.model<IClaim>('Claim', claimSchema, 'claims');
