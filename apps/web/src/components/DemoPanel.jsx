/**
 * DEMO2 ONLY (branch demo2): helpers that make the client demo easy to present. Shown only when the
 * build sets VITE_DEMO_MODE=true. Lists fictional logins; never a password (the presenter types it).
 */
import { DEMO_CODE, DEMO_MODE } from '@/lib/demo';

const STAFF = [
  ['Owner', 'owner'],
  ['Admin', 'admin'],
  ['Clinic manager', 'clinic'],
  ['Receptionist', 'reception'],
  ['Doctor', 'doctor'],
  ['Nurse', 'nurse'],
  ['HR manager', 'hr'],
  ['Payroll manager', 'payroll'],
  ['Department manager', 'manager'],
  ['Team leader', 'teamlead'],
  ['Finance', 'finance'],
  ['Pharmacist', 'pharmacy'],
  ['Lab technician', 'lab'],
];

/** One-click email fill for each demo role on the staff sign-in page. */
export function DemoLogins({ onPick }) {
  if (!DEMO_MODE) return null;
  return (
    <section
      aria-label="Quick sign-in"
      className="mt-6 rounded-[18px] border-2 border-dashed border-brand-600 bg-brand-50 p-4"
    >
      <p className="font-display text-sm font-bold text-brand-900">Quick sign-in</p>
      <p className="mt-1 text-xs text-ink-600">
        Pick a role to fill the email, then type the shared password. All data is fictional and
        resets every night.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {STAFF.map(([label, user]) => (
          <button
            key={user}
            type="button"
            onClick={() => onPick(`${user}@${DEMO_CODE}.test`)}
            className="press min-h-9 rounded-full border-2 border-outline bg-surface px-3 text-xs font-semibold text-ink-800 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-reward"
          >
            {label}
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-ink-600">
        Employees: company code <strong>{DEMO_CODE}</strong>, mobile 90000 00102. Patients: patient
        site, mobile 90000 00201. Sign-in codes appear on screen; no SMS is sent.
      </p>
      <p className="mt-2 text-xs text-ink-600">
        Platform console (Suntek team, not a hospital login):{' '}
        <a href="/platform" className="font-semibold text-brand-900 underline">
          open /platform
        </a>{' '}
        and sign in as <strong>platform@{DEMO_CODE}.test</strong>.
      </p>
    </section>
  );
}
