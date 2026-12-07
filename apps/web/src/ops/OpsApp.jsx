import { Navigate, Route, Routes, useLocation } from 'react-router';
import { AuthProvider, useAuth } from '@/features/auth/auth-context';
import { LoginPage } from '@/features/auth/LoginPage';
import { ChangePasswordPage } from '@/features/auth/ChangePasswordPage';
import { InvitePage } from '@/features/auth/InvitePage';
import { BranchesPage } from '@/features/branches/BranchesPage';
import { UsersPage } from '@/features/users/UsersPage';
import { AuditPage } from '@/features/audit/AuditPage';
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
import { IntelligencePage } from '@/features/intelligence/IntelligencePage';
import { MyAnalyticsPage } from '@/features/role-analytics/MyAnalyticsPage';
import { Spinner } from '@/components/ui';
import { LoadingScreen } from '@/components/LoadingScreen';
import { OpsLayout } from './OpsLayout';

const OPS_PRODUCTS = ['SUNTEK_OPS'];

function RequirePermission({ permission, allow, children }) {
  const auth = useAuth();
  if (allow ? allow(auth) : auth.can(permission)) return children;
  return (
    <div className="max-w-md">
      <h1 className="text-xl font-bold text-ink-900">No access</h1>
      <p className="mt-2 text-sm text-ink-600">
        Your role doesn&apos;t include this clinical section. Ask your clinic admin if you need
        access.
      </p>
    </div>
  );
}

/** Clinic overview; a pharmacist, lab technician or ward-only role (no clinic queue) lands on their own page. */
function OpsHome() {
  const auth = useAuth();
  const clinic = auth.can('appointments.read') || auth.can('queue.manage');
  if (!clinic && auth.can('pharmacy.read')) return <Navigate to="/pharmacy" replace />;
  if (!clinic && auth.can('lab.read')) return <Navigate to="/lab" replace />;
  if (!clinic && auth.can('nursing.read')) return <Navigate to="/nursing" replace />;
  return (
    <RequirePermission allow={(a) => a.can('appointments.read') || a.can('queue.manage')}>
      <ClinicDashboardPage />
    </RequirePermission>
  );
}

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
  return <OpsLayout />;
}

export function OpsAppContent() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/invite" element={<InvitePage />} />
      <Route path="/track/:code" element={<TrackPage />} />
      <Route
        path="/queue-display/:doctorId"
        element={
          <RequireAuthBare>
            <QueueDisplayPage />
          </RequireAuthBare>
        }
      />
      <Route element={<RequireAuth />}>
        <Route index element={<OpsHome />} />
        <Route
          path="clinic"
          element={
            <RequirePermission permission="appointments.read">
              <ClinicDashboardPage />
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
        <Route path="insights" element={<MyAnalyticsPage products={OPS_PRODUCTS} />} />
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
            <RequirePermission permission="appointments.read">
              <AnalyticsPage />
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
        <Route path="account/password" element={<ChangePasswordPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function OpsApp() {
  return (
    <AuthProvider>
      <OpsAppContent />
    </AuthProvider>
  );
}
