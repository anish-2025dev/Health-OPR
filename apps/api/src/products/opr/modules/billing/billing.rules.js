/**
 * Patient billing rules, pure so they are unit-tested without a database.
 *
 * Money is integer paise (BigInt) here and rupee decimal strings at the edges (`core/money.js`);
 * JS floats are never used. No tax rate lives in this file: a line's rate comes from an approved,
 * effective-dated `tax_rules` row and is passed in.
 *
 * Rounding: each line's taxable amount (quantity × unit price) and its tax are rounded to the paisa,
 * half away from zero; bill totals are the sums of the rounded line amounts, so the printed lines
 * always add up to the printed total.
 */
import { toPaise } from '../../../../core/money.js';

export const BILL_CATEGORIES = Object.freeze([
  'consultation',
  'diagnostic',
  'bed',
  'procedure',
  'pharmacy',
  'other',
]);
export const BILL_STATUSES = Object.freeze([
  'draft',
  'finalized',
  'partially_paid',
  'paid',
  'cancelled',
]);
export const PAYABLE_STATUSES = Object.freeze(['finalized', 'partially_paid']);
export const PAYMENT_METHODS = Object.freeze([
  'cash',
  'card',
  'upi',
  'bank_transfer',
  'insurance_tpa',
  'other',
]);
/** Methods allowed on manual payment receipts; `insurance_tpa` is reserved for linked claim settlement. */
export const MANUAL_PAYMENT_METHODS = Object.freeze(
  PAYMENT_METHODS.filter((m) => m !== 'insurance_tpa'),
);
export const DEPOSIT_ENTRY_TYPES = Object.freeze(['deposit', 'apply', 'refund']);
export const TAX_RULE_STATUSES = Object.freeze(['draft', 'approved', 'retired']);

/** a / b rounded to the nearest integer, halves away from zero (BigInt, b > 0). */
export function roundDiv(a, b) {
  const negative = a < 0n;
  const abs = negative ? -a : a;
  const q = (abs * 2n + b) / (2n * b);
  return negative ? -q : q;
}

/** "1.5" -> 150n (hundredths). Quantities have at most two decimals. */
export const toHundredths = (value) => toPaise(value);

/**
 * Amounts of one line in paise: taxable = quantity × unit price, tax = taxable × rate / 100.
 * `ratePercent` is the rule's numeric(5,2) as a string ("12.00").
 */
export function lineAmounts({ quantity, unitPrice, ratePercent }) {
  const qty = toHundredths(quantity);
  if (qty <= 0n) throw new RangeError('Quantity must be more than zero');
  const rateBasisPoints = toPaise(ratePercent); // "12.00" -> 1200 (hundredths of a percent)
  if (rateBasisPoints < 0n || rateBasisPoints > 10000n) throw new RangeError('Invalid tax rate');
  const taxablePaise = roundDiv(toPaise(unitPrice) * qty, 100n);
  const taxPaise = roundDiv(taxablePaise * rateBasisPoints, 10000n);
  return { taxablePaise, taxPaise, totalPaise: taxablePaise + taxPaise };
}

/** Bill totals (paise) from its stored lines (rupee strings). */
export function billTotals(lines) {
  let subtotal = 0n;
  let tax = 0n;
  for (const l of lines) {
    subtotal += toPaise(l.taxable_amount);
    tax += toPaise(l.tax_amount);
  }
  return { subtotalPaise: subtotal, taxPaise: tax, totalPaise: subtotal + tax };
}

/** Status after payments: paid in full, partly, or not yet. */
export function statusAfterPayment(totalPaise, paidPaise) {
  if (paidPaise >= totalPaise) return 'paid';
  if (paidPaise > 0n) return 'partially_paid';
  return 'finalized';
}

/** Why the bill cannot be finalized, or null. */
export function finalizeRefusal(bill, lineCount, totalPaise) {
  if (bill.status !== 'draft') return 'BILL_NOT_DRAFT';
  if (lineCount === 0) return 'BILL_EMPTY';
  if (totalPaise < 0n) return 'BILL_TOTAL_NEGATIVE';
  return null;
}

/** Why the bill cannot be cancelled, or null. Refunds are not built: a paid bill stays. */
export function cancelRefusal(bill) {
  if (bill.status === 'cancelled') return 'BILL_CANCELLED';
  if (toPaise(bill.paid_amount) > 0n) return 'BILL_HAS_PAYMENTS';
  return null;
}

/** Why this payment cannot be taken, or null. */
export function paymentRefusal(bill, amountPaise) {
  if (!PAYABLE_STATUSES.includes(bill.status)) return 'BILL_NOT_PAYABLE';
  if (amountPaise <= 0n) return 'INVALID_AMOUNT';
  if (toPaise(bill.paid_amount) + amountPaise > toPaise(bill.total_amount)) return 'OVERPAYMENT';
  return null;
}

/** Balance still due (paise). */
export const balancePaise = (bill) => toPaise(bill.total_amount) - toPaise(bill.paid_amount);

/**
 * A retry with the same Idempotency-Key must be the same payment by the same person (as bookings
 * and admissions); anything else reusing the key is refused.
 */
export function samePaymentRequest(existing, expected) {
  return (
    existing.bill_id === expected.billId &&
    toPaise(existing.amount) === expected.amountPaise &&
    existing.method === expected.method &&
    existing.received_by_user_id === expected.userId
  );
}

/** Lines can change only on a draft. */
export const isEditable = (bill) => bill.status === 'draft';

/** Net available deposit balance (paise) from append-only patient_deposits rows. */
export function depositBalancePaise(entries) {
  let bal = 0n;
  for (const e of entries) {
    const amt = toPaise(e.amount);
    if (e.entry_type === 'deposit') bal += amt;
    else bal -= amt;
  }
  return bal;
}

/** Why a deposit cannot be applied to a bill, or null. */
export function depositApplyRefusal({ bill, depositBalancePaise: availablePaise, amountPaise }) {
  if (!PAYABLE_STATUSES.includes(bill.status)) return 'BILL_NOT_PAYABLE';
  if (amountPaise <= 0n) return 'INVALID_AMOUNT';
  if (amountPaise > availablePaise) return 'INSUFFICIENT_DEPOSIT';
  if (amountPaise > balancePaise(bill)) return 'OVERPAYMENT';
  return null;
}

/** Why a refund cannot be recorded against a bill, or null. */
export function refundRefusal({ bill, refundedPaise, amountPaise }) {
  if (bill.status === 'draft' || bill.status === 'cancelled') return 'BILL_NOT_REFUNDABLE';
  if (amountPaise <= 0n) return 'INVALID_AMOUNT';
  const refundable = toPaise(bill.paid_amount) - refundedPaise;
  if (refundable <= 0n) return 'NOTHING_TO_REFUND';
  if (amountPaise > refundable) return 'REFUND_EXCEEDS_PAID';
  return null;
}
