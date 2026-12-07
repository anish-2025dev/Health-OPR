/*
 * Role dashboards of the HR product: HR (people in the caller's branch scope) and the employee's
 * own view. Six months by month, ending with the current month.
 */
import { Link } from 'react-router';
import { BarChart, RingGauge } from '@/components/charts';
import { useAuth } from '@/features/auth/auth-context';
import { useRoleView, useSelfAnalytics } from './role-analytics-api';
import { ChartCard, ChartGrid, DashboardState, HBars, KpiRow, KpiTile, TrendLine } from './shared';
import { inrPaise, keyLabel, plural, rupeesForChart } from './format';

const pct = (v) => (v === null || v === undefined ? '—' : `${v}%`);
const monthTable = (caption, rows, columns) => ({
  caption,
  columns: [['Month', (m) => keyLabel(m.month)], ...columns],
  rows,
});

/** "↑ 2.1 pts vs Nov" style chip text for a rate (words and an arrow, not color alone). */
function trendNote(rows, get, unit = ' pts', { lowerIsBetter = false } = {}) {
  const withValue = rows.filter((r) => get(r) !== null && get(r) !== undefined);
  if (withValue.length < 2) return null;
  const [prev, last] = withValue.slice(-2);
  const diff = Math.round((get(last) - get(prev)) * 10) / 10;
  if (diff === 0) return { text: `Same as ${keyLabel(prev.month)}`, tone: 'neutral' };
  return {
    text: `${diff > 0 ? '↑' : '↓'} ${Math.abs(diff)}${unit} vs ${keyLabel(prev.month).split(' ')[0]}`,
    tone: diff > 0 !== lowerIsBetter ? 'good' : 'warn',
  };
}

