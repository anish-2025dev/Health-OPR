import { describe, expect, it } from 'vitest';
import {
  canSee,
  filledSections,
  isAuthor,
  isEditable,
  isPending,
  sameAddendumRequest,
  signProblem,
} from '../src/products/opr/modules/clinical/clinical.rules.js';
import {
  addendumBody,
  saveBody,
  startBody,
} from '../src/products/opr/modules/clinical/clinical.schemas.js';

// HMS P7: status and ownership rules of consultation notes. No clinical rules exist in code.
const ME = 'user-me';
const OTHER = 'user-other';
const draft = (extra = {}) => ({ status: 'draft', author_user_id: ME, ...extra });
const signed = (extra = {}) => ({ status: 'signed', author_user_id: ME, ...extra });

describe('who sees and edits a note', () => {
  it('a draft is visible only to its author; a signed note to every reader', () => {
    expect(canSee(draft(), ME)).toBe(true);
    expect(canSee(draft(), OTHER)).toBe(false);
    expect(canSee(signed(), OTHER)).toBe(true);
    expect(isAuthor(signed(), OTHER)).toBe(false);
    expect(isAuthor(null, ME)).toBe(false);
  });

  it('only drafts are editable', () => {
    expect(isEditable(draft())).toBe(true);
    expect(isEditable(signed())).toBe(false);
  });
});

describe('signing', () => {
  it('needs at least one written section, any section', () => {
    expect(signProblem(draft())).toMatch(/at least one section/);
    expect(signProblem(draft({ chief_complaint: '   ' }))).toMatch(/at least one section/);
    expect(signProblem(draft({ plan: 'Review in one week' }))).toBeNull();
    expect(signProblem(signed({ plan: 'x' }))).toMatch(/already signed/);
  });

  it('lists the written sections by field name', () => {
    expect(filledSections({ chief_complaint: 'Cough', history: '', assessment: 'Mild' })).toEqual([
      'chiefComplaint',
      'assessment',
    ]);
  });
});

describe('prescriptions and addenda', () => {
  it('a line is pending until something was dispensed against it', () => {
    expect(isPending({})).toBe(true);
    expect(isPending({ dispensed_count: 0 })).toBe(true);
    expect(isPending({ dispensed_count: 1 })).toBe(false);
  });

  it('an addendum retry must repeat the same note, author and text', () => {
    const earlier = { note_id: 'n1', author_user_id: ME, body: 'Allergy history added' };
    expect(
      sameAddendumRequest(earlier, { noteId: 'n1', userId: ME, body: 'Allergy history added' }),
    ).toBe(true);
    expect(sameAddendumRequest(earlier, { noteId: 'n2', userId: ME, body: earlier.body })).toBe(
      false,
    );
    expect(sameAddendumRequest(earlier, { noteId: 'n1', userId: OTHER, body: earlier.body })).toBe(
      false,
    );
  });
});

describe('request shapes', () => {
  it('a consultation starts from exactly one source', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(startBody.safeParse({ queueEntryId: id }).success).toBe(true);
    expect(startBody.safeParse({}).success).toBe(false);
    expect(startBody.safeParse({ queueEntryId: id, admissionId: id }).success).toBe(false);
  });

  it('ICD-10 is free text in the code shape (no list); empty clears it', () => {
    expect(saveBody.parse({ icd10Code: 'j06.9' }).icd10Code).toBe('J06.9');
    expect(saveBody.parse({ icd10Code: '' }).icd10Code).toBeNull();
    expect(saveBody.safeParse({ icd10Code: 'cough' }).success).toBe(false);
  });

  it('prescription lines are free text written by the doctor; no dose rules', () => {
    const ok = saveBody.safeParse({
      prescription: {
        items: [{ medicineName: 'Sample tablet', dose: '1 tablet', frequency: 'twice daily' }],
      },
    });
    expect(ok.success).toBe(true);
    expect(saveBody.safeParse({ prescription: { items: [{ medicineName: 'X' }] } }).success).toBe(
      false,
    );
    expect(addendumBody.safeParse({ text: 'ok' }).success).toBe(false);
  });
});
