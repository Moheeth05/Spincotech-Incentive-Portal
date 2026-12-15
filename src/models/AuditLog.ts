import mongoose, { Schema, type Model } from 'mongoose';

// Append-only audit trail. Entries can be created but never changed or removed through the app:
// every update/delete path on this model throws.

export interface IAuditLog {
  at: Date;
  actor: { type: 'user' | 'system'; id?: string; email?: string; role?: string; rule?: string };
  action: string; // e.g. "upload.received", "upload.archived"
  entityType: string; // e.g. "upload"
  entityId: string;
  reference?: string; // human-readable: file name, invoice no., batch ref
  before?: unknown;
  after?: unknown;
  reason?: string;
}

const auditSchema = new Schema<IAuditLog>(
  {
    at: { type: Date, required: true, default: () => new Date(), index: true },
    actor: {
      type: { type: String, enum: ['user', 'system'], required: true },
      id: String,
      email: String,
      role: String,
      rule: String,
    },
    action: { type: String, required: true, index: true },
    entityType: { type: String, required: true },
    entityId: { type: String, required: true, index: true },
    reference: String,
    before: Schema.Types.Mixed,
    after: Schema.Types.Mixed,
    reason: String,
  },
  { versionKey: false }
);

const immutable = function () {
  throw new Error('Audit log entries cannot be modified or deleted.');
};
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'findOneAndReplace'] as const) {
  auditSchema.pre(op, immutable);
}
auditSchema.pre('save', function () {
  if (!this.isNew) throw new Error('Audit log entries cannot be modified.');
});

if (process.env.NODE_ENV !== 'production' && mongoose.models.AuditLog) mongoose.deleteModel('AuditLog');
export default (mongoose.models.AuditLog as Model<IAuditLog>) || mongoose.model<IAuditLog>('AuditLog', auditSchema, 'audit_logs');
