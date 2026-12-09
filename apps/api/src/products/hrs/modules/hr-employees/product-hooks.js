/**
 * Suntek-HRS hooks the shared platform calls through the product registry (plan M2c).
 *
 * - `employeeAuthContext`: the employee record linked to a signed-in login (C2). Staff can also be
 *   employees; `isManager` says whether anyone active reports to them.
 * - `countActiveEmployees`: active and on-notice employees per organization, numbers only, for the
 *   platform console (C6).
 */
const ACTIVE = ['active', 'on_notice'];

export async function employeeAuthContext(trx, { organizationId, userId }) {
  const employee = await trx('employees')
    .where({ organization_id: organizationId, user_id: userId })
    .first('id', 'employee_number', 'full_name', 'branch_id', 'department_id', 'employment_status');
  if (!employee) return { employee: null };
  const directReports = await trx('employees')
    .where({ organization_id: organizationId, reporting_manager_id: employee.id })
    .whereIn('employment_status', ACTIVE)
    .count({ n: '*' })
    .first();
  return {
    employee: {
      id: employee.id,
      employeeNumber: employee.employee_number,
      fullName: employee.full_name,
      branchId: employee.branch_id,
      departmentId: employee.department_id ?? null,
      status: employee.employment_status,
      isManager: Number(directReports.n) > 0,
    },
  };
}

export const countActiveEmployees = (trx) =>
  trx('employees')
    .whereIn('employment_status', ACTIVE)
    .groupBy('organization_id')
    .select('organization_id', trx.raw('count(*)::int AS n'));
