import { canSeeRequests, canSeeTasks, productVisible } from './access';
import { viewsFor } from '@/features/role-analytics/views';

/**
 * The whole menu in one place (owner request 2026-11-24: grouped, no duplicates, each role sees only
 * what it uses). Each item belongs to a product: a product the organization does not use is never
 * shown. Hiding links is a convenience; the API enforces every rule.
 *
 * - `product`: 'SUNTEK_OPS' (hospital), 'SUNTEK_MGT' (HR) or null (shared)
 * - `show(auth)`: who sees it
 */
const has = (p) => (a) => a.can(p);
const isEmployee = (a) => Boolean(a.me.employee);
const isManager = (a) => Boolean(a.me.employee?.isManager);

export const NAV_GROUPS = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      {
        to: '/owner',
        label: 'Owner dashboard',
        product: null,
        show: has('owner.dashboard'),
      },
      {
        to: '/intelligence',
        label: 'Hospital intelligence',
        product: 'SUNTEK_OPS',
        show: has('intelligence.read'),
      },
      {
        to: '/insights',
        label: 'My analytics',
        product: null,
        // Plain employees open their own figures from My attendance, so their short menu stays
        // unfolded; anyone with a role dashboard gets the menu item (their own view is a tab there).
        show: (a) => viewsFor(a).some((v) => v.id !== 'me'),
      },
      {
        to: '/approvals',
        label: 'Waiting for me',
        product: null,
        badge: 'approvals',
        show: (a) => approvalSources(a).length > 0,
      },
      {
        to: '/analytics',
        label: 'Analytics',
        product: null,
        show: (a) =>
          a.can('organization.manage') || a.can('doctors.manage') || a.can('employees.manage'),
      },
    ],
  },
  {
    id: 'clinic',
    label: 'Clinic',
    items: [
      {
        to: '/clinic',
        label: 'Clinic today',
        product: 'SUNTEK_OPS',
        show: (a) => a.can('appointments.manage') || a.can('doctors.manage'),
      },
      {
        to: '/reception',
        label: 'Reception & queue',
        product: 'SUNTEK_OPS',
        show: (a) => a.can('queue.manage') && a.can('appointments.manage'),
      },
      {
        to: '/reception',
        label: 'My queue',
        product: 'SUNTEK_OPS',
        show: (a) => a.can('queue.manage') && !a.can('appointments.manage'),
      },
      {
        to: '/consultations',
        label: 'Consultations',
        product: 'SUNTEK_OPS',
        show: has('clinical.write'),
      },
      { to: '/patients', label: 'Patients', product: 'SUNTEK_OPS', show: has('patients.read') },
      {
        to: '/admissions',
        label: 'Admissions & beds',
        product: 'SUNTEK_OPS',
        show: has('ipd.read'),
      },
      {
        to: '/billing',
        label: 'Billing & payments',
        product: 'SUNTEK_OPS',
        show: has('billing.read'),
      },
      {
        to: '/pharmacy',
        label: 'Pharmacy',
        product: 'SUNTEK_OPS',
        show: has('pharmacy.read'),
      },
      {
        to: '/lab',
        label: 'Lab & radiology',
        product: 'SUNTEK_OPS',
        show: has('lab.read'),
      },
      {
        to: '/nursing',
        label: 'Nursing station',
        product: 'SUNTEK_OPS',
        show: has('nursing.read'),
      },
      {
        to: '/doctors',
        label: 'Doctors',
        product: 'SUNTEK_OPS',
        show: (a) => a.can('doctors.manage') || a.can('appointments.manage'),
      },
      {
        to: '/privacy',
        label: 'Patient privacy',
        product: 'SUNTEK_OPS',
        show: has('privacy.manage'),
      },
    ],
  },
  {
    id: 'my',
    label: 'My work',
    items: [
      { to: '/my-attendance', label: 'My attendance', product: 'SUNTEK_MGT', show: isEmployee },
      { to: '/my-leave', label: 'My leave', product: 'SUNTEK_MGT', show: isEmployee },
      { to: '/my-tasks', label: 'My tasks', product: 'SUNTEK_MGT', show: isEmployee },
      { to: '/my-payslips', label: 'My payslips', product: 'SUNTEK_MGT', show: isEmployee },
      {
        to: '/my-claims',
        label: 'Loans & advances',
        product: 'SUNTEK_MGT',
        show: isEmployee,
      },
      {
        to: '/my-requests',
        label: 'My profile & shifts',
        product: 'SUNTEK_MGT',
        show: isEmployee,
      },
      {
        to: '/my-messages',
        label: 'Messages',
        product: 'SUNTEK_MGT',
        badge: 'unread',
        show: isEmployee,
      },
    ],
  },
  {
    id: 'team',
    label: 'Staff',
    items: [
      { to: '/employees', label: 'Employees', product: 'SUNTEK_MGT', show: has('employees.read') },
      {
        to: '/attendance',
        label: 'Attendance',
        product: 'SUNTEK_MGT',
        show: has('attendance.read'),
      },
      {
        to: '/attendance/team',
        label: 'My team',
        product: 'SUNTEK_MGT',
        show: (a) => isManager(a) && !a.can('attendance.read'),
      },
      {
        to: '/leave',
        label: 'Leave',
        product: 'SUNTEK_MGT',
        show: (a) => a.can('leave.read') || isManager(a),
      },
      { to: '/tasks', label: 'Tasks', product: 'SUNTEK_MGT', show: canSeeTasks },
      { to: '/requests', label: 'Change requests', product: 'SUNTEK_MGT', show: canSeeRequests },
      {
        to: '/messages',
        label: 'Send messages',
        product: 'SUNTEK_MGT',
        show: (a) => a.can('employees.manage') || a.can('payroll.manage') || isManager(a),
      },
    ],
  },
  {
    id: 'money',
    label: 'Money',
    items: [
      {
        to: '/claims',
        label: 'Loans, advances & claims',
        product: 'SUNTEK_MGT',
        show: has('claims.read'),
      },
      {
        to: '/claims/payouts',
        label: 'Payouts',
        product: 'SUNTEK_MGT',
        show: has('claims.disburse'),
      },
      { to: '/payroll', label: 'Payroll', product: 'SUNTEK_MGT', show: has('payroll.read') },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    items: [
      {
        to: '/company-setup',
        label: 'Departments & shifts',
        product: 'SUNTEK_MGT',
        show: has('org_structure.manage'),
      },
      {
        to: '/holidays',
        label: 'Holidays',
        product: 'SUNTEK_MGT',
        show: has('org_structure.manage'),
      },
      { to: '/branches', label: 'Branches', product: null, show: has('branches.manage') },
      { to: '/users', label: 'Users & roles', product: null, show: has('users.manage') },
      {
        to: '/messaging',
        label: 'WhatsApp & SMS',
        product: 'SUNTEK_OPS',
        show: has('organization.manage'),
      },
      {
        to: '/agreements',
        label: 'Agreements',
        product: null,
        show: has('agreements.manage'),
      },
      { to: '/audit', label: 'Audit log', product: null, show: has('audit.read') },
    ],
  },
];

