import { z } from 'zod';
import { AppError } from '../../../../core/errors.js';
import { FLUIDS, VITALS, VITAL_KEYS, rangeProblem, tenths } from './nursing.rules.js';
import { MAR_STATUSES } from './mar.rules.js';

const uuid = z.string().uuid();

/**
 * One reading as typed (number or string): a plain decimal with the vital's decimals, inside its
 * input bounds (typing-error guard only, not a clinical threshold). Returned as a string.
 */
const reading = ({ label, min, max, decimals = 0 }) => {
  const re = decimals ? /^\d{1,5}(\.\d)?$/ : /^\d{1,5}$/;
  return z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .pipe(
      z
        .string()
        .regex(
          re,
          decimals ? `${label}: a number with at most one decimal` : `${label}: a whole number`,
        )
        .refine((s) => tenths(s) >= tenths(min) && tenths(s) <= tenths(max), {
          message: `${label} must be between ${min} and ${max}`,
        }),
    )
    .nullable()
    .optional();
};

const readingFields = Object.fromEntries([...VITALS, ...FLUIDS].map((v) => [v.field, reading(v)]));

const MEASURED = [...VITALS, ...FLUIDS].map((v) => v.field);

/** A reading set: at least one value or a note; diastolic below systolic (typing-error guard). */
const observationShape = z
  .object({
    ...readingFields,
    note: z.string().trim().min(1).max(2000).nullable().optional(),
    // When the readings were taken (late charting). Defaults to now; never in the future.
    recordedAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

const observationRules = (schema) =>
  schema
    .refine((b) => MEASURED.some((f) => b[f] != null) || Boolean(b.note), {
      message: 'Enter at least one reading or a note',
    })
    .refine(
      (b) =>
        b.bpSystolic == null ||
        b.bpDiastolic == null ||
        Number(b.bpDiastolic) < Number(b.bpSystolic),
      { message: 'BP diastolic must be lower than systolic', path: ['bpDiastolic'] },
    );

export const recordBody = observationRules(observationShape);

export const correctBody = observationRules(
  observationShape.extend({ reason: z.string().trim().min(3).max(300) }),
);

export const wardPatientsQuery = z.object({
  branchId: uuid.optional(),
  wardId: uuid.optional(),
});

export const observationsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(300),
});

export const marQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export const marBody = z
  .object({
    medicineName: z.string().trim().min(2).max(160),
    doseGiven: z.string().trim().min(1).max(80).nullable().optional(),
    route: z.string().trim().min(1).max(40).nullable().optional(),
    status: z.enum(MAR_STATUSES),
    note: z.string().trim().min(1).max(500).nullable().optional(),
    prescriptionItemId: uuid.nullable().optional(),
    administeredAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict()
  .refine((b) => b.status !== 'given' || Boolean(b.doseGiven && b.doseGiven.trim().length >= 1), {
    message: 'Enter the dose given when marking a dose as given',
    path: ['doseGiven'],
  })
  .refine((b) => b.status === 'given' || (b.note && b.note.length >= 3), {
    message: 'Enter a reason (at least 3 characters) when a dose is missed, held, or refused',
    path: ['note'],
  });

const bound = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .nullable()
  .optional()
  .transform((v) => (v === '' || v === undefined ? null : v));

export const rangesBody = z
  .object({
    ranges: z
      .array(z.object({ vital: z.enum(VITAL_KEYS), low: bound, high: bound }).strict())
      .min(1)
      .max(VITAL_KEYS.length)
      .refine((list) => new Set(list.map((r) => r.vital)).size === list.length, {
        message: 'A vital sign is listed twice',
      })
      .superRefine((list, ctx) => {
        list.forEach((r, i) => {
          const problem = rangeProblem(r.vital, r.low, r.high);
          if (problem) ctx.addIssue({ code: 'custom', message: problem, path: [i] });
        });
      }),
    note: z.string().trim().min(1).max(300).nullable().optional(),
  })
  .strict();

/** The Idempotency-Key header, in the same format as admissions, orders and payments. */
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
