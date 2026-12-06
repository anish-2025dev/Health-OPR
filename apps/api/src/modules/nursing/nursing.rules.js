/**
 * Nursing station rules, pure so they are unit-tested without a database (HMS P6).
 *
 * VITALS lists the readings a nurse records, their unit and the INPUT bounds that reject obvious
 * typing errors (e.g. a pulse of 0–300). These bounds are not clinical thresholds. When a reading
 * counts as low or high is decided only by the organization's own alert ranges
 * (`vital_alert_ranges`, set by its clinical team); with no range a reading is not flagged. No
 * early-warning score is computed.
 */
export const VITALS = Object.freeze([
  {
    key: 'temperature',
    field: 'temperatureC',
    column: 'temperature_c',
    label: 'Temperature',
    unit: '°C',
    min: '25',
    max: '45',
    decimals: 1,
  },
  {
    key: 'pulse',
    field: 'pulse',
    column: 'pulse_bpm',
    label: 'Pulse',
    unit: '/min',
    min: '0',
    max: '300',
    decimals: 0,
  },
  {
    key: 'resp_rate',
    field: 'respRate',
    column: 'resp_rate',
    label: 'Respiratory rate',
    unit: '/min',
    min: '0',
    max: '80',
    decimals: 0,
  },
  {
    key: 'bp_systolic',
    field: 'bpSystolic',
    column: 'bp_systolic',
    label: 'BP systolic',
    unit: 'mmHg',
    min: '0',
    max: '300',
    decimals: 0,
  },
  {
    key: 'bp_diastolic',
    field: 'bpDiastolic',
    column: 'bp_diastolic',
    label: 'BP diastolic',
    unit: 'mmHg',
    min: '0',
    max: '250',
    decimals: 0,
  },
  {
    key: 'spo2',
    field: 'spo2',
    column: 'spo2_pct',
    label: 'SpO2',
    unit: '%',
    min: '0',
    max: '100',
    decimals: 0,
  },
  {
    key: 'pain_score',
    field: 'painScore',
    column: 'pain_score',
    label: 'Pain score',
    unit: '0–10',
    min: '0',
    max: '10',
    decimals: 0,
  },
  {
    key: 'blood_sugar',
    field: 'bloodSugar',
    column: 'blood_sugar_mg_dl',
    label: 'Blood sugar',
    unit: 'mg/dL',
    min: '0',
    max: '2000',
    decimals: 0,
  },
]);
export const VITAL_KEYS = Object.freeze(VITALS.map((v) => v.key));
export const vitalByKey = (key) => VITALS.find((v) => v.key === key);

/** Intake and output in millilitres (input bounds only; never flagged). */
export const FLUIDS = Object.freeze([
  { field: 'intakeMl', column: 'intake_ml', label: 'Intake', unit: 'ml', min: '0', max: '20000' },
  { field: 'outputMl', column: 'output_ml', label: 'Output', unit: 'ml', min: '0', max: '20000' },
]);

const DECIMAL = /^-?\d{1,6}(\.\d)?$/;

/** "37.8" -> 378 (tenths, exact integers; never float comparison). Throws on anything else. */
export function tenths(x) {
  const s = String(x).trim();
  if (!DECIMAL.test(s)) throw new Error(`not a number: ${s}`);
  const neg = s.startsWith('-');
  const [whole, frac = '0'] = s.replace('-', '').split('.');
  const n = Number(whole) * 10 + Number(frac);
  return neg ? -n : n;
}
export const isDecimal = (x) => DECIMAL.test(String(x).trim());

const present = (x) => x !== null && x !== undefined && x !== '';

/**
 * The flag of one reading against the organization's range for that vital: 'low' below `low`,
 * 'high' above `high`, 'normal' inside (bounds included), null when there is no reading or no
 * range.
 */
export function vitalFlag(value, range) {
  if (!present(value) || !range) return null;
  const hasLow = present(range.low);
  const hasHigh = present(range.high);
  if (!hasLow && !hasHigh) return null;
  const v = tenths(value);
  if (hasLow && v < tenths(range.low)) return 'low';
  if (hasHigh && v > tenths(range.high)) return 'high';
  return 'normal';
}

export const isAlert = (flag) => flag === 'low' || flag === 'high';

/**
 * Flags for every recorded vital of one observation row (database columns), keyed by vital key,
 * plus the number of readings outside their range. `ranges` is a Map or object vital key -> range.
 */
export function flagsFor(row, ranges) {
  const get = (k) => (ranges instanceof Map ? ranges.get(k) : ranges?.[k]);
  const flags = {};
  let alerts = 0;
  for (const v of VITALS) {
    const value = row[v.column];
    if (!present(value)) continue;
    const flag = vitalFlag(value, get(v.key));
    flags[v.key] = flag;
    if (isAlert(flag)) alerts += 1;
  }
  return { flags, alerts };
}

/**
 * Checks a range a manager sets for one vital: both ends inside the input bounds, low <= high.
 * Returns null or a sentence for the person.
 */
export function rangeProblem(vital, low, high) {
  const v = vitalByKey(vital);
  if (!v) return 'Unknown vital sign';
  for (const [name, x] of [
    ['low', low],
    ['high', high],
  ]) {
    if (!present(x)) continue;
    if (!isDecimal(x)) return `${v.label}: the ${name} end is not a number`;
    if (v.decimals === 0 && String(x).includes('.') && !/\.0$/.test(String(x))) {
      return `${v.label}: whole numbers only`;
    }
    if (tenths(x) < tenths(v.min) || tenths(x) > tenths(v.max)) {
      return `${v.label}: the ${name} end must be between ${v.min} and ${v.max}`;
    }
  }
  if (present(low) && present(high) && tenths(low) > tenths(high)) {
    return `${v.label}: the low end is above the high end`;
  }
  return null;
}

/**
 * A retry with the same Idempotency-Key must be the same request: the same person, the same
 * admission (new readings) or the same corrected reading (corrections).
 */
export function sameObservationRequest(existing, expected) {
  return (
    (expected.admissionId === undefined || existing.admission_id === expected.admissionId) &&
    existing.recorded_by_user_id === expected.userId &&
    (existing.corrects_id ?? null) === (expected.correctsId ?? null)
  );
}
