import { forbidden, unauthorized } from '../../core/errors.js';

/**
 * Permission catalog. Later phases add permissions here (patients.*, attendance.*, payroll.*…) and grant
 * them to roles below. The backend is the only place authorization is decided.
 */
export const PERMISSIONS = Object.freeze({
  ORGANIZATION_MANAGE: 'organization.manage',
  BRANCHES_READ: 'branches.read',
  BRANCHES_MANAGE: 'branches.manage',
  USERS_READ: 'users.read',
  USERS_MANAGE: 'users.manage',
  AUDIT_READ: 'audit.read',
  // Phase 8: organization structure and employees
  ORG_STRUCTURE_MANAGE: 'org_structure.manage', // departments, designations, shifts, holidays
  HOLIDAYS_READ: 'holidays.read',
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
  // Phases 3–4: patients (administrative data only; no clinical records) and privacy.
  PATIENTS_READ: 'patients.read',
  PATIENTS_MANAGE: 'patients.manage', // register, edit, link contacts, record consent
  PRIVACY_MANAGE: 'privacy.manage', // privacy notices, duplicate review, data principal requests
  // Phases 5 + 7: doctors, appointments and the queue.
  DOCTORS_MANAGE: 'doctors.manage', // doctor profiles, weekly schedules, time off
  APPOINTMENTS_READ: 'appointments.read',
  APPOINTMENTS_MANAGE: 'appointments.manage', // book, cancel, walk-ins, any queue in branch scope
  QUEUE_MANAGE: 'queue.manage', // check in, call, start, complete (doctors: their own queue only)
  // HMS P2: wards, beds, admissions, transfers and discharge (roadmap §7).
  IPD_READ: 'ipd.read',
  IPD_MANAGE: 'ipd.manage', // admit, transfer, discharge, bed status, add wards and beds
  // Admission notes and discharge summaries are clinical text: clinical staff only, never the
  // front desk (roadmap §7 invariant "Reception never sees clinical notes").
  IPD_NOTES: 'ipd.notes',
  // HMS P3: patient bills and payments. Taking money is separate from preparing the bill.
  BILLING_READ: 'billing.read', // bills, lines, payments and the tax rules in force
  BILLING_MANAGE: 'billing.manage', // open a bill, add/remove lines on a draft, finalize, cancel
  BILLING_PAY: 'billing.pay', // record a payment
  // GST rates are data (owner decision 2026-12-06): only an owner or admin drafts, approves or
  // ends a tax rule.
  TAX_RULES_MANAGE: 'tax_rules.manage',
  // HMS P4: pharmacy stock and dispensing. Dispensing adds a pharmacy charge to the patient's open
  // bill (owner decision 2026-12-06) without needing billing permissions.
  PHARMACY_READ: 'pharmacy.read', // items, batches, stock ledger, alerts, dispenses
  PHARMACY_MANAGE: 'pharmacy.manage', // add/edit items, receive stock, adjust, mark expired
  PHARMACY_DISPENSE: 'pharmacy.dispense', // dispense to a patient (FEFO, billed)
  // HMS P5: lab and radiology. Ordering adds a diagnostic charge to the patient's open bill (owner
  // decision 2026-12-06). Result values, findings and abnormal flags are clinical (lab.results):
  // the front desk orders and follows the status only.
  LAB_READ: 'lab.read', // test catalogue, orders and their status
  LAB_RESULTS: 'lab.results', // result values, abnormal flags, radiology findings
  LAB_ORDER: 'lab.order', // order tests for a patient (billed), cancel before sample collection
  LAB_PROCESS: 'lab.process', // collect the sample, start, enter results
  LAB_RELEASE: 'lab.release', // release a result (final)
  LAB_MANAGE: 'lab.manage', // add and change tests in the catalogue
  // HMS P6: nursing station. Readings and nursing notes are clinical: never the front desk.
  // Alert ranges are the organization's own data, set by its clinical team (nursing.manage).
  NURSING_READ: 'nursing.read', // ward patients, readings, flags, notes, alert ranges
  NURSING_RECORD: 'nursing.record', // record readings and notes, correct a reading (append-only)
  NURSING_MANAGE: 'nursing.manage', // set the vital-sign alert ranges
  // HMS P7: consultation notes and prescriptions. Clinical authorship belongs to doctors: only a
  // doctor writes and signs, and only their own notes (object ownership in the service). Owners,
  // admins, clinic managers and nurses read signed notes; the front desk never does. Pharmacists
  // see signed prescriptions only, never the note text.
  CLINICAL_READ: 'clinical.read', // signed notes, addenda, prescriptions; own drafts
  CLINICAL_WRITE: 'clinical.write', // start a consultation, edit own drafts, add addenda to own notes
  CLINICAL_SIGN: 'clinical.sign', // sign own notes (then immutable)
  PRESCRIPTIONS_READ: 'prescriptions.read', // signed prescriptions (pharmacy), no note text
  // HMS P8: the hospital intelligence dashboard (aggregates only, read-only). Each section of it
  // also needs that module's read permission (ipd.read, lab.read, billing.read, ...).
  INTELLIGENCE_READ: 'intelligence.read',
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
  // Owner only (owner decision 2026-11-24): the money overview, product agreements.
  OWNER_DASHBOARD: 'owner.dashboard',
  AGREEMENTS_MANAGE: 'agreements.manage',
});

