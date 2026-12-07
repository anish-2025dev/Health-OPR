import { useEffect, useState, useSyncExternalStore } from 'react';
import { prefersReducedMotion } from './theme';

/**
 * Motion helpers for the glass theme. Animations are off when the device asks for reduced motion
 * or the person turned on "Performance mode"; CSS handles keyframes (styles/index.css) and these
 * hooks handle the JavaScript ones (numbers counting up).
 */

function subscribe(onChange) {
  const cleanups = [];
  try {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (mq?.addEventListener) {
      mq.addEventListener('change', onChange);
      cleanups.push(() => mq.removeEventListener('change', onChange));
    }
  } catch {
    // No matchMedia (tests, old browsers): only Performance mode counts.
  }
  if (typeof MutationObserver !== 'undefined') {
    const observer = new MutationObserver(onChange);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-motion'],
    });
    cleanups.push(() => observer.disconnect());
  }
  return () => cleanups.forEach((fn) => fn());
}

/** True when animations should not run; updates when the setting changes. */
export function useReducedMotion() {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => true);
}

const easeOutCubic = (t) => 1 - (1 - t) ** 3;

/**
 * Counts from 0 up to `target` once (ease-out). Returns `target` straight away when motion is
 * reduced or the value is not a finite number. Only for display: callers show the exact value
 * once the count ends.
 */
export function useCountUp(target, { duration = 1500 } = {}) {
  const reduced = useReducedMotion();
  const animate = !reduced && Number.isFinite(target) && target !== 0;
  const [state, setState] = useState({ target, t: 0 });
  useEffect(() => {
    if (!animate || typeof requestAnimationFrame !== 'function') return undefined;
    let start;
    let id;
    const step = (now) => {
      start ??= now;
      const t = Math.min(1, (now - start) / duration);
      setState({ target, t });
      if (t < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [animate, target, duration]);
  if (!animate) return target;
  const t = state.target === target ? state.t : 0;
  return t >= 1 ? target : target * easeOutCubic(t);
}

/**
 * Splits a display value such as "₹6,08,835", "12.5%" or "22 min" into the text around its first
 * number and the number itself, so it can count up and be written back the same way.
 */
export function parseDisplayNumber(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value)
      ? {
          prefix: '',
          number: value,
          suffix: '',
          decimals: decimalsOf(String(value)),
          grouped: false,
        }
      : null;
  }
  if (typeof value !== 'string') return null;
  const m = value.match(/^([^\d-]*)(-?\d[\d,]*(?:\.\d+)?)(.*)$/s);
  if (!m) return null;
  const raw = m[2];
  const number = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(number)) return null;
  return {
    prefix: m[1],
    number,
    suffix: m[3],
    decimals: decimalsOf(raw),
    grouped: raw.includes(','),
  };
}

function decimalsOf(raw) {
  const i = raw.indexOf('.');
  return i < 0 ? 0 : raw.length - i - 1;
}

/** Writes a number back in the shape `parseDisplayNumber` found (Indian digit grouping if it had commas). */
export function formatDisplayNumber(n, { prefix, suffix, decimals, grouped }) {
  // Display-only (the animation frames of a number already on screen); the last frame is the
  // original text, so no money value is ever computed from this.
  const text = n.toLocaleString('en-IN', {
    useGrouping: grouped,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${prefix}${text}${suffix}`;
}