const itemVisible = (auth, item) =>
  (!item.product || productVisible(auth, item.product)) && item.show(auth);

/** The groups and items this user sees (empty groups dropped). */
export function navFor(auth) {
  return NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((item) => itemVisible(auth, item)),
  })).filter((g) => g.items.length > 0);
}

/** The menu item a path belongs to (longest matching prefix), with its group. */
export function findNavItem(groups, pathname) {
  let best = null;
  for (const group of groups)
    for (const item of group.items) {
      const match = pathname === item.to || pathname.startsWith(`${item.to}/`);
      if (match && (!best || item.to.length > best.item.to.length)) best = { group, item };
    }
  return best;
}

/**
 * Everything that can be waiting for this person's decision, by what they may do. Used by the
 * "Waiting for me" page and its count in the menu. `count(body)` reads the list response.
 */
export function approvalSources(a) {
  const list = (body) => body?.data ?? [];
  const sources = [];
  const mgt = productVisible(a, 'SUNTEK_MGT');
  // Only what this person may decide (reading a list is not deciding it).
  if (mgt && (a.can('leave.manage') || isManager(a)))
    sources.push({
      key: 'leave',
      label: 'Leave requests',
      to: '/leave',
      path: '/leave/requests?status=pending',
      count: (b) => list(b).filter((r) => r.canDecide).length,
    });
  if (mgt && (a.can('attendance.manage') || isManager(a)))
    sources.push({
      key: 'corrections',
      label: 'Attendance corrections',
      to: '/attendance/requests',
      path: '/attendance/regularizations?status=pending',
      count: (b) => list(b).length,
    });
  if (mgt && (a.can('shift_requests.manage') || isManager(a)))
    sources.push({
      key: 'shifts',
      label: 'Shift change requests',
      to: '/requests',
      path: '/shift-requests?status=pending&limit=200',
      count: (b) => list(b).length,
    });
  if (mgt && a.can('profile_requests.manage'))
    sources.push({
      key: 'profiles',
      label: 'Profile change requests',
      to: '/requests',
      path: '/hr/profile-requests?status=pending',
      count: (b) => list(b).length,
    });
  if (mgt && (a.can('tasks.manage') || isManager(a)))
    sources.push({
      key: 'reviews',
      label: 'Tasks waiting for review',
      to: '/tasks',
      path: '/tasks?status=in_review&limit=200',
      count: (b) => list(b).length,
    });
  if (mgt && a.can('claims.manage'))
    sources.push({
      key: 'claims',
      label: 'Loans, advances & claims',
      to: '/claims',
      path: '/hr/claims?status=pending&limit=200',
      count: (b) => list(b).length,
    });
  if (mgt && a.can('claims.disburse'))
    sources.push({
      key: 'payouts',
      label: 'Payouts to make',
      to: '/claims/payouts',
      path: '/hr/claims/payouts?status=open',
      count: (b) => list(b).length,
    });
  if (mgt && a.can('payroll.approve'))
    sources.push({
      key: 'payroll',
      label: 'Payroll to approve',
      to: '/payroll',
      path: '/payroll/runs',
      count: (b) => list(b).filter((r) => r.status === 'calculated').length,
    });
  return sources;
}

/**
 * The first page after sign-in is each role's main page (owner request 2026-11-24: no extra click).
 * Owner: owner dashboard; anyone with decisions to make: "Waiting for me"; payroll, finance and
 * clinic staff (a pharmacist: the pharmacy; a lab technician: the lab; nurses keep their queue
 * and find the nursing station in the menu): their work page; employees: their attendance.
 * Otherwise a short welcome page.
 */
export function homePath(auth) {
  const groups = navFor(auth);
  const has = (to) => groups.some((g) => g.items.some((i) => i.to === to));
  for (const to of [
    '/owner',
    '/approvals',
    '/payroll',
    '/claims/payouts',
    '/clinic',
    '/reception',
    '/pharmacy',
    '/lab',
    '/nursing',
    '/my-attendance',
  ])
    if (has(to)) return to;
  return null;
}