// ------------------------------------------------------------------------------------------ HR
export function HrDashboard() {
  const auth = useAuth();
  const q = useRoleView('hr');
  const d = q.data && !q.data.data ? q.data : null;
  if (!d) return <DashboardState query={q} />;
  const t = d.today;
  const current = d.months.at(-1);
  const rateTrend = trendNote(d.months, (m) => m.attendanceRate);
  const waiting =
    d.pending.leaveRequests +
    d.pending.corrections +
    (d.pending.loans ?? 0) +
    (d.pending.advances ?? 0) +
    (d.pending.claims ?? 0);
  const pending = [
    ['Leave requests', d.pending.leaveRequests, '/leave'],
    ['Attendance corrections', d.pending.corrections, '/attendance/requests'],
    ...(d.pending.loans !== undefined
      ? [
          ['Loans', d.pending.loans, '/claims'],
          ['Salary advances', d.pending.advances, '/claims'],
          ['Other claims', d.pending.claims, '/claims'],
          ['Approved, waiting for payout', d.pending.awaitingPayout, '/claims'],
        ]
      : []),
  ];
  const leaveDays = d.leaveByType.reduce((n, l) => n + l.days, 0);
  return (
    <div>
      <KpiRow label="People">
        <KpiTile
          label="Headcount"
          value={d.headcount.working}
          note={
            d.headcount.byStatus.on_notice
              ? `${d.headcount.byStatus.on_notice} on notice`
              : 'Working now'
          }
          tone="brand"
        />
        <KpiTile
          label="In today"
          value={`${t.checkedIn} / ${t.headcount}`}
          note={t.late ? `${t.late} late` : 'No one late'}
          tone={t.late ? 'warn' : 'good'}
        />
        <KpiTile
          label="Attendance rate"
          value={pct(current.attendanceRate)}
          note={rateTrend?.text ?? 'This month'}
          tone={rateTrend?.tone ?? 'neutral'}
        />
        <KpiTile
          label="Waiting for a decision"
          value={waiting}
          note={waiting ? 'Leave, corrections, claims' : 'All decided'}
          tone={waiting ? 'warn' : 'good'}
        />
      </KpiRow>
      <ChartGrid>
        <ChartCard title="Staff in today" note={t.onLeave ? `${t.onLeave} on leave` : 'Today'}>
          <div className="flex flex-wrap items-center gap-6">
            <RingGauge
              value={t.checkedIn}
              max={Math.max(t.headcount, 1)}
              center={`${t.checkedIn}/${t.headcount}`}
              label={`${t.checkedIn} of ${t.headcount} staff checked in today, ${t.late} late, ${t.onLeave} on leave`}
            />
            <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-1.5 text-sm">
              <dt className="text-ink-600">Checked in</dt>
              <dd className="text-right font-semibold tabular-nums">{t.checkedIn}</dd>
              <dt className="text-ink-600">Late</dt>
              <dd className="text-right font-semibold tabular-nums">{t.late}</dd>
              <dt className="text-ink-600">On leave</dt>
              <dd className="text-right font-semibold tabular-nums">{t.onLeave}</dd>
              <dt className="text-ink-600">Not in yet</dt>
              <dd className="text-right font-semibold tabular-nums">
                {Math.max(0, t.headcount - t.checkedIn - t.onLeave)}
              </dd>
            </dl>
          </div>
        </ChartCard>
        <ChartCard
          title="Attendance rate"
          note="Days worked of days expected"
          empty={!d.months.some((m) => m.attendanceRate !== null)}
          table={monthTable('Attendance rate by month', d.months, [
            ['Days worked', (m) => m.worked],
            ['Absent', (m) => m.absent],
            ['Rate', (m) => pct(m.attendanceRate)],
          ])}
        >
          <TrendLine
            data={d.months
              .filter((m) => m.attendanceRate !== null)
              .map((m) => ({ label: keyLabel(m.month), value: m.attendanceRate }))}
            label={`Attendance rate, last six months: ${pct(current.attendanceRate)} this month`}
            format={pct}
          />
        </ChartCard>
        <ChartCard
          title="Late arrivals"
          note="Days with a late check-in"
          empty={!d.months.some((m) => m.late)}
          emptyText="No late arrivals in six months."
          table={monthTable('Late arrivals by month', d.months, [['Late days', (m) => m.late]])}
        >
          <BarChart
            data={d.months.map((m) => ({
              label: keyLabel(m.month),
              value: m.late,
              tip: `${keyLabel(m.month)}: ${plural(m.late, 'late day')}`,
            }))}
            label={`Late arrivals, last six months: ${d.months.reduce((n, m) => n + m.late, 0)}`}
          />
        </ChartCard>
        <ChartCard
          title="Leave by type"
          note={`${leaveDays} days approved, six months`}
          empty={!d.leaveByType.length}
          emptyText="No approved leave in six months."
          table={{
            caption: 'Approved leave by type',
            columns: [
              ['Type', (r) => r.type],
              ['Days', (r) => r.days],
              ['Requests', (r) => r.requests],
            ],
            rows: d.leaveByType,
          }}
        >
          <HBars
            data={d.leaveByType.map((l) => ({
              label: l.type,
              value: l.days,
              text: plural(l.days, 'day'),
            }))}
            label="Approved leave days by type, last six months"
          />
        </ChartCard>
        <ChartCard title="Waiting for a decision" note="Now">
          <ul className="divide-y divide-ink-100 text-sm">
            {pending.map(([label, n, to]) => (
              <li key={label} className="flex items-center justify-between gap-3 py-2">
                <Link to={to} className="text-brand-700 hover:underline">
                  {label}
                </Link>
                <span
                  className={`min-w-8 rounded-full px-2.5 py-0.5 text-center text-sm font-bold tabular-nums ${
                    n ? 'bg-accent text-on-bright' : 'bg-sunk text-ink-600'
                  }`}
                >
                  {n}
                </span>
              </li>
            ))}
          </ul>
        </ChartCard>
        {d.payroll && (
          <ChartCard
            title="Payroll"
            note="Approved net pay by month"
            empty={!d.payroll.some((p) => p.netPaise !== '0' || p.awaitingApprovalNetPaise !== '0')}
            table={monthTable('Payroll by month', d.payroll, [
              ['Net pay (approved)', (p) => inrPaise(p.netPaise)],
              ['Waiting for approval', (p) => inrPaise(p.awaitingApprovalNetPaise)],
            ])}
          >
            <BarChart
              data={d.payroll.map((p) => ({
                label: keyLabel(p.month),
                value: rupeesForChart(p.netPaise),
                tip:
                  p.netPaise === '0' && p.awaitingApprovalNetPaise !== '0'
                    ? `${keyLabel(p.month)}: ${inrPaise(p.awaitingApprovalNetPaise)} waiting for approval`
                    : `${keyLabel(p.month)}: ${inrPaise(p.netPaise)}`,
              }))}
              label="Approved net pay, last six months"
            />
          </ChartCard>
        )}
        <ChartCard
          title="Headcount by department"
          note="Working now"
          empty={!d.headcount.byDepartment.length}
          table={{
            caption: 'Headcount by department',
            columns: [
              ['Department', (r) => r.department],
              ['Employees', (r) => r.employees],
            ],
            rows: d.headcount.byDepartment,
          }}
        >
          <HBars
            data={d.headcount.byDepartment.map((x) => ({
              label: x.department,
              value: x.employees,
            }))}
            label="Working employees by department"
          />
        </ChartCard>
      </ChartGrid>
      {auth.can('employees.read') && (
        <p className="mt-4 text-sm">
          <Link to="/attendance" className="text-brand-700 hover:underline">
            Open attendance →
          </Link>
        </p>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------ me
export function SelfDashboard() {
  const q = useSelfAnalytics();
  const d = q.data;
  if (!d) return <DashboardState query={q} />;
  const m = d.thisMonth;
  const lateTrend = trendNote(d.months, (x) => x.late, '', { lowerIsBetter: true });
  const available = d.leave.balances.filter((b) => b.available !== null);
  const lastPay = d.payslips.at(-1);
  return (
    <div>
      <KpiRow label="My month">
        <KpiTile
          label="Days worked"
          value={m.worked}
          note={m.expected ? `of ${m.expected} expected` : 'This month'}
          tone="brand"
        />
        <KpiTile
          label="Late this month"
          value={m.late}
          note={lateTrend ? lateTrend.text.replace('pts', '') : 'This month'}
          tone={m.late ? 'warn' : 'good'}
        />
        <KpiTile
          label="Leave available"
          value={plural(
            available.reduce((n, b) => n + b.available, 0),
            'day',
          )}
          note={`Leave year ${d.leave.year}`}
        />
        <KpiTile
          label="Last net pay"
          value={lastPay ? inrPaise(lastPay.netPaise) : '—'}
          note={lastPay ? keyLabel(lastPay.month) : 'No payslip yet'}
          tone="good"
        />
      </KpiRow>
      <ChartGrid>
        <ChartCard title="My attendance this month" note={keyLabel(m.month)}>
          <div className="flex flex-wrap items-center gap-6">
            <RingGauge
              value={m.worked}
              max={Math.max(m.expected, 1)}
              center={pct(m.attendanceRate)}
              label={`This month: ${m.worked} of ${m.expected} expected days worked, ${m.late} late, ${m.onLeave} on leave`}
            />
            <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-1.5 text-sm">
              <dt className="text-ink-600">Worked</dt>
              <dd className="text-right font-semibold tabular-nums">{m.worked}</dd>
              <dt className="text-ink-600">Late</dt>
              <dd className="text-right font-semibold tabular-nums">{m.late}</dd>
              <dt className="text-ink-600">Absent</dt>
              <dd className="text-right font-semibold tabular-nums">{m.absent}</dd>
              <dt className="text-ink-600">On leave</dt>
              <dd className="text-right font-semibold tabular-nums">{m.onLeave}</dd>
            </dl>
          </div>
          <p className="mt-3 text-sm">
            <Link to="/my-attendance" className="text-brand-700 hover:underline">
              My attendance →
            </Link>
          </p>
        </ChartCard>
        <ChartCard
          title="Late days"
          note="Last six months"
          empty={!d.months.some((x) => x.late)}
          emptyText="No late days in six months."
          table={monthTable('Late days by month', d.months, [['Late days', (x) => x.late]])}
        >
          <BarChart
            data={d.months.map((x) => ({
              label: keyLabel(x.month),
              value: x.late,
              tip: `${keyLabel(x.month)}: ${plural(x.late, 'late day')}`,
            }))}
            label={`My late days, last six months: ${d.months.reduce((n, x) => n + x.late, 0)}`}
          />
        </ChartCard>
        <ChartCard
          title="Leave balance"
          note={`Leave year ${d.leave.year}`}
          empty={!available.length}
          emptyText="No leave types with a balance."
          table={{
            caption: 'Leave balance',
            columns: [
              ['Type', (r) => r.type],
              ['Available', (r) => r.available],
              ['Used', (r) => r.used],
              ['Pending', (r) => r.pending],
            ],
            rows: available,
          }}
        >
          <HBars
            data={available.map((b) => ({
              label: b.type,
              value: b.available,
              text: `${plural(b.available, 'day')} left${b.used ? ` · ${b.used} used` : ''}`,
            }))}
            label="My leave balance by type"
          />
          <p className="mt-3 text-sm">
            <Link to="/my-leave" className="text-brand-700 hover:underline">
              Apply for leave →
            </Link>
          </p>
        </ChartCard>
        <ChartCard
          title="My payslips"
          note="Net pay, last six"
          empty={!d.payslips.length}
          emptyText="No payslip has been released yet."
          table={monthTable('Net pay by month', d.payslips, [
            ['Net pay', (p) => inrPaise(p.netPaise)],
          ])}
        >
          <BarChart
            data={d.payslips.map((p) => ({
              label: keyLabel(p.month),
              value: rupeesForChart(p.netPaise),
              tip: `${keyLabel(p.month)}: ${inrPaise(p.netPaise)}`,
            }))}
            label={`My net pay, last ${d.payslips.length} payslips`}
          />
          <p className="mt-3 text-sm">
            <Link to="/my-payslips" className="text-brand-700 hover:underline">
              My payslips →
            </Link>
          </p>
        </ChartCard>
      </ChartGrid>
    </div>
  );
}
