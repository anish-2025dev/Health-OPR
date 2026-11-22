/**
 * Theme (light/dark) and "Performance mode" preferences. Stored per browser only; light is the
 * default (owner decision 2026-11-22). Storage can be unavailable (private mode), so every access is
 * guarded and the defaults still render.
 */
const THEME_KEY = 'healthos.theme';
const MOTION_KEY = 'healthos.motion';

function read(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Not saved; the choice still applies until the page is reloaded.
  }
}

export const getTheme = () => (read(THEME_KEY) === 'dark' ? 'dark' : 'light');
export const getMotion = () => (read(MOTION_KEY) === 'reduced' ? 'reduced' : 'full');

export function applyPreferences(theme = getTheme(), motion = getMotion()) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  if (motion === 'reduced') root.dataset.motion = 'reduced';
  else delete root.dataset.motion;
}

export function setTheme(theme) {
  write(THEME_KEY, theme);
  applyPreferences(theme, getMotion());
}

export function setMotion(motion) {
  write(MOTION_KEY, motion);
  applyPreferences(getTheme(), motion);
}
