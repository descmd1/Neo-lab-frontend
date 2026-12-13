import type { Config } from 'tailwindcss';

/**
 * Design tokens. PLACEHOLDER until Waarith's UI kit lands (FE-02).
 * Every screen uses these semantic names only (brand, accent, ok, warn, danger, ink, line, surface),
 * so swapping the kit means editing this file, not the screens.
 */
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#eef7f1', 100: '#d5ecdc', 500: '#1f7a4a', 600: '#17653c', 700: '#114d2e', 900: '#0a2e1b' },
        accent: { 100: '#fdf0cf', 400: '#f2b632', 500: '#e09a12', 700: '#8f5f05' },
        ok: { 100: '#dcf3e4', 600: '#1d7a43' },
        warn: { 100: '#fdecc8', 600: '#8f5300' }, // FE-02.1 (DEF-013): was #a35f00, 4.29:1 on warn-100
        danger: { 100: '#fbe0da', 600: '#b5341c' },
        ink: { DEFAULT: '#1d1a16', soft: '#5b544a', faint: '#6f685e' }, // FE-02.1 (DEF-013): faint was #8d857a, 3.23–3.64:1
        line: '#e7e1d6',
        surface: { DEFAULT: '#fffdf8', sunk: '#f6f1e7' },
      },
      fontFamily: {
        // System fonts only: no web-font download on 3G.
        sans: ['system-ui', '-apple-system', 'Roboto', '"Segoe UI"', 'sans-serif'],
      },
      minHeight: { tap: '48px' },
      minWidth: { tap: '48px' },
      borderRadius: { xl2: '1.25rem' },
      boxShadow: {
        card: '0 1px 2px rgba(29,26,22,0.04), 0 1px 3px rgba(29,26,22,0.05)',
        lift: '0 10px 30px -12px rgba(17,77,46,0.25), 0 4px 10px -4px rgba(29,26,22,0.08)',
      },
    },
  },
  plugins: [],
};
export default config;
