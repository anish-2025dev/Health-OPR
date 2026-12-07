import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen } from '@testing-library/react';
import { formatDisplayNumber, parseDisplayNumber, useCountUp, useReducedMotion } from './motion';
import { CountUp } from '@/components/charts';

/** Manual animation frames: each `tick(ms)` runs the queued callbacks at the next timestamp. */
function fakeFrames() {
  let queue = [];
  let now = 0;
  vi.stubGlobal('requestAnimationFrame', (fn) => {
    queue.push(fn);
    return queue.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  return (ms) =>
    act(() => {
      now += ms;
      const run = queue;
      queue = [];
      run.forEach((fn) => fn(now));
    });
}

function reduceMotionOnDevice(on) {
  window.matchMedia = (query) => ({
    matches: on && query === '(prefers-reduced-motion: reduce)',
    addEventListener() {},
    removeEventListener() {},
  });
}

describe('display numbers', () => {
  it.each([
    ['₹6,08,835', { prefix: '₹', number: 608835, suffix: '', decimals: 0, grouped: true }],
    ['12.5%', { prefix: '', number: 12.5, suffix: '%', decimals: 1, grouped: false }],
    ['22 min', { prefix: '', number: 22, suffix: ' min', decimals: 0, grouped: false }],
    [377, { prefix: '', number: 377, suffix: '', decimals: 0, grouped: false }],
  ])('parses %s and writes it back the same way', (value, parsed) => {
    expect(parseDisplayNumber(value)).toEqual(parsed);
    expect(formatDisplayNumber(parsed.number, parsed)).toBe(String(value));
  });

  it('leaves text without a number alone', () => {
    expect(parseDisplayNumber('—')).toBeNull();
    expect(parseDisplayNumber(null)).toBeNull();
  });
});

describe('reduced motion', () => {
  beforeEach(() => reduceMotionOnDevice(false));
  afterEach(() => {
    vi.unstubAllGlobals();
    delete window.matchMedia;
    delete document.documentElement.dataset.motion;
  });

  it('counts up with animation frames when motion is allowed', () => {
    const tick = fakeFrames();
    const { result } = renderHook(() => useCountUp(100, { duration: 1000 }));
    expect(result.current).toBe(0);
    tick(0);
    tick(500);
    expect(result.current).toBeGreaterThan(50);
    expect(result.current).toBeLessThan(100);
    tick(600);
    expect(result.current).toBe(100);
  });

  it('shows the final number at once when the device asks for reduced motion', () => {
    reduceMotionOnDevice(true);
    fakeFrames();
    const { result } = renderHook(() => useCountUp(100));
    expect(result.current).toBe(100);
    render(<CountUp value="₹6,08,835" />);
    expect(screen.getByText('₹6,08,835')).toBeInTheDocument();
  });

  it('shows the final number at once in performance mode, and reacts when it is switched on', () => {
    fakeFrames();
    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(false);
    act(() => {
      document.documentElement.dataset.motion = 'reduced';
    });
    return vi.waitFor(() => expect(result.current).toBe(true));
  });

  it('keeps the exact value readable while the number is still counting', () => {
    const tick = fakeFrames();
    render(<CountUp value="₹6,08,835" />);
    // Screen readers get the exact amount; the counting copy is hidden from them.
    expect(screen.getByText('₹6,08,835')).toHaveClass('sr-only');
    tick(0);
    tick(2000);
    expect(screen.getByText('₹6,08,835')).not.toHaveClass('sr-only');
  });
});
