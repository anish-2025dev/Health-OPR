/**
 * One CSV cell, safe to open in a spreadsheet: values starting with =, +, -, @, tab or carriage
 * return are prefixed with ' so they are not run as formulas (CSV/formula injection). Plain
 * numbers, including negatives, are left as they are. Quotes, commas and newlines are escaped.
 */
export function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Joins rows of cells into CSV text (CRLF line endings). */
export const toCsv = (rows) => `${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
