/*
 * Role dashboards of the hospital product: clinic manager, doctor (own numbers), front desk, ward,
 * pharmacy and lab. Figures come from GET /analytics/role/<view>; clinical data arrives as counts
 * only. Charts are keyed by range so they animate again when the range changes.
 */
import { Link } from 'react-router';
import { BarChart, Donut, RingGauge } from '@/components/charts';
import { Badge } from '@/components/ui';
import { useRoleView } from './role-analytics-api';
import {
  ChartCard,
  ChartGrid,
  DashboardState,
  GroupedBars,
  HBars,
  KpiRow,
  KpiTile,
  TrendLine,
} from './shared';
import {
  axisLabel,
  inrPaise,
  keyLabel,
  plural,
  rangeLabel,
  rupeesForChart,
  trimHours,
} from './format';

const pct = (v) => (v === null || v === undefined ? '—' : `${v}%`);
const mins = (v) => (v === null || v === undefined ? '—' : `${v} min`);
const hrs = (v) => (v === null || v === undefined ? '—' : `${v} h`);

/** Points of a series that have a value (rates and averages are null on days without visits). */
const points = (series, get) =>
  series
    .filter((s) => get(s) !== null && get(s) !== undefined)
    .map((s) => ({ label: keyLabel(s.key), value: get(s) }));
const bars = (series, get, tip) =>
  series.map((s, i) => ({
    label: axisLabel(s.key, i),
    value: get(s),
    ...(tip || axisLabel(s.key, i) !== keyLabel(s.key)
      ? { tip: `${keyLabel(s.key)}: ${tip ? tip(s) : get(s)}` }
      : {}),
  }));
const seriesTable = (caption, series, columns) => ({
  caption,
  columns: [['Period', (s) => keyLabel(s.key)], ...columns],
  rows: series,
});
const any = (series, get) => series.some((s) => (get(s) ?? 0) > 0);

const STATUS_GROUPS = [
  ['Waiting for sample', ['ordered', 'sample_collected']],
  ['In progress', ['in_progress', 'resulted']],
  ['Released', ['released']],
  ['Cancelled', ['cancelled']],
];
const statusParts = (byStatus) =>
  STATUS_GROUPS.map(([label, keys]) => ({
    label,
    value: keys.reduce((s, k) => s + (byStatus?.[k] ?? 0), 0),
  }));

function useView(view, range) {
  const q = useRoleView(view, range);
  return { q, d: q.data && !q.data.data ? q.data : null };
}

