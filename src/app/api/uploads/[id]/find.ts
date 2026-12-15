import 'server-only';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import Upload from '@/models/Upload';

export async function findUpload(id: string) {
  if (!mongoose.isValidObjectId(id)) return null;
  await connectDB();
  return Upload.findById(id).lean();
}

export const removeTarget = (action: 'archive' | 'delete', id: string) => `upload-${action}:${id}`;
