'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { initApi } from '@/lib/api';
import { ensureDataBelongsTo } from '@/lib/auth/account';
import { useAuthState, useCan, useOnline, useOutboxCounts, useSession, useSyncStatus, useTick } from '@/lib/hooks';
import { registerBackgroundSync, startSyncLoop } from '@/lib/sync/engine';
import { relativeTime } from '@/lib/domain/dates';
import { IconChart, IconCloudOff, IconCount, IconHome, IconMore, IconSell, IconSync, IconAlert, IconCheck } from './icons';
import { cx, ToastProvider } from './ui';
import { SessionExpiredBanner } from './SessionExpired';
import { ClockSkewWarning } from './ClockSkewWarning';
import { HeldChangesBanner } from './SharedPhone';

/** Screens anyone can open while signed out (FE-05.4). Every other route needs a session. */
export const PUBLIC_PATHS = ['/welcome/', '/signup/', '/login/', '/join/'];
const isPublic = (path: string | null) => !!path && PUBLIC_PATHS.some((p) => path === p || path === p.slice(0, -1));

export function AppShell({ children }: { children: ReactNode }) {
  const session = useSession();
  const path = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  /** "<user>:<business>:<role>" whose cached data is confirmed on this phone (FE-10.2). */
  const [dataFor, setDataFor] = useState<string | null>(null);
  const who = session ? `${session.user.id}:${session.business.id}:${session.user.role}` : null;

  useEffect(() => {
    let cancelled = false;
    void initApi().then(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; };
  }, []);

  // Route guard: signed out → welcome; signed in → never stay on the public screens.
  useEffect(() => {
    if (!ready) return;
    if (!session && !isPublic(path)) router.replace('/welcome/');
    else if (session && isPublic(path)) router.replace('/');
  }, [ready, session, path, router]);

  // Before any sync runs, make sure the phone's cached shop data belongs to this person, shop and role.
  // (A role change after renewal, or a demo switch, wipes and re-pulls.)
  useEffect(() => {
    if (!session || !who) { setDataFor(null); return; }
    let cancelled = false;
    void ensureDataBelongsTo(session).then(() => { if (!cancelled) setDataFor(who); });
    return () => { cancelled = true; };
  }, [who]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!session || dataFor !== who) return;
    const stop = startSyncLoop();
    void registerBackgroundSync();
    return stop;
  }, [dataFor, who]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('SW registration failed', e));
    }
  }, []);

  if (!ready) return null;
  if (!session) {
    if (!isPublic(path)) return null; // redirecting to /welcome/
    return (
      <ToastProvider>
        <main className="mx-auto min-h-dvh max-w-md px-5 py-8">{children}</main>
      </ToastProvider>
    );
  }
  if (isPublic(path) || dataFor !== who) return null; // redirecting home / preparing this person's data

  return (
    <ToastProvider>
      <div className="mx-auto flex min-h-dvh max-w-2xl flex-col">
        <TopBar />
        <SessionExpiredBanner />
        <ClockSkewWarning compact />
        <HeldChangesBanner />
        <main className="flex-1 px-4 pb-28 pt-4">{children}</main>
        <BottomNav />
      </div>
    </ToastProvider>
  );
}

function TopBar() {
  const session = useSession();
  return (
    <header className="sticky top-0 z-30 flex items-center gap-3 bg-brand-700 px-4 py-2.5 text-white">
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-bold leading-tight">{session?.business.name}</p>
        <p className="truncate text-xs text-brand-100">{session?.user.name} · {session?.user.role}</p>
      </div>
      <SyncPill />
    </header>
  );
}

/** FE-17: always-visible sync state. Tap for details. */
export function SyncPill() {
  const online = useOnline();
  const status = useSyncStatus();
  const counts = useOutboxCounts();
  const auth = useAuthState();
  useTick(15_000);
  const waiting = counts.waiting;
  const problems = counts.rejected + counts.conflicts;

  let tone = 'bg-white/15 text-white';
  let icon = <IconCheck width={16} height={16} />;
  let text = status.lastSyncAt ? `Synced ${relativeTime(status.lastSyncAt)}` : 'Synced';
  if (auth === 'expired' || status.phase === 'expired') { tone = 'bg-accent-400 text-ink'; icon = <IconAlert width={16} height={16} />; text = waiting ? `Sign in to send ${waiting}` : 'Sign in again'; }
  else if (problems) { tone = 'bg-danger-600 text-white'; icon = <IconAlert width={16} height={16} />; text = `${problems} to check`; }
  else if (!online || status.phase === 'offline') { tone = 'bg-ink/40 text-white'; icon = <IconCloudOff width={16} height={16} />; text = waiting ? `Offline · ${waiting} saved on phone` : 'Offline'; }
  else if (status.phase === 'syncing') { icon = <IconSync width={16} height={16} className="animate-spin" />; text = waiting ? `Sending ${waiting}…` : 'Syncing…'; }
  else if (waiting) { tone = 'bg-accent-400 text-ink'; icon = <IconSync width={16} height={16} />; text = `${waiting} waiting`; }

  return (
    <Link href="/sync/" className={cx('flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold', tone)} aria-label={`Sync status: ${text}`} data-testid="sync-pill">
      {icon}<span className="max-w-[150px] truncate">{text}</span>
    </Link>
  );
}

function BottomNav() {
  const path = usePathname();
  const canReports = useCan('viewReports');
  const items = [
    { href: '/', label: 'Home', icon: IconHome },
    { href: '/sale/', label: 'Sell', icon: IconSell },
    { href: '/count/', label: 'Count', icon: IconCount },
    ...(canReports ? [{ href: '/reports/', label: 'Reports', icon: IconChart }] : []),
    { href: '/more/', label: 'More', icon: IconMore },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white pb-[env(safe-area-inset-bottom)]">
      <ul className="mx-auto flex max-w-2xl">
        {items.map(({ href, label, icon: Icon }) => {
          const active = href === '/' ? path === '/' : path?.startsWith(href.replace(/\/$/, ''));
          return (
            <li key={href} className="flex-1">
              <Link href={href} className={cx('flex min-h-[60px] flex-col items-center justify-center gap-0.5 text-xs font-semibold', active ? 'text-brand-600' : 'text-ink-faint')} aria-current={active ? 'page' : undefined}>
                <Icon width={22} height={22} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
