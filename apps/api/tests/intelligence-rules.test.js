import { describe, expect, it } from 'vitest';
import {
  MAX_RANGE_DAYS,
  countsByStatus,
  daysFromSeconds,
  hoursFromSeconds,
  inclusiveDays,
  occupancyPercent,
  paise,
  resolvePeriod,
  sectionsFor,
} from '../src/products/opr/modules/intelligence/intelligence.rules.js';
import { ROLES } from '../src/shared/staff-access/permissions.js';

// HMS P8: pure helpers of the hospital intelligence dashboard.
describe('intelligence rules', () => {
  it('shows each section only with its module read permission, in a fixed order', () => {
    expect(sectionsFor(new Set())).toEqual([]);
    expect(sectionsFor(new Set(['billing.read', 'ipd.read']))).toEqual(['ipd', 'billing']);
    expect(sectionsFor(new Set(['lab.read', 'nursing.read', 'clinical.read']))).toEqual([
      'diagnostics',
      'nursing',
      'clinical',
    ]);
    // A clinic manager sees every section.
    expect(sectionsFor(new Set(ROLES.clinic_manager.permissions))).toEqual([
      'ipd',
      'diagnostics',
      'billing',
      'pharmacy',
      'nursing',
      'clinical',
    ]);
  });

  it('only owners, admins and clinic managers hold intelligence.read', () => {
    const holders = Object.entries(ROLES)
      .filter(([, r]) => r.permissions.includes('intelligence.read'))
      .map(([k]) => k)
      .sort();
    expect(holders).toEqual(['clinic_manager', 'organization_admin', 'organization_owner']);
  });

  it('defaults the period to the last 30 days including today', () => {
    expect(resolvePeriod({}, '2026-12-06')).toEqual({
      from: '2026-11-07',
      to: '2026-12-06',
      days: 30,
    });
    expect(resolvePeriod({ to: '2026-03-01' }, '2026-12-06')).toEqual({
      from: '2026-01-31',
      to: '2026-03-01',
      days: 30,
    });
    expect(resolvePeriod({ from: '2026-12-01' }, '2026-12-06')).toEqual({
      from: '2026-12-01',
      to: '2026-12-06',
      days: 6,
    });
  });

  it('refuses a reversed range and caps the range at one year', () => {
    expect(resolvePeriod({ from: '2026-12-07', to: '2026-12-06' }, '2026-12-06').problem).toMatch(
      /after/,
    );
    expect(resolvePeriod({ from: '2025-12-06', to: '2026-12-06' }, 'x')).toMatchObject({
      days: 366,
    });
    expect(MAX_RANGE_DAYS).toBe(366);
    expect(resolvePeriod({ from: '2025-12-05', to: '2026-12-06' }, 'x').problem).toMatch(/year/);
    // Leap years: 2024-01-01..2024-12-31 is 366 days.
    expect(inclusiveDays('2024-01-01', '2024-12-31')).toBe(366);
    expect(inclusiveDays('2026-12-06', '2026-12-06')).toBe(1);
  });

  it('occupancy counts occupied beds of the beds in service', () => {
    expect(occupancyPercent({ total: 12, occupied: 3, maintenance: 0 })).toBe(25);
    expect(occupancyPercent({ total: 10, occupied: 3, maintenance: 1 })).toBe(33.3);
    expect(occupancyPercent({ total: 3, occupied: 2, maintenance: 0 })).toBe(66.7);
    expect(occupancyPercent({ total: 2, occupied: 0, maintenance: 2 })).toBeNull();
    expect(occupancyPercent({ total: 0, occupied: 0, maintenance: 0 })).toBeNull();
  });

  it('converts durations to hours and days with one decimal', () => {
    expect(hoursFromSeconds(null)).toBeNull();
    expect(hoursFromSeconds('5400')).toBe(1.5);
    expect(hoursFromSeconds(7200)).toBe(2);
    expect(daysFromSeconds(undefined)).toBeNull();
    expect(daysFromSeconds(3 * 86400)).toBe(3);
    expect(daysFromSeconds('129600.000000')).toBe(1.5);
  });

  it('keeps paise as exact BigInt strings', () => {
    expect(paise(null)).toBe('0');
    expect(paise('123456789012345')).toBe('123456789012345');
    expect(paise('0')).toBe('0');
  });

  it('lists every diagnostic status, zero when absent', () => {
    expect(
      countsByStatus([
        { status: 'released', n: 2 },
        { status: 'ordered', n: '1' },
      ]),
    ).toEqual({
      ordered: 1,
      sample_collected: 0,
      in_progress: 0,
      resulted: 0,
      released: 2,
      cancelled: 0,
    });
  });
});
