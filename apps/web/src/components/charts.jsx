/*
 * Chart primitives for the glass theme: plain SVG/HTML React components, no chart library. Colors
 * come from the theme tokens (chart-1..3), so they follow light/dark. Each chart animates once
 * (line draws, area fades, bars grow, ring sweeps, numbers count) and shows its final state at once
 * under reduced motion or Performance mode (styles/index.css, lib/motion.js).
 *
 * Accessibility: every chart is role="img" with a text label; values are also written as text
 * (tooltips on focus, legends with numbers), so color is never the only carrier of meaning.
 */
import { useId } from 'react';
import {
  formatDisplayNumber,
  parseDisplayNumber,
  useCountUp,
  useReducedMotion,
} from '@/lib/motion';
import { scalePoints, smoothPath } from '@/lib/chart-math';

const cx = (...classes) => classes.filter(Boolean).join(' ');
/** useId() made safe for url(#id) references (React ids contain punctuation). */
function useSvgId() {
  return `g${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

const SERIES = ['var(--t-chart-1)', 'var(--t-chart-2)', 'var(--t-chart-3)', 'var(--t-ink-300)'];

/** Shows a number or a display value ("₹6,08,835", "12%", "22 min") counting up from zero. */
export function CountUp({ value, className, duration }) {
  const parsed = parseDisplayNumber(value);
  const shown = useCountUp(parsed ? parsed.number : NaN, { duration });
  const reduced = useReducedMotion();
  if (!parsed || reduced || shown === parsed.number) {
    return <span className={className}>{value}</span>;
  }
  return (
    <span className={className}>
      <span aria-hidden="true">{formatDisplayNumber(shown, parsed)}</span>
      <span className="sr-only">{value}</span>
    </span>
  );
}

function SeriesGradient({ id }) {
  return (
    <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
      <stop offset="0" stopColor="var(--t-chart-1)" />
      <stop offset=".5" stopColor="var(--t-chart-2)" />
      <stop offset="1" stopColor="var(--t-chart-3)" />
    </linearGradient>
  );
}

/** A small trend line without axes, for inside a KPI tile. */
export function Sparkline({ values, label, width = 120, height = 36, className }) {
  const gid = useSvgId();
  if (!values?.length) return null;
  const d = smoothPath(scalePoints(values, width, height, 4));
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      className={cx('block h-auto w-full overflow-visible', className)}
      preserveAspectRatio="none"
    >
      <defs>
        <SeriesGradient id={gid} />
      </defs>
      <path
        className="draw"
        style={{ '--len': 100 }}
        pathLength="100"
        d={d}
        fill="none"
        stroke={`url(#${gid})`}
        strokeWidth="2.5"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/**
 * Line chart with a soft area under it. `data` is [{ label, value }]; labels of the first, middle and
 * last point are written under the chart, and each point has a tooltip (hover or keyboard focus).
 */
export function LineChart({ data, label, height = 200, format = (v) => v, className }) {
  const gid = useSvgId();
  if (!data?.length) return null;
  const width = 640;
  const pts = scalePoints(
    data.map((d) => d.value),
    width,
    height,
    16,
  );
  const line = smoothPath(pts);
  const area = `${line} L${width},${height} L0,${height} Z`;
  const ticks = [...new Set([0, Math.floor((data.length - 1) / 2), data.length - 1])];
  return (
    <figure className={cx('m-0', className)}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={label ?? data.map((d) => `${d.label}: ${format(d.value)}`).join(', ')}
        className="block h-auto w-full overflow-visible"
      >
        <defs>
          <SeriesGradient id={`${gid}l`} />
          <linearGradient id={`${gid}a`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--t-chart-2)" stopOpacity=".28" />
            <stop offset="1" stopColor="var(--t-chart-2)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path className="area-fade" d={area} fill={`url(#${gid}a)`} />
        <path
          className="draw"
          style={{ '--len': 100 }}
          pathLength="100"
          d={line}
          fill="none"
          stroke={`url(#${gid}l)`}
          strokeWidth="3"
          strokeLinecap="round"
        />
        {pts.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="10" fill="transparent">
            <title>{`${data[i].label}: ${format(data[i].value)}`}</title>
          </circle>
        ))}
      </svg>
      <figcaption className="mt-1 flex justify-between text-xs text-ink-500" aria-hidden="true">
        {ticks.map((i) => (
          <span key={i}>{data[i].label}</span>
        ))}
      </figcaption>
    </figure>
  );
}

/**
 * Vertical bars that grow from the baseline; hovering or focusing a bar shows its number.
 * `data` is [{ label, value, tip? }].
 */
