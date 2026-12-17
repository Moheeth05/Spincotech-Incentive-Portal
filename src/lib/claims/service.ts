import 'server-only';
import mongoose, { type Types } from 'mongoose';
import connectDB from '@/lib/db';
import type { SessionPayload } from '@/lib/auth';
import { dataScopeFor, zoneKey } from '@/lib/data-scope';
import { getLocationIndex, locKey } from '@/lib/locations';
import User from '@/models/User';
import Upload from '@/models/Upload';
import EmployeeRecord from '@/models/EmployeeRecord';
import SalesInvoiceLine from '@/models/SalesInvoiceLine';
import PartMasterItem from '@/models/PartMasterItem';
import Claim, { type IClaim } from '@/models/Claim';
import ClaimLedger from '@/models/ClaimLedger';
import AuditLog from '@/models/AuditLog';
import {
  availableQuantity,
  discountOk,
  incentiveFor,
  isIsoDate,
  lastClaimDay,
  paymentDateProblem,
  quantityProblem,
  todayIST,
} from './rules';
import {
  CLAIM_PENDING_WITH,
  CLAIM_STATUS_LABELS,
  RELEASING_STATUSES,
  type ClaimEmployee,
  type ClaimView,
  type ClaimsResponse,
  type OpenLine,
  type OpenLinesResponse,
  type SubmitClaimBody,
} from './types';

// Everything a claim depends on is decided here, on the server, from the stored data: who the
// salesperson is, their zone, the invoice line, the Part Number Master amount, what is already
// claimed. Nothing the browser sends is trusted except the choices it is meant to make (which line,
// how many units, the declared receipt date, the declarations), and those are all re-checked.

/** A rule broke: the message is shown to the salesperson as is. */
export class ClaimError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

// ---- Who is claiming ------------------------------------------------------------------------------

interface Salesperson extends ClaimEmployee {
  userId: Types.ObjectId;
  email: string;
  zones: Set<string>;
}

/** The logged-in salesperson's Employee Master record and zone (the same zone rule as the dashboard). */
async function resolveSalesperson(session: SessionPayload): Promise<{ person: Salesperson | null; blocked: string | null }> {
  await connectDB();
  const scope = await dataScopeFor(session);
  if (scope.restriction?.reason) return { person: null, blocked: scope.restriction.reason };
  const user = await User.findById(session.id, { name: 1, email: 1, employeeCode: 1 }).lean();
  const master = await Upload.findOne({ category: 'employeeMaster', status: 'ready' }, { _id: 1 }).sort({ createdAt: -1 }).lean();
  if (!user || !master) return { person: null, blocked: 'Your login is not linked to the Employee Master yet. Please contact the admin.' };
  const code = user.employeeCode?.trim().toUpperCase();
  const employee =
    (code && (await EmployeeRecord.findOne({ uploadId: master._id, codeKey: code }).lean())) ||
    (await EmployeeRecord.findOne({ uploadId: master._id, email: user.email.toLowerCase() }).lean());
  if (!employee || !scope.zones || scope.zones.size === 0) {
    return { person: null, blocked: 'You are not in the current Employee Master, so you can’t claim yet. Please contact the admin.' };
  }
  return {
    person: {
      userId: user._id,
      email: user.email,
      code: employee.employeeCode,
      name: employee.name || user.name || user.email,
      zone: employee.zone,
      region: employee.region,
      zones: scope.zones,
    },
    blocked: null,
  };
}

// ---- Part Number Master ---------------------------------------------------------------------------

interface MasterItem {
  amount: number;
  eligible: boolean;
  listPrice: number | null;
}

/** The Part Number Master in use (latest ready version, as on the dashboard), by part key. */
async function currentPartMaster() {
  const upload = await Upload.findOne({ category: 'partMaster', status: 'ready' }, { _id: 1, version: 1 }).sort({ effectiveFrom: -1, version: -1 }).lean();
  if (!upload) return null;
  const items = await PartMasterItem.find({ uploadId: upload._id }, { partKey: 1, secondSalaryAmount: 1, eligible: 1, listPrice: 1 }).lean();
  const byKey = new Map<string, MasterItem>(items.map((i) => [i.partKey, { amount: i.secondSalaryAmount, eligible: i.eligible, listPrice: i.listPrice }]));
  return { id: upload._id, version: upload.version ?? null, byKey };
}

// ---- Invoice lines --------------------------------------------------------------------------------

