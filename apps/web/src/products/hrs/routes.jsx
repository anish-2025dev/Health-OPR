import { EmployeeLoginPage } from '@/features/auth/EmployeeLoginPage';
import { MyAttendancePage } from '@/features/attendance/MyAttendancePage';
import {
  AttendanceDashboardPage,
  AttendanceRegisterPage,
  AttendanceSettingsPage,
  EmployeeAttendancePage,
  RegularizationsPage,
  TeamAttendancePage,
} from '@/features/attendance/AdminAttendancePages';
import {
  MyPayslipsPage,
  PayrollRunPage,
  PayrollRunsPage,
  PayrollSetupPage,
  SalariesPage,
} from '@/features/payroll/PayrollPages';
import { StatutoryPage } from '@/features/payroll/StatutoryPage';
import { MyLeavePage } from '@/features/leave/MyLeavePage';
import { LeaveAdminPage } from '@/features/leave/LeaveAdminPage';
import { EmployeesPage } from '@/features/employees/EmployeesPage';
import { EmployeeFormPage } from '@/features/employees/EmployeeFormPage';
import { ImportEmployeesPage } from '@/features/employees/ImportEmployeesPage';
import { HolidaysPage } from '@/features/org-structure/HolidaysPage';
import { CompanySetupPage } from '@/features/org-structure/CompanySetupPage';
import { MessagesPage, MyMessagesPage } from '@/features/messages/MessagesPages';
import { MyTasksPage, TasksPage } from '@/features/tasks/TasksPages';
import { ClaimsAdminPage, MyClaimsPage } from '@/features/claims/ClaimsPages';
import { LoanPayoutsPage } from '@/features/claims/LoanPages';
import { MyRequestsPage, RequestsAdminPage } from '@/features/requests/RequestsPages';

/**
 * Suntek-HRS pages (plan M6d): each URL and its page component. Who may open a page is its row in
 * the page-permission table (`app/page-permissions.js`); `shell/product-routes.jsx` makes the
 * routes.
 */
export const hrsPages = [
  { path: '/my-attendance', Page: MyAttendancePage },
  { path: '/attendance', Page: AttendanceDashboardPage },
  { path: '/attendance/register', Page: AttendanceRegisterPage },
  { path: '/attendance/settings', Page: AttendanceSettingsPage },
  { path: '/attendance/requests', Page: RegularizationsPage },
  { path: '/attendance/team', Page: TeamAttendancePage },
  { path: '/attendance/employees/:id', Page: EmployeeAttendancePage },
  { path: '/my-payslips', Page: MyPayslipsPage },
  { path: '/payroll', Page: PayrollRunsPage },
  { path: '/payroll/runs', Page: PayrollRunsPage },
  { path: '/payroll/runs/:id', Page: PayrollRunPage },
  { path: '/payroll/salaries', Page: SalariesPage },
  { path: '/payroll/statutory', Page: StatutoryPage },
  { path: '/payroll/setup', Page: PayrollSetupPage },
  { path: '/my-leave', Page: MyLeavePage },
  { path: '/leave', Page: LeaveAdminPage },
  { path: '/employees', Page: EmployeesPage },
  { path: '/employees/import', Page: ImportEmployeesPage },
  { path: '/employees/new', Page: EmployeeFormPage },
  { path: '/employees/:id', Page: EmployeeFormPage },
  { path: '/holidays', Page: HolidaysPage },
  { path: '/company-setup', Page: CompanySetupPage },
  { path: '/messages', Page: MessagesPage },
  { path: '/my-messages', Page: MyMessagesPage },
  { path: '/my-tasks', Page: MyTasksPage },
  { path: '/tasks', Page: TasksPage },
  { path: '/my-claims', Page: MyClaimsPage },
  { path: '/claims', Page: ClaimsAdminPage },
  { path: '/claims/payouts', Page: LoanPayoutsPage },
  { path: '/my-requests', Page: MyRequestsPage },
  { path: '/requests', Page: RequestsAdminPage },
];

/** Pages anyone can open, without signing in first. */
export const hrsPublicPages = [{ path: '/employee-login', Page: EmployeeLoginPage }];
