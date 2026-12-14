/** Date helpers shared by every product (plan M6c). Dates are ISO strings; no float or timezone maths. */

/** Today in India (YYYY-MM-DD). */
export const todayIst = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

/** This month (YYYY-MM). */
export const currentMonth = () => new Date().toISOString().slice(0, 7);

/** "2026-12" -> "December 2026". */
export const monthLabel = (month) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
