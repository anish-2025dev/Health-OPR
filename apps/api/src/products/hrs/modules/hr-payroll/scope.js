import { AppError } from '../../../../core/errors.js';

/**
 * Organization-wide payroll configuration (settings, salary components, policies, statutory rules)
 * applies to every branch, so only an owner or admin may change it (owner decision 2026-12-09).
 * A branch payroll manager still runs payroll for their branches and enrols their employees.
 */
export function orgWidePayroll(req, res, next) {
  if (req.auth.payrollBranchIds === null) return next();
  return next(
    new AppError(
      403,
      'FORBIDDEN',
      'Only an owner or admin can change payroll settings that apply to the whole organization',
    ),
  );
}
