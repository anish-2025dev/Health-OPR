/**
 * Module boundary rules for apps/api/src (current layout). Start in "warn" severity, switch to "error"
 * at the end of Phase 3. After the move to modules/{platform,identity,hrs,opr}, replace the path
 * patterns with the new folders and add: "only import another module through its public.js".
 * Run: npx depcruise apps/api/src --config tools/depcruise.config.cjs
 */
const HRS = '^apps/api/src/modules/(hr-[^/]+|org-structure|tasks|messages|device|reminders|retention)/';
const OPR = '^apps/api/src/modules/(patients|clinic|patient-accounts|whatsapp|notifications)/';

module.exports = {
  forbidden: [
    {
      name: 'no-hrs-to-opr',
      severity: 'error',
      comment: 'HRS must not import OPR code (blueprint §5.1 core rule).',
      from: { path: HRS },
      to: { path: OPR },
    },
    {
      name: 'no-opr-to-hrs',
      severity: 'error',
      comment: 'OPR must not import HRS code.',
      from: { path: OPR },
      to: { path: HRS },
    },
    {
      name: 'core-is-a-leaf',
      severity: 'error',
      comment: 'core/ and integrations/ must not depend on business modules.',
      from: { path: '^apps/api/src/(core|integrations)/' },
      to: { path: '^apps/api/src/modules/' },
    },
    {
      name: 'no-module-cycles',
      severity: 'warn',
      comment: 'Break cycles in Phase 3 (period-lock interface, identity passwords, patient interfaces).',
      from: { path: '^apps/api/src/modules/' },
      to: { circular: true },
    },
    {
      name: 'web-patient-no-staff',
      severity: 'error',
      comment: 'Patient website must not import staff features (V-09).',
      from: { path: '^apps/web/src/patient/' },
      to: { path: '^apps/web/src/(features|app|mgt|ops|platform)/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(tests?|__tests__)/|\\.test\\.' },
  },
};
