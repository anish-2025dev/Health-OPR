import { z } from 'zod';
import { AppError } from '../../../../core/errors.js';
import { ITEM_FORMS, MAX_QTY } from './pharmacy.rules.js';

const uuid = z.string().uuid();
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const decimal = (re, message) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .pipe(z.string().regex(re, message));
/** Rupees with at most two decimals, never negative. */
const PRICE = decimal(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an amount in rupees, e.g. 45.50');
const QTY = z.coerce.number().int('Whole units only').min(1).max(MAX_QTY);
const text = (min, max) => z.string().trim().min(min).max(max);

export const listItemsQuery = z.object({
  branchId: uuid.optional(),
  q: z.string().trim().max(100).optional(),
  status: z.enum(['all', 'low', 'out', 'expiring', 'inactive']).default('all'),
  days: z.coerce.number().int().min(1).max(365).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(300),
});

export const createItemBody = z
  .object({
    branchId: uuid,
    name: text(2, 120),
    genericName: text(2, 160).nullable().optional(),
    form: z.enum(ITEM_FORMS).default('tablet'),
    strength: text(1, 60).nullable().optional(),
    unit: text(1, 30).default('unit'),
    reorderLevel: z.coerce.number().int().min(0).max(MAX_QTY).default(10),
    salePrice: PRICE,
  })
  .strict();

export const updateItemBody = z
  .object({
    name: text(2, 120).optional(),
    genericName: text(2, 160).nullable().optional(),
    form: z.enum(ITEM_FORMS).optional(),
    strength: text(1, 60).nullable().optional(),
    unit: text(1, 30).optional(),
    reorderLevel: z.coerce.number().int().min(0).max(MAX_QTY).optional(),
    salePrice: PRICE.optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to change');

export const receiveBody = z
  .object({
    batchNo: z
      .string()
      .trim()
      .regex(
        /^[A-Za-z0-9][A-Za-z0-9/._-]{0,39}$/,
        'Batch numbers are 1–40 letters, digits, / . _ or -',
      ),
    expiryDate: DATE,
    quantity: QTY,
    purchaseCost: PRICE.nullable().optional(),
  })
  .strict();

export const adjustBody = z
  .object({
    change: z.coerce
      .number()
      .int('Whole units only')
      .min(-MAX_QTY)
      .max(MAX_QTY)
      .refine((n) => n !== 0, 'The change cannot be zero'),
    reason: text(3, 300),
  })
  .strict();

export const expireBody = z.object({ reason: text(3, 300).optional() }).strict();

export const dispenseBody = z
  .object({
    patientId: uuid,
    itemId: uuid,
    quantity: QTY,
    notes: text(1, 300).nullable().optional(),
    // HMS P7: the signed prescription line this dispense fills (optional).
    prescriptionItemId: uuid.nullable().optional(),
  })
  .strict();

export const listMovementsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export const listDispensesQuery = z.object({
  patientId: uuid.optional(),
  itemId: uuid.optional(),
  branchId: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const alertsQuery = z.object({
  branchId: uuid.optional(),
  days: z.coerce.number().int().min(1).max(365).optional(),
});

export const returnBody = z
  .object({
    dispenseId: uuid,
    batchId: uuid,
    quantity: QTY,
    reason: text(3, 300),
  })
  .strict();

/** The Idempotency-Key header, in the same format as bookings, admissions and payments. */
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
