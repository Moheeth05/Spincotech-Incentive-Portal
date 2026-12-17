// Integration tests for claim submission, against a throwaway MongoDB database that is dropped afterwards.
// Run: node --import ./tests/support/register.mjs --test tests/claims-service.test.mjs
// Needs MONGO_URI in .env.local; a separate database "spinco-claims-test-<time>" on the same cluster is used.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const envUri = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  .split(/\r?\n/)
  .find((l) => l.startsWith('MONGO_URI='))
  ?.slice('MONGO_URI='.length)
  .replace(/^"|"$/g, '');
if (!envUri) throw new Error('MONGO_URI missing in .env.local');
const testDb = `spinco-claims-test-${Date.now()}`;
process.env.MONGO_URI = envUri.replace(/\/([^/?]*)(\?|$)/, `/${testDb}$2`);

const mongoose = (await import('mongoose')).default;
const connectDB = (await import('@/lib/db')).default;
const { listOpenLines, listClaims, submitClaim, ClaimError } = await import('@/lib/claims/service');
const { todayIST, addDays } = await import('@/lib/claims/rules');
const Upload = (await import('@/models/Upload')).default;
const EmployeeRecord = (await import('@/models/EmployeeRecord')).default;
const User = (await import('@/models/User')).default;
const PartMasterItem = (await import('@/models/PartMasterItem')).default;
const SalesInvoiceLine = (await import('@/models/SalesInvoiceLine')).default;
const Claim = (await import('@/models/Claim')).default;
const ClaimLedger = (await import('@/models/ClaimLedger')).default;
const AuditLog = (await import('@/models/AuditLog')).default;

const today = todayIST();
const invoiceDate = addDays(today, -30);
const paidOn = addDays(today, -2);
const ids = {};
const session = (key) => ({ id: String(ids[key]), email: `${key}@test.local`, role: 'sales' });
let seq = 0;
const body = (lineKey, extra = {}) => ({
  lineId: String(ids[lineKey]),
  employeeCode: 'E1',
  quantity: 1,
  paymentReceiptDate: paidOn,
  declarations: { notClaimedEarlier: true, informationTrue: true },
  requestId: `test-req-${Date.now()}-${++seq}`,
  ...extra,
});
const rejects = async (promise, status, pattern) => {
  await assert.rejects(promise, (err) => {
    assert.ok(err instanceof ClaimError, `expected ClaimError, got ${err}`);
    if (status) assert.equal(err.status, status);
    if (pattern) assert.match(err.message, pattern);
    return true;
  });
};

before(async () => {
  await connectDB();
  assert.equal(mongoose.connection.db.databaseName, testDb, 'must run on the throwaway database');
  const by = { id: 'x', email: 'test@local', role: 'superAdmin' };
  const base = { size: 1, sha256: 'x', storageKey: 'x', uploadedBy: by, status: 'ready' };
  const em = await Upload.create({ ...base, category: 'employeeMaster', fileName: 'emp.xlsx', version: 1, effectiveFrom: '2026-01-01' });
  const pm = await Upload.create({ ...base, category: 'partMaster', fileName: 'parts.xlsx', version: 1, effectiveFrom: '2026-01-01' });
  const sr = await Upload.create({ ...base, category: 'salesRegister', fileName: 'sales.xlsx', period: invoiceDate.slice(0, 7) });

  const emp = (code, name, zone) => ({ uploadId: em._id, rowNumber: 1, employeeCode: code, codeKey: code, name, zone, region: zone === 'S1' ? 'S1-TN' : 'N1-DEL', email: `${code.toLowerCase()}@test.local` });
  await EmployeeRecord.insertMany([emp('E1', 'Asha', 'S1'), emp('E2', 'Bala', 'S1'), emp('E3', 'Chandra', 'N')]);
  for (const [key, code] of [['a', 'E1'], ['b', 'E2'], ['c', 'E3']]) {
    const u = await User.create({ name: code, email: `${key}@test.local`, passwordHash: 'x', role: 'sales', isVerified: true, employeeCode: code });
    ids[key] = u._id;
  }

  const part = (p, amount, eligible) => ({ uploadId: pm._id, version: 1, effectiveFrom: '2026-01-01', rowNumber: 1, partNumber: p, partKey: p, description: p, secondSalaryAmount: amount, listPrice: null, eligible, extra: {} });
  await PartMasterItem.insertMany([part('P1', 1500, true), part('P2', 0, false)]);

  const line = (row, inv, p, qty, zone) => ({
    uploadId: sr._id, month: invoiceDate.slice(0, 7), rowNumber: row, customerInvoice: inv, invoiceDate, partNumber: p, partKey: p,
    productDescription: `${p} item`, sacCode: 'SAC1', account: 'Customer Ltd', zone, subRegion: zone === 'S1' ? 'S1-CHE' : 'N1-DEL', quantity: qty,
    gross: 1000 * qty, tax: 180 * qty, netValue: 1180 * qty, warnings: [],
  });
  const [l1, l2, l3] = await SalesInvoiceLine.insertMany([line(2, 'INV1', 'P1', 5, 'S1'), line(3, 'INV2', 'P1', 3, 'N'), line(4, 'INV3', 'P2', 4, 'S1')]);
  Object.assign(ids, { l1: l1._id, l2: l2._id, l3: l3._id });
  // Indexes (unique requestId / lineKey) must exist before the race test.
  await Promise.all([Claim.init(), ClaimLedger.init()]);
});

