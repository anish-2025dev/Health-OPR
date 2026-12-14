import { describe, expect, it } from 'vitest';
import { noun, plural } from './format';

describe('counts read as words (review: no "day(s)")', () => {
  it('uses the singular only for exactly one', () => {
    expect(plural(1, 'day')).toBe('1 day');
    expect(plural(0, 'day')).toBe('0 days');
    expect(plural(3, 'batch', 'batches')).toBe('3 batches');
    expect(plural('1', 'bill')).toBe('1 bill');
    expect(noun(0.5, 'day')).toBe('days');
    expect(noun('1.0', 'day')).toBe('day');
  });
});
