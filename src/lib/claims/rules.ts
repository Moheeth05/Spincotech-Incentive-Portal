// Claim rules that need no database: dates, the 120-day window, the claim deadline, the 9% discount
// limit and the incentive amount. Kept dependency-free so they can be unit-tested on their own
// (tests/claims-rules.test.mjs). Dates are calendar dates "YYYY-MM-DD" in India time.

export const PAYMENT_WINDOW_DAYS = 120; // full payment by day 120 from the original invoice date (day 120 qualifies)
export const CLAIM_DEADLINE_DAY = 7; // claims are due by the 7th of the following month, inclusive
export const MAX_DISCOUNT = 0.09; // selling price (GROSS per unit) must be at least 91% of list price

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Today's calendar date in India (the business runs on IST, whatever the server's clock zone). */
export function todayIST(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Days from a to b (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Last day the full payment may be received: day 120 counting the invoice date as day 0. */
export function paymentWindowEnd(invoiceDate: string): string {
  return addDays(invoiceDate, PAYMENT_WINDOW_DAYS);
}

/** Claims for a payment received in a month are due by the 7th of the next month. */
export function claimDeadline(paymentDate: string): string {
  const [y, m] = paymentDate.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, CLAIM_DEADLINE_DAY)); // month index m = next month
  return next.toISOString().slice(0, 10);
}

/** Last day any claim on this invoice could still be made (payment on day 120, claimed by the following 7th). */
export function lastClaimDay(invoiceDate: string): string {
  return claimDeadline(paymentWindowEnd(invoiceDate));
}

/**
 * Checks the declared Full Payment Receipt Date. Returns the reason it fails, or null.
 * Messages never mention any SAP payment date: only the salesperson's own declared date.
 */
export function paymentDateProblem(paymentDate: unknown, invoiceDate: string | null, today: string): string | null {
  if (!isIsoDate(paymentDate)) return 'Enter the Full Payment Receipt Date.';
  if (paymentDate > today) return 'The Full Payment Receipt Date can’t be in the future.';
  if (!invoiceDate || !isIsoDate(invoiceDate)) return 'This invoice has no valid Invoice Date, so the 120-day period can’t be checked.';
  // Advance payments (before the invoice date) are accepted; the limit is day 120.
  if (paymentDate > paymentWindowEnd(invoiceDate)) {
    return `Full payment must be received within ${PAYMENT_WINDOW_DAYS} days of the invoice date (by ${paymentWindowEnd(invoiceDate)}). This invoice is not eligible.`;
  }
  if (today > claimDeadline(paymentDate)) {
    return `The claim deadline for a payment received on ${paymentDate} was ${claimDeadline(paymentDate)}. Please use the late-claim process.`;
  }
  return null;
}

/** 9% discount rule. null when it can't be checked (no list price in the Part Number Master). */
export function discountOk(gross: number | null, quantity: number | null, listPrice: number | null): boolean | null {
  if (listPrice == null || listPrice <= 0 || gross == null || !quantity || quantity <= 0) return null;
  return gross / quantity >= listPrice * (1 - MAX_DISCOUNT) - 1e-6;
}

/** Whole units still claimable on a line. */
export function availableQuantity(invoiceQuantity: number | null, claimed: number): number {
  if (invoiceQuantity == null || invoiceQuantity <= 0) return 0;
  return Math.max(0, Math.floor(invoiceQuantity) - claimed);
}

export function quantityProblem(quantity: unknown, available: number): string | null {
  if (typeof quantity !== 'number' || !Number.isInteger(quantity)) return 'Quantity must be a whole number.';
  if (quantity <= 0) return 'Quantity must be at least 1.';
  if (quantity > available) return available === 0 ? 'Nothing is left to claim on this invoice line.' : `Only ${available} unit${available === 1 ? '' : 's'} can still be claimed.`;
  return null;
}

/** Incentive = 2nd Salary Amount per unit × quantity, in rupees to the paisa. */
export function incentiveFor(perUnit: number, quantity: number): number {
  return Math.round(perUnit * quantity * 100) / 100;
}
