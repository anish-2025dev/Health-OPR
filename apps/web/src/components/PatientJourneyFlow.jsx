import { Link } from 'react-router';
import { useAuth } from '@/features/auth/auth-context';

const STEPS = [
  { num: '01', label: 'Registration', to: '/patients/new', perm: 'patients.manage' },
  { num: '02', label: 'Token & Queue', to: '/reception', perm: 'queue.manage' },
  { num: '03', label: 'Consultation', to: '/consultations', perm: 'clinical.write' },
  { num: '04', label: 'Diagnostics', to: '/lab', perm: 'lab.read' },
  { num: '05', label: 'Admission', to: '/admissions', perm: 'ipd.read' },
  { num: '06', label: 'Nursing', to: '/nursing', perm: 'nursing.read' },
  { num: '07', label: 'Billing', to: '/billing', perm: 'billing.read' },
  { num: '08', label: 'TPA & Claims', to: '/insurance', perm: 'insurance.read' },
];

/** 8-step interactive Patient Journey flow matching the HealthOS integrated overview. */
export function PatientJourneyFlow() {
  const auth = useAuth();
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {STEPS.map((step) => {
        const allowed = auth.can(step.perm);
        const body = (
          <div className="rounded-xl border border-ink-200 bg-surface px-3 py-2.5 text-sm transition hover:border-brand-300">
            <span className="block text-xs font-bold text-brand-700">{step.num}</span>
            <span className="font-medium text-ink-900">{step.label}</span>
          </div>
        );
        return allowed ? (
          <Link key={step.num} to={step.to} className="block focus:outline-none">
            {body}
          </Link>
        ) : (
          <div key={step.num} className="opacity-60">
            {body}
          </div>
        );
      })}
    </div>
  );
}
