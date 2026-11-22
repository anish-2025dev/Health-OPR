/**
 * Pure date/time helpers shared by every product (moved from hr-attendance/calc.js so Suntek-OPR no
 * longer imports Suntek-HRS code; behaviour unchanged). Dates are 'YYYY-MM-DD' strings; times 'HH:MM'.
 */

const partsFormatter = new Map();
function formatterFor(timeZone) {
  if (!partsFormatter.has(timeZone)) {
    partsFormatter.set(
      timeZone,
      new Intl.DateTimeFormat('en-CA', {
        timeZone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    );
  }
  return partsFormatter.get(timeZone);
}

/** Local calendar date (YYYY-MM-DD) and minutes since local midnight for an instant. */
export function localParts(instant, timeZone) {
  const p = Object.fromEntries(
    formatterFor(timeZone)
      .formatToParts(new Date(instant))
      .map((x) => [x.type, x.value]),
  );
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    minutes: Number(p.hour) * 60 + Number(p.minute),
    dayOfWeek: new Date(`${p.year}-${p.month}-${p.day}T00:00:00Z`).getUTCDay(),
  };
}

function offsetMinutes(instantMs, timeZone) {
  const p = localParts(instantMs, timeZone);
  const [y, m, d] = p.date.split('-').map(Number);
  const asUtc = Date.UTC(y, m - 1, d, Math.floor(p.minutes / 60), p.minutes % 60);
  return Math.round((asUtc - Math.floor(instantMs / 60_000) * 60_000) / 60_000);
}

/** Converts a local date + 'HH:MM' in a timezone to a UTC Date. */
export function zonedToUtc(date, hhmm, timeZone) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const first = guess - offsetMinutes(guess, timeZone) * 60_000;
  return new Date(guess - offsetMinutes(first, timeZone) * 60_000);
}

export const addDays = (date, n) => {
  const t = new Date(`${date}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

/** Last calendar day of a 'YYYY-MM' month, as 'YYYY-MM-DD'. */
export const monthEnd = (month) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

export const dayOfWeek = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

export const hhmmToMinutes = (t) => {
  const [h, m] = String(t).slice(0, 5).split(':').map(Number);
  return h * 60 + m;
};

export const minutesToHhmm = (mins) => {
  const m = ((mins % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
