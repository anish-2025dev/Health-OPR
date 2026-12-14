import { plural } from '@/lib/format';

export const STATUS = {
  present: { label: 'Present', tone: 'green' },
  half_day: { label: 'Half day', tone: 'amber' },
  reduced_hours: { label: 'Reduced hours', tone: 'amber' },
  absent: { label: 'Absent', tone: 'red' },
  incomplete: { label: 'No check-out', tone: 'red' },
  checked_in: { label: 'Checked in', tone: 'brand' },
  not_checked_in: { label: 'Not checked in', tone: 'slate' },
  week_off: { label: 'Week off', tone: 'slate' },
  holiday: { label: 'Holiday', tone: 'brand' },
  leave: { label: 'Leave', tone: 'brand' },
  upcoming: { label: '—', tone: 'slate' },
  not_employed: { label: '—', tone: 'slate' },
  // Before the employee was added: unpaid, but not an absence (owner decision 2026-12-14).
  not_recorded: { label: 'Not recorded (unpaid)', tone: 'slate' },
};

export const EDITABLE_STATUSES = [
  'present',
  'half_day',
  'reduced_hours',
  'absent',
  'week_off',
  'holiday',
];

export const fmtDuration = (mins) => {
  if (!mins) return '—';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h${m ? ` ${String(m).padStart(2, '0')}m` : ''}` : `${m}m`;
};

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const fmtDate = (iso) => {
  const date = new Date(`${iso}T00:00:00Z`);
  const month = date.toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' });
  return `${DAY_NAMES[date.getUTCDay()]} ${date.getUTCDate()} ${month}`;
};

export { currentMonth, monthLabel } from '@/lib/dates';
export const shiftMonth = (month, delta) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
};

export function penaltyText(p) {
  if (!p || p.mode === 'none') return null;
  if (p.mode === 'fixed_amount')
    return `₹${p.amount} late penalty (${p.penalizedLates} beyond ${p.freeAllowed} allowed)`;
  return `${plural(p.deductionDays, 'day')} deduction for late arrivals (${p.penalizedLates} beyond ${p.freeAllowed} allowed)`;
}

/**
 * Owner decision (2026-12-14): checking in more than 2 hours before the shift starts is allowed,
 * but the employee confirms first and HR sees the day as "outside shift". The API flags the day
 * with the same number (hr-attendance/calc.js OUTSIDE_SHIFT_EARLY_MINUTES).
 */
const OUTSIDE_SHIFT_EARLY_MINUTES = 120;
const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** The question to ask before an early check-in, or null. `today` is GET /me/attendance/today. */
export function earlyCheckInQuestion(today, now = new Date()) {
  const shift = today?.shift;
  if (!shift || today.nextAction === 'check_out' || !today.branch?.timeZone) return null;
  const local = new Intl.DateTimeFormat('en-GB', {
    timeZone: today.branch.timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  let minutes = toMinutes(local);
  const start = toMinutes(shift.start);
  const end = toMinutes(shift.end);
  // After midnight in an overnight shift the check-in belongs to the shift that began yesterday.
  if (end < start && minutes < end + 120) minutes += 1440;
  return start - minutes > OUTSIDE_SHIFT_EARLY_MINUTES
    ? `Your shift starts at ${shift.start}. Check in anyway? HR will see it as outside your shift.`
    : null;
}
