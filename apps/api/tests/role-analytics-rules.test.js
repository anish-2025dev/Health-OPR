import { describe, expect, it } from 'vitest';
import {
  addMonths,
  fillSeries,
  oneDecimal,
  percent,
  resolveRange,
  RANGES,
} from '../src/core/ranges.js';
import {
  byMethod,
  byShift,
  countsByStatus,
  hoursFromSeconds,
  seriesStep,
  wholeMinutes,
} from '../src/products/opr/modules/role-analytics/role-analytics.rules.js';
import { attendanceRate } from '../src/products/hrs/modules/people-analytics/people-analytics.service.js';

describe('reporting ranges (core/ranges.js)', () => {
  it('today is 24 hour buckets of one day', () => {
    const r = resolveRange('today', '2026-12-07');
    expect(r).toMatchObject({
      bucket: 'hour',
      format: 'HH24',
      from: '2026-12-07',
      to: '2026-12-07',
    });
    expect(r.keys).toHaveLength(24);
    expect(r.keys[0]).toBe('00');
    expect(r.keys[23]).toBe('23');
  });

  it('14 days ends today and crosses month and year ends', () => {
    const r = resolveRange('14d', '2027-01-05');
    expect(r).toMatchObject({
      bucket: 'day',
      format: 'YYYY-MM-DD',
      from: '2026-12-23',
      to: '2027-01-05',
    });
    expect(r.keys).toHaveLength(14);
    expect(r.keys[0]).toBe('2026-12-23');
    expect(r.keys.at(-1)).toBe('2027-01-05');
  });

  it('6 months is the current month and the five before, from the 1st', () => {
    const r = resolveRange('6m', '2026-03-31');
    expect(r).toMatchObject({
      bucket: 'month',
      format: 'YYYY-MM',
      from: '2025-10-01',
      to: '2026-03-31',
    });
    expect(r.keys).toEqual(['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03']);
  });

  it('only the three fixed ranges exist (no unbounded period)', () => {
    expect(RANGES).toEqual(['today', '14d', '6m']);
    expect(() => resolveRange('1y', '2026-12-07')).toThrow();
  });

  it('addMonths moves across years without day overflow', () => {
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-11', 3)).toBe('2027-02');
  });

  it('fillSeries returns every key, 0 for missing numbers and "0" for missing paise', () => {
    const rows = [{ bucket: '2026-12-02', seen: 3, paid: '12050' }];
    expect(
      fillSeries(['2026-12-01', '2026-12-02'], rows, ['seen', 'paid'], { text: ['paid'] }),
    ).toEqual([
      { key: '2026-12-01', seen: 0, paid: '0' },
      { key: '2026-12-02', seen: 3, paid: '12050' },
    ]);
  });

  it('paise stay exact past the float limit', () => {
    const rows = [{ bucket: 'a', paid: '900719925474099312' }];
    expect(fillSeries(['a'], rows, ['paid'], { text: ['paid'] })[0].paid).toBe(
      '900719925474099312',
    );
  });

  it('percent has one decimal and is null for an empty whole', () => {
    expect(percent(1, 3)).toBe(33.3);
    expect(percent(2, 3)).toBe(66.7);
    expect(percent(0, 0)).toBeNull();
    expect(percent('5', '20')).toBe(25);
    expect(oneDecimal('12.345')).toBe(12.3);
    expect(oneDecimal(null)).toBeNull();
  });
});

describe('role analytics rules', () => {
  it('counts every diagnostic status in workflow order', () => {
    expect(
      countsByStatus([
        { status: 'released', n: '4' },
        { status: 'unknown', n: 9 },
      ]),
    ).toEqual({
      ordered: 0,
      sample_collected: 0,
      in_progress: 0,
      resulted: 0,
      released: 4,
      cancelled: 0,
    });
  });

  it('readings per shift: every shift present', () => {
    expect(byShift([{ shift: 'night', readings: 2 }])).toEqual({
      morning: 0,
      evening: 0,
      night: 2,
    });
  });

  it('collections by method: every method, paise as strings', () => {
    expect(byMethod([{ method: 'upi', payments: 2, amount: '5050' }])).toEqual([
      { method: 'cash', payments: 0, amountPaise: '0' },
      { method: 'card', payments: 0, amountPaise: '0' },
      { method: 'upi', payments: 2, amountPaise: '5050' },
      { method: 'other', payments: 0, amountPaise: '0' },
    ]);
  });

  it('turnaround hours and consultation minutes', () => {
    expect(hoursFromSeconds(10_800)).toBe(3);
    expect(hoursFromSeconds('5400')).toBe(1.5);
    expect(hoursFromSeconds(null)).toBeNull();
    expect(wholeMinutes('9.6')).toBe(10);
    expect(wholeMinutes(undefined)).toBeNull();
  });

  it('occupancy series bounds follow the bucket', () => {
    expect(seriesStep(resolveRange('today', '2026-12-07'))).toEqual({
      step: '1 hour',
      last: '2026-12-07 23:00',
    });
    expect(seriesStep(resolveRange('14d', '2026-12-07'))).toEqual({
      step: '1 day',
      last: '2026-12-07 00:00',
    });
    expect(seriesStep(resolveRange('6m', '2026-12-07'))).toEqual({
      step: '1 month',
      last: '2026-12-01 00:00',
    });
  });

  it('attendance rate: worked of expected days (leave and week-offs are not expected)', () => {
    expect(attendanceRate({ worked: 18, absent: 1, incomplete: 1 })).toBe(90);
    expect(attendanceRate({ worked: 0, absent: 0, incomplete: 0 })).toBeNull();
  });
});
