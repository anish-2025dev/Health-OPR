import { describe, expect, it } from 'vitest';
import { fromPaise } from '../src/core/money.js';
import { paymentBody } from '../src/products/opr/modules/billing/billing.schemas.js';
import {
  MANUAL_PAYMENT_METHODS,
  PAYMENT_METHODS,
  balancePaise,
  billTotals,
  cancelRefusal,
  depositApplyRefusal,
  depositBalancePaise,
  finalizeRefusal,
  lineAmounts,
  paymentRefusal,
  refundRefusal,
  roundDiv,
  samePaymentRequest,
  statusAfterPayment,
} from '../src/products/opr/modules/billing/billing.rules.js';

// The rates below are test inputs only; real rates come from approved tax_rules rows.
const line = (quantity, unitPrice, ratePercent) => {
  const a = lineAmounts({ quantity, unitPrice, ratePercent });
  return {
    taxable: fromPaise(a.taxablePaise),
    tax: fromPaise(a.taxPaise),
    total: fromPaise(a.totalPaise),
  };
};

describe('rounding', () => {
  it('rounds halves away from zero and everything else to the nearest paisa', () => {
    expect(roundDiv(5n, 2n)).toBe(3n);
    expect(roundDiv(-5n, 2n)).toBe(-3n);
    expect(roundDiv(4n, 3n)).toBe(1n);
    expect(roundDiv(5n, 3n)).toBe(2n);
    expect(roundDiv(-4n, 3n)).toBe(-1n);
    expect(roundDiv(0n, 7n)).toBe(0n);
  });
});

describe('line amounts', () => {
  it('multiplies quantity by unit price and adds tax at the given rate', () => {
    expect(line('2', '500', '0.00')).toEqual({ taxable: '1000.00', tax: '0.00', total: '1000.00' });
    expect(line('1', '1500.50', '18.00')).toEqual({
      taxable: '1500.50',
      tax: '270.09',
      total: '1770.59',
    });
  });

  it('rounds the taxable amount and the tax separately, to the paisa', () => {
    // 3 × 33.33 = 99.99; 12 % of it is 11.9988 → 12.00.
    expect(line('3', '33.33', '12.00')).toEqual({
      taxable: '99.99',
      tax: '12.00',
      total: '111.99',
    });
    // 1.5 × 10.01 = 15.015 → 15.02; 18 % of 15.02 = 2.7036 → 2.70.
    expect(line('1.5', '10.01', '18.00')).toEqual({
      taxable: '15.02',
      tax: '2.70',
      total: '17.72',
    });
    // 18 % of 0.25 = 0.045 → 0.05 (half up); 12 % of 0.25 = 0.03 exactly.
    expect(line('1', '0.25', '18.00').tax).toBe('0.05');
    expect(line('1', '0.25', '12.00').tax).toBe('0.03');
    // Fractional rates are supported.
    expect(line('1', '100', '2.50').tax).toBe('2.50');
  });

  it('a negative unit price is an adjustment, rounded symmetrically', () => {
    expect(line('1.5', '-10.01', '18.00')).toEqual({
      taxable: '-15.02',
      tax: '-2.70',
      total: '-17.72',
    });
  });

  it('refuses a zero quantity and impossible rates', () => {
    expect(() => lineAmounts({ quantity: '0', unitPrice: '10', ratePercent: '5.00' })).toThrow();
    expect(() => lineAmounts({ quantity: '1', unitPrice: '10', ratePercent: '100.01' })).toThrow();
    expect(() => lineAmounts({ quantity: '1', unitPrice: '10.001', ratePercent: '5' })).toThrow();
  });
});

describe('bill totals', () => {
  it('are the sums of the rounded lines (the print always adds up)', () => {
    const lines = [
      { taxable_amount: '99.99', tax_amount: '12.00' },
      { taxable_amount: '15.02', tax_amount: '2.70' },
      { taxable_amount: '-15.02', tax_amount: '-2.70' },
      { taxable_amount: '3000.00', tax_amount: '0.00' },
    ];
    const t = billTotals(lines);
    expect(fromPaise(t.subtotalPaise)).toBe('3099.99');
    expect(fromPaise(t.taxPaise)).toBe('12.00');
    expect(fromPaise(t.totalPaise)).toBe('3111.99');
    expect(billTotals([])).toEqual({ subtotalPaise: 0n, taxPaise: 0n, totalPaise: 0n });
  });
});

