import type { CurrencyCode } from '../api/contract';

const SYMBOL: Record<CurrencyCode, string> = { NGN: '₦', GHS: 'GH₵', GBP: '£', USD: '$', EUR: '€' };
/** All five launch currencies use 2 minor digits. */
const MINOR_DIGITS = 2;

export function currencySymbol(c: CurrencyCode): string {
  return SYMBOL[c];
}

/** 150000 (kobo) → "₦1,500". Drops ".00"; keeps pence/cents otherwise. */
export function formatMoney(minor: number, currency: CurrencyCode, opts: { compact?: boolean } = {}): string {
  const major = minor / 10 ** MINOR_DIGITS;
  const neg = major < 0 ? '-' : '';
  const abs = Math.abs(major);
  if (opts.compact && abs >= 1_000_000) return `${neg}${SYMBOL[currency]}${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
  if (opts.compact && abs >= 10_000) return `${neg}${SYMBOL[currency]}${(abs / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  const hasFraction = Math.round(abs * 100) % 100 !== 0;
  const s = abs.toLocaleString('en-GB', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${neg}${SYMBOL[currency]}${s}`;
}

/** "1,500.50" → 150050. Returns null when not a number. */
export function parseMoney(input: string): number | null {
  const s = input.replace(/[^\d.]/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 10 ** MINOR_DIGITS) : null;
}

export function minorToMajorString(minor: number | undefined): string {
  if (minor == null) return '';
  const v = minor / 10 ** MINOR_DIGITS;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}
