import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it, vi } from 'vitest';
import { demoSession } from '@/lib/api/mock/server';
import { setApi } from '@/lib/api';
import type { StockEvent } from '@/lib/api/contract';
import { setSession } from '@/lib/auth/session';
import { LocalDb, setDb, db, type CountSession } from '@/lib/db/local-db';
import { setNetworkSim } from '@/lib/api/mock/network';
import { pullChanges, pushOutbox, recoverStaleSending, STALE_SENDING_MS, syncNow } from '@/lib/sync/engine';
import { createProducts, recordSale, recordSpoilage, recordStockIn, submitCount, undoSale } from '@/lib/sync/actions';
import { loadLocalView } from '@/lib/sync/local-stock';
import { buildProduct, emptyProductForm } from '@/lib/domain/products';
import { client, ctx, freshDevice, garriAndCup, serverEvents, serverQty, uniq, registerAuditSetup } from './helpers';

registerAuditSetup();

/** Ids of every event sent over the (mock) wire, in order. Detects duplicate SENDS, not just duplicate storage. */
function spyOnSentIds() {
  const sent: string[] = [];
  const orig = ctx.mock.pushEvents.bind(ctx.mock);
  vi.spyOn(ctx.mock, 'pushEvents').mockImplementation(async (req) => {
    sent.push(...req.events.map((e) => e.id));
    return orig(req);
  });
  return sent;
}

describe('AUD-OFF: offline + restart recovery (FE-04)', () => {
  it('AUD-OFF-01 offline sales survive an app restart and sync exactly once', async () => {
    const { d, name } = await freshDevice();
    const { garri, cup } = await garriAndCup();
    const before = await serverQty(garri.id);
    setNetworkSim({ offline: true });
    await recordSale(garri, cup, 4); // 1 kg
    await recordSale(garri, cup, 2); // 0.5 kg
    d.close(); // app killed
    setDb(new LocalDb(name)); // app restarted: same IndexedDB
    expect(await db().outbox.where('status').equals('pending').count()).toBe(2);
    expect((await loadLocalView()).levels.get(garri.id)!.qtyOnHandBase).toBeCloseTo(before - 1.5);
    setNetworkSim({ offline: false });
    await pushOutbox();
    await pullChanges();
    expect(await db().outbox.count()).toBe(0);
    expect(await serverQty(garri.id)).toBeCloseTo(before - 1.5);
  });

  it('AUD-OFF-02 crash after push but before pull: restart + resend creates no duplicates', async () => {
    const { d, name } = await freshDevice();
    const { garri, cup } = await garriAndCup();
    const before = await serverQty(garri.id);
    await recordSale(garri, cup, 4);
    await pushOutbox(); // server has it; device marked acked
    // simulate the ack being lost on a crash: put it back to pending
    const e = (await db().outbox.toArray())[0];
    await db().outbox.update(e.seq!, { status: 'pending' });
    d.close();
    setDb(new LocalDb(name));
    await pushOutbox();
    await pullChanges();
    expect(await db().outbox.count()).toBe(0);
    expect(await serverQty(garri.id)).toBeCloseTo(before - 1);
  });

  it('AUD-OFF-03 flaky network mid-sync: events stay pending (not rejected) and retry later', async () => {
    await freshDevice();
    const { garri, cup } = await garriAndCup();
    await recordSale(garri, cup, 1);
    setNetworkSim({ failRate: 1 });
    await expect(pushOutbox()).rejects.toThrow();
    const [entry] = await db().outbox.toArray();
    expect(entry.status).toBe('pending');
    expect(entry.attempts).toBe(1);
    setNetworkSim({ failRate: 0 });
    await pushOutbox();
    expect((await db().outbox.toArray())[0].status).toBe('acked');
  });

  it('AUD-OFF-04 two concurrent pushes of the same outbox do not double-count', async () => {
    await freshDevice();
    const { garri, cup } = await garriAndCup();
    const before = await serverQty(garri.id);
    await recordSale(garri, cup, 4);
    await recordSale(garri, cup, 4);
    await Promise.all([pushOutbox(), pushOutbox()]);
    expect(await serverQty(garri.id)).toBeCloseTo(before - 2);
  });

  it('AUD-OFF-05 undo pressed while that sale is being sent: server must not keep the sale (DEF-003)', async () => {
    await freshDevice();
    const { garri, cup } = await garriAndCup();
    const before = await serverQty(garri.id);
    const sale = await recordSale(garri, cup, 4); // 1 kg
    setNetworkSim({ latencyMs: 150 });
    const push = pushOutbox(); // reads the pending sale and starts sending it
    await new Promise((r) => setTimeout(r, 30));
    const how = await undoSale(sale.id, garri.id); // user taps Undo during the request
    await push;
    setNetworkSim({ latencyMs: 0 });
    await pushOutbox();
    await pullChanges();
    // EXPECTED: undone sale has no effect on stock (either never stored, or stored + voided)
    expect({ how, serverQty: await serverQty(garri.id) }).toEqual({ how, serverQty: before });
    // and the phone never claimed it was simply removed while the server had it
    expect(how).toBe('voided');
  });

  it('AUD-OFF-06 a count of 50 items (32 products created offline) works fully offline, then syncs', async () => {
    await freshDevice();
    setNetworkSim({ offline: true });
    const now = new Date().toISOString();
    const units = [{ id: '', productId: '', name: 'piece', factor: 1, isBase: true, sellPriceMinor: 10000, isDefaultSale: true, allowFraction: false }];
    const tag = uniq('p');
    await createProducts(Array.from({ length: 32 }, (_, i) => buildProduct({ ...emptyProductForm('Audit'), name: `Audit item ${i}` }, `aud-p-${tag}-${i}`, units.map((u) => ({ ...u, id: `aud-u-${tag}-${i}` })), now)));
    const view = await loadLocalView();
    expect(view.products.length).toBe(50);
    const session: CountSession = {
      id: uniq('count'), scope: 'full', status: 'counting', startedAt: now, userId: demoSession('owner').user.id, label: 'Full count',
      productIds: view.products.map((p) => p.id),
      lines: Object.fromEntries(view.products.map((p, i) => {
        const base = p.units.find((u) => u.isBase)!;
        return [p.id, { productId: p.id, unitId: base.id, qty: i + 1, countedBase: i + 1, countedAt: new Date().toISOString(), expectedBase: view.levels.get(p.id)?.qtyOnHandBase ?? 0 }];
      })),
    };
    await db().counts.add(session);
    expect(await submitCount(session)).toBe(50);
    const local = await loadLocalView();
    expect(local.products.every((p, i) => Math.abs(local.levels.get(p.id)!.qtyOnHandBase - (i + 1)) < 1e-6)).toBe(true);
    setNetworkSim({ offline: false });
    await pushOutbox();
    expect(await db().outbox.where('status').equals('rejected').count()).toBe(0);
    await pullChanges();
    const after = await loadLocalView();
    expect(after.products.every((p, i) => Math.abs(after.levels.get(p.id)!.qtyOnHandBase - (i + 1)) < 1e-6)).toBe(true);
  });
});

