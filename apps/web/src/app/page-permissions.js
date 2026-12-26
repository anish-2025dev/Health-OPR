import { canSeeRequests, canSeeTasks } from './access';

/**
 * Page permissions (multi-product plan rule 5, M6a, decision 11).
 *
 * One row per staff page: who may open it (`view`) and the permission of each action on it
 * (`actions`). The guard of a page is the permission its main API call needs: the API is the source
 * of truth, not any one of today's apps. Hiding a page is a convenience; the API enforces the same
 * rules on every request.
 *
 * - `view`: a permission, or a named rule (`RULES`) where the API decides in the handler (employee
 *   self-service, managers, department scope).
 * - `actions`: action → permission. Every `auth.can('…')` in the page's file is listed here or is the
 *   view permission (`page-permissions.test.jsx` checks it).
 * - `views`: a build's view where it must differ (a build without a product's sections).
 * - `builds`: the web builds that have the page: `app` (the combined app that is deployed), `mgt`
 *   (Suntek-HRS only), `ops` (Suntek-OPR only). `paths` gives a build's URL where it differs.
 * - `file`: the page's module, relative to `src/`.
 *
 * Where the three apps differed on 2026-12-11, the row says `decided` with the old guards; the
 * owner approved these choices on 2026-12-12.
 */

const has = (permission) => (a) => a.can(permission);

export const RULES = Object.freeze({
  employee: { text: 'has an employee record', allow: (a) => Boolean(a.me.employee) },
  manager: { text: 'manages employees', allow: (a) => Boolean(a.me.employee?.isManager) },
  attendanceRequests: {
    text: 'attendance.manage or manages employees',
    allow: (a) => a.can('attendance.manage') || Boolean(a.me.employee?.isManager),
  },
  employeeAttendance: {
    text: 'attendance.read or manages employees (the API shows only their own reports)',
    allow: (a) => a.can('attendance.read') || Boolean(a.me.employee?.isManager),
  },
  leaveAdmin: {
    text: 'leave.read or manages employees',
    allow: (a) => a.can('leave.read') || Boolean(a.me.employee?.isManager),
  },
  messagesAdmin: {
    text: 'employees.manage, payroll.manage or manages employees',
    allow: (a) =>
      a.can('employees.manage') || a.can('payroll.manage') || Boolean(a.me.employee?.isManager),
  },
  analytics: {
    text: 'appointments.read, or employees.read and attendance.read',
    allow: (a) =>
      a.can('appointments.read') || (a.can('employees.read') && a.can('attendance.read')),
  },
  tasks: { text: 'tasks.read, manages employees or has a department scope', allow: canSeeTasks },
  requests: {
    text: 'shift_requests.read, profile_requests.read, manages employees or has a department scope',
    allow: canSeeRequests,
  },
  timeline: {
    text: 'patients.read and the clinical module switched on',
    allow: (a) => a.can('patients.read') && a.moduleOn('clinical'),
  },
  workforceAnalytics: {
    text: 'employees.read and attendance.read',
    allow: (a) => a.can('employees.read') && a.can('attendance.read'),
  },
  signedIn: { text: 'any signed-in user', allow: () => true },
});

const HRS = ['app', 'mgt'];
const OPR = ['app', 'ops'];
const ALL = ['app', 'mgt', 'ops'];

