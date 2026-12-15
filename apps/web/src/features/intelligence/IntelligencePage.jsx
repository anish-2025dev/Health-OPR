import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-client';
import { inrPaise } from '@/lib/money';
import { Card, ErrorMessage, Field, Input, PageHeader, Select, Spinner } from '@/components/ui';
import { IntelligenceTiles } from './IntelligenceCards';
import { useIntelligence } from './intelligence-api';
import { plural } from '@/lib/format';

const STATUS_LABEL = {
  ordered: 'Ordered',
  sample_collected: 'Sample collected',
  in_progress: 'In progress',
  resulted: 'Resulted',
  released: 'Released',
  cancelled: 'Cancelled',
};
const CATEGORY_LABEL = {
  consultation: 'Consultation',
  diagnostic: 'Diagnostics',
  bed: 'Bed charges',
  procedure: 'Procedures',
  pharmacy: 'Pharmacy',
  other: 'Other',
};

/** Share of `value` in `max` in percent; BigInt so paise amounts stay exact. */
const share = (value, max) => {
  const m = BigInt(max);
  return m > 0n ? Number((BigInt(value) * 1000n) / m) / 10 : 0;
};

/** Single-series horizontal bars (same look as the clinic analytics); values written in text. */
function Bars({ rows, empty = 'Nothing in this period.' }) {
  if (!rows.length) return <p className="text-sm text-ink-500">{empty}</p>;
  const max = rows.reduce((m, r) => (BigInt(r.value) > m ? BigInt(r.value) : m), 0n);
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li
          key={r.label}
          className="grid grid-cols-[minmax(7rem,1fr)_3fr_auto] items-center gap-3 text-sm"
          title={`${r.label}: ${r.text ?? r.value}`}
        >
          <span className="truncate text-ink-700">{r.label}</span>
          <span className="h-3 rounded-r bg-ink-100">
            <span
              className="chart-gradient block h-3 rounded-r"
              style={{
                width: `${share(r.value, max)}%`,
                minWidth: BigInt(r.value) > 0n ? 4 : 0,
              }}
            />
          </span>
          <span className="text-right text-ink-700 tabular-nums">{r.text ?? r.value}</span>
        </li>
      ))}
    </ul>
  );
}

