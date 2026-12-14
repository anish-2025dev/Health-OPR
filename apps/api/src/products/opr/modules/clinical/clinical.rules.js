/**
 * Clinical note rules (pure, unit-tested). A note is a `draft` that only its author sees and edits,
 * until the author signs it; a signed note never changes (corrections are addenda). There are no
 * clinical rules here: no diagnosis suggestions, no dose or interaction checks. Everything clinical
 * is written by the doctor.
 */
export const NOTE_STATUSES = Object.freeze(['draft', 'signed']);

/** The free-text sections of a note: request field, column and label. */
export const SECTIONS = Object.freeze([
  { field: 'chiefComplaint', column: 'chief_complaint', label: 'Chief complaint', max: 1000 },
  { field: 'history', column: 'history', label: 'History', max: 8000 },
  { field: 'examination', column: 'examination', label: 'Examination', max: 8000 },
  { field: 'assessment', column: 'assessment', label: 'Assessment / diagnosis', max: 4000 },
  { field: 'plan', column: 'plan', label: 'Plan', max: 8000 },
]);

/** Structured fields of a prescription line, all written by the doctor. */
export const ITEM_FIELDS = Object.freeze([
  { field: 'dose', column: 'dose', max: 60 },
  { field: 'frequency', column: 'frequency', max: 60 },
  { field: 'duration', column: 'duration', max: 60 },
  { field: 'route', column: 'route', max: 40 },
  { field: 'instructions', column: 'instructions', max: 300 },
]);

export const MAX_ITEMS = 50;

/** Whether the note's author is the signed-in user (object ownership). */
export const isAuthor = (note, userId) => Boolean(note) && note.author_user_id === userId;

/**
 * Whether `userId` may see this note at all: a signed note is visible to every holder of
 * clinical.read in scope; a draft only to its author.
 */
export const canSee = (note, userId) => note.status === 'signed' || isAuthor(note, userId);

/** Whether the note can still be edited (by its author). */
export const isEditable = (note) => note.status === 'draft';

/** The sections that have text. */
export const filledSections = (note) =>
  SECTIONS.filter((s) => typeof note[s.column] === 'string' && note[s.column].trim() !== '').map(
    (s) => s.field,
  );

/**
 * Why a draft cannot be signed yet, or null. A note needs at least one written section; the
 * doctor decides what to write (no section is clinically required by code).
 */
export function signProblem(note) {
  if (note.status !== 'draft') return 'This note is already signed';
  if (filledSections(note).length === 0) return 'Write at least one section before signing';
  return null;
}

/**
 * Whether a prescription line is still waiting for the pharmacy: no dispense recorded against
 * it. Partial fills are shown with their dispensed quantity; the pharmacist decides.
 */
export const isPending = (item) => (item.dispensed_count ?? 0) === 0;

/** Comparing a repeated addendum request with the first one (same key). */
export const sameAddendumRequest = (existing, { noteId, userId, body }) =>
  existing.note_id === noteId && existing.author_user_id === userId && existing.body === body;
