'use client';
/**
 * DEMO / DEVELOPMENT TOOLS. MOCK MODE ONLY (FE-03.1 / DEF-021).
 *
 * Loaded only through `initApi()` / `loadDevTools()` in src/lib/api/index.ts, which use a build-time
 * condition, so none of this (nor the mock server or demo data) can enter a production build.
 * Screens must not import this file directly (enforced by ESLint no-restricted-imports).
 */
import { useSyncExternalStore } from 'react';
import type { Role } from '../contract';
import type { ClientContext } from '../client';
import { setConnectivitySource } from '../connectivity';
import { getSession, markSessionExpired, setSession } from '../../auth/session';
import { db, kvSet } from '../../db/local-db';
import { syncNow } from '../../sync/engine';
import { Button, Card, Chip } from '../../../components/ui';
import { useRole } from '../../hooks';
import { MockApiClient, demoSession, mockServer } from './server';
import { getNetworkSim, onNetworkSimChange, setNetworkSim, type NetworkSim } from './network';

let connectivityRegistered = false;

/** Mock client + make the demo "Offline" switch count as offline for the whole UI. */
export function createMockClient(ctx: ClientContext): MockApiClient {
  if (!connectivityRegistered) {
    setConnectivitySource({ isForcedOffline: () => getNetworkSim().offline, subscribe: onNetworkSimChange });
    connectivityRegistered = true;
  }
  return new MockApiClient(ctx);
}

/**
 * Demo convenience: sign in as the demo owner if nobody is signed in.
 * Kept until the real sign-in screens land (FE-05.2–05.4, Batch 2), which remove it.
 */
export function ensureDemoSession(): void {
  if (!getSession()) setSession(demoSession('owner'));
}

const defaultSim: NetworkSim = { offline: false, latencyMs: 0, failRate: 0 };
function useNetworkSim(): NetworkSim {
  return useSyncExternalStore(onNetworkSimChange, getNetworkSim, () => defaultSim);
}

/** The "Demo tools" card on the More screen. */
export function DemoToolsPanel() {
  const role = useRole();
  const sim = useNetworkSim();
  const switchRole = async (r: Role) => {
    setSession(demoSession(r));
    await kvSet('cursor', null); // full re-pull: server strips cost fields per role
    void syncNow();
  };
  return (
    <Card>
      <h2 className="font-bold">Demo tools (mock backend only)</h2>
      <p className="mt-1 text-xs text-ink-soft">Demo mode: not connected to a real server. Nothing here is saved anywhere but this browser.</p>
      <p className="mt-3 text-sm font-semibold">Sign in as</p>
      <div className="mt-2 flex gap-2">
        {(['owner', 'manager', 'attendant'] as Role[]).map((r) => <Chip key={r} active={role === r} onClick={() => switchRole(r)}>{r}</Chip>)}
      </div>
      <p className="mt-4 text-sm font-semibold">Network on this tab</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Chip active={!sim.offline} onClick={() => setNetworkSim({ offline: false })}>Online</Chip>
        <Chip active={sim.offline} onClick={() => setNetworkSim({ offline: true })}>Offline</Chip>
        <Chip active={sim.failRate > 0} onClick={() => setNetworkSim({ failRate: sim.failRate ? 0 : 0.5 })}>Flaky (50% fail)</Chip>
        <Chip active={(sim.latencyMs ?? 0) >= 3000} onClick={() => setNetworkSim({ latencyMs: (sim.latencyMs ?? 0) >= 3000 ? 250 : 3000 })} data-testid="demo-slow-network">Slow (3 s)</Chip>
        <Chip active={!!sim.serverClockOffsetMs} onClick={() => { setNetworkSim({ serverClockOffsetMs: sim.serverClockOffsetMs ? 0 : -2 * 3600_000 }); void syncNow(); }} data-testid="demo-clock-skew">Phone clock 2 h fast</Chip>
      </div>
      <p className="mt-3 text-xs text-ink-soft">Two-device demo: open a second tab with <code>?device=B</code>. Each tab has its own phone database and network switch; they share the mock server.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => markSessionExpired()} data-testid="demo-expire-session">Make sign-in expire</Button>
        <Button variant="secondary" onClick={async () => { await mockServer().reset(); await db().delete(); location.reload(); }}>Reset demo data</Button>
      </div>
    </Card>
  );
}
