import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { MockApiClient, MockServer, demoSession } from '@/lib/api/mock/server';
import { setApi } from '@/lib/api';
import { setSession } from '@/lib/auth/session';
import { LocalDb, setDb, db } from '@/lib/db/local-db';
import { pullChanges, pushOutbox, syncNow, backoffDelay, cancelScheduledSync } from '@/lib/sync/engine';
import { recordSale, recordStockIn, undoSale, submitCount } from '@/lib/sync/actions';
import { loadLocalView } from '@/lib/sync/local-stock';
import { setNetworkSim } from '@/lib/api/mock/network';
import type { Role, StockEvent } from '@/lib/api/contract';

let server: MockServer;
let dbn = 0;
let role: Role = 'owner';

function device(name: string) {
  const d = new LocalDb(`test-device-${name}-${++dbn}`);
  return d;
}

beforeEach(async () => {
  cancelScheduledSync(); // no stray debounced sync from a previous test
  server = new MockServer(`test-server-${++dbn}`);
  role = 'owner';
  setSession(demoSession('owner'));
  setApi(new MockApiClient({ getSession: () => demoSession(role), getRole: () => role }, server));
  setNetworkSim({ offline: false, latencyMs: 0, failRate: 0 });
});

async function switchToDevice(d: LocalDb) { setDb(d); }

