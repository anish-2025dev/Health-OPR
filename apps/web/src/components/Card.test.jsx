import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Button, Card } from './ui';

// jsdom has no layout: fake a ResizeObserver that reports once, and the widths it would see.
function fakeLayout(scrollWidth, clientWidth) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb) {
        this.cb = cb;
      }
      observe() {
        this.cb([]);
      }
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(scrollWidth);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(clientWidth);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Card', () => {
  it('lets keyboard users scroll a table that is wider than the card, and says so', () => {
    fakeLayout(640, 358);
    render(<Card title="Staff">wide table</Card>);
    const region = screen.getByRole('region', { name: 'Staff' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(screen.getByText('Scroll sideways to see more columns.')).toBeInTheDocument();
  });

  it('adds no stop and no hint when the content fits', () => {
    fakeLayout(358, 358);
    render(<Card title="Staff">narrow</Card>);
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.queryByText(/Scroll sideways/)).toBeNull();
  });
});

// jsdom has no layout, so the class is what can be checked; the live sizes were measured at 390 px.
describe('Button', () => {
  it('a small button is a 44 px touch target on phones and compact from sm up (owner request 2026-12-15)', () => {
    render(<Button size="sm">Approve</Button>);
    const cls = screen.getByRole('button', { name: 'Approve' }).className.split(' ');
    expect(cls).toContain('min-h-11');
    expect(cls).toContain('sm:min-h-9');
  });
});
