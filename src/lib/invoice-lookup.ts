import 'server-only';
import { REQUIRED_COLUMNS } from './excel-schema';
import { getMonthSheet, listMonths } from './invoice-store';
import { documentBaseName } from './invoice-types';

const INVOICE_IDX = REQUIRED_COLUMNS.indexOf('Customer Invoice');

/**
 * Customer Invoice values known to the portal, keyed by lowercase document base name → original value.
 * With a month: just that month's active sheet; without: every month's active sheet.
 */
export async function knownInvoices(month?: string | null): Promise<Map<string, string>> {
  const months = await listMonths();
  const selected = month ? months.filter((m) => m.month === month) : months;
  const map = new Map<string, string>();
  for (const pointer of selected) {
    const sheet = await getMonthSheet(pointer);
    for (const row of sheet.rows) {
      const inv = row[INVOICE_IDX];
      if (inv) map.set(documentBaseName(String(inv)).toLowerCase(), String(inv));
    }
  }
  return map;
}
