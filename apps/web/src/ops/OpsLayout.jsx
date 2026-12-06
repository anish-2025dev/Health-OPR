import { NavLink, Outlet, useLocation } from 'react-router';
import { ThemeToggle } from '@/components/ThemeToggle';
import { ProductNotices } from '@/components/ProductNotices';
import { useAuth } from '@/features/auth/auth-context';
import { Button } from '@/components/ui';

const OPS_NAV = [
  {
    to: '/',
    label: 'Clinic overview',
    end: true,
    show: (a) => a.can('appointments.read') || a.can('queue.manage'),
  },
  { to: '/clinic', label: 'Clinic today', permission: 'appointments.read' },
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
  { to: '/admissions', label: 'Admissions & beds', permission: 'ipd.read' },
  { to: '/billing', label: 'Billing & payments', permission: 'billing.read' },
  { to: '/pharmacy', label: 'Pharmacy', permission: 'pharmacy.read' },
  { to: '/lab', label: 'Lab & radiology', permission: 'lab.read' },
  { to: '/nursing', label: 'Nursing station', permission: 'nursing.read' },
  { to: '/consultations', label: 'Consultations', permission: 'clinical.write' },
  { to: '/doctors', label: 'Doctors', permission: 'appointments.read' },
  { to: '/privacy', label: 'Patient privacy', permission: 'patients.manage' },
  { to: '/messaging', label: 'WhatsApp & SMS', permission: 'organization.manage' },
  { to: '/analytics', label: 'Clinic analytics', permission: 'appointments.read' },
  { to: '/branches', label: 'Branches', permission: 'branches.read' },
  { to: '/users', label: 'Users & roles', permission: 'users.read' },
  { to: '/audit', label: 'Audit log', permission: 'audit.read' },
];

export function OpsLayout() {
  const auth = useAuth();
  const location = useLocation();
  const { me } = auth;

  const links = OPS_NAV.filter(
    (item) => (!item.permission || auth.can(item.permission)) && (!item.show || item.show(auth)),
  );

  return (
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
      <aside className="border-b-2 border-outline bg-surface md:sticky md:top-0 md:h-screen md:overflow-y-auto md:border-r-2 md:border-b-0">
        <div className="flex items-center gap-2 px-5 py-4">
          <img src="/favicon.svg" alt="" className="h-7 w-7" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-display text-base font-extrabold text-ink-900">Suntek-OPR</span>
              <span className="rounded bg-brand-50 px-1 py-0.5 text-[10px] font-semibold text-brand-700">
                Clinic
              </span>
            </div>
            <p className="truncate text-xs text-ink-500">{me.organization.name}</p>
          </div>
        </div>
        <nav
          aria-label="Clinical Operations"
          className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col"
        >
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
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="min-w-0">
        <header className="z-20 flex flex-wrap items-center justify-end gap-3 border-b-2 border-outline bg-surface/80 px-6 py-3 backdrop-blur-md md:sticky md:top-0">
          <span className="hidden rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-medium text-brand-800 sm:inline">
            Suntek-OPR · Hospital Operations
          </span>
          <div className="text-right">
            <p className="text-sm font-medium text-ink-800">{me.user.fullName}</p>
            <p className="text-xs text-ink-500">{me.roles.map((r) => r.label).join(', ')}</p>
          </div>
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
