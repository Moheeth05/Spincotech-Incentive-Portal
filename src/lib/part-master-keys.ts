import 'server-only';
import connectDB from './db';
import Upload from '@/models/Upload';
import PartMasterItem from '@/models/PartMasterItem';
import type { PartMasterRef } from './invoice-types';

// Part numbers of the Part Number Master currently in use (the same version the Sales Register
// upload checks against). A master version never changes, so its key set is cached by upload id.

declare global {
  var _partKeyCache: Map<string, Set<string>> | undefined;
}

export async function currentPartMasterKeys(): Promise<{ ref: PartMasterRef; keys: Set<string> } | null> {
  await connectDB();
  const master = await Upload.findOne({ category: 'partMaster', status: 'ready' }, { issues: 0, statusHistory: 0 })
    .sort({ effectiveFrom: -1, version: -1 })
    .lean();
  if (!master) return null;

  const id = String(master._id);
  const cache = (global._partKeyCache ??= new Map());
  let keys = cache.get(id);
  if (!keys) {
    keys = new Set<string>(await PartMasterItem.distinct('partKey', { uploadId: master._id }));
    cache.clear(); // keep only the current version
    cache.set(id, keys);
  }
  return {
    ref: { fileName: master.fileName, version: master.version ?? null, effectiveFrom: master.effectiveFrom ?? null, parts: keys.size },
    keys,
  };
}
