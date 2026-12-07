export const PRIORITY_TONE = { low: 'slate', medium: 'brand', high: 'amber', critical: 'red' };
export const TASK_STATUS = {
  pending: { label: 'Pending', tone: 'amber' },
  in_progress: { label: 'In progress', tone: 'brand' },
  on_hold: { label: 'On hold', tone: 'slate' },
  in_review: { label: 'In review', tone: 'amber' },
  completed: { label: 'Completed', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
};

/** Today's date where the user is ('YYYY-MM-DD'): IST in India, not UTC (report B08). */
export const localToday = () => new Date().toLocaleDateString('en-CA');

/** Days from `asOf` to a 'YYYY-MM-DD' deadline (negative when overdue), or null without one. */
export function daysLeft(deadline, asOf = localToday()) {
  if (!deadline) return null;
  const day = (v) => Date.parse(`${String(v).slice(0, 10)}T00:00:00Z`);
  return Math.round((day(deadline) - day(asOf)) / 86_400_000);
}
