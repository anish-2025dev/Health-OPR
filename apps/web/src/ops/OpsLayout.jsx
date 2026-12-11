import { ProductLayout } from '@/app/shell/ProductLayout';
import { viewsFor } from '@/features/role-analytics/views';

const OPS_NAV = [
  {
    to: '/',
    label: 'Clinic overview',
    end: true,
    show: (a) => a.can('appointments.read') || a.can('queue.manage'),
  },
  { to: '/clinic', label: 'Clinic today', permission: 'appointments.read' },
  { to: '/insights', label: 'My analytics', show: (a) => viewsFor(a, ['SUNTEK_OPS']).length > 0 },
  {
    to: '/reception',
    label: 'Reception & queue',
    permission: 'queue.manage',
    show: (a) => a.can('appointments.manage'),
  },
  {
    to: '/reception',
    label: 'My queue',
    permission: 'queue.manage',
    show: (a) => !a.can('appointments.manage'),
  },
  { to: '/patients', label: 'Patients', permission: 'patients.read' },
  { to: '/admissions', label: 'Admissions & beds', permission: 'ipd.read' },
  { to: '/billing', label: 'Billing & payments', permission: 'billing.read' },
  { to: '/pharmacy', label: 'Pharmacy', permission: 'pharmacy.read' },
  { to: '/lab', label: 'Lab & radiology', permission: 'lab.read' },
  { to: '/nursing', label: 'Nursing station', permission: 'nursing.read' },
  { to: '/consultations', label: 'Consultations', permission: 'clinical.write' },
  { to: '/doctors', label: 'Doctors', permission: 'appointments.read' },
  { to: '/privacy', label: 'Patient privacy', permission: 'patients.manage' },
  { to: '/messaging', label: 'WhatsApp & SMS', permission: 'organization.manage' },
  { to: '/analytics', label: 'Clinic analytics', permission: 'appointments.read' },
  { to: '/branches', label: 'Branches', permission: 'branches.read' },
  { to: '/users', label: 'Users & roles', permission: 'users.read' },
  { to: '/audit', label: 'Audit log', permission: 'audit.read' },
];

export function OpsLayout() {
  return (
    <ProductLayout
      name="Suntek-OPR"
      badge="Clinic"
      navLabel="Clinical Operations"
      tagline="Suntek-OPR · Hospital Operations"
      taglineClassName="bg-brand-100 text-brand-800"
      nav={OPS_NAV}
    />
  );
}
