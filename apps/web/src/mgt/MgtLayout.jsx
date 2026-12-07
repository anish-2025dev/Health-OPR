import { NavLink, Outlet, useLocation } from 'react-router';
import { MotionToggle, ThemeToggle } from '@/components/ThemeToggle';
import { ProductNotices } from '@/components/ProductNotices';
import { useAuth } from '@/features/auth/auth-context';
import { Button } from '@/components/ui';
import { useUnreadMessages } from '@/features/messages/shared';
import { canSeeRequests, canSeeTasks } from '@/app/access';
import { viewsFor } from '@/features/role-analytics/views';

const MGT_NAV = [
  {
    to: '/',
    label: 'Dashboard',
    end: true,
    show: (a) => !a.me.roles.every((r) => r.role === 'employee'),
  },
  { to: '/owner', label: 'Owner dashboard', permission: 'owner.dashboard' },
  { to: '/insights', label: 'My analytics', show: (a) => viewsFor(a, ['SUNTEK_MGT']).length > 0 },
  { to: '/my-attendance', label: 'My attendance', show: (a) => Boolean(a.me.employee) },
  { to: '/my-tasks', label: 'My tasks', show: (a) => Boolean(a.me.employee) },
  { to: '/my-leave', label: 'My leave', show: (a) => Boolean(a.me.employee) },
  { to: '/my-payslips', label: 'My payslips', show: (a) => Boolean(a.me.employee) },
  { to: '/my-claims', label: 'My financial requests', show: (a) => Boolean(a.me.employee) },
  { to: '/my-requests', label: 'My profile & shifts', show: (a) => Boolean(a.me.employee) },
  {
    to: '/my-messages',
    label: 'My messages',
    badge: 'unread',
    show: (a) => Boolean(a.me.employee),
  },
  {
    to: '/analytics',
    label: 'Workforce analytics',
    show: (a) =>
      a.can('organization.manage') || (a.can('employees.read') && a.can('attendance.read')),
  },
  { to: '/attendance', label: 'Attendance', permission: 'attendance.read' },
  {
    to: '/leave',
    label: 'Leave',
    show: (a) => a.can('leave.read') || Boolean(a.me.employee?.isManager),
  },
  {
    to: '/attendance/team',
    label: 'My team',
    show: (a) => Boolean(a.me.employee?.isManager) && !a.can('attendance.read'),
  },
  { to: '/tasks', label: 'Tasks', show: canSeeTasks },
  { to: '/requests', label: 'Change requests', show: canSeeRequests },
  { to: '/claims', label: 'Financial requests', permission: 'claims.read' },
  { to: '/claims/payouts', label: 'Loan payouts', permission: 'claims.disburse' },
  { to: '/payroll', label: 'Payroll', permission: 'payroll.read' },
  {
    to: '/messages',
    label: 'Send messages',
    show: (a) =>
      a.can('employees.manage') || a.can('payroll.manage') || Boolean(a.me.employee?.isManager),
  },
  { to: '/employees', label: 'Employees', permission: 'employees.read' },
  { to: '/holidays', label: 'Holidays', permission: 'holidays.read' },
  { to: '/company-setup', label: 'Company setup', permission: 'org_structure.manage' },
  { to: '/branches', label: 'Branches', permission: 'branches.read' },
  { to: '/agreements', label: 'Agreements', permission: 'agreements.manage' },
  { to: '/users', label: 'Users & roles', permission: 'users.read' },
  { to: '/audit', label: 'Audit log', permission: 'audit.read' },
];

export function MgtLayout() {
  const auth = useAuth();
  const location = useLocation();
  const { me } = auth;
  const unread = useUnreadMessages(Boolean(me.employee));

  const links = MGT_NAV.filter(
    (item) => (!item.permission || auth.can(item.permission)) && (!item.show || item.show(auth)),
  );

  return (
    <div className="min-h-screen md:grid md:grid-cols-[256px_minmax(0,1fr)]">
      <aside className="glass m-2 rounded-[20px] md:sticky md:top-4 md:m-4 md:mr-0 md:h-[calc(100vh-2rem)] md:overflow-y-auto md:rounded-[24px]">
        <div className="flex items-center gap-2 px-5 py-4">
          <img src="/favicon.svg" alt="" className="h-7 w-7" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-display text-[22px] leading-none text-ink-900">Suntek-HRS</span>
              <span className="rounded bg-brand-50 px-1 py-0.5 text-[10px] font-semibold text-brand-700">
                HRMS
              </span>
            </div>
            <p className="truncate text-xs text-ink-500">{me.organization.name}</p>
          </div>
        </div>
        <nav aria-label="Workforce" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col">
          {links.map((item) => (
            <NavLink
              key={`${item.to}-${item.label}`}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex min-h-11 items-center whitespace-nowrap rounded-xl px-3 py-2 text-sm focus:outline-none focus-visible:ring-[3px] focus-visible:ring-reward ${
                  isActive
                    ? 'bg-[var(--t-active)] font-semibold text-ink-900 shadow-[inset_3px_0_0_var(--color-primary)]'
                    : 'text-ink-600 hover:bg-sunk hover:text-ink-900'
                }`
              }
            >
              {item.label}
              {item.badge === 'unread' && unread > 0 && (
                <span className="ml-2 rounded-full bg-accent px-1.5 text-xs font-bold text-on-bright">
                  {unread}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="min-w-0">
        <header className="glass z-20 mx-2 flex flex-wrap items-center justify-end gap-3 rounded-[20px] px-4 py-2.5 sm:px-5 md:sticky md:top-4 md:mx-4 md:mt-4">
          <span className="hidden rounded-full bg-info-100 px-2.5 py-0.5 text-xs font-medium text-info-800 sm:inline">
            Suntek-HRS · Workforce Operations
          </span>
          <div className="text-right">
            <p className="text-sm font-medium text-ink-800">{me.user.fullName}</p>
            <p className="text-xs text-ink-500">{me.roles.map((r) => r.label).join(', ')}</p>
          </div>
          {me.user.email && (
            <NavLink to="/account/password" className="text-xs text-ink-500 hover:text-ink-800">
              Password
            </NavLink>
          )}
          <ThemeToggle />
          <MotionToggle />
          <Button variant="secondary" size="sm" onClick={() => auth.logout()}>
            Sign out
          </Button>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-7">
          <ProductNotices />
          <div key={location.pathname} className="page-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
