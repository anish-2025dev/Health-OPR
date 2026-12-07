/**
 * Theme (light/dark) and "Performance mode" preferences. Stored per browser only. Until the person
 * picks a theme with the toggle, the device setting (prefers-color-scheme) decides and is followed
 * live. Storage can be unavailable (private mode), so every access is guarded and the defaults still
 * render.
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

function media(query) {
  try {
    return typeof window.matchMedia === 'function' ? window.matchMedia(query) : null;
  } catch {
    return null;
  }
}

/** The device's preferred scheme ('dark' or 'light'). */
export const systemTheme = () =>
  media('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';

/** The theme the person picked, or null when the device setting decides. */
export function getThemeChoice() {
  const v = read(THEME_KEY);
  return v === 'dark' || v === 'light' ? v : null;
}

/** The theme in effect: the person's choice, else the device setting. */
export const getTheme = () => getThemeChoice() ?? systemTheme();
export const getMotion = () => (read(MOTION_KEY) === 'reduced' ? 'reduced' : 'full');

/** True when animations should not run (device setting or Performance mode). */
export const prefersReducedMotion = () =>
  document.documentElement.dataset.motion === 'reduced' ||
  getMotion() === 'reduced' ||
  Boolean(media('(prefers-reduced-motion: reduce)')?.matches);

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

/**
 * Follows the device's color scheme while the person has not picked a theme. Returns a function that
 * stops listening.
 */
export function followSystemTheme() {
  const mq = media('(prefers-color-scheme: dark)');
  if (!mq?.addEventListener) return () => {};
  const onChange = () => {
    if (!getThemeChoice()) applyPreferences();
  };
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}
