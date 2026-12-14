import { NavLink, Outlet, useLocation } from 'react-router';
import { MotionToggle, ThemeToggle } from '@/components/ThemeToggle';
import { ProductNotices } from '@/components/ProductNotices';
import { useAuth } from '@/features/auth/auth-context';
import { Button, SkipLink } from '@/components/ui';

/**
 * The shell of a single-product build (plan M6b): side menu, header with the signed-in user, and
 * the page. Each product passes its own name, labels and menu; the shell filters the menu by
 * permission and `show`. `badges` maps a menu item's `badge` key to a number shown next to it.
 */
export function ProductLayout({
  name,
  badge,
  navLabel,
  tagline,
  taglineClassName,
  nav,
  profileTo = '/account/profile',
  badges = {},
}) {
  const auth = useAuth();
  const location = useLocation();
  const { me } = auth;

  const links = nav.filter(
    (item) => (!item.permission || auth.can(item.permission)) && (!item.show || item.show(auth)),
  );

  return (
    <div className="min-h-screen md:grid md:grid-cols-[256px_minmax(0,1fr)]">
      <SkipLink />
      <aside className="glass m-2 rounded-[20px] md:sticky md:top-4 md:m-4 md:mr-0 md:h-[calc(100vh-2rem)] md:overflow-y-auto md:rounded-[24px]">
        <div className="flex items-center gap-2 px-5 py-4">
          <img src="/favicon.svg" alt="" className="h-7 w-7" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-display text-[22px] leading-none text-ink-900">{name}</span>
              <span className="rounded bg-brand-50 px-1 py-0.5 text-[10px] font-semibold text-brand-700">
                {badge}
              </span>
            </div>
            <p className="truncate text-xs text-ink-500">{me.organization.name}</p>
          </div>
        </div>
        <nav aria-label={navLabel} className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col">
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
              {item.badge && badges[item.badge] > 0 && (
                <span className="ml-2 rounded-full bg-accent px-1.5 text-xs font-bold text-on-bright">
                  {badges[item.badge]}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="min-w-0">
        <header className="glass z-20 mx-2 flex flex-wrap items-center justify-end gap-3 rounded-[20px] px-4 py-2.5 sm:px-5 md:sticky md:top-4 md:mx-4 md:mt-4">
          <span
            className={`hidden rounded-full px-2.5 py-0.5 text-xs font-medium sm:inline ${taglineClassName}`}
          >
            {tagline}
          </span>
          <div className="text-right">
            <p className="text-sm font-medium text-ink-800">{me.user.fullName}</p>
            <p className="text-xs text-ink-500">{me.roles.map((r) => r.label).join(', ')}</p>
          </div>
          <NavLink to={profileTo} className="text-xs font-medium text-ink-700 hover:text-ink-900">
            Profile
          </NavLink>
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
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto max-w-6xl px-4 py-6 focus:outline-none sm:px-6 sm:py-7"
        >
          <ProductNotices />
          <div key={location.pathname} className="page-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
