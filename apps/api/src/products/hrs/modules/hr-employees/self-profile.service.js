import { withTenant } from '../../../../core/db.js';
import { notFound } from '../../../../core/errors.js';
import { findOwnProfile } from './self-profile.repository.js';

/** Shapes the stored row; unmasked mobile because this is the employee's own record. */
function present(e) {
  return {
    id: e.id,
    employeeNumber: e.employee_number,
    fullName: e.full_name,
    mobile: e.mobile_e164,
    email: e.email,
    emergencyContactName: e.emergency_contact_name,
    emergencyContactPhone: e.emergency_contact_phone,
    branch: e.branch_id ? { id: e.branch_id, name: e.branch_name } : null,
    department: e.department_id ? { id: e.department_id, name: e.department_name } : null,
    designation: e.designation_id ? { id: e.designation_id, name: e.designation_name } : null,
    shift: e.shift_id
      ? {
          id: e.shift_id,
          name: e.shift_name,
          startTime: e.shift_start_time,
          endTime: e.shift_end_time,
        }
      : null,
    reportingManager: e.reporting_manager_id ? { name: e.manager_name } : null,
    weeklyOffDays: e.weekly_off_days,
    employmentType: e.employment_type,
    employmentStatus: e.employment_status,
    joiningDate: e.joining_date,
    exitDate: e.exit_date,
  };
}

/**
 * The signed-in employee's own profile. The id always comes from the login (auth context), never
 * from the request, so nobody can read another employee's record here.
 */
export async function getOwnProfile(db, auth) {
  if (!auth.employee) throw notFound('No employee profile linked to this login');
  const orgId = auth.organizationId;
  const row = await withTenant(db, orgId, (trx) => findOwnProfile(trx, orgId, auth.employee.id));
  if (!row) throw notFound('No employee profile linked to this login');
  return present(row);
}