export const PAGES = Object.freeze([
  // ----------------------------------------------------------------------------- shared
  {
    path: '/approvals',
    product: null,
    view: 'signedIn',
    builds: ['app'],
    file: 'features/approvals/ApprovalsPage.jsx',
  },
  {
    path: '/branches',
    product: null,
    view: 'branches.read',
    actions: { 'Change a branch (location, radius)': 'branches.manage' },
    builds: ALL,
    file: 'features/branches/BranchesPage.jsx',
    decided: 'app: branches.manage; mgt, ops: branches.read. GET /branches needs branches.read',
  },
  {
    path: '/users',
    product: null,
    view: 'users.read',
    actions: { 'Change roles, deactivate, reset password': 'users.manage' },
    builds: ALL,
    file: 'features/users/UsersPage.jsx',
    decided: 'app: users.manage; mgt, ops: users.read. GET /users needs users.read',
  },
  {
    path: '/audit',
    product: null,
    view: 'audit.read',
    builds: ALL,
    file: 'features/audit/AuditPage.jsx',
  },
  {
    path: '/insights',
    product: null,
    view: 'signedIn',
    actions: { 'People sections': 'employees.read' },
    builds: ALL,
    file: 'features/role-analytics/MyAnalyticsPage.jsx',
  },
  {
    path: '/analytics',
    product: null,
    view: 'analytics',
    actions: {
      'Clinic section': 'appointments.read',
      'Workforce section': 'employees.read',
      'Workforce attendance': 'attendance.read',
    },
    // Each build shows the sections it has: HRS the workforce section, OPR the clinic section.
    views: { mgt: 'workforceAnalytics', ops: 'appointments.read' },
    builds: ALL,
    file: 'features/analytics/AnalyticsPage.jsx',
    decided:
      'app: this rule; mgt: organization.manage, or employees.read and attendance.read; ops: appointments.read. The API needs appointments.read for the clinic section and employees.read and attendance.read for the workforce section',
  },
  {
    path: '/owner',
    product: null,
    view: 'owner.dashboard',
    actions: {
      'Hospital intelligence cards': 'intelligence.read',
      'Claims figures': 'claims.read',
      'Recent activity': 'audit.read',
    },
    builds: HRS,
    file: 'features/analytics/OwnerDashboardPage.jsx',
  },
  {
    // Owner decision D2 (2026-12-15): Finance's read-only money totals.
    path: '/money',
    product: null,
    view: 'finance.totals',
    builds: ['app'],
    file: 'features/analytics/MoneyOverviewPage.jsx',
  },
  {
    path: '/agreements',
    product: null,
    view: 'agreements.manage',
    builds: HRS,
    file: 'features/agreements/AgreementsPage.jsx',
  },
  {
    path: '/account/password',
    product: null,
    view: 'signedIn',
    builds: ALL,
    file: 'features/auth/ChangePasswordPage.jsx',
  },
  {
    path: '/account/profile',
    product: null,
    view: 'signedIn',
    builds: ALL,
    file: 'features/auth/ProfilePage.jsx',
  },

  // ----------------------------------------------------------------------------- Suntek-HRS
  {
    path: '/my-attendance',
    product: 'hrs',
    view: 'employee',
    builds: HRS,
    file: 'features/attendance/MyAttendancePage.jsx',
  },
  {
    path: '/attendance',
    product: 'hrs',
    view: 'attendance.read',
    actions: { 'Correct a day': 'attendance.manage' },
    builds: HRS,
    file: 'features/attendance/AdminAttendancePages.jsx',
  },
  {
    path: '/attendance/register',
    product: 'hrs',
    view: 'attendance.read',
    actions: { 'Correct a day': 'attendance.manage' },
    builds: HRS,
    file: 'features/attendance/AdminAttendancePages.jsx',
  },
  {
    path: '/attendance/settings',
    product: 'hrs',
    view: 'attendance.read',
    actions: { 'Change the attendance policy': 'attendance.manage' },
    builds: HRS,
    file: 'features/attendance/AdminAttendancePages.jsx',
  },
  {
    path: '/attendance/requests',
    paths: { mgt: '/attendance/regularizations' },
    product: 'hrs',
    view: 'attendanceRequests',
    actions: { 'Approve or reject (own reports, or attendance.manage)': 'attendance.manage' },
    builds: HRS,
    file: 'features/attendance/AdminAttendancePages.jsx',
    decided: 'app: this rule; mgt: attendance.read. The API checks in the handler',
  },
  {
    path: '/attendance/team',
    product: 'hrs',
    view: 'manager',
    builds: HRS,
    file: 'features/attendance/AdminAttendancePages.jsx',
  },
  {
    path: '/attendance/employees/:id',
    product: 'hrs',
    view: 'employeeAttendance',
    actions: { 'Correct a day': 'attendance.manage', 'Profile and job link': 'employees.read' },
    builds: HRS,
    file: 'features/attendance/AdminAttendancePages.jsx',
    decided: 'app: no guard; mgt: attendance.read. The API allows attendance.read or the manager',
  },
  {
    path: '/my-payslips',
    product: 'hrs',
    view: 'employee',
    builds: HRS,
    file: 'features/payroll/PayrollPages.jsx',
  },
  {
    path: '/payroll',
    product: 'hrs',
    view: 'payroll.read',
    actions: { 'Start a run, add adjustments': 'payroll.manage' },
    builds: HRS,
    file: 'features/payroll/PayrollPages.jsx',
  },
  {
    path: '/payroll/runs',
    product: 'hrs',
    view: 'payroll.read',
    actions: { 'Start a run, add adjustments': 'payroll.manage' },
    builds: ['mgt'],
    file: 'features/payroll/PayrollPages.jsx',
  },
  {
    path: '/payroll/runs/:id',
    product: 'hrs',
    view: 'payroll.read',
    actions: {
      'Calculate, delete, adjust': 'payroll.manage',
      Approve: 'payroll.approve',
      'Record payments': 'payroll.pay',
    },
    builds: HRS,
    file: 'features/payroll/PayrollPages.jsx',
  },
  {
    path: '/payroll/salaries',
    product: 'hrs',
    view: 'payroll.read',
    actions: { 'Set a salary structure': 'payroll.manage' },
    builds: HRS,
    file: 'features/payroll/PayrollPages.jsx',
    decided: 'app: payroll.read; mgt: payroll.manage. GET /payroll/structures needs payroll.read',
  },
  {
    path: '/payroll/statutory',
    product: 'hrs',
    view: 'payroll.read',
    actions: {
      'Add or change rules, employee statutory details': 'payroll.manage',
      'Approve a rule': 'payroll.approve',
    },
    builds: HRS,
    file: 'features/payroll/StatutoryPage.jsx',
    decided:
      'app: payroll.read; mgt: payroll.manage. GET /payroll/statutory/rules needs payroll.read',
  },
  {
    path: '/payroll/setup',
    product: 'hrs',
    view: 'payroll.read',
    actions: { 'Change settings, components, policies': 'payroll.manage' },
    builds: HRS,
    file: 'features/payroll/PayrollPages.jsx',
    decided: 'app: payroll.read; mgt: payroll.manage. GET /payroll/components needs payroll.read',
  },
  {
    path: '/my-leave',
    product: 'hrs',
    view: 'employee',
    builds: HRS,
    file: 'features/leave/MyLeavePage.jsx',
  },
  {
    path: '/leave',
    product: 'hrs',
    view: 'leaveAdmin',
    actions: { 'All requests': 'leave.read', 'Leave types, balances, decisions': 'leave.manage' },
    builds: HRS,
    file: 'features/leave/LeaveAdminPage.jsx',
  },
  {
    path: '/employees',
    product: 'hrs',
    view: 'employees.read',
    actions: { 'Add or import employees': 'employees.manage' },
    builds: HRS,
    file: 'features/employees/EmployeesPage.jsx',
  },
  {
    path: '/employees/import',
    product: 'hrs',
    view: 'employees.manage',
    builds: HRS,
    file: 'features/employees/ImportEmployeesPage.jsx',
  },
  {
    path: '/employees/new',
    product: 'hrs',
    view: 'employees.manage',
    builds: HRS,
    file: 'features/employees/EmployeeFormPage.jsx',
  },
  {
    path: '/employees/:id',
    product: 'hrs',
    view: 'employees.read',
    actions: {
      'Change the employee': 'employees.manage',
      'Link a staff login': 'users.read',
      'Attendance month link': 'attendance.read',
    },
    builds: HRS,
    file: 'features/employees/EmployeeFormPage.jsx',
    decided:
      'app: employees.read; mgt: employees.manage. GET /hr/employees/:id needs employees.read',
  },
  {
    path: '/holidays',
    product: 'hrs',
    view: 'holidays.read',
    actions: { 'Add or remove holidays': 'org_structure.manage' },
    builds: HRS,
    file: 'features/org-structure/HolidaysPage.jsx',
  },
  {
    path: '/company-setup',
    product: 'hrs',
    view: 'org_structure.manage',
    builds: HRS,
    file: 'features/org-structure/CompanySetupPage.jsx',
  },
  {
    path: '/messages',
    product: 'hrs',
    view: 'messagesAdmin',
    builds: HRS,
    file: 'features/messages/MessagesPages.jsx',
  },
  {
    path: '/my-messages',
    product: 'hrs',
    view: 'employee',
    builds: HRS,
    file: 'features/messages/MessagesPages.jsx',
  },
  {
    path: '/my-tasks',
    product: 'hrs',
    view: 'employee',
    actions: { 'Assign to an employee': 'employees.read' },
    builds: HRS,
    file: 'features/tasks/TasksPages.jsx',
  },
  {
    path: '/tasks',
    product: 'hrs',
    view: 'tasks',
    builds: HRS,
    file: 'features/tasks/TasksPages.jsx',
  },
  {
    path: '/my-claims',
    product: 'hrs',
    view: 'employee',
    builds: HRS,
    file: 'features/claims/ClaimsPages.jsx',
  },
  {
    path: '/claims',
    product: 'hrs',
    view: 'claims.read',
    actions: { 'Decide, repay, loan settings': 'claims.manage' },
    builds: HRS,
    file: 'features/claims/ClaimsPages.jsx',
  },
  {
    path: '/claims/payouts',
    product: 'hrs',
    view: 'claims.disburse',
    builds: HRS,
    file: 'features/claims/LoanPages.jsx',
  },
  {
    path: '/my-requests',
    product: 'hrs',
    view: 'employee',
    builds: HRS,
    file: 'features/requests/RequestsPages.jsx',
  },
  {
    path: '/requests',
    product: 'hrs',
    view: 'requests',
    actions: {
      'Shift requests': 'shift_requests.read',
      'Decide shift requests': 'shift_requests.manage',
      'Profile requests': 'profile_requests.read',
      'Decide profile requests': 'profile_requests.manage',
      'Reset a device': 'employees.manage',
    },
    builds: HRS,
    file: 'features/requests/RequestsPages.jsx',
  },

  // ----------------------------------------------------------------------------- Suntek-OPR
  {
    path: '/clinic',
    product: 'opr',
    view: 'appointments.read',
    actions: { 'Intelligence cards': 'intelligence.read' },
    builds: OPR,
    file: 'features/clinic/QueuePages.jsx',
  },
  {
    path: '/reception',
    product: 'opr',
    view: 'queue.manage',
    actions: {
      'Book, walk in, cancel, close the day': 'appointments.manage',
      'Link to Consultations (doctor)': 'clinical.write',
    },
    builds: OPR,
    file: 'features/clinic/QueuePages.jsx',
  },
  {
    path: '/doctors',
    product: 'opr',
    view: 'appointments.read',
    actions: { 'Schedules and time off': 'doctors.manage', 'Link a staff login': 'users.read' },
    builds: OPR,
    file: 'features/clinic/DoctorsPage.jsx',
  },
  {
    path: '/patients',
    product: 'opr',
    view: 'patients.read',
    actions: { 'Register a patient': 'patients.manage' },
    builds: OPR,
    file: 'features/patients/PatientsPages.jsx',
  },
  {
    path: '/patients/new',
    product: 'opr',
    view: 'patients.manage',
    builds: OPR,
    file: 'features/patients/PatientsPages.jsx',
  },
  {
    path: '/patients/:id',
    product: 'opr',
    view: 'patients.read',
    actions: {
      'Change details, consents, privacy requests': 'patients.manage',
      Visits: 'appointments.read',
      'Book a visit': 'appointments.manage',
      'Billing link': 'billing.read',
      'Lab link': 'lab.read',
      'Admissions link': 'ipd.read',
      'Insurance link': 'insurance.read',
    },
    builds: OPR,
    file: 'features/patients/PatientsPages.jsx',
  },
  {
    path: '/patients/:id/timeline',
    product: 'opr',
    view: 'timeline',
    builds: OPR,
    file: 'features/clinical/PatientTimelinePage.jsx',
  },
  {
    path: '/consultations',
    product: 'opr',
    view: 'clinical.write',
    builds: OPR,
    file: 'features/clinical/ConsultationsPage.jsx',
  },
  {
    path: '/consultations/notes/:id',
    product: 'opr',
    view: 'clinical.read',
    actions: { 'Order lab tests': 'lab.order', 'Prescription stock': 'pharmacy.read' },
    builds: OPR,
    file: 'features/clinical/ConsultationNotePage.jsx',
  },
  {
    path: '/admissions',
    product: 'opr',
    view: 'ipd.read',
    actions: {
      'Admit, transfer, discharge': 'ipd.manage',
      'Ward notes': 'ipd.notes',
      'Doctor list': 'doctors.manage',
      'Branch filter': 'branches.read',
    },
    builds: OPR,
    file: 'features/ipd/AdmissionsPage.jsx',
  },
  {
    path: '/billing',
    product: 'opr',
    view: 'billing.read',
    actions: {
      'Create and change bills': 'billing.manage',
      'Record payments': 'billing.pay',
      'Branch filter': 'branches.read',
      'Admission bills': 'ipd.read',
    },
    builds: OPR,
    file: 'features/billing/BillingPage.jsx',
  },
  {
    path: '/billing/bills/:id',
    product: 'opr',
    view: 'billing.read',
    actions: { 'Change the bill': 'billing.manage', 'Record payments': 'billing.pay' },
    builds: OPR,
    file: 'features/billing/BillingPage.jsx',
  },
  {
    path: '/billing/bills/:id/print',
    product: 'opr',
    view: 'billing.read',
    builds: OPR,
    file: 'features/billing/BillingPage.jsx',
  },
  {
    path: '/billing/tax-rules',
    product: 'opr',
    view: 'billing.read',
    actions: { 'Change tax rules': 'tax_rules.manage' },
    builds: OPR,
    file: 'features/billing/TaxRulesPage.jsx',
  },
  {
    path: '/insurance',
    product: 'opr',
    view: 'insurance.read',
    actions: {
      'Manage claims and payers': 'insurance.manage',
      'Settle paid claims': 'insurance.settle',
      'Branch selection': 'branches.read',
      'Bill selection': 'billing.read',
    },
    builds: OPR,
    file: 'features/insurance/InsurancePage.jsx',
  },
  {
    path: '/insurance/claims/:id',
    product: 'opr',
    view: 'insurance.read',
    actions: {
      'Update claim stage': 'insurance.manage',
      'Settle paid claims': 'insurance.settle',
      'Bill selection': 'billing.read',
    },
    builds: OPR,
    file: 'features/insurance/InsurancePage.jsx',
  },
  {
    path: '/settings/hospital',
    product: 'opr',
    view: 'organization.manage',
    builds: OPR,
    file: 'features/settings/HospitalSettingsPage.jsx',
  },
  {
    path: '/roadmap',
    product: 'opr',
    view: 'signedIn',
    builds: OPR,
    file: 'features/settings/RoadmapPage.jsx',
  },
  {
    path: '/intelligence',
    product: 'opr',
    view: 'intelligence.read',
    builds: OPR,
    file: 'features/intelligence/IntelligencePage.jsx',
  },
  {
    path: '/pharmacy',
    product: 'opr',
    view: 'pharmacy.read',
    actions: {
      Prescriptions: 'prescriptions.read',
      'Branch filter': 'branches.read',
      'Bill links': 'billing.read',
    },
    builds: OPR,
    file: 'features/pharmacy/PharmacyPage.jsx',
  },
  {
    path: '/pharmacy/items/:id',
    product: 'opr',
    view: 'pharmacy.read',
    builds: OPR,
    file: 'features/pharmacy/PharmacyItemPage.jsx',
  },
  {
    path: '/lab',
    product: 'opr',
    view: 'lab.read',
    actions: { 'Branch filter': 'branches.read', 'Bill links': 'billing.read' },
    builds: OPR,
    file: 'features/lab/LabPage.jsx',
  },
  {
    path: '/lab/orders/:id',
    product: 'opr',
    view: 'lab.read',
    actions: { 'Bill link': 'billing.read' },
    builds: OPR,
    file: 'features/lab/LabOrderPage.jsx',
  },
  {
    path: '/nursing',
    product: 'opr',
    view: 'nursing.read',
    builds: OPR,
    file: 'features/nursing/NursingPage.jsx',
  },
  {
    path: '/nursing/admissions/:id',
    product: 'opr',
    view: 'nursing.read',
    builds: OPR,
    file: 'features/nursing/NursingChartPage.jsx',
  },
  {
    path: '/privacy',
    product: 'opr',
    view: 'patients.manage',
    actions: { 'Duplicates, requests, notices, settings': 'privacy.manage' },
    builds: OPR,
    file: 'features/patients/PrivacyPage.jsx',
  },
  {
    path: '/messaging',
    product: 'opr',
    view: 'organization.manage',
    builds: OPR,
    file: 'features/integrations/MessagingPage.jsx',
  },
]);

/** Can this signed-in user open the page? */
/** The page's view rule or permission in a build. */
export const viewIn = (page, build) => page.views?.[build] ?? page.view;

/** Can this signed-in user open the page in this build? */
export const canOpen = (page, auth, build = 'app') => {
  const view = viewIn(page, build);
  return RULES[view] ? RULES[view].allow(auth) : has(view)(auth);
};

/** The page's URL in a build. */
export const pathIn = (page, build) => page.paths?.[build] ?? page.path;
