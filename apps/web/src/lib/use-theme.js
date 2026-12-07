import { useSyncExternalStore } from 'react';
import { getTheme } from './theme';

/** The theme in effect, kept in sync with <html data-theme> (other toggles, device changes). */
function subscribe(onChange) {
  if (typeof MutationObserver === 'undefined') return () => {};
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}
const snapshot = () => document.documentElement.dataset.theme || getTheme();

export function useTheme() {
  return useSyncExternalStore(subscribe, snapshot, () => 'light');
}
