/**
 * Formats a decimal string as Indian rupees with lakh/crore grouping, without float arithmetic.
 * Paise are shown only when there are any.
 */
export function inr(amount) {
  if (amount === null || amount === undefined) return '—';
  const s = String(amount);
  const negative = s.startsWith('-');
  const [r, p = '00'] = s.replace('-', '').split('.');
  const last3 = r.slice(-3);
  const rest = r.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  const paise = p.padEnd(2, '0').slice(0, 2);
  // Whole rupees when there are no paise: ₹80,000 rather than ₹80,000.00 (report B19).
  return `${negative ? '-' : ''}₹${grouped}${paise === '00' ? '' : `.${paise}`}`;
}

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
