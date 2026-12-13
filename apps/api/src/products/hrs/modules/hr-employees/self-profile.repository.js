/**
 * Database access for the employee's own profile (`GET /me/profile`). SQL only; every query is
 * filtered by organization_id and runs inside the caller's withTenant transaction.
 */
export function findOwnProfile(trx, organizationId, employeeId) {
  const sameOrg = (alias, column) =>
    function joinOn() {
      this.on(`${alias}.id`, '=', `e.${column}`).andOn(
        `${alias}.organization_id`,
        '=',
        'e.organization_id',
      );
    };
  return trx('employees as e')
    .leftJoin('branches as b', sameOrg('b', 'branch_id'))
    .leftJoin('departments as d', sameOrg('d', 'department_id'))
    .leftJoin('designations as g', sameOrg('g', 'designation_id'))
    .leftJoin('shifts as s', sameOrg('s', 'shift_id'))
    .leftJoin('employees as m', sameOrg('m', 'reporting_manager_id'))
    .where({ 'e.organization_id': organizationId, 'e.id': employeeId })
    .first(
      // Named columns only: salary, bank and statutory identifiers are never selected here.
      'e.id',
      'e.employee_number',
      'e.full_name',
      'e.mobile_e164',
      'e.email',
      'e.emergency_contact_name',
      'e.emergency_contact_phone',
      'e.branch_id',
      'b.name as branch_name',
      'e.department_id',
      'd.name as department_name',
      'e.designation_id',
      'g.name as designation_name',
      'e.shift_id',
      's.name as shift_name',
      's.start_time as shift_start_time',
      's.end_time as shift_end_time',
      'e.reporting_manager_id',
      'm.full_name as manager_name',
      'e.weekly_off_days',
      'e.employment_type',
      'e.employment_status',
      'e.joining_date',
      'e.exit_date',
    );
}
