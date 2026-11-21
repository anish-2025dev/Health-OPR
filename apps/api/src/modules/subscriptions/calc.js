/**
 * Subscription state machine and access decision (Suntek Part 2 §7). Pure functions, no I/O.
 *
 * Stored statuses: none, trial, active, grace_period, suspended, cancelled.
 * Effective status adds `expired`, computed from the dates at the moment of the request, so access
 * ends exactly at expires_at without waiting for a job.
 *
 * Access is granted only for `trial` and `active` inside their window. `grace_period` grants NO
 * access until the owner defines a grace policy (Suntek §7.1: a grace period must not silently mean
 * full access). Missing data (no row) means `none`: denied.
 */

export const STORED_STATUSES = [
  'none',
  'trial',
  'active',
  'grace_period',
  'suspended',
  'cancelled',
];

/** Allowed stored-status changes. Same-status updates (extend, renew, change dates) are allowed. */
export const TRANSITIONS = Object.freeze({
  none: ['trial', 'active'],
  trial: ['active', 'suspended', 'cancelled', 'none'],
  active: ['grace_period', 'suspended', 'cancelled', 'none'],
  grace_period: ['active', 'suspended', 'cancelled', 'none'],
  suspended: ['active', 'cancelled', 'none'],
  cancelled: ['trial', 'active', 'none'],
});

export function canTransition(from, to) {
  const current = from ?? 'none';
  if (!STORED_STATUSES.includes(to)) return false;
  if (current === to) return to !== 'none';
  return (TRANSITIONS[current] ?? []).includes(to);
}

const ms = (v) => (v === null || v === undefined ? null : new Date(v).getTime());

/** Effective status at `now`: the stored status, or `expired` once the relevant window has passed. */
export function effectiveStatus(sub, now = new Date()) {
  if (!sub) return 'none';
  const t = ms(now);
  if (sub.status === 'trial' || sub.status === 'active') {
    const starts = ms(sub.starts_at ?? sub.startsAt);
    const expires = ms(sub.expires_at ?? sub.expiresAt);
    if (starts !== null && t < starts) return 'scheduled';
    if (expires !== null && t >= expires) return 'expired';
    return sub.status;
  }
  if (sub.status === 'grace_period') {
    const until = ms(sub.grace_until ?? sub.graceUntil);
    return until !== null && t < until ? 'grace_period' : 'expired';
  }
  return sub.status;
}

/** Whether an effective status lets the organization use the product. */
export function hasAccess(effective) {
  return effective === 'trial' || effective === 'active';
}

/** Validates a requested change; returns an error code or null. */
export function validateChange(current, next, now = new Date()) {
  if (!canTransition(current?.status, next.status)) return 'INVALID_TRANSITION';
  const starts = ms(next.startsAt);
  const expires = ms(next.expiresAt);
  const grace = ms(next.graceUntil);
  if (starts !== null && expires !== null && expires <= starts) return 'INVALID_DATES';
  if (next.status === 'trial' && expires === null) return 'TRIAL_NEEDS_EXPIRY';
  if (next.status === 'grace_period' && (grace === null || grace <= ms(now))) {
    return 'GRACE_NEEDS_FUTURE_END';
  }
  return null;
}
