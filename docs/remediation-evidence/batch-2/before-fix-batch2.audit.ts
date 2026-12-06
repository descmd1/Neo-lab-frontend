import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { MockApiClient, MockServer, demoSession } from '@/lib/api/mock/server';
import { setApi } from '@/lib/api';
import { getSession, setSession } from '@/lib/auth/session';
import { LocalDb, setDb, db } from '@/lib/db/local-db';
import { setNetworkSim } from '@/lib/api/mock/network';
import { cancelScheduledSync, pullChanges, pushOutbox } from '@/lib/sync/engine';
import { recordSale } from '@/lib/sync/actions';
import { loadLocalView } from '@/lib/sync/local-stock';

// BEFORE Batch 2 (code at 34d874a): the closest equivalent of the Batch 2 tests using only the APIs that existed.
it('BEFORE-FIX AUD-SHARE-01: an attendant\'s queued sale is sent while the OWNER is signed in', async () => {
  cancelScheduledSync();
  const server = new MockServer(`before-b2-${Date.now()}`);
  setApi(new MockApiClient({ getSession: () => getSession(), getRole: () => getSession()!.user.role }, server));
  setDb(new LocalDb(`before-b2-dev-${Date.now()}`));
  setNetworkSim({ offline: false, latencyMs: 0, failRate: 0 });
  setSession(demoSession('attendant'));
  await pullChanges();
  const g = (await loadLocalView()).products.find((p) => p.name.startsWith('Garri'))!;
  setNetworkSim({ offline: true });
  const sale = await recordSale(g, g.units.find((u) => u.name === 'cup')!, 2);
  setNetworkSim({ offline: false });
  setSession(demoSession('owner')); // someone else signs in on the shared phone
  const sentUnder: string[] = [];
  const api = (await import('@/lib/api')).api();
  const orig = api.pushEvents.bind(api);
  vi.spyOn(api, 'pushEvents').mockImplementation(async (req) => { if (req.events.some((e) => e.id === sale.id)) sentUnder.push(getSession()!.user.name); return orig(req); });
  await pushOutbox();
  console.log(`BEFORE-FIX AUD-SHARE-01: Amaka's sale sent while signed in as: ${JSON.stringify(sentUnder)}; outbox status: ${(await db().outbox.toArray())[0]?.status}`);
  expect(sentUnder).toEqual([]); // EXPECTED after Batch 2: never sent under someone else
});

it('BEFORE-FIX AUD-ROLE-02: the mock trusts the role the phone claims', async () => {
  const server = new MockServer(`before-b2r-${Date.now()}`);
  const att = demoSession('attendant');
  const client = new MockApiClient({ getSession: () => ({ ...att, user: { ...att.user, role: 'owner' } }), getRole: () => 'owner' }, server);
  let outcome = 'allowed';
  try { await client.getReportSummary({ from: '2026-12-01', to: '2026-12-06' }); } catch (e) { outcome = `refused ${(e as { status?: number }).status}`; }
  console.log(`BEFORE-FIX AUD-ROLE-02: attendant account claiming owner → reports ${outcome}`);
  expect(outcome).toBe('refused 403');
});
