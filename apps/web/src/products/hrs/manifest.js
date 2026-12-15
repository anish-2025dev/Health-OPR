import { canSeeRequests, canSeeTasks } from '@/app/access';
import { CheckInButton } from '@/features/attendance/CheckInButton';
import { TeamTodayCard } from '@/features/attendance/TeamTodayCard';
import { useUnreadMessages } from '@/features/messages/shared';
import { hrsApprovalSources } from '@/features/approvals/sources';

// Called lazily: `access.js` reads this manifest through the registry.
const has = (p) => (a) => a.can(p);
const isEmployee = (a) => Boolean(a.me.employee);
const isManager = (a) => Boolean(a.me.employee?.isManager);

/**
 * Suntek-HRS in the web app (plan M6c, decision 22): data and components only. The web registry
 * (`src/products/registry.js`) reads it; shared code never imports HRS features directly.
 *
 * - `paths`: URL prefixes of HRS pages (product visibility, P8).
 * - `nav`: menu items, each in a shared group, ordered by `order` within the group; `account: true`
 *   puts one in the Profile menu instead of the side menu.
 * - `firstPages`: candidate first pages after sign-in, by `rank` (lower first) across products;
 *   an optional `when(auth)` limits one to the people it suits.
 * - `approvalSources(auth)`: what can wait for this person's decision.
 * - `useBadges(auth)`: a hook returning menu badge counts by key.
 * - `headerItems`: components shown in the shared header.
 * - `ownerCards`: owner dashboard cards `{ id, show(auth), Component }`.
 * - `approvalsCards`: cards on "Waiting for me" (the managers' first page), same shape.
 * - `reportTabs`: tabs of Reports (/analytics) `{ id, label, show(auth), Component }`.
 * - `build`: the name of the product's own web build (`vite build --mode <build>`), and `shell`:
 *   its name badge, menu label and header tagline there (plan M6e).
 */
export default Object.freeze({
  code: 'SUNTEK_MGT',
  key: 'hrs',
  label: 'Suntek-HRS',
  build: 'mgt',
  shell: {
    badge: 'HRMS',
    navLabel: 'Workforce',
    tagline: 'Suntek-HRS · Workforce Operations',
    taglineClassName: 'bg-info-100 text-info-800',
  },
  paths: [
    '/my-attendance',
    '/my-leave',
    '/my-tasks',
    '/my-payslips',
    '/my-claims',
    '/my-requests',
    '/my-messages',
    '/attendance',
    '/leave',
    '/tasks',
    '/requests',
    '/claims',
    '/payroll',
    '/messages',
    '/employees',
    '/holidays',
    '/company-setup',
  ],
  nav: [
    { group: 'my', order: 10, to: '/my-attendance', label: 'My attendance', show: isEmployee },
    { group: 'my', order: 20, to: '/my-leave', label: 'My leave', show: isEmployee },
    { group: 'my', order: 30, to: '/my-tasks', label: 'My tasks', show: isEmployee },
    { group: 'my', order: 40, to: '/my-payslips', label: 'My payslips', show: isEmployee },
    { group: 'my', order: 50, to: '/my-claims', label: 'Loans & advances', show: isEmployee },
    // In the Profile menu, not the side menu (owner decision 2026-12-14).
    {
      group: 'my',
      order: 60,
      to: '/my-requests',
      label: 'My profile & shifts',
      show: isEmployee,
      account: true,
    },
    {
      group: 'my',
      order: 70,
      to: '/my-messages',
      label: 'My messages',
      badge: 'unread',
      show: isEmployee,
    },
    { group: 'team', order: 10, to: '/employees', label: 'Employees', show: has('employees.read') },
    {
      group: 'team',
      order: 20,
      to: '/attendance',
      label: 'Attendance',
      show: has('attendance.read'),
    },
    {
      group: 'team',
      order: 30,
      to: '/attendance/team',
      label: 'My team',
      show: (a) => isManager(a) && !a.can('attendance.read'),
    },
    {
      group: 'team',
      order: 40,
      to: '/leave',
      label: 'Leave',
      show: (a) => a.can('leave.read') || isManager(a),
    },
    { group: 'team', order: 50, to: '/tasks', label: 'Tasks', show: (a) => canSeeTasks(a) },
    {
      group: 'team',
      order: 60,
      to: '/requests',
      label: 'Change requests',
      show: (a) => canSeeRequests(a),
    },
    {
      group: 'team',
      order: 70,
      to: '/messages',
      label: 'Send messages',
      show: (a) => a.can('employees.manage') || a.can('payroll.manage') || isManager(a),
    },
    {
      group: 'money',
      order: 10,
      to: '/claims',
      label: 'Loans, advances & claims',
      show: has('claims.read'),
    },
    {
      group: 'money',
      order: 20,
      to: '/claims/payouts',
      label: 'Loan payouts',
      show: has('claims.disburse'),
    },
    { group: 'money', order: 30, to: '/payroll', label: 'Payroll', show: has('payroll.read') },
    {
      group: 'settings',
      order: 10,
      to: '/company-setup',
      label: 'Departments & shifts',
      show: has('org_structure.manage'),
    },
    {
      group: 'settings',
      order: 20,
      to: '/holidays',
      label: 'Holidays',
      show: has('org_structure.manage'),
    },
  ],
  firstPages: [
    { to: '/payroll', rank: 30 },
    { to: '/claims/payouts', rank: 40 },
    { to: '/my-attendance', rank: 100 },
  ],
  approvalSources: hrsApprovalSources,
  useBadges: (auth) => ({ unread: useUnreadMessages(Boolean(auth.me.employee)) }),
  headerItems: [CheckInButton],
  ownerCards: [],
  reportTabs: [],
  approvalsCards: [{ id: 'team-today', show: isManager, Component: TeamTodayCard }],
});