// ------------------------------------------------------------------------------------ clinic
export function ClinicDashboard({ range }) {
  const { q, d } = useView('clinic', range);
  if (!d) return <DashboardState query={q} />;
  const period = rangeLabel(range).toLowerCase();
  const queue = d.queue;
  const qs = queue ? trimHours(queue.series, (s) => s.bookings > 0) : [];
  const ipd = d.ipd ? trimHours(d.ipd.series, (s) => s.admissions + s.discharges > 0) : [];
  const pay = d.billing ? trimHours(d.billing.series, (s) => s.payments > 0) : [];
  const lab = d.lab ? trimHours(d.lab.series, (s) => s.released > 0) : [];
  return (
    <div key={range}>
      <KpiRow>
        {queue && (
          <KpiTile
            label="Patients seen"
            value={queue.totals.seen}
            note={`No-shows ${pct(queue.totals.noShowRate)}`}
            tone={queue.totals.noShowRate > 15 ? 'warn' : 'neutral'}
          />
        )}
        {queue && (
          <KpiTile
            label="Average wait"
            value={mins(queue.totals.averageWaitMinutes)}
            note={`Consultation ${mins(queue.totals.averageConsultationMinutes)}`}
            tone={queue.totals.averageWaitMinutes > 25 ? 'warn' : 'good'}
          />
        )}
        {d.ipd && (
          <KpiTile
            label="Bed occupancy"
            value={pct(d.ipd.occupancyPercent)}
            note={`${d.ipd.occupiedNow} of ${d.ipd.bedsInService} beds now`}
            tone="brand"
          />
        )}
        {d.billing && (
          <KpiTile
            label="Collected"
            value={inrPaise(d.billing.collectedPaise)}
            note={plural(d.billing.payments, 'payment')}
            tone="good"
          />
        )}
      </KpiRow>
      <ChartGrid>
        {queue && (
          <ChartCard
            title="Patients seen"
            note={rangeLabel(range)}
            empty={!any(qs, (s) => s.seen)}
            table={seriesTable('Patients seen', qs, [
              ['Seen', (s) => s.seen],
              ['No-shows', (s) => s.noShows],
            ])}
          >
            <TrendLine
              data={qs.map((s) => ({ label: keyLabel(s.key), value: s.seen }))}
              label={`Patients seen, ${period}: ${queue.totals.seen} in all`}
              format={(v) => plural(v, 'patient')}
            />
          </ChartCard>
        )}
        {queue && (
          <ChartCard
            title="No-show rate"
            note="No-shows of patients due"
            empty={!points(qs, (s) => s.noShowRate).length}
            table={seriesTable('No-show rate', qs, [['No-show rate', (s) => pct(s.noShowRate)]])}
          >
            <TrendLine
              data={points(qs, (s) => s.noShowRate)}
              label={`No-show rate, ${period}: ${pct(queue.totals.noShowRate)} overall`}
              format={pct}
            />
          </ChartCard>
        )}
        {queue && (
          <ChartCard
            title="Average wait"
            note="Check-in to call"
            empty={!points(qs, (s) => s.averageWaitMinutes).length}
            table={seriesTable('Average wait', qs, [
              ['Minutes', (s) => mins(s.averageWaitMinutes)],
            ])}
          >
            <TrendLine
              data={points(qs, (s) => s.averageWaitMinutes)}
              label={`Average wait, ${period}: ${mins(queue.totals.averageWaitMinutes)} overall`}
              format={mins}
            />
          </ChartCard>
        )}
        {queue && (
          <ChartCard
            title="Doctor utilisation"
            note="Hours in consultation"
            empty={!queue.doctors.length}
            table={{
              caption: 'Doctor utilisation',
              columns: [
                ['Doctor', (r) => r.doctor],
                ['Patients seen', (r) => r.seen],
                ['Hours in consultation', (r) => r.consultHours],
                ['No-shows', (r) => r.noShows],
              ],
              rows: queue.doctors,
            }}
          >
            <HBars
              data={queue.doctors.map((x) => ({
                label: x.doctor,
                value: x.consultHours,
                text: `${x.consultHours} h · ${x.seen} seen`,
              }))}
              label={`Hours in consultation by doctor, ${period}`}
            />
          </ChartCard>
        )}
        {d.ipd && (
          <ChartCard
            title="Bed occupancy"
            note={`${d.ipd.inpatients} admitted now`}
            empty={!points(ipd, (s) => s.occupancyPercent).length}
            table={seriesTable('Bed occupancy', ipd, [
              ['Occupied beds', (s) => s.occupied ?? '—'],
              ['Occupancy', (s) => pct(s.occupancyPercent)],
            ])}
          >
            <TrendLine
              data={points(ipd, (s) => s.occupancyPercent)}
              label={`Bed occupancy, ${period}: ${pct(d.ipd.occupancyPercent)} now`}
              format={pct}
            />
          </ChartCard>
        )}
        {d.billing && (
          <ChartCard
            title="Collections"
            note="Payments received"
            empty={!any(pay, (s) => s.payments)}
            table={seriesTable('Collections', pay, [
              ['Collected', (s) => inrPaise(s.collectedPaise)],
              ['Payments', (s) => s.payments],
            ])}
          >
            <BarChart
              data={bars(
                pay,
                (s) => rupeesForChart(s.collectedPaise),
                (s) => inrPaise(s.collectedPaise),
              )}
              label={`Collections, ${period}: ${inrPaise(d.billing.collectedPaise)} in all`}
            />
          </ChartCard>
        )}
        {d.lab && (
          <ChartCard
            title="Lab turnaround"
            note="Median, order to release"
            empty={!points(lab, (s) => s.medianTurnaroundHours).length}
            table={seriesTable('Lab turnaround', lab, [
              ['Released', (s) => s.released],
              ['Median hours', (s) => hrs(s.medianTurnaroundHours)],
            ])}
          >
            <TrendLine
              data={points(lab, (s) => s.medianTurnaroundHours)}
              label={`Median lab turnaround, ${period}: ${hrs(d.lab.medianTurnaroundHours)} overall`}
              format={hrs}
            />
          </ChartCard>
        )}
      </ChartGrid>
    </div>
  );
}

