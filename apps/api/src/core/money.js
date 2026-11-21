/**
 * Exact money arithmetic: rupee decimal strings <-> integer paise (BigInt). JS floats are never used
 * for money (AGENTS.md).
 */
/** "12345.6" -> 1234560n (paise). */
export function toPaise(value) {
  const s = String(value ?? '0').trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) throw new Error(`Invalid money amount: ${s}`);
  const negative = s.startsWith('-');
  const [rupees, paise = ''] = s.replace('-', '').split('.');
  const v = BigInt(rupees) * 100n + BigInt(paise.padEnd(2, '0'));
  return negative ? -v : v;
}

/** 1234560n -> "12345.60" */
export function fromPaise(p) {
  const negative = p < 0n;
  const abs = negative ? -p : p;
  const s = `${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
  return negative ? `-${s}` : s;
}
