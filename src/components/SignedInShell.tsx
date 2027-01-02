'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ComponentType, type ReactNode, type SVGProps } from 'react';
import { ensureDataBelongsTo } from '@/lib/auth/account';
import type { Permission } from '@/lib/auth/session';
import { retryPushCleanup } from '@/lib/push/push';
import { useAuthState, useCan, useLive, useOnline, useOutboxCounts, useSession, useSyncStatus, useTick } from '@/lib/hooks';
import { unreadAlertCount } from '@/lib/alerts/alerts';
import { registerBackgroundSync, startSyncLoop } from '@/lib/sync/engine';
import { syncPillState } from '@/lib/sync/pill';
import { relativeTime } from '@/lib/domain/dates';
import {
  IconAlert, IconBell, IconBox, IconChart, IconCheck, IconCloudOff, IconCount, IconHome, IconLogout, IconMore, IconSell,
  IconSettings, IconShield, IconSync, IconTag, IconTrash, IconTruck, IconUsers,
} from './icons';
import { cx } from './ui';
import { SessionExpiredBanner } from './SessionExpired';
import { HeaderSearch } from './HeaderSearch';
import { PageSkeleton } from './PageSkeleton';
import { FirstPassword } from './FirstPassword';
import { roleLabel } from '@/lib/auth/roles';
import { ClockSkewWarning } from './ClockSkewWarning';
import { HeldChangesBanner, SignOutSheet } from './SharedPhone';
import { markAppReady } from '@/lib/recovery/app-ready';
import { APP_NAME, BrandMark } from './Brand';


type Icon = ComponentType<SVGProps<SVGSVGElement>>;
interface NavItem { href: string; label: string; icon: Icon; need?: Permission }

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
      { href: '/alerts/', label: 'Alerts', icon: IconBell },
      { href: '/products/', label: 'Products', icon: IconBox },
      { href: '/units/', label: 'Units & prices', icon: IconTag },
    ],
  },
  {
    title: 'Business',
    items: [
      { href: '/reports/', label: 'Reports', icon: IconChart, need: 'viewReports' },
      { href: '/staff/', label: 'Staff', icon: IconUsers, need: 'manageStaff' },
      { href: '/audit/', label: 'Audit log', icon: IconShield, need: 'viewReports' },
      { href: '/more/', label: 'Settings', icon: IconSettings },
    ],
  },
];

function isActive(path: string | null, href: string): boolean {
  if (!path) return false;
  if (href === '/') return path === '/';
  return path.startsWith(href.replace(/\/$/, ''));
}
/**
 * The signed-in app around every screen (Batch 6, FE-20.1): loaded only once someone is signed in, so the first visit
 * (signed out: welcome, sign-in) doesn't download the phone database, the sync engine or the app's navigation.
 * Makes sure the phone's cached data belongs to this person, shop and role before any screen shows or any sync runs.
 */
export default function SignedInShell({ children }: { children: ReactNode }) {
  const session = useSession()!;
  const path = usePathname();
  const who = `${session.user.id}:${session.business.id}:${session.user.role}`;
  /** "<user>:<business>:<role>" whose cached data is confirmed on this phone (FE-10.2). */
  const [dataFor, setDataFor] = useState<string | null>(null);

  // Before any sync runs, make sure the phone's cached shop data belongs to this person, shop and role.
  // (A role change after renewal, or a demo switch, wipes and re-pulls.)
  useEffect(() => {
    let cancelled = false;
    void ensureDataBelongsTo(session).then(() => { if (!cancelled) setDataFor(who); });
    return () => { cancelled = true; };
  }, [who]); // eslint-disable-line react-hooks/exhaustive-deps

  // D-073: someone with a temporary password must choose their own first (the server refuses the rest).
  const mustChoosePassword = session.user.mustChangePassword === true;

  // Sync starts only after start-up (which may discard a leftover demo session) and the ownership check.
  useEffect(() => {
    if (dataFor !== who || mustChoosePassword) return;
    void retryPushCleanup().catch(() => undefined); // server-side notification removals that failed earlier
    const stop = startSyncLoop();
    void registerBackgroundSync();
    return stop;
  }, [dataFor, who, mustChoosePassword]);

  // Load-failure recovery: the screen is rendering, so start-up is complete once its chunks have arrived.
  useEffect(() => { if (dataFor === who) markAppReady(); }, [dataFor, who]);

  if (dataFor !== who) return mustChoosePassword ? <BareSkeletonPage /> : <SkeletonFrame />; // preparing this person's data
  if (mustChoosePassword) return <FirstPassword />;

  return (
    <>
      <Sidebar />
      <div className="flex min-h-dvh flex-col lg:pl-72">
        <MobileTopBar />
        <DesktopTopBar />
        <SessionExpiredBanner />
        <ClockSkewWarning compact />
        <HeldChangesBanner />
        <main className="flex-1 px-4 pb-28 pt-4 lg:px-8 lg:pb-16 lg:pt-8 xl:px-10">
          {/* each screen eases in when you move to it */}
          <div key={path} className="mx-auto w-full max-w-2xl animate-enter lg:max-w-[1440px]">{children}</div>
        </main>
        <BottomNav />
      </div>
    </>
  );
}

