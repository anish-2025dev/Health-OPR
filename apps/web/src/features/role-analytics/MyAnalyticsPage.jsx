import { useSearchParams } from 'react-router';
import { PageHeader } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { useBuild } from '@/shell/build';
import { productsOfBuild } from '@/products/registry';
import {
  ClinicDashboard,
  DoctorDashboard,
  LabDashboard,
  NursingDashboard,
  PharmacyDashboard,
  ReceptionDashboard,
} from './ClinicalDashboards';
import { HrDashboard, SelfDashboard } from './PeopleDashboards';
import { RangeControl } from './shared';
import { RANGES, rangeLabel } from './format';
import { viewsFor } from './views';

const COMPONENTS = {
  clinic: ClinicDashboard,
  doctor: DoctorDashboard,
  reception: ReceptionDashboard,
  nursing: NursingDashboard,
  pharmacy: PharmacyDashboard,
  lab: LabDashboard,
  hr: HrDashboard,
  me: SelfDashboard,
};
const DESCRIPTIONS = {
  clinic: 'Patients, waiting, doctors, beds, collections and lab turnaround',
  doctor: 'Your own patients, consultations, notes and lab orders',
  reception: "Today's front desk, bookings, walk-ins and payments",
  nursing: 'The ward: admissions, readings recorded and out-of-range counts',
  pharmacy: 'Dispensing, top medicines, stock value, low stock and expiry',
  lab: 'Orders by status, turnaround, workload and urgent tests',
  hr: 'Headcount, attendance, leave, requests waiting and payroll · last six months',
  me: 'Your attendance, late days, leave balance and payslips',
};
/** Views with fixed months (no range control). */
const MONTHLY = new Set(['hr', 'me']);

/**
 * "My analytics": the dashboard of each role this person holds (owner request: analytics for every
 * role, with motion). `?view=` picks one when there are several; `?range=` the period. A product's
 * own build shows only that product's views.
 */
export function MyAnalyticsPage() {
  const auth = useAuth();
  const build = useBuild();
  const products = build === 'app' ? null : productsOfBuild(build).map((p) => p.code);
  const views = viewsFor(auth, products);
  const [params, setParams] = useSearchParams();
  const view = views.find((v) => v.id === params.get('view')) ?? views[0];
  const range = RANGES.includes(params.get('range')) ? params.get('range') : '14d';
  const set = (patch) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) next.set(k, v);
        return next;
      },
      { replace: true },
    );

  if (!view) {
    return (
      <>
        <PageHeader title="My analytics" />
        <p className="text-sm text-ink-600">There are no figures for your role yet.</p>
      </>
    );
  }
  const Dashboard = COMPONENTS[view.id];
  const monthly = MONTHLY.has(view.id);
  return (
    <>
      <PageHeader
        title="My analytics"
        description={DESCRIPTIONS[view.id]}
        actions={!monthly && <RangeControl value={range} onChange={(r) => set({ range: r })} />}
      />
      {views.length > 1 && (
        <nav aria-label="Dashboards" className="mb-5 flex flex-wrap gap-2">
          {views.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-current={v.id === view.id ? 'page' : undefined}
              onClick={() => set({ view: v.id })}
              className={`press min-h-10 rounded-full px-4 text-sm font-semibold focus:outline-none focus-visible:ring-[3px] focus-visible:ring-reward ${
                v.id === view.id
                  ? 'bg-primary text-on-primary'
                  : 'bg-sunk text-ink-700 hover:bg-ink-200'
              }`}
            >
              {v.label}
            </button>
          ))}
        </nav>
      )}
      <p className="sr-only" aria-live="polite">
        {`${view.label} dashboard${monthly ? '' : `, ${rangeLabel(range)}`}`}
      </p>
      <div key={`${view.id}-${monthly ? 'm' : range}`} className="rise">
        <Dashboard range={range} />
      </div>
    </>
  );
}
