import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BarChart, Donut, LineChart, RingGauge, Sparkline } from './charts';
import { scalePoints, smoothPath } from '@/lib/chart-math';

// Charts render their final state; animation is CSS only (checked in the browser).
beforeEach(() => {
  document.documentElement.dataset.motion = 'reduced';
});
afterEach(() => {
  delete document.documentElement.dataset.motion;
});

describe('chart geometry', () => {
  it('scales values into the box, highest at the top', () => {
    const pts = scalePoints([0, 5, 10], 100, 50, 5);
    expect(pts).toEqual([
      [0, 45],
      [50, 25],
      [100, 5],
    ]);
    expect(smoothPath(pts)).toMatch(/^M0,45 C25,45 25,25 50,25 C75,25 75,5 100,5$/);
  });

  it('draws a flat line for equal values instead of dividing by zero', () => {
    expect(scalePoints([3, 3], 10, 10, 0).every(([, y]) => Number.isFinite(y))).toBe(true);
  });
});

describe('chart primitives', () => {
  it('BarChart: one bar per value, heights relative to the largest, number in each tooltip', () => {
    render(
      <BarChart
        label="Patients seen per day"
        data={[
          { label: 'Mon', value: 10 },
          { label: 'Tue', value: 20 },
          { label: 'Wed', value: 0 },
        ]}
        format={(v) => `${v} patients`}
      />,
    );
    const chart = screen.getByRole('img', { name: 'Patients seen per day' });
    const bars = chart.querySelectorAll('.grow-y');
    expect(bars).toHaveLength(3);
    expect(bars[0]).toHaveStyle({ height: '50%' });
    expect(bars[1]).toHaveStyle({ height: '100%' });
    expect(bars[2]).toHaveStyle({ height: '0%' });
    expect(screen.getByText('Tue: 20 patients')).toBeInTheDocument();
  });

  it('BarChart: describes itself from the data when no label is given', () => {
    render(<BarChart data={[{ label: 'Jan', value: 3 }]} />);
    expect(screen.getByRole('img', { name: 'Jan: 3' })).toBeInTheDocument();
  });

  it('LineChart: a drawn line, a fading area and a tooltip per point', () => {
    const { container } = render(
      <LineChart
        label="Patients over two weeks"
        data={[
          { label: '1 Nov', value: 30 },
          { label: '2 Nov', value: 35 },
        ]}
      />,
    );
    expect(screen.getByRole('img', { name: 'Patients over two weeks' })).toBeInTheDocument();
    expect(container.querySelector('path.draw')).toHaveAttribute('pathLength', '100');
    expect(container.querySelector('path.area-fade')).toBeInTheDocument();
    expect(container.querySelectorAll('title')[1]).toHaveTextContent('2 Nov: 35');
  });

  it('RingGauge: the arc ends at value / max and the middle says the value', () => {
    const { container } = render(<RingGauge value={10} max={16} label="10 of 16 staff in" />);
    expect(screen.getByRole('img', { name: '10 of 16 staff in' })).toHaveTextContent('10/16');
    expect(container.querySelector('.ring-arc')).toHaveAttribute('stroke-dashoffset', '37.5');
  });

  it('RingGauge: no arc at zero', () => {
    const { container } = render(<RingGauge value={0} max={16} label="none" />);
    expect(container.querySelector('.ring-arc')).toBeNull();
  });

  it('Donut: parts in order with their values written in the legend', () => {
    const { container } = render(
      <Donut
        label="Bills by category"
        data={[
          { label: 'Pharmacy', value: 3 },
          { label: 'Lab', value: 1 },
        ]}
      />,
    );
    expect(screen.getByRole('img', { name: 'Bills by category' })).toBeInTheDocument();
    expect(screen.getByText('Pharmacy').nextSibling).toHaveTextContent('3');
    const parts = container.querySelectorAll('g circle');
    expect(parts[0]).toHaveAttribute('stroke-dasharray', '75 25');
    expect(parts[1]).toHaveAttribute('stroke-dashoffset', '-75');
  });

  it('Donut and Sparkline render nothing without data', () => {
    const { container } = render(
      <>
        <Donut label="empty" data={[{ label: 'A', value: 0 }]} />
        <Sparkline label="empty" values={[]} />
      </>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
