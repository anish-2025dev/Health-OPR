import { describe, expect, it } from 'vitest';
import {
  ALLOWED_TRANSITIONS,
  CLAIM_STAGES,
  canTransitionClaimStage,
  formatClaimNumber,
  sameClaimRequest,
  stageChangeRefusal,
} from '../src/products/opr/modules/insurance/insurance.rules.js';

const baseClaim = (over = {}) => ({
  id: 'c1',
  patient_id: 'p1',
  bill_id: 'b1',
  insurer_name: 'Star Health TPA',
  stage: 'preauthorization',
  claimed_amount: '50000.00',
  approved_amount: '0.00',
  paid_amount: '0.00',
  created_by_user_id: 'u1',
  ...over,
});

describe('TPA & insurance claim rules', () => {
  it('defines the 6 workflow stages matching the spec', () => {
    expect(CLAIM_STAGES).toEqual([
      'preauthorization',
      'submitted',
      'query_raised',
      'approved',
      'rejected',
      'paid',
    ]);
    expect(ALLOWED_TRANSITIONS.rejected).toEqual([]);
    expect(ALLOWED_TRANSITIONS.paid).toEqual([]);
  });

  it('formats claim numbers with 6 digits', () => {
    expect(formatClaimNumber(1n)).toBe('CLM-000001');
    expect(formatClaimNumber(123456n)).toBe('CLM-123456');
  });

  it('guards valid and invalid stage transitions', () => {
    expect(canTransitionClaimStage('preauthorization', 'submitted')).toBe(true);
    expect(canTransitionClaimStage('preauthorization', 'paid')).toBe(false);
    expect(canTransitionClaimStage('approved', 'paid')).toBe(true);
    expect(canTransitionClaimStage('rejected', 'submitted')).toBe(false);
    expect(canTransitionClaimStage('paid', 'query_raised')).toBe(false);
  });

  it('enforces notes on query/rejection and amount ceilings in integer paise', () => {
    expect(stageChangeRefusal({ claim: baseClaim(), toStage: 'query_raised', note: '' })).toBe(
      'QUERY_NOTE_REQUIRED',
    );
    expect(stageChangeRefusal({ claim: baseClaim(), toStage: 'rejected', note: 'no' })).toBe(
      'REJECTION_REASON_REQUIRED',
    );
    expect(
      stageChangeRefusal({
        claim: baseClaim(),
        toStage: 'approved',
        approvedAmountPaise: 5000001n,
      }),
    ).toBe('APPROVED_EXCEEDS_CLAIMED');
    expect(
      stageChangeRefusal({
        claim: baseClaim(),
        toStage: 'approved',
        approvedAmountPaise: 4500000n,
      }),
    ).toBeNull();
    expect(
      stageChangeRefusal({
        claim: baseClaim({ stage: 'approved', approved_amount: '45000.00' }),
        toStage: 'paid',
        paidAmountPaise: 4500001n,
      }),
    ).toBe('PAID_EXCEEDS_APPROVED');
    expect(
      stageChangeRefusal({
        claim: baseClaim({ stage: 'approved', approved_amount: '45000.00', bill_id: null }),
        toStage: 'paid',
        paidAmountPaise: 4500000n,
      }),
    ).toBe('CLAIM_BILL_REQUIRED');
    expect(
      stageChangeRefusal({
        claim: baseClaim({ stage: 'approved', approved_amount: '45000.00' }),
        toStage: 'paid',
        paidAmountPaise: 4500000n,
      }),
    ).toBeNull();
  });

  it('refuses transitions on closed claims', () => {
    expect(stageChangeRefusal({ claim: baseClaim({ stage: 'paid' }), toStage: 'rejected' })).toBe(
      'CLAIM_CLOSED',
    );
    expect(
      stageChangeRefusal({ claim: baseClaim({ stage: 'rejected' }), toStage: 'approved' }),
    ).toBe('CLAIM_CLOSED');
  });

  it('matches idempotent retries strictly on patient, branch, bill, admission, payer, policy, insurer, amount, and creator', () => {
    const existing = baseClaim({
      branch_id: 'b1',
      bill_id: null,
      admission_id: null,
      payer_id: null,
      policy_number: 'POL-1',
    });
    expect(
      sameClaimRequest(existing, {
        patientId: 'p1',
        branchId: 'b1',
        billId: null,
        admissionId: null,
        payerId: null,
        policyNumber: 'POL-1',
        insurerName: 'star health tpa',
        claimedAmountPaise: 5000000n,
        userId: 'u1',
      }),
    ).toBe(true);
    expect(
      sameClaimRequest(existing, {
        patientId: 'p1',
        branchId: 'b1',
        billId: null,
        admissionId: null,
        payerId: null,
        policyNumber: 'POL-2',
        insurerName: 'Star Health TPA',
        claimedAmountPaise: 5000000n,
        userId: 'u1',
      }),
    ).toBe(false);
  });
});
