import { z } from 'zod';
import { AppError } from '../../../../core/errors.js';
import { ITEM_FIELDS, MAX_ITEMS, SECTIONS } from './clinical.rules.js';

const uuid = z.string().uuid();
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const text = (min, max) => z.string().trim().min(min).max(max);
/** Optional free text: an empty string clears the field. */
const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === '' ? null : s))
    .nullable()
    .optional();

export const worklistQuery = z.object({ date: DATE.optional() });

/** Start (or continue) a consultation from exactly one source. */
export const startBody = z
  .object({
    queueEntryId: uuid.optional(),
    appointmentId: uuid.optional(),
    admissionId: uuid.optional(),
    encounterId: uuid.optional(),
  })
  .strict()
  .refine(
    (b) =>
      [b.queueEntryId, b.appointmentId, b.admissionId, b.encounterId].filter(Boolean).length === 1,
    { message: 'Give one of queueEntryId, appointmentId, admissionId or encounterId' },
  );

const itemShape = z
  .object({
    medicineName: text(2, 160),
    inventoryItemId: uuid.nullable().optional(),
    ...Object.fromEntries(ITEM_FIELDS.map((f) => [f.field, optionalText(f.max)])),
    quantity: z.coerce.number().int('Whole units only').min(1).max(100000).nullable().optional(),
  })
  .strict();

/** Saves a draft: every given field replaces the stored one; `prescription.items` replaces all lines. */
export const saveBody = z
  .object({
    ...Object.fromEntries(SECTIONS.map((s) => [s.field, optionalText(s.max)])),
    // Free text in the ICD-10 shape (letter, then digits/letters/dot); no code list is checked.
    icd10Code: z
      .string()
      .trim()
      .toUpperCase()
      .transform((s) => (s === '' ? null : s))
      .pipe(
        z
          .string()
          .regex(/^[A-Z][0-9][0-9A-Z](\.[0-9A-Z]{1,4})?$/, 'An ICD-10 code looks like J06.9')
          .nullable(),
      )
      .nullable()
      .optional(),
    followUpDate: DATE.nullable().optional(),
    prescription: z
      .object({
        notes: optionalText(1000),
        items: z.array(itemShape).max(MAX_ITEMS),
      })
      .strict()
      .optional(),
  })
  .strict();

export const addendumBody = z.object({ text: text(3, 4000) }).strict();

export const listNotesQuery = z.object({
  patientId: uuid.optional(),
  status: z.enum(['draft', 'signed', 'all']).default('all'),
  mine: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const prescriptionsQuery = z.object({
  status: z.enum(['pending', 'all']).default('pending'),
  patientId: uuid.optional(),
  branchId: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const timelineQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/** The Idempotency-Key header, in the same format as other modules. */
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
