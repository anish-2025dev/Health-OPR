import { describe, expect, it } from 'vitest';
import {
  daysUntil,
  expiryStatus,
  fefoOrder,
  isExpired,
  planDispense,
  quantityAfter,
  sameDispenseRequest,
  stockLevel,
} from '../src/products/opr/modules/pharmacy/pharmacy.rules.js';

const TODAY = '2026-12-06';
const batch = (id, expiry, qty, receivedAt = '2026-01-01T00:00:00Z') => ({
  id,
  expiry_date: expiry,
  qty_on_hand: qty,
  received_at: receivedAt,
});

describe('expiry', () => {
  it('a batch is expired on its expiry date and after it', () => {
    expect(isExpired(batch('a', '2026-12-05', 1), TODAY)).toBe(true);
    expect(isExpired(batch('a', '2026-12-06', 1), TODAY)).toBe(true);
    expect(isExpired(batch('a', '2026-12-07', 1), TODAY)).toBe(false);
  });

  it('expiring within the window, expired, or fine', () => {
    expect(daysUntil('2027-02-04', TODAY)).toBe(60);
    expect(expiryStatus(batch('a', '2027-02-04', 1), TODAY, 60)).toBe('expiring');
    expect(expiryStatus(batch('a', '2027-02-05', 1), TODAY, 60)).toBe('ok');
    expect(expiryStatus(batch('a', '2026-12-01', 1), TODAY)).toBe('expired');
  });
});

describe('FEFO dispensing plan', () => {
  it('orders by expiry, then by receipt, then by id', () => {
    const order = fefoOrder([
      batch('c', '2027-06-01', 5),
      batch('b', '2027-03-01', 5, '2026-02-01T00:00:00Z'),
      batch('a', '2027-03-01', 5, '2026-01-01T00:00:00Z'),
      batch('d', '2027-03-01', 5, '2026-01-01T00:00:00Z'),
    ]).map((b) => b.id);
    expect(order).toEqual(['a', 'd', 'b', 'c']);
  });

  it('takes the earliest-expiring batch first and spills into the next', () => {
    const { picks, available } = planDispense(
      [batch('late', '2027-09-01', 50), batch('soon', '2027-01-15', 8)],
      12,
      TODAY,
    );
    expect(available).toBe(58);
    expect(picks.map((p) => [p.batch.id, p.qty])).toEqual([
      ['soon', 8],
      ['late', 4],
    ]);
  });

  it('never uses an expired or empty batch, even when it would be enough', () => {
    const { picks } = planDispense(
      [
        batch('expired', '2026-11-30', 100),
        batch('today', TODAY, 100),
        batch('empty', '2027-01-01', 0),
        batch('good', '2027-05-01', 3),
      ],
      3,
      TODAY,
    );
    expect(picks.map((p) => p.batch.id)).toEqual(['good']);
  });

  it('returns no picks when usable stock is short (expired stock does not count)', () => {
    const plan = planDispense(
      [batch('expired', '2026-01-01', 100), batch('good', '2027-05-01', 3)],
      4,
      TODAY,
    );
    expect(plan).toEqual({ picks: null, available: 3 });
  });

  it('refuses a quantity that is not a whole number above zero', () => {
    expect(() => planDispense([], 0, TODAY)).toThrow();
    expect(() => planDispense([], 1.5, TODAY)).toThrow();
  });
});

describe('stock levels and adjustments', () => {
  it('an adjustment never takes a batch below zero', () => {
    expect(quantityAfter(5, -5)).toBe(0);
    expect(quantityAfter(5, -6)).toBeNull();
    expect(quantityAfter(5, 10)).toBe(15);
  });

  it('low means usable quantity below the reorder level', () => {
    expect(stockLevel(0, 10)).toBe('out');
    expect(stockLevel(9, 10)).toBe('low');
    expect(stockLevel(10, 10)).toBe('ok');
    expect(stockLevel(1, 0)).toBe('ok');
  });

  it('an idempotent retry must be the same dispense by the same person', () => {
    const existing = { patient_id: 'p', item_id: 'i', quantity: 2, dispensed_by_user_id: 'u' };
    const same = { patientId: 'p', itemId: 'i', quantity: 2, userId: 'u' };
    expect(sameDispenseRequest(existing, same)).toBe(true);
    expect(sameDispenseRequest(existing, { ...same, quantity: 3 })).toBe(false);
    expect(sameDispenseRequest(existing, { ...same, userId: 'v' })).toBe(false);
  });
});
