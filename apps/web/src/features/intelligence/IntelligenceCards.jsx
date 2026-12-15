import { Link } from 'react-router';
import { inrPaise } from '@/lib/money';
import { Card, ErrorMessage, Spinner } from '@/components/ui';
import { CountUp } from '@/components/charts';
import { useIntelligence } from './intelligence-api';
import { plural } from '@/lib/format';

/** One headline figure. `tone` marks figures that need attention. */
function Tile({ label, value, hint, tone }) {
  return (
    <div className="lift min-w-0 rounded-2xl bg-sunk p-3">
      <dt className="text-xs text-ink-500">{label}</dt>
      <dd
        className={`mt-1 font-display leading-tight whitespace-nowrap tabular-nums ${
          String(value).length > 9 ? 'text-xl' : 'text-2xl sm:text-3xl'
        } ${tone ?? 'text-ink-900'}`}
      >
        <CountUp value={value} />
      </dd>
      {hint && <dd className="text-xs text-ink-500">{hint}</dd>}
    </div>
  );
}

const alert = (n) => (n > 0 ? 'text-danger-700' : undefined);

/**
 * The headline tiles of the hospital intelligence data (HMS P8). Each tile appears only when the
 * API returned its section (the caller holds that module's read permission).
 */
export function IntelligenceTiles({ data }) {
  const items = [];
  if (data.ipd) {
    const b = data.ipd.beds;
    items.push({
      label: 'Occupied beds',
      value: `${b.occupied} / ${b.total}`,
      hint: b.occupancyPercent != null ? `${b.occupancyPercent}% occupancy` : 'No beds in service',
    });
  }
  if (data.diagnostics) {
    items.push({
      label: 'Pending diagnostics',
      value: data.diagnostics.pending,
      hint: data.diagnostics.pendingUrgent ? `${data.diagnostics.pendingUrgent} urgent` : null,
      tone: alert(data.diagnostics.pendingUrgent),
    });
  }
  if (data.billing) {
    items.push({
      label: 'Collected this month',
      value: inrPaise(data.billing.monthToDate.collectedPaise),
      hint: `${inrPaise(data.billing.today.collectedPaise)} today`,
    });
    items.push({
      label: 'Outstanding bills',
      value: inrPaise(data.billing.outstandingPaise),
      hint: plural(data.billing.outstandingBills, 'bill'),
    });
  }
  if (data.pharmacy) {
    items.push({
      label: 'Low stock items',
      value: data.pharmacy.lowStockItems,
      hint: `${plural(data.pharmacy.batchesExpiringSoon, 'batch', 'batches')} expiring soon`,
      tone: alert(data.pharmacy.lowStockItems),
    });
  }
  if (data.nursing) {
    items.push({
      label: 'Out-of-range vitals',
      value: data.nursing.readingsOutOfRange,
      hint: `Last ${data.nursing.windowHours} h · ${plural(data.nursing.patientsOutOfRange, 'patient')}`,
      tone: alert(data.nursing.readingsOutOfRange),
    });
  }
  if (!items.length) {
    return <p className="text-sm text-ink-500">No hospital figures are available to you.</p>;
  }
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3">
      {items.map((i) => (
        <Tile key={i.label} {...i} />
      ))}
    </dl>
  );
}

/** A card with the headline tiles for the owner and clinic dashboards, linking to the full view. */
export function IntelligenceSummaryCard() {
  const q = useIntelligence();
  return (
    <Card
      title="Hospital intelligence"
      actions={
        <Link
          to="/intelligence"
          className="inline-flex min-h-11 items-center sm:min-h-0 text-sm text-brand-700 hover:underline"
        >
          Details →
        </Link>
      }
    >
      {q.isPending && <Spinner />}
      <ErrorMessage error={q.error} />
      {q.data && <IntelligenceTiles data={q.data} />}
    </Card>
  );
}
