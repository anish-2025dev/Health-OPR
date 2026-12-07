import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Drawer, Toast } from './overlays';

describe('Toast', () => {
  it('offers Undo and closes itself after the delay', () => {
    vi.useFakeTimers();
    const onUndo = vi.fn();
    const onClose = vi.fn();
    render(<Toast message="Leave approved for Sara" onUndo={onUndo} onClose={onClose} />);
    expect(screen.getByRole('status')).toHaveTextContent('Leave approved for Sara');
    act(() => screen.getByRole('button', { name: 'Undo' }).click());
    expect(onUndo).toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(4000));
    expect(onClose).toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('Drawer', () => {
  it('is a labelled dialog that closes with Escape', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(
      <Drawer open title="Request details" onClose={onClose}>
        <p>Details</p>
      </Drawer>,
    );
    expect(screen.getByRole('dialog', { name: 'Request details' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('renders nothing while closed', () => {
    const { container } = render(<Drawer open={false} title="x" onClose={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
