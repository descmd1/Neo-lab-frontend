import 'fake-indexeddb/auto'; // must load before Dexie
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setApi } from '@/lib/api';
import type { ApiClient } from '@/lib/api/client';
import { ApiError } from '@/lib/api/contract';
import { buildSeed, catalogueTemplates } from '@/lib/api/mock/seed';
import { setNetworkSim } from '@/lib/api/mock/network';
import { db, kvGet, setDb } from '@/lib/db/local-db';
import { expiringBatches, lowStock } from '@/lib/domain/attention';
import { localDate } from '@/lib/domain/dates';
import { buildProduct, emptyProductForm } from '@/lib/domain/products';
import { createProduct, deleteProduct, recordSale, recordStockIn, retryRejected } from '@/lib/sync/actions';
import { CLOCK_SKEW_KEY, clockSkewMessage, measureClockSkew, type ClockSkew } from '@/lib/sync/clock';
import { pullChanges, pushOutbox, startSyncLoop, syncNow } from '@/lib/sync/engine';
import { unacceptedProducts } from '@/lib/sync/holds';
import { loadLocalView } from '@/lib/sync/local-stock';
import { client, ctx, freshDevice, garriAndCup, serverQty, uniq, registerAuditSetup } from './helpers';

registerAuditSetup();
afterEach(() => vi.unstubAllGlobals());

const piece = () => [{ id: uniq('u'), productId: '', name: 'piece', factor: 1, isBase: true, sellPriceMinor: 100, isDefaultSale: true, allowFraction: false }];

