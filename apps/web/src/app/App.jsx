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
import { QueueDisplayPage, TrackPage } from '@/features/clinic/QueuePages';
import { AnalyticsPage } from '@/features/analytics/AnalyticsPage';
import { OwnerDashboardPage } from '@/features/analytics/OwnerDashboardPage';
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
import { oprPages } from '@/products/opr/routes';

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
        {productRoutes(oprPages, { build: 'app', Guard: RequirePermission })}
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
        <Route path="insights" element={<MyAnalyticsPage />} />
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