/** Label / value pairs. */
function Facts({ items }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs text-ink-500">{label}</dt>
          <dd className="font-semibold text-ink-900 tabular-nums">{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

const dateLabel = (d) =>
  new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

/**
 * Hospital intelligence (HMS P8): beds, admissions, diagnostics, billing, pharmacy, nursing and
 * consultations at a glance, for the caller's branches. Each section is shown only when the API
 * returns it (the caller holds that module's read permission).
 */
export function IntelligencePage({ embedded = false }) {
  const [filters, setFilters] = useState({ branchId: '', from: '', to: '' });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => apiFetch('/branches') });
  const q = useIntelligence(filters);
  const d = q.data;
  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.value });
  const description = d
    ? `${d.branch?.name ?? 'All your branches'} · ${dateLabel(d.period.from)} to ${dateLabel(d.period.to)} (${d.period.days} days). Today and open figures are live.`
    : 'Admissions, diagnostics, billing, pharmacy and nursing at a glance.';

  return (
    <>
      {embedded ? (
        <p className="mb-4 text-sm text-ink-600">{description}</p>
      ) : (
        <PageHeader title="Hospital intelligence" description={description} />
      )}
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Branch" htmlFor="intel-branch">
          <Select
            id="intel-branch"
            className="w-52"
            value={filters.branchId}
            onChange={set('branchId')}
          >
            <option value="">All my branches</option>
            {(branches.data?.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="From" htmlFor="intel-from">
          <Input
            id="intel-from"
            type="date"
            className="w-44"
            value={filters.from}
            onChange={set('from')}
          />
        </Field>
        <Field label="To" htmlFor="intel-to">
          <Input
            id="intel-to"
            type="date"
            className="w-44"
            value={filters.to}
            onChange={set('to')}
          />
        </Field>
      </div>
      {q.isPending && <Spinner />}
      <ErrorMessage error={q.error} />
      {d && (
        <div className="space-y-6">
          <IntelligenceTiles data={d} />
          <div className="grid gap-6 lg:grid-cols-2">
            {d.ipd && (
              <Card title="Beds and admissions">
                <Bars
                  rows={[
                    { label: 'Occupied', value: d.ipd.beds.occupied },
                    { label: 'Available', value: d.ipd.beds.available },
                    { label: 'Maintenance', value: d.ipd.beds.maintenance },
                  ]}
                />
                <div className="mt-4">
                  <Facts
                    items={[
                      ['Inpatients now', d.ipd.inpatients],
                      ['Admitted today', d.ipd.admissionsToday],
                      ['Discharged today', d.ipd.dischargesToday],
                      ['Admitted in period', d.ipd.admissionsInPeriod],
                      ['Discharged in period', d.ipd.dischargesInPeriod],
                      [
                        'Average stay',
                        d.ipd.averageLengthOfStayDays != null
                          ? `${d.ipd.averageLengthOfStayDays} days`
                          : null,
                      ],
                    ]}
                  />
                </div>
              </Card>
            )}
            {d.diagnostics && (
              <Card title="Lab and radiology">
                <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-500 uppercase">
                  Orders in period by status
                </h3>
                <Bars
                  rows={Object.entries(d.diagnostics.byStatus)
                    .filter(([, n]) => n > 0)
                    .map(([s, n]) => ({ label: STATUS_LABEL[s] ?? s, value: n }))}
                />
                <div className="mt-4">
                  <Facts
                    items={[
                      ['Waiting for a result', d.diagnostics.pending],
                      ['Urgent waiting', d.diagnostics.pendingUrgent],
                      ['Ordered today', d.diagnostics.orderedToday],
                      ['Released in period', d.diagnostics.releasedInPeriod],
                      [
                        'Median order to release',
                        d.diagnostics.medianTurnaroundHours != null
                          ? `${d.diagnostics.medianTurnaroundHours} h`
                          : null,
                      ],
                    ]}
                  />
                </div>
              </Card>
            )}
            {d.billing && (
              <Card title="Billing and collections">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <caption className="sr-only">Billed and collected amounts</caption>
                    <thead>
                      <tr className="text-left text-xs text-ink-500">
                        <th scope="col" className="py-1 pr-3 font-medium">
                          Period
                        </th>
                        <th scope="col" className="py-1 pr-3 text-right font-medium">
                          Billed
                        </th>
                        <th scope="col" className="py-1 text-right font-medium">
                          Collected
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-100">
                      {[
                        ['Today', d.billing.today],
                        ['This month', d.billing.monthToDate],
                        ['Selected period', d.billing.period],
                      ].map(([label, v]) => (
                        <tr key={label}>
                          <td className="py-1.5 pr-3">{label}</td>
                          <td className="py-1.5 pr-3 text-right tabular-nums">
                            {inrPaise(v.billedPaise)}
                          </td>
                          <td className="py-1.5 text-right tabular-nums">
                            {inrPaise(v.collectedPaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-3 text-sm text-ink-700">
                  Still to collect: <strong>{inrPaise(d.billing.outstandingPaise)}</strong> on{' '}
                  {plural(d.billing.outstandingBills, 'finalized bill')} ·{' '}
                  {plural(d.billing.openDraftBills, 'open draft bill')}.
                </p>
                <h3 className="mt-4 mb-2 text-xs font-semibold tracking-wide text-ink-500 uppercase">
                  Billed in period by category
                </h3>
                <Bars
                  rows={d.billing.byCategory.map((c) => ({
                    label: CATEGORY_LABEL[c.category] ?? c.category,
                    value: c.billedPaise,
                    text: inrPaise(c.billedPaise),
                  }))}
                />
              </Card>
            )}
            {d.pharmacy && (
              <Card title="Pharmacy">
                <Facts
                  items={[
                    ['Low stock items', d.pharmacy.lowStockItems],
                    ['Out of stock', d.pharmacy.outOfStockItems],
                    [
                      `Batches expiring in ${d.pharmacy.expiryWindowDays} days`,
                      d.pharmacy.batchesExpiringSoon,
                    ],
                    ['Expired batches on the shelf', d.pharmacy.expiredBatchesOnShelf],
                    ['Dispensed today', d.pharmacy.dispensesToday],
                    ['Dispensed in period', d.pharmacy.dispensesInPeriod],
                  ]}
                />
              </Card>
            )}
            {d.nursing && (
              <Card title="Nursing station">
                <Facts
                  items={[
                    [`Readings, last ${d.nursing.windowHours} h`, d.nursing.readings],
                    ['Outside alert ranges', d.nursing.readingsOutOfRange],
                    ['Patients concerned', d.nursing.patientsOutOfRange],
                  ]}
                />
                <p className="mt-3 text-xs text-ink-500">
                  Counts only. Alert ranges are set by your clinical team; open the nursing station
                  for the readings.
                </p>
              </Card>
            )}
            {d.clinical && (
              <Card title="Consultations">
                <Facts
                  items={[
                    ['Notes signed today', d.clinical.signedToday],
                    ['Signed in period', d.clinical.signedInPeriod],
                    ['Drafts not yet signed', d.clinical.draftsPending],
                  ]}
                />
              </Card>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** The same figures as the "Hospital" tab of Reports (owner decision D3, 2026-12-15). */
export function IntelligenceReport() {
  return <IntelligencePage embedded />;
}
