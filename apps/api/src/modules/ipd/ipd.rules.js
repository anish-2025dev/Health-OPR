/**
 * Inpatient (IPD) rules, pure so they are unit-tested without a database.
 * A bed is `occupied` exactly while it has an active (`admitted`) admission; only admission,
 * transfer and discharge change that. Staff may switch a free bed between `available` and
 * `maintenance` by hand.
 */
export const WARD_TYPES = Object.freeze(['general', 'icu', 'private', 'emergency']);
export const BED_STATUSES = Object.freeze(['available', 'occupied', 'maintenance']);
export const ADMISSION_STATUSES = Object.freeze(['admitted', 'discharged', 'transferred']);
export const MANUAL_BED_STATUSES = Object.freeze(['available', 'maintenance']);

/** Why a patient cannot be placed in this bed, or null when they can. */
export function bedRefusal(bed, ward) {
  if (ward && ward.status !== 'active') return 'WARD_INACTIVE';
  if (bed.status === 'occupied') return 'BED_OCCUPIED';
  if (bed.status === 'maintenance') return 'BED_IN_MAINTENANCE';
  return null;
}

/** Why staff cannot set the bed to `to` by hand, or null when they can. */
export function bedStatusChangeRefusal(from, to) {
  if (!MANUAL_BED_STATUSES.includes(to)) return 'INVALID_STATUS';
  if (from === 'occupied') return 'BED_OCCUPIED';
  return null;
}

export const isActiveAdmission = (admission) => admission.status === 'admitted';

/**
 * A retry with the same Idempotency-Key must be the same request by the same person; anything else
 * reusing the key is refused (as for bookings). `expected` holds patientId, bedId, userId and, for a
 * transfer, fromAdmissionId.
 */
export function sameIdempotentRequest(existing, expected) {
  return (
    existing.patient_id === expected.patientId &&
    existing.bed_id === expected.bedId &&
    existing.admitted_by_user_id === expected.userId &&
    (existing.transferred_from_id ?? null) === (expected.fromAdmissionId ?? null)
  );
}

/** Normalizes bed codes for one request: trimmed, upper-case, no duplicates. */
export function normalizeBedCodes(codes) {
  const out = [];
  for (const raw of codes) {
    const code = raw.trim().toUpperCase();
    if (code && !out.includes(code)) out.push(code);
  }
  return out;
}

/** Bed counts by status for a ward card. */
export function bedSummary(beds) {
  const summary = { total: 0, available: 0, occupied: 0, maintenance: 0 };
  for (const b of beds) {
    summary.total += 1;
    summary[b.status] += 1;
  }
  return summary;
}
