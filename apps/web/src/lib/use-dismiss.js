import { useEffect } from 'react';

/**
 * Closes a floating menu like other apps do: a press anywhere outside `ref`, or Escape. Escape
 * also gives the keyboard focus back to `returnFocus` (the button that opened it).
 */
export function useDismiss(ref, open, close, returnFocus) {
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => {
      if (ref.current && !ref.current.contains(e.target)) close();
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      close();
      returnFocus?.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [ref, open, close, returnFocus]);
}

/** While `active`, the page behind an open side panel does not scroll (phones scroll both). */
export function useScrollLock(active) {
  useEffect(() => {
    if (!active) return undefined;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = before;
    };
  }, [active]);
}
