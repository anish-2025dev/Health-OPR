import { NavLink, Outlet, useLocation } from 'react-router';
import { ThemeToggle } from '@/components/ThemeToggle';
import { DEMO_MODE } from '@/lib/demo';
import { ProductNotices } from '@/components/ProductNotices';
import { useAuth } from '@/features/auth/auth-context';
import { Button } from '@/components/ui';
import { useUnreadMessages } from '@/features/messages/shared';
import { canSeeRequests, canSeeTasks, pathVisible } from './access';

const NAV = [
  {
    to: '/',
    label: 'Dashboard',
    end: true,
    show: (a) => !a.me.roles.every((r) => r.role === 'employee'),
  },
  { to: '/owner', label: 'Owner dashboard', permission: 'organization.manage' },
  { to: '/my-attendance', label: 'My attendance', show: (a) => Boolean(a.me.employee) },
  { to: '/my-tasks', label: 'My tasks', show: (a) => Boolean(a.me.employee) },
  { to: '/my-leave', label: 'My leave', show: (a) => Boolean(a.me.employee) },
  { to: '/my-payslips', label: 'My payslips', show: (a) => Boolean(a.me.employee) },
  { to: '/my-claims', label: 'My financial requests', show: (a) => Boolean(a.me.employee) },
  { to: '/my-requests', label: 'My shift & profile', show: (a) => Boolean(a.me.employee) },
  {
    to: '/my-messages',
    label: 'My messages',
    badge: 'unread',
    show: (a) => Boolean(a.me.employee),
  },
  { to: '/clinic', label: 'Clinic today', permission: 'appointments.read' },
  {
    to: '/analytics',
    label: 'Analytics',
    show: (a) =>
      a.can('appointments.read') || (a.can('employees.read') && a.can('attendance.read')),
  },
  {
    to: '/reception',
    label: 'Reception & queue',
    permission: 'queue.manage',
    show: (a) => a.can('appointments.manage'),
  },
  {
    to: '/reception',
    label: 'My queue',
    permission: 'queue.manage',
    show: (a) => !a.can('appointments.manage'),
  },
  { to: '/patients', label: 'Patients', permission: 'patients.read' },
  { to: '/doctors', label: 'Doctors', permission: 'appointments.read' },
  { to: '/privacy', label: 'Patient privacy', permission: 'patients.manage' },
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
  { to: '/messaging', label: 'WhatsApp & SMS', permission: 'organization.manage' },
  { to: '/agreements', label: 'Agreements', permission: 'organization.manage' },
  { to: '/users', label: 'Users & roles', permission: 'users.read' },
  { to: '/audit', label: 'Audit log', permission: 'audit.read' },
];

export function AppLayout() {
  const auth = useAuth();
  const location = useLocation();
  const { me } = auth;
  const unread = useUnreadMessages(Boolean(me.employee));
  // Hiding links is a convenience only; the API enforces every permission.
  const links = NAV.filter(
    (item) =>
      (!item.permission || auth.can(item.permission)) &&
      (!item.show || item.show(auth)) &&
      pathVisible(auth, item.to),
  );

  return (
    <div className="min-h-screen md:grid md:grid-cols-[230px_1fr]">
      <aside className="border-b-2 border-outline bg-surface md:sticky md:top-0 md:h-screen md:overflow-y-auto md:border-r-2 md:border-b-0">
        <div className="flex items-center gap-2 px-5 py-4">
          <img src="/favicon.svg" alt="" className="h-7 w-7" />
          <div className="min-w-0">
            <p className="font-display text-base font-extrabold text-ink-900">HealthOS</p>
            <p className="truncate text-xs text-ink-500">{me.organization.name}</p>
          </div>
        </div>
        <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col">
          {links.map((item) => (
            <NavLink
              key={`${item.to}-${item.label}`}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex min-h-11 items-center whitespace-nowrap rounded-xl px-3 py-2 text-sm focus:outline-none focus-visible:ring-[3px] focus-visible:ring-reward ${
                  isActive
                    ? 'bg-brand-50 font-semibold text-brand-700 shadow-[inset_4px_0_0_var(--color-primary)]'
                    : 'text-ink-600 hover:bg-ink-100'
                }`
              }
            >
              {item.label}
              {item.badge === 'unread' && unread > 0 && (
                <span className="ml-2 rounded-full border-2 border-outline bg-accent px-1.5 text-xs font-bold text-on-bright">
                  {unread}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="min-w-0">
        <header className="z-20 flex flex-wrap items-center justify-end gap-3 border-b-2 border-outline bg-surface/80 px-6 py-3 backdrop-blur-md md:sticky md:top-0">
          <span className="hidden rounded-full bg-warning-100 px-2.5 py-0.5 text-xs font-medium text-warning-800 sm:inline">
            {DEMO_MODE
              ? 'Demo · fictional data · resets nightly'
              : 'Pilot build · synthetic data only'}
          </span>
          <div className="text-right">
            <p className="text-sm font-medium text-ink-800">{me.user.fullName}</p>
            <p className="text-xs text-ink-500">{me.roles.map((r) => r.label).join(', ')}</p>
          </div>
          {/* Employees sign in with OTP and have no password. */}
          {me.user.email && (
            <NavLink to="/account/password" className="text-xs text-ink-500 hover:text-ink-800">
              Password
            </NavLink>
          )}
          <ThemeToggle />
          <Button variant="secondary" size="sm" onClick={() => auth.logout()}>
            Sign out
          </Button>
        </header>
        <main className="mx-auto max-w-6xl px-6 py-8">
          <ProductNotices />
          <div key={location.pathname} className="page-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
