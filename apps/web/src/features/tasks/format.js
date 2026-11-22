export const PRIORITY_TONE = { low: 'slate', medium: 'brand', high: 'amber', critical: 'red' };
export const TASK_STATUS = {
  pending: { label: 'Pending', tone: 'amber' },
  in_progress: { label: 'In progress', tone: 'brand' },
  on_hold: { label: 'On hold', tone: 'slate' },
  in_review: { label: 'In review', tone: 'amber' },
  completed: { label: 'Completed', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
};

/** Days from `asOf` to a 'YYYY-MM-DD' deadline (negative when overdue), or null without one. */
export function daysLeft(deadline, asOf = new Date().toISOString().slice(0, 10)) {
  if (!deadline) return null;
  return Math.round((Date.parse(deadline) - Date.parse(asOf)) / 86_400_000);
}