after(async () => {
  if (mongoose.connection.db?.databaseName === testDb) await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
});

test('Open to Claim lists only eligible lines of the salesperson’s zone, with the Part Master amount', async () => {
  const res = await listOpenLines(session('a'));
  assert.equal(res.blocked, null);
  assert.equal(res.employee.code, 'E1');
  assert.deepEqual(res.lines.map((l) => l.customerInvoice), ['INV1']); // INV2 is zone N, INV3's part is ineligible
  const l = res.lines[0];
  assert.equal(l.incentivePerUnit, 1500);
  assert.equal(l.invoiceQuantity, 5);
  assert.equal(l.availableQuantity, 5);
  assert.equal(l.region, 'S1-TN'); // from the location master via sub-region S1-CHE
});

test('Employee Code must be the salesperson’s own', async () => {
  await rejects(submitClaim(session('a'), body('l1', { employeeCode: 'E2' })), 403, /Employee Code/);
});

test('future payment date is rejected', async () => {
  await rejects(submitClaim(session('a'), body('l1', { paymentReceiptDate: addDays(today, 1) })), 400, /future/);
});

test('payment after day 120 is rejected', async () => {
  const old = await SalesInvoiceLine.findById(ids.l1).lean();
  await SalesInvoiceLine.updateOne({ _id: ids.l1 }, { invoiceDate: addDays(paidOn, -121) });
  await rejects(submitClaim(session('a'), body('l1')), 400, /120 days/);
  await SalesInvoiceLine.updateOne({ _id: ids.l1 }, { invoiceDate: old.invoiceDate });
});

test('both declarations are mandatory', async () => {
  await rejects(submitClaim(session('a'), body('l1', { declarations: { notClaimedEarlier: true, informationTrue: false } })), 400, /declarations/);
});

test('quantity above availability, zero or fractional is rejected', async () => {
  await rejects(submitClaim(session('a'), body('l1', { quantity: 6 })), 409, /Only 5 units/);
  await rejects(submitClaim(session('a'), body('l1', { quantity: 0 })), 409, /at least 1/);
  await rejects(submitClaim(session('a'), body('l1', { quantity: 1.5 })), 409, /whole number/);
});

test('another zone’s invoice cannot be claimed', async () => {
  await rejects(submitClaim(session('a'), body('l2')), 403, /zone N/);
  await rejects(submitClaim(session('c'), body('l1', { employeeCode: 'E3' })), 403, /zone S1/);
});

test('ineligible part cannot be claimed', async () => {
  await rejects(submitClaim(session('a'), body('l3')), 400, /not eligible/);
});

