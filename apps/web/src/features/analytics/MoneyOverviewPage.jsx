import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { inrPaise } from '@/lib/money';
import { monthLabel } from '@/lib/dates';
import { plural } from '@/lib/format';
import { useAuth } from '@/features/auth/auth-context';
import { productVisible } from '@/app/access';
import { Card, ErrorMessage, PageHeader, Spinner } from '@/components/ui';

function Figure({ label, value, hint }) {
  return (
    <div>
      <dt className="text-xs text-ink-500">{label}</dt>
      <dd className="text-lg font-semibold text-ink-900">{value}</dd>
      {hint && <dd className="text-xs text-ink-500">{hint}</dd>}
    </div>
  );
}

function Hospital() {
  const q = useQuery({
    queryKey: ['money', 'hospital'],
    queryFn: () => apiFetch('/analytics/money/hospital'),
  });
  const d = q.data;
  return (
    <Card title="Hospital collections">
      {q.isPending && <Spinner />}
      <ErrorMessage error={q.error} />
      {d && (
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Figure label="Collected today" value={inrPaise(d.collected.todayPaise)} />
          <Figure label="This month" value={inrPaise(d.collected.monthToDatePaise)} />
          <Figure label="Last 30 days" value={inrPaise(d.collected.periodPaise)} />
          <Figure
            label="Outstanding"
            value={inrPaise(d.outstandingPaise)}
            hint={plural(d.outstandingBills, 'bill', 'bills')}
          />
        </dl>
      )}
    </Card>
  );
}

function Payroll() {
  const q = useQuery({
    queryKey: ['money', 'payroll'],
    queryFn: () => apiFetch('/analytics/money/payroll'),
  });
  // Newest month first.
  const months = [...(q.data?.months ?? [])].reverse();
  return (
    <Card title="Payroll by month">
      {q.isPending && <Spinner />}
      <ErrorMessage error={q.error} />
      {q.data && (
        <table className="min-w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-ink-500">
            <tr>
              <th className="py-2 pr-3">Month</th>
              <th className="py-2 pr-3">Net pay (approved)</th>
              <th className="py-2 pr-3">Awaiting approval</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {months.map((m) => (
              <tr key={m.month}>
                <td className="py-1.5 pr-3">{monthLabel(m.month)}</td>
                <td className="py-1.5 pr-3">{inrPaise(m.netPaise)}</td>
                <td className="py-1.5 pr-3">{inrPaise(m.awaitingApprovalNetPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

/**
 * Finance's money overview (owner decision D2, 2026-12-15): totals only, read-only, for the
 * products the organization uses. No patient names and no one's salary.
 */
export function MoneyOverviewPage() {
  const auth = useAuth();
  return (
    <>
      <PageHeader title="Money overview" description="Totals for your branches. Read only." />
      <div className="space-y-6">
        {productVisible(auth, 'SUNTEK_OPS') && <Hospital />}
        {productVisible(auth, 'SUNTEK_MGT') && <Payroll />}
      </div>
    </>
  );
}
