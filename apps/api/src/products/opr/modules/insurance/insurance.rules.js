/**
 * Pure rules for patient TPA & insurance claims (Suntek-OPR).
 *
 * Separate from HR `employee_claims` (Suntek-HRS). Money is integer paise (BigInt) via
 * `core/money.js`; JS floats are never used.
 */
import { toPaise } from '../../../../core/money.js';

export const PAYER_TYPES = Object.freeze(['tpa', 'insurer', 'government', 'corporate']);

export const CLAIM_STAGES = Object.freeze([
  'preauthorization',
  'submitted',
  'query_raised',
  'approved',
  'rejected',
  'paid',
]);

export const TERMINAL_STAGES = Object.freeze(['rejected', 'paid']);
export const PENDING_STAGES = Object.freeze([
  'preauthorization',
  'submitted',
  'query_raised',
  'approved',
]);

export const ALLOWED_TRANSITIONS = Object.freeze({
  preauthorization: Object.freeze(['submitted', 'query_raised', 'approved', 'rejected']),
  submitted: Object.freeze(['query_raised', 'approved', 'rejected']),
  query_raised: Object.freeze(['submitted', 'approved', 'rejected']),
  approved: Object.freeze(['query_raised', 'rejected', 'paid']),
  rejected: Object.freeze([]),
  paid: Object.freeze([]),
});

export const canTransitionClaimStage = (from, to) =>
  Boolean(ALLOWED_TRANSITIONS[from]?.includes(to));

/** Format atomic counter sequence into CLM-000001. */
export const formatClaimNumber = (seq) => `CLM-${String(seq).padStart(6, '0')}`;

/**
 * Checks whether transitioning `claim` to `toStage` with optional amounts is valid.
 * Returns an error code string, or null when allowed.
 */
export function stageChangeRefusal({
  claim,
  toStage,
  approvedAmountPaise = null,
  paidAmountPaise = null,
  note = null,
}) {
  if (TERMINAL_STAGES.includes(claim.stage)) return 'CLAIM_CLOSED';
  if (!canTransitionClaimStage(claim.stage, toStage)) return 'INVALID_STAGE_TRANSITION';

  const claimed = toPaise(claim.claimed_amount);
  const existingApproved = toPaise(claim.approved_amount);

  if (toStage === 'query_raised' && (!note || note.trim().length < 3)) {
    return 'QUERY_NOTE_REQUIRED';
  }
  if (toStage === 'rejected' && (!note || note.trim().length < 3)) {
    return 'REJECTION_REASON_REQUIRED';
  }
  if (toStage === 'approved') {
    const approved = approvedAmountPaise ?? claimed;
    if (approved <= 0n) return 'APPROVED_AMOUNT_INVALID';
    if (approved > claimed) return 'APPROVED_EXCEEDS_CLAIMED';
  }
  if (toStage === 'paid') {
    if (!claim.bill_id) return 'CLAIM_BILL_REQUIRED';
    if (existingApproved <= 0n) return 'CLAIM_NOT_APPROVED';
    const paid = paidAmountPaise ?? existingApproved;
    if (paid <= 0n) return 'PAID_AMOUNT_INVALID';
    if (paid > existingApproved) return 'PAID_EXCEEDS_APPROVED';
  }
  return null;
}

/** True when a retry with the same Idempotency-Key matches the original claim creation request. */
export function sameClaimRequest(existing, expected) {
  return (
    existing.patient_id === expected.patientId &&
    existing.branch_id === expected.branchId &&
    (existing.bill_id ?? null) === (expected.billId ?? null) &&
    (existing.admission_id ?? null) === (expected.admissionId ?? null) &&
    (existing.payer_id ?? null) === (expected.payerId ?? null) &&
    (existing.policy_number ?? null) === (expected.policyNumber ?? null) &&
    existing.insurer_name.toLowerCase() === expected.insurerName.toLowerCase() &&
    toPaise(existing.claimed_amount) === expected.claimedAmountPaise &&
    existing.created_by_user_id === expected.userId
  );
}
