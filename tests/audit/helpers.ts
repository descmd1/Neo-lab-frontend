import 'fake-indexeddb/auto';
import { beforeEach } from 'vitest';
import { MockApiClient, MockServer, demoSession } from '@/lib/api/mock/server';
import { setApi } from '@/lib/api';
import type { Role, StockEvent } from '@/lib/api/contract';
import { setSession } from '@/lib/auth/session';
import { LocalDb, setDb } from '@/lib/db/local-db';
import { setNetworkSim } from '@/lib/api/mock/network';
import { cancelScheduledSync, pullChanges } from '@/lib/sync/engine';
import { loadLocalView } from '@/lib/sync/local-stock';

/**
 * Shared set-up for the audit regression tests (moved from docs/audit-evidence/failure-scenarios.audit.ts
 * in Batch 1). Every run uses the in-browser MOCK backend: these prove frontend behaviour, not server behaviour.
 */
export const ctx: { server: MockServer; role: Role; mock: MockApiClient } = {} as never;
let n = 0;
export const uniq = (p: string) => `${p}-${Date.now()}-${++n}`;

export function client(r: () => Role = () => ctx.role): MockApiClient {
  return new MockApiClient({ getSession: () => demoSession(r()), getRole: r }, ctx.server);
}

export function registerAuditSetup(): void {
  beforeEach(async () => {
    cancelScheduledSync();
    ctx.server = new MockServer(uniq('audit-server'));
    ctx.role = 'owner';
    setSession(demoSession('owner'));
    ctx.mock = client();
    setApi(ctx.mock);
    setNetworkSim({ offline: false, latencyMs: 0, failRate: 0, serverClockOffsetMs: 0 });
  });
}

export async function serverQty(productId: string, r: Role = 'owner'): Promise<number> {
  const pull = await ctx.server.pull(null, r);
  return pull.stock.find((s) => s.productId === productId)!.qtyOnHandBase;
}

/** Every event the mock server has stored (test-only peek into its log). */
export async function serverEvents(): Promise<StockEvent[]> {
  const db = (ctx.server as unknown as { db: { events: { toArray(): Promise<StockEvent[]> } } }).db;
  return db.events.toArray();
}

export async function freshDevice(name = uniq('audit-dev')): Promise<{ d: LocalDb; name: string }> {
  const d = new LocalDb(name);
  setDb(d);
  await pullChanges();
  return { d, name };
}

export async function garriAndCup() {
  const v = await loadLocalView();
  const garri = v.products.find((p) => p.name.startsWith('Garri'))!;
  return { garri, cup: garri.units.find((u) => u.name === 'cup')!, kg: garri.units.find((u) => u.isBase)!, view: v };
}
