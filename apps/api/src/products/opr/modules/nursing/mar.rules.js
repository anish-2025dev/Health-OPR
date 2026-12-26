/** Pure rules for Medication Administration Records (MAR). */
export const MAR_STATUSES = Object.freeze(['given', 'missed', 'held', 'refused']);
export const MAR_FUTURE_SLACK_MS = 5 * 60_000;

const norm = (s) =>
  String(s ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

/** True when the entered medicine name matches the signed prescription item. */
export const medicineNameMatches = (entered, prescribed) =>
  Boolean(norm(entered)) && norm(entered) === norm(prescribed);

/** Returns a refusal code if administeredAt is outside [admittedAt, now + slack], or null. */
export function administeredAtRefusal({
  administeredAt,
  admittedAt,
  now = new Date(),
  futureSlackMs = MAR_FUTURE_SLACK_MS,
}) {
  if (!administeredAt) return null;
  const at = new Date(administeredAt);
  if (Number.isNaN(at.getTime())) return 'ADMINISTERED_TIME_INVALID';
  if (at.getTime() > now.getTime() + futureSlackMs) return 'ADMINISTERED_IN_FUTURE';
  if (admittedAt && at < new Date(admittedAt)) return 'ADMINISTERED_BEFORE_ADMISSION';
  return null;
}

/** Returns an error code when a MAR entry is invalid, or null. */
export function marEntryRefusal({ status, doseGiven, note, admissionStatus }) {
  if (admissionStatus !== 'admitted') return 'ADMISSION_NOT_ACTIVE';
  if (!MAR_STATUSES.includes(status)) return 'INVALID_MAR_STATUS';
  if (status === 'given' && (!doseGiven || doseGiven.trim().length < 1)) {
    return 'MAR_DOSE_REQUIRED';
  }
  if (status !== 'given' && (!note || note.trim().length < 3)) return 'MAR_REASON_REQUIRED';
  return null;
}
