'use client';
import Link from 'next/link';
import { useEffect, useState, type ComponentType } from 'react';
import { loadDevTools } from '@/lib/api';
import { Badge, Button, Card, cx, PageHeader } from '@/components/ui';
import { IconCheck, IconChevron } from '@/components/icons';
import { SignOutSheet } from '@/components/SharedPhone';
import { FEATURES } from '@/lib/features';
import { useAuthState, useCan, useSession } from '@/lib/hooks';
import type { AuthState } from '@/lib/auth/session';
import { roleLabel } from '@/lib/auth/roles';

const AUTH_TEXT: Record<AuthState, { badge: string; tone: 'ok' | 'warn' | 'danger' | 'neutral'; body: string }> = {
  active: { badge: 'Connected', tone: 'ok', body: 'Signed in with the server. Changes are sent when there is internet.' },
  unconfirmed: { badge: 'Working on this phone', tone: 'neutral', body: 'You are using data saved on this phone. The sign-in is checked with the server the next time there is internet.' },
  expired: { badge: 'Sign-in expired', tone: 'warn', body: 'Data on this phone is safe and you can keep working. Sign in again to send your changes.' },
  'signed-out': { badge: 'Signed out', tone: 'neutral', body: '' },
};

export default function MorePage() {
  const session = useSession();
  const auth = useAuthState();
  // Demo tools exist only in demo builds; loadDevTools() is always null in production.
  const [DemoTools, setDemoTools] = useState<ComponentType | null>(null);
  useEffect(() => {
    let alive = true;
    loadDevTools()?.then((m) => { if (alive) setDemoTools(() => m.DemoToolsPanel); });
    return () => { alive = false; };
  }, []);
  const a = AUTH_TEXT[auth];
  const canStaff = useCan('manageStaff');
  const canAudit = useCan('viewReports');
  const [signingOut, setSigningOut] = useState(false);

  const links: Array<{ href: string; label: string; testid?: string }> = [
    { href: '/alerts/', label: FEATURES.pushNotifications ? 'Alerts & notifications' : 'Alerts' },
    ...(FEATURES.activity ? [{ href: '/activity/', label: 'Activity', testid: 'more-activity' }] : []),
    ...(canAudit ? [{ href: '/audit/', label: 'Audit log', testid: 'more-audit' }] : []),
    { href: '/sync/', label: 'Sync status' },
    { href: '/products/', label: 'Products' },
    { href: '/units/', label: 'Units & prices' },
    ...(canStaff ? [{ href: '/staff/', label: 'Staff' }] : []),
  ];
  const contact = session?.user.email ?? session?.user.phone;

  return (
    <div className="space-y-5">
      <PageHeader title="More" />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start">
        {/* main column: the account */}
        <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-start-1">
          {session && (
            <div data-testid="account-card"><Card className="lg:p-6">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-600 font-semibold text-white" aria-hidden>
                    {session.user.name.trim().charAt(0).toUpperCase() || '?'}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{session.user.name}</p>
                    <p className="truncate text-sm text-ink-soft">{session.business.name} · {roleLabel(session.user.role)}</p>
                  </div>
                </div>
                <Badge tone={a.tone} className="shrink-0 whitespace-nowrap">{a.badge}</Badge>
              </div>
              <div className="mt-5 grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
                <ReadOnlyField label="Name" value={session.user.name} />
                <ReadOnlyField label="Role" value={roleLabel(session.user.role)} />
                <ReadOnlyField label="Business" value={session.business.name} />
                {contact && <ReadOnlyField label={session.user.email ? 'Email' : 'Phone'} value={contact} />}
              </div>
              {a.body && (
                <p className={cx('mt-5 flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm', a.tone === 'ok' ? 'bg-ok-100/70 text-ok-600' : a.tone === 'warn' ? 'bg-warn-100/70 text-warn-600' : 'bg-surface-sunk text-ink-soft')}>
                  {a.tone === 'ok' && <IconCheck width={16} height={16} className="mt-0.5 shrink-0" />}
                  {a.body}
                </p>
              )}
            </Card></div>
          )}
        </div>

        {/* side column: where to go, and signing out (after the account on phones, as before) */}
        <div className="min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <Card className="p-2">
            <ul>
              {links.map((l) => (
                <li key={l.href}>
                  <Link className="flex min-h-tap items-center justify-between gap-2 rounded-xl px-3 text-sm font-medium text-ink hover:bg-surface-sunk" href={l.href} data-testid={l.testid}>
                    {l.label}
                    <IconChevron width={16} height={16} className="text-ink-faint" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Button block variant="secondary" onClick={() => setSigningOut(true)} data-testid="signout-open">Sign out</Button>
        </div>

        {/* demo builds only: last on phones, under the account on desktop */}
        {DemoTools && <div className="min-w-0 lg:col-start-1 lg:row-start-2"><DemoTools /></div>}
      </div>
      <SignOutSheet open={signingOut} onClose={() => setSigningOut(false)} />
    </div>
  );
}

/** A value shown the way the reference shows form fields: label above, in a quiet box. */
function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-sm font-medium text-ink">{label}</p>
      <p className="flex min-h-tap items-center truncate rounded-xl border border-line bg-surface/60 px-3 text-ink">{value}</p>
    </div>
  );
}
