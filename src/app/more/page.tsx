'use client';
import Link from 'next/link';
import { useEffect, useState, type ComponentType } from 'react';
import { loadDevTools } from '@/lib/api';
import { Badge, Button, Card, PageHeader } from '@/components/ui';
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

  return (
    <div className="space-y-4 lg:max-w-3xl">
      <PageHeader title="More" />
      {session && (
        <div data-testid="account-card"><Card>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-semibold">{session.user.name}</p>
              <p className="truncate text-sm text-ink-soft">{session.business.name} · {roleLabel(session.user.role)}</p>
              {(session.user.email ?? session.user.phone) && <p className="truncate text-sm text-ink-soft">{session.user.email ?? session.user.phone}</p>}
            </div>
            <Badge tone={a.tone}>{a.badge}</Badge>
          </div>
          {a.body && <p className="mt-2 text-sm text-ink-soft">{a.body}</p>}
        </Card></div>
      )}
      <Card className="p-0">
        <ul className="divide-y divide-line">
          <li><Link className="block px-4 py-3 font-medium" href="/alerts/">{FEATURES.pushNotifications ? 'Alerts & notifications' : 'Alerts'}</Link></li>
          {FEATURES.activity && <li><Link className="block px-4 py-3 font-medium" href="/activity/" data-testid="more-activity">Activity</Link></li>}
          {canAudit && <li><Link className="block px-4 py-3 font-medium" href="/audit/" data-testid="more-audit">Audit log</Link></li>}
          <li><Link className="block px-4 py-3 font-medium" href="/sync/">Sync status</Link></li>
          <li><Link className="block px-4 py-3 font-medium" href="/products/">Products</Link></li>
          <li><Link className="block px-4 py-3 font-medium" href="/units/">Units &amp; prices</Link></li>
          {canStaff && <li><Link className="block px-4 py-3 font-medium" href="/staff/">Staff</Link></li>}
        </ul>
      </Card>
      <Button block variant="secondary" onClick={() => setSigningOut(true)} data-testid="signout-open">Sign out</Button>
      <SignOutSheet open={signingOut} onClose={() => setSigningOut(false)} />
      {DemoTools && <DemoTools />}
    </div>
  );
}
