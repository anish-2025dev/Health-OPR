import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionToggle, ThemeToggle } from './ThemeToggle';
import { applyPreferences } from '@/lib/theme';

describe('ThemeToggle', () => {
  afterEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.motion;
  });

  it('shows the theme in effect and switches to dark and back, remembering the choice', async () => {
    applyPreferences();
    const user = userEvent.setup();
    render(<ThemeToggle />);
    const light = screen.getByRole('button', { name: 'Light theme' });
    const dark = screen.getByRole('button', { name: 'Dark theme' });
    expect(light).toHaveAttribute('aria-pressed', 'true');
    expect(dark).toHaveAttribute('aria-pressed', 'false');

    await user.click(dark);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('healthos.theme')).toBe('dark');
    expect(await screen.findByRole('button', { name: 'Dark theme' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(light);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(screen.getByRole('button', { name: 'Light theme' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('keeps two toggles on one page in step', async () => {
    applyPreferences();
    const user = userEvent.setup();
    render(
      <>
        <ThemeToggle />
        <ThemeToggle />
      </>,
    );
    await user.click(screen.getAllByRole('button', { name: 'Dark theme' })[0]);
    for (const b of await screen.findAllByRole('button', { name: 'Dark theme' })) {
      expect(b).toHaveAttribute('aria-pressed', 'true');
    }
  });

  it('works when browser storage is blocked', async () => {
    applyPreferences();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const user = userEvent.setup();
    render(<ThemeToggle />);
    await user.click(screen.getByRole('button', { name: 'Dark theme' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('turns performance mode (no animations, no blur) on and off', async () => {
    applyPreferences();
    const user = userEvent.setup();
    render(<MotionToggle />);
    const button = screen.getByRole('button', { pressed: false });
    await user.click(button);
    expect(document.documentElement.dataset.motion).toBe('reduced');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    await user.click(button);
    expect(document.documentElement.dataset.motion).toBeUndefined();
  });
});
