import { Button } from './ui';

/** The row of tab buttons for `useUrlTab` (`@/lib/use-url-tab`). */
export function TabBar({ tabs, current, onSelect, label }) {
  return (
    <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label={label}>
      {tabs.map(([k, text]) => (
        <Button
          key={k}
          role="tab"
          aria-selected={current === k}
          variant={current === k ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => onSelect(k)}
        >
          {text}
        </Button>
      ))}
    </div>
  );
}