describe('bill state rules', () => {
  const bill = (status, total, paid = '0.00') => ({
    status,
    total_amount: total,
    paid_amount: paid,
  });

  it('finalizes only a non-empty draft whose total is not negative', () => {
    expect(finalizeRefusal(bill('draft', '10.00'), 1, 1000n)).toBeNull();
    expect(finalizeRefusal(bill('draft', '0.00'), 1, 0n)).toBeNull();
    expect(finalizeRefusal(bill('draft', '0.00'), 0, 0n)).toBe('BILL_EMPTY');
    expect(finalizeRefusal(bill('draft', '-1.00'), 2, -100n)).toBe('BILL_TOTAL_NEGATIVE');
    expect(finalizeRefusal(bill('finalized', '10.00'), 1, 1000n)).toBe('BILL_NOT_DRAFT');
  });

  it('cancels only a bill without payments', () => {
    expect(cancelRefusal(bill('draft', '10.00'))).toBeNull();
    expect(cancelRefusal(bill('finalized', '10.00'))).toBeNull();
    expect(cancelRefusal(bill('partially_paid', '10.00', '5.00'))).toBe('BILL_HAS_PAYMENTS');
    expect(cancelRefusal(bill('cancelled', '10.00'))).toBe('BILL_CANCELLED');
  });

  it('takes payments only on a finalized bill and never above the balance', () => {
    expect(paymentRefusal(bill('draft', '100.00'), 100n)).toBe('BILL_NOT_PAYABLE');
    expect(paymentRefusal(bill('paid', '100.00', '100.00'), 1n)).toBe('BILL_NOT_PAYABLE');
    expect(paymentRefusal(bill('cancelled', '100.00'), 1n)).toBe('BILL_NOT_PAYABLE');
    expect(paymentRefusal(bill('finalized', '100.00'), 10000n)).toBeNull();
    expect(paymentRefusal(bill('finalized', '100.00'), 10001n)).toBe('OVERPAYMENT');
    expect(paymentRefusal(bill('partially_paid', '100.00', '60.00'), 4000n)).toBeNull();
    expect(paymentRefusal(bill('partially_paid', '100.00', '60.00'), 4001n)).toBe('OVERPAYMENT');
    expect(paymentRefusal(bill('finalized', '100.00'), 0n)).toBe('INVALID_AMOUNT');
    expect(balancePaise(bill('partially_paid', '100.00', '60.50'))).toBe(3950n);
  });

  it('moves to partially paid, then paid', () => {
    expect(statusAfterPayment(10000n, 0n)).toBe('finalized');
    expect(statusAfterPayment(10000n, 1n)).toBe('partially_paid');
    expect(statusAfterPayment(10000n, 10000n)).toBe('paid');
  });

  it('a retried payment must be the same request by the same person', () => {
    const existing = {
      bill_id: 'b1',
      amount: '250.00',
      method: 'upi',
      received_by_user_id: 'u1',
    };
    const same = { billId: 'b1', amountPaise: 25000n, method: 'upi', userId: 'u1' };
    expect(samePaymentRequest(existing, same)).toBe(true);
    expect(samePaymentRequest(existing, { ...same, amountPaise: 25001n })).toBe(false);
    expect(samePaymentRequest(existing, { ...same, billId: 'b2' })).toBe(false);
    expect(samePaymentRequest(existing, { ...same, method: 'cash' })).toBe(false);
    expect(samePaymentRequest(existing, { ...same, userId: 'u2' })).toBe(false);
  });
});

describe('payment methods, deposits and refunds', () => {
  it('supports bank_transfer and insurance_tpa payment modes, reserving insurance_tpa for claim settlement', () => {
    expect(PAYMENT_METHODS).toContain('bank_transfer');
    expect(PAYMENT_METHODS).toContain('insurance_tpa');
    expect(MANUAL_PAYMENT_METHODS).toContain('bank_transfer');
    expect(MANUAL_PAYMENT_METHODS).not.toContain('insurance_tpa');
    expect(paymentBody.safeParse({ amount: '100.00', method: 'insurance_tpa' }).success).toBe(
      false,
    );
    expect(paymentBody.safeParse({ amount: '100.00', method: 'bank_transfer' }).success).toBe(true);
  });

  it('computes net deposit balance and guards deposit application', () => {
    const entries = [
      { entry_type: 'deposit', amount: '5000.00' },
      { entry_type: 'apply', amount: '1500.00' },
      { entry_type: 'refund', amount: '500.00' },
    ];
    expect(depositBalancePaise(entries)).toBe(300000n);
    const openBill = { status: 'finalized', total_amount: '2000.00', paid_amount: '0.00' };
    expect(
      depositApplyRefusal({ bill: openBill, depositBalancePaise: 300000n, amountPaise: 200000n }),
    ).toBeNull();
    expect(
      depositApplyRefusal({ bill: openBill, depositBalancePaise: 100000n, amountPaise: 150000n }),
    ).toBe('INSUFFICIENT_DEPOSIT');
    expect(
      depositApplyRefusal({ bill: openBill, depositBalancePaise: 300000n, amountPaise: 250000n }),
    ).toBe('OVERPAYMENT');
  });

  it('guards refunds against draft/cancelled bills and over-refunding', () => {
    expect(
      refundRefusal({
        bill: { status: 'draft', paid_amount: '0.00' },
        refundedPaise: 0n,
        amountPaise: 100n,
      }),
    ).toBe('BILL_NOT_REFUNDABLE');
    expect(
      refundRefusal({
        bill: { status: 'paid', paid_amount: '1000.00' },
        refundedPaise: 40000n,
        amountPaise: 60001n,
      }),
    ).toBe('REFUND_EXCEEDS_PAID');
    expect(
      refundRefusal({
        bill: { status: 'paid', paid_amount: '1000.00' },
        refundedPaise: 40000n,
        amountPaise: 60000n,
      }),
    ).toBeNull();
  });
});