// ------------------------------------------------------------------------------------ doctor
export function DoctorDashboard({ range }) {
  const { q, d } = useView('doctor', range);
  if (!d) return <DashboardState query={q} />;
  if (!d.doctor) {
    return (
      <p className="text-sm text-ink-600">
        Your login is not linked to a doctor profile yet, so there are no numbers to show. Ask your
        clinic manager to link it.
      </p>
    );
  }
  const period = rangeLabel(range).toLowerCase();
  const s = trimHours(d.queue.series, (x) => x.bookings > 0);
  const t = d.today;
  const notes = [
    { label: 'Signed', value: d.notes.signed },
    { label: 'Drafts open', value: d.notes.drafts },
  ];
  const labParts = d.labOrders ? statusParts(d.labOrders) : [];
  return (
    <div key={range}>
      <KpiRow label="My numbers">
        <KpiTile
          label="Patients seen"
          value={d.queue.totals.seen}
          note={rangeLabel(range)}
          tone="brand"
        />
        <KpiTile
          label="Average consultation"
          value={mins(d.queue.totals.averageConsultationMinutes)}
          note={`Wait ${mins(d.queue.totals.averageWaitMinutes)}`}
        />
        <KpiTile
          label="No-shows"
          value={d.queue.totals.noShows}
          note={`Rate ${pct(d.queue.totals.noShowRate)}`}
          tone={d.queue.totals.noShowRate > 15 ? 'warn' : 'neutral'}
        />
        <KpiTile
          label="Notes signed"
          value={d.notes.signed}
          note={d.notes.drafts ? `${plural(d.notes.drafts, 'draft')} to sign` : 'No drafts open'}
          tone={d.notes.drafts ? 'warn' : 'good'}
        />
      </KpiRow>
      <ChartGrid>
        <ChartCard title="Today's queue" note={`${d.doctor.name}`}>
          <div className="flex flex-wrap items-center gap-6">
            <RingGauge
              value={t.completed}
              max={Math.max(t.total, 1)}
              center={`${t.completed}/${t.total}`}
              label={`Today's queue: ${t.completed} of ${t.total} patients seen`}
            />
            <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-1.5 text-sm">
              <dt className="text-ink-600">Seen</dt>
              <dd className="text-right font-semibold tabular-nums">{t.completed}</dd>
              <dt className="text-ink-600">Waiting</dt>
              <dd className="text-right font-semibold tabular-nums">{t.waiting}</dd>
              <dt className="text-ink-600">With you</dt>
              <dd className="text-right font-semibold tabular-nums">{t.inConsultation}</dd>
              <dt className="text-ink-600">No-shows</dt>
              <dd className="text-right font-semibold tabular-nums">{t.noShows}</dd>
            </dl>
          </div>
          <p className="mt-3 text-sm">
            <Link to="/reception" className="text-brand-700 hover:underline">
              Open my queue →
            </Link>
          </p>
        </ChartCard>
        <ChartCard
          title="My patients seen"
          note={rangeLabel(range)}
          empty={!any(s, (x) => x.seen)}
          table={seriesTable('My patients seen', s, [
            ['Seen', (x) => x.seen],
            ['No-shows', (x) => x.noShows],
          ])}
        >
          <BarChart
            data={bars(
              s,
              (x) => x.seen,
              (x) => plural(x.seen, 'patient'),
            )}
            label={`Patients I saw, ${period}: ${d.queue.totals.seen}`}
          />
        </ChartCard>
        <ChartCard
          title="My average consultation"
          note="Start to finish"
          empty={!points(s, (x) => x.averageConsultationMinutes).length}
          table={seriesTable('My average consultation', s, [
            ['Minutes', (x) => mins(x.averageConsultationMinutes)],
          ])}
        >
          <TrendLine
            data={points(s, (x) => x.averageConsultationMinutes)}
            label={`My average consultation, ${period}: ${mins(d.queue.totals.averageConsultationMinutes)}`}
            format={mins}
          />
        </ChartCard>
        <ChartCard
          title="My no-shows"
          note={rangeLabel(range)}
          empty={!any(s, (x) => x.noShows)}
          emptyText="No no-shows in this period."
          table={seriesTable('My no-shows', s, [['No-shows', (x) => x.noShows]])}
        >
          <BarChart
            data={bars(
              s,
              (x) => x.noShows,
              (x) => plural(x.noShows, 'no-show'),
            )}
            label={`My no-shows, ${period}: ${d.queue.totals.noShows}`}
          />
        </ChartCard>
        <ChartCard
          title="Signed notes and drafts"
          note="Signed in period · drafts open now"
          empty={!d.notes.signed && !d.notes.drafts}
          table={{
            caption: 'Signed notes and drafts',
            columns: [
              ['Notes', (r) => r.label],
              ['Count', (r) => r.value],
            ],
            rows: notes,
          }}
        >
          <Donut
            data={notes}
            label={`${d.notes.signed} notes signed, ${d.notes.drafts} drafts open`}
          />
          {d.notes.drafts > 0 && (
            <p className="mt-3 text-sm">
              <Link to="/consultations" className="text-brand-700 hover:underline">
                Finish my drafts →
              </Link>
            </p>
          )}
        </ChartCard>
        {d.labOrders && (
          <ChartCard
            title="My lab orders"
            note="Ordered in period, by status"
            empty={!labParts.some((p) => p.value)}
            table={{
              caption: 'My lab orders by status',
              columns: [
                ['Status', (r) => r.label],
                ['Orders', (r) => r.value],
              ],
              rows: labParts,
            }}
          >
            <Donut
              data={labParts}
              label={`My lab orders, ${period}: ${labParts.map((p) => `${p.label} ${p.value}`).join(', ')}`}
            />
          </ChartCard>
        )}
      </ChartGrid>
    </div>
  );
}

