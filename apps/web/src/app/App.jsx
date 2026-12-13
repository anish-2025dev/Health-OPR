import { Navigate, Route, Routes, useLocation } from 'react-router';
import { AgreementsPage } from '@/features/agreements/AgreementsPage';
import { useAuth } from '@/features/auth/auth-context';
import { LoginPage } from '@/features/auth/LoginPage';
import { ChangePasswordPage } from '@/features/auth/ChangePasswordPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { BranchesPage } from '@/features/branches/BranchesPage';
import { UsersPage } from '@/features/users/UsersPage';
import { AuditPage } from '@/features/audit/AuditPage';
import { EmployeesPage } from '@/features/employees/EmployeesPage';
import { EmployeeFormPage } from '@/features/employees/EmployeeFormPage';
import { ImportEmployeesPage } from '@/features/employees/ImportEmployeesPage';
import { HolidaysPage } from '@/features/org-structure/HolidaysPage';
import { CompanySetupPage } from '@/features/org-structure/CompanySetupPage';
import { EmployeeLoginPage } from '@/features/auth/EmployeeLoginPage';
import { MyAttendancePage } from '@/features/attendance/MyAttendancePage';
import { MyLeavePage } from '@/features/leave/MyLeavePage';
import { LeaveAdminPage } from '@/features/leave/LeaveAdminPage';
import {
  MyPayslipsPage,
  PayrollRunPage,
  PayrollRunsPage,
  PayrollSetupPage,
  SalariesPage,
} from '@/features/payroll/PayrollPages';
import { StatutoryPage } from '@/features/payroll/StatutoryPage';
import {
  AttendanceDashboardPage,
  AttendanceRegisterPage,
  AttendanceSettingsPage,
  EmployeeAttendancePage,
  RegularizationsPage,
  TeamAttendancePage,
} from '@/features/attendance/AdminAttendancePages';
import {
  PatientDetailPage,
  PatientsPage,
  RegisterPatientPage,
} from '@/features/patients/PatientsPages';
import { PrivacyPage } from '@/features/patients/PrivacyPage';
import { DoctorsPage } from '@/features/clinic/DoctorsPage';
import { AdmissionsPage } from '@/features/ipd/AdmissionsPage';
import { BillDetailPage, BillPrintPage, BillingPage } from '@/features/billing/BillingPage';
import { TaxRulesPage } from '@/features/billing/TaxRulesPage';
import { PharmacyPage } from '@/features/pharmacy/PharmacyPage';
import { PharmacyItemPage } from '@/features/pharmacy/PharmacyItemPage';
import { LabPage } from '@/features/lab/LabPage';
import { LabOrderPage } from '@/features/lab/LabOrderPage';
import { NursingPage } from '@/features/nursing/NursingPage';
import { NursingChartPage } from '@/features/nursing/NursingChartPage';
import { ConsultationsPage } from '@/features/clinical/ConsultationsPage';
import { ConsultationNotePage } from '@/features/clinical/ConsultationNotePage';
import { PatientTimelinePage } from '@/features/clinical/PatientTimelinePage';
import {
  ClinicDashboardPage,
  QueueDisplayPage,
  ReceptionPage,
  TrackPage,
} from '@/features/clinic/QueuePages';
import { MessagingPage } from '@/features/integrations/MessagingPage';
import { MessagesPage, MyMessagesPage } from '@/features/messages/MessagesPages';
import { AnalyticsPage } from '@/features/analytics/AnalyticsPage';
import { OwnerDashboardPage } from '@/features/analytics/OwnerDashboardPage';
import { IntelligencePage } from '@/features/intelligence/IntelligencePage';
import { MyAnalyticsPage } from '@/features/role-analytics/MyAnalyticsPage';
import { MyTasksPage, TasksPage } from '@/features/tasks/TasksPages';
import { ClaimsAdminPage, MyClaimsPage } from '@/features/claims/ClaimsPages';
import { LoanPayoutsPage } from '@/features/claims/LoanPages';
import { MyRequestsPage, RequestsAdminPage } from '@/features/requests/RequestsPages';
import { InvitePage } from '@/features/auth/InvitePage';
import { PlatformApp } from '@/platform/PlatformApp';
import { Spinner } from '@/components/ui';
import { LoadingScreen } from '@/components/LoadingScreen';
import { AppLayout } from './AppLayout';
import { canSeeRequests, canSeeTasks, pathVisible } from './access';
import { RULES } from './page-permissions';
import { homePath } from './navigation';
import { ApprovalsPage } from '@/features/approvals/ApprovalsPage';

