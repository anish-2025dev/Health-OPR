import { canSeeReports, productVisible } from './access';
import {
  productApprovalSources,
  productFirstPages,
  productNavItems,
  productsOfBuild,
} from '@/products/registry';
import { PAGES } from './page-permissions';
import { viewsFor } from '@/features/role-analytics/views';

/**
 * The whole menu in one place (owner request 2026-11-24: grouped, no duplicates, each role sees only
 * what it uses). Each item belongs to a product, or to none (shared): a product the organization
 * does not use is never shown. Hiding links is a convenience; the API enforces every rule.
 *
 * - `product`: the product code from the web registry, or null (shared)
 * - `show(auth)`: who sees it
 */
const has = (p) => (a) => a.can(p);

/**
 * The menu groups, with the shared items. Product items come from the web registry
 * (`src/products/registry.js`, plan M6c) and join their group; `order` sorts items in a group.
 */
const GROUPS = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      { order: 10, to: '/owner', label: 'Owner dashboard', show: has('owner.dashboard') },
      {
        order: 30,
        to: '/insights',
        label: 'My analytics',
        // Plain employees open their own figures from My attendance, so their short menu stays
        // unfolded; anyone with a role dashboard gets the menu item (their own view is a tab there).
        show: (a) => viewsFor(a).some((v) => v.id !== 'me'),
      },
      {
        order: 40,
        to: '/approvals',
        label: 'Waiting for me',
        badge: 'approvals',
        show: (a) => approvalSources(a).length > 0,
      },
      {
        order: 50,
        to: '/analytics',
        // Owner decision D3 (2026-12-15): one Reports page; hospital figures are a tab of it.
        label: 'Reports',
        show: canSeeReports,
      },
    ],
  },
  { id: 'clinic', label: 'Clinic', items: [] },
  { id: 'my', label: 'My work', items: [] },
  { id: 'team', label: 'Staff', items: [] },
  {
    id: 'money',
    label: 'Money',
    items: [
      // Owner decision D2 (2026-12-15). The owner has these totals on the owner dashboard.
      {
        order: 5,
        to: '/money',
        label: 'Money overview',
        show: (a) => a.can('finance.totals') && !a.can('owner.dashboard'),
      },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    items: [
      { order: 30, to: '/branches', label: 'Branches', show: has('branches.manage') },
      { order: 40, to: '/users', label: 'Users & roles', show: has('users.manage') },
      { order: 60, to: '/agreements', label: 'Agreements', show: has('agreements.manage') },
      { order: 70, to: '/audit', label: 'Audit log', show: has('audit.read') },
    ],
  },
];

/** The whole menu: shared and product items, by group and order. */
export const NAV_GROUPS = GROUPS.map((g) => ({
  id: g.id,
  label: g.label,
  items: [
    ...g.items.map((item) => ({ ...item, product: null })),
    ...productNavItems().filter((item) => item.group === g.id),
  ].sort((a, b) => a.order - b.order),
}));

/** Does the build have this page? A product's own build has only its product's pages (plan M6e). */
function inBuild(item, build) {
  if (item.product && !productsOfBuild(build).some((p) => p.code === item.product)) return false;
  const page = PAGES.find((p) => p.path === item.to);
  return !page || page.builds.includes(build);
}

const itemVisible = (auth, item, build) =>
  inBuild(item, build) && (!item.product || productVisible(auth, item.product)) && item.show(auth);

/**
 * The groups and items this user sees in a build's side menu (empty groups dropped). Items marked
 * `account` are in the Profile menu instead (owner decision 2026-12-14).
 */
export function navFor(auth, build = 'app') {
  return NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((item) => !item.account && itemVisible(auth, item, build)),
  })).filter((g) => g.items.length > 0);
}

/** The `account` items this user sees, for the Profile menu. */
export const accountLinksFor = (auth, build = 'app') =>
  NAV_GROUPS.flatMap((g) => g.items).filter(
    (item) => item.account && itemVisible(auth, item, build),
  );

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
 * Everything that can be waiting for this person's decision, from the products the organization
 * uses. Used by the "Waiting for me" page and its count in the menu. `count(body)` reads the list
 * response.
 */
export const approvalSources = (a) => productApprovalSources(a, (code) => productVisible(a, code));

/**
 * The first page after sign-in is each role's main page (owner request 2026-11-24: no extra click).
 * Owner: owner dashboard; anyone with decisions to make: "Waiting for me"; payroll, finance and
 * clinic staff (a pharmacist: the pharmacy; a lab technician: the lab; a nurse: the nursing
 * station, owner approved 2026-12-15): their work page; employees: their attendance.
 * Otherwise a short welcome page.
 */
const FIRST_PAGES = [
  { to: '/owner', rank: 10 },
  { to: '/approvals', rank: 20 },
  { to: '/money', rank: 35 },
  ...productFirstPages(),
].sort((a, b) => a.rank - b.rank);

export function homePath(auth, build = 'app') {
  const groups = navFor(auth, build);
  const has = (to) => groups.some((g) => g.items.some((i) => i.to === to));
  for (const { to, when } of FIRST_PAGES) if (has(to) && (!when || when(auth))) return to;
  return null;
}