// --------------------------------------------------------------------------------- reception
export function ReceptionDashboard({ range }) {
  const { q, d } = useView('reception', range);
  if (!d) return <DashboardState query={q} />;
  const period = rangeLabel(range).toLowerCase();
  const t = d.today;
  const hours = trimHours(t.arrivalsByHour, (h) => h.arrivals > 0);
  const s = trimHours(d.queue.series, (x) => x.bookings > 0);
  const methods = d.collectionsToday?.byMethod ?? [];
  const methodParts = methods.map((m) => ({
    label: m.method === 'upi' ? 'UPI' : m.method[0].toUpperCase() + m.method.slice(1),
    value: Number(m.amountPaise),
  }));
  return (
    <div key={range}>
      <KpiRow label="Today at the front desk">
        <KpiTile
          label="In the queue today"
          value={t.total}
          note={`${t.completed} seen`}
          tone="brand"
        />
        <KpiTile
          label="Waiting now"
          value={t.waiting}
          note={`${t.inConsultation} with a doctor`}
          tone={t.waiting > 10 ? 'warn' : 'neutral'}
        />
        {d.collectionsToday && (
          <KpiTile
            label="Collected today"
            value={inrPaise(d.collectionsToday.totalPaise)}
            note={plural(
              methods.reduce((n, m) => n + m.payments, 0),
              'payment',
            )}
            tone="good"
          />
        )}
        <KpiTile
          label="No-shows today"
          value={t.noShows}
          note={`${d.queue.totals.noShows} in ${period}`}
          tone={t.noShows ? 'warn' : 'good'}
        />
      </KpiRow>
      <ChartGrid>
        <ChartCard
          title="Today's arrivals by hour"
          note="Check-ins"
          empty={!any(hours, (h) => h.arrivals)}
          emptyText="No one has checked in yet today."
          table={seriesTable('Arrivals by hour', hours, [['Arrivals', (h) => h.arrivals]])}
        >
          <BarChart
            data={bars(
              hours,
              (h) => h.arrivals,
              (h) => plural(h.arrivals, 'arrival'),
            )}
            label={`Check-ins today by hour: ${hours.reduce((n, h) => n + h.arrivals, 0)} in all`}
          />
        </ChartCard>
        <ChartCard
          title="Booked and walk-ins"
          note={rangeLabel(range)}
          empty={!any(s, (x) => x.bookings)}
          table={seriesTable('Booked and walk-ins', s, [
            ['Booked', (x) => x.appointments],
            ['Walk-ins', (x) => x.walkIns],
          ])}
        >
          <GroupedBars
            data={s.map((x, i) => ({
              label: axisLabel(x.key, i),
              tipLabel: keyLabel(x.key),
              values: [x.appointments, x.walkIns],
            }))}
            series={['Booked', 'Walk-ins']}
            label={`Booked ${d.queue.totals.appointments} and walk-ins ${d.queue.totals.walkIns}, ${period}`}
          />
        </ChartCard>
        {d.collectionsToday && (
          <ChartCard
            title="Collected today by method"
            note={inrPaise(d.collectionsToday.totalPaise)}
            empty={!methodParts.some((m) => m.value)}
            emptyText="No payments taken yet today."
            table={{
              caption: 'Collected today by method',
              columns: [
                ['Method', (r) => r.label],
                ['Amount', (r) => inrPaise(String(r.value))],
              ],
              rows: methodParts,
            }}
          >
            <Donut
              data={methodParts}
              format={(v) => inrPaise(String(v))}
              label={`Collected today: ${methodParts.map((m) => `${m.label} ${inrPaise(String(m.value))}`).join(', ')}`}
            />
          </ChartCard>
        )}
        <ChartCard
          title="No-shows"
          note={rangeLabel(range)}
          empty={!any(s, (x) => x.noShows)}
          emptyText="No no-shows in this period."
          table={seriesTable('No-shows', s, [['No-shows', (x) => x.noShows]])}
        >
          <BarChart
            data={bars(
              s,
              (x) => x.noShows,
              (x) => plural(x.noShows, 'no-show'),
            )}
            label={`No-shows, ${period}: ${d.queue.totals.noShows}`}
          />
        </ChartCard>
      </ChartGrid>
    </div>
  );
}

