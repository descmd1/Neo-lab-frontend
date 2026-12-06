'use client';
import Link from 'next/link';
import type { Role } from '@/lib/api/contract';
import { API_MODE } from '@/lib/api';
import { demoSession, mockServer } from '@/lib/api/mock/server';
import { setNetworkSim } from '@/lib/api/mock/network';
import { setSession } from '@/lib/auth/session';
import { signOut, unsentCount } from '@/lib/auth/account';
import { db, kvSet } from '@/lib/db/local-db';
import { Button, Card, Chip, PageHeader } from '@/components/ui';
import { useCan, useNetworkSim, useRole, useSession } from '@/lib/hooks';
import { syncNow } from '@/lib/sync/engine';

export default function MorePage() {
  const role = useRole();
  const session = useSession();
  const canStaff = useCan('manageStaff');
  const sim = useNetworkSim();
  const doSignOut = async () => {
    const n = await unsentCount();
    const msg = n
      ? `${n} record(s) have not reached the server yet. They stay on this phone and are sent after you sign in again. Sign out?`
      : 'Sign out of this phone?';
    if (!confirm(msg)) return;
    await signOut();
  };
  const switchRole = async (r: Role) => {
    setSession(demoSession(r));
    await kvSet('cursor', null); // full re-pull: server strips cost fields per role
    void syncNow();
  };
  return (
    <div className="space-y-4 lg:max-w-3xl">
      <PageHeader title="More" />
      <Card className="p-0">
        <ul className="divide-y divide-line">
          <li><Link className="block px-4 py-3 font-medium" href="/sync/">Sync status</Link></li>
          <li><Link className="block px-4 py-3 font-medium" href="/products/">Products</Link></li>
          <li><Link className="block px-4 py-3 font-medium" href="/units/">Units &amp; prices</Link></li>
          {API_MODE === 'http' && canStaff && <li><Link className="block px-4 py-3 font-medium" href="/staff/">Staff &amp; invites</Link></li>}
        </ul>
      </Card>
      {API_MODE === 'http' && session && (
        <Card>
          <p className="text-sm text-ink-soft">Signed in as</p>
          <p className="font-bold">{session.user.name} <span className="font-normal text-ink-soft">· {session.user.role}</span></p>
          <p className="text-sm text-ink-soft">{session.user.email ?? session.user.phone} · {session.business.name}</p>
          <Button className="mt-4" variant="secondary" onClick={doSignOut} data-testid="sign-out">Sign out</Button>
        </Card>
      )}
      {API_MODE === 'mock' && (
        <Card>
          <h2 className="font-bold">Demo tools (mock backend only)</h2>
          <p className="mt-3 text-sm font-semibold">Sign in as</p>
          <div className="mt-2 flex gap-2">
            {(['owner', 'manager', 'attendant'] as Role[]).map((r) => <Chip key={r} active={role === r} onClick={() => switchRole(r)}>{r}</Chip>)}
          </div>
          <p className="mt-4 text-sm font-semibold">Network on this tab</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Chip active={!sim.offline} onClick={() => setNetworkSim({ offline: false })}>Online</Chip>
            <Chip active={sim.offline} onClick={() => setNetworkSim({ offline: true })}>Offline</Chip>
            <Chip active={sim.failRate > 0} onClick={() => setNetworkSim({ failRate: sim.failRate ? 0 : 0.5 })}>Flaky (50% fail)</Chip>
          </div>
          <p className="mt-3 text-xs text-ink-soft">Two-device demo: open a second tab with <code>?device=B</code>. Each tab has its own phone database and network switch; they share the mock server.</p>
          <Button className="mt-4" variant="secondary" onClick={async () => { await mockServer().reset(); await db().delete(); location.reload(); }}>Reset demo data</Button>
        </Card>
      )}
    </div>
  );
}
