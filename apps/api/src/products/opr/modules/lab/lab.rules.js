/**
 * Lab and radiology rules, pure so they are unit-tested without a database.
 *
 * Status machine (HMS P5):
 *   lab:       ordered -> sample_collected -> in_progress -> resulted -> released
 *   radiology: ordered -> in_progress -> resulted -> released   (no sample)
 *   cancel:    only while `ordered` (before a sample is taken or a scan started)
 * `resulted` may be entered again (corrections) until it is released. `released` and `cancelled`
 * are final: a released result never changes (a correction is a new order).
 */
export const TEST_KINDS = Object.freeze(['lab', 'radiology']);
export const MODALITIES = Object.freeze(['xray', 'ultrasound', 'ct', 'mri', 'other']);
export const PRIORITIES = Object.freeze(['routine', 'urgent']);
export const ORDER_STATUSES = Object.freeze([
  'ordered',
  'sample_collected',
  'in_progress',
  'resulted',
  'released',
  'cancelled',
]);
export const FINAL_STATUSES = Object.freeze(['released', 'cancelled']);
/** Statuses still in the laboratory's hands (the worklist). */
export const OPEN_STATUSES = Object.freeze([
  'ordered',
  'sample_collected',
  'in_progress',
  'resulted',
]);

/** action -> { kind: [from statuses], to } */
const ACTIONS = Object.freeze({
  collect: { from: { lab: ['ordered'], radiology: [] }, to: 'sample_collected' },
  start: { from: { lab: ['sample_collected'], radiology: ['ordered'] }, to: 'in_progress' },
  result: {
    from: { lab: ['in_progress', 'resulted'], radiology: ['in_progress', 'resulted'] },
    to: 'resulted',
  },
  release: { from: { lab: ['resulted'], radiology: ['resulted'] }, to: 'released' },
  cancel: { from: { lab: ['ordered'], radiology: ['ordered'] }, to: 'cancelled' },
});
export const ORDER_ACTIONS = Object.freeze(Object.keys(ACTIONS));

/** The status after `action` on an order of `kind` in `status`, or null when not allowed. */
export function nextStatus(kind, status, action) {
  const rule = ACTIONS[action];
  if (!rule || !rule.from[kind]) return null;
  return rule.from[kind].includes(status) ? rule.to : null;
}

/** The actions possible now (for the screen; the API checks again). */
export const allowedActions = (kind, status) =>
  ORDER_ACTIONS.filter((a) => nextStatus(kind, status, a) !== null);

/** Why an action is refused, in words. */
export function refusal(kind, status, action) {
  if (status === 'released') return 'This result is released and can no longer change';
  if (status === 'cancelled') return 'This order is cancelled';
  if (action === 'collect' && kind === 'radiology') return 'Radiology orders take no sample';
  if (action === 'cancel') {
    return 'Only an order whose sample is not yet collected (or scan not started) can be cancelled';
  }
  if (action === 'release') return 'Enter the result before releasing it';
  if (action === 'result') {
    return kind === 'lab'
      ? 'Collect the sample and start the test before entering results'
      : 'Start the study before entering the report';
  }
  if (action === 'start' && kind === 'lab') return 'Collect the sample first';
  return `Not possible while the order is ${status.replace('_', ' ')}`;
}

/** A plain decimal as typed ("5.2", "-1", "140"), never exponent or locale formats. */
const NUMBER = /^-?\d{1,10}(\.\d{1,4})?$/;
export const isNumericValue = (v) => NUMBER.test(String(v).trim());

/**
 * The flag of one numeric value against a parameter's range (strings or numbers; compared as
 * scaled integers so 0.1 + 0.2 style float errors never decide a flag). 'low' or 'high' outside
 * the range, 'normal' inside (bounds included), null when the parameter has no range.
 */
export function rangeFlag(value, refLow, refHigh) {
  const has = (x) => x !== null && x !== undefined && x !== '';
  if (!has(refLow) && !has(refHigh)) return null;
  const v = scaled(value);
  if (has(refLow) && v < scaled(refLow)) return 'low';
  if (has(refHigh) && v > scaled(refHigh)) return 'high';
  return 'normal';
}

/** "12.5" -> 125000n (four decimals). Throws on anything that is not a plain decimal. */
export function scaled(x) {
  const s = String(x).trim();
  if (!NUMBER.test(s)) throw new Error(`not a number: ${s}`);
  const neg = s.startsWith('-');
  const [whole, frac = ''] = s.replace('-', '').split('.');
  const digits = BigInt(whole + frac.slice(0, 4).padEnd(4, '0'));
  return neg ? -digits : digits;
}

/**
 * Checks lab values against the test's parameters and computes each flag. `values` is
 * [{ parameterId, value, abnormal? }]. Every parameter needs a value; numeric parameters need a
 * number. Text values are flagged 'abnormal' only when the person marks them so.
 * Returns { rows } or { error } (a sentence for the person).
 */
export function evaluateValues(parameters, values) {
  const byId = new Map(values.map((v) => [v.parameterId, v]));
  if (byId.size !== values.length) return { error: 'Each parameter can be entered only once' };
  const known = new Set(parameters.map((p) => p.id));
  if (values.some((v) => !known.has(v.parameterId))) {
    return { error: 'A value was sent for a parameter this test does not have' };
  }
  const rows = [];
  for (const p of [...parameters].sort((a, b) => a.position - b.position)) {
    const entry = byId.get(p.id);
    const text =
      entry?.value === undefined || entry?.value === null ? '' : String(entry.value).trim();
    if (!text) return { error: `Enter a value for ${p.name}` };
    if (text.length > 60) return { error: `The value for ${p.name} is too long` };
    let numeric = null;
    let flag = null;
    if (p.value_type === 'numeric') {
      if (!isNumericValue(text)) return { error: `Enter a number for ${p.name}` };
      numeric = text;
      flag = rangeFlag(text, p.ref_low, p.ref_high);
      if (flag === null && entry.abnormal === true) flag = 'abnormal';
    } else if (entry.abnormal === true) {
      flag = 'abnormal';
    } else if (entry.abnormal === false) {
      flag = 'normal';
    }
    rows.push({ parameter: p, valueText: text, valueNumeric: numeric, flag });
  }
  return { rows };
}

export const isAbnormal = (flag) => flag === 'low' || flag === 'high' || flag === 'abnormal';

/** A retry with the same Idempotency-Key must order the same tests for the same patient. */
export function sameOrderRequest(existing, expected) {
  if (!existing.length) return false;
  const tests = new Set(existing.map((o) => o.test_id));
  return (
    existing.every(
      (o) => o.patient_id === expected.patientId && o.ordered_by_user_id === expected.userId,
    ) &&
    tests.size === expected.testIds.length &&
    expected.testIds.every((t) => tests.has(t))
  );
}
