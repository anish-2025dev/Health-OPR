import { z } from 'zod';
import { AppError } from '../../../../core/errors.js';
import { BILL_CATEGORIES, BILL_STATUSES, PAYMENT_METHODS } from './billing.rules.js';

const uuid = z.string().uuid();
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const decimal = (re, message) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .pipe(z.string().regex(re, message));

/** Rupees with at most two decimals; a negative unit price is an adjustment (discount, correction). */
export const MONEY = decimal(/^-?\d{1,10}(\.\d{1,2})?$/, 'Enter an amount in rupees, e.g. 1500.50');
const POSITIVE_MONEY = decimal(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an amount in rupees, e.g. 1500.50');
const QUANTITY = decimal(/^\d{1,7}(\.\d{1,2})?$/, 'Quantity: a number with up to two decimals');

export const listBillsQuery = z.object({
  status: z.enum([...BILL_STATUSES, 'open', 'all']).default('all'),
  branchId: uuid.optional(),
  patientId: uuid.optional(),
  admissionId: uuid.optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const createBillBody = z
  .object({
    patientId: uuid,
    branchId: uuid.optional(),
    admissionId: uuid.nullable().optional(),
    encounterId: uuid.nullable().optional(),
    notes: z.string().trim().min(1).max(500).nullable().optional(),
  })
  .strict();

export const addLineBody = z
  .object({
    category: z.enum(BILL_CATEGORIES),
    description: z.string().trim().min(2).max(200),
    quantity: QUANTITY.default('1'),
    unitPrice: MONEY,
    serviceDate: DATE.optional(),
  })
  .strict();

export const cancelBody = z.object({ reason: z.string().trim().min(3).max(500) }).strict();

export const paymentBody = z
  .object({
    amount: POSITIVE_MONEY,
    method: z.enum(PAYMENT_METHODS),
    reference: z.string().trim().min(1).max(100).nullable().optional(),
  })
  .strict();

export const listTaxRulesQuery = z.object({
  status: z.enum(['draft', 'approved', 'retired', 'all']).default('all'),
});

export const createTaxRuleBody = z
  .object({
    category: z.enum(BILL_CATEGORIES),
    jurisdiction: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .default('IN'),
    ratePercent: decimal(/^\d{1,3}(\.\d{1,2})?$/, 'Rate: a percentage with up to two decimals'),
    effectiveFrom: DATE,
    effectiveTo: DATE.nullable().optional(),
    sourceReference: z.string().trim().min(3).max(500),
  })
  .strict();

export const endTaxRuleBody = z.object({ effectiveTo: DATE }).strict();

const VALID_DATE = DATE.refine((s) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}, 'Enter a valid calendar date');

export const billingSummaryQuery = z.object({
  branchId: uuid.optional(),
  from: VALID_DATE.optional(),
  to: VALID_DATE.optional(),
});

const DEPOSIT_METHODS = PAYMENT_METHODS.filter((m) => m !== 'insurance_tpa');

export const depositBody = z
  .object({
    patientId: uuid,
    branchId: uuid.optional(),
    amount: POSITIVE_MONEY,
    method: z.enum(DEPOSIT_METHODS),
    reference: z.string().trim().min(1).max(100).nullable().optional(),
    note: z.string().trim().min(1).max(300).nullable().optional(),
  })
  .strict();

export const applyDepositBody = z
  .object({
    billId: uuid,
    amount: POSITIVE_MONEY,
    note: z.string().trim().min(1).max(300).nullable().optional(),
  })
  .strict();

export const refundBody = z
  .object({
    amount: POSITIVE_MONEY,
    method: z.enum(PAYMENT_METHODS),
    reason: z.string().trim().min(3).max(500),
    reference: z.string().trim().min(1).max(100).nullable().optional(),
  })
  .strict();

export const depositsQuery = z.object({
  patientId: uuid.optional(),
  branchId: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

/** The Idempotency-Key header, in the same format as bookings and admissions. */
export function idempotencyKey(req, { required = false } = {}) {
  const key = req.get('idempotency-key');
  if (key === undefined) {
    if (!required) return undefined;
    throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Send an Idempotency-Key header');
  }
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(key)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Idempotency-Key must be 8–100 letters, digits, - or _',
    );
  }
  return key;
}
