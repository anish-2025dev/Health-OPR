/** Formats a UTC timestamp in the organization's timezone (data is stored in UTC). */
export function formatDateTime(value, timeZone = 'Asia/Kolkata') {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value));
}

/** The word for a count: `noun(1, 'day')` is "day", `noun(3, 'day')` "days" (no "day(s)"). */
export const noun = (n, one, many = `${one}s`) => (Number(n) === 1 ? one : many);

/** A count with its word: "1 day", "3 days", "2 batches" (`plural(2, 'batch', 'batches')`). */
export const plural = (n, one, many) => `${n} ${noun(n, one, many)}`;
