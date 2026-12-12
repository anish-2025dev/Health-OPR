import { Navigate, Route, Routes } from 'react-router';
import { AgreementsPage } from '@/features/agreements/AgreementsPage';
import { useAuth } from '@/features/auth/auth-context';
import { LoginPage } from '@/features/auth/LoginPage';
import { ChangePasswordPage } from '@/features/auth/ChangePasswordPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { BranchesPage } from '@/features/branches/BranchesPage';
import { UsersPage } from '@/features/users/UsersPage';
import { AuditPage } from '@/features/audit/AuditPage';
import { EmployeeLoginPage } from '@/features/auth/EmployeeLoginPage';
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
import { AnalyticsPage } from '@/features/analytics/AnalyticsPage';
import { OwnerDashboardPage } from '@/features/analytics/OwnerDashboardPage';
import { IntelligencePage } from '@/features/intelligence/IntelligencePage';
import { MyAnalyticsPage } from '@/features/role-analytics/MyAnalyticsPage';
import { InvitePage } from '@/features/auth/InvitePage';
import { PlatformApp } from '@/platform/PlatformApp';
import { AppLayout } from './AppLayout';
import { pathVisible } from './access';
import { homePath } from './navigation';
import { ApprovalsPage } from '@/features/approvals/ApprovalsPage';
import { RequirePermission as Guard, RequireAuth, RequireAuthBare } from '@/shell/guards';
import { productRoutes } from '@/shell/product-routes';
import { hrsPages } from '@/products/hrs/routes';

/** Pages of a product the organization doesn't use go home with no hint that they exist. */
const RequirePermission = (props) => <Guard visible={pathVisible} {...props} />;

function HomeRoute() {
  const auth = useAuth();
  const to = homePath(auth);
  if (to) return <Navigate to={to} replace />;
  return <DashboardPage />;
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
      <Route element={<RequireAuth layout={AppLayout} />}>
        <Route index element={<HomeRoute />} />
        <Route path="approvals" element={<ApprovalsPage />} />
        {productRoutes(hrsPages, { build: 'app', Guard: RequirePermission })}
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