describe('sync engine (FE-04 done-when: offline events reach server once, no duplicates)', () => {
  it('queues offline, syncs once online, and never duplicates on retry', async () => {
    const A = device('A');
    await switchToDevice(A);
    await pullChanges();
    const view = await loadLocalView();
    const garri = view.products.find((p) => p.name.startsWith('Garri'))!;
    const cup = garri.units.find((u) => u.name === 'cup')!;
    const before = view.levels.get(garri.id)!.qtyOnHandBase;

    setNetworkSim({ offline: true });
    await recordSale(garri, cup, 4);
    await recordSale(garri, cup, 2);
    await expect(pushOutbox()).rejects.toThrow('Offline');
    // shown locally straight away
    expect((await loadLocalView()).levels.get(garri.id)!.qtyOnHandBase).toBeCloseTo(before - 1.5);

    // Simulate a lost response: server got the events, phone did not hear back.
    const pending = (await db().outbox.toArray()).map((o) => o.event!) as StockEvent[];
    await server.pushEvents({ deviceId: 'A', events: pending }, 'owner', demoSession('owner').user.id); // the real sender (Batch 2: server checks it)

    setNetworkSim({ offline: false });
    await pushOutbox();
    await pullChanges();
    expect(await db().outbox.count()).toBe(0);
    const after = (await loadLocalView()).levels.get(garri.id)!.qtyOnHandBase;
    expect(after).toBeCloseTo(before - 1.5); // not -3
  });

  it('same batch sent twice creates no duplicates (BE-10)', async () => {
    await switchToDevice(device('A'));
    await pullChanges();
    const p = (await loadLocalView()).products[0];
    await recordSale(p, p.units.find((u) => u.sellPriceMinor != null)!, 1);
    const events = (await db().outbox.toArray()).map((o) => o.event!) as StockEvent[];
    const r1 = await server.pushEvents({ deviceId: 'A', events }, 'owner', demoSession('owner').user.id); // the real sender (Batch 2: server checks it)
    const r2 = await server.pushEvents({ deviceId: 'A', events }, 'owner', demoSession('owner').user.id); // the real sender (Batch 2: server checks it)
    expect(r1.accepted).toHaveLength(1);
    expect(r2.duplicates).toHaveLength(1);
    expect(r2.accepted).toHaveLength(0);
  });

  it('week-3 gate: two offline devices sell the same item, then merge cleanly with a flag', async () => {
    const A = device('A'), B = device('B');
    await switchToDevice(A); await pullChanges();
    await switchToDevice(B); await pullChanges();

    // Give the ugu leaves a known level: count to 5 bunches on device A, sync.
    await switchToDevice(A);
    const ugu = (await loadLocalView()).products.find((p) => p.name === 'Ugu leaves')!;
    const bunch = ugu.units[0];
    await submitCount({ id: 'cs1', scope: 'partial', status: 'counting', startedAt: new Date().toISOString(), userId: demoSession('owner').user.id, productIds: [ugu.id], label: '', lines: { [ugu.id]: { productId: ugu.id, unitId: bunch.id, qty: 5, countedBase: 5, countedAt: new Date(Date.now() - 60_000).toISOString(), expectedBase: 0 } } });
    await syncNow();
    await switchToDevice(B); await syncNow();
    expect((await loadLocalView()).levels.get(ugu.id)!.qtyOnHandBase).toBe(5);

    // Both go offline and each sells 4 of the 5.
    setNetworkSim({ offline: true });
    await switchToDevice(A); await recordSale(ugu, bunch, 4);
    await switchToDevice(B); await recordSale(ugu, bunch, 4);
    expect((await loadLocalView()).levels.get(ugu.id)!.qtyOnHandBase).toBe(1); // B's own view

    setNetworkSim({ offline: false });
    await switchToDevice(A); await pushOutbox(); await pullChanges();
    await switchToDevice(B); await pushOutbox(); await pullChanges();
    await switchToDevice(A); await pullChanges();

    for (const d of [A, B]) {
      await switchToDevice(d);
      const v = await loadLocalView();
      expect(v.levels.get(ugu.id)!.qtyOnHandBase).toBe(-3); // both sales kept, nothing overwritten
      const conflicts = await db().conflicts.where('status').equals('open').toArray();
      expect(conflicts.filter((c) => c.productId === ugu.id && c.kind === 'negative_stock')).toHaveLength(1);
    }
  });

  it('undo removes an unsynced sale, voids a synced one', async () => {
    await switchToDevice(device('A'));
    await pullChanges();
    const p = (await loadLocalView()).products.find((x) => x.name === 'Yam (tuber)')!;
    const before = (await loadLocalView()).levels.get(p.id)!.qtyOnHandBase;
    const s1 = await recordSale(p, p.units[0], 1);
    expect(await undoSale(s1.id, p.id)).toBe('removed');
    const s2 = await recordSale(p, p.units[0], 1);
    await syncNow();
    expect(await undoSale(s2.id, p.id)).toBe('voided');
    await syncNow();
    expect((await loadLocalView()).levels.get(p.id)!.qtyOnHandBase).toBe(before);
  });

  it('attendants never receive cost fields (BE-05 mirror)', async () => {
    role = 'attendant';
    await switchToDevice(device('att'));
    await pullChanges();
    const batches = await db().batches.toArray();
    const stock = await db().stock.toArray();
    expect(batches.length).toBeGreaterThan(0);
    expect(batches.every((b) => b.costPerBaseMinor === undefined)).toBe(true);
    expect(stock.every((s) => s.valueMinor === undefined && s.lastCostPerBaseMinor === undefined)).toBe(true);
  });

  it('stock-in creates a batch with cost and expiry', async () => {
    await switchToDevice(device('A'));
    await pullChanges();
    const p = (await loadLocalView()).products.find((x) => x.name === 'Plantain')!;
    const bunch = p.units.find((u) => u.name === 'bunch')!;
    const e = await recordStockIn({ product: p, unit: bunch, qty: 2, costPerUnitMinor: 450000, expiryDate: '2030-01-01' });
    await syncNow();
    const b = await db().batches.get((e.payload as { batchId: string }).batchId);
    expect(b?.qtyReceivedBase).toBe(40);
    expect(b?.expiryDate).toBe('2030-01-01');
    expect(b?.costPerBaseMinor).toBe(22500);
  });

  it('backoff grows and caps', () => {
    const r = () => 0.5;
    expect(backoffDelay(1, r)).toBe(2000);
    expect(backoffDelay(3, r)).toBe(8000);
    expect(backoffDelay(30, r)).toBe(300000);
  });
});
