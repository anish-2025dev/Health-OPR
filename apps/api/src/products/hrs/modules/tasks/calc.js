/**
 * Pure calculation functions for Task Management.
 */

/**
 * Checks if a task is overdue as of `asOfDate` ('YYYY-MM-DD').
 * A task is overdue if status is not 'completed' or 'cancelled', and deadline < asOfDate.
 */
export function isOverdue(task, asOfDate) {
  if (!task.deadline) return false;
  // A task waiting for review is no longer late on the assignee's side.
  if (['completed', 'cancelled', 'in_review'].includes(task.status)) return false;
  return String(task.deadline).slice(0, 10) < asOfDate;
}

/**
 * Computes summary statistics from a list of tasks.
 */
export function summarizeTasks(tasks, asOfDate = new Date().toISOString().slice(0, 10)) {
  const summary = {
    total: tasks.length,
    pending: 0,
    inProgress: 0,
    onHold: 0,
    completed: 0,
    inReview: 0,
    cancelled: 0,
    overdue: 0,
    byPriority: {
      low: 0,
      medium: 0,
      high: 0,
      critical: 0,
    },
  };

  for (const t of tasks) {
    if (t.status === 'pending') summary.pending += 1;
    else if (t.status === 'in_progress') summary.inProgress += 1;
    else if (t.status === 'on_hold') summary.onHold += 1;
    else if (t.status === 'in_review') summary.inReview += 1;
    else if (t.status === 'completed') summary.completed += 1;
    else if (t.status === 'cancelled') summary.cancelled += 1;

    if (t.priority && summary.byPriority[t.priority] !== undefined) {
      summary.byPriority[t.priority] += 1;
    }

    if (isOverdue(t, asOfDate)) {
      summary.overdue += 1;
    }
  }

  return summary;
}

/**
 * Computes workload by employee.
 */
export function summarizeWorkloads(tasks, asOfDate = new Date().toISOString().slice(0, 10)) {
  const byEmp = new Map();
  for (const t of tasks) {
    const id = t.assigned_to_employee_id || 'unassigned';
    const name = t.assigned_to_name || (id === 'unassigned' ? 'Unassigned' : id);
    if (!byEmp.has(id)) {
      byEmp.set(id, {
        employeeId: id === 'unassigned' ? null : id,
        employeeName: name,
        total: 0,
        pending: 0,
        inProgress: 0,
        completed: 0,
        overdue: 0,
      });
    }
    const item = byEmp.get(id);
    item.total += 1;
    if (t.status === 'pending') item.pending += 1;
    else if (t.status === 'in_progress') item.inProgress += 1;
    else if (t.status === 'completed') item.completed += 1;

    if (isOverdue(t, asOfDate)) {
      item.overdue += 1;
    }
  }
  return Array.from(byEmp.values());
}

const day = (v) => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : null);

/**
 * Task date rules (owner request 2026-11-24): a new start date or deadline cannot be before today
 * in the organization's time zone, and the deadline cannot be before the start. When editing, a
 * date that is already stored (and now in the past) may stay as it is; only a changed date is
 * checked against today. Returns an error message, or null when the dates are fine.
 */
export function taskDateError({ startDate, deadline }, today, existing = null) {
  const start = startDate === undefined ? day(existing?.start_date) : day(startDate);
  const due = deadline === undefined ? day(existing?.deadline) : day(deadline);
  const changed = (value, stored) => value !== undefined && day(value) !== day(stored);
  if (startDate && changed(startDate, existing?.start_date) && day(startDate) < today)
    return 'The start date cannot be before today';
  if (deadline && changed(deadline, existing?.deadline) && day(deadline) < today)
    return 'The deadline cannot be before today';
  if (start && due && due < start) return 'The deadline cannot be before the start date';
  return null;
}
