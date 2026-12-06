/**
 * Who may open the team task board and the change-request queues. Hiding pages is a convenience;
 * the API enforces the same rules.
 */
export const canSeeTasks = (a) =>
  a.can('tasks.read') || Boolean(a.me.employee?.isManager) || Boolean(a.me.departmentScope);
export const canSeeRequests = (a) =>
  a.can('shift_requests.read') ||
  a.can('profile_requests.read') ||
  Boolean(a.me.employee?.isManager) ||
  Boolean(a.me.departmentScope);

/**
 * Product visibility from GET /auth/me `products` (Suntek Part 2 §8.1). A product the organization
 * never subscribed to is hidden; the API enforces access on every request regardless.
 */
export const productInfo = (a, code) => a.me?.products?.find((p) => p.product === code) ?? null;
export const productVisible = (a, code) => {
  if (!a.me?.products || a.me.entitlementMode === 'off') return true;
  return Boolean(productInfo(a, code)?.visible);
};

const OPS_PATHS = [
  '/clinic',
  '/reception',
  '/patients',
  '/doctors',
  '/privacy',
  '/messaging',
  '/admissions',
  '/billing',
  '/pharmacy',
  '/lab',
  '/nursing',
  '/consultations',
  '/intelligence',
];
const MGT_PATHS = [
  '/my-',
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
];

/** Which product a page belongs to ('SUNTEK_OPS', 'SUNTEK_MGT' or null for shared pages). */
export function productOfPath(path) {
  if (OPS_PATHS.some((p) => path === p || path.startsWith(`${p}/`))) return 'SUNTEK_OPS';
  if (MGT_PATHS.some((p) => path.startsWith(p))) return 'SUNTEK_MGT';
  return null;
}

/** Menu/shortcut filter: hide pages of products the organization never subscribed to. */
export const pathVisible = (a, path) => {
  const code = productOfPath(path);
  return !code || productVisible(a, code);
};