const isEmployee = (a) => Boolean(a.me.employee);

/** Friendly page for routes the user can't open. The API enforces the same permission. */
function RequirePermission({ permission, allow, children }) {
  const auth = useAuth();
  const location = useLocation();
  // A page of a product the organization doesn't use: no hint that it exists, just go home.
  if (!pathVisible(auth, location.pathname)) return <Navigate to="/" replace />;
  if (allow ? allow(auth) : auth.can(permission)) return children;
  return (
    <div className="max-w-md">
      <h1 className="text-xl font-bold text-ink-900">No access</h1>
      <p className="mt-2 text-sm text-ink-600">
        Your role doesn&apos;t include this section. Ask your organization admin if you need access.
      </p>
    </div>
  );
}

function HomeRoute() {
  const auth = useAuth();
  const to = homePath(auth);
  if (to) return <Navigate to={to} replace />;
  return <DashboardPage />;
}

/** Full-screen pages (waiting-room display) that need a signed-in user but no navigation. */
function RequireAuthBare({ children }) {
  const auth = useAuth();
  if (auth.status === 'loading') return <Spinner />;
  if (auth.status === 'anonymous') return <Navigate to="/login" replace />;
  return children;
}

function RequireAuth() {
  const auth = useAuth();
  const location = useLocation();
  if (auth.status === 'loading') {
    return <LoadingScreen />;
  }
  if (auth.status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (auth.me.user.mustChangePassword) return <ChangePasswordPage forced />;
  return <AppLayout />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/employee-login" element={<EmployeeLoginPage />} />
      <Route path="/track/:code" element={<TrackPage />} />
      <Route path="/invite" element={<InvitePage />} />
      <Route path="/platform/*" element={<PlatformApp />} />
      <Route
        path="/queue-display/:doctorId"
        element={
          <RequireAuthBare>
            <QueueDisplayPage />
          </RequireAuthBare>
        }
      />
      <Route element={<RequireAuth />}>
        <Route index element={<HomeRoute />} />
        <Route path="approvals" element={<ApprovalsPage />} />
        <Route
          path="my-attendance"
          element={
            <RequirePermission allow={(a) => Boolean(a.me.employee)}>
              <MyAttendancePage />
            </RequirePermission>
          }
        />
        <Route
          path="attendance"
          element={
            <RequirePermission permission="attendance.read">
              <AttendanceDashboardPage />
            </RequirePermission>
          }
        />
        <Route
          path="attendance/register"
          element={
            <RequirePermission permission="attendance.read">
              <AttendanceRegisterPage />
            </RequirePermission>
          }
        />
        <Route
          path="attendance/settings"
          element={
            <RequirePermission permission="attendance.read">
              <AttendanceSettingsPage />
            </RequirePermission>
          }
        />
        <Route
          path="attendance/requests"
          element={
            <RequirePermission
              allow={(a) => a.can('attendance.manage') || Boolean(a.me.employee?.isManager)}
            >
              <RegularizationsPage />
            </RequirePermission>
          }
        />
        <Route
          path="attendance/team"
          element={
            <RequirePermission allow={(a) => Boolean(a.me.employee?.isManager)}>
              <TeamAttendancePage />
            </RequirePermission>
          }
        />
        <Route
          path="attendance/employees/:id"
          element={
            <RequirePermission allow={RULES.employeeAttendance.allow}>
              <EmployeeAttendancePage />
            </RequirePermission>
          }
        />
        <Route
          path="my-payslips"
          element={
            <RequirePermission allow={(a) => Boolean(a.me.employee)}>
              <MyPayslipsPage />
            </RequirePermission>
          }
        />
        <Route
          path="payroll"
          element={
            <RequirePermission permission="payroll.read">
              <PayrollRunsPage />
            </RequirePermission>
          }
        />
        <Route
          path="payroll/runs/:id"
          element={
            <RequirePermission permission="payroll.read">
              <PayrollRunPage />
            </RequirePermission>
          }
        />
        <Route
          path="payroll/salaries"
          element={
            <RequirePermission permission="payroll.read">
              <SalariesPage />
            </RequirePermission>
          }
        />
        <Route
          path="payroll/statutory"
          element={
            <RequirePermission permission="payroll.read">
              <StatutoryPage />
            </RequirePermission>
          }
        />
        <Route
          path="payroll/setup"
          element={
            <RequirePermission permission="payroll.read">
              <PayrollSetupPage />
            </RequirePermission>
          }
        />
        <Route
          path="my-leave"
          element={
            <RequirePermission allow={(a) => Boolean(a.me.employee)}>
              <MyLeavePage />
            </RequirePermission>
          }
        />
        <Route
          path="leave"
          element={
            <RequirePermission
              allow={(a) => a.can('leave.read') || Boolean(a.me.employee?.isManager)}
            >
              <LeaveAdminPage />
            </RequirePermission>
          }
        />
        <Route
          path="branches"
          element={
            <RequirePermission permission="branches.read">
              <BranchesPage />
            </RequirePermission>
          }
        />
        <Route
          path="users"
          element={
            <RequirePermission permission="users.read">
              <UsersPage />
            </RequirePermission>
          }
        />
        <Route
          path="audit"
          element={
            <RequirePermission permission="audit.read">
              <AuditPage />
            </RequirePermission>
          }
        />
        <Route
          path="employees"
          element={
            <RequirePermission permission="employees.read">
              <EmployeesPage />
            </RequirePermission>
          }
        />
        <Route
          path="employees/import"
          element={
            <RequirePermission permission="employees.manage">
              <ImportEmployeesPage />
            </RequirePermission>
          }
        />
        <Route
          path="employees/new"
          element={
            <RequirePermission permission="employees.manage">
              <EmployeeFormPage />
            </RequirePermission>
          }
        />
        <Route
          path="employees/:id"
          element={
            <RequirePermission permission="employees.read">
              <EmployeeFormPage />
            </RequirePermission>
          }
        />
        <Route
          path="holidays"
          element={
            <RequirePermission permission="holidays.read">
              <HolidaysPage />
            </RequirePermission>
          }
        />
        <Route
          path="company-setup"
          element={
            <RequirePermission permission="org_structure.manage">
              <CompanySetupPage />
            </RequirePermission>
          }
        />
        <Route
          path="patients"
          element={
            <RequirePermission permission="patients.read">
              <PatientsPage />
            </RequirePermission>
          }
        />
        <Route
          path="patients/new"
          element={
            <RequirePermission permission="patients.manage">
              <RegisterPatientPage />
            </RequirePermission>
          }
        />
        <Route
          path="patients/:id/timeline"
          element={
            <RequirePermission allow={(a) => a.can('patients.read') && a.moduleOn('clinical')}>
              <PatientTimelinePage />
            </RequirePermission>
          }
        />
        <Route
          path="consultations"
          element={
            <RequirePermission permission="clinical.write">
              <ConsultationsPage />
            </RequirePermission>
          }
        />
        <Route
          path="consultations/notes/:id"
          element={
            <RequirePermission permission="clinical.read">
              <ConsultationNotePage />
            </RequirePermission>
          }
        />
        <Route
          path="patients/:id"
          element={
            <RequirePermission permission="patients.read">
              <PatientDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="admissions"
          element={
            <RequirePermission permission="ipd.read">
              <AdmissionsPage />
            </RequirePermission>
          }
        />
        <Route
          path="billing"
          element={
            <RequirePermission permission="billing.read">
              <BillingPage />
            </RequirePermission>
          }
        />
        <Route
          path="billing/bills/:id"
          element={
            <RequirePermission permission="billing.read">
              <BillDetailPage />
            </RequirePermission>
          }
        />
        <Route
          path="billing/bills/:id/print"
          element={
            <RequirePermission permission="billing.read">
              <BillPrintPage />
            </RequirePermission>
          }
        />
        <Route
          path="billing/tax-rules"
          element={
            <RequirePermission permission="billing.read">
              <TaxRulesPage />
            </RequirePermission>
          }
        />
        <Route path="insights" element={<MyAnalyticsPage />} />
        <Route
          path="intelligence"
          element={
            <RequirePermission permission="intelligence.read">
              <IntelligencePage />
            </RequirePermission>
          }
        />
        <Route
          path="pharmacy"
          element={
            <RequirePermission permission="pharmacy.read">
              <PharmacyPage />
            </RequirePermission>
          }
        />
        <Route
          path="pharmacy/items/:id"
          element={
            <RequirePermission permission="pharmacy.read">
              <PharmacyItemPage />
            </RequirePermission>
          }
        />
        <Route
          path="lab"
          element={
            <RequirePermission permission="lab.read">
              <LabPage />
            </RequirePermission>
          }
        />
        <Route
          path="lab/orders/:id"
          element={
            <RequirePermission permission="lab.read">
              <LabOrderPage />
            </RequirePermission>
          }
        />
        <Route
          path="nursing"
          element={
            <RequirePermission permission="nursing.read">
              <NursingPage />
            </RequirePermission>
          }
        />
        <Route
          path="nursing/admissions/:id"
          element={
            <RequirePermission permission="nursing.read">
              <NursingChartPage />
            </RequirePermission>
          }
        />
        <Route
          path="doctors"
          element={
            <RequirePermission permission="appointments.read">
              <DoctorsPage />
            </RequirePermission>
          }
        />
        <Route
          path="reception"
          element={
            <RequirePermission permission="queue.manage">
              <ReceptionPage />
            </RequirePermission>
          }
        />
        <Route
          path="clinic"
          element={
            <RequirePermission permission="appointments.read">
              <ClinicDashboardPage />
            </RequirePermission>
          }
        />
        <Route
          path="privacy"
          element={
            <RequirePermission permission="patients.manage">
              <PrivacyPage />
            </RequirePermission>
          }
        />
        <Route
          path="messaging"
          element={
            <RequirePermission permission="organization.manage">
              <MessagingPage />
            </RequirePermission>
          }
        />
        <Route
          path="messages"
          element={
            <RequirePermission
              allow={(a) =>
                a.can('employees.manage') ||
                a.can('payroll.manage') ||
                Boolean(a.me.employee?.isManager)
              }
            >
              <MessagesPage />
            </RequirePermission>
          }
        />
        <Route
          path="my-messages"
          element={
            <RequirePermission allow={(a) => Boolean(a.me.employee)}>
              <MyMessagesPage />
            </RequirePermission>
          }
        />
        <Route
          path="analytics"
          element={
            <RequirePermission
              allow={(a) =>
                a.can('appointments.read') || (a.can('employees.read') && a.can('attendance.read'))
              }
            >
              <AnalyticsPage />
            </RequirePermission>
          }
        />
        <Route
          path="my-tasks"
          element={
            <RequirePermission allow={isEmployee}>
              <MyTasksPage />
            </RequirePermission>
          }
        />
        <Route
          path="tasks"
          element={
            <RequirePermission allow={canSeeTasks}>
              <TasksPage />
            </RequirePermission>
          }
        />
        <Route
          path="my-claims"
          element={
            <RequirePermission allow={isEmployee}>
              <MyClaimsPage />
            </RequirePermission>
          }
        />
        <Route
          path="claims"
          element={
            <RequirePermission permission="claims.read">
              <ClaimsAdminPage />
            </RequirePermission>
          }
        />
        <Route
          path="claims/payouts"
          element={
            <RequirePermission permission="claims.disburse">
              <LoanPayoutsPage />
            </RequirePermission>
          }
        />
        <Route
          path="my-requests"
          element={
            <RequirePermission allow={isEmployee}>
              <MyRequestsPage />
            </RequirePermission>
          }
        />
        <Route
          path="requests"
          element={
            <RequirePermission allow={canSeeRequests}>
              <RequestsAdminPage />
            </RequirePermission>
          }
        />
        <Route
          path="owner"
          element={
            <RequirePermission permission="owner.dashboard">
              <OwnerDashboardPage />
            </RequirePermission>
          }
        />
        <Route
          path="agreements"
          element={
            <RequirePermission permission="agreements.manage">
              <AgreementsPage />
            </RequirePermission>
          }
        />
        <Route path="account/password" element={<ChangePasswordPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
