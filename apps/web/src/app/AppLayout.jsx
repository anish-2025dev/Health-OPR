import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { MotionToggle, ThemeToggle } from '@/components/ThemeToggle';
import { DEMO_MODE } from '@/lib/demo';
import { ProductNotices } from '@/components/ProductNotices';
import { useAuth } from '@/features/auth/auth-context';
import { Button, SkipLink } from '@/components/ui';
import { useApprovals } from '@/shell/use-approvals';
import { productHeaderItems, useProductBadges } from '@/products/registry';
import { accountLinksFor, findNavItem, navFor } from './navigation';
import { plural } from '@/lib/format';
import { useDismiss, useScrollLock } from '@/lib/use-dismiss';

function Badge({ n }) {
  if (!n) return null;
  return (
    <span className="ml-auto rounded-full bg-accent px-1.5 text-xs font-bold text-on-bright">
      {n}
    </span>
  );
}

/** The grouped menu: click a group to open it; the group of the current page opens by itself. */
function Menu({ groups, activeGroupId, badges, onNavigate }) {
  // Groups the user opened or closed; the group of the current page is open unless closed.
  const [open, setOpen] = useState({});
  // Few links (most staff roles): no need to fold anything.
  const allOpen = groups.reduce((n, g) => n + g.items.length, 0) <= 7;
  return (
    <nav aria-label="Main" className="space-y-1 px-3 pb-6">
      {groups.map((g) => {
        const isOpen = allOpen || (open[g.id] ?? g.id === activeGroupId);
        const groupBadge = g.items.reduce((n, i) => n + (badges[i.badge] ?? 0), 0);
        return (
          <div key={g.id}>
            <button
              type="button"
              className="flex min-h-10 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[11px] font-semibold tracking-[0.08em] text-ink-500 uppercase hover:bg-sunk focus:outline-none focus-visible:ring-[3px] focus-visible:ring-reward"
              aria-expanded={isOpen}
              onClick={() => setOpen((o) => ({ ...o, [g.id]: !isOpen }))}
              disabled={allOpen}
            >
              {g.label}
              {!isOpen && <Badge n={groupBadge} />}
              {!allOpen && (
                <span
                  aria-hidden="true"
                  className={`ml-auto transition ${isOpen ? 'rotate-90' : ''}`}
                >
                  ›
                </span>
              )}
            </button>
            {isOpen && (
              <ul className="mb-2 space-y-0.5">
                {g.items.map((item) => (
                  <li key={`${item.to}-${item.label}`}>
                    <NavLink
                      to={item.to}
                      end
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        `flex min-h-11 items-center gap-2 rounded-xl px-3 py-2 text-sm focus:outline-none focus-visible:ring-[3px] focus-visible:ring-reward ${
                          isActive
                            ? 'bg-[var(--t-active)] font-semibold text-ink-900 shadow-[inset_3px_0_0_var(--color-primary)]'
                            : 'text-ink-600 hover:bg-sunk hover:text-ink-900'
                        }`
                      }
                    >
                      {item.label}
                      <Badge n={badges[item.badge]} />
                    </NavLink>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}

function Brand({ name }) {
  return (
    <Link to="/" className="flex items-center gap-2 px-5 py-4">
      <img src="/favicon.svg" alt="" className="h-7 w-7" />
      <span className="min-w-0">
        <span className="block font-display text-[26px] leading-none text-ink-900">Suntek</span>
        <span className="block truncate text-xs text-ink-500">{name}</span>
      </span>
    </Link>
  );
}

/** "Group › Page › Details" and a Back link on inner pages (report B11). */
function Breadcrumbs({ match, pathname }) {
  if (!match) return null;
  const inner = pathname !== match.item.to;
  return (
    <nav
      aria-label="Breadcrumb"
      className="mb-4 flex flex-wrap items-center gap-2 text-xs text-ink-500"
    >
      {inner && (
        <Link
          to={match.item.to}
          className="mr-1 inline-flex min-h-9 items-center rounded-full bg-sunk px-3 font-medium text-ink-800 hover:bg-ink-200"
        >
          ← Back
        </Link>
      )}
      <span>{match.group.label}</span>
      <span aria-hidden="true">›</span>
      {inner ? (
        <>
          <Link to={match.item.to} className="hover:text-ink-800 hover:underline">
            {match.item.label}
          </Link>
          <span aria-hidden="true">›</span>
          <span className="text-ink-700">{pathname.endsWith('/new') ? 'New' : 'Details'}</span>
        </>
      ) : (
        <span className="text-ink-700">{match.item.label}</span>
      )}
    </nav>
  );
}

export function AppLayout() {
  const auth = useAuth();
  const location = useLocation();
  const { me } = auth;
  // The phone menu is open for the page it was opened on: any navigation closes it.
  const [drawerAt, setDrawerAt] = useState(null);
  const drawer = drawerAt === location.pathname;
  const setDrawer = (on) => setDrawerAt(on ? location.pathname : null);
  const groups = useMemo(() => navFor(auth), [auth]);
  const match = findNavItem(groups, location.pathname);
  const productBadges = useProductBadges(auth);
  const unread = productBadges.unread ?? 0;
  const approvals = useApprovals();
  const badges = { ...productBadges, approvals: approvals.total };

  useScrollLock(drawer);
  // Escape closes the phone menu.
  useEffect(() => {
    if (!drawer) return undefined;
    const onKey = (e) => e.key === 'Escape' && setDrawerAt(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer]);

  const menu = (
    <Menu
      groups={groups}
      activeGroupId={match?.group.id}
      badges={badges}
      onNavigate={() => setDrawer(false)}
    />
  );

  return (
    <div className="min-h-screen md:grid md:grid-cols-[256px_minmax(0,1fr)]">
      <SkipLink />
      {/* Desktop: the menu is always there, a glass panel floating over the background. */}
      <aside className="glass hidden rounded-[24px] md:sticky md:top-4 md:m-4 md:mr-0 md:block md:h-[calc(100vh-2rem)] md:overflow-y-auto">
        <Brand name={me.organization.name} />
        {menu}
      </aside>

      {/* Phone: a menu that slides in. */}
      {drawer && (
        <div
          className="fixed inset-0 z-40 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <button
            type="button"
            aria-label="Close the menu"
            className="scrim-in absolute inset-0 bg-scrim"
            onClick={() => setDrawer(false)}
          />
          <aside className="glass-strong drawer-left absolute inset-y-2 left-2 w-[min(18rem,85vw)] overflow-y-auto overscroll-contain rounded-[24px]">
            <Brand name={me.organization.name} />
            {menu}
          </aside>
        </div>
      )}

      <div className="min-w-0">
        <header className="glass sticky top-2 z-30 mx-2 mt-2 flex items-center gap-2 rounded-[20px] px-3 py-2 sm:top-4 sm:mx-4 sm:mt-4 sm:gap-3 sm:px-5">
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-2 rounded-[14px] bg-sunk px-3 text-sm font-medium text-ink-900 md:hidden"
            aria-expanded={drawer}
            onClick={() => setDrawer(true)}
          >
            <span aria-hidden="true">☰</span> Menu
            {approvals.total + unread > 0 && (
              <>
                {' '}
                <Badge n={approvals.total + unread} />{' '}
                {/* What the number counts, for screen readers (review M8). */}
                <span className="sr-only">
                  waiting for you:{' '}
                  {[
                    approvals.total && plural(approvals.total, 'approval'),
                    unread && plural(unread, 'unread message'),
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </>
            )}
          </button>
          {DEMO_MODE && (
            <span className="hidden rounded-full bg-warning-100 px-2.5 py-0.5 text-xs font-medium text-warning-800 lg:inline">
              Sample data · resets nightly
            </span>
          )}
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            {productHeaderItems().map((Item, i) => (
              <Item key={i} />
            ))}
            {/* On phones the theme switch is in the Profile menu, so the bar fits 320 px with a
                Check in button (review 2026-12-15). */}
            <span className="hidden sm:inline-flex">
              <ThemeToggle />
            </span>
            <AccountMenu />
          </div>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto max-w-6xl px-4 py-6 focus:outline-none sm:px-6 sm:py-7"
        >
          <ProductNotices />
          <Breadcrumbs match={match} pathname={location.pathname} />
          <div key={location.pathname} className="page-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

/**
 * The Profile menu: the person's profile, password, motion and sign-out, so the header stays short
 * on phones. The button says "Profile" so people know it is theirs (owner request 2026-12-14).
 */
/** One row of the Profile menu: full width, a 44 px touch target. */
const row = 'flex min-h-11 items-center rounded-[12px] px-3 text-sm hover:bg-sunk';

function AccountMenu() {
  const auth = useAuth();
  const { me } = auth;
  const location = useLocation();
  // Product pages about the person (an employee's profile and shift); else the shared account page.
  const links = accountLinksFor(auth);
  const profileLinks = links.length > 0 ? links : [{ to: '/account/profile', label: 'My profile' }];
  // Open for the page it was opened on: navigating closes it.
  const [openAt, setOpenAt] = useState(null);
  const open = openAt === location.pathname;
  const setOpen = (on) => setOpenAt(on ? location.pathname : null);
  const box = useRef(null);
  const button = useRef(null);
  const close = useMemo(() => () => setOpenAt(null), []);
  useDismiss(box, open, close, button);
  const initials = me.user.fullName
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <div className="relative" ref={box}>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 items-center gap-2 rounded-full bg-sunk p-1 text-left hover:bg-ink-200 sm:pr-3"
      >
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-on-primary"
        >
          {initials}
        </span>
        {/* The name is the visible words plus "account menu" (WCAG 2.5.3 label in name); the
            spaces keep the words apart for assistive technology. On phones only the initials
            show (owner request 2026-12-15); "Profile" stays in the name for screen readers. */}
        <span className="flex flex-col leading-tight">
          <span className="sr-only text-sm font-medium text-ink-800 sm:not-sr-only">Profile</span>{' '}
          <span className="hidden max-w-[12rem] truncate text-xs text-ink-500 lg:block">
            {me.user.fullName}
          </span>
        </span>{' '}
        <span className="sr-only">account menu</span>
        <span aria-hidden="true" className="hidden text-xs text-ink-500 sm:inline">
          ▾
        </span>
      </button>
      {open && (
        <div
          role="menu"
          // Solid, not glass: inside the glass header a blur cannot reach the page behind, so
          // glass here let the page's text show through the menu (seen on phones, 2026-12-15).
          className="absolute right-0 z-40 mt-2 w-64 space-y-1 rounded-[20px] border border-ink-200 bg-surface p-2 shadow-[var(--t-shadow-lift)]"
        >
          <div className="border-b border-ink-100 px-3 pb-2 pt-1">
            <p className="text-sm font-medium text-ink-800">{me.user.fullName}</p>
            <p className="text-xs text-ink-500">{me.roles.map((r) => r.label).join(', ')}</p>
          </div>
          {profileLinks.map((l) => (
            <Link key={l.to} to={l.to} className={`${row} font-medium text-brand-700`}>
              {l.label}
            </Link>
          ))}
          {/* Employees sign in with a code and have no password. */}
          {me.user.email && (
            <Link to="/account/password" className={`${row} text-ink-700`}>
              Change password
            </Link>
          )}
          <div className="px-3 py-1 sm:hidden">
            <ThemeToggle labels />
          </div>
          <div className="px-3 py-1">
            <MotionToggle />
          </div>
          <div className="border-t border-ink-100 px-1 pt-2">
            <Button variant="secondary" size="sm" className="w-full" onClick={() => auth.logout()}>
              Sign out
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
