/* Shared UI primitives in the "Sunset Arcade" theme. Colors come only from the tokens in styles/index.css. */
import { useEffect, useState } from 'react';

const cx = (...classes) => classes.filter(Boolean).join(' ');

const focusRing = 'focus:outline-none focus-visible:ring-[3px] focus-visible:ring-reward';

export function Button({ variant = 'primary', size = 'md', className, ...props }) {
  const variants = {
    primary: 'press bg-primary text-white hover:bg-primary-hover',
    cta: 'press bg-accent text-on-bright',
    secondary: 'press bg-surface text-ink-800 hover:bg-ink-100',
    danger: 'press bg-surface text-danger-700 hover:bg-danger-50',
    ghost: 'border-transparent text-ink-600 hover:bg-ink-100',
  };
  const sizes = { sm: 'min-h-9 px-3 py-1 text-xs', md: 'min-h-11 px-5 py-2 text-sm' };
  return (
    <button
      type="button"
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-[14px] border-2 border-outline font-semibold disabled:cursor-not-allowed disabled:opacity-50',
        focusRing,
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  );
}

const AlertIcon = () => (
  <svg
    viewBox="0 0 24 24"
    className="h-4 w-4 shrink-0"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v6M12 16.5v.5" />
  </svg>
);

const CheckIcon = () => (
  <svg
    viewBox="0 0 24 24"
    className="h-3.5 w-3.5 shrink-0"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

export function Field({ label, error, hint, htmlFor, children }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-semibold text-ink-700">
        {label}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-ink-500">{hint}</p>}
      {error && (
        <p
          role="alert"
          className="shake flex items-center gap-1 text-xs font-medium text-danger-700"
        >
          <AlertIcon />
          {error}
        </p>
      )}
    </div>
  );
}

const inputClass =
  'block w-full min-h-11 rounded-xl border-2 border-outline bg-surface px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:outline-none focus:ring-[3px] focus:ring-reward aria-[invalid=true]:border-danger-600';

/** A width passed in `className` (e.g. "w-44") replaces the default full width. */
const fieldClass = (className) =>
  cx(/(^|\s)w-/.test(className ?? '') ? inputClass.replace('w-full ', '') : inputClass, className);

export const Input = ({ className, ...props }) => (
  <input className={fieldClass(className)} {...props} />
);

export const Select = ({ className, ...props }) => (
  <select className={fieldClass(className)} {...props} />
);

export function Card({ title, actions, children, className }) {
  return (
    <section className={cx('card-pop min-w-0 rounded-[18px] bg-surface', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-ink-200 px-4 py-3 sm:px-5">
          {title && <h2 className="font-display text-base font-bold text-ink-900">{title}</h2>}
          {actions}
        </header>
      )}
      {/* Wide tables scroll inside the card on phones instead of widening the whole page. */}
      <div className="overflow-x-auto p-4 sm:p-5">{children}</div>
    </section>
  );
}

export function Badge({ tone = 'slate', children }) {
  const tones = {
    slate: 'bg-ink-100 text-ink-700',
    green: 'bg-success-50 text-success-700',
    red: 'bg-danger-50 text-danger-700',
    amber: 'bg-warning-50 text-warning-800',
    brand: 'bg-brand-50 text-brand-700',
  };
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full border-2 border-current/25 px-2 py-0.5 text-xs font-semibold',
        tones[tone] ?? tones.slate,
      )}
    >
      {tone === 'green' && <CheckIcon />}
      {tone === 'red' && <AlertIcon />}
      {children}
    </span>
  );
}

export function Alert({ tone = 'red', children }) {
  const tones = {
    red: 'border-danger-600 bg-danger-50 text-danger-800',
    amber: 'border-warning-400 bg-warning-50 text-warning-900',
    green: 'border-success-500 bg-success-50 text-success-900',
  };
  return (
    <div
      role={tone === 'red' ? 'alert' : 'status'}
      className={cx(
        'flex items-start gap-2 rounded-xl border-2 px-4 py-3 text-sm',
        tone === 'red' && 'shake',
        tones[tone],
      )}
    >
      <span className="mt-0.5">{tone === 'green' ? <CheckIcon /> : <AlertIcon />}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function PageHeader({ title, description, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink-900">
          {title}
        </h1>
        {description && <p className="mt-1 text-sm text-ink-600">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

/** Placeholder block shown while content loads (shimmer, orchid to pink). */
export function Skeleton({ className }) {
  return (
    <span
      aria-hidden="true"
      className={cx('shimmer block rounded-lg', className ?? 'h-4 w-full')}
    />
  );
}

/**
 * Loading state: a small branded loader with skeleton lines; after 3 seconds it adds a message so
 * a slow wait never looks frozen.
 */
export function Spinner({ label = 'Loading…' }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 3000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div role="status" className="space-y-2 text-sm text-ink-500">
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="sunset-gradient h-3 w-3 animate-pulse rounded-full" />
        {label}
      </div>
      <Skeleton className="h-3 w-3/4 max-w-sm" />
      <Skeleton className="h-3 w-1/2 max-w-xs" />
      {slow && (
        <p className="text-xs">
          Still working on it. This can take a few seconds on a slow connection.
        </p>
      )}
    </div>
  );
}

/** Shows an ApiError (or any error) as a readable message. */
export function ErrorMessage({ error }) {
  if (!error) return null;
  return <Alert>{error.message || 'Something went wrong'}</Alert>;
}