let firstClaim;
test('a valid claim is saved with incentive, status, history and an audit entry', async () => {
  const req = body('l1', { quantity: 3 });
  firstClaim = await submitClaim(session('a'), req);
  assert.equal(firstClaim.quantity, 3);
  assert.equal(firstClaim.incentivePerUnit, 1500);
  assert.equal(firstClaim.totalIncentive, 4500);
  assert.equal(firstClaim.status, 'pendingAccounts');
  assert.equal(firstClaim.pendingWith, 'Accounts');
  const doc = await Claim.findById(firstClaim.id).lean();
  assert.equal(doc.claimant.employeeCode, 'E1');
  assert.equal(doc.paymentReceiptDate, paidOn);
  assert.equal(doc.declarations.notClaimedEarlier && doc.declarations.informationTrue, true);
  assert.equal(doc.statusHistory.length, 1);
  assert.equal((await ClaimLedger.findOne({ lineKey: doc.lineKey }).lean()).claimedQuantity, 3);
  assert.equal(await AuditLog.countDocuments({ action: 'claim.submitted', entityId: firstClaim.id }), 1);

  // Same request again (double click): same claim back, nothing new saved.
  const again = await submitClaim(session('a'), req);
  assert.equal(again.id, firstClaim.id);
  assert.equal(await Claim.countDocuments(), 1);
});

test('Open to Claim shows the remaining 2 units and the fixed payment date', async () => {
  const l = (await listOpenLines(session('b'))).lines.find((x) => x.customerInvoice === 'INV1');
  assert.equal(l.claimedQuantity, 3);
  assert.equal(l.availableQuantity, 2);
  assert.equal(l.paymentReceiptDate, paidOn);
});

test('a later claim must use the first claim’s payment date', async () => {
  await rejects(submitClaim(session('b'), body('l1', { employeeCode: 'E2', paymentReceiptDate: addDays(paidOn, -1) })), 400, /same date/);
});

test('simultaneous claims cannot exceed the invoice quantity', async () => {
  const results = await Promise.allSettled([
    submitClaim(session('a'), body('l1', { quantity: 2 })),
    submitClaim(session('b'), body('l1', { employeeCode: 'E2', quantity: 2 })),
    submitClaim(session('b'), body('l1', { employeeCode: 'E2', quantity: 1 })),
  ]);
  const ok = results.filter((r) => r.status === 'fulfilled').map((r) => r.value.quantity);
  const total = ok.reduce((s, q) => s + q, 0);
  assert.ok(total <= 2, `claimed ${total} of the 2 remaining units`);
  for (const r of results) if (r.status === 'rejected') assert.ok(r.reason instanceof ClaimError, String(r.reason));
  const claims = await Claim.find({ customerInvoice: 'INV1' }).lean();
  const ledger = await ClaimLedger.findOne({ lineKey: claims[0].lineKey }).lean();
  assert.equal(ledger.claimedQuantity, claims.reduce((s, c) => s + c.quantity, 0));
  assert.ok(ledger.claimedQuantity <= 5);
});

test('a fully claimed line leaves Open to Claim', async () => {
  const claimedSoFar = (await Claim.find({ customerInvoice: 'INV1' }).lean()).reduce((s, c) => s + c.quantity, 0);
  if (claimedSoFar < 5) await submitClaim(session('a'), body('l1', { quantity: 5 - claimedSoFar }));
  const res = await listOpenLines(session('a'));
  assert.equal(res.lines.find((x) => x.customerInvoice === 'INV1'), undefined);
  await rejects(submitClaim(session('a'), body('l1')), 409);
});

test('Claimed tab shows zone claims, flags other claimants, and totals', async () => {
  const res = await listClaims(session('b'));
  assert.ok(res.claims.length >= 2);
  const byA = res.claims.find((c) => c.claimant.employeeCode === 'E1');
  assert.equal(byA.byOther, true);
  assert.equal(byA.statusLabel, 'Submitted – Accounts verification');
  assert.equal(res.summary.units, 5);
  assert.equal(res.summary.incentive, 7500);
  // Zone N salesperson sees none of these.
  assert.equal((await listClaims(session('c'))).claims.length, 0);
});

test('claims cannot be deleted', async () => {
  await assert.rejects(Claim.deleteOne({ _id: firstClaim.id }), /cannot be deleted/);
});