// ------------------------------------------------------------------------------------ nursing
const SHIFT_LABELS = { morning: 'Morning 6–14', evening: 'Evening 14–22', night: 'Night 22–6' };

export function NursingDashboard({ range }) {
  const { q, d } = useView('nursing', range);
  if (!d) return <DashboardState query={q} />;
  const period = rangeLabel(range).toLowerCase();
  const s = trimHours(d.series, (x) => x.readings + x.admissions + x.discharges > 0);
  const shifts = Object.entries(d.byShift).map(([k, v]) => ({ label: SHIFT_LABELS[k], value: v }));
  const admissions = d.series.reduce((n, x) => n + x.admissions, 0);
  const discharges = d.series.reduce((n, x) => n + x.discharges, 0);
  const outShare = d.readings ? Math.round((d.readingsOutOfRange * 100) / d.readings) : 0;
  return (
    <div key={range}>
      <KpiRow label="Ward">
        <KpiTile label="Admitted now" value={d.inpatients} note="On the ward" tone="brand" />
        <KpiTile label="Readings recorded" value={d.readings} note={rangeLabel(range)} />
        <KpiTile
          label="Out of range"
          value={d.readingsOutOfRange}
          note={`${outShare}% of readings`}
          tone={d.readingsOutOfRange ? 'warn' : 'good'}
        />
        <KpiTile
          label="Admissions / discharges"
          value={`${admissions} / ${discharges}`}
          note={rangeLabel(range)}
        />
      </KpiRow>
      <ChartGrid>
        <ChartCard
          title="Readings per shift"
          note="Counts only"
          empty={!d.readings}
          table={{
            caption: 'Readings per shift',
            columns: [
              ['Shift', (r) => r.label],
              ['Readings', (r) => r.value],
            ],
            rows: shifts,
          }}
        >
          <BarChart
            data={shifts}
            label={`Readings per shift, ${period}: ${shifts.map((x) => `${x.label} ${x.value}`).join(', ')}`}
          />
        </ChartCard>
        <ChartCard
          title="Out-of-range readings"
          note="Outside the alert ranges"
          empty={!any(s, (x) => x.readings)}
          table={seriesTable('Out-of-range readings', s, [
            ['Readings', (x) => x.readings],
            ['Out of range', (x) => x.outOfRange],
          ])}
        >
          <TrendLine
            data={s.map((x) => ({ label: keyLabel(x.key), value: x.outOfRange }))}
            label={`Out-of-range readings, ${period}: ${d.readingsOutOfRange} of ${d.readings}`}
            format={(v) => plural(v, 'reading')}
          />
        </ChartCard>
        <ChartCard
          title="Admissions and discharges"
          note={rangeLabel(range)}
          className="lg:col-span-2"
          empty={!any(s, (x) => x.admissions + x.discharges)}
          table={seriesTable('Admissions and discharges', s, [
            ['Admissions', (x) => x.admissions],
            ['Discharges', (x) => x.discharges],
          ])}
        >
          <GroupedBars
            data={s.map((x, i) => ({
              label: axisLabel(x.key, i),
              tipLabel: keyLabel(x.key),
              values: [x.admissions, x.discharges],
            }))}
            series={['Admissions', 'Discharges']}
            label={`Admissions ${admissions} and discharges ${discharges}, ${period}`}
          />
        </ChartCard>
      </ChartGrid>
      <p className="mt-4 text-sm">
        <Link to="/nursing" className="text-brand-700 hover:underline">
          Open the nursing station →
        </Link>
      </p>
    </div>
  );
}

