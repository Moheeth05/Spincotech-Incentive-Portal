import mongoose, { Schema, type Model, type Types } from 'mongoose';

// One row of a Monthly Sales Register, as structured data. Rows of superseded/archived uploads are
// kept for history; only rows of the month's "ready" upload are used.

export interface ISalesInvoiceLine {
  uploadId: Types.ObjectId;
  month: string;
  rowNumber: number;
  calendarMonth: string | null;
  customerInvoice: string | null;
  invoiceDate: string | null; // YYYY-MM-DD
  customerPoDate: string | null;
  customerPoReference: string | null;
  account: string | null;
  sacCode: string | null;
  postalCode: string | null;
  nielsenId: string | null;
  zone: string | null;
  subRegion: string | null;
  branch: string | null;
  state: string | null;
  partNumber: string | null;
  partKey: string | null; // normalised PART NUMBER for matching against the Part Number Master
  productDescription: string | null;
  productCategory: string | null;
  hsnCode: string | null;
  dueDate: string | null;
  quantity: number | null;
  gross: number | null;
  cgst: number | null;
  sgst: number | null;
  igst: number | null;
  tax: number | null;
  netValue: number | null;
  warnings: { column?: string; message: string }[];
}

const S = { type: String, default: null };
const N = { type: Number, default: null };

const lineSchema = new Schema<ISalesInvoiceLine>(
  {
    uploadId: { type: Schema.Types.ObjectId, required: true, index: true },
    month: { type: String, required: true, index: true },
    rowNumber: { type: Number, required: true },
    calendarMonth: S,
    customerInvoice: { type: String, default: null, index: true },
    invoiceDate: S,
    customerPoDate: S,
    customerPoReference: S,
    account: S,
    sacCode: S,
    postalCode: S,
    nielsenId: S,
    zone: S,
    subRegion: S,
    branch: S,
    state: S,
    partNumber: S,
    partKey: { type: String, default: null, index: true },
    productDescription: S,
    productCategory: S,
    hsnCode: S,
    dueDate: S,
    quantity: N,
    gross: N,
    cgst: N,
    sgst: N,
    igst: N,
    tax: N,
    netValue: N,
    warnings: { type: [{ _id: false, column: String, message: String }], default: [] },
  },
  { timestamps: false }
);
lineSchema.index({ uploadId: 1, rowNumber: 1 });

if (process.env.NODE_ENV !== 'production' && mongoose.models.SalesInvoiceLine) mongoose.deleteModel('SalesInvoiceLine');
export default (mongoose.models.SalesInvoiceLine as Model<ISalesInvoiceLine>) ||
  mongoose.model<ISalesInvoiceLine>('SalesInvoiceLine', lineSchema, 'sales_invoice_lines');
