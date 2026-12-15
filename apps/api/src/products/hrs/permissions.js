import { SHARED_PERMISSIONS } from '../../shared/staff-access/shared-permissions.js';

/**
 * Suntek-HRS permissions and roles (plan M2b, P5). Names are globally unique across products; the
 * combined catalog (`src/products/roles.js`) refuses a duplicate. HRS roles hold shared and HRS
 * permissions only, never patient permissions (spec).
 */
export const permissions = Object.freeze({
  // Phase 8: organization structure and employees
  ORG_STRUCTURE_MANAGE: 'org_structure.manage', // departments, designations, shifts, holidays
  EMPLOYEES_READ: 'employees.read',
  EMPLOYEES_MANAGE: 'employees.manage',
  // Phase 9a: attendance. (Employees always see their own attendance through their employee link,
  // and reporting managers see their direct reports; neither needs these permissions.)
  ATTENDANCE_READ: 'attendance.read',
  ATTENDANCE_MANAGE: 'attendance.manage',
  // Phase 9b: leave. Employees manage their own leave via their employee link; reporting managers
  // approve their direct reports.
  LEAVE_READ: 'leave.read',
  LEAVE_MANAGE: 'leave.manage',
  // Phase 10: payroll. Approving payroll and recording payments are deliberately separate.
  PAYROLL_READ: 'payroll.read',
  PAYROLL_MANAGE: 'payroll.manage', // components, structures, policies, runs, adjustments
  PAYROLL_APPROVE: 'payroll.approve', // approve (finalize) a run
  PAYROLL_PAY: 'payroll.pay', // record payment status
  // Task Management System
  TASKS_READ: 'tasks.read',
  TASKS_MANAGE: 'tasks.manage',
  // Employee Financial Claims & Loans
  CLAIMS_READ: 'claims.read',
  CLAIMS_MANAGE: 'claims.manage',
  CLAIMS_AUDIT: 'claims.audit',
  // Finance: sees approved loans/advances only and records the payout (OD-8; never decides).
  CLAIMS_DISBURSE: 'claims.disburse',
  // Shift change & Profile update requests
  SHIFT_REQUESTS_READ: 'shift_requests.read',
  SHIFT_REQUESTS_MANAGE: 'shift_requests.manage',
  PROFILE_REQUESTS_READ: 'profile_requests.read',
  PROFILE_REQUESTS_MANAGE: 'profile_requests.manage',
});

const P = { ...SHARED_PERMISSIONS, ...permissions };

/** HRS powers only an organization owner has: approving (finalizing) payroll. */
export const ownerOnly = Object.freeze([permissions.PAYROLL_APPROVE]);

/**
 * Roles that must be limited to one or more branches. A payroll manager never works on another
 * branch's or the whole organization's payroll (owner decision 2026-12-09); organization-wide
 * payroll is the owner's or an admin's. A global payroll role may be added later.
 */
export const branchOnlyRoles = Object.freeze(['payroll_manager']);

export const roles = Object.freeze({
  // Owner decision D1 (2026-12-15): HR managers see salaries and download payslips (payroll.read).
  // Preparing, approving and paying payroll stay with payroll managers and the owner.
  hr_manager: {
    label: 'HR manager',
    permissions: [
      P.BRANCHES_READ,
      P.USERS_READ,
      P.HOLIDAYS_READ,
      P.ORG_STRUCTURE_MANAGE,
      P.EMPLOYEES_READ,
      P.EMPLOYEES_MANAGE,
      P.ATTENDANCE_READ,
      P.ATTENDANCE_MANAGE,
      P.LEAVE_READ,
      P.LEAVE_MANAGE,
      P.PAYROLL_READ,
      P.TASKS_READ,
      P.TASKS_MANAGE,
      P.CLAIMS_READ,
      P.CLAIMS_MANAGE,
      P.SHIFT_REQUESTS_READ,
      P.SHIFT_REQUESTS_MANAGE,
      P.PROFILE_REQUESTS_READ,
      P.PROFILE_REQUESTS_MANAGE,
    ],
  },
  // Payroll managers prepare payroll and record payments; an owner/admin approves it.
  payroll_manager: {
    label: 'Payroll manager',
    permissions: [
      P.BRANCHES_READ,
      P.HOLIDAYS_READ,
      P.EMPLOYEES_READ,
      P.ATTENDANCE_READ,
      P.LEAVE_READ,
      P.PAYROLL_READ,
      P.PAYROLL_MANAGE,
      P.PAYROLL_PAY,
    ],
  },
  // Department managers see and approve their direct reports through the employee reporting line.
  // Owner decision 2026-11-22 (Q-11): department managers see tasks and shift requests of their OWN
  // department (the department of the employee record linked to their login) and their own reports,
  // not the whole branch. That scope is `auth.departmentScope`, applied in the task and shift-request
  // services; the role itself holds no org-wide task or shift-request permission.
  department_manager: {
    label: 'Department manager',
    permissions: [P.BRANCHES_READ, P.HOLIDAYS_READ],
  },
  // Team Leader role (SRS §2). Owner decision 2026-11-22: team leaders see ONLY their own team.
  // They hold no organization-wide task or shift permissions; their tasks, shift requests,
  // attendance and leave approvals come from the reporting line (people whose reporting manager is
  // the team leader's linked employee record). Wider access needs an explicit, scoped, audited
  // delegation (not built yet).
  team_leader: {
    label: 'Team leader',
    permissions: [P.BRANCHES_READ, P.HOLIDAYS_READ],
  },
  // Finance (owner decision 2026-11-21): records when approved loans/advances are paid out. Sees no
  // unapproved requests, HR files, payroll or patient data, and cannot change HR decisions.
  // Owner decision D2 (2026-12-15): plus money totals, read-only (finance.totals).
  finance_manager: { label: 'Finance', permissions: [P.CLAIMS_DISBURSE, P.FINANCE_TOTALS] },
  employee: { label: 'Employee', permissions: [P.HOLIDAYS_READ] },
});
