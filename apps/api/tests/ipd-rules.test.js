import { describe, expect, it } from 'vitest';
import {
  bedRefusal,
  bedStatusChangeRefusal,
  bedSummary,
  normalizeBedCodes,
  sameIdempotentRequest,
} from '../src/products/opr/modules/ipd/ipd.rules.js';
import {
  canAdmitInto,
  canChangeStatusByHand,
  isEditable,
} from '../src/products/opr/modules/encounters/encounters.rules.js';

describe('IPD bed rules', () => {
  it('admits only into a free bed of an active ward', () => {
    expect(bedRefusal({ status: 'available' }, { status: 'active' })).toBeNull();
    expect(bedRefusal({ status: 'occupied' }, { status: 'active' })).toBe('BED_OCCUPIED');
    expect(bedRefusal({ status: 'maintenance' }, { status: 'active' })).toBe('BED_IN_MAINTENANCE');
    expect(bedRefusal({ status: 'available' }, { status: 'inactive' })).toBe('WARD_INACTIVE');
  });

  it('lets staff switch maintenance only on a bed nobody occupies', () => {
    expect(bedStatusChangeRefusal('available', 'maintenance')).toBeNull();
    expect(bedStatusChangeRefusal('maintenance', 'available')).toBeNull();
    expect(bedStatusChangeRefusal('occupied', 'maintenance')).toBe('BED_OCCUPIED');
    expect(bedStatusChangeRefusal('occupied', 'available')).toBe('BED_OCCUPIED');
    // "occupied" is set only by an admission or transfer.
    expect(bedStatusChangeRefusal('available', 'occupied')).toBe('INVALID_STATUS');
  });

  it('treats a retry as the same request only for the same patient, bed, person and source', () => {
    const row = {
      patient_id: 'p1',
      bed_id: 'b1',
      admitted_by_user_id: 'u1',
      transferred_from_id: null,
    };
    const same = { patientId: 'p1', bedId: 'b1', userId: 'u1' };
    expect(sameIdempotentRequest(row, same)).toBe(true);
    expect(sameIdempotentRequest(row, { ...same, bedId: 'b2' })).toBe(false);
    expect(sameIdempotentRequest(row, { ...same, patientId: 'p2' })).toBe(false);
    expect(sameIdempotentRequest(row, { ...same, userId: 'u2' })).toBe(false);
    expect(sameIdempotentRequest(row, { ...same, fromAdmissionId: 'a1' })).toBe(false);
    expect(
      sameIdempotentRequest(
        { ...row, transferred_from_id: 'a1' },
        { ...same, fromAdmissionId: 'a1' },
      ),
    ).toBe(true);
  });

  it('normalizes bed codes and counts beds by status', () => {
    expect(normalizeBedCodes([' b01', 'B01', 'b02 ', ''])).toEqual(['B01', 'B02']);
    expect(
      bedSummary([{ status: 'available' }, { status: 'occupied' }, { status: 'occupied' }]),
    ).toEqual({ total: 3, available: 1, occupied: 2, maintenance: 0 });
  });
});

describe('encounter rules', () => {
  it('lets staff close only an open visit; admission and discharge come from IPD', () => {
    expect(canChangeStatusByHand('open', 'closed')).toBe(true);
    expect(canChangeStatusByHand('open', 'admitted')).toBe(false);
    expect(canChangeStatusByHand('admitted', 'closed')).toBe(false);
    expect(canChangeStatusByHand('discharged', 'open')).toBe(false);
    expect(canChangeStatusByHand('closed', 'closed')).toBe(true);
  });

  it('admits only into an open visit and edits only running ones', () => {
    expect(canAdmitInto('open')).toBe(true);
    expect(canAdmitInto('admitted')).toBe(false);
    expect(canAdmitInto('closed')).toBe(false);
    expect(isEditable('admitted')).toBe(true);
    expect(isEditable('discharged')).toBe(false);
  });
});
