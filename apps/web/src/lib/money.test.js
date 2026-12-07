import { describe, expect, it } from 'vitest';
import { inrPaise, paiseToRupees, rupeesToPaise } from './money';
import { daysLeft } from '@/features/tasks/format';

describe('money in paise (no floats)', () => {
  it('converts typed rupees to paise strings', () => {
    expect(rupeesToPaise('45000')).toBe('4500000');
    expect(rupeesToPaise('45000.5')).toBe('4500050');
    expect(rupeesToPaise('45,000.05')).toBe('4500005');
    expect(rupeesToPaise(' 0.10 ')).toBe('10');
    expect(rupeesToPaise('0')).toBe('0');
    // 0.1 + 0.2 style float errors can't happen: this is string arithmetic.
    expect(rupeesToPaise('1234567890123.99')).toBe('123456789012399');
  });

  it('rejects anything that is not a plain amount', () => {
    for (const bad of ['', 'abc', '-5', '1.234', '1e5', '₹100', '1.2.3']) {
      expect(rupeesToPaise(bad)).toBeNull();
    }
  });

  it('formats paise as rupees with Indian grouping', () => {
    expect(paiseToRupees('5')).toBe('0.05');
    expect(paiseToRupees('4500050')).toBe('45000.50');
    expect(inrPaise('1234567800')).toBe('₹1,23,45,678');
    expect(inrPaise('1234567850')).toBe('₹1,23,45,678.50');
    expect(inrPaise('0')).toBe('₹0');
    expect(inrPaise(null)).toBe('—');
  });
});

describe('task deadlines', () => {
  it('counts days to the deadline, negative when overdue', () => {
    expect(daysLeft('2026-11-25', '2026-11-21')).toBe(4);
    expect(daysLeft('2026-11-21', '2026-11-21')).toBe(0);
    expect(daysLeft('2026-11-19', '2026-11-21')).toBe(-2);
    expect(daysLeft(null, '2026-11-21')).toBeNull();
  });
});
