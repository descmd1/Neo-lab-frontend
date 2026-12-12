import type { DecimalString } from '../api/contract';

/**
 * Exact decimal strings at the API boundary (backend D-055, DEF-028): at most 6 decimal places, e.g. "2", "12.5",
 * "0.125". The phone keeps numbers for its own calculations and converts only when sending and receiving.
 */
const DECIMAL = /^-?\d+(\.\d{1,6})?$/;

export function isDecimalString(s: unknown): s is DecimalString {
  return typeof s === 'string' && DECIMAL.test(s);
}

/** A number as an exact decimal string (rounded to 6 places, no trailing zeros, never exponent notation). */
export function toDecimalString(n: number): DecimalString {
  if (!Number.isFinite(n)) throw new RangeError(`Not a finite quantity: ${n}`);
  const s = n.toFixed(6).replace(/\.?0+$/, '');
  return s === '-0' || s === '' ? '0' : s;
}

/** A decimal string received from the server, as a number for calculations and display. */
export function fromDecimalString(s: DecimalString): number {
  if (!isDecimalString(s)) throw new RangeError(`Not a decimal quantity: ${String(s)}`);
  return Number(s);
}
