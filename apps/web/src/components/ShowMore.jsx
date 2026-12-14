import { Button } from './ui';

/** The button under a list cut short by `useShowMore` (`@/lib/use-show-more`). */
export function ShowMoreButton({ hidden, onClick }) {
  if (!hidden) return null;
  return (
    <div className="mt-4">
      <Button variant="secondary" size="sm" onClick={onClick}>
        Show more ({hidden} not shown)
      </Button>
    </div>
  );
}
