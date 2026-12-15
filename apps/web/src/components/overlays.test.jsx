import { useState } from 'react';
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

  it('does not restart its timer when the parent passes a new onClose', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const { rerender } = render(<Toast message="Saved" onClose={() => onClose()} />);
    act(() => vi.advanceTimersByTime(3000));
    rerender(<Toast message="Saved" onClose={() => onClose()} />);
    act(() => vi.advanceTimersByTime(1000));
    expect(onClose).toHaveBeenCalledTimes(1);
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

  it('keeps focus in a field while the parent re-renders with a new onClose', async () => {
    function Parent() {
      const [text, setText] = useState('');
      return (
        <Drawer open title="Request details" onClose={() => setText('')}>
          <label>
            Comment
            <input value={text} onChange={(e) => setText(e.target.value)} />
          </label>
        </Drawer>
      );
    }
    const user = userEvent.setup();
    render(<Parent />);
    const field = screen.getByLabelText('Comment');
    await user.click(field);
    await user.keyboard('ok');
    expect(field).toHaveFocus();
    expect(field).toHaveValue('ok');
  });

  it('stops the page behind it from scrolling while open (owner request 2026-12-15)', () => {
    const { rerender } = render(
      <Drawer open title="Edit" onClose={() => {}}>
        x
      </Drawer>,
    );
    expect(document.body.style.overflow).toBe('hidden');
    rerender(
      <Drawer open={false} title="Edit" onClose={() => {}}>
        x
      </Drawer>,
    );
    expect(document.body.style.overflow).toBe('');
  });

  it('renders nothing while closed', () => {
    const { container } = render(<Drawer open={false} title="x" onClose={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
