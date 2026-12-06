import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { MockApiClient, MockServer, demoSession } from '@/lib/api/mock/server';
import { setApi } from '@/lib/api';
import { setSession } from '@/lib/auth/session';
import { LocalDb, setDb, db } from '@/lib/db/local-db';
import { setNetworkSim } from '@/lib/api/mock/network';
import { pullChanges, pushOutbox, cancelScheduledSync } from '@/lib/sync/engine';
import { recordAdjustment, recordSpoilage } from '@/lib/sync/actions';
import { loadLocalView } from '@/lib/sync/local-stock';
import { checkWriteOff, type WriteOffInput } from '@/lib/domain/writeoff';
import type { Role } from '@/lib/api/contract';

const cup = { name: 'cup', factor: 0.25 };
const input = (over: Partial<WriteOffInput> = {}): WriteOffInput => ({ mode: 'spoilage', unit: cup, qty: '4', reason: 'spoiled', note: '', direction: 'remove', onHandBase: 10, ...over });

describe('write-off checks (FE-12)', () => {
  it('spoilage always takes away, in base units', () => {
    expect(checkWriteOff(input())).toEqual({ ok: true, qty: 4, qtyBase: 1, deltaBase: -1, warning: undefined });
  });

  it('adjustments add or take away', () => {
    const add = checkWriteOff(input({ mode: 'adjustment', reason: 'found', direction: 'add', qty: '2' }));
    expect(add.ok && add.deltaBase).toBe(0.5);
    const rem = checkWriteOff(input({ mode: 'adjustment', reason: 'correction', direction: 'remove', qty: '½' }));
    expect(rem.ok && rem.deltaBase).toBe(-0.125);
  });

  it('needs a quantity, a reason that fits the mode, and a note for "other"', () => {
    const r = checkWriteOff(input({ qty: '0', reason: undefined }));
    expect(!r.ok && Object.keys(r.errors).sort()).toEqual(['qty', 'reason']);
    expect(checkWriteOff(input({ reason: 'found' })).ok).toBe(false); // adjustment reason in spoilage mode
    const other = checkWriteOff(input({ reason: 'other' }));
    expect(!other.ok && other.errors.note).toBeDefined();
    expect(checkWriteOff(input({ reason: 'other', note: 'Fell off the shelf' })).ok).toBe(true);
  });

  it('warns, but allows, taking away more than is on hand', () => {
    const r = checkWriteOff(input({ qty: '50', onHandBase: 10 }));
    expect(r.ok && r.warning).toMatch(/more than/);
    const add = checkWriteOff(input({ mode: 'adjustment', reason: 'found', direction: 'add', qty: '500', onHandBase: 0 }));
    expect(add.ok && add.warning).toBeUndefined();
  });
});

describe('write-offs sync (FE-12)', () => {
  let role: Role = 'owner';
  let n = 0;
  beforeEach(async () => {
    cancelScheduledSync(); // no stray debounced sync from a previous test
    const server = new MockServer(`wo-server-${++n}`);
    role = 'owner';
    setSession(demoSession('owner'));
    setApi(new MockApiClient({ getSession: () => demoSession(role), getRole: () => role }, server));
    setNetworkSim({ offline: false, latencyMs: 0, failRate: 0 });
    setDb(new LocalDb(`wo-device-${n}`));
    await pullChanges();
  });

  it('spoilage and adjustment change local stock straight away and sync', async () => {
    const view = await loadLocalView();
    const garri = view.products.find((p) => p.name.startsWith('Garri'))!;
    const kg = garri.units.find((u) => u.isBase)!;
    const before = view.levels.get(garri.id)!.qtyOnHandBase;
    await recordSpoilage(garri, kg, 2, 'pests');
    await recordAdjustment(garri.id, 0.5, 'found');
    expect((await loadLocalView()).levels.get(garri.id)!.qtyOnHandBase).toBeCloseTo(before - 1.5);
    await pushOutbox();
    await pullChanges();
    expect(await db().outbox.count()).toBe(0);
    expect((await loadLocalView()).levels.get(garri.id)!.qtyOnHandBase).toBeCloseTo(before - 1.5);
  });

  it('server accepts spoilage from an attendant but rejects their adjustments', async () => {
    role = 'attendant';
    setSession(demoSession('attendant')); // the attendant is the one signed in on the phone (Batch 2: server checks event authorship)
    const garri = (await loadLocalView()).products.find((p) => p.name.startsWith('Garri'))!;
    await recordSpoilage(garri, garri.units.find((u) => u.isBase)!, 1, 'spoiled');
    await recordAdjustment(garri.id, 1, 'found');
    await pushOutbox();
    const byType = Object.fromEntries((await db().outbox.toArray()).map((o) => [o.event!.type, o.status]));
    expect(byType).toEqual({ spoilage: 'acked', adjustment: 'rejected' });
  });
});
