import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EnvironmentBanner } from './EnvironmentBanner';

describe('environment banner', () => {
  it('shows the staging label on every page of a staging build', () => {
    render(<EnvironmentBanner label="STAGING" />);
    const banner = screen.getByRole('note', { name: 'STAGING environment' });
    expect(banner).toHaveTextContent('STAGING · test system with fictional data');
  });

  it('shows nothing in production (empty or missing label)', () => {
    const { container, rerender } = render(<EnvironmentBanner label="" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<EnvironmentBanner label="   " />);
    expect(container).toBeEmptyDOMElement();
    rerender(<EnvironmentBanner label={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
