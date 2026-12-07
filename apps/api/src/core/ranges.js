/**
 * Reporting ranges for the role analytics dashboards (shared by Suntek-OPR and Suntek-HRS, pure so
 * they are unit-tested without a database).
 *
 * A dashboard asks for one of three fixed ranges, so a caller can never ask for an unbounded
 * period: today by hour, the last 14 days by day, or the last 6 months by month (the current
 * month included). Every bucket key comes back, with 0 where nothing happened, so a chart never
 * skips a day.
 */
import { addDays } from './time.js';

export const RANGES = Object.freeze(['today', '14d', '6m']);
export const DEFAULT_RANGE = '14d';

/** PostgreSQL to_char() format of each bucket (bound as a parameter, never interpolated). */
const FORMATS = Object.freeze({ hour: 'HH24', day: 'YYYY-MM-DD', month: 'YYYY-MM' });

/** 'YYYY-MM' of a 'YYYY-MM-DD' date moved by `n` months. */
export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * The period and buckets of `range` ending `today` ('YYYY-MM-DD' in the organization's time zone).
 * Returns { range, bucket, format, from, to, keys }; `from`/`to` are inclusive calendar dates.
 */
export function resolveRange(range, today) {
  if (!RANGES.includes(range)) throw new Error(`Unknown range: ${range}`);
  if (range === 'today') {
    return {
      range,
      bucket: 'hour',
      format: FORMATS.hour,
      from: today,
      to: today,
      keys: Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')),
    };
  }
  if (range === '14d') {
    const from = addDays(today, -13);
    return {
      range,
      bucket: 'day',
      format: FORMATS.day,
      from,
      to: today,
      keys: Array.from({ length: 14 }, (_, i) => addDays(from, i)),
    };
  }
  const first = addMonths(today.slice(0, 7), -5);
  return {
    range,
    bucket: 'month',
    format: FORMATS.month,
    from: `${first}-01`,
    to: today,
    keys: Array.from({ length: 6 }, (_, i) => addMonths(first, i)),
  };
}

/**
 * Aligns aggregate rows ({ bucket, ...values }) to every key of a range: one object per key with
 * `fields` read from the matching row (numbers, 0 when missing; `text` fields keep strings, '0'
 * when missing, for paise amounts).
 */
export function fillSeries(keys, rows, fields, { text = [] } = {}) {
  const byKey = new Map(rows.map((r) => [String(r.bucket), r]));
  return keys.map((key) => {
    const row = byKey.get(key);
    const out = { key };
    for (const f of fields) {
      const v = row?.[f];
      if (text.includes(f)) out[f] = v == null ? '0' : BigInt(v).toString();
      else out[f] = v == null ? 0 : Number(v);
    }
    return out;
  });
}

/** A share in percent with one decimal (integer arithmetic), or null when the whole is 0. */
export function percent(part, whole) {
  const p = Number(part);
  const w = Number(whole);
  if (!w) return null;
  return Math.round((p * 1000) / w) / 10;
}

/** A number of minutes or hours from SQL (numeric string or null), rounded to one decimal. */
export function oneDecimal(value) {
  if (value === null || value === undefined) return null;
  return Math.round(Number(value) * 10) / 10;
}