type LineDoc = {
  _id: Types.ObjectId;
  uploadId: Types.ObjectId;
  month: string;
  rowNumber: number;
  customerInvoice: string | null;
  invoiceDate: string | null;
  partNumber: string | null;
  partKey: string | null;
  productDescription: string | null;
  sacCode: string | null;
  account: string | null;
  zone: string | null;
  subRegion: string | null;
  quantity: number | null;
  gross: number | null;
  tax: number | null;
  netValue: number | null;
};

const LINE_FIELDS = {
  uploadId: 1, month: 1, rowNumber: 1, customerInvoice: 1, invoiceDate: 1, partNumber: 1, partKey: 1, productDescription: 1,
  sacCode: 1, account: 1, zone: 1, subRegion: 1, quantity: 1, gross: 1, tax: 1, netValue: 1,
} as const;

/**
 * A line's id that survives re-uploading the same month: month + invoice + part + which occurrence of
 * that invoice/part pair it is (an invoice can list the same part on several rows).
 */
function lineKeysFor(lines: LineDoc[]): Map<string, string> {
  const seen = new Map<string, number>();
  const out = new Map<string, string>();
  for (const l of [...lines].sort((a, b) => a.rowNumber - b.rowNumber)) {
    const base = `${l.month}|${(l.customerInvoice ?? '').trim().toUpperCase()}|${l.partKey ?? ''}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.set(String(l._id), `${base}|${n}`);
  }
  return out;
}

async function regionOf() {
  const index = await getLocationIndex();
  const bySub = new Map<string, string>();
  for (const r of index.rows) if (!bySub.has(r.subRegionKey)) bySub.set(r.subRegionKey, r.region);
  return (subRegion: string | null) => (subRegion ? bySub.get(locKey(subRegion)) ?? null : null);
}

/** Why a line can't be claimed at all (before quantities), or null. Never mentions SAP payment data. */
function lineProblem(line: LineDoc, item: MasterItem | undefined, today: string): string | null {
  if (!line.customerInvoice) return 'This line has no Customer Invoice number.';
  if (!line.partKey || !item) return 'This part number is not in the Part Number Master, so it is not covered by the scheme.';
  if (!item.eligible || item.amount <= 0) return 'This part number is not eligible for the 2nd Salary incentive.';
  if (!line.quantity || line.quantity <= 0) return 'This line has no quantity to claim.';
  if (!line.invoiceDate || !isIsoDate(line.invoiceDate)) return 'This line has no valid Invoice Date.';
  if (discountOk(line.gross, line.quantity, item.listPrice) === false) return 'The discount on this line is above the permitted 9%, so it is not eligible.';
  if (today > lastClaimDay(line.invoiceDate)) return 'The claim period for this invoice has ended.';
  return null;
}

// ---- Open to Claim --------------------------------------------------------------------------------

export async function listOpenLines(session: SessionPayload): Promise<OpenLinesResponse> {
  const empty = { lines: [], summary: { lines: 0, units: 0, incentive: 0 } };
  const { person, blocked } = await resolveSalesperson(session);
  if (!person) return { employee: null, blocked, ...empty };
  const employee: ClaimEmployee = { code: person.code, name: person.name, zone: person.zone, region: person.region };

  const master = await currentPartMaster();
  if (!master) return { employee, blocked: 'The Part Number Master hasn’t been uploaded yet, so nothing can be claimed.', ...empty };

  const uploads = await Upload.find({ category: 'salesRegister', status: 'ready' }, { _id: 1 }).lean();
  const lines = (await SalesInvoiceLine.find({ uploadId: { $in: uploads.map((u) => u._id) } }, LINE_FIELDS).lean()) as LineDoc[];
  const keys = new Map<string, string>();
  for (const u of uploads) for (const [id, key] of lineKeysFor(lines.filter((l) => l.uploadId.equals(u._id)))) keys.set(id, key);

  const today = todayIST();
  const candidates = lines.filter((l) => person.zones.has(zoneKey(l.zone)) && !lineProblem(l, master.byKey.get(l.partKey ?? ''), today));
  const ledgers = await ClaimLedger.find({ lineKey: { $in: candidates.map((l) => keys.get(String(l._id))!) } }).lean();
  const byKey = new Map(ledgers.map((x) => [x.lineKey, x]));
  const region = await regionOf();

  const open: OpenLine[] = [];
  for (const l of candidates) {
    const ledger = byKey.get(keys.get(String(l._id))!);
    const claimed = ledger?.claimedQuantity ?? 0;
    const available = availableQuantity(l.quantity, claimed);
    if (available <= 0) continue;
    const item = master.byKey.get(l.partKey!)!;
    open.push({
      lineId: String(l._id),
      customerInvoice: l.customerInvoice!,
      invoiceDate: l.invoiceDate,
      partNumber: l.partNumber ?? l.partKey!,
      productDescription: l.productDescription,
      sacCode: l.sacCode,
      account: l.account,
      zone: l.zone,
      subRegion: l.subRegion,
      region: region(l.subRegion),
      invoiceQuantity: Math.floor(l.quantity!),
      gross: l.gross,
      tax: l.tax,
      netValue: l.netValue,
      incentivePerUnit: item.amount,
      claimedQuantity: claimed,
      availableQuantity: available,
      paymentReceiptDate: claimed > 0 ? ledger?.paymentReceiptDate ?? null : null,
      lastClaimDay: lastClaimDay(l.invoiceDate!),
    });
  }
  open.sort((a, b) => (b.invoiceDate ?? '').localeCompare(a.invoiceDate ?? '') || a.customerInvoice.localeCompare(b.customerInvoice));
  return {
    employee,
    blocked: null,
    lines: open,
    summary: {
      lines: open.length,
      units: open.reduce((s, l) => s + l.availableQuantity, 0),
      incentive: Math.round(open.reduce((s, l) => s + l.availableQuantity * l.incentivePerUnit, 0) * 100) / 100,
    },
  };
}

// ---- Claimed --------------------------------------------------------------------------------------

/** Claims on the salesperson's zone's invoices (by anyone), plus any claim they made themselves. */
export async function listClaims(session: SessionPayload): Promise<ClaimsResponse> {
  const { person } = await resolveSalesperson(session);
  await connectDB();
  const me = new mongoose.Types.ObjectId(session.id);
  // Zone names are compared like the dashboard does: ignoring case and extra spaces.
  const zonePatterns = person ? [...person.zones].map(zonePattern) : [];
  const docs = await Claim.find({ $or: [{ 'claimant.userId': me }, ...(zonePatterns.length ? [{ zone: { $in: zonePatterns } }] : [])] })
    .sort({ submittedAt: -1 })
    .limit(2000)
    .lean();
  const visible = docs.filter((c) => c.claimant.userId.equals(me) || (person && person.zones.has(zoneKey(c.zone))));
  const claims: ClaimView[] = visible.map((c) => toView(c, me));
  const mine = claims.filter((c) => !c.byOther);
  const active = claims.filter((c) => !RELEASING_STATUSES.includes(c.status));
  return {
    claims,
    summary: {
      claims: claims.length,
      units: active.reduce((s, c) => s + c.quantity, 0),
      incentive: Math.round(active.reduce((s, c) => s + c.totalIncentive, 0) * 100) / 100,
      mine: mine.length,
      myIncentive: Math.round(mine.filter((c) => !RELEASING_STATUSES.includes(c.status)).reduce((s, c) => s + c.totalIncentive, 0) * 100) / 100,
    },
  };
}

/** "W2-NG" → /^\s*W2-NG\s*$/i, with inner spaces matching any run of spaces. */
function zonePattern(zone: string) {
  const escaped = zone.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
  return new RegExp(`^\\s*${escaped}\\s*$`, 'i');
}

function toView(c: IClaim & { _id: Types.ObjectId }, me: Types.ObjectId): ClaimView {
  return {
    id: String(c._id),
    customerInvoice: c.customerInvoice,
    invoiceDate: c.invoiceDate,
    partNumber: c.partNumber,
    productDescription: c.productDescription,
    account: c.account,
    zone: c.zone,
    quantity: c.quantity,
    incentivePerUnit: c.incentivePerUnit,
    totalIncentive: c.totalIncentive,
    paymentReceiptDate: c.paymentReceiptDate,
    submittedAt: c.submittedAt.toISOString(),
    status: c.status,
    statusLabel: CLAIM_STATUS_LABELS[c.status],
    pendingWith: CLAIM_PENDING_WITH[c.status],
    claimant: { name: c.claimant.name, employeeCode: c.claimant.employeeCode },
    byOther: !c.claimant.userId.equals(me),
  };
}

// ---- Submit ---------------------------------------------------------------------------------------

export async function submitClaim(session: SessionPayload, body: Partial<SubmitClaimBody>): Promise<ClaimView> {
  await connectDB();
  const me = new mongoose.Types.ObjectId(session.id);

  // Same request sent twice (double click, retry after a dropped response): return the saved claim.
  const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
  if (!/^[A-Za-z0-9-]{8,64}$/.test(requestId)) throw new ClaimError('This request is missing its id. Reload the page and try again.');
  const earlier = await Claim.findOne({ requestId }).lean();
  if (earlier) {
    if (!earlier.claimant.userId.equals(me)) throw new ClaimError('This request id was already used.', 409);
    return toView(earlier, me);
  }

  // 1–2. Identity and Employee Code come from the login and the Employee Master, not the form.
  const { person, blocked } = await resolveSalesperson(session);
  if (!person) throw new ClaimError(blocked ?? 'You can’t submit claims.', 403);
  if (String(body.employeeCode ?? '').trim().toUpperCase() !== person.code.trim().toUpperCase()) {
    throw new ClaimError('The Employee Code doesn’t match your employee profile. Claims can only be made under your own code.', 403);
  }

  // 10. Both declarations.
  if (body.declarations?.notClaimedEarlier !== true || body.declarations?.informationTrue !== true) {
    throw new ClaimError('Both declarations must be accepted before submitting.');
  }

  // 3. The invoice line, from the month's current (ready) Sales Register only.
  if (!body.lineId || !mongoose.isValidObjectId(body.lineId)) throw new ClaimError('Invoice line not found.', 404);
  const line = (await SalesInvoiceLine.findById(body.lineId, LINE_FIELDS).lean()) as LineDoc | null;
  if (!line) throw new ClaimError('Invoice line not found.', 404);
  const upload = await Upload.findOne({ _id: line.uploadId, category: 'salesRegister', status: 'ready' }, { _id: 1 }).lean();
  if (!upload) throw new ClaimError('This Sales Register has been replaced. Reload Open to Claim and try again.', 409);

  // 4. Region rule: only invoices of the salesperson's own zone.
  if (!person.zones.has(zoneKey(line.zone))) {
    throw new ClaimError(`This invoice belongs to zone ${line.zone ?? '(none)'}. You can only claim invoices of your own zone (${person.zone ?? '—'}).`, 403);
  }

  // Eligibility from the Part Number Master and the invoice itself.
  const master = await currentPartMaster();
  if (!master) throw new ClaimError('The Part Number Master hasn’t been uploaded yet.', 409);
  const item = master.byKey.get(line.partKey ?? '');
  const today = todayIST();
  const problem = lineProblem(line, item, today);
  if (problem) throw new ClaimError(problem);

  const siblings = (await SalesInvoiceLine.find(
    { uploadId: line.uploadId, customerInvoice: line.customerInvoice, partKey: line.partKey },
    LINE_FIELDS
  ).lean()) as LineDoc[];
  const lineKey = lineKeysFor(siblings).get(String(line._id))!;
  const invoiceQuantity = Math.floor(line.quantity!);

  // 6–8. Declared receipt date: not in the future, within 120 days, claimed by the 7th of next month.
  // After a first claim on the line, its date is fixed for every later claim.
  const ledger = await ClaimLedger.findOne({ lineKey }).lean();
  const fixedDate = ledger && ledger.claimedQuantity > 0 ? ledger.paymentReceiptDate : null;
  const paymentReceiptDate = String(body.paymentReceiptDate ?? '');
  if (fixedDate && paymentReceiptDate !== fixedDate) {
    throw new ClaimError(`This invoice line already has a Full Payment Receipt Date (${fixedDate}) from an earlier claim. Use the same date.`);
  }
  const dateProblem = paymentDateProblem(paymentReceiptDate, line.invoiceDate, today);
  if (dateProblem) throw new ClaimError(dateProblem);

  // 5 & 9. Quantity against what is left (checked again atomically below).
  const quantity = body.quantity;
  const qtyProblem = quantityProblem(quantity, availableQuantity(invoiceQuantity, ledger?.claimedQuantity ?? 0));
  if (qtyProblem) throw new ClaimError(qtyProblem, 409);
  const units = quantity as number;

  const region = (await regionOf())(line.subRegion);
  const perUnit = item!.amount;
  const now = new Date();
  const actor = { type: 'user' as const, id: session.id, email: session.email, role: session.role };

  // Make sure the line has a ledger row (created once; a race here just means someone else made it).
  await ClaimLedger.updateOne({ lineKey }, { $setOnInsert: { lineKey, invoiceQuantity, claimedQuantity: 0, paymentReceiptDate: null } }, { upsert: true }).catch(
    (err: { code?: number }) => {
      if (err.code !== 11000) throw err;
    }
  );

  const dbSession = await mongoose.startSession();
  // Filled inside the transaction callback (a holder object keeps TypeScript's narrowing honest).
  const out: { claim?: IClaim & { _id: Types.ObjectId } } = {};
  try {
    await dbSession.withTransaction(async () => {
      // Raise the claimed total only if it stays within the invoice quantity and the date agrees.
      const reserved = await ClaimLedger.findOneAndUpdate(
        {
          lineKey,
          claimedQuantity: { $lte: invoiceQuantity - units },
          $or: [{ claimedQuantity: 0 }, { paymentReceiptDate }],
        },
        { $inc: { claimedQuantity: units }, $set: { paymentReceiptDate, invoiceQuantity } },
        { new: true, session: dbSession }
      );
      if (!reserved) {
        const now2 = await ClaimLedger.findOne({ lineKey }, null, { session: dbSession }).lean();
        const left = availableQuantity(invoiceQuantity, now2?.claimedQuantity ?? 0);
        throw new ClaimError(
          now2?.claimedQuantity && now2.paymentReceiptDate !== paymentReceiptDate && left >= units
            ? `Someone just claimed on this line with Full Payment Receipt Date ${now2.paymentReceiptDate}. Use the same date.`
            : left === 0
              ? 'Someone has just claimed the remaining quantity on this line.'
              : `Only ${left} unit${left === 1 ? '' : 's'} can still be claimed on this line.`,
          409
        );
      }

      const doc = await new Claim({
            lineKey,
            lineId: line._id,
            salesUploadId: line.uploadId,
            month: line.month,
            customerInvoice: line.customerInvoice,
            invoiceDate: line.invoiceDate,
            partNumber: line.partNumber ?? line.partKey,
            partKey: line.partKey,
            productDescription: line.productDescription,
            sacCode: line.sacCode,
            account: line.account,
            zone: line.zone,
            subRegion: line.subRegion,
            region,
            invoiceQuantity,
            gross: line.gross,
            tax: line.tax,
            netValue: line.netValue,
            claimant: { userId: person.userId, email: person.email, name: person.name, employeeCode: person.code, zone: person.zone, region: person.region },
            quantity: units,
            incentivePerUnit: perUnit,
            totalIncentive: incentiveFor(perUnit, units),
            partMasterUploadId: master.id,
            partMasterVersion: master.version,
            discountCheck: discountOk(line.gross, line.quantity, item!.listPrice) ? 'passed' : 'notChecked',
            paymentReceiptDate,
            declarations: { notClaimedEarlier: true, informationTrue: true, acceptedAt: now },
            status: 'pendingAccounts',
            statusHistory: [{ status: 'pendingAccounts', at: now, by: actor, note: 'Claim submitted' }],
            requestId,
            submittedAt: now,
      }).save({ session: dbSession });
      out.claim = doc.toObject() as IClaim & { _id: Types.ObjectId };

      await AuditLog.create(
        [
          {
            at: now,
            actor,
            action: 'claim.submitted',
            entityType: 'claim',
            entityId: String(doc._id),
            reference: `${line.customerInvoice} · ${line.partNumber ?? line.partKey}`,
            after: {
              lineKey,
              employeeCode: person.code,
              quantity: units,
              incentivePerUnit: perUnit,
              totalIncentive: incentiveFor(perUnit, units),
              paymentReceiptDate,
              status: 'pendingAccounts',
              claimedOnLine: reserved.claimedQuantity,
              invoiceQuantity,
            },
          },
        ],
        { session: dbSession }
      );
    });
  } catch (err) {
    // The same requestId raced itself (two tabs): return the claim that won.
    if ((err as { code?: number }).code === 11000) {
      const winner = await Claim.findOne({ requestId }).lean();
      if (winner && winner.claimant.userId.equals(me)) return toView(winner, me);
    }
    throw err;
  } finally {
    await dbSession.endSession();
  }
  if (!out.claim) throw new ClaimError('The claim could not be saved. Please try again.', 500);
  return toView(out.claim, me);
}
