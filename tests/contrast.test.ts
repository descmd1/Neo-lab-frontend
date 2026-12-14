import { describe, expect, it } from 'vitest';
import config from '../tailwind.config';

/**
 * FE-02.1 (Batch 5, DEF-013): text colour pairs used by the screens reach WCAG 2.x AA for normal text (4.5:1).
 * Reads the real tokens from tailwind.config.ts, so a token change that breaks contrast fails here.
 */
type Shade = string | Record<string, string>;
const colors = (config.theme?.extend?.colors ?? {}) as Record<string, Shade>;
function token(name: string): string {
  if (name === 'white') return '#ffffff';
  const [group, shade = 'DEFAULT'] = name.split('-');
  const g = colors[group];
  const hex = typeof g === 'string' ? g : g?.[shade];
  if (!hex) throw new Error(`unknown token ${name}`);
  return hex;
}

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

const TEXT = ['ink', 'ink-soft', 'ink-faint', 'ok-600', 'warn-600', 'danger-600', 'brand-600', 'brand-700'];
const PAGE = ['white', 'surface', 'surface-sunk'];
/** Tinted backgrounds and filled buttons, with the text used on them. */
const TINTED: Array<[string, string]> = [
  ['ok-600', 'ok-100'], ['warn-600', 'warn-100'], ['danger-600', 'danger-100'], ['brand-700', 'brand-50'], ['brand-700', 'brand-100'],
  ['ink-faint', 'brand-50'], ['ink-faint', 'warn-100'], ['white', 'brand-600'], ['white', 'brand-700'], ['white', 'danger-600'], ['ink', 'accent-400'],
];
const PAIRS: Array<[string, string]> = [...TEXT.flatMap((t) => PAGE.map((p) => [t, p] as [string, string])), ...TINTED];

describe('text contrast (FE-02.1, DEF-013): WCAG AA 4.5:1', () => {
  it.each(PAIRS)('%s on %s', (fg, bg) => {
    expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it('the formula matches known values (black on white 21:1; the audit\'s old ink-faint on white 3.64:1)', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#8d857a', '#ffffff')).toBeCloseTo(3.64, 2);
    expect(contrast('#a35f00', '#fdecc8')).toBeCloseTo(4.29, 2);
  });
});
