import { AppError } from '../../../../core/errors.js';

/**
 * Approved payroll freezes attendance and leave, but only for the days BEFORE the run was approved
 * (in the employee's branch time zone). Owner decision 2026-12-14: a month approved early (e.g. on
 * the 25th) keeps recording attendance for the rest of the month; days that turn out unpaid are
 * listed on the next payroll run for HR (see unpaidAfterApproval in service.js).
 *
 * A run's last locked day is the last frozen date of that approved run for this employee.
 */
function approvedRuns(trx, organizationId, employeeId) {
  return trx('payroll_items as i')
    .join('payroll_runs as r', 'r.id', 'i.payroll_run_id')
    .join('employees as e', 'e.id', 'i.employee_id')
    .join('branches as b', 'b.id', 'e.branch_id')
    .where({
      'i.organization_id': organizationId,
      'i.employee_id': employeeId,
      'r.status': 'approved',
    });
}

// The run's last locked day (the day before approval, or the period end when it was approved after
// the period ended) is on or after the bound date. One plain string: raw SQL takes no interpolation.
const LOCKED_ON_OR_AFTER =
  'least(r.period_end, coalesce((r.approved_at at time zone b.timezone)::date - 1, r.period_end)) >= ?::date';

/** Throws if approved payroll has frozen any date in [start, end] for this employee. */
export async function assertRangeNotPayrollLocked(trx, organizationId, employeeId, start, end) {
  const locked = await approvedRuns(trx, organizationId, employeeId)
    .where('r.period_start', '<=', end)
    .whereRaw(LOCKED_ON_OR_AFTER, [start])
    .first('r.id');
  if (locked) {
    throw new AppError(
      409,
      'PAYROLL_LOCKED',
      'Payroll covering these dates has been approved. Record the correction as an adjustment in the next payroll.',
    );
  }
}

/** Throws if approved payroll has frozen this date for this employee. */
export async function assertNotPayrollLocked(trx, organizationId, employeeId, date) {
  const locked = await approvedRuns(trx, organizationId, employeeId)
    .where('r.period_start', '<=', date)
    .whereRaw(LOCKED_ON_OR_AFTER, [date])
    .first('r.id');
  if (locked) {
    throw new AppError(
      409,
      'PAYROLL_LOCKED',
      'Payroll for this period has been approved. Record the correction as an adjustment in the next payroll.',
    );
  }
}
