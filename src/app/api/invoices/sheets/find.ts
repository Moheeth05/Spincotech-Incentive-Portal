import 'server-only';
import { listSheetUploads, sheetMonth } from '@/lib/invoice-store';

/** Looks a sheet up by key among the real uploads, so callers can never address arbitrary bucket keys. */
export async function findSheet(key: unknown) {
  if (typeof key !== 'string' || !sheetMonth(key)) return null;
  return (await listSheetUploads()).find((s) => s.key === key) ?? null;
}

export const deleteTarget = (key: string) => `delete-sheet:${key}`;
