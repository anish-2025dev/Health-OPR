import { z } from 'zod';
import { AppError } from '../../../../core/errors.js';
import { CLAIM_STAGES, PAYER_TYPES } from './insurance.rules.js';

const uuid = z.string().uuid();
const decimal = (re, message) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .pipe(z.string().regex(re, message));
const POSITIVE_MONEY = decimal(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an amount in rupees, e.g. 1500.50');

export const listPayersQuery = z.object({
  activeOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v !== 'false'),
});

export const createPayerBody = z
  .object({
    name: z.string().trim().min(2).max(160),
    payerType: z.enum(PAYER_TYPES).default('tpa'),
    code: z.string().trim().min(1).max(40).nullable().optional(),
    contactPhone: z.string().trim().min(4).max(30).nullable().optional(),
    contactEmail: z.string().trim().email().max(160).nullable().optional(),
  })
  .strict();

export const listClaimsQuery = z.object({
  stage: z.enum([...CLAIM_STAGES, 'open', 'all']).default('all'),
  branchId: uuid.optional(),
  patientId: uuid.optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const createClaimBody = z
  .object({
    patientId: uuid,
    branchId: uuid.optional(),
    billId: uuid.nullable().optional(),
    admissionId: uuid.nullable().optional(),
    payerId: uuid.nullable().optional(),
    insurerName: z.string().trim().min(2).max(160),
    policyNumber: z.string().trim().min(2).max(80).nullable().optional(),
    claimedAmount: POSITIVE_MONEY,
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const updateStageBody = z
  .object({
    stage: z.enum(CLAIM_STAGES.filter((s) => s !== 'paid')),
    approvedAmount: POSITIVE_MONEY.optional(),
    note: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

export const linkClaimBillBody = z.object({ billId: uuid }).strict();

export const settleClaimBody = z
  .object({
    paidAmount: POSITIVE_MONEY.optional(),
    reference: z.string().trim().min(1).max(100).nullable().optional(),
    note: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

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
