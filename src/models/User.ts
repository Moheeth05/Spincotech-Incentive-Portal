import mongoose, { Schema, type Document, type Model } from 'mongoose';
import { USER_ROLES, type UserRole } from '@/lib/roles';

export type { UserRole };

export interface IUser extends Document {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  isVerified: boolean;
  otpCode?: string;
  otpExpiresAt?: Date;
  resetCode?: string;
  resetExpiresAt?: Date;
  resetAttempts?: number;
  // One-time code confirming a sensitive action (e.g. deleting an uploaded sheet), bound to its target.
  actionCodeHash?: string;
  actionTarget?: string;
  actionIssuedAt?: Date;
  actionExpiresAt?: Date;
  actionAttempts?: number;
  // Set on accounts created from the Employee Master (links the login to the employee).
  employeeCode?: string;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: { type: String, trim: true },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: USER_ROLES, required: true, default: 'customer' },
    isVerified: { type: Boolean, default: false },
    otpCode: { type: String },
    otpExpiresAt: { type: Date },
    resetCode: { type: String },
    resetExpiresAt: { type: Date },
    resetAttempts: { type: Number, default: 0 },
    actionCodeHash: { type: String },
    actionTarget: { type: String },
    actionIssuedAt: { type: Date },
    actionExpiresAt: { type: Date },
    actionAttempts: { type: Number, default: 0 },
    employeeCode: { type: String },
  },
  { timestamps: true }
);

// Stored in "shopusers", not "users": the shared spinco-dashboard database's "users" collection
// belongs to the dashboard app and has a unique employeeId index our documents don't populate,
// so every signup after the first would fail with a duplicate-key error.
// In dev, hot reload keeps the previously compiled model, which silently drops fields added to the
// schema since (mongoose strict mode). Re-register it so schema edits apply without a restart.
if (process.env.NODE_ENV !== 'production' && mongoose.models.User) mongoose.deleteModel('User');

export default (mongoose.models.User as Model<IUser>) || mongoose.model<IUser>('User', userSchema, 'shopusers');
