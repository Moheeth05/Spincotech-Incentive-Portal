import mongoose, { Schema, type Model, type Types } from 'mongoose';

// One employee from an Employee Master upload. Each upload is a full snapshot; the "ready" upload
// is the current master, older snapshots are kept (superseded) for history.

export interface IEmployeeRecord {
  uploadId: Types.ObjectId;
  rowNumber: number;
  employeeCode: string;
  codeKey: string; // trimmed, upper-case employee code
  name: string;
  designation: string | null;
  role: string | null;
  email: string | null;
  mobile: string | null;
  zone: string | null;
  region: string | null;
  subRegion: string | null;
  branch: string | null;
  location: string | null;
  status: string | null;
  reportingManagerRaw: string | null; // as written in the file (code or name)
  reportingManagerCode: string | null; // resolved codeKey of the manager, when found
  extra: Record<string, string>;
}

const S = { type: String, default: null };

const employeeSchema = new Schema<IEmployeeRecord>(
  {
    uploadId: { type: Schema.Types.ObjectId, required: true, index: true },
    rowNumber: { type: Number, required: true },
    employeeCode: { type: String, required: true },
    codeKey: { type: String, required: true, index: true },
    name: { type: String, required: true },
    designation: S,
    role: S,
    email: S,
    mobile: S,
    zone: S,
    region: S,
    subRegion: S,
    branch: S,
    location: S,
    status: S,
    reportingManagerRaw: S,
    reportingManagerCode: S,
    extra: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: false, minimize: false }
);
employeeSchema.index({ uploadId: 1, codeKey: 1 }, { unique: true });

if (process.env.NODE_ENV !== 'production' && mongoose.models.EmployeeRecord) mongoose.deleteModel('EmployeeRecord');
export default (mongoose.models.EmployeeRecord as Model<IEmployeeRecord>) ||
  mongoose.model<IEmployeeRecord>('EmployeeRecord', employeeSchema, 'employee_master');
