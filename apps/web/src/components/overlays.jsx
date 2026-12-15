/* Drawer, toast and check mark for the glass theme. Motion is CSS only and stops under reduced motion. */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useScrollLock } from '@/lib/use-dismiss';

const cx = (...classes) => classes.filter(Boolean).join(' ');

/** A check mark that ticks in (approved, done). Decorative: say the outcome in words next to it. */
export function CheckTick({ className = 'h-[18px] w-[18px]' }) {
  return (
    <svg viewBox="0 0 20 20" className={cx('shrink-0', className)} aria-hidden="true">
      <circle cx="10" cy="10" r="9" fill="var(--t-success-50)" />
      <path
        className="tick"
        d="M6 10.2l2.6 2.6L14 7.4"
        fill="none"
        stroke="var(--t-success-700)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * A panel that slides in from the side over a dim layer. Escape, the close button or a click on the
 * dim layer closes it; focus moves into it when it opens and back when it closes.
 */
export function Drawer({ open, onClose, title, side = 'right', children, footer }) {
  const panel = useRef(null);
  // The latest onClose, so a parent passing a new function each render does not re-run the effect
  // (that would move focus back into the panel on every keystroke in a field inside it).
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });
  useScrollLock(open);
  useEffect(() => {
    if (!open) return undefined;
    const before = document.activeElement;
    panel.current?.focus();
    const onKey = (e) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        className="scrim-in absolute inset-0 cursor-default bg-scrim"
        onClick={onClose}
      />
      <aside
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        className={cx(
          'glass-strong absolute top-4 bottom-4 flex w-[min(400px,calc(100%-32px))] flex-col gap-4 overflow-y-auto rounded-[24px] p-6 focus:outline-none',
          side === 'right' ? 'drawer-right right-4' : 'drawer-left left-4',
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-display text-3xl text-ink-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sunk text-lg text-ink-900 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-reward"
          >
            ×
          </button>
        </div>
        <div className="min-h-0 flex-1">{children}</div>
        {footer && <div className="flex gap-2">{footer}</div>}
      </aside>
    </div>
  );
}

/**
 * A short message that slides up from the bottom and goes away after `duration` ms. With `onUndo`
 * it offers an Undo button (the action must really be reversible).
 */
export function Toast({ message, onUndo, onClose, duration = 4000 }) {
  // Same reason as Drawer: a new onClose each render must not restart the timer.
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!message) return undefined;
    const t = setTimeout(() => close.current(), duration);
    return () => clearTimeout(t);
  }, [message, duration]);
  if (!message) return null;
  return (
    <div
      role="status"
      className="glass-strong toast-in fixed bottom-6 left-1/2 z-50 flex w-[min(360px,calc(100%-32px))] -translate-x-1/2 items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm text-ink-900"
    >
      <span>{message}</span>
      {onUndo && (
        <button
          type="button"
          onClick={onUndo}
          className="min-h-11 rounded-[14px] bg-sunk px-4 font-semibold text-brand-700 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-reward"
        >
          Undo
        </button>
      )}
    </div>
  );
}
