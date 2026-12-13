import { Link } from 'react-router';
import { useAuth } from '@/features/auth/auth-context';
import { PageHeader } from '@/components/ui';
import { navFor } from '@/app/navigation';
import { useBuild } from '@/shell/build';

/**
 * Fallback home page for roles without a natural first page (report: no technical status for clinic
 * staff, no list of every link). Each section of the menu becomes one tile with its pages.
 */
export function DashboardPage() {
  const auth = useAuth();
  const { me } = auth;
  const groups = navFor(auth, useBuild());
  return (
    <>
      <PageHeader
        title={`Welcome, ${me.user.fullName.split(' ')[0]}`}
        description={`${me.organization.name} · ${me.roles.map((r) => r.label).join(', ')}`}
      />
      {groups.length === 0 && (
        <p className="text-sm text-ink-500">
          Your account has no sections yet. Ask your organization admin for access.
        </p>
      )}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map((g) => (
          <li key={g.id} className="card-pop p-4">
            <h2 className="text-sm font-semibold text-ink-800">{g.label}</h2>
            <ul className="mt-2 space-y-1">
              {g.items.map((item) => (
                <li key={`${item.to}-${item.label}`}>
                  <Link to={item.to} className="text-sm text-brand-700 hover:underline">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </>
  );
}
