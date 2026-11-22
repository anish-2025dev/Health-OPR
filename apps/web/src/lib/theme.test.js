import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyPreferences, getMotion, getTheme, setMotion, setTheme } from './theme';

describe('theme preferences', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.motion;
  });

  it('defaults to the light theme with animations on', () => {
    applyPreferences();
    expect(getTheme()).toBe('light');
    expect(getMotion()).toBe('full');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.motion).toBeUndefined();
  });

  it('remembers dark theme and performance mode', () => {
    setTheme('dark');
    setMotion('reduced');
    expect(getTheme()).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.motion).toBe('reduced');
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
