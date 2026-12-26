import { IntelligenceSummaryCard } from '@/features/intelligence/IntelligenceCards';
import { IntelligenceReport } from '@/features/intelligence/IntelligencePage';
import { canSeeReports } from '@/app/access';

const has = (p) => (a) => a.can(p);

/**
 * Suntek-OPR in the web app (plan M6c, decision 22): data and components only. Same fields as the
 * HRS manifest (`src/products/hrs/manifest.js`).
 */
export default Object.freeze({
  code: 'SUNTEK_OPS',
  key: 'opr',
  label: 'Suntek-OPR',
  build: 'ops',
  shell: {
    badge: 'Clinic',
    navLabel: 'Clinical Operations',
    tagline: 'Suntek-OPR · Hospital Operations',
    taglineClassName: 'bg-brand-100 text-brand-800',
    noAccess:
      "Your role doesn't include this clinical section. Ask your clinic admin if you need access.",
  },
  paths: [
    '/clinic',
    '/reception',
    '/patients',
    '/doctors',
    '/privacy',
    '/messaging',
    '/admissions',
    '/billing',
    '/insurance',
    '/pharmacy',
    '/lab',
    '/nursing',
    '/consultations',
    '/intelligence',
    '/settings/hospital',
    '/roadmap',
  ],
  nav: [
    {
      group: 'overview',
      order: 20,
      to: '/intelligence',
      label: 'Hospital intelligence',
      // Owner decision D3 (2026-12-15): a "Hospital" tab of Reports for anyone who opens Reports.
      show: (a) => a.can('intelligence.read') && !canSeeReports(a),
    },
    {
      group: 'clinic',
      order: 10,
      to: '/clinic',
      label: 'Clinic today',
      show: (a) => a.can('appointments.manage') || a.can('doctors.manage'),
    },
    {
      group: 'clinic',
      order: 20,
      to: '/reception',
      label: 'Reception & queue',
      show: (a) => a.can('queue.manage') && a.can('appointments.manage'),
    },
    {
      group: 'clinic',
      order: 30,
      to: '/reception',
      label: 'My queue',
      show: (a) => a.can('queue.manage') && !a.can('appointments.manage'),
    },
    {
      group: 'clinic',
      order: 40,
      to: '/consultations',
      label: 'Consultations',
      show: has('clinical.write'),
    },
    { group: 'clinic', order: 50, to: '/patients', label: 'Patients', show: has('patients.read') },
    {
      group: 'clinic',
      order: 60,
      to: '/admissions',
      label: 'Admissions & beds',
      show: has('ipd.read'),
    },
    {
      group: 'clinic',
      order: 70,
      to: '/billing',
      label: 'Billing & payments',
      show: has('billing.read'),
    },
    {
      group: 'clinic',
      order: 75,
      to: '/insurance',
      label: 'TPA & insurance',
      show: has('insurance.read'),
    },
    { group: 'clinic', order: 80, to: '/pharmacy', label: 'Pharmacy', show: has('pharmacy.read') },
    { group: 'clinic', order: 90, to: '/lab', label: 'Lab & radiology', show: has('lab.read') },
    {
      group: 'clinic',
      order: 100,
      to: '/nursing',
      label: 'Nursing station',
      show: has('nursing.read'),
    },
    {
      group: 'clinic',
      order: 110,
      to: '/doctors',
      label: 'Doctors',
      show: (a) => a.can('doctors.manage') || a.can('appointments.manage'),
    },
    {
      group: 'clinic',
      order: 120,
      to: '/privacy',
      label: 'Patient privacy',
      // Same rule as the page (`patients.manage`): receptionists open it for the clinic QR code and
      // family links; the privacy settings tabs need `privacy.manage` (owner request 2026-12-12).
      show: has('patients.manage'),
    },
    {
      group: 'settings',
      order: 60,
      to: '/settings/hospital',
      label: 'Hospital settings',
      show: has('organization.manage'),
    },
    {
      group: 'settings',
      order: 70,
      to: '/roadmap',
      label: 'Features & roadmap',
      show: () => true,
    },
    {
      group: 'settings',
      order: 50,
      to: '/messaging',
      label: 'WhatsApp & SMS',
      show: has('organization.manage'),
    },
  ],
  firstPages: [
    { to: '/clinic', rank: 50 },
    // A nurse (records vitals) starts at the nursing station, before the queue a doctor starts at
    // (owner approved 2026-12-15, role review).
    { to: '/nursing', rank: 55, when: (a) => a.can('nursing.record') },
    { to: '/reception', rank: 60 },
    { to: '/pharmacy', rank: 70 },
    { to: '/lab', rank: 80 },
    { to: '/nursing', rank: 90 },
  ],
  approvalSources: () => [],
  useBadges: () => ({}),
  headerItems: [],
  // Hospital figures (HMS P8) only for hospitals that use the hospital product.
  approvalsCards: [],
  reportTabs: [
    {
      id: 'hospital',
      label: 'Hospital',
      show: has('intelligence.read'),
      Component: IntelligenceReport,
    },
  ],
  ownerCards: [
    { id: 'intelligence', show: has('intelligence.read'), Component: IntelligenceSummaryCard },
  ],
});
