import { describe, expect, it } from 'vitest';
import {
  MAR_STATUSES,
  administeredAtRefusal,
  marEntryRefusal,
  medicineNameMatches,
} from '../src/products/opr/modules/nursing/mar.rules.js';
import { marBody } from '../src/products/opr/modules/nursing/nursing.schemas.js';

describe('Nursing MAR rules', () => {
  it('supports the 4 administration statuses', () => {
    expect(MAR_STATUSES).toEqual(['given', 'missed', 'held', 'refused']);
  });

  it('refuses entries for discharged stays, empty dose when given, and missing reason when not given', () => {
    expect(
      marEntryRefusal({
        status: 'given',
        doseGiven: '500 mg',
        note: null,
        admissionStatus: 'discharged',
      }),
    ).toBe('ADMISSION_NOT_ACTIVE');
    expect(
      marEntryRefusal({
        status: 'given',
        doseGiven: '',
        note: null,
        admissionStatus: 'admitted',
      }),
    ).toBe('MAR_DOSE_REQUIRED');
    expect(
      marEntryRefusal({
        status: 'given',
        doseGiven: '500 mg',
        note: null,
        admissionStatus: 'admitted',
      }),
    ).toBeNull();
    expect(marEntryRefusal({ status: 'missed', note: '', admissionStatus: 'admitted' })).toBe(
      'MAR_REASON_REQUIRED',
    );
    expect(
      marEntryRefusal({
        status: 'refused',
        note: 'Patient nauseated',
        admissionStatus: 'admitted',
      }),
    ).toBeNull();
    expect(marEntryRefusal({ status: 'held', note: 'ok', admissionStatus: 'admitted' })).toBe(
      'MAR_REASON_REQUIRED',
    );
  });

  it('validates administration timestamp against admission time and current clock', () => {
    const admittedAt = '2026-12-26T08:00:00Z';
    const now = new Date('2026-12-27T10:00:00Z');
    expect(administeredAtRefusal({ administeredAt: '2001-01-01T00:00:00Z', admittedAt, now })).toBe(
      'ADMINISTERED_BEFORE_ADMISSION',
    );
    expect(administeredAtRefusal({ administeredAt: '2099-01-01T00:00:00Z', admittedAt, now })).toBe(
      'ADMINISTERED_IN_FUTURE',
    );
    expect(
      administeredAtRefusal({ administeredAt: '2026-12-26T09:30:00Z', admittedAt, now }),
    ).toBeNull();
    expect(
      administeredAtRefusal({ administeredAt: '2026-12-27T10:03:00Z', admittedAt, now }),
    ).toBeNull();
    expect(administeredAtRefusal({ administeredAt: undefined, admittedAt, now })).toBeNull();
  });

  it('matches medicine names ignoring case and repeated spaces', () => {
    expect(medicineNameMatches('  Fictional   A ', 'Fictional A')).toBe(true);
    expect(medicineNameMatches('Fictional B', 'Fictional A')).toBe(false);
  });

  it('rejects empty dose in marBody schema when status is given', () => {
    expect(
      marBody.safeParse({ medicineName: 'Fictional A', status: 'given', doseGiven: null }).success,
    ).toBe(false);
    expect(
      marBody.safeParse({
        medicineName: 'Fictional A',
        status: 'given',
        doseGiven: '500 mg',
      }).success,
    ).toBe(true);
    expect(
      marBody.safeParse({
        medicineName: 'Fictional A',
        status: 'refused',
        note: 'Patient refused',
      }).success,
    ).toBe(true);
  });
});
