import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { apiFetch } from '@/lib/api-client';
import { Card, ErrorMessage, Spinner } from '@/components/ui';

const IN = ['checked_in', 'present', 'half_day', 'reduced_hours', 'incomplete'];
const OFF = ['week_off', 'holiday'];

/** Where each direct report is today, as counts; names only for those not in (review 2026-12-15). */
export function TeamTodayCard() {
  const q = useQuery({
    queryKey: ['attendance', 'team', 'today'],
    queryFn: () => apiFetch('/attendance/team'),
    refetchInterval: 120_000,
  });
  const team = (q.data?.data ?? []).filter((m) => m.today);
  if (q.isSuccess && team.length === 0) return null;
  const by = (test) => team.filter((m) => test(m.today));
  const late = by((t) => IN.includes(t.status) && t.isLate);
  const counts = [
    ['In', by((t) => IN.includes(t.status)).length],
    ['Late', late.length],
    ['On leave', by((t) => t.status === 'leave').length],
    ['Off today', by((t) => OFF.includes(t.status)).length],
  ];
  const notIn = by((t) => ['not_checked_in', 'absent'].includes(t.status));
  return (
    <Card
      title="My team today"
      actions={
        <Link to="/attendance/team" className="text-sm text-brand-700 hover:underline">
          See the month
        </Link>
      }
    >
      {q.isPending && <Spinner />}
      <ErrorMessage error={q.error} />
      {q.isSuccess && (
        <>
          <dl className="grid grid-cols-5 gap-2 text-center">
            {[...counts, ['Not in yet', notIn.length]].map(([label, n]) => (
              <div key={label}>
                <dt className="text-xs text-ink-500">{label}</dt>
                <dd className="text-lg font-semibold text-ink-900">{n}</dd>
              </div>
            ))}
          </dl>
          {notIn.length > 0 && (
            <p className="mt-3 text-sm text-ink-700">
              Not in yet: {notIn.map((m) => m.employee.fullName).join(', ')}
            </p>
          )}
        </>
      )}
    </Card>
  );
}
