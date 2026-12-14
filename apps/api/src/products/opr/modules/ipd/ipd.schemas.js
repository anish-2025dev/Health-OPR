import { z } from 'zod';
import { AppError } from '../../../../core/errors.js';
import { ADMISSION_STATUSES, BED_STATUSES, MANUAL_BED_STATUSES, WARD_TYPES } from './ipd.rules.js';

const uuid = z.string().uuid();
const BED_CODE = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9 -]{0,19}$/, 'Bed codes are 1–20 letters, digits, spaces or -');

export const listWardsQuery = z.object({ branchId: uuid.optional() });

export const createWardBody = z
  .object({
    branchId: uuid,
    name: z.string().trim().min(2).max(100),
    wardType: z.enum(WARD_TYPES),
  })
  .strict();

export const listBedsQuery = z.object({
  branchId: uuid.optional(),
  wardId: uuid.optional(),
  status: z.enum([...BED_STATUSES, 'all']).default('all'),
});

export const createBedsBody = z
  .object({ wardId: uuid, bedCodes: z.array(BED_CODE).min(1).max(50) })
  .strict();

export const updateBedBody = z.object({ status: z.enum(MANUAL_BED_STATUSES) }).strict();

export const listAdmissionsQuery = z.object({
  status: z.enum([...ADMISSION_STATUSES, 'all']).default('admitted'),
  branchId: uuid.optional(),
  wardId: uuid.optional(),
  patientId: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const admitBody = z
  .object({
    patientId: uuid,
    bedId: uuid,
    attendingDoctorId: uuid.nullable().optional(),
    encounterId: uuid.nullable().optional(),
    admissionNotes: z.string().trim().min(1).max(2000).nullable().optional(),
  })
  .strict();

export const dischargeBody = z
  .object({ dischargeSummary: z.string().trim().min(1).max(4000).nullable().optional() })
  .strict();

export const transferBody = z
  .object({ bedId: uuid, reason: z.string().trim().min(3).max(500).nullable().optional() })
  .strict();

/** The optional Idempotency-Key header, in the same format as bookings. */
export function idempotencyKey(req) {
  const key = req.get('idempotency-key');
  if (key === undefined) return undefined;
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(key)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Idempotency-Key must be 8–100 letters, digits, - or _',
    );
  }
  return key;
}
