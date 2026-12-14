import { Link } from 'react-router';
import { Card, PageHeader } from '@/components/ui';
import { useAuth } from './auth-context';

/** "My profile" from the Profile menu: who is signed in, their roles, and the password. */
export function ProfilePage() {
  const { me } = useAuth();
  const rows = [
    ['Name', me.user.fullName],
    ['Email', me.user.email],
    ['Organization', me.organization.name],
    ['Roles', me.roles.map((r) => r.label).join(', ')],
  ].filter(([, value]) => value);
  return (
    <>
      <PageHeader title="My profile" description="Your account in this organization" />
      <div className="max-w-xl">
        <Card
          title="Account"
          actions={
            me.user.email && (
              <Link
                to="/account/password"
                className="text-sm font-medium text-brand-700 hover:underline"
              >
                Change password
              </Link>
            )
          }
        >
          <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-ink-500">{label}</dt>
                <dd className="text-ink-900">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs text-ink-500">
            To change your name or roles, ask your organization admin.
          </p>
        </Card>
      </div>
    </>
  );
}