/**
 * Powers only an organization owner has. An admin runs the organization (users, branches, setup and
 * every module) but cannot see the owner dashboard, approve payroll or accept agreements.
 */
const OWNER_ONLY = [
  PERMISSIONS.OWNER_DASHBOARD,
  PERMISSIONS.AGREEMENTS_MANAGE,
  PERMISSIONS.PAYROLL_APPROVE,
];

/**
 * Clinical authorship (HMS P7, decided 2026-12-06): writing and signing a consultation note is a
 * doctor's act. An owner or admin reads notes but never writes or signs them, even though they
 * otherwise hold every permission.
 */
export const CLINICIAN_ONLY = Object.freeze([
  PERMISSIONS.CLINICAL_WRITE,
  PERMISSIONS.CLINICAL_SIGN,
]);

const ALL = Object.values(PERMISSIONS);
const P = PERMISSIONS;

/**
 * System roles from the project spec. HR/payroll roles get no patient permissions, and clinic roles get
 * no salary permissions; those permissions arrive in later phases and must respect this split.
 */
export const ROLES = Object.freeze({
  organization_owner: {
    label: 'Organization owner',
    permissions: ALL.filter((p) => !CLINICIAN_ONLY.includes(p)),
  },
  organization_admin: {
    label: 'Organization admin',
    permissions: ALL.filter((p) => !OWNER_ONLY.includes(p) && !CLINICIAN_ONLY.includes(p)),
  },
  clinic_manager: {
    label: 'Clinic manager',
    // Clinic side only (owner decision 2026-11-24): no employee, attendance, leave, task or shift
    // data. USERS_READ only so a doctor profile can be linked to a staff login.
    permissions: [
      P.BRANCHES_READ,
      P.USERS_READ,
      P.HOLIDAYS_READ,
      P.PATIENTS_READ,
      P.PATIENTS_MANAGE,
      P.PRIVACY_MANAGE,
      P.DOCTORS_MANAGE,
      P.APPOINTMENTS_READ,
      P.APPOINTMENTS_MANAGE,
      P.QUEUE_MANAGE,
      P.IPD_READ,
      P.IPD_MANAGE,
      P.IPD_NOTES,
      P.BILLING_READ,
      P.BILLING_MANAGE,
      P.BILLING_PAY,
      P.PHARMACY_READ,
      P.PHARMACY_MANAGE,
      P.PHARMACY_DISPENSE,
      P.LAB_READ,
      P.LAB_RESULTS,
      P.LAB_ORDER,
      P.LAB_PROCESS,
      P.LAB_RELEASE,
      P.LAB_MANAGE,
      P.NURSING_READ,
      P.NURSING_RECORD,
      P.NURSING_MANAGE,
      P.CLINICAL_READ,
      P.PRESCRIPTIONS_READ,
      P.INTELLIGENCE_READ,
    ],
  },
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
  // Clinical/front-desk roles: no employee records (spec: no salary/PF/ESI access by default).
  // HR and payroll roles above get no patient permissions (spec).
  receptionist: {
    label: 'Receptionist',
    permissions: [
      P.BRANCHES_READ,
      P.HOLIDAYS_READ,
      P.PATIENTS_READ,
      P.PATIENTS_MANAGE,
      P.APPOINTMENTS_READ,
      P.APPOINTMENTS_MANAGE,
      P.QUEUE_MANAGE,
      P.IPD_READ,
      P.IPD_MANAGE,
      P.BILLING_READ,
      P.BILLING_MANAGE,
      P.BILLING_PAY,
      // Walk-in tests (owner decision 2026-12-06); status only, never result values.
      P.LAB_READ,
      P.LAB_ORDER,
    ],
  },
  doctor: {
    label: 'Doctor',
    permissions: [
      P.BRANCHES_READ,
      P.HOLIDAYS_READ,
      P.PATIENTS_READ,
      P.APPOINTMENTS_READ,
      P.QUEUE_MANAGE,
      P.IPD_READ,
      P.IPD_MANAGE,
      P.IPD_NOTES,
      P.BILLING_READ,
      P.PHARMACY_READ,
      P.LAB_READ,
      P.LAB_RESULTS,
      P.LAB_ORDER,
      P.NURSING_READ,
      P.CLINICAL_READ,
      P.CLINICAL_WRITE,
      P.CLINICAL_SIGN,
      P.PRESCRIPTIONS_READ,
    ],
  },
  nurse: {
    label: 'Nurse',
    permissions: [
      P.BRANCHES_READ,
      P.HOLIDAYS_READ,
      P.PATIENTS_READ,
      P.APPOINTMENTS_READ,
      P.QUEUE_MANAGE,
      P.IPD_READ,
      P.IPD_NOTES,
      P.PHARMACY_READ,
      P.LAB_READ,
      P.LAB_RESULTS,
      P.NURSING_READ,
      P.NURSING_RECORD,
      P.CLINICAL_READ,
      P.PRESCRIPTIONS_READ,
    ],
  },
  // Pharmacist (HMS P4, migration 36): stock and dispensing. PATIENTS_READ is the minimum needed to
  // find the patient being dispensed to (search and the administrative record; no clinical notes,
  // no appointments, no bills, no HR data).
  pharmacist: {
    label: 'Pharmacist',
    permissions: [
      P.BRANCHES_READ,
      P.HOLIDAYS_READ,
      P.PATIENTS_READ,
      P.PHARMACY_READ,
      P.PHARMACY_MANAGE,
      P.PHARMACY_DISPENSE,
      // Signed prescriptions to dispense (HMS P7); never the consultation note.
      P.PRESCRIPTIONS_READ,
    ],
  },
  // Lab technician (migration 36, permissions HMS P5): collects samples, enters and releases
  // results. Does not order tests (doctors and the front desk do) or change the catalogue.
  // PATIENTS_READ to identify the patient; no bills, appointments or HR data.
  lab_technician: {
    label: 'Lab technician',
    permissions: [
      P.BRANCHES_READ,
      P.HOLIDAYS_READ,
      P.PATIENTS_READ,
      P.LAB_READ,
      P.LAB_RESULTS,
      P.LAB_PROCESS,
      P.LAB_RELEASE,
    ],
  },
  // Finance (owner decision 2026-11-21): records when approved loans/advances are paid out. Sees no
  // unapproved requests, HR files, payroll or patient data, and cannot change HR decisions.
  finance_manager: { label: 'Finance', permissions: [P.CLAIMS_DISBURSE] },
  employee: { label: 'Employee', permissions: [P.HOLIDAYS_READ] },
});

