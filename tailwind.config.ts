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
        // Cool neutrals: light grey page, white cards, faint borders. Every text pair stays >= 4.5:1 (tests/contrast.test.ts).
        ink: { DEFAULT: '#17191a', soft: '#535a55', faint: '#646b66' },
        line: '#e6e9e6',
        surface: { DEFAULT: '#f6f7f6', sunk: '#eef0ee' },
      },
      fontFamily: {
        // Geist, self-hosted by next/font (src/app/layout.tsx) and precached by the service worker, so it
        // works offline and never calls a font CDN. System fonts while it loads and as a fallback.
        sans: ['var(--font-geist-sans)', 'system-ui', '-apple-system', 'Roboto', '"Segoe UI"', 'sans-serif'],
      },
      fontSize: {
        // Type scale: page and screen titles.
        heading: ['2rem', { lineHeight: '1', letterSpacing: '-0.03em', fontWeight: '600' }],
        // Type scale: normal text (the body default, see globals.css).
        body: ['1.0625rem', { lineHeight: '1.6', letterSpacing: '0em', fontWeight: '400' }],
      },
      minHeight: { tap: '48px' },
      minWidth: { tap: '48px' },
      borderRadius: { xl2: '1rem' },
      boxShadow: {
        // Barely there: cards are separated by their border, not by shadow.
        card: '0 1px 2px rgba(17,24,20,0.04)',
        lift: '0 12px 32px -16px rgba(17,24,20,0.22), 0 2px 6px -2px rgba(17,24,20,0.06)',
      },
      transitionTimingFunction: { smooth: 'cubic-bezier(0.2, 0, 0, 1)' },
      keyframes: {
        // Opacity only: a transform here would turn this wrapper into the containing
        // block for the pages' position:fixed action bars and detach them.
        enter: { from: { opacity: '0' }, to: { opacity: '1' } },
      },
      // 'backwards', not 'both': a fill that outlives the animation keeps a stacking
      // context that traps the dialogs' z-index below the bottom navigation.
      animation: { enter: 'enter 220ms cubic-bezier(0.2, 0, 0, 1) backwards' },
    },
  },
  plugins: [],
};
export default config;
