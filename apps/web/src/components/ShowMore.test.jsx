import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useShowMore } from '@/lib/use-show-more';
import { ShowMoreButton } from './ShowMore';

function List({ items }) {
  const { shown, hidden, more } = useShowMore(items);
  return (
    <>
      <ul>
        {shown.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
      <ShowMoreButton hidden={hidden} onClick={more} />
    </>
  );
}

describe('show more (owner request 2026-12-14: long lists show 25 rows first)', () => {
  it('shows 25 rows, then 25 more on each click', async () => {
    render(<List items={Array.from({ length: 60 }, (_, i) => i + 1)} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(25);
    await userEvent.click(screen.getByRole('button', { name: 'Show more (35 not shown)' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(50);
    await userEvent.click(screen.getByRole('button', { name: 'Show more (10 not shown)' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(60);
    expect(screen.queryByRole('button', { name: /Show more/ })).not.toBeInTheDocument();
  });

  it('has no button for a short list', () => {
    render(<List items={[1, 2, 3]} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
