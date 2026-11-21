import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { inrPaise } from '@/lib/money';
import { useAuth } from '@/features/auth/auth-context';
import { Card, ErrorMessage, Field, Input, PageHeader, Spinner } from '@/components/ui';
import { currentMonth, monthLabel } from '@/features/attendance/format';

function Tiles({ items }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map(([label, value, tone]) => (
        <div key={label} className="rounded-lg bg-slate-50 p-3">
          <dt className="text-xs text-slate-500">{label}</dt>
          <dd className={`mt-1 text-xl font-bold ${tone ?? 'text-slate-900'}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Section({ title, link, children }) {
  return (
    <Card
      title={title}
      actions={
        link && (
          <Link to={link.to} className="text-sm text-brand-700 hover:underline">
            {link.label} →
          </Link>
        )
      }
    >
      {children}
    </Card>
  );
}

/** Organization-wide view for the owner (SRS §11), from GET /analytics/owner. */
export function OwnerDashboardPage() {
  const auth = useAuth();
  const [month, setMonth] = useState(currentMonth());
  const data = useQuery({
    queryKey: ['analytics', 'owner', month],
    queryFn: () => apiFetch(`/analytics/owner?month=${month}`),
  });
  const d = data.data;
  const red = (n) => (n > 0 ? 'text-rose-700' : undefined);

  return (
    <>
      <PageHeader
        title="Owner dashboard"
        description={`The whole organization at a glance · ${monthLabel(month)}`}
        actions={
          <Field label="Month" htmlFor="od-month">
            <Input
              id="od-month"
              type="month"
              value={month}
              max={currentMonth()}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
            />
          </Field>
        }
      />
      {data.isPending && <Spinner />}
      <ErrorMessage error={data.error} />
      {d && (
        <div className="space-y-6">
          <Section title="Employees" link={{ to: '/employees', label: 'Employees' }}>
            <Tiles
              items={[
                ['Total', d.employeeStats.total],
                ['Active', d.employeeStats.active],
                ['Inactive', d.employeeStats.inactive],
                [
                  'Joined / left this month',
                  `${d.employeeStats.newRegistrationsMonth} / ${d.employeeStats.exitsMonth}`,
                ],
              ]}
            />
            {Object.keys(d.employeeStats.departmentDistribution).length > 0 && (
              <ul className="mt-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
                {Object.entries(d.employeeStats.departmentDistribution)
                  .sort((a, b) => b[1] - a[1])
                  .map(([dept, count]) => (
                    <li key={dept} className="flex justify-between border-b border-slate-100 py-1">
                      <span>{dept}</span>
                      <span className="font-medium">{count}</span>
                    </li>
                  ))}
              </ul>
            )}
          </Section>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section
              title="Attendance this month"
              link={{ to: '/attendance', label: 'Attendance' }}
            >
              <Tiles
                items={[
                  ['Present days', d.attendanceAnalytics.presentDays],
                  ['Absent days', d.attendanceAnalytics.absentDays],
                  ['Late arrivals', d.attendanceAnalytics.lateDays],
                  ['Overtime hours', d.attendanceAnalytics.overtimeHours],
                ]}
              />
            </Section>
            <Section title="Tasks" link={{ to: '/tasks', label: 'Tasks' }}>
              <Tiles
                items={[
                  ['Total', d.taskAnalytics.total],
                  ['Completed', d.taskAnalytics.completed],
                  ['Open', d.taskAnalytics.pending],
                  ['Overdue', d.taskAnalytics.overdue, red(d.taskAnalytics.overdue)],
                ]}
              />
            </Section>
            <Section title="Leave (all time)" link={{ to: '/leave', label: 'Leave' }}>
              <Tiles
                items={[
                  ['Applications', d.leaveAnalytics.total],
                  ['Approved', d.leaveAnalytics.approved],
                  ['Rejected', d.leaveAnalytics.rejected],
                  ['Pending', d.leaveAnalytics.pending, red(d.leaveAnalytics.pending)],
                ]}
              />
            </Section>
            <Section
              title="Financial requests (all time)"
              link={auth.can('claims.read') ? { to: '/claims', label: 'Audit requests' } : null}
            >
              <Tiles
                items={[
                  ['Requests', d.financialAnalytics.totalClaims],
                  [
                    'Pending',
                    d.financialAnalytics.pendingClaims,
                    red(d.financialAnalytics.pendingClaims),
                  ],
                  ['Approved loans', d.financialAnalytics.approvedLoansCount],
                  ['Loans outstanding', inrPaise(d.financialAnalytics.totalOutstandingLoanAmount)],
                ]}
              />
              <p className="mt-2 text-xs text-slate-500">
                Total approved in loans: {inrPaise(d.financialAnalytics.totalApprovedLoanAmount)}
              </p>
              {d.financialAnalytics.loans && (
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  {[
                    ['Loans', d.financialAnalytics.loans],
                    ['Salary advances', d.financialAnalytics.advances],
                  ].map(([label, l]) => (
                    <div key={label} className="col-span-2 sm:col-span-1">
                      <dt className="font-medium text-slate-700">{label}</dt>
                      <dd className="text-slate-600">
                        {l.awaitingPayout} waiting for payment ({inrPaise(l.awaitingPayoutAmount)})
                        · paid out {inrPaise(l.paidOutAmount)} · still owed{' '}
                        {inrPaise(l.outstandingAmount)}
                      </dd>
                    </div>
                  ))}
                  <div className="col-span-2 text-slate-600">
                    Recovered this month:{' '}
                    {inrPaise(d.financialAnalytics.recoveredThisMonth.payroll)} from salaries,{' '}
                    {inrPaise(d.financialAnalytics.recoveredThisMonth.manual)} recorded by HR
                  </div>
                </dl>
              )}
            </Section>
          </div>

          <Section title="Payroll this month" link={{ to: '/payroll', label: 'Payroll' }}>
            <Tiles
              items={[
                ['Gross pay', inrPaise(d.payrollAnalytics.totalGrossPaise)],
                ['Deductions', inrPaise(d.payrollAnalytics.totalDeductionsPaise)],
                ['Net pay', inrPaise(d.payrollAnalytics.totalNetPaise)],
                [
                  'Runs approved',
                  `${d.payrollAnalytics.approvedRunsCount} of ${d.payrollAnalytics.runsCount}`,
                ],
              ]}
            />
            <p className="mt-2 text-xs text-slate-500">
              Amounts include approved payroll runs only.
            </p>
          </Section>

          {auth.can('audit.read') && (
            <p className="text-sm text-slate-600">
              Who approved or changed what:{' '}
              <Link to="/audit" className="text-brand-700 hover:underline">
                open the audit log
              </Link>
              .
            </p>
          )}
        </div>
      )}
    </>
  );
}
