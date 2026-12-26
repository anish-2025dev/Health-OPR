import { describe, expect, it } from 'vitest';
import { MAR_STATUSES, marEntryRefusal } from '../src/products/opr/modules/nursing/mar.rules.js';

describe('Nursing MAR rules', () => {
  it('supports the 4 administration statuses', () => {
    expect(MAR_STATUSES).toEqual(['given', 'missed', 'held', 'refused']);
  });

  it('refuses entries for discharged stays and requires a reason when not given', () => {
    expect(marEntryRefusal({ status: 'given', note: null, admissionStatus: 'discharged' })).toBe(
      'ADMISSION_NOT_ACTIVE',
    );
    expect(marEntryRefusal({ status: 'given', note: null, admissionStatus: 'admitted' })).toBeNull();
    expect(marEntryRefusal({ status: 'missed', note: '', admissionStatus: 'admitted' })).toBe(
      'MAR_REASON_REQUIRED',
    );
    expect(
      marEntryRefusal({ status: 'refused', note: 'Patient nauseated', admissionStatus: 'admitted' }),
    ).toBeNull();
    expect(marEntryRefusal({ status: 'held', note: 'ok', admissionStatus: 'admitted' })).toBe(
      'MAR_REASON_REQUIRED',
    );
  });
});
