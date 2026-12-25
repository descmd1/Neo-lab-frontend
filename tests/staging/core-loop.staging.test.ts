import 'fake-indexeddb/auto'; // must load before Dexie
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpApiClient } from '@/lib/api/http-client';
import { setApi } from '@/lib/api';
import type { ProductWithUnits, Session, StockEvent } from '@/lib/api/contract';
import { signIn } from '@/lib/auth/account';
import { db, LocalDb, setDb } from '@/lib/db/local-db';
import { createProduct, recordSale, recordStockIn } from '@/lib/sync/actions';
import { loadLocalView } from '@/lib/sync/local-stock';
import { cancelScheduledSync, getSyncStatus, syncNow } from '@/lib/sync/engine';

/**
 * OPT-IN REAL-BACKEND TEST: the core offline workflow against a real backend in a controlled environment.
 * Sign-in and GET /me, a product created through the phone's outbox (POST /products), stock in and a sale through
 * POST /sync/events, pulls through GET /sync/pull, and the central promise: a sale recorded OFFLINE reaches the server
 * once the phone is back online, EXACTLY ONCE, and sending it again creates no duplicate.
 *
 * Skipped unless every variable is set:
 *   CORE_IT_API_URL         the backend, e.g. http://127.0.0.1:3100 (never staging or production)
 *   CORE_IT_CONFIRM         must equal I_UNDERSTAND_THIS_REGISTERS_A_TEST_SHOP
 *   CORE_IT_EMAIL_DOMAIN    e.g. example.test
 * It registers its own shop (open sign-up, D-073), named with the "CORE IT TEST" marker, and writes only to it.
 * "Offline" is the network being unavailable: for that window only, fetch fails as a browser's does without a
 * connection. No API response is simulated; the real HttpApiClient, outbox and sync engine are used throughout.
 */
const env = process.env;
const CONFIRM = 'I_UNDERSTAND_THIS_REGISTERS_A_TEST_SHOP';
const MARKER = 'CORE IT TEST';
const configured = !!env.CORE_IT_API_URL && env.CORE_IT_CONFIRM === CONFIRM && !!env.CORE_IT_EMAIL_DOMAIN;

const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const EMAIL = `core-it-${run}@${env.CORE_IT_EMAIL_DOMAIN}`;
const PASSWORD = `Tz${randomUUID().replace(/-/g, "").slice(0, 18)}!q`; // unrelated to the name and email (backend password rule)

describe.skipIf(!configured)('core offline workflow against a real backend (opt-in)', () => {
  const client = new HttpApiClient(env.CORE_IT_API_URL ?? '');
  const realFetch = globalThis.fetch;
  const goOffline = () => { globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch')); };
  const goOnline = () => { globalThis.fetch = realFetch; };
  let session: Session;
  let product: ProductWithUnits;
  let offlineSale: StockEvent;

  const pending = async () => (await db().outbox.toArray()).filter((o) => o.status === 'pending' || o.status === 'sending');
  const serverStock = async () => (await client.pull(null)).stock.find((s) => s.productId === product.id)?.qtyOnHandBase;
  /** One sync cycle; returns the engine's status afterwards (the UI shows exactly this). */
  const sync = async () => { await syncNow(); return getSyncStatus(); };

  beforeAll(() => {
    setApi(client);
    setDb(new LocalDb(`core-it-${run}`)); // one fresh phone
  });

  afterAll(() => {
    goOnline();
    cancelScheduledSync();
    if (configured) console.log(`CORE-IT run=${run} business=${session?.business.id} product=${product?.id} offlineSale=${offlineSale?.id}`);
  });

  it('registers a marked test shop, then signs in: tokens, GET /me (person, shop, role, permissions)', async () => {
    const registered = await client.register({ businessName: `${MARKER} ${run}`, currency: 'NGN', timezone: 'Africa/Lagos', ownerName: `Owner ${run}`, email: EMAIL, password: PASSWORD });
    expect(registered.business.name).toBe(`${MARKER} ${run}`);
    session = await client.login(EMAIL, PASSWORD);
    if (!session.business.name.startsWith(MARKER)) throw new Error(`Refusing to continue: "${session.business.name}" is not a marked test shop.`);
    expect(session.user.role).toBe('owner');
    expect(session.business.id).toBe(registered.business.id);
    expect(session.permissions?.length ?? 0).toBeGreaterThan(0);
    await signIn(session);
  }, 60_000);

  it('creates a product through the phone\'s outbox and sync (POST /products), and a pull returns it', async () => {
    const id = randomUUID();
    const now = new Date().toISOString();
    product = {
      id, name: `${MARKER} Garri ${run}`, category: 'Grains & flour', reorderLevelBase: 2, isFavourite: true, updatedAt: now,
      units: [{ id: randomUUID(), productId: id, name: 'kg', factor: 1, isBase: true, sellPriceMinor: 120_000, isDefaultSale: true, allowFraction: true }],
    };
    await createProduct(product);
    const status = await sync();
    expect(status.lastError ?? null).toBeNull();
    expect(status.phase).toBe('idle');
    expect(await pending()).toHaveLength(0);
    expect((await client.pull(null)).products.some((p) => p.id === id)).toBe(true);
  }, 60_000);

  it('records stock in and sends it (POST /sync/events); the server holds 10', async () => {
    await recordStockIn({ product, unit: product.units[0]!, qty: 10, costPerUnitMinor: 90_000 });
    const status = await sync();
    expect(status.lastError ?? null).toBeNull();
    expect(status.phase).toBe('idle');
    expect(await pending()).toHaveLength(0);
    expect(await serverStock()).toBe(10);
  }, 60_000);

  it('a later sync (a pull after an earlier pull) succeeds', async () => {
    const status = await sync();
    expect(status.lastError ?? null).toBeNull();
    expect(status.phase).toBe('idle');
  }, 60_000);

  it('a sale recorded OFFLINE waits on the phone, then reaches the server once back online, exactly once', async () => {
    goOffline();
    try {
      offlineSale = await recordSale(product, product.units[0]!, 2);
      const offline = await sync();
      expect(offline.phase).not.toBe('idle'); // could not send
      expect((await pending()).map((o) => o.id)).toContain(offlineSale.id);
      expect((await loadLocalView()).levels.get(product.id)?.qtyOnHandBase).toBe(8); // the phone already shows the sale
    } finally {
      goOnline();
    }

    const online = await sync();
    expect(online.lastError ?? null).toBeNull();
    expect(online.phase).toBe('idle');
    expect(await pending()).toHaveLength(0);
    expect(await serverStock()).toBe(8); // 10 − 2, applied once
  }, 120_000);

  it('sending the same sale again (a page that died mid-send) is recognised as a duplicate; stock is unchanged', async () => {
    const res = await client.pushEvents({ deviceId: offlineSale.deviceId ?? `core-it-${run}`, events: [offlineSale] });
    expect(res.accepted).not.toContain(offlineSale.id);
    expect(res.duplicates).toContain(offlineSale.id);
    expect(res.rejected).toHaveLength(0);
    expect(await serverStock()).toBe(8);
  }, 60_000);
});
