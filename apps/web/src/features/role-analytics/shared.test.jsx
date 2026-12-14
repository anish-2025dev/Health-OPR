import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HBars, SrTable } from './shared';

// Markup rules found by an axe audit of /insights (Dec 2026).
describe('chart helpers', () => {
  it('bars are one image with no list items inside it', () => {
    render(<HBars label="Visits by doctor" data={[{ label: 'Dr A', value: 3 }]} />);
    const img = screen.getByRole('img', { name: 'Visits by doctor' });
    expect(img.querySelector('li, ul, ol')).toBeNull();
  });

  it('the screen-reader table sits inside a visually hidden box', () => {
    render(
      <SrTable
        caption="Visits"
        columns={[
          ['Doctor', (r) => r.name],
          ['Visits', (r) => r.n],
        ]}
        rows={[{ name: 'Dr A', n: 3 }]}
      />,
    );
    const table = screen.getByRole('table', { name: 'Visits' });
    expect(table.parentElement).toHaveClass('sr-only');
  });
});
