import 'fake-indexeddb/auto'; // must load before Dexie
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HttpApiClient } from '@/lib/api/http-client';
import { setApi } from '@/lib/api';
import type { ProductWithUnits, Session } from '@/lib/api/contract';
import { signIn } from '@/lib/auth/account';
import { getAuthState, setSession } from '@/lib/auth/session';
import { db, LocalDb, setDb } from '@/lib/db/local-db';
import { createProduct, createProducts, recordSale, recordStockIn, updateProduct } from '@/lib/sync/actions';
import { cancelScheduledSync, getSyncStatus, syncNow } from '@/lib/sync/engine';
import { discardRejected, moveToExistingProduct, planUseExisting } from '@/lib/sync/refused';

/**
 * OPT-IN REAL-BACKEND TEST: a new product the server refuses, and the ways out of it, against a backend that refuses
 * duplicate names (backend PR #15). Same variables and safety rules as core-loop.staging.test.ts: skipped unless every
 * variable is set, a controlled backend only, registers its own marked shop and writes only to it.
 */
const env = process.env;
const CONFIRM = 'I_UNDERSTAND_THIS_REGISTERS_A_TEST_SHOP';
const configured = !!env.CORE_IT_API_URL && env.CORE_IT_CONFIRM === CONFIRM && !!env.CORE_IT_EMAIL_DOMAIN;
const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

describe.skipIf(!configured)('refused new products against a real backend (opt-in)', () => {
  const client = new HttpApiClient(env.CORE_IT_API_URL ?? '');
  let session: Session;
  let phone = 0;

  const product = (name: string, sku?: string): ProductWithUnits => {
    const id = randomUUID();
    const unit = (n: string, factor: number) => ({ id: randomUUID(), productId: id, name: n, factor, isBase: factor === 1, sellPriceMinor: 10_000 * factor, isDefaultSale: factor === 1, allowFraction: true });
    return { id, name, sku, category: 'Grains', reorderLevelBase: 0, isFavourite: false, updatedAt: new Date().toISOString(), units: [unit('kg', 1), unit('bag', 50)] };
  };
  /** What another phone in the shop has already sent. */
  const already = async (p: ProductWithUnits) => { await client.applyMutation(randomUUID(), { kind: 'product.create', productId: p.id, product: p }); return p; };
  const outbox = () => db().outbox.orderBy('seq').toArray();
  const stock = async (id: string) => (await client.pull(null)).stock.find((s) => s.productId === id)?.qtyOnHandBase;
  const shopHas = async (id: string) => (await client.pull(null)).products.some((p) => p.id === id && !p.deletedAt);
  const settled = async () => { await syncNow(); expect(getSyncStatus().lastError ?? null).toBeNull(); expect(await outbox()).toHaveLength(0); };

  /** A product whose name is taken, with a delivery of 1 bag and a sale of 3 kg, after a sync refused it. */
  const refused = async (name: string) => {
    const theirs = await already(product(name));
    const mine = product(name.toUpperCase()); // letter case does not make it a different name
    await createProduct(mine);
    await recordStockIn({ product: mine, unit: mine.units[1]!, qty: 1 });
    await recordSale(mine, mine.units[0]!, 3);
    await syncNow();
    const [entry, ...held] = await outbox();
    expect(entry).toMatchObject({ status: 'rejected', refusal: { rule: 'duplicate_name', existingProductId: theirs.id } });
    expect(held.map((o) => [o.event?.type, o.status])).toEqual([['stock_in', 'pending'], ['sale', 'pending']]);
    expect(await db().products.get(mine.id)).toBeDefined(); // the sync above ended with a full pull
    return { mine, theirs, entry: entry! };
  };

  beforeAll(async () => {
    setApi(client);
    const password = `Tz${randomUUID().replace(/-/g, '').slice(0, 18)}!q`;
    session = await client.register({ businessName: `CORE IT TEST refused ${run}`, currency: 'NGN', timezone: 'Africa/Lagos', ownerName: `Owner ${run}`, email: `refused-${run}@${env.CORE_IT_EMAIL_DOMAIN}`, password });
  }, 60_000);
  beforeEach(async () => { setDb(new LocalDb(`refused-it-${run}-${++phone}`)); if (phone === 1) await signIn(session); });
  afterAll(() => cancelScheduledSync());

  it('renaming sends the same product id, and the held delivery and sale follow', async () => {
    const { mine, entry } = await refused(`Garri ${run}`);
    await updateProduct(mine.id, { name: `Garri yellow ${run}` });
    expect((await outbox())[0]!.id).toBe(entry.id); // same Idempotency-Key: a refused request stored nothing
    await settled();
    expect(await stock(mine.id)).toBe(47);
  }, 60_000);

  it('using the existing product moves the delivery and sale to it', async () => {
    const { mine, theirs, entry } = await refused(`Beans ${run}`);
    expect((await planUseExisting(entry.seq!)).ok).toBe(true);
    await moveToExistingProduct(entry.seq!);
    await settled();
    expect(await stock(theirs.id)).toBe(47);
    expect(await shopHas(mine.id)).toBe(false);
  }, 60_000);

  it('throwing it away sends a record the server accepts, and leaves the shop as it was', async () => {
    const { mine, theirs, entry } = await refused(`Yam ${run}`);
    await discardRejected(entry.seq!);
    expect((await outbox()).map((o) => o.mutation?.kind)).toEqual(['audit.record']);
    await settled();
    expect(await shopHas(mine.id)).toBe(false);
    expect((await stock(theirs.id)) ?? 0).toBe(0);
  }, 60_000);

  it('a bulk add keeps the accepted products and refuses only the taken name', async () => {
    const theirs = await already(product(`Rice ${run}`));
    const good = product(`Ogi ${run}`);
    const taken = product(`Rice ${run}`);
    await createProducts([good, taken]);
    await syncNow();
    expect(await shopHas(good.id)).toBe(true);
    const left = await outbox();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ status: 'rejected', mutation: { kind: 'product.create', productId: taken.id }, refusal: { existingProductId: theirs.id } });
  }, 60_000);

  it('a taken code is refused and the product kept; a new code sends it', async () => {
    await already(product(`Palm oil ${run}`, `C-${run}`));
    const mine = product(`Red oil ${run}`, `C-${run}`);
    await createProduct(mine);
    await recordStockIn({ product: mine, unit: mine.units[0]!, qty: 4 });
    await syncNow();
    expect((await outbox()).map((o) => o.status)).toEqual(['rejected', 'pending']);
    await updateProduct(mine.id, { sku: `D-${run}` });
    await settled();
    expect(await stock(mine.id)).toBe(4);
  }, 60_000);

  it('two tabs renewing together both stay signed in', async () => {
    const tabs = [client, new HttpApiClient(env.CORE_IT_API_URL!)]; // needs Web Locks: a browser, or Node 24
    for (let i = 0; i < 5; i++) await Promise.all(tabs.map((t) => t.refresh()));
    expect(getAuthState()).toBe('active');
    await client.pull(null);
    setSession(null);
  }, 60_000);
});
