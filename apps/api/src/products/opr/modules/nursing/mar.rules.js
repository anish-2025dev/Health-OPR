/** Pure rules for Medication Administration Records (MAR). */
export const MAR_STATUSES = Object.freeze(['given', 'missed', 'held', 'refused']);

/** Returns an error code when a MAR entry is invalid, or null. */
export function marEntryRefusal({ status, note, admissionStatus }) {
  if (admissionStatus !== 'admitted') return 'ADMISSION_NOT_ACTIVE';
  if (!MAR_STATUSES.includes(status)) return 'INVALID_MAR_STATUS';
  if (status !== 'given' && (!note || note.trim().length < 3)) return 'MAR_REASON_REQUIRED';
  return null;
}