describe('duplicate prevention under retries, reconnects and concurrent syncs (Batch 1)', () => {
  it('AUD-DUP-01 two concurrent pushes never SEND the same event twice (atomic claim)', async () => {
    await freshDevice();
    const { garri, cup } = await garriAndCup();
    for (let i = 0; i < 5; i++) await recordSale(garri, cup, 1);
    const sent = spyOnSentIds();
    await Promise.all([pushOutbox(), pushOutbox(), pushOutbox()]);
    expect(sent).toHaveLength(5);
    expect(new Set(sent).size).toBe(5);
  });

  it('AUD-DUP-02 two tabs on the same phone (two DB connections) syncing at once send each event once', async () => {
    const name = uniq('two-tabs');
    const A1 = new LocalDb(name);
    setDb(A1);
    await pullChanges();
    const { garri, cup } = await garriAndCup();
    const before = await serverQty(garri.id);
    for (let i = 0; i < 6; i++) await recordSale(garri, cup, 2); // 6 × 0.5 kg
    const A2 = new LocalDb(name); // second tab, same device database
    const sent = spyOnSentIds();
    setDb(A1); const p1 = pushOutbox();
    setDb(A2); const p2 = pushOutbox();
    await Promise.all([p1, p2]);
    expect(new Set(sent).size).toBe(sent.length);
    expect(sent).toHaveLength(6);
    expect(await serverQty(garri.id)).toBeCloseTo(before - 3);
  });

  it('AUD-DUP-03 crash while sending: a stale "sending" claim is recovered and resent; stock moves once', async () => {
    await freshDevice();
    const { garri, cup } = await garriAndCup();
    const before = await serverQty(garri.id);
    await recordSale(garri, cup, 4);
    await pushOutbox(); // reached the server…
    // …but the phone crashed before recording the answer: entry left 'sending' from 3 minutes ago.
    const [e] = await db().outbox.toArray();
    await db().outbox.update(e.seq!, { status: 'sending', sendingSince: Date.now() - STALE_SENDING_MS - 60_000 });
    await pushOutbox();
    await pullChanges();
    expect(await db().outbox.count()).toBe(0);
    expect(await serverQty(garri.id)).toBeCloseTo(before - 1);
  });

  it('AUD-DUP-04 a fresh "sending" claim (another tab mid-request) is NOT taken over', async () => {
    await freshDevice();
    const { garri, cup } = await garriAndCup();
    await recordSale(garri, cup, 1);
    const [e] = await db().outbox.toArray();
    await db().outbox.update(e.seq!, { status: 'sending', sendingSince: Date.now() });
    expect(await recoverStaleSending()).toBe(0);
    expect((await db().outbox.get(e.seq!))!.status).toBe('sending');
  });

  it('AUD-DUP-04b holding the device sync lock, a "sending" claim left by a closed page is resent at once (no 2-minute wait)', async () => {
    await freshDevice();
    const { garri, cup } = await garriAndCup();
    const before = await serverQty(garri.id);
    await recordSale(garri, cup, 4);
    const [e] = await db().outbox.toArray();
    await db().outbox.update(e.seq!, { status: 'sending', sendingSince: Date.now() }); // page closed mid-send just now
    expect(await recoverStaleSending(Date.now(), { holdingSyncLock: true })).toBe(1);
    await pushOutbox();
    expect(await serverQty(garri.id)).toBeCloseTo(before - 1);
  });

  it('AUD-DUP-05 deliveries and spoilage on a 50%-failing network: every movement stored exactly once', async () => {
    await freshDevice();
    const { garri, kg } = await garriAndCup();
    const bag = garri.units.find((u) => u.name === '50 kg bag')!;
    const before = await serverQty(garri.id);
    await recordStockIn({ product: garri, unit: bag, qty: 2, expiryDate: '2030-01-01' }); // +100 kg
    await recordSpoilage(garri, kg, 3, 'pests'); // -3 kg
    await recordStockIn({ product: garri, unit: kg, qty: 7 }); // +7 kg
    setNetworkSim({ failRate: 0.5 });
    for (let i = 0; i < 40 && (await db().outbox.where('status').anyOf('pending', 'sending').count()) > 0; i++) {
      await pushOutbox().catch(() => undefined); // reconnect / retry
    }
    setNetworkSim({ failRate: 0 });
    await pushOutbox();
    await pullChanges();
    expect(await serverQty(garri.id)).toBeCloseTo(before + 104);
    const ids = (await serverEvents()).map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('AUD-DUP-06 "Sync now" right after a sale always includes that sale, even if a sync was already running', async () => {
    await freshDevice();
    const { garri, cup } = await garriAndCup();
    const before = await serverQty(garri.id);
    setNetworkSim({ latencyMs: 80 });
    const running = syncNow(); // a cycle already in flight (nothing to send yet)
    await new Promise((r) => setTimeout(r, 10));
    await recordSale(garri, cup, 4);
    await syncNow(); // must not just return the old in-flight cycle
    await running;
    expect(await serverQty(garri.id)).toBeCloseTo(before - 1);
  });
});

describe('user attribution is kept (Batch 1)', () => {
  it('AUD-ATTR-01 events keep the user, device and time they were made with, through failures, retries and crash recovery', async () => {
    ctx.role = 'attendant';
    setSession(demoSession('attendant'));
    setApi(client());
    ctx.mock = client();
    setApi(ctx.mock);
    await freshDevice();
    const { garri, cup } = await garriAndCup();
    const sale1 = await recordSale(garri, cup, 2);
    const sale2 = await recordSale(garri, cup, 1);
    const made = new Map([sale1, sale2].map((e) => [e.id, { userId: e.userId, deviceId: e.deviceId, occurredAt: e.occurredAt }]));
    expect(sale1.userId).toBe(demoSession('attendant').user.id);
    setNetworkSim({ failRate: 1 });
    await pushOutbox().catch(() => undefined);
    setNetworkSim({ failRate: 0 });
    const entries = await db().outbox.toArray();
    await db().outbox.update(entries[0].seq!, { status: 'sending', sendingSince: 0 }); // stale claim from a crash
    await pushOutbox();
    const stored = (await serverEvents()).filter((e) => made.has(e.id));
    expect(stored).toHaveLength(2);
    for (const e of stored) expect({ userId: e.userId, deviceId: e.deviceId, occurredAt: e.occurredAt }).toEqual(made.get(e.id));
  });

  it('AUD-ATTR-02 an undo is attributed to the person who undid it, and the sale keeps its own author', async () => {
    await freshDevice();
    const { garri, cup } = await garriAndCup();
    const sale = await recordSale(garri, cup, 1);
    await pushOutbox();
    await undoSale(sale.id, garri.id);
    await pushOutbox();
    const events = await serverEvents();
    const s = events.find((e) => e.id === sale.id)!;
    const v = events.find((e) => e.type === 'sale_void' && (e as Extract<StockEvent, { type: 'sale_void' }>).payload.saleEventId === sale.id)!;
    expect(s.userId).toBe(demoSession('owner').user.id);
    expect(v.userId).toBe(demoSession('owner').user.id);
  });
});