describe('AUD-ENG: sync engine edge cases', () => {
  it('AUD-ENG-01 an expired token (401) on a catalogue change must be retried, not thrown away (DEF-010)', async () => {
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

  it('AUD-ENG-02 a rejected new product is kept, and clearly marked as not accepted (DEF-017)', async () => {
    await freshDevice();
    ctx.role = 'attendant';
    await createProduct(buildProduct({ ...emptyProductForm('X'), name: 'Ghost product' }, uniq('ghost'), piece(), new Date().toISOString()));
    await pushOutbox();
    await pullChanges();
    const ghost = (await loadLocalView()).products.find((p) => p.name === 'Ghost product')!;
    expect(ghost).toBeDefined(); // removing it lost the sales recorded for it
    expect([...unacceptedProducts(await db().outbox.toArray(), { refusedOnly: true })]).toEqual([ghost.id]); // "Not accepted" badge
  });

  it('AUD-ENG-02b "Try again" on a refused new product syncs it once allowed', async () => {
    await freshDevice();
    ctx.role = 'attendant';
    const id = uniq('retry');
    await createProduct(buildProduct({ ...emptyProductForm('X'), name: 'Second chance' }, id, piece(), new Date().toISOString()));
    await pushOutbox();
    const [entry] = await db().outbox.toArray();
    expect(entry.status).toBe('rejected');
    ctx.role = 'owner'; // e.g. after an owner signs in
    await retryRejected(entry.seq!);
    expect((await loadLocalView()).products.some((p) => p.id === id)).toBe(true);
    await syncNow(); // retryRejected already scheduled a sync; syncNow waits for a full cycle after this call
    expect((await ctx.server.pull(null, 'owner')).products.some((p) => p.id === id)).toBe(true);
  });

  it('AUD-ENG-03 stopping the sync loop removes every listener it added (DEF-019)', async () => {
    await freshDevice();
    const live = new Map<string, number>();
    const target = () => ({
      addEventListener: (t: string) => live.set(t, (live.get(t) ?? 0) + 1),
      removeEventListener: (t: string) => live.set(t, (live.get(t) ?? 0) - 1),
    });
    vi.stubGlobal('window', target());
    vi.stubGlobal('document', { ...target(), visibilityState: 'hidden' });
    const stop = startSyncLoop();
    expect(live.get('online')).toBe(1);
    expect(live.get('offline')).toBe(1);
    stop();
    expect(Object.fromEntries(live)).toEqual({ online: 0, offline: 0, visibilitychange: 0 });
  });
});

describe('AUD-SEED: demo data (DEF-016)', () => {
  it('AUD-SEED-01 demo seed contains no events dated in the future', () => {
    const now = new Date().toISOString();
    const future = buildSeed().events.filter((e) => e.occurredAt > now);
    expect(future.length).toBe(0);
  });

  it('AUD-SEED-01b same check at 06:30, before the seeded 07:00–08:00 deliveries (reproduces DEF-016 at any hour)', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const early = new Date();
      early.setHours(6, 30, 0, 0);
      vi.setSystemTime(early);
      const future = buildSeed(localDate()).events.filter((e) => Date.parse(e.occurredAt) > early.getTime());
      expect(future.map((e) => e.type)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('AUD-SEED-02 the seed still includes today\'s deliveries (dated no later than now) and near-expiry stock for the alerts demo', () => {
    const today = localDate();
    const seed = buildSeed(today);
    const now = Date.now();
    const todays = seed.events.filter((e) => localDate(new Date(e.occurredAt)) === today);
    expect(todays.every((e) => Date.parse(e.occurredAt) <= now)).toBe(true);
    expect(seed.events.filter((e) => e.type === 'stock_in').length).toBeGreaterThan(18);
  });
});

describe('AUD-SYNC: multi-device and phone clock', () => {
  it('AUD-SYNC-01 three devices sell the same item offline; all sales kept, oversell flagged not overwritten', async () => {
    const devs = [await freshDevice(), await freshDevice(), await freshDevice()];
    setDb(devs[0].d);
    const { garri, kg } = await garriAndCup();
    const before = await serverQty(garri.id);
    setNetworkSim({ offline: true });
    for (const dv of devs) { setDb(dv.d); await recordSale(garri, kg, before); } // each sells "everything"
    setNetworkSim({ offline: false });
    for (const dv of devs) { setDb(dv.d); await pushOutbox(); }
    for (const dv of devs) { setDb(dv.d); await pullChanges(); }
    expect(await serverQty(garri.id)).toBeCloseTo(before - 3 * before);
    const pull = await ctx.server.pull(null, 'owner');
    expect(pull.conflicts.some((c) => c.kind === 'negative_stock' && c.productId === garri.id && c.status === 'open')).toBe(true);
    for (const dv of devs) { setDb(dv.d); expect((await loadLocalView()).levels.get(garri.id)!.qtyOnHandBase).toBeCloseTo(-2 * before); }
  });

  it('AUD-SYNC-02 clock skew is measured from the server time on every pull and stored (DEF-012, frontend part)', async () => {
    await freshDevice();
    setNetworkSim({ serverClockOffsetMs: -2 * 3600_000 }); // server 2 h behind = phone 2 h ahead
    await pullChanges();
    const skew = await kvGet<ClockSkew>(CLOCK_SKEW_KEY);
    expect(skew!.skewMs).toBeGreaterThan(2 * 3600_000 - 5_000);
    expect(skew!.skewMs).toBeLessThan(2 * 3600_000 + 5_000);
    expect(clockSkewMessage(skew!.skewMs)?.title).toBe("This phone's clock is 2 h ahead of the correct time");
    setNetworkSim({ serverClockOffsetMs: 0 });
    await pullChanges();
    expect(clockSkewMessage((await kvGet<ClockSkew>(CLOCK_SKEW_KEY))!.skewMs)).toBeNull();
  });

  it('AUD-SYNC-02b skew maths and wording: small drift is ignored, large differences are explained', () => {
    const t = Date.parse('2026-12-06T10:00:00Z');
    expect(measureClockSkew(t, t + 400, '2026-12-06T10:00:00.200Z')).toBe(0); // halfway through the request
    expect(measureClockSkew(t, t, 'not a date')).toBeNull();
    expect(clockSkewMessage(4 * 60_000)).toBeNull();
    expect(clockSkewMessage(-4 * 60_000)).toBeNull();
    expect(clockSkewMessage(-90 * 60_000)?.title).toBe("This phone's clock is 1 h 30 min behind the correct time");
    expect(clockSkewMessage(3 * 86_400_000)?.title).toBe("This phone's clock is 3 days ahead of the correct time");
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

  it('AUD-ACC-FE11 a delivery for a product created offline syncs in the right order', async () => {
    await freshDevice();
    setNetworkSim({ offline: true });
    const p = buildProduct({ ...emptyProductForm('X'), name: 'Fresh new item' }, uniq('np'), piece(), new Date().toISOString());
    await createProduct(p);
    await recordStockIn({ product: p, unit: p.units[0], qty: 12, expiryDate: '2030-01-01' });
    setNetworkSim({ offline: false });
    await pushOutbox();
    expect((await db().outbox.toArray()).map((o) => o.status)).toEqual(['acked', 'acked']);
    expect(await serverQty(p.id)).toBe(12);
  });

  // DEF-011: fixed in Batch 5 (FE-07.1, proposed catalogue of 34 items, pending product-owner approval). Body unchanged.
  it('AUD-ACC-FE07 [DEF-011, Batch 5] catalogue has enough items to add 30 products from it (FE-07 done-when)', () => {
    expect(catalogueTemplates().length).toBeGreaterThanOrEqual(30);
  });
});
