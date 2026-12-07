import { useState } from 'react';
import { getMotion, setMotion, setTheme } from '@/lib/theme';
import { useTheme } from '@/lib/use-theme';

const iconClass = 'h-4 w-4';

const SunIcon = () => (
  <svg
    viewBox="0 0 24 24"
    className={iconClass}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </svg>
);

const MoonIcon = () => (
  <svg
    viewBox="0 0 24 24"
    className={iconClass}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
  </svg>
);

const segClass =
  'inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-[3px] focus-visible:ring-reward';

/**
 * Light/dark switch: a pill with two segments. Follows the device setting until the person picks
 * one; the choice is remembered in this browser.
 */
export function ThemeToggle({ labels = false }) {
  const theme = useTheme();
  const options = [
    ['light', 'Light', SunIcon],
    ['dark', 'Dark', MoonIcon],
  ];
  return (
    <div
      role="group"
      aria-label="Theme"
      className="inline-flex gap-0.5 rounded-full bg-sunk p-[3px]"
    >
      {options.map(([id, label, Icon]) => {
        const on = theme === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            aria-label={`${label} theme`}
            title={`${label} theme`}
            onClick={() => setTheme(id)}
            className={`${segClass} ${on ? 'bg-primary text-on-primary' : 'text-ink-700 hover:bg-glass'}`}
          >
            <Icon />
            {labels && <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** "Performance mode": turns off every animation and the glass blur. Stored per browser. */
export function MotionToggle() {
  const [motion, setMotionState] = useState(getMotion);
  const reduced = motion === 'reduced';
  return (
    <button
      type="button"
      className={`${segClass} bg-sunk text-ink-800 hover:bg-ink-200`}
      aria-pressed={reduced}
      title="Performance mode turns off animations and the glass blur"
      onClick={() => {
        const next = reduced ? 'full' : 'reduced';
        setMotion(next);
        setMotionState(next);
      }}
    >
      <span className="hidden lg:inline">Performance mode</span>
      <span className="lg:hidden">Perf.</span>
      <span aria-hidden="true">{reduced ? 'on' : 'off'}</span>
    </button>
  );
}