// ----------------------------------------------------------------------------------- pharmacy
const FORM_LABEL = (f) => f.charAt(0).toUpperCase() + f.slice(1);

export function PharmacyDashboard({ range }) {
  const { q, d } = useView('pharmacy', range);
  if (!d) return <DashboardState query={q} />;
  const period = rangeLabel(range).toLowerCase();
  const s = trimHours(d.series, (x) => x.dispenses > 0);
  const expiringSoon = d.expiring.filter((b) => !b.expired).length;
  return (
    <div key={range}>
      <KpiRow label="Pharmacy">
        <KpiTile label="Dispenses" value={d.dispenses} note={`${d.units} units`} tone="brand" />
        <KpiTile
          label="Dispensed value"
          value={inrPaise(d.valuePaise)}
          note="Before tax"
          tone="good"
        />
        <KpiTile
          label="Stock value"
          value={inrPaise(d.stockValue.totalPaise)}
          note="At purchase cost"
        />
        <KpiTile
          label="Low stock"
          value={d.lowStock.length}
          note={`${expiringSoon} expiring in ${d.expiryWindowDays} days`}
          tone={d.lowStock.length || expiringSoon ? 'warn' : 'good'}
        />
      </KpiRow>
      <ChartGrid>
        <ChartCard
          title="Dispenses"
          note={rangeLabel(range)}
          empty={!any(s, (x) => x.dispenses)}
          table={seriesTable('Dispenses', s, [
            ['Dispenses', (x) => x.dispenses],
            ['Units', (x) => x.units],
          ])}
        >
          <BarChart
            data={bars(
              s,
              (x) => x.dispenses,
              (x) => `${plural(x.dispenses, 'dispense')}, ${x.units} units`,
            )}
            label={`Dispenses, ${period}: ${d.dispenses}`}
          />
        </ChartCard>
        <ChartCard
          title="Pharmacy revenue"
          note="Dispensed value, before tax"
          empty={!any(s, (x) => x.dispenses)}
          table={seriesTable('Pharmacy revenue', s, [['Value', (x) => inrPaise(x.valuePaise)]])}
        >
          <TrendLine
            data={s.map((x) => ({ label: keyLabel(x.key), value: rupeesForChart(x.valuePaise) }))}
            label={`Pharmacy revenue, ${period}: ${inrPaise(d.valuePaise)}`}
            format={(v) => `₹${v.toLocaleString('en-IN')}`}
          />
        </ChartCard>
        <ChartCard
          title="Top 10 medicines"
          note="Units dispensed"
          empty={!d.topMedicines.length}
          table={{
            caption: 'Top medicines dispensed',
            columns: [
              ['Medicine', (r) => `${r.name} ${r.strength ?? ''}`.trim()],
              ['Units', (r) => r.units],
              ['Dispenses', (r) => r.dispenses],
            ],
            rows: d.topMedicines,
          }}
        >
          <HBars
            data={d.topMedicines.map((m) => ({
              label: `${m.name}${m.strength ? ` ${m.strength}` : ''}`,
              value: m.units,
              text: `${m.units} units`,
            }))}
            label={`Top medicines dispensed, ${period}`}
          />
        </ChartCard>
        <ChartCard
          title="Stock value by form"
          note={
            d.stockValue.batchesWithoutCost
              ? `${plural(d.stockValue.batchesWithoutCost, 'batch', 'batches')} without a cost`
              : 'Usable stock'
          }
          empty={!d.stockValue.byForm.length}
          emptyText="No usable stock on the shelf."
          table={{
            caption: 'Stock value by form',
            columns: [
              ['Form', (r) => FORM_LABEL(r.form)],
              ['Units', (r) => r.units],
              ['Value', (r) => inrPaise(r.valuePaise)],
            ],
            rows: d.stockValue.byForm,
          }}
        >
          <HBars
            data={[...d.stockValue.byForm]
              .sort((a, b) => (BigInt(b.valuePaise) > BigInt(a.valuePaise) ? 1 : -1))
              .map((f) => ({
                label: FORM_LABEL(f.form),
                value: rupeesForChart(f.valuePaise),
                text: inrPaise(f.valuePaise),
              }))}
            label={`Stock value by form: ${inrPaise(d.stockValue.totalPaise)} in all`}
          />
        </ChartCard>
        <ChartCard
          title="Low stock"
          note="Below the reorder level"
          empty={!d.lowStock.length}
          emptyText="Everything is above its reorder level."
        >
          <ItemTable
            caption="Items below their reorder level"
            columns={[
              [
                'Medicine',
                (r) => (
                  <Link
                    to={`/pharmacy/items/${r.id}`}
                    className="text-brand-700 hover:underline"
                  >{`${r.name}${r.strength ? ` ${r.strength}` : ''}`}</Link>
                ),
              ],
              [
                'Usable',
                (r) => (r.usable === 0 ? <Badge tone="red">Out of stock</Badge> : r.usable),
              ],
              ['Reorder at', (r) => r.reorderLevel],
            ]}
            rows={d.lowStock}
          />
        </ChartCard>
        <ChartCard
          title="Expiry"
          note={`Within ${d.expiryWindowDays} days`}
          empty={!d.expiring.length}
          emptyText="No batch expires soon."
        >
          <ItemTable
            caption="Batches expiring soon"
            columns={[
              ['Medicine', (r) => `${r.name}${r.strength ? ` ${r.strength}` : ''}`],
              ['Batch', (r) => r.batchNo],
              [
                'Expires',
                (r) =>
                  r.expired ? <Badge tone="red">Expired {r.expiryDate}</Badge> : r.expiryDate,
              ],
              ['Units', (r) => r.quantity],
            ]}
            rows={d.expiring}
          />
        </ChartCard>
      </ChartGrid>
    </div>
  );
}