export const ROLE_KEYS = Object.freeze(Object.keys(ROLES));

/** Roles only an organization owner may grant or revoke (an admin cannot create owners or admins). */
export const OWNER_ONLY_ROLES = Object.freeze(['organization_owner', 'organization_admin']);

/** Roles every organization can use, whatever it subscribes to (plan section 5). */
export const SHARED_ROLES = Object.freeze(['organization_owner', 'organization_admin']);

/** The product each other role belongs to (plan section 5). A test checks every role is placed. */
export const ROLE_PRODUCTS = Object.freeze({
  hr_manager: 'SUNTEK_MGT',
  payroll_manager: 'SUNTEK_MGT',
  department_manager: 'SUNTEK_MGT',
  team_leader: 'SUNTEK_MGT',
  finance_manager: 'SUNTEK_MGT',
  employee: 'SUNTEK_MGT',
  clinic_manager: 'SUNTEK_OPS',
  receptionist: 'SUNTEK_OPS',
  doctor: 'SUNTEK_OPS',
  nurse: 'SUNTEK_OPS',
  pharmacist: 'SUNTEK_OPS',
  lab_technician: 'SUNTEK_OPS',
});

/** Is `roleKey` usable by an organization that uses `usedProducts` (a Set of product codes)? */
export const roleInUse = (roleKey, usedProducts) =>
  SHARED_ROLES.includes(roleKey) ||
  (roleKey in ROLE_PRODUCTS && usedProducts.has(ROLE_PRODUCTS[roleKey]));

