/** Formatting helpers of the role analytics dashboards (no components, so fast refresh works). */
import { inrPaise } from '@/lib/money';

export const RANGE_OPTIONS = [
  ['today', 'Today'],
  ['14d', '14 days'],
  ['6m', '6 months'],
];
export const RANGES = RANGE_OPTIONS.map(([id]) => id);
export const rangeLabel = (range) => RANGE_OPTIONS.find(([id]) => id === range)?.[1] ?? range;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A bucket key as a short axis label: '09' -> '9:00', '2026-12-07' -> '7 Dec', '2026-12' -> 'Dec'. */
export function keyLabel(key) {
  if (/^\d{2}$/.test(key)) return `${Number(key)}:00`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(key))
    return `${Number(key.slice(8))} ${MONTHS[key.slice(5, 7) - 1]}`;
  if (/^\d{4}-\d{2}$/.test(key)) return `${MONTHS[key.slice(5, 7) - 1]} ${key.slice(2, 4)}`;
  return key;
}

/**
 * Hour buckets of today trimmed to the working day: from the first hour with activity (at the
 * latest 08:00) to the last (at the earliest 20:00). Other ranges are returned as they are.
 */
export function trimHours(series, isActive) {
  if (!series.length || !/^\d{2}$/.test(series[0].key)) return series;
  let first = series.findIndex(isActive);
  let last = series.length - 1 - [...series].reverse().findIndex(isActive);
  if (first < 0) [first, last] = [8, 20];
  return series.slice(Math.min(first, 8), Math.max(last, 20) + 1);
}

/** Paise (string) as a whole number of rupees for chart scaling only; text always uses inrPaise. */
export const rupeesForChart = (paise) => Number(BigInt(paise ?? '0') / 100n);

export const sumPaise = (values) => values.reduce((s, v) => s + BigInt(v ?? '0'), 0n).toString();

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The note and chip tone under "Staff in today". Nobody in is not good news, so it is neutral
 * rather than a green "No one late" (review M2).
 */
export const staffInNote = ({ checkedIn, late }) => {
  if (!checkedIn) return { note: 'Nobody checked in yet', tone: 'neutral' };
  if (late) return { note: `${late} late`, tone: 'warn' };
  return { note: 'No one late', tone: 'good' };
};

export { inrPaise };

/**
 * A shorter label for bars that sit side by side: day keys become the day number, with the month
 * on the first bar and on the 1st ('24 Nov', '25', … '1 Dec', '2'). Tooltips keep keyLabel.
 */
export function axisLabel(key, i) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return keyLabel(key);
  return i === 0 || key.endsWith('-01') ? keyLabel(key) : String(Number(key.slice(8)));
}
