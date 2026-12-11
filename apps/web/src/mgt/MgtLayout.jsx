import { useAuth } from '@/features/auth/auth-context';
import { ProductLayout } from '@/app/shell/ProductLayout';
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
  const { me } = useAuth();
  const unread = useUnreadMessages(Boolean(me.employee));
  return (
    <ProductLayout
      name="Suntek-HRS"
      badge="HRMS"
      navLabel="Workforce"
      tagline="Suntek-HRS · Workforce Operations"
      taglineClassName="bg-info-100 text-info-800"
      nav={MGT_NAV}
      badges={{ unread }}
    />
  );
}