/**
 * Roles that always cover the whole organization: they cannot be limited to a branch (owner
 * decision 2026-12-09, industry practice: an owner or admin is organization-wide).
 */
export const ORG_WIDE_ROLES = Object.freeze(['organization_owner', 'organization_admin']);

/**
 * Roles that must be limited to one or more branches. A payroll manager never works on another
 * branch's or the whole organization's payroll (owner decision 2026-12-09); organization-wide
 * payroll is the owner's or an admin's. A global payroll role may be added later.
 */
export const BRANCH_ONLY_ROLES = Object.freeze(['payroll_manager']);

/** May `roleKey` be assigned with this branch (null = the whole organization)? */
export const scopeAllowed = (roleKey, branchId) => {
  if (ORG_WIDE_ROLES.includes(roleKey)) return branchId == null;
  if (BRANCH_ONLY_ROLES.includes(roleKey)) return branchId != null;
  return true;
};

/**
 * The assignments that count right now: shared roles and roles whose product the organization uses
 * (finding R1, decision 12), each with a scope its role allows. Others stay stored and grant
 * nothing (an organization-wide payroll manager or a branch-limited admin, until an admin fixes
 * the assignment; a role of an unused product, until re-subscription). Permissions, roles shown,
 * branch scope, payroll scope and department scope all derive from this list.
 */
export const activeAssignments = (assignments, usedProducts) =>
  assignments.filter(
    (a) => roleInUse(a.role_key, usedProducts) && scopeAllowed(a.role_key, a.branch_id),
  );

/**
 * Branches whose payroll the user may see and change: null for the whole organization (owner or
 * admin only), otherwise the branches of their payroll manager roles. Kept apart from the general
 * branch scope, so an organization-wide HR role never widens payroll.
 */
export const payrollScope = (assignments) =>
  assignments.some((a) => ORG_WIDE_ROLES.includes(a.role_key))
    ? null
    : [
        ...new Set(
          assignments.filter((a) => a.role_key === 'payroll_manager').map((a) => a.branch_id),
        ),
      ];

export function permissionsFor(roleKeys) {
  const set = new Set();
  for (const key of roleKeys) for (const p of ROLES[key]?.permissions ?? []) set.add(p);
  return set;
}

export function canAssignRole(actorRoleKeys, roleKey) {
  if (!ROLES[roleKey]) return false;
  if (OWNER_ONLY_ROLES.includes(roleKey)) return actorRoleKeys.includes('organization_owner');
  return true;
}

/** Express middleware: requires an authenticated user holding `permission`. */
export function requirePermission(permission) {
  const guard = (req, res, next) => {
    if (!req.auth) return next(unauthorized());
    if (!req.auth.permissions.has(permission)) return next(forbidden());
    next();
  };
  // Lets the route-authorization test (S-6) see which permission guards each route.
  guard.permission = permission;
  return guard;
}

/** Express middleware: requires ANY of the given permissions. */
export function requireAnyPermission(...permissions) {
  const guard = (req, res, next) => {
    if (!req.auth) return next(unauthorized());
    if (!permissions.some((p) => req.auth.permissions.has(p))) return next(forbidden());
    next();
  };
  guard.anyOf = permissions;
  return guard;
}
