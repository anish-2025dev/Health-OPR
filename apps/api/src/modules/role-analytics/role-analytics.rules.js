/**
 * Pure rules of the role analytics dashboards (hospital product), unit-tested without a database.
 */

/** Diagnostic order statuses in workflow order; the first four are still open. */
export const DIAGNOSTIC_STATUSES = Object.freeze([
  'ordered',
  'sample_collected',
  'in_progress',
  'resulted',
  'released',
  'cancelled',
]);

/** Every status with its count (0 when absent), in workflow order. */
export function countsByStatus(rows) {
  const counts = Object.fromEntries(DIAGNOSTIC_STATUSES.map((s) => [s, 0]));
  for (const r of rows) if (r.status in counts) counts[r.status] = Number(r.n);
  return counts;
}

/** Nursing shifts in display order (local time: 06–14, 14–22, 22–06). */
export const SHIFTS = Object.freeze(['morning', 'evening', 'night']);

/** Readings per shift, every shift present (0 when none). */
export function byShift(rows) {
  const out = Object.fromEntries(SHIFTS.map((s) => [s, 0]));
  for (const r of rows) if (r.shift in out) out[r.shift] = Number(r.readings);
  return out;
}

/** Payment methods in display order. */
export const PAYMENT_METHODS = Object.freeze(['cash', 'card', 'upi', 'other']);

/** Collections by method, every method present (paise strings, '0' when none). */
export function byMethod(rows) {
  return PAYMENT_METHODS.map((method) => {
    const r = rows.find((x) => x.method === method);
    return {
      method,
      payments: r ? Number(r.payments) : 0,
      amountPaise: r ? BigInt(r.amount).toString() : '0',
    };
  });
}

/** Seconds (SQL numeric, may be a string or null) -> hours with one decimal, or null. */
export function hoursFromSeconds(seconds) {
  if (seconds === null || seconds === undefined) return null;
  return Math.round(Number(seconds) / 360) / 10;
}

/** Minutes (SQL numeric or null) -> whole minutes, or null. */
export const wholeMinutes = (v) => (v === null || v === undefined ? null : Math.round(Number(v)));

/**
 * The generate_series bounds of an occupancy series: the step and the start of the last bucket,
 * both local timestamps.
 */
export function seriesStep(r) {
  if (r.bucket === 'hour') return { step: '1 hour', last: `${r.to} 23:00` };
  if (r.bucket === 'day') return { step: '1 day', last: `${r.to} 00:00` };
  return { step: '1 month', last: `${r.to.slice(0, 7)}-01 00:00` };
}
