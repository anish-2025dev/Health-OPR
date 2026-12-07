import { useEffect, useState } from 'react';
import { Skeleton } from './ui';

const HEXAGON = 'M14 2l10.4 6v12L14 26 3.6 20V8z';

/** The hexagon outline of the logo, tracing itself while something loads. */
export function LogoTrace({ size = 72 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <path d={HEXAGON} fill="none" stroke="var(--t-ink-200)" strokeWidth="1.6" />
      <path
        className="logo-trace"
        d={HEXAGON}
        fill="none"
        stroke="var(--t-accent)"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Full-page loading state (app start, signing in): the logo trace, a thin progress bar and skeleton
 * tiles in the shape of a dashboard. After 3 seconds it adds a message so a slow wait never looks
 * frozen.
 */
export function LoadingScreen({ label = 'Loading…' }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 3000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-5 px-4 py-10">
      <LogoTrace />
      <p role="status" className="text-base text-ink-600">
        {label}
      </p>
      <div aria-hidden="true" className="h-1 w-56 overflow-hidden rounded-full bg-sunk">
        <div className="loading-bar h-full w-2/5 rounded-full bg-primary" />
      </div>
      <div
        aria-hidden="true"
        className="mt-4 grid w-full max-w-3xl grid-cols-2 gap-3 sm:grid-cols-4"
      >
        {['w-3/5', 'w-1/2', 'w-2/3', 'w-5/12'].map((w) => (
          <div key={w} className="tile flex flex-col gap-2.5 p-4">
            <Skeleton className={`h-2.5 ${w}`} />
            <Skeleton className="h-6 w-4/5" />
          </div>
        ))}
      </div>
      {slow && (
        <p className="text-sm text-ink-500">
          Still working on it. This can take a few seconds on a slow connection.
        </p>
      )}
    </div>
  );
}
