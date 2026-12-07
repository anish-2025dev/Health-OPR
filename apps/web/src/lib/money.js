import { inr } from '@/features/payroll/format';

/**
 * Money helpers for amounts the API keeps in integer paise (claims, owner dashboard).
 * Everything is string arithmetic: JS floats are never used for money.
 */

/** "45000" or "45000.5" (rupees, as typed) -> "4500050" paise, or null when not a valid amount. */
export function rupeesToPaise(value) {
  const s = String(value ?? '')
    .trim()
    .replace(/,/g, '');
  const m = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const paise = `${m[1]}${(m[2] ?? '').padEnd(2, '0')}`.replace(/^0+(?=\d)/, '');
  return paise;
}

/** "4500050" paise -> "45000.50" rupees (decimal string). */
export function paiseToRupees(paise) {
  if (paise === null || paise === undefined || paise === '') return null;
  const s = String(paise);
  const negative = s.startsWith('-');
  const digits = s.replace('-', '').padStart(3, '0');
  return `${negative ? '-' : ''}${digits.slice(0, -2).replace(/^0+(?=\d)/, '')}.${digits.slice(-2)}`;
}

/** Formats paise as Indian rupees, e.g. "4500050" -> "₹45,000.50". */
export const inrPaise = (paise) =>
  paise === null || paise === undefined ? '—' : inr(paiseToRupees(paise));

/** Formats a rupee decimal string from the API (bills: "1500.50") as "₹1,500.50". */
export const inrRupees = (amount) => inr(amount);