export function BarChart({ data, label, height = 190, format = (v) => v, className }) {
  if (!data?.length) return null;
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div
      role="img"
      aria-label={label ?? data.map((d) => `${d.label}: ${format(d.value)}`).join(', ')}
      className={cx('flex items-end gap-1.5 pt-7', className)}
      style={{ height }}
    >
      {data.map((d, i) => {
        const tip = d.tip ?? `${d.label}: ${format(d.value)}`;
        return (
          <div
            key={`${d.label}-${i}`}
            className="chart-col relative flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
            title={tip}
          >
            <span className="chart-tip absolute bottom-[calc(100%-4px)] left-1/2 z-10 rounded-md bg-ink-900 px-2 py-1 text-xs font-medium whitespace-nowrap text-ink-50">
              {tip}
            </span>
            <div
              className="chart-gradient grow-y w-full rounded-t-md rounded-b-[3px]"
              style={{
                height: `${Math.max(d.value > 0 ? 4 : 0, Math.round((d.value / max) * 100))}%`,
                animationDelay: `${i * 30}ms`,
              }}
            />
            <span className="max-w-full truncate text-[11px] text-ink-500">{d.label}</span>
          </div>
        );
      })}
    </div>
  );
}

/** A ring that fills to value / max, with the value (or `center`) written in the middle. */
export function RingGauge({ value, max, label, center, size = 160, stroke = 14, className }) {
  const gid = useSvgId();
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const r = size / 2 - stroke / 2 - 2;
  const c = size / 2;
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      role="img"
      aria-label={label}
      className={cx('block max-w-full', className)}
    >
      <defs>
        <SeriesGradient id={gid} />
      </defs>
      <circle cx={c} cy={c} r={r} fill="none" stroke="var(--t-sunk)" strokeWidth={stroke} />
      {pct > 0 && (
        <circle
          className="ring-arc"
          cx={c}
          cy={c}
          r={r}
          fill="none"
          stroke={`url(#${gid})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          pathLength="100"
          strokeDasharray="100"
          strokeDashoffset={100 - pct}
          style={{ '--len': 100 }}
          transform={`rotate(-90 ${c} ${c})`}
        />
      )}
      <text
        x={c}
        y={c}
        dy="0.35em"
        textAnchor="middle"
        fill="var(--t-ink-900)"
        style={{ font: `400 ${Math.round(size / 4.7)}px var(--font-display)` }}
      >
        {center ?? `${value}/${max}`}
      </text>
    </svg>
  );
}

/**
 * Share of a whole, as a ring with a legend that writes each part's value. `data` is
 * [{ label, value }]; parts after the third are grey.
 */
export function Donut({ data, label, size = 160, stroke = 22, format = (v) => v, className }) {
  const mid = useSvgId();
  const total = (data ?? []).reduce((n, d) => n + Math.max(0, d.value), 0);
  if (!total) return null;
  const r = size / 2 - stroke / 2 - 2;
  const c = size / 2;
  const pcts = data.map((d) => (Math.max(0, d.value) / total) * 100);
  const parts = data.map((d, i) => ({
    ...d,
    pct: pcts[i],
    start: pcts.slice(0, i).reduce((a, b) => a + b, 0),
    color: SERIES[Math.min(i, SERIES.length - 1)],
  }));
  return (
    <div className={cx('flex flex-wrap items-center gap-4', className)}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        width={size}
        height={size}
        role="img"
        aria-label={label}
        className="block shrink-0"
      >
        <defs>
          {/* The parts are revealed by one sweeping arc, so they appear in order. */}
          <mask id={mid}>
            <circle
              className="ring-arc"
              cx={c}
              cy={c}
              r={r}
              fill="none"
              stroke="#fff"
              strokeWidth={stroke + 2}
              pathLength="100"
              strokeDasharray="100"
              strokeDashoffset="0"
              style={{ '--len': 100 }}
              transform={`rotate(-90 ${c} ${c})`}
            />
          </mask>
        </defs>
        <g mask={`url(#${mid})`} transform={`rotate(-90 ${c} ${c})`}>
          {parts.map((p) => (
            <circle
              key={p.label}
              cx={c}
              cy={c}
              r={r}
              fill="none"
              stroke={p.color}
              strokeWidth={stroke}
              pathLength="100"
              strokeDasharray={`${p.pct} ${100 - p.pct}`}
              strokeDashoffset={-p.start}
            />
          ))}
        </g>
      </svg>
      <ul className="min-w-0 space-y-1.5 text-sm">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: p.color }}
            />
            <span className="text-ink-700">{p.label}</span>
            <span className="ml-auto pl-3 font-semibold text-ink-900 tabular-nums">
              {format(p.value)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
