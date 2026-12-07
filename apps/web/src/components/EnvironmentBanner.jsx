/**
 * A banner on every page when the build is not production (VITE_ENV_LABEL, e.g. "STAGING"), so nobody
 * mistakes the staging server for the real system. Production builds leave the label empty and show
 * nothing. The label is public text baked into the bundle, never a secret.
 */
export function EnvironmentBanner({ label = import.meta.env.VITE_ENV_LABEL }) {
  const text = typeof label === 'string' ? label.trim() : '';
  if (!text) return null;
  return (
    <div
      role="note"
      aria-label={`${text} environment`}
      className="sticky top-0 z-50 bg-warning-700 px-4 py-1 text-center text-sm font-semibold text-surface"
    >
      {text} · test system with fictional data. Nothing here is real or sent to real people.
    </div>
  );
}