function ItemTable({ caption, columns, rows }) {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="text-left text-xs text-ink-500">
          {columns.map(([head], i) => (
            <th key={head} scope="col" className={`py-1 pr-3 font-medium ${i ? 'text-right' : ''}`}>
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-ink-100">
        {rows.map((r, idx) => (
          <tr key={idx}>
            {columns.map(([head, get], i) => (
              <td key={head} className={`py-1.5 pr-3 ${i ? 'text-right tabular-nums' : ''}`}>
                {get(r)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------------------------------------------------------------------------------------- lab
const STATUS_TEXT = {
  ordered: 'Ordered',
  sample_collected: 'Sample collected',
  in_progress: 'In progress',
  resulted: 'Result entered',
};

export function LabDashboard({ range }) {
  const { q, d } = useView('lab', range);
  if (!d) return <DashboardState query={q} />;
  const period = rangeLabel(range).toLowerCase();
  const s = trimHours(d.series, (x) => x.ordered + x.released > 0);
  const parts = statusParts(d.byStatus);
  return (
    <div key={range}>
      <KpiRow label="Lab">
        <KpiTile
          label="Open orders"
          value={d.open}
          note={d.urgentOpen ? `${d.urgentOpen} urgent` : 'None urgent'}
          tone={d.urgentOpen ? 'bad' : 'good'}
        />
        <KpiTile label="Released today" value={d.releasedToday} note="Results" tone="brand" />
        <KpiTile
          label="Median turnaround"
          value={hrs(d.medianTurnaroundHours)}
          note={`${d.released} released, ${period}`}
        />
        <KpiTile
          label="Ordered"
          value={s.reduce((n, x) => n + x.ordered, 0)}
          note={rangeLabel(range)}
        />
      </KpiRow>
      <ChartGrid>
        <ChartCard
          title="Orders by status"
          note="Ordered in period"
          empty={!parts.some((p) => p.value)}
          table={{
            caption: 'Orders by status',
            columns: [
              ['Status', (r) => r.label],
              ['Orders', (r) => r.value],
            ],
            rows: parts,
          }}
        >
          <Donut
            data={parts}
            label={`Orders by status, ${period}: ${parts.map((p) => `${p.label} ${p.value}`).join(', ')}`}
          />
        </ChartCard>
        <ChartCard
          title="Turnaround"
          note="Median hours, order to release"
          empty={!points(s, (x) => x.medianTurnaroundHours).length}
          table={seriesTable('Turnaround', s, [
            ['Released', (x) => x.released],
            ['Median hours', (x) => hrs(x.medianTurnaroundHours)],
          ])}
        >
          <TrendLine
            data={points(s, (x) => x.medianTurnaroundHours)}
            label={`Median turnaround, ${period}: ${hrs(d.medianTurnaroundHours)}`}
            format={hrs}
          />
        </ChartCard>
        <ChartCard
          title="Workload per test"
          note="Orders in period"
          empty={!d.byTest.length}
          table={{
            caption: 'Workload per test',
            columns: [
              ['Test', (r) => r.test],
              ['Orders', (r) => r.orders],
              ['Still open', (r) => r.open],
            ],
            rows: d.byTest,
          }}
        >
          <HBars
            data={d.byTest.map((t) => ({
              label: t.test,
              value: t.orders,
              text: t.open ? `${t.orders} · ${t.open} open` : `${t.orders}`,
            }))}
            label={`Orders per test, ${period}`}
          />
        </ChartCard>
        <ChartCard
          title="Urgent and waiting"
          note="Oldest first"
          empty={!d.urgentWaiting.length}
          emptyText="No urgent order is waiting."
        >
          <ul className="divide-y divide-ink-100 text-sm">
            {d.urgentWaiting.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link
                  to={`/lab/orders/${o.id}`}
                  className="font-medium text-brand-700 hover:underline"
                >
                  {o.test}
                </Link>
                <span className="flex items-center gap-2">
                  <Badge tone="amber">{STATUS_TEXT[o.status] ?? o.status}</Badge>
                  <span className="tabular-nums text-ink-700">
                    {o.waitingMinutes >= 60
                      ? `${Math.floor(o.waitingMinutes / 60)} h ${o.waitingMinutes % 60} min`
                      : `${o.waitingMinutes} min`}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </ChartCard>
        <ChartCard
          title="Orders and releases"
          note={rangeLabel(range)}
          className="lg:col-span-2"
          empty={!any(s, (x) => x.ordered + x.released)}
          table={seriesTable('Orders and releases', s, [
            ['Ordered', (x) => x.ordered],
            ['Released', (x) => x.released],
          ])}
        >
          <GroupedBars
            data={s.map((x, i) => ({
              label: axisLabel(x.key, i),
              tipLabel: keyLabel(x.key),
              values: [x.ordered, x.released],
            }))}
            series={['Ordered', 'Released']}
            label={`Orders and releases, ${period}`}
          />
        </ChartCard>
      </ChartGrid>
    </div>
  );
}