/** The app's frame with placeholder header bars and a page skeleton (signed in, while preparing). */
export function SkeletonFrame() {
  return (
    <>
      <Sidebar />
      <div className="flex min-h-dvh flex-col lg:pl-72">
        <div className="sticky top-0 z-30 h-[60px] bg-brand-700 lg:hidden" aria-hidden />
        <div className="sticky top-0 z-30 hidden h-[72px] items-center gap-3 border-b border-line/70 bg-surface/80 px-8 lg:flex xl:px-10" aria-hidden>
          <div className="h-11 w-full max-w-md animate-pulse rounded-xl bg-white/80" />
          <div className="flex-1" />
          <div className="h-11 w-11 animate-pulse rounded-xl bg-white/80" />
          <div className="h-10 w-10 animate-pulse rounded-full bg-white/80" />
        </div>
        <main className="flex-1 px-4 pb-28 pt-4 lg:px-8 lg:pb-16 lg:pt-8 xl:px-10">
          <div className="mx-auto w-full max-w-2xl lg:max-w-[1440px]"><PageSkeleton /></div>
        </main>
      </div>
    </>
  );
}

/** A plain skeleton (before the first-password screen, which has no app frame). */
function BareSkeletonPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-8 lg:max-w-4xl">
      <PageSkeleton />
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
  const visible = (i: NavItem) => !i.need || can[i.need];

  return (
    <aside className="fixed inset-y-3 left-3 z-40 hidden w-64 flex-col overflow-hidden rounded-xl2 bg-brand-900 text-white shadow-lift lg:flex" aria-label="Main navigation">
      <div className="flex items-center gap-3 px-5 pb-6 pt-6">
        <BrandMark size={40} className="shadow-lift" />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-bold leading-tight">{session?.business.name}</p>
          <p className="text-xs text-brand-100/70">{APP_NAME}</p>
        </div>
      </div>

      <nav className="no-scrollbar flex-1 space-y-6 overflow-y-auto px-3 pb-6 [mask-image:linear-gradient(to_bottom,black_calc(100%-24px),transparent)] [@media(max-height:780px)]:space-y-3">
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
                          'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition [@media(max-height:780px)]:py-2',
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

/** Desktop account card. Sign-out uses the same sheet as More (unsent changes: keep or throw away, FE-04.5). */
function AccountCard() {
  const session = useSession();
  const [signingOut, setSigningOut] = useState(false);
  if (!session) return null;
  return (
    <div className="m-3 flex items-center gap-3 rounded-xl2 bg-white/5 p-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-500 text-sm font-bold">
        {session.user.name.trim().charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{session.user.name}</p>
        <p className="text-xs text-brand-100/60">{roleLabel(session.user.role)}</p>
      </div>
      <button onClick={() => setSigningOut(true)} className="grid h-9 w-9 place-items-center rounded-lg text-brand-100/70 hover:bg-white/10 hover:text-white" aria-label="Sign out" title="Sign out">
        <IconLogout width={18} height={18} />
      </button>
      <SignOutSheet open={signingOut} onClose={() => setSigningOut(false)} />
    </div>
  );
}

function DesktopTopBar() {
  const session = useSession();
  const can = {
    recordDelivery: useCan('recordDelivery'),
    viewReports: useCan('viewReports'),
    manageStaff: useCan('manageStaff'),
  } as Partial<Record<Permission, boolean>>;
  // the pages this person can open, for the search box (same rule as the sidebar)
  const pages = NAV.flatMap((g) => g.items).filter((i) => !i.need || can[i.need]).map(({ href, label }) => ({ href, label }));
  const name = session?.user.name ?? '';
  return (
    <header className="sticky top-0 z-30 hidden h-[72px] items-center gap-3 border-b border-line/70 bg-surface/80 px-8 backdrop-blur-md lg:flex xl:px-10">
      <HeaderSearch pages={pages} />
      <div className="flex-1" />
      <div className="grid h-11 w-11 place-items-center rounded-xl border border-line bg-white shadow-card">
        <AlertsBell light />
      </div>
      <Link href="/more/" className="flex items-center gap-3 rounded-xl py-1 pl-1 pr-2 hover:bg-white/70" data-testid="header-account" title="Settings">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent-500 text-sm font-bold text-white">
          {name.trim().charAt(0).toUpperCase() || '?'}
        </span>
        <span className="hidden min-w-0 leading-tight xl:block">
          <span className="block max-w-[160px] truncate text-sm font-semibold text-ink">{name}</span>
          <span className="block text-xs text-ink-soft">{roleLabel(session?.user.role)}</span>
        </span>
      </Link>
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
        <p className="truncate text-xs text-brand-100">{session?.user.name} · {roleLabel(session?.user.role)}</p>
      </div>
      <AlertsBell />
      <SyncPill />
    </header>
  );
}

/** FE-15.1: alerts bell with the unread count (worked out on the phone, so it works offline). */
function AlertsBell({ light = false }: { light?: boolean }) {
  const unread = useLive(() => unreadAlertCount()) ?? 0;
  return (
    <Link
      href="/alerts/"
      className={cx('relative grid min-h-[40px] min-w-[40px] place-items-center rounded-full', light ? 'text-ink-soft hover:bg-surface-sunk' : 'hover:bg-white/10')}
      aria-label={unread ? `Alerts: ${unread} new` : 'Alerts'}
      data-testid={light ? 'alerts-bell-desktop' : 'alerts-bell'}
    >
      <IconBell width={20} height={20} />
      {unread > 0 && <span className="absolute right-0.5 top-0.5 min-w-[18px] rounded-full bg-accent-400 px-1 text-center text-[11px] font-bold leading-[18px] text-ink" data-testid={light ? 'alerts-bell-count-desktop' : 'alerts-bell-count'}>{unread > 99 ? '99+' : unread}</span>}
    </Link>
  );
}

/** FE-17: always-visible sync state. Tap for details. `light` = on a light background (desktop). */
export function SyncPill({ light = false }: { light?: boolean }) {
  const online = useOnline();
  const status = useSyncStatus();
  const counts = useOutboxCounts();
  const auth = useAuthState();
  useTick(15_000);
  const { kind, text } = syncPillState({
    online, phase: status.phase, authExpired: auth === 'expired', counts,
    syncedText: status.lastSyncAt ? `Synced ${relativeTime(status.lastSyncAt)}` : 'Synced',
  });

  let tone = light ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-100' : 'bg-white/15 text-white';
  let icon = <IconCheck width={16} height={16} />;
  if (kind === 'expired') { tone = 'bg-accent-400 text-ink'; icon = <IconAlert width={16} height={16} />; }
  else if (kind === 'problems') { tone = 'bg-danger-600 text-white'; icon = <IconAlert width={16} height={16} />; }
  else if (kind === 'offline') { tone = light ? 'bg-surface-sunk text-ink-soft ring-1 ring-line' : 'bg-ink/40 text-white'; icon = <IconCloudOff width={16} height={16} />; }
  else if (kind === 'syncing') { icon = <IconSync width={16} height={16} className="animate-spin" />; }
  else if (kind === 'waiting') { tone = 'bg-accent-400 text-ink'; icon = <IconSync width={16} height={16} />; }

  return (
    <Link href="/sync/" className={cx('flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold', tone)} aria-label={`Sync status: ${text}`} data-testid={light ? 'sync-pill-desktop' : 'sync-pill'}>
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
