/**
 * Hospital intelligence rules, pure so they are unit-tested without a database (HMS P8).
 *
 * The dashboard is read-only: every figure is an aggregate of P2–P7 data. Each section is shown
 * only to a caller holding that module's read permission, so the dashboard never reveals more
 * than the module pages would.
 */
import { addDays } from '../../../../core/time.js';

/** Longest range a caller may ask for, in days (inclusive), as for the clinic analytics. */
export const MAX_RANGE_DAYS = 366;
/** The default period: the last 30 days, today included. */
export const DEFAULT_PERIOD_DAYS = 30;
/** Nursing readings outside the organization's alert ranges are counted over this window. */
export const NURSING_WINDOW_HOURS = 24;

/** Dashboard section -> the module read permission it needs. */
export const SECTIONS = Object.freeze([
  ['ipd', 'ipd.read'],
  ['diagnostics', 'lab.read'],
  ['billing', 'billing.read'],
  ['pharmacy', 'pharmacy.read'],
  ['nursing', 'nursing.read'],
  ['clinical', 'clinical.read'],
]);

/** The sections a caller may see, in display order. `permissions` is a Set (req.auth). */
export const sectionsFor = (permissions) =>
  SECTIONS.filter(([, permission]) => permissions.has(permission)).map(([name]) => name);

/** Days from `from` to `to`, both 'YYYY-MM-DD', counting both ends. */
export function inclusiveDays(from, to) {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000) + 1;
}

/**
 * The reporting period from the optional query dates. Defaults: `to` is today (organization
 * time) and `from` is 29 days before `to`. Returns `{ from, to, days }` or `{ problem }`.
 */
export function resolvePeriod({ from, to } = {}, today) {
  const end = to ?? today;
  const start = from ?? addDays(end, -(DEFAULT_PERIOD_DAYS - 1));
  if (start > end) return { problem: 'The start date is after the end date' };
  const days = inclusiveDays(start, end);
  if (days > MAX_RANGE_DAYS) return { problem: 'Choose a range of up to one year' };
  return { from: start, to: end, days };
}

/**
 * Bed occupancy in percent with one decimal: occupied beds of the beds in service (maintenance
 * beds are out of service). Null when no bed is in service. Integer arithmetic only.
 */
export function occupancyPercent({ total, occupied, maintenance }) {
  const inService = total - maintenance;
  if (inService <= 0) return null;
  return Math.round((occupied * 1000) / inService) / 10;
}

/** Seconds (from SQL, may be a numeric string) -> hours with one decimal, or null. */
export function hoursFromSeconds(seconds) {
  if (seconds === null || seconds === undefined) return null;
  return Math.round(Number(seconds) / 360) / 10;
}

/** Seconds -> days with one decimal, or null. */
export function daysFromSeconds(seconds) {
  if (seconds === null || seconds === undefined) return null;
  return Math.round(Number(seconds) / 8640) / 10;
}

/** A paise amount from SQL (bigint text or null) as a canonical BigInt string. */
export const paise = (value) => BigInt(value ?? 0).toString();

/** Diagnostic order statuses still waiting for a released result. */
export const PENDING_DIAGNOSTIC_STATUSES = Object.freeze([
  'ordered',
  'sample_collected',
  'in_progress',
  'resulted',
]);
export const DIAGNOSTIC_STATUSES = Object.freeze([
  ...PENDING_DIAGNOSTIC_STATUSES,
  'released',
  'cancelled',
]);

/** Every status with its count (0 when absent), in workflow order. */
export function countsByStatus(rows) {
  const counts = Object.fromEntries(DIAGNOSTIC_STATUSES.map((s) => [s, 0]));
  for (const r of rows) if (r.status in counts) counts[r.status] = Number(r.n);
  return counts;
}

/** Bill statuses whose amount counts as billed (finalized; cancelled and drafts never count). */
export const BILLED_STATUSES = Object.freeze(['finalized', 'partially_paid', 'paid']);
/** Bill statuses with money still to collect. */
export const OUTSTANDING_STATUSES = Object.freeze(['finalized', 'partially_paid']);
