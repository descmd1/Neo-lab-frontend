/**
 * POST-BUILD AUDIT — failure-scenario tests. Lives outside the repo on purpose (audit must not
 * modify the project). Each test asserts the EXPECTED behaviour from the PRD / MVP task plan;
 * a failing test is evidence of a defect. Runs against the in-browser mock backend only.
 */
import 'fake-indexeddb/auto';
import { MockApiClient, MockServer, demoSession } from '@/lib/api/mock/server';
import { setApi } from '@/lib/api';
import type { ApiClient } from '@/lib/api/client';
import { ApiError, type Role } from '@/lib/api/contract';
import { setSession } from '@/lib/auth/session';
import { LocalDb, setDb, db, type CountSession } from '@/lib/db/local-db';
import { setNetworkSim } from '@/lib/api/mock/network';
import { pullChanges, pushOutbox } from '@/lib/sync/engine';
import { createProduct, createProducts, deleteProduct, recordSale, recordStockIn, submitCount, undoSale } from '@/lib/sync/actions';
import { loadLocalView } from '@/lib/sync/local-stock';
import { catalogueTemplates } from '@/lib/api/mock/seed';
import { expiringBatches, lowStock } from '@/lib/domain/attention';
import { localDate } from '@/lib/domain/dates';
import { buildProduct, emptyProductForm } from '@/lib/domain/products';

let server: MockServer;
let n = 0;
let role: Role = 'owner';
const uniq = (p: string) => `${p}-${Date.now()}-${++n}`;

function client(r: () => Role = () => role) {
  return new MockApiClient({ getSession: () => demoSession(r()), getRole: r }, server);
}

beforeEach(async () => {
  server = new MockServer(uniq('audit-server'));
  role = 'owner';
  setSession(demoSession('owner'));
  setApi(client());
  setNetworkSim({ offline: false, latencyMs: 0, failRate: 0 });
});

async function serverQty(productId: string, r: Role = 'owner') {
  const pull = await server.pull(null, r);
  return pull.stock.find((s) => s.productId === productId)!.qtyOnHandBase;
}

async function freshDevice(name = uniq('audit-dev')) {
  const d = new LocalDb(name);
  setDb(d);
  await pullChanges();
  return { d, name };
}

async function garriAndCup() {
  const v = await loadLocalView();
  const garri = v.products.find((p) => p.name.startsWith('Garri'))!;
  return { garri, cup: garri.units.find((u) => u.name === 'cup')!, view: v };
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

  it('AUD-OFF-05 undo pressed while that sale is being sent: server must not keep the sale', async () => {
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
  });

  it('AUD-OFF-06 a count of 50 items (32 products created offline) works fully offline, then syncs', async () => {
    await freshDevice();
    setNetworkSim({ offline: true });
    const now = new Date().toISOString();
    const units = [{ id: '', productId: '', name: 'piece', factor: 1, isBase: true, sellPriceMinor: 10000, isDefaultSale: true, allowFraction: false }];
    await createProducts(Array.from({ length: 32 }, (_, i) => buildProduct({ ...emptyProductForm('Audit'), name: `Audit item ${i}` }, `aud-p-${n}-${i}`, units.map((u) => ({ ...u, id: `aud-u-${n}-${i}` })), now)));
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
    const bad = local.products.map((p, i) => ({ name: p.name, want: i + 1, got: local.levels.get(p.id)!.qtyOnHandBase, wantId: session.productIds[i] === p.id })).filter((x) => Math.abs(x.got - x.want) > 1e-6 || !x.wantId);
    console.log('AUD-OFF-06 mismatches', JSON.stringify(bad.slice(0, 6)), 'count', bad.length);
    expect(local.products.every((p, i) => Math.abs(local.levels.get(p.id)!.qtyOnHandBase - (i + 1)) < 1e-6)).toBe(true);
    setNetworkSim({ offline: false });
    await pushOutbox();
    expect(await db().outbox.where('status').equals('rejected').count()).toBe(0);
    await pullChanges();
    const after = await loadLocalView();
    const outbox = await db().outbox.toArray();
    console.log('AUD-OFF-06 outbox after sync', JSON.stringify(outbox.map((o) => [o.kind, o.status, o.lastError]).slice(0, 5)), outbox.length);
    const badA = after.products.map((p, i) => ({ name: p.name, want: i + 1, got: after.levels.get(p.id)!.qtyOnHandBase })).filter((x) => Math.abs(x.got - x.want) > 1e-6);
    console.log('AUD-OFF-06 after-sync mismatches', JSON.stringify(badA.slice(0, 6)), 'count', badA.length, 'products', after.products.length);
    expect(after.products.every((p, i) => Math.abs(after.levels.get(p.id)!.qtyOnHandBase - (i + 1)) < 1e-6)).toBe(true);
  });
});

