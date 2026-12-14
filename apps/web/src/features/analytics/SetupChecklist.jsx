import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { useAuth } from '@/features/auth/auth-context';
import { Alert, Card } from '@/components/ui';
import { productVisible } from '@/app/access';

const useList = (key, path, enabled) =>
  useQuery({ queryKey: ['setup', key], queryFn: () => apiFetch(path), enabled });

const active = (res) => (res?.data ?? []).filter((r) => !r.status || r.status === 'active');

/**
 * "Finish setting up" on the owner dashboard (owner decision 2026-12-14): the steps a new
 * organization needs, ticked as each is done, and warnings that stay until fixed (a branch without
 * an attendance location: its staff can't check in). Built from the existing lists, one step per
 * product the organization uses and the owner may see. Hidden once everything is done.
 */
export function SetupChecklist() {
  const auth = useAuth();
  const hr = productVisible(auth, 'SUNTEK_MGT');
  const clinic = productVisible(auth, 'SUNTEK_OPS');
  const branches = useList('branches', '/branches', auth.can('branches.read'));
  const departments = useList(
    'departments',
    '/departments',
    hr && auth.can('org_structure.manage'),
  );
  const shifts = useList('shifts', '/shifts', hr && auth.can('org_structure.manage'));
  const leaveTypes = useList('leave-types', '/leave/types', hr && auth.can('leave.read'));
  const employees = useList('employees', '/hr/employees?limit=1', hr && auth.can('employees.read'));
  const doctors = useList('doctors', '/doctors', clinic && auth.can('appointments.read'));

  const noLocation = hr ? active(branches.data).filter((b) => !b.location) : [];
  const steps = [
    [branches, 'Add your branches', '/branches', active(branches.data).length > 0],
    hr && [
      branches,
      'Set each branch’s attendance location',
      '/branches',
      active(branches.data).length > 0 && noLocation.length === 0,
    ],
    hr && [departments, 'Add departments', '/company-setup', active(departments.data).length > 0],
    hr && [shifts, 'Add shifts', '/company-setup', active(shifts.data).length > 0],
    hr && [leaveTypes, 'Add leave types', '/leave', active(leaveTypes.data).length > 0],
    hr && [employees, 'Add your staff', '/employees/new', (employees.data?.total ?? 0) > 0],
    clinic && [doctors, 'Add doctors and their hours', '/doctors', active(doctors.data).length > 0],
  ]
    // Only steps whose list loaded: no tick or cross from a list the owner may not read.
    .filter((s) => s && s[0].isSuccess)
    .map(([, label, to, done]) => ({ label, to, done }));
  const left = steps.filter((s) => !s.done).length;
  if (left === 0 && noLocation.length === 0) return null;

  return (
    <Card title="Finish setting up" className="mb-6">
      {noLocation.map((b) => (
        <div key={b.id} className="mb-3">
          <Alert tone="amber">
            {b.name} has no attendance location, so its staff can&apos;t check in.{' '}
            <Link to="/branches" className="font-medium underline">
              Set it in Branches
            </Link>
          </Alert>
        </div>
      ))}
      {left > 0 && (
        <>
          <p className="mb-2 text-sm text-ink-600">
            {left === 1 ? '1 step left' : `${left} steps left`} before your team can use everything.
          </p>
          <ul className="space-y-1 text-sm">
            {steps.map((s) => (
              <li key={s.label} className="flex items-center gap-2">
                <span aria-hidden="true" className={s.done ? 'text-success-700' : 'text-ink-400'}>
                  {s.done ? '✓' : '○'}
                </span>
                {s.done ? (
                  <span className="text-ink-500">
                    {s.label} <span className="sr-only">(done)</span>
                  </span>
                ) : (
                  <Link to={s.to} className="font-medium text-brand-700 hover:underline">
                    {s.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
