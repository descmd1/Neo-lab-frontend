import type { Metadata, Viewport } from 'next';
import { Geist } from 'next/font/google';
import { AppShell } from '@/components/AppShell';
import { CHUNK_RECOVERY_SCRIPT } from '@/lib/recovery/chunk-recovery';
import './globals.css';

export const metadata: Metadata = {
  title: 'Neo Inventory — food shop inventory',
  description: 'Know what you have, what is expiring and what to reorder — in under 5 minutes a day.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/neo-inventory-app-icon.svg', type: 'image/svg+xml' },
      { url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
    ],
    apple: { url: '/icons/apple-touch-icon.png', sizes: '180x180' },
  },
  appleWebApp: { capable: true, title: 'Neo Inventory', statusBarStyle: 'default' },
};

/** Downloaded at build time and served from this site (no request to Google at run time). */
const geist = Geist({ subsets: ['latin'], variable: '--font-geist-sans', display: 'swap' });

export const viewport: Viewport = {
  themeColor: '#114d2e',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={geist.variable}>
      <head>
        {/* Start-up recovery from app scripts that fail to load (src/lib/recovery/chunk-recovery.ts). Inline, so it
            runs even when the framework's own scripts don't. */}
        <script dangerouslySetInnerHTML={{ __html: CHUNK_RECOVERY_SCRIPT }} />
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