describe('AUD-SYNC: multi-device', () => {
  it('AUD-SYNC-01 three devices sell the same item offline; all sales kept, oversell flagged not overwritten', async () => {
    const devs = [await freshDevice(), await freshDevice(), await freshDevice()];
    setDb(devs[0].d);
    const { garri } = await garriAndCup();
    const kg = garri.units.find((u) => u.isBase)!;
    const before = await serverQty(garri.id);
    setNetworkSim({ offline: true });
    for (const dv of devs) { setDb(dv.d); await recordSale(garri, kg, before); } // each sells "everything"
    setNetworkSim({ offline: false });
    for (const dv of devs) { setDb(dv.d); await pushOutbox(); }
    for (const dv of devs) { setDb(dv.d); await pullChanges(); }
    expect(await serverQty(garri.id)).toBeCloseTo(before - 3 * before);
    const pull = await server.pull(null, 'owner');
    expect(pull.conflicts.some((c) => c.kind === 'negative_stock' && c.productId === garri.id && c.status === 'open')).toBe(true);
    // every device converges to the same number
    for (const dv of devs) { setDb(dv.d); expect((await loadLocalView()).levels.get(garri.id)!.qtyOnHandBase).toBeCloseTo(-2 * before); }
  });
});

describe('AUD-RBAC: attendant restrictions enforced by the API, not just hidden UI (BE-05 / FE-10)', () => {
  it('AUD-RBAC-01 attendant pull has no cost fields anywhere', async () => {
    const pull = await server.pull(null, 'attendant');
    const json = JSON.stringify(pull);
    for (const f of ['costPerBaseMinor', 'valueMinor', 'lastCostPerBaseMinor', 'expectedCostPerUnitMinor']) expect(json).not.toContain(`"${f}"`);
  });

  it('AUD-RBAC-02 attendant cannot read reports or any CSV export', async () => {
    role = 'attendant';
    const q = { from: localDate(), to: localDate() };
    await expect(client().getReportSummary(q)).rejects.toMatchObject({ status: 403 });
    for (const k of ['summary', 'sales', 'stock'] as const) await expect(client().exportCsv(k, q)).rejects.toMatchObject({ status: 403 });
    expect(await client().getCostHistory()).toEqual([]);
  });

  it('AUD-RBAC-03 attendant cannot delete products or edit catalogue (mutations rejected)', async () => {
    const { garri } = await (async () => { await freshDevice(); return garriAndCup(); })();
    role = 'attendant';
    await deleteProduct(garri.id);
    await pushOutbox();
    expect((await db().outbox.toArray()).map((o) => o.status)).toEqual(['rejected']);
  });

  it('AUD-RBAC-04 attendant may void only their own sale within 10 minutes', async () => {
    const owner = demoSession('owner').user;
    const att = demoSession('attendant').user;
    const base = { businessId: 'b', deviceId: 'x', productId: (await server.pull(null, 'owner')).products[0].id };
    const p = (await server.pull(null, 'owner')).products[0];
    const unit = p.units[0];
    const t0 = new Date(Date.now() - 20 * 60_000).toISOString();
    const sale = (id: string, userId: string, at: string) => ({ ...base, id, type: 'sale' as const, userId, occurredAt: at, payload: { unitId: unit.id, qty: 1, qtyBase: unit.factor, unitPriceMinor: 100, totalMinor: 100 } });
    const vd = (id: string, saleEventId: string, at: string) => ({ ...base, id, type: 'sale_void' as const, userId: att.id, occurredAt: at, payload: { saleEventId } });
    await server.pushEvents({ deviceId: 'x', events: [sale('s-owner', owner.id, t0), sale('s-old', att.id, t0), sale('s-new', att.id, new Date().toISOString())] }, 'owner', owner.id);
    const r = await server.pushEvents({ deviceId: 'x', events: [vd('v1', 's-owner', new Date().toISOString()), vd('v2', 's-old', new Date().toISOString()), vd('v3', 's-new', new Date().toISOString())] }, 'attendant', att.id);
    expect({ accepted: r.accepted, rejected: r.rejected.map((x) => x.id) }).toEqual({ accepted: ['v3'], rejected: ['v1', 'v2'] });
  });

  it('AUD-RBAC-05 attendant cannot resolve a conflict by voiding a sale or adjusting stock', async () => {
    // make a conflict: two devices oversell
    const a = await freshDevice(); const b = await freshDevice();
    setDb(a.d);
    const { garri } = await garriAndCup();
    const kg = garri.units.find((u) => u.isBase)!;
    const qty = await serverQty(garri.id);
    setNetworkSim({ offline: true });
    setDb(a.d); await recordSale(garri, kg, qty);
    setDb(b.d); await recordSale(garri, kg, qty);
    setNetworkSim({ offline: false });
    setDb(a.d); await pushOutbox(); setDb(b.d); await pushOutbox();
    const conflict = (await server.pull(null, 'owner')).conflicts.find((c) => c.kind === 'negative_stock' && c.status === 'open')!;
    expect(conflict).toBeDefined();
    role = 'attendant';
    let error: unknown = null;
    try { await client().resolveConflict(conflict.id, { action: 'adjust', qtyBase: 999 }); } catch (e) { error = e; }
    // EXPECTED: 403. Attendants can't adjust stock or delete (void) records.
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError | null)?.status).toBe(403);
  });

  it('AUD-RBAC-06 after an owner used this phone, an attendant session must not keep cost data on the device', async () => {
    await freshDevice(); // owner pull stores costs locally
    expect((await db().batches.toArray()).some((b) => b.costPerBaseMinor != null)).toBe(true);
    role = 'attendant';
    setSession(demoSession('attendant')); // what FE-05 login would do on a shared phone today
    await pullChanges(); // normal (delta) pull
    const leftover = (await db().batches.toArray()).filter((b) => b.costPerBaseMinor != null).length
      + (await db().stock.toArray()).filter((s) => s.valueMinor != null || s.lastCostPerBaseMinor != null).length;
    expect(leftover).toBe(0);
  });
});

