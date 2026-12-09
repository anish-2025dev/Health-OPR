import { z } from 'zod';
import { AppError } from '../../../../core/errors.js';
import { MODALITIES, ORDER_STATUSES, PRIORITIES, TEST_KINDS, scaled } from './lab.rules.js';

const uuid = z.string().uuid();
const text = (min, max) => z.string().trim().min(min).max(max);
const decimal = (re, message) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .pipe(z.string().regex(re, message));
/** Rupees with at most two decimals, never negative. */
const PRICE = decimal(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an amount in rupees, e.g. 350 or 350.50');
/** A reference-range bound: a plain decimal with at most four decimals. */
const BOUND = decimal(/^-?\d{1,10}(\.\d{1,4})?$/, 'Enter a number, e.g. 13.5');

const parameter = z
  .object({
    name: text(1, 80),
    unit: text(1, 30).nullable().optional(),
    valueType: z.enum(['numeric', 'text']).default('numeric'),
    refLow: BOUND.nullable().optional(),
    refHigh: BOUND.nullable().optional(),
    refText: text(1, 120).nullable().optional(),
  })
  .strict()
  .refine((p) => p.valueType === 'numeric' || (p.refLow == null && p.refHigh == null), {
    message: 'Only numeric parameters have a low/high range',
  })
  .refine((p) => p.refLow == null || p.refHigh == null || scaled(p.refLow) <= scaled(p.refHigh), {
    message: 'The low end of the range is above the high end',
  });

const parameters = z
  .array(parameter)
  .max(60)
  .refine(
    (list) => new Set(list.map((p) => p.name.toLowerCase())).size === list.length,
    'Two parameters have the same name',
  );

export const listTestsQuery = z.object({
  kind: z.enum(TEST_KINDS).optional(),
  q: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'inactive', 'all']).default('active'),
  branchId: uuid.optional(),
});

export const createTestBody = z
  .object({
    branchId: uuid.nullable().optional(),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9-]{1,19}$/, 'Codes are 2–20 letters, digits or -'),
    name: text(2, 120),
    kind: z.enum(TEST_KINDS),
    sampleType: text(2, 60).nullable().optional(),
    modality: z.enum(MODALITIES).nullable().optional(),
    description: text(1, 300).nullable().optional(),
    price: PRICE,
    parameters: parameters.default([]),
  })
  .strict()
  .refine((b) => b.kind === 'lab' || (b.sampleType == null && b.parameters.length === 0), {
    message: 'A radiology test has no sample type or result parameters',
  })
  .refine((b) => b.kind === 'radiology' || b.modality == null, {
    message: 'Only radiology tests have a modality',
  });

export const updateTestBody = z
  .object({
    name: text(2, 120).optional(),
    sampleType: text(2, 60).nullable().optional(),
    modality: z.enum(MODALITIES).nullable().optional(),
    description: text(1, 300).nullable().optional(),
    price: PRICE.optional(),
    active: z.boolean().optional(),
    parameters: parameters.optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, 'Nothing to change');

export const listOrdersQuery = z.object({
  status: z.enum([...ORDER_STATUSES, 'open', 'all']).default('open'),
  kind: z.enum(TEST_KINDS).optional(),
  priority: z.enum(PRIORITIES).optional(),
  patientId: uuid.optional(),
  branchId: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(300).default(100),
});

export const createOrderBody = z
  .object({
    patientId: uuid,
    branchId: uuid.optional(),
    encounterId: uuid.optional(),
    admissionId: uuid.optional(),
    testIds: z
      .array(uuid)
      .min(1, 'Choose at least one test')
      .max(20)
      .refine((ids) => new Set(ids).size === ids.length, 'A test is listed twice'),
    priority: z.enum(PRIORITIES).default('routine'),
  })
  .strict();

export const cancelBody = z.object({ reason: text(3, 300) }).strict();

export const resultBody = z
  .object({
    values: z
      .array(
        z
          .object({
            parameterId: uuid,
            value: z.union([z.string(), z.number()]).transform((v) => String(v)),
            abnormal: z.boolean().optional(),
          })
          .strict(),
      )
      .max(60)
      .optional(),
    findings: text(1, 8000).nullable().optional(),
    impression: text(1, 2000).nullable().optional(),
    comment: text(1, 2000).nullable().optional(),
  })
  .strict();

/** The Idempotency-Key header, in the same format as bookings, admissions and payments. */
export function idempotencyKey(req) {
  const key = req.get('idempotency-key');
  if (key === undefined) {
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
