import { createContext, useContext, useId, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { inrPaise } from '@/lib/money';
import { useAuth } from '@/features/auth/auth-context';
import { Button, Card, ErrorMessage, Field, Input, PageHeader, Spinner } from '@/components/ui';
import { currentMonth, monthLabel } from '@/lib/dates';
import { productVisible } from '@/app/access';
import { productOwnerCards } from '@/products/registry';
import { CountUp } from '@/components/charts';
import { OwnerBoard } from './OwnerBoard';
import { SetupChecklist } from './SetupChecklist';

function Tiles({ items }) {
  return (
    // As many tiles per row as fit; long amounts wrap instead of leaving the card (report B13).
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3">
      {items.map(([label, value, tone]) => (
        <div key={label} className="lift min-w-0 rounded-2xl bg-sunk p-3">
          <dt className="text-xs text-ink-500">{label}</dt>
          <dd
            className={`mt-1 font-display leading-tight whitespace-nowrap tabular-nums ${
              String(value).length > 9 ? 'text-xl' : 'text-2xl sm:text-3xl'
            } ${tone ?? 'text-ink-900'}`}
          >
            <CountUp value={value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** True while printing: every section prints opened. */
const PrintAll = createContext(false);

/**
 * A month section shows a one-line summary and opens in place, so the owner does not scroll past
 * nine full sections (owner request 2026-12-14). An opened section takes the full row.
 */
function Section({ title, summary, link, children }) {
  const printing = useContext(PrintAll);
  const [open, setOpen] = useState(false);
  const shown = open || printing;
  const id = useId();
  return (
    <div className={shown ? 'sm:col-span-2 xl:col-span-3' : ''}>
      <Card
        className="h-full"
        title={title}
        actions={
          link && (
            <Link
              to={link.to}
              className="inline-flex min-h-11 items-center sm:min-h-0 text-sm text-brand-700 hover:underline"
            >
              {link.label} →
            </Link>
          )
        }
      >
        {summary && <p className="text-sm text-ink-700">{summary}</p>}
        <button
          type="button"
          className="no-print mt-2 inline-flex min-h-11 items-center sm:min-h-0 text-sm font-medium text-brand-700 hover:underline"
          aria-expanded={shown}
          aria-controls={shown ? id : undefined}
          onClick={() => setOpen(!open)}
        >
          {shown ? 'Show less' : 'Show details'} <span className="sr-only">of {title}</span>
        </button>
        {shown && (
          <div id={id} className="mt-4">
            {children}
          </div>
        )}
      </Card>
    </div>
  );
}

/** A plain table with numbers right-aligned (works on phones by scrolling sideways). */
function Table({ caption, columns, rows }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-left text-xs text-ink-500">
            {columns.map(([label], i) => (
              <th
                key={label}
                scope="col"
                className={`py-1 pr-3 font-medium ${i ? 'text-right' : ''}`}
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {rows.map((r, idx) => (
            <tr key={idx}>
              {columns.map(([label, get], i) => (
                <td key={label} className={`py-1.5 pr-3 ${i ? 'text-right tabular-nums' : ''}`}>
                  {get(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The clinic at a glance for the owner (report M02, M05): today's patients from the live queue, the
 * month's totals and each doctor's numbers. Only for hospitals that use the hospital product.
 */
function ClinicSection({ month }) {
  const today = useQuery({
    queryKey: ['queue', 'summary', 'owner'],
    queryFn: () => apiFetch('/queue/summary'),
    refetchInterval: 60_000,
  });
  const to = month === currentMonth() ? new Date().toLocaleDateString('en-CA') : monthEndOf(month);
  const stats = useQuery({
    queryKey: ['analytics', 'clinic', 'owner', month],
    queryFn: () => apiFetch(`/analytics/clinic?from=${month}-01&to=${to}`),
  });
  const sum = (key) => (today.data?.data ?? []).reduce((n, d) => n + (d.counts?.[key] ?? 0), 0);
  const t = stats.data?.totals;
  const newPatients = Object.values(stats.data?.newPatients ?? {}).reduce((a, b) => a + b, 0);
  return (
    <Section
      title="Clinic"
      link={{ to: '/clinic', label: 'Clinic today' }}
      summary={`${sum('completed')} patients seen today · ${
        sum('waiting') + sum('booked') + sum('called')
      } waiting now`}
    >
      <ErrorMessage error={today.error ?? stats.error} />
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-500 uppercase">Today</h3>
      <Tiles
        items={[
          ['Patients seen', sum('completed')],
          ['Waiting now', sum('waiting') + sum('booked') + sum('called')],
          ['With a doctor', sum('inConsultation')],
          ['No-shows', sum('noShow')],
        ]}
      />
      {t && (
        <>
          <h3 className="mt-5 mb-2 text-xs font-semibold tracking-wide text-ink-500 uppercase">
            {monthLabel(month)}
          </h3>
          <Tiles
            items={[
              ['Patients seen', t.seen],
              ['New patients', newPatients],
              ['No-show rate', `${t.noShowRate}%`],
              ['Average wait', `${t.averageWaitMinutes} min`],
            ]}
          />
          {stats.data.byDoctor?.length > 0 && (
            <div className="mt-4">
              <Table
                caption="Doctor-wise patients this month"
                columns={[
                  ['Doctor', (r) => r.doctor],
                  ['Seen', (r) => r.seen],
                  ['No-shows', (r) => r.noShows],
                  ['Avg consultation', (r) => `${r.averageConsultationMinutes} min`],
                ]}
                rows={stats.data.byDoctor}
              />
            </div>
          )}
        </>
      )}
    </Section>
  );
}

/** Last day of a 'YYYY-MM' month as 'YYYY-MM-DD'. */
function monthEndOf(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Organization-wide view for the owner (SRS §11), from GET /analytics/owner. */
export function OwnerDashboardPage() {
  const auth = useAuth();
  const [month, setMonth] = useState(currentMonth());
  const [range, setRange] = useState('14d');
  // Each product's part only when the organization uses it (an HR-only owner sees no clinic,
  // a hospital-only owner no staff and payroll).
  const usesHr = productVisible(auth, 'SUNTEK_MGT');
  const usesClinic = productVisible(auth, 'SUNTEK_OPS');
  const data = useQuery({
    queryKey: ['analytics', 'owner', month],
    queryFn: () => apiFetch(`/analytics/owner?month=${month}`),
    enabled: usesHr,
  });
  const d = data.data?.employeeStats ? data.data : null;
  const waiting = d?.payrollAnalytics.awaitingApproval;
  const awaiting = waiting?.netPaise && waiting.netPaise !== '0' ? waiting : null;
  const red = (n) => (n > 0 ? 'text-danger-700' : undefined);
  const [printing, setPrinting] = useState(false);
  const print = () => {
    flushSync(() => setPrinting(true));
    window.print();
    setPrinting(false);
  };

  return (
    <>
      <PageHeader
        title="Owner dashboard"
        description={`The whole organization at a glance · ${monthLabel(month)}`}
        actions={
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Month" htmlFor="od-month">
              <Input
                id="od-month"
                type="month"
                value={month}
                max={currentMonth()}
                onChange={(e) => e.target.value && setMonth(e.target.value)}
              />
            </Field>
            {/* Share with partners or the CA (report M10): the browser saves it as a PDF. */}
            <Button variant="secondary" className="no-print" onClick={print}>
              Print / save as PDF
            </Button>
          </div>
        }
      />
      <SetupChecklist />
      <OwnerBoard range={range} onRange={setRange} />
      <h2 className="mb-3 text-xs font-semibold tracking-wide text-ink-500 uppercase">
        Month in detail · {monthLabel(month)}
      </h2>
      <PrintAll.Provider value={printing}>
        {usesClinic && (
          <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <ClinicSection month={month} />
          </div>
        )}
        {/* Product cards (plan M6c), only for products the organization uses. */}
        {productOwnerCards()
          .filter((card) => productVisible(auth, card.product) && card.show(auth))
          .map(({ id, Component }) => (
            <div key={id} className="mb-6">
              <Component />
            </div>
          ))}
        {usesHr && data.isPending && <Spinner />}
        <ErrorMessage error={data.error} />
        {d && (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Section
              title="Employees"
              link={{ to: '/employees', label: 'Employees' }}
              summary={`${d.employeeStats.total} employees · ${d.employeeStats.newRegistrationsMonth} joined, ${d.employeeStats.exitsMonth} left this month`}
            >
              <Tiles
                items={[
                  ['Total', d.employeeStats.total],
                  ['Working (incl. on notice)', d.employeeStats.active],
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
                      <li key={dept} className="flex justify-between border-b border-ink-100 py-1">
                        <span>{dept}</span>
                        <span className="font-medium">{count}</span>
                      </li>
                    ))}
                </ul>
              )}
            </Section>

            <Section
              title="Attendance this month"
              link={{ to: '/attendance', label: 'Attendance' }}
              summary={`${d.attendanceAnalytics.presentDays} days worked · ${d.attendanceAnalytics.lateDays} late arrivals`}
            >
              <Tiles
                items={[
                  ['Days worked', d.attendanceAnalytics.presentDays],
                  ['Absent days', d.attendanceAnalytics.absentDays],
                  ['Late arrivals', d.attendanceAnalytics.lateDays],
                  ['Overtime hours', d.attendanceAnalytics.overtimeHours],
                ]}
              />
            </Section>
            <Section
              title="Tasks"
              link={{ to: '/tasks', label: 'Tasks' }}
              summary={`${d.taskAnalytics.completed} of ${d.taskAnalytics.total} done · ${d.taskAnalytics.overdue} overdue`}
            >
              <Tiles
                items={[
                  ['Total', d.taskAnalytics.total],
                  ['Completed', d.taskAnalytics.completed],
                  ['Open', d.taskAnalytics.pending],
                  ['Waiting for review', d.taskAnalytics.inReview ?? 0],
                  ['Cancelled', d.taskAnalytics.cancelled ?? 0],
                  ['Overdue', d.taskAnalytics.overdue, red(d.taskAnalytics.overdue)],
                ]}
              />
            </Section>
            <Section
              title="Leave (all time)"
              link={{ to: '/leave', label: 'Leave' }}
              summary={`${d.leaveAnalytics.pending} pending · ${d.leaveAnalytics.approved} approved`}
            >
              <Tiles
                items={[
                  ['Applications', d.leaveAnalytics.total],
                  ['Approved', d.leaveAnalytics.approved],
                  ['Rejected', d.leaveAnalytics.rejected],
                  ['Pending', d.leaveAnalytics.pending, red(d.leaveAnalytics.pending)],
                  ['Cancelled by employee', d.leaveAnalytics.cancelled ?? 0],
                ]}
              />
            </Section>
            <Section
              title="Financial requests (all time)"
              link={auth.can('claims.read') ? { to: '/claims', label: 'Audit requests' } : null}
              summary={`${d.financialAnalytics.pendingClaims} pending · ${inrPaise(
                d.financialAnalytics.totalOutstandingLoanAmount,
              )} still owed on loans`}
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
              <p className="mt-2 text-xs text-ink-500">
                Total approved in loans: {inrPaise(d.financialAnalytics.totalApprovedLoanAmount)}
              </p>
              {d.financialAnalytics.loans && (
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  {[
                    ['Loans', d.financialAnalytics.loans],
                    ['Salary advances', d.financialAnalytics.advances],
                  ].map(([label, l]) => (
                    <div key={label} className="col-span-2 sm:col-span-1">
                      <dt className="font-medium text-ink-700">{label}</dt>
                      <dd className="text-ink-600">
                        {l.awaitingPayout} waiting for payment ({inrPaise(l.awaitingPayoutAmount)})
                        · paid out {inrPaise(l.paidOutAmount)} · still owed{' '}
                        {inrPaise(l.outstandingAmount)}
                      </dd>
                    </div>
                  ))}
                  <div className="col-span-2">
                    <dt className="font-medium text-ink-700">Recovered this month</dt>
                    <dd className="text-ink-600">
                      {inrPaise(d.financialAnalytics.recoveredThisMonth.payroll)} from salaries,{' '}
                      {inrPaise(d.financialAnalytics.recoveredThisMonth.manual)} recorded by HR
                    </dd>
                  </div>
                </dl>
              )}
            </Section>

            <Section
              title="Payroll this month"
              link={{ to: '/payroll', label: 'Payroll' }}
              summary={
                awaiting
                  ? `Net pay ${inrPaise(awaiting.netPaise)} is waiting for your approval`
                  : `Net pay ${inrPaise(d.payrollAnalytics.totalNetPaise)} · ${d.payrollAnalytics.approvedRunsCount} of ${d.payrollAnalytics.runsCount} runs approved`
              }
            >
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
              <p className="mt-2 text-xs text-ink-500">
                Amounts include approved payroll runs only.
              </p>
              {d.payrollAnalytics.awaitingApproval?.netPaise &&
                d.payrollAnalytics.awaitingApproval.netPaise !== '0' && (
                  <p className="mt-3 rounded-lg bg-warning-50 px-3 py-2 text-sm text-warning-900">
                    Calculated and waiting for your approval: gross{' '}
                    {inrPaise(d.payrollAnalytics.awaitingApproval.grossPaise)}, net{' '}
                    {inrPaise(d.payrollAnalytics.awaitingApproval.netPaise)}.{' '}
                    <Link to="/payroll" className="font-medium underline">
                      Review and approve
                    </Link>
                  </p>
                )}
              {d.payrollAnalytics.byDepartment?.length > 0 && (
                <div className="mt-4">
                  <h3 className="mb-1 text-sm font-medium text-ink-700">By department</h3>
                  <Table
                    caption="Payroll by department"
                    columns={[
                      ['Department', (r) => r.department],
                      ['Employees', (r) => r.employees],
                      ['Gross', (r) => inrPaise(r.grossPaise)],
                      ['Net', (r) => inrPaise(r.netPaise)],
                    ]}
                    rows={d.payrollAnalytics.byDepartment}
                  />
                </div>
              )}
            </Section>

            {d.trends?.length > 0 && (
              <Section
                title="Last six months"
                summary="Headcount, attendance, leave, tasks and net pay, month by month"
              >
                <Table
                  caption="Monthly trends"
                  columns={[
                    ['Month', (r) => monthLabel(r.month)],
                    ['Headcount', (r) => r.headcount],
                    ['Joined', (r) => r.joined],
                    ['Left', (r) => r.exited],
                    ['Days present', (r) => r.presentDays],
                    ['Late days', (r) => r.lateDays],
                    ['Leave days', (r) => r.leaveDays],
                    ['Tasks done', (r) => r.tasksCompleted],
                    ['Net pay', (r) => inrPaise(r.netPayPaise)],
                  ]}
                  rows={d.trends}
                />
              </Section>
            )}

            {auth.can('audit.read') && (
              <p className="text-sm text-ink-600 sm:col-span-2 xl:col-span-3">
                Who approved or changed what:{' '}
                <Link to="/audit" className="text-brand-700 underline">
                  open the audit log
                </Link>
                .
              </p>
            )}
          </div>
        )}
      </PrintAll.Provider>
    </>
  );
}
