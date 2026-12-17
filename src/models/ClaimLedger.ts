import mongoose, { Schema, type Model } from 'mongoose';

// Running total of claimed units per invoice line. Submitting a claim raises claimedQuantity with a
// conditional, atomic update (only if it stays within invoiceQuantity), inside the same transaction
// that saves the claim, so two people claiming the last units at once can't both succeed.

export interface IClaimLedger {
  lineKey: string;
  invoiceQuantity: number;
  claimedQuantity: number;
  /** Full Payment Receipt Date declared on the first claim; later claims on the line must match it. */
  paymentReceiptDate: string | null;
}

const schema = new Schema<IClaimLedger>(
  {
    lineKey: { type: String, required: true, unique: true },
    invoiceQuantity: { type: Number, required: true },
    claimedQuantity: { type: Number, required: true, default: 0, min: 0 },
    paymentReceiptDate: { type: String, default: null },
  },
  { timestamps: true }
);

if (process.env.NODE_ENV !== 'production' && mongoose.models.ClaimLedger) mongoose.deleteModel('ClaimLedger');
export default (mongoose.models.ClaimLedger as Model<IClaimLedger>) || mongoose.model<IClaimLedger>('ClaimLedger', schema, 'claim_ledger');
