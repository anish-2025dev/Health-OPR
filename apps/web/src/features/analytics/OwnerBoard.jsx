/*
 * The top of the owner dashboard (owner request: analytics with motion). KPI tiles that count up,
 * patients seen over a chosen range, staff in today as a ring, six months of payroll, collections,
 * and the decisions waiting for the owner. Each part appears only when the organization uses its
 * product and the person may read it: an HR-only owner makes no clinic calls, a hospital-only owner
 * no HR calls. Figures come from GET /analytics/role/clinic and /analytics/role/hr.
 */
import { useAuth } from '@/features/auth/auth-context';
import { productVisible } from '@/app/access';
import { BarChart, LineChart, RingGauge } from '@/components/charts';
import { useApprovals } from '@/features/approvals/use-approvals';
import { useRoleView } from '@/features/role-analytics/role-analytics-api';
import { ChartCard, KpiRow, KpiTile, RangeControl } from '@/features/role-analytics/shared';
import {
  inrPaise,
  keyLabel,
  plural,
  rangeLabel,
  rupeesForChart,
  trimHours,
} from '@/features/role-analytics/format';
import { WaitingForYou } from './WaitingForYou';

const real = (q) => (q.data && !Array.isArray(q.data.data) ? q.data : null);

function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export function OwnerBoard({ range, onRange }) {
  const auth = useAuth();
  const usesClinic = productVisible(auth, 'SUNTEK_OPS') && auth.can('intelligence.read');
  const usesHr =
    productVisible(auth, 'SUNTEK_MGT') && auth.can('employees.read') && auth.can('attendance.read');
  const clinicQ = useRoleView('clinic', range, { enabled: usesClinic });
  const hrQ = useRoleView('hr', undefined, { enabled: usesHr });
  const approvals = useApprovals();
  const clinic = usesClinic ? real(clinicQ) : null;
  const hr = usesHr ? real(hrQ) : null;
  const firstName = (auth.me?.user?.fullName ?? '').split(' ')[0];
  const period = rangeLabel(range).toLowerCase();

  const queue = clinic?.queue;
  const seen = queue ? trimHours(queue.series, (s) => s.bookings > 0) : [];
  const billing = clinic?.billing;
  const pay = billing ? trimHours(billing.series, (s) => s.payments > 0) : [];
  const payroll = hr?.payroll ?? [];
  const lastPaid = [...payroll].reverse().find((p) => p.netPaise !== '0');
  const today = hr?.today;
  const waiting = approvals.items.some((i) => i.loading) ? '—' : approvals.total;

  return (
    <section aria-labelledby="owner-board-title" className="mb-8">
      <div className="rise mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="owner-board-title" className="font-display text-2xl text-ink-900">
            {greeting()}
            {firstName ? `, ${firstName}` : ''}
          </h2>
          <p className="text-sm text-ink-600">
            {new Date().toLocaleDateString('en-IN', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
            {usesClinic ? ` · clinic figures for ${period}` : ''}
          </p>
        </div>
        {usesClinic && <RangeControl value={range} onChange={onRange} />}
      </div>

      <KpiRow label="Owner key numbers">
        {queue && (
          <KpiTile
            label="Patients seen"
            value={queue.totals.seen}
            note={
              queue.totals.averageWaitMinutes === null
                ? rangeLabel(range)
                : `Average wait ${queue.totals.averageWaitMinutes} min`
            }
            tone={queue.totals.averageWaitMinutes > 25 ? 'warn' : 'brand'}
          />
        )}
        {billing && (
          <KpiTile
            label="Collected"
            value={inrPaise(billing.collectedPaise)}
            note={plural(billing.payments, 'payment')}
            tone="good"
          />
        )}
        {today && (
          <KpiTile
            label="Staff in today"
            value={`${today.checkedIn} / ${today.headcount}`}
            note={today.late ? `${today.late} late` : 'No one late'}
            tone={today.late ? 'warn' : 'good'}
          />
        )}
        {approvals.items.length > 0 && (
          <KpiTile
            label="Waiting for you"
            value={waiting}
            note={waiting === 0 ? 'All decided' : 'Decisions to make'}
            tone={waiting === 0 ? 'good' : 'warn'}
          />
        )}
        {lastPaid && (
          <KpiTile
            label="Net pay"
            value={inrPaise(lastPaid.netPaise)}
            note={`${keyLabel(lastPaid.month)} · ${plural(lastPaid.employees, 'employee')}`}
            tone="neutral"
          />
        )}
      </KpiRow>

      <div className="stagger grid gap-4 lg:grid-cols-3">
        {queue && (
          <ChartCard
            className="lg:col-span-2"
            title="Patients seen"
            note={rangeLabel(range)}
            empty={!seen.some((s) => s.seen > 0)}
            table={{
              caption: `Patients seen, ${period}`,
              columns: [
                ['Period', (s) => keyLabel(s.key)],
                ['Seen', (s) => s.seen],
              ],
              rows: seen,
            }}
          >
            <LineChart
              key={range}
              data={seen.map((s) => ({ label: keyLabel(s.key), value: s.seen }))}
              label={`Patients seen, ${period}: ${queue.totals.seen} in all`}
              format={(v) => plural(v, 'patient')}
            />
          </ChartCard>
        )}
        {today && (
          <ChartCard
            title="Staff in today"
            note={today.onLeave ? `${today.onLeave} on leave` : null}
            empty={today.headcount === 0}
            emptyText="No working employees yet."
          >
            <div className="flex flex-col items-center gap-3 py-2">
              <RingGauge
                value={today.checkedIn}
                max={Math.max(today.headcount, 1)}
                label={`${today.checkedIn} of ${today.headcount} staff checked in today`}
                center={`${today.checkedIn}/${today.headcount}`}
              />
              <p className="text-sm text-ink-600">
                {plural(today.checkedIn, 'person', 'people')} checked in
                {today.late ? `, ${today.late} late` : ''}
              </p>
            </div>
          </ChartCard>
        )}
        {payroll.length > 0 && (
          <ChartCard
            className={queue ? '' : 'lg:col-span-2'}
            title="Payroll"
            note="Net pay, last six months"
            empty={!payroll.some((p) => p.netPaise !== '0' || p.awaitingApprovalNetPaise !== '0')}
            emptyText="No payroll has been run in these months."
            table={{
              caption: 'Net pay by month',
              columns: [
                ['Month', (p) => keyLabel(p.month)],
                ['Approved net pay', (p) => inrPaise(p.netPaise)],
                ['Waiting for approval', (p) => inrPaise(p.awaitingApprovalNetPaise)],
              ],
              rows: payroll,
            }}
          >
            <BarChart
              data={payroll.map((p) => {
                const approved = p.netPaise !== '0';
                const paise = approved ? p.netPaise : p.awaitingApprovalNetPaise;
                return {
                  label: keyLabel(p.month).split(' ')[0],
                  value: rupeesForChart(paise),
                  tip: `${keyLabel(p.month)}: ${inrPaise(paise)}${
                    !approved && paise !== '0' ? ' (waiting for approval)' : ''
                  }`,
                };
              })}
              label={`Net pay by month: ${payroll
                .map((p) => `${keyLabel(p.month)} ${inrPaise(p.netPaise)}`)
                .join(', ')}`}
            />
            {payroll.some((p) => p.netPaise === '0' && p.awaitingApprovalNetPaise !== '0') && (
              <p className="mt-2 text-xs text-ink-500">
                Months not yet approved show the calculated amount.
              </p>
            )}
          </ChartCard>
        )}
        {billing && (
          <ChartCard
            className={payroll.length ? 'lg:col-span-2' : 'lg:col-span-3'}
            title="Collections"
            note={rangeLabel(range)}
            empty={!pay.some((s) => s.payments > 0)}
            table={{
              caption: `Payments received, ${period}`,
              columns: [
                ['Period', (s) => keyLabel(s.key)],
                ['Collected', (s) => inrPaise(s.collectedPaise)],
                ['Payments', (s) => s.payments],
              ],
              rows: pay,
            }}
          >
            <LineChart
              key={range}
              data={pay.map((s) => ({
                label: keyLabel(s.key),
                value: rupeesForChart(s.collectedPaise),
              }))}
              label={`Collections, ${period}: ${inrPaise(billing.collectedPaise)} in all`}
              format={(v) => `₹${v.toLocaleString('en-IN')}`}
            />
          </ChartCard>
        )}
      </div>

      <div className="mt-4">
        <WaitingForYou />
      </div>
    </section>
  );
}
