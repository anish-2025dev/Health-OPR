import { useState } from 'react';

/**
 * Long lists show `step` rows first and more on request, so a page does not scroll for screens
 * (owner request 2026-12-14). Search and filters still work on the whole list.
 */
export function useShowMore(items, step = 25) {
  const [count, setCount] = useState(step);
  const list = items ?? [];
  return {
    shown: list.slice(0, count),
    hidden: Math.max(0, list.length - count),
    more: () => setCount((c) => c + step),
  };
}
