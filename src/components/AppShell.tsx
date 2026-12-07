'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ComponentType, type ReactNode, type SVGProps } from 'react';
import { API_MISCONFIGURED, API_MODE } from '@/lib/api';
import { demoSession } from '@/lib/api/mock/server';
import { setSession, type Permission } from '@/lib/auth/session';
import { clearLocalData, signOut, unsentCount } from '@/lib/auth/account';
import { useCan, useOnline, useOutboxCounts, useSession, useSyncStatus, useTick } from '@/lib/hooks';
import { registerBackgroundSync, startSyncLoop } from '@/lib/sync/engine';
import { relativeTime } from '@/lib/domain/dates';
import {
  IconAlert, IconBox, IconChart, IconCheck, IconCloudOff, IconCount, IconHome, IconLogout, IconMore, IconSell,
  IconSettings, IconSync, IconTag, IconTrash, IconTruck, IconUsers,
} from './icons';
import { cx, ToastProvider } from './ui';
import { AuthScreen } from './AuthScreen';

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
interface NavItem { href: string; label: string; icon: Icon; need?: Permission; httpOnly?: boolean }

/** Desktop sidebar navigation, grouped. Items the role cannot use are hidden (the server enforces too). */
const NAV: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Daily',
    items: [
      { href: '/', label: 'Home', icon: IconHome },
      { href: '/sale/', label: 'Sell', icon: IconSell },
      { href: '/delivery/', label: 'Record delivery', icon: IconTruck, need: 'recordDelivery' },
      { href: '/spoilage/', label: 'Throw away', icon: IconTrash },
      { href: '/count/', label: 'Count stock', icon: IconCount },
    ],
  },
  {
    title: 'Stock',
    items: [
      { href: '/attention/', label: 'Needs attention', icon: IconAlert },
      { href: '/products/', label: 'Products', icon: IconBox },
      { href: '/units/', label: 'Units & prices', icon: IconTag },
    ],
  },
  {
    title: 'Business',
    items: [
      { href: '/reports/', label: 'Reports', icon: IconChart, need: 'viewReports' },
      { href: '/staff/', label: 'Staff & invites', icon: IconUsers, need: 'manageStaff', httpOnly: true },
      { href: '/sync/', label: 'Sync status', icon: IconSync },
      { href: '/more/', label: 'Settings', icon: IconSettings },
    ],
  },
];

function isActive(path: string | null, href: string): boolean {
  if (!path) return false;
  if (href === '/') return path === '/';
  return path.startsWith(href.replace(/\/$/, ''));
}

export function AppShell({ children }: { children: ReactNode }) {
  const session = useSession();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void (async () => {
      if (API_MODE === 'mock') {
        // demo mode: sign in as the demo owner so the app is usable without a backend
        if (!session) setSession(demoSession('owner'));
      } else if (session?.accessToken.startsWith('mock.')) {
        // real backend: a demo-shop session left from the demo version is never shown
        setSession(null);
        await clearLocalData();
      }
      setReady(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // wait for start-up (which may discard a leftover demo session) before syncing
    if (!ready || !session) return;
    const stop = startSyncLoop();
    void registerBackgroundSync();
    return stop;
  }, [session, ready]);

  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('SW registration failed', e));
    }
  }, []);

  if (API_MISCONFIGURED) return <NotConfigured />;
  if (!ready) return null;
  if (!session) return <AuthScreen />;

  return (
    <ToastProvider>
      <Sidebar />
      <div className="flex min-h-dvh flex-col lg:pl-64">
        <MobileTopBar />
        <DesktopTopBar />
        <main className="flex-1 px-4 pb-28 pt-4 lg:px-8 lg:pb-16 lg:pt-8 xl:px-10">
          <div className="mx-auto w-full max-w-2xl lg:max-w-[1440px]">{children}</div>
        </main>
        <BottomNav />
      </div>
    </ToastProvider>
  );
}

/** Shown instead of the app when a production build was made without NEXT_PUBLIC_API_URL. */
function NotConfigured() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-bold">This app is not connected to its server yet</h1>
      <p className="text-ink-soft">
        It was built without a server address. Set <code className="rounded bg-surface-sunk px-1">NEXT_PUBLIC_API_URL</code> to the
        backend address in the hosting settings and deploy again.
      </p>
    </main>
  );
}

// ---------------------------------------------------------------------------------------------
// desktop
// ---------------------------------------------------------------------------------------------

