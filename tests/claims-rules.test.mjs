// Unit tests for the claim rules. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  todayIST, paymentWindowEnd, claimDeadline, lastClaimDay, paymentDateProblem,
  discountOk, availableQuantity, quantityProblem, incentiveFor, isIsoDate,
} from '../src/lib/claims/rules.ts';

test('day 120 qualifies, day 121 does not', () => {
  assert.equal(paymentWindowEnd('2026-10-01'), '2027-01-29');
  assert.equal(paymentDateProblem('2027-01-29', '2026-10-01', '2027-01-30'), null);
  assert.match(paymentDateProblem('2027-01-30', '2026-10-01', '2027-01-30'), /within 120 days/);
});

test('future payment dates are rejected', () => {
  assert.match(paymentDateProblem('2026-12-18', '2026-10-01', '2026-12-17'), /future/);
  assert.equal(paymentDateProblem('2026-12-17', '2026-10-01', '2026-12-17'), null);
});

test('advance payment before the invoice date is accepted', () => {
  assert.equal(paymentDateProblem('2026-09-20', '2026-10-01', '2026-10-05'), null);
});

test('claim deadline is the 7th of the following month, inclusive', () => {
  assert.equal(claimDeadline('2026-11-15'), '2026-12-07');
  assert.equal(claimDeadline('2026-12-31'), '2027-01-07');
  assert.equal(paymentDateProblem('2026-11-15', '2026-10-01', '2026-12-07'), null);
  assert.match(paymentDateProblem('2026-11-15', '2026-10-01', '2026-12-08'), /late-claim/);
  assert.equal(lastClaimDay('2026-10-01'), '2027-02-07');
});

test('invalid or missing dates are rejected', () => {
  assert.equal(isIsoDate('2026-02-30'), false);
  assert.match(paymentDateProblem('', '2026-10-01', '2026-12-17'), /Enter/);
  assert.match(paymentDateProblem('2026-11-01', null, '2026-12-17'), /no valid Invoice Date/);
});

test('today is computed in India time', () => {
  assert.equal(todayIST(new Date('2026-12-16T19:00:00Z')), '2026-12-17'); // 00:30 IST
  assert.equal(todayIST(new Date('2026-12-16T18:00:00Z')), '2026-12-16'); // 23:30 IST
});

test('9% discount limit uses GROSS per unit', () => {
  assert.equal(discountOk(91, 1, 100), true);
  assert.equal(discountOk(90.99, 1, 100), false);
  assert.equal(discountOk(182, 2, 100), true);
  assert.equal(discountOk(100, 1, null), null);
});

test('quantity cannot be zero, negative, fractional or above availability', () => {
  assert.equal(availableQuantity(5, 3), 2);
  assert.equal(availableQuantity(5, 5), 0);
  assert.equal(availableQuantity(null, 0), 0);
  assert.equal(quantityProblem(2, 2), null);
  assert.match(quantityProblem(3, 2), /Only 2 units/);
  assert.match(quantityProblem(0, 2), /at least 1/);
  assert.match(quantityProblem(-1, 2), /at least 1/);
  assert.match(quantityProblem(1.5, 2), /whole number/);
  assert.match(quantityProblem('2', 2), /whole number/);
});

test('incentive = 2nd Salary Amount per unit × quantity', () => {
  assert.equal(incentiveFor(1500, 2), 3000);
  assert.equal(incentiveFor(333.33, 3), 999.99);
});
