/*
 * Shared pieces of the role analytics dashboards: the date-range pill, KPI tiles with a count-up
 * and a chip note, chart cards with a visually hidden table (every chart has a text alternative),
 * horizontal bars and small formatting helpers. Motion comes from the glass theme (charts draw,
 * bars grow, numbers count) and stops under reduced motion or Performance mode.
 */
import { Card, ErrorMessage, Skeleton } from '@/components/ui';
import { CountUp, LineChart } from '@/components/charts';
import { RANGE_OPTIONS } from './format';

const cx = (...classes) => classes.filter(Boolean).join(' ');

/** Today / 14 days / 6 months, as a segmented pill (aria-pressed buttons). */
export function RangeControl({ value, onChange, options = RANGE_OPTIONS, label = 'Date range' }) {
  return (
    <div role="group" aria-label={label} className="inline-flex gap-0.5 rounded-[14px] bg-sunk p-1">
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={cx(
            'press min-h-10 rounded-[10px] px-3.5 text-[13px] font-semibold focus:outline-none focus-visible:ring-[3px] focus-visible:ring-reward',
            value === id ? 'bg-surface text-ink-900 shadow-sm' : 'text-ink-600 hover:text-ink-900',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const CHIP = {
  neutral: 'bg-sunk text-ink-700',
  good: 'bg-success-50 text-success-700',
  warn: 'bg-warning-50 text-warning-800',
  bad: 'bg-danger-50 text-danger-700',
  brand: 'bg-brand-50 text-brand-700',
};

/** A KPI tile: label, the value counting up, and a chip note (the note is words, never only color). */
export function KpiTile({ label, value, note, tone = 'neutral', children }) {
  return (
    <div className="tile lift flex min-w-0 flex-col gap-1 p-4">
      <p className="text-[13px] text-ink-600">{label}</p>
      <p
        className={cx(
          'font-display leading-none whitespace-nowrap text-ink-900 tabular-nums',
          // Long amounts (₹4,69,439.72) get a smaller size so they never leave the tile.
          String(value).length > 9
            ? 'text-[clamp(1.35rem,2vw,1.75rem)]'
            : 'text-[clamp(1.75rem,3.2vw,2.25rem)]',
        )}
      >
        <CountUp value={value} />
      </p>
      {note && (
        <p className="mt-1">
          <span
            className={cx(
              'inline-flex max-w-full rounded-full px-2.5 py-0.5 text-xs font-semibold',
              CHIP[tone] ?? CHIP.neutral,
            )}
          >
            {note}
          </span>
        </p>
      )}
      {children}
    </div>
  );
}

/** A row of KPI tiles (rises one after another on page load). */
export function KpiRow({ children, label = 'Key numbers' }) {
  return (
    <section
      aria-label={label}
      className="stagger mb-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-3"
    >
      {children}
    </section>
  );
}

/**
 * A visually hidden table with a chart's numbers, so screen readers get every value (the chart
 * itself is a single labelled image).
 */
export function SrTable({ caption, columns, rows }) {
  return (
    // Wrapped: a table ignores sr-only's 1 px width and widened the page on phones.
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map(([head]) => (
              <th key={head} scope="col">
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {columns.map(([head, get]) => (
                <td key={head}>{get(r)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A card holding one chart, its text alternative, and a note; empty data shows a short message. */
export function ChartCard({
  title,
  note,
  empty,
  emptyText = 'Nothing recorded in this period yet.',
  table,
  className,
  children,
}) {
  return (
    <Card
      title={title}
      actions={note && <span className="text-xs text-ink-500">{note}</span>}
      className={className}
    >
      {empty ? <p className="py-6 text-center text-sm text-ink-500">{emptyText}</p> : children}
      {!empty && table && <SrTable {...table} />}
    </Card>
  );
}

/** Horizontal bars with the value written at the end (lists: top medicines, doctors, tests). */
export function HBars({ data, label, format = (v) => v }) {
  if (!data?.length) return null;
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    // Not a list: role="img" removes the list role, so <li> children would be invalid.
    <div role="img" aria-label={label} className="space-y-2.5">
      {data.map((d, i) => (
        <div key={`${d.label}-${i}`} className="min-w-0">
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-ink-700">{d.label}</span>
            <span className="shrink-0 font-semibold text-ink-900 tabular-nums">
              {d.text ?? format(d.value)}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-sunk">
            <div
              className="chart-gradient grow-x h-full rounded-full"
              style={{
                width: `${Math.max(d.value > 0 ? 3 : 0, Math.round((d.value / max) * 100))}%`,
                animationDelay: `${i * 40}ms`,
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Loading and error states of a dashboard, in the shape of its tiles. */
export function DashboardState({ query }) {
  if (query.error) return <ErrorMessage error={query.error} />;
  return (
    <div
      role="status"
      aria-label="Loading figures"
      className="grid grid-cols-2 gap-3 sm:grid-cols-4"
    >
      {['w-3/5', 'w-1/2', 'w-2/3', 'w-5/12'].map((w) => (
        <div key={w} className="tile flex flex-col gap-2.5 p-4">
          <Skeleton className={`h-2.5 ${w}`} />
          <Skeleton className="h-7 w-4/5" />
        </div>
      ))}
    </div>
  );
}

/** A two-column grid of chart cards (one column on phones); its cards rise one after another. */
export function ChartGrid({ children }) {
  return <div className="grid gap-4 lg:grid-cols-2">{children}</div>;
}

const PAIR = ['var(--t-chart-1)', 'var(--t-chart-3)'];

/**
 * Two series side by side per bucket (admissions vs discharges, booked vs walk-ins). The legend
 * names each series and its total, and every bar has a tooltip, so color is not the only signal.
 */
export function GroupedBars({ data, series, label, height = 180 }) {
  if (!data?.length) return null;
  const max = Math.max(...data.flatMap((d) => d.values), 1);
  const totals = series.map((_, i) => data.reduce((s, d) => s + d.values[i], 0));
  return (
    <figure className="m-0">
      <div role="img" aria-label={label} className="flex items-end gap-1.5 pt-7" style={{ height }}>
        {data.map((d, i) => {
          const tip = `${d.tipLabel ?? d.label}: ${series.map((s, j) => `${s} ${d.values[j]}`).join(', ')}`;
          return (
            <div
              key={`${d.label}-${i}`}
              className="chart-col relative flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
              title={tip}
            >
              <span className="chart-tip absolute bottom-[calc(100%-4px)] left-1/2 z-10 rounded-md bg-ink-900 px-2 py-1 text-xs font-medium whitespace-nowrap text-ink-50">
                {tip}
              </span>
              <div className="flex h-full w-full items-end justify-center gap-0.5">
                {d.values.map((v, j) => (
                  <div
                    key={j}
                    className="grow-y w-1/2 max-w-4 rounded-t-[4px] rounded-b-[2px]"
                    style={{
                      height: `${Math.max(v > 0 ? 4 : 0, Math.round((v / max) * 100))}%`,
                      background: PAIR[j],
                      animationDelay: `${i * 30}ms`,
                    }}
                  />
                ))}
              </div>
              <span className="max-w-full truncate text-[11px] text-ink-500">{d.label}</span>
            </div>
          );
        })}
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {series.map((s, i) => (
          <span key={s} className="inline-flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full"
              style={{ background: PAIR[i] }}
            />
            <span className="text-ink-700">{s}</span>
            <span className="font-semibold text-ink-900 tabular-nums">{totals[i]}</span>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/**
 * A line chart that needs at least two points: with one (a rate on the only day with visits) a
 * line says nothing, so the single value is written large with its period instead.
 */
export function TrendLine({ data, label, format = (v) => v, ...rest }) {
  if (data.length >= 2) return <LineChart data={data} label={label} format={format} {...rest} />;
  const [only] = data;
  return (
    <div role="img" aria-label={label} className="flex flex-col items-center justify-center py-8">
      <p className="font-display text-4xl text-ink-900 tabular-nums">
        <CountUp value={String(format(only.value))} />
      </p>
      <p className="mt-1 text-sm text-ink-600">{only.label} · the only period with data</p>
    </div>
  );
}
