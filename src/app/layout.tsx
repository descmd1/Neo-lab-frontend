import type { Metadata, Viewport } from 'next';
import { AppShell } from '@/components/AppShell';
import { CHUNK_RECOVERY_SCRIPT } from '@/lib/recovery/chunk-recovery';
import './globals.css';

export const metadata: Metadata = {
  title: 'Stock — Afro food inventory',
  description: 'Know what you have, what is expiring and what to reorder — in under 5 minutes a day.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icons/icon-192.png', apple: '/icons/icon-192.png' },
  appleWebApp: { capable: true, title: 'Stock', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#114d2e',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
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
