import { describe, expect, it } from 'vitest';
import {
  STORED_STATUSES,
  TRANSITIONS,
  canTransition,
  effectiveStatus,
  hasAccess,
  validateChange,
} from '../src/modules/subscriptions/calc.js';

const NOW = new Date('2026-12-01T10:00:00Z');
const before = '2026-11-01T00:00:00Z';
const after = '2027-01-01T00:00:00Z';

describe('subscription transitions', () => {
  it('allows exactly the documented transitions', () => {
    const allowed = [];
    for (const from of STORED_STATUSES) {
      for (const to of STORED_STATUSES) if (canTransition(from, to)) allowed.push(`${from}>${to}`);
    }
    const expected = [];
    for (const [from, tos] of Object.entries(TRANSITIONS))
      for (const to of tos) expected.push(`${from}>${to}`);
    for (const s of STORED_STATUSES) if (s !== 'none') expected.push(`${s}>${s}`);
    expect(allowed.sort()).toEqual(expected.sort());
  });

  it('treats a missing subscription as none and rejects unknown statuses', () => {
    expect(canTransition(undefined, 'active')).toBe(true);
    expect(canTransition(undefined, 'suspended')).toBe(false);
    expect(canTransition('active', 'expired')).toBe(false);
    expect(canTransition('none', 'none')).toBe(false);
  });

  it('never goes from suspended straight to trial or grace', () => {
    expect(canTransition('suspended', 'trial')).toBe(false);
    expect(canTransition('suspended', 'grace_period')).toBe(false);
  });
});

describe('effective status and access', () => {
  it('no row means none and no access', () => {
    expect(effectiveStatus(null, NOW)).toBe('none');
    expect(hasAccess(effectiveStatus(null, NOW))).toBe(false);
  });

  it('active and trial grant access inside their window only', () => {
    expect(effectiveStatus({ status: 'active', starts_at: before, expires_at: null }, NOW)).toBe(
      'active',
    );
    expect(effectiveStatus({ status: 'active', starts_at: before, expires_at: after }, NOW)).toBe(
      'active',
    );
    expect(effectiveStatus({ status: 'trial', starts_at: before, expires_at: after }, NOW)).toBe(
      'trial',
    );
    expect(hasAccess('active')).toBe(true);
    expect(hasAccess('trial')).toBe(true);
  });

  it('expires exactly at expires_at', () => {
    const sub = { status: 'active', starts_at: before, expires_at: '2026-12-01T10:00:00Z' };
    expect(effectiveStatus(sub, new Date('2026-12-01T09:59:59.999Z'))).toBe('active');
    expect(effectiveStatus(sub, NOW)).toBe('expired');
    expect(hasAccess('expired')).toBe(false);
  });

  it('a future start date is scheduled, without access', () => {
    expect(effectiveStatus({ status: 'active', starts_at: after }, NOW)).toBe('scheduled');
    expect(hasAccess('scheduled')).toBe(false);
  });

  it('suspended, cancelled and grace grant no access (no grace policy defined)', () => {
    for (const status of ['suspended', 'cancelled', 'none']) {
      expect(
        hasAccess(effectiveStatus({ status, starts_at: before, expires_at: after }, NOW)),
      ).toBe(false);
    }
    expect(effectiveStatus({ status: 'grace_period', grace_until: after }, NOW)).toBe(
      'grace_period',
    );
    expect(hasAccess('grace_period')).toBe(false);
    expect(effectiveStatus({ status: 'grace_period', grace_until: before }, NOW)).toBe('expired');
  });
});

describe('change validation', () => {
  it('rejects invalid transitions and dates', () => {
    expect(
      validateChange({ status: 'suspended' }, { status: 'trial', expiresAt: after }, NOW),
    ).toBe('INVALID_TRANSITION');
    expect(
      validateChange(null, { status: 'active', startsAt: after, expiresAt: before }, NOW),
    ).toBe('INVALID_DATES');
    expect(validateChange(null, { status: 'trial' }, NOW)).toBe('TRIAL_NEEDS_EXPIRY');
    expect(
      validateChange({ status: 'active' }, { status: 'grace_period', graceUntil: before }, NOW),
    ).toBe('GRACE_NEEDS_FUTURE_END');
  });

  it('accepts a valid activation, renewal and suspension', () => {
    expect(validateChange(null, { status: 'active', startsAt: before }, NOW)).toBeNull();
    expect(
      validateChange({ status: 'active' }, { status: 'active', expiresAt: after }, NOW),
    ).toBeNull();
    expect(validateChange({ status: 'active' }, { status: 'suspended' }, NOW)).toBeNull();
  });
});