function Sidebar() {
  const path = usePathname();
  const session = useSession();
  const can = {
    recordDelivery: useCan('recordDelivery'),
    viewReports: useCan('viewReports'),
    manageStaff: useCan('manageStaff'),
  } as Partial<Record<Permission, boolean>>;
  const visible = (i: NavItem) => (!i.need || can[i.need]) && (!i.httpOnly || API_MODE === 'http');

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-brand-900 text-white lg:flex" aria-label="Main navigation">
      <div className="flex items-center gap-3 px-5 pb-6 pt-6">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent-400 text-lg font-black text-brand-900 shadow-lift">S</span>
        <div className="min-w-0">
          <p className="truncate text-[15px] font-bold leading-tight">{session?.business.name}</p>
          <p className="text-xs text-brand-100/70">Stock · inventory</p>
        </div>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-6">
        {NAV.map((group) => {
          const items = group.items.filter(visible);
          if (!items.length) return null;
          return (
            <div key={group.title}>
              <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-100/50">{group.title}</p>
              <ul className="space-y-0.5">
                {items.map(({ href, label, icon: Icon }) => {
                  const active = isActive(path, href);
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        aria-current={active ? 'page' : undefined}
                        className={cx(
                          'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
                          active ? 'bg-white/10 text-white' : 'text-brand-100/80 hover:bg-white/5 hover:text-white',
                        )}
                      >
                        {active && <span className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-accent-400" aria-hidden />}
                        <Icon width={19} height={19} className={active ? 'text-accent-400' : 'text-brand-100/60 group-hover:text-white'} />
                        {label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <AccountCard />
    </aside>
  );
}

function AccountCard() {
  const session = useSession();
  if (!session) return null;
  const doSignOut = async () => {
    const n = await unsentCount();
    const msg = n
      ? `${n} record(s) have not reached the server yet. They stay on this device and are sent after you sign in again. Sign out?`
      : 'Sign out of this device?';
    if (confirm(msg)) await signOut();
  };
  return (
    <div className="m-3 flex items-center gap-3 rounded-xl2 bg-white/5 p-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-500 text-sm font-bold">
        {session.user.name.trim().charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{session.user.name}</p>
        <p className="text-xs capitalize text-brand-100/60">{session.user.role}</p>
      </div>
      {API_MODE === 'http' && (
        <button onClick={doSignOut} className="grid h-9 w-9 place-items-center rounded-lg text-brand-100/70 hover:bg-white/10 hover:text-white" aria-label="Sign out" title="Sign out">
          <IconLogout width={18} height={18} />
        </button>
      )}
    </div>
  );
}

function DesktopTopBar() {
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <header className="sticky top-0 z-30 hidden h-[60px] items-center gap-4 border-b border-line bg-surface/80 px-8 backdrop-blur-md lg:flex xl:px-10">
      <p className="flex-1 text-sm font-medium text-ink-soft">{today}</p>
      <SyncPill light />
    </header>
  );
}

// ---------------------------------------------------------------------------------------------
// mobile
// ---------------------------------------------------------------------------------------------

function MobileTopBar() {
  const session = useSession();
  return (
    <header className="sticky top-0 z-30 flex items-center gap-3 bg-brand-700 px-4 py-2.5 text-white lg:hidden">
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-bold leading-tight">{session?.business.name}</p>
        <p className="truncate text-xs text-brand-100">{session?.user.name} · {session?.user.role}</p>
      </div>
      <SyncPill />
    </header>
  );
}

/** FE-17: always-visible sync state. Tap for details. `light` = on a light background (desktop). */
export function SyncPill({ light = false }: { light?: boolean }) {
  const online = useOnline();
  const status = useSyncStatus();
  const counts = useOutboxCounts();
  useTick(15_000);
  const waiting = counts.pending + counts.acked;
  const problems = counts.rejected + counts.conflicts;

  let tone = light ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-100' : 'bg-white/15 text-white';
  let icon = <IconCheck width={16} height={16} />;
  let text = status.lastSyncAt ? `Synced ${relativeTime(status.lastSyncAt)}` : 'Synced';
  if (problems) { tone = 'bg-danger-600 text-white'; icon = <IconAlert width={16} height={16} />; text = `${problems} to check`; }
  else if (!online || status.phase === 'offline') { tone = light ? 'bg-surface-sunk text-ink-soft ring-1 ring-line' : 'bg-ink/40 text-white'; icon = <IconCloudOff width={16} height={16} />; text = waiting ? `Offline · ${waiting} saved on device` : 'Offline'; }
  else if (status.phase === 'syncing') { icon = <IconSync width={16} height={16} className="animate-spin" />; text = waiting ? `Sending ${waiting}…` : 'Syncing…'; }
  else if (waiting) { tone = 'bg-accent-400 text-ink'; icon = <IconSync width={16} height={16} />; text = `${waiting} waiting`; }

  return (
    <Link href="/sync/" className={cx('flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold', tone)} aria-label={`Sync status: ${text}`} data-testid="sync-pill">
      {icon}<span className="max-w-[180px] truncate">{text}</span>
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
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
      <ul className="mx-auto flex max-w-2xl">
        {items.map(({ href, label, icon: Icon }) => {
          const active = isActive(path, href);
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
