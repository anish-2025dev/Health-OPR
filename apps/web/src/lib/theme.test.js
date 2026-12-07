import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyPreferences,
  followSystemTheme,
  getMotion,
  getTheme,
  getThemeChoice,
  prefersReducedMotion,
  setMotion,
  setTheme,
} from './theme';

/** A fake matchMedia whose answers can be changed and announced like the browser does. */
function fakeMedia(initial) {
  const state = { ...initial };
  const listeners = new Set();
  window.matchMedia = (query) => ({
    get matches() {
      return Boolean(state[query]);
    },
    addEventListener: (_e, fn) => listeners.add(fn),
    removeEventListener: (_e, fn) => listeners.delete(fn),
  });
  return {
    set(query, value) {
      state[query] = value;
      listeners.forEach((fn) => fn());
    },
  };
}

const DARK = '(prefers-color-scheme: dark)';
const REDUCE = '(prefers-reduced-motion: reduce)';

describe('theme preferences', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    delete window.matchMedia;
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.motion;
  });

  it('defaults to light with animations on when the device states no preference', () => {
    applyPreferences();
    expect(getTheme()).toBe('light');
    expect(getThemeChoice()).toBeNull();
    expect(getMotion()).toBe('full');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.motion).toBeUndefined();
  });

  it('follows the device dark setting until the person picks a theme', () => {
    fakeMedia({ [DARK]: true });
    applyPreferences();
    expect(document.documentElement.dataset.theme).toBe('dark');
    setTheme('light');
    expect(getTheme()).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('switches live when the device setting changes and nothing was picked', () => {
    const media = fakeMedia({ [DARK]: false });
    applyPreferences();
    const stop = followSystemTheme();
    media.set(DARK, true);
    expect(document.documentElement.dataset.theme).toBe('dark');
    setTheme('light');
    media.set(DARK, false);
    media.set(DARK, true);
    expect(document.documentElement.dataset.theme).toBe('light');
    stop();
  });

  it('remembers dark theme and performance mode', () => {
    setTheme('dark');
    setMotion('reduced');
    expect(getTheme()).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.motion).toBe('reduced');
    expect(prefersReducedMotion()).toBe(true);
  });

  it('treats the device reduced-motion setting like performance mode', () => {
    expect(prefersReducedMotion()).toBe(false);
    fakeMedia({ [REDUCE]: true });
    expect(prefersReducedMotion()).toBe(true);
  });

  it('still works when browser storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(getTheme()).toBe('light');
    expect(() => setTheme('dark')).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
