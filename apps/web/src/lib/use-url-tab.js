import { useSearchParams } from 'react-router';

/**
 * Tabs kept in the address (`?tab=`), so Back and a shared link return to the same tab, the same
 * way Pharmacy and Lab do it. `tabs` is a list of `[key, label]`; the first is the default and
 * leaves the address clean. Other query parameters are kept.
 */
export function useUrlTab(tabs) {
  const [params, setParams] = useSearchParams();
  const keys = tabs.map(([k]) => k);
  const asked = params.get('tab');
  const tab = keys.includes(asked) ? asked : keys[0];
  const select = (k) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (k === keys[0]) next.delete('tab');
      else next.set('tab', k);
      return next;
    });
  return [tab, select];
}
