// The rupee formatter is shared money code (plan M6b); payroll keeps importing it from here.
export { inr } from '@/lib/money';

export const RUN_TONE = { draft: 'amber', calculated: 'brand', approved: 'green' };
export const PAY_TONE = { pending: 'slate', paid: 'green', failed: 'red', on_hold: 'amber' };

export const METRIC_LABELS = {
  lop_days: 'Loss-of-pay days',
  absent_days: 'Absent days',
  half_days: 'Half days',
  late_beyond_free: 'Late arrivals beyond the free count',
  reduced_hour_days: 'Reduced-hour days',
  overtime_hours: 'Overtime hours',
  incomplete_days: 'Missed check-outs',
};
export const RATE_LABELS = {
  fixed_amount: 'a fixed amount',
  day_rate: "one day's pay",
  hourly_rate: "one hour's pay",
};
