// Single source of truth for the invoice sheet layout. Imported by the browser (pre-upload check)
// and the server (authoritative check + parsing), so both always agree.

export const REQUIRED_COLUMNS = [
  'Calendar Month', 'Customer Invoice', 'Invoice Date', 'Customer PO Date',
  'Customer PO Reference Add', 'Account', 'SAC CODE', 'Postal Code',
  'Nielsen ID', 'Zone', 'SubRegion', 'Branch', 'State (Account)',
  'PART NUMBER', 'Product Description', 'Product Category', 'HSN Code',
  'DueDate', 'Invoice Document Quantity (Sales Unit of Measure)', 'GROSS',
  'CGST Amount', 'SGST Amount', 'IGST Amount', 'Tax', 'NET VALUE',
] as const;

export type ColumnName = (typeof REQUIRED_COLUMNS)[number];

/** Columns converted from Excel date serials (or dd-mm-yyyy text) to ISO yyyy-mm-dd. */
export const DATE_COLUMNS = ['Invoice Date', 'Customer PO Date', 'DueDate'] as const satisfies readonly ColumnName[];

/** Columns read as numbers. */
export const NUMBER_COLUMNS = [
  'Invoice Document Quantity (Sales Unit of Measure)', 'GROSS', 'CGST Amount',
  'SGST Amount', 'IGST Amount', 'Tax', 'NET VALUE',
] as const satisfies readonly ColumnName[];

/** Columns shown as rupee amounts. */
export const AMOUNT_COLUMNS = ['GROSS', 'CGST Amount', 'SGST Amount', 'IGST Amount', 'Tax', 'NET VALUE'] as const satisfies readonly ColumnName[];

/** Identifier columns kept as text exactly as displayed in Excel (leading zeros preserved). */
export const TEXT_ID_COLUMNS = ['Postal Code', 'SAC CODE', 'HSN Code', 'Nielsen ID', 'PART NUMBER', 'Customer Invoice'] as const satisfies readonly ColumnName[];

/** Columns offered as dashboard filters. */
export const FILTER_COLUMNS = ['Calendar Month', 'Zone', 'SubRegion', 'Branch', 'State (Account)', 'Product Category'] as const satisfies readonly ColumnName[];
export type FilterColumn = (typeof FILTER_COLUMNS)[number];

export const MAX_EXCEL_BYTES = 10 * 1024 * 1024; // 10 MB

export interface HeaderValidation {
  ok: boolean;
  missing: string[];
  extra: string[];
  /** Expected column at a 1-based position, and what the file has there instead. */
  misplaced: { position: number; expected: string; found: string }[];
  /** A header in the file that is probably a misspelling of a required column. */
  typos: { found: string; expected: string; position: number }[];
}

export interface FileValidation extends HeaderValidation {
  /** Problems with the file itself (wrong type, too big, empty sheet). Shown above the column lists. */
  fileErrors: string[];
  dataRowCount: number;
}

const normalize = (s: string) => s.toLowerCase().replace(/[\s_\-().]/g, '');

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

/** 0..1 — 1 means identical once case, spaces and punctuation are ignored. */
export function similarity(a: string, b: string): number {
  const x = normalize(a);
  const y = normalize(b);
  if (!x && !y) return 1;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

const TYPO_THRESHOLD = 0.8;

/**
 * Exact header check: headers are trimmed, then must match REQUIRED_COLUMNS in spelling, case
 * and order, with nothing extra. Returns every problem found, not just the first.
 */
export function validateHeaders(rawHeaders: unknown[]): HeaderValidation {
  // Drop trailing empty header cells (formatting often extends the used range), keep inner blanks.
  const headers = rawHeaders.map((h) => (h == null ? '' : String(h).trim()));
  while (headers.length && headers[headers.length - 1] === '') headers.pop();

  const required = REQUIRED_COLUMNS as readonly string[];
  const present = new Set(headers);
  const missingExact = required.filter((c) => !present.has(c));
  const extraExact = headers.filter((h) => !required.includes(h));

  // Pair each unexpected header with the closest missing column, best matches first.
  const typos: HeaderValidation['typos'] = [];
  const usedMissing = new Set<string>();
  const candidates = extraExact
    .map((found) => {
      let best = { expected: '', score: 0 };
      for (const m of missingExact) {
        const score = similarity(found, m);
        if (score > best.score) best = { expected: m, score };
      }
      return { found, ...best };
    })
    .filter((c) => c.found && c.score >= TYPO_THRESHOLD)
    .sort((a, b) => b.score - a.score);
  for (const c of candidates) {
    if (usedMissing.has(c.expected)) continue;
    usedMissing.add(c.expected);
    typos.push({ found: c.found, expected: c.expected, position: headers.indexOf(c.found) + 1 });
  }
  const typoFound = new Set(typos.map((t) => t.found));

  const missing = missingExact.filter((m) => !usedMissing.has(m));
  const extra = extraExact.filter((h) => !typoFound.has(h)).map((h) => h || '(blank header)');

  const misplaced: HeaderValidation['misplaced'] = [];
  const len = Math.max(required.length, headers.length);
  for (let i = 0; i < len; i++) {
    const expected = required[i];
    const found = headers[i];
    if (expected === undefined || found === expected) continue;
    // Only report required columns sitting in the wrong slot. Extra/blank/misspelt headers are
    // already listed under "extra" / "typos" and would otherwise be reported twice.
    if (found === undefined || !required.includes(found)) continue;
    misplaced.push({ position: i + 1, expected, found });
  }

  const ok = missing.length === 0 && extra.length === 0 && typos.length === 0 && misplaced.length === 0;
  return { ok, missing, extra, misplaced, typos };
}

/** "Calendar Month" text → "YYYY-MM" when it looks like a month, else null. */
export function toMonthKey(value: unknown): string | null {
  if (value == null) return null;
  const s = String(value).trim();
  if (!s) return null;
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  let m = s.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/.](\d{4})$/);
  if (m) return `${m[2]}-${m[1].padStart(2, '0')}`;
  m = s.match(/^([a-z]{3})[a-z]*[\s\-/.']*(\d{2}|\d{4})$/i);
  if (m) {
    const idx = months.indexOf(m[1].toLowerCase());
    if (idx >= 0) {
      const year = m[2].length === 2 ? `20${m[2]}` : m[2];
      return `${year}-${String(idx + 1).padStart(2, '0')}`;
    }
  }
  return null;
}

export const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}
