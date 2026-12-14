/**
 * HRS decisions that can wait for this person (report M04: one approval inbox), by what they may
 * do. Contributed to the shared "Waiting for me" page through the web registry (plan M6c).
 * `count(body)` reads the list response.
 */
const isManager = (a) => Boolean(a.me.employee?.isManager);

export function hrsApprovalSources(a) {
  const list = (body) => body?.data ?? [];
  const sources = [];
  // Only what this person may decide (reading a list is not deciding it).
  if (a.can('leave.manage') || isManager(a))
    sources.push({
      key: 'leave',
      label: 'Leave requests',
      to: '/leave',
      path: '/leave/requests?status=pending',
      count: (b) => list(b).filter((r) => r.canDecide).length,
    });
  if (a.can('attendance.manage') || isManager(a))
    sources.push({
      key: 'corrections',
      label: 'Attendance corrections',
      to: '/attendance/requests',
      path: '/attendance/regularizations?status=pending',
      count: (b) => list(b).length,
    });
  if (a.can('shift_requests.manage') || isManager(a))
    sources.push({
      key: 'shifts',
      label: 'Shift change requests',
      to: '/requests',
      path: '/shift-requests?status=pending&limit=200',
      count: (b) => list(b).length,
    });
  if (a.can('profile_requests.manage'))
    sources.push({
      key: 'profiles',
      label: 'Profile change requests',
      to: '/requests?tab=profile',
      path: '/hr/profile-requests?status=pending',
      count: (b) => list(b).length,
    });
  if (a.can('tasks.manage') || isManager(a))
    sources.push({
      key: 'reviews',
      label: 'Tasks waiting for review',
      to: '/tasks',
      path: '/tasks?status=in_review&limit=200',
      count: (b) => list(b).length,
    });
  if (a.can('claims.manage'))
    sources.push({
      key: 'claims',
      label: 'Loans, advances & claims',
      to: '/claims',
      path: '/hr/claims?status=pending&limit=200',
      count: (b) => list(b).length,
    });
  if (a.can('claims.disburse'))
    sources.push({
      key: 'payouts',
      label: 'Payouts to make',
      to: '/claims/payouts',
      path: '/hr/claims/payouts?status=open',
      count: (b) => list(b).length,
    });
  if (a.can('payroll.approve'))
    sources.push({
      key: 'payroll',
      label: 'Payroll to approve',
      to: '/payroll',
      path: '/payroll/runs',
      count: (b) => list(b).filter((r) => r.status === 'calculated').length,
    });
  return sources;
}
