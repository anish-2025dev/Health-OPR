import { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { ThemeToggle } from '@/components/ThemeToggle';
import { DEMO_MODE } from '@/lib/demo';
import { ProductNotices } from '@/components/ProductNotices';
import { useAuth } from '@/features/auth/auth-context';
import { Button } from '@/components/ui';
import { useUnreadMessages } from '@/features/messages/shared';
import { useApprovals } from '@/features/approvals/use-approvals';
import { CheckInButton } from '@/features/attendance/CheckInButton';
import { findNavItem, navFor } from './navigation';

function Badge({ n }) {
  if (!n) return null;
  return (
    <span className="ml-auto rounded-full border-2 border-outline bg-accent px-1.5 text-xs font-bold text-on-bright">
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
              className="flex min-h-10 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold tracking-wide text-ink-500 uppercase hover:bg-ink-100 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-reward"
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
                            ? 'bg-brand-50 font-semibold text-brand-700 shadow-[inset_4px_0_0_var(--color-primary)]'
                            : 'text-ink-600 hover:bg-ink-100'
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
        <span className="block font-display text-base font-extrabold text-ink-900">Suntek</span>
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
          className="mr-1 inline-flex min-h-9 items-center rounded-lg border-2 border-outline bg-surface px-2.5 font-medium text-ink-700 hover:bg-ink-100"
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
          <span className="text-ink-700">Details</span>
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
  const unread = useUnreadMessages(Boolean(me.employee));
  const approvals = useApprovals();
  const badges = { unread, approvals: approvals.total };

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
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
      {/* Desktop: the menu is always there. */}
      <aside className="hidden border-r-2 border-outline bg-surface md:sticky md:top-0 md:block md:h-screen md:overflow-y-auto">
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
            className="absolute inset-0 bg-black/40"
            onClick={() => setDrawer(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-[min(18rem,85vw)] overflow-y-auto border-r-2 border-outline bg-surface">
            <Brand name={me.organization.name} />
            {menu}
          </aside>
        </div>
      )}

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b-2 border-outline bg-surface/90 px-4 py-2.5 backdrop-blur-md sm:gap-3 sm:px-6">
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-outline bg-surface px-3 text-sm font-medium text-ink-800 md:hidden"
            aria-expanded={drawer}
            onClick={() => setDrawer(true)}
          >
            <span aria-hidden="true">☰</span> Menu
            {approvals.total + unread > 0 && <Badge n={approvals.total + unread} />}
          </button>
          {DEMO_MODE && (
            <span className="hidden rounded-full bg-warning-100 px-2.5 py-0.5 text-xs font-medium text-warning-800 lg:inline">
              Demo · fictional data · resets nightly
            </span>
          )}
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <CheckInButton />
            <div className="hidden text-right lg:block">
              <p className="text-sm font-medium text-ink-800">{me.user.fullName}</p>
              <p className="text-xs text-ink-500">{me.roles.map((r) => r.label).join(', ')}</p>
            </div>
            <AccountMenu />
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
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

/** Theme, password and sign-out in one small menu, so the header stays short on phones. */
function AccountMenu() {
  const auth = useAuth();
  const { me } = auth;
  const location = useLocation();
  // Open for the page it was opened on: navigating closes it.
  const [openAt, setOpenAt] = useState(null);
  const open = openAt === location.pathname;
  const setOpen = (on) => setOpenAt(on ? location.pathname : null);
  const initials = me.user.fullName
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account"
        onClick={() => setOpen(!open)}
        className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-outline bg-brand-50 text-sm font-bold text-brand-700"
      >
        {initials}
      </button>
      {open && (
        <div
          role="menu"
          className="card-pop absolute right-0 z-40 mt-2 w-64 space-y-3 rounded-[18px] bg-surface p-4"
        >
          <div>
            <p className="text-sm font-medium text-ink-800">{me.user.fullName}</p>
            <p className="text-xs text-ink-500">{me.roles.map((r) => r.label).join(', ')}</p>
          </div>
          <ThemeToggle />
          {/* Employees sign in with a code and have no password. */}
          {me.user.email && (
            <Link to="/account/password" className="block text-sm text-ink-700 hover:underline">
              Change password
            </Link>
          )}
          <Button variant="secondary" size="sm" className="w-full" onClick={() => auth.logout()}>
            Sign out
          </Button>
        </div>
      )}
    </div>
  );
}
