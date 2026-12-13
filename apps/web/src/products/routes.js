import { AgreementsPage } from '@/features/agreements/AgreementsPage';
import { ChangePasswordPage } from '@/features/auth/ChangePasswordPage';
import { BranchesPage } from '@/features/branches/BranchesPage';
import { UsersPage } from '@/features/users/UsersPage';
import { AuditPage } from '@/features/audit/AuditPage';
import { AnalyticsPage } from '@/features/analytics/AnalyticsPage';
import { OwnerDashboardPage } from '@/features/analytics/OwnerDashboardPage';
import { MyAnalyticsPage } from '@/features/role-analytics/MyAnalyticsPage';
import { ApprovalsPage } from '@/features/approvals/ApprovalsPage';
import { hrsPages, hrsPublicPages } from './hrs/routes';
import { oprPages, oprPublicPages } from './opr/routes';

/**
 * Each product's pages by product key (plan M6d, M6e): `pages` need a signed-in user and are
 * guarded by the page-permission table; `publicPages` are outside the menu. Kept apart from the
 * manifests so the menu and the registry don't load every page.
 */
export const PRODUCT_ROUTES = Object.freeze({
  hrs: { pages: hrsPages, publicPages: hrsPublicPages },
  opr: { pages: oprPages, publicPages: oprPublicPages },
});

/**
 * Shared staff pages (plan M6e), each guarded by its row in the page-permission table like the
 * product pages (`./<key>/routes.jsx`). `/approvals` lives in the HRS approvals folder but is
 * shared: its sources come from every product.
 */
export const SHARED_PAGES = [
  { path: '/approvals', Page: ApprovalsPage },
  { path: '/branches', Page: BranchesPage },
  { path: '/users', Page: UsersPage },
  { path: '/audit', Page: AuditPage },
  { path: '/insights', Page: MyAnalyticsPage },
  { path: '/analytics', Page: AnalyticsPage },
  { path: '/owner', Page: OwnerDashboardPage },
  { path: '/agreements', Page: AgreementsPage },
  { path: '/account/password', Page: ChangePasswordPage },
];