describe('AUD-ENG: sync engine edge cases', () => {
  it('AUD-ENG-01 an expired token (401) on a catalogue change must be retried, not thrown away', async () => {
    await freshDevice();
    const { garri } = await garriAndCup();
    const base = client();
    const stub: ApiClient = Object.assign(Object.create(Object.getPrototypeOf(base)), base, {
      applyMutation: async () => { throw new ApiError(401, 'unauthorized', 'Token expired'); },
    });
    setApi(stub);
    await deleteProduct(garri.id);
    await pushOutbox().catch(() => {});
    const [entry] = await db().outbox.toArray();
    expect(entry.status).toBe('pending');
  });

  it('AUD-ENG-02 a rejected new product does not linger on the phone after the next sync', async () => {
    await freshDevice();
    role = 'attendant';
    await createProduct(buildProduct({ ...emptyProductForm('X'), name: 'Ghost product' }, uniq('ghost'), [{ id: uniq('gu'), productId: '', name: 'piece', factor: 1, isBase: true, sellPriceMinor: 100, isDefaultSale: true, allowFraction: false }], new Date().toISOString()));
    await pushOutbox();
    await pullChanges();
    expect((await loadLocalView()).products.some((p) => p.name === 'Ghost product')).toBe(false);
  });
});

describe('AUD-ACC: acceptance criteria checkable in code', () => {
  it('AUD-ACC-FE14 near-expiry and low-stock lists match server alerts (FE-14 done-when)', async () => {
    await freshDevice();
    const view = await loadLocalView();
    const alerts = await client().listAlerts();
    const today = localDate();
    const lowLocal = lowStock(view.products, view.levels).map((x) => x.product.id).sort();
    const lowServer = alerts.filter((a) => a.kind === 'low_stock').map((a) => a.productId).sort();
    const expLocal = expiringBatches(view.products, view.batches, today, 3).map((x) => x.batch.id).sort();
    const expServer = alerts.filter((a) => a.kind === 'near_expiry').map((a) => a.batchId!).sort();
    expect(lowLocal.length + expLocal.length).toBeGreaterThan(0); // the seed must exercise it
    expect({ low: lowLocal, expiring: expLocal }).toEqual({ low: lowServer, expiring: expServer });
  });

  it('AUD-ACC-FE07 catalogue has enough items to add 30 products from it (FE-07 done-when)', () => {
    expect(catalogueTemplates().length).toBeGreaterThanOrEqual(30);
  });

  it('AUD-ACC-FE11 a delivery for a product created offline syncs in the right order', async () => {
    await freshDevice();
    setNetworkSim({ offline: true });
    const p = buildProduct({ ...emptyProductForm('X'), name: 'Fresh new item' }, uniq('np'), [{ id: uniq('nu'), productId: '', name: 'piece', factor: 1, isBase: true, sellPriceMinor: 100, isDefaultSale: true, allowFraction: false }], new Date().toISOString());
    await createProduct(p);
    await recordStockIn({ product: p, unit: p.units[0], qty: 12, expiryDate: '2030-01-01' });
    setNetworkSim({ offline: false });
    await pushOutbox();
    expect((await db().outbox.toArray()).map((o) => o.status)).toEqual(['acked', 'acked']);
    expect(await serverQty(p.id)).toBe(12);
  });
});
