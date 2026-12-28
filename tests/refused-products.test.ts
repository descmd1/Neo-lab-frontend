import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setApi } from '@/lib/api';
import { HttpApiClient } from '@/lib/api/http-client';
import { NetworkError, type ProductWithUnits, type PullResponse, type Session, type StockEvent } from '@/lib/api/contract';
import { getAuthState, setSession } from '@/lib/auth/session';
import { LocalDb, db, setDb } from '@/lib/db/local-db';
import { createProduct, createProducts, deleteProduct, recordAdjustment, recordSale, recordStockIn, replaceUnits, retryRejected, submitCount, updateProduct } from '@/lib/sync/actions';
import { applyPull, cancelScheduledSync, pushOutbox } from '@/lib/sync/engine';
import { wipeCachedShopData } from '@/lib/sync/isolation';
import { discardRejected, moveToExistingProduct, planUseExisting, throwAwayList } from '@/lib/sync/refused';

/**
 * A new product the server refuses must never cost the shop the product or the sales recorded for it. Runs the real
 * HTTP client against a small stand-in for the backend that answers as PR #15 documents (FRONTEND_HANDOVER.md §1, §2).
 */
const realFetch = globalThis.fetch;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const session = (over: Partial<Session> = {}) => ({
  accessToken: 'access', refreshToken: 'refresh-1', expiresAt: Date.now() + 3_600_000, timezone: 'Africa/Lagos',
  user: { id: 'u1', name: 'Ngozi', role: 'owner' }, business: { id: 'b1', name: 'Shop', currency: 'NGN' }, ...over,
}) as unknown as Session;
const product = (id: string, name: string, units: Array<[string, number]> = [['cup', 1], ['bag', 40]]): ProductWithUnits => ({
  id, name, category: 'Grains', reorderLevelBase: 0, isFavourite: false, updatedAt: '2026-12-01T00:00:00.000Z',
  units: units.map(([n, factor]) => ({ id: `${id}-${n}`, productId: id, name: n, factor, isBase: factor === 1, sellPriceMinor: 100 * factor, isDefaultSale: factor === 1, allowFraction: true })),
});
const pull = (over: Partial<PullResponse> = {}): PullResponse => ({
  cursor: '1', serverTime: new Date().toISOString(), full: true, products: [], stock: [], batches: [], conflicts: [], suppliers: [], purchaseOrders: [], users: [], ...over,
}) as PullResponse;

let shop: Map<string, ProductWithUnits>;
let sales: StockEvent[];
let calls: Array<{ method: string; path: string; key: string | null; body: any }>;
let intercept: ((path: string) => Response | undefined) | undefined;
let n = 0;

beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
  shop = new Map([['shop-rice', product('shop-rice', 'Rice')]]);
  sales = []; calls = []; intercept = undefined;
  const holder = (name: string) => [...shop.values()].find((p) => p.name.toLowerCase() === name.toLowerCase());
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const path = String(url).replace('http://api.test', '');
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init.method!, path, key: new Headers(init.headers).get('Idempotency-Key'), body });
    const special = intercept?.(path);
    if (special) return special;
    if (path === '/products') {
      const h = holder(body.name);
      if (h) { const message = 'A product with this name already exists.'; return json(409, { code: 'conflict', message, details: [{ field: 'name', rule: 'duplicate_name', message, existingProductId: h.id }] }); }
      shop.set(body.id, body);
      return new Response(null, { status: 204 });
    }
    if (path === '/products/bulk') {
      const res = { created: [] as string[], rejected: [] as unknown[] };
      for (const p of body.products as ProductWithUnits[]) {
        const h = holder(p.name);
        if (h && !shop.has(p.id)) res.rejected.push({ id: p.id, code: 'duplicate_name', message: `A product called "${p.name}" already exists.`, existingProductId: h.id });
        else { shop.set(p.id, p); res.created.push(p.id); }
      }
      return json(200, res);
    }
    if (path === '/sync/events') {
      const res = { accepted: [] as string[], duplicates: [] as string[], rejected: [] as unknown[] };
      for (const e of body.events as StockEvent[]) {
        if (!shop.has(e.productId)) res.rejected.push({ id: e.id, code: 'unknown_product', message: 'Product does not exist on the server.' });
        else { sales.push(e); res.accepted.push(e.id); }
      }
      return json(200, res);
    }
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  setDb(new LocalDb(`refused-${++n}`));
  setSession(session());
  setApi(new HttpApiClient('http://api.test', { renewRetryDelaysMs: [] }));
});
afterEach(() => { cancelScheduledSync(); globalThis.fetch = realFetch; setSession(null); vi.unstubAllGlobals(); });

const outbox = async () => (await db().outbox.orderBy('seq').toArray()).map((o) => [o.mutation?.kind ?? o.event!.type, o.status]);
const refused = async () => (await db().outbox.where('status').equals('rejected').toArray())[0]!;
/** "Rice" created on the phone with a sale and a delivery, while the shop already has a "Rice". */
async function refusedRice(units?: Array<[string, number]>) {
  const rice = product('new-rice', 'Rice', units);
  await createProduct(rice);
  const sale = await recordSale(rice, rice.units[0]!, 3);
  await recordStockIn({ product: rice, unit: rice.units.at(-1)!, qty: 2 });
  await pushOutbox();
  return { rice, sale };
}

describe('a refused new product is kept, with everything recorded for it', () => {
  it('stays on the phone; its sales are held, not sent to be refused; other products carry on', async () => {
    const beans = product('beans', 'Beans');
    shop.set('beans', beans);
    const rice = product('new-rice', 'Rice');
    await createProduct(rice);
    await recordSale(rice, rice.units[0]!, 3);
    await recordSale(beans, beans.units[0]!, 1);
    await pushOutbox();
    expect(await db().products.get('new-rice')).toMatchObject({ name: 'Rice' });
    expect(await outbox()).toEqual([['product.create', 'rejected'], ['sale', 'pending'], ['sale', 'acked']]);
    expect((await refused()).refusal).toEqual({ code: 'conflict', rule: 'duplicate_name', existingProductId: 'shop-rice' });
    expect(sales.map((e) => e.productId)).toEqual(['beans']);
  });

  it('survives a full pull, a delta pull, and a sign-out that wipes the cached shop data', async () => {
    await refusedRice();
    await applyPull(pull({ products: [...shop.values()] }));
    await applyPull(pull({ full: false }));
    expect(await db().products.get('new-rice')).toBeDefined();
    await replaceUnits('new-rice', product('new-rice', 'Rice', [['cup', 1], ['tin', 4]]).units);
    await wipeCachedShopData();
    await applyPull(pull({ products: [...shop.values()] }));
    expect((await db().products.get('new-rice'))!.units.map((u) => u.name)).toEqual(['cup', 'tin']); // as last edited
    expect(await db().products.count()).toBe(2);
  });

  it('products still waiting in a bulk add survive a full pull', async () => {
    await createProducts([product('a', 'A'), product('b', 'B')]);
    await applyPull(pull());
    expect((await db().products.toArray()).map((p) => p.id).sort()).toEqual(['a', 'b']);
  });

  it("another person's waiting product is not shown to whoever signs in next", async () => {
    await refusedRice();
    setSession(session({ user: { id: 'u2', name: 'Bola', role: 'owner' } as Session['user'] }));
    await wipeCachedShopData();
    await applyPull(pull());
    expect(await db().products.count()).toBe(0);
  });
});

describe('way out 1: rename and send again', () => {
  it('keeps the product id and key, and the held sales follow in order', async () => {
    const { rice, sale } = await refusedRice();
    await updateProduct(rice.id, { name: 'Rice (local)' });
    await pushOutbox();
    const creates = calls.filter((c) => c.path === '/products');
    expect(creates.map((c) => [c.body.id, c.body.name])).toEqual([['new-rice', 'Rice'], ['new-rice', 'Rice (local)']]);
    expect(creates[0]!.key).toBe(creates[1]!.key);
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    expect(sales.map((e) => [e.type, e.productId])).toEqual([['sale', 'new-rice'], ['stock_in', 'new-rice']]);
    expect(sales[0]!.id).toBe(sale.id);
  });

  it('an edit queued before the refusal never overwrites the new name', async () => {
    const rice = product('new-rice', 'Rice');
    await createProduct(rice);
    await updateProduct(rice.id, { name: 'Rice old edit', category: 'Food' });
    await pushOutbox();
    await updateProduct(rice.id, { name: 'Rice final' });
    await pushOutbox();
    expect(shop.get('new-rice')).toMatchObject({ name: 'Rice final', category: 'Food' });
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(0);
  });

  it('a creation whose answer was lost is sent again unchanged; the edit goes after it', async () => {
    const yam = product('yam', 'Yam');
    await createProduct(yam);
    intercept = (p) => (p === '/products' ? json(503, {}) : undefined);
    await expect(pushOutbox()).rejects.toBeInstanceOf(NetworkError);
    await updateProduct('yam', { name: 'Yam (big)' });
    intercept = undefined;
    await pushOutbox();
    expect(calls.map((c) => [c.method, c.path, c.body.name])).toEqual([['POST', '/products', 'Yam'], ['POST', '/products', 'Yam'], ['PATCH', '/products/yam', 'Yam (big)']]);
    expect(calls[0]!.key).toBe(calls[1]!.key);
  });

  it('"Try again" with the name still taken loses nothing', async () => {
    await refusedRice();
    await retryRejected((await refused()).seq!);
    await pushOutbox();
    expect(await outbox()).toEqual([['product.create', 'rejected'], ['sale', 'pending'], ['stock_in', 'pending']]);
  });

  it('deleting it is pointed to the Sync screen, where its sales are shown first', async () => {
    await refusedRice();
    await expect(deleteProduct('new-rice')).rejects.toThrow('Open Sync');
  });
});

describe('a bulk add is settled product by product', () => {
  it('accepts the good ones and makes each refused one a change of its own', async () => {
    const ps = [product('a', 'A'), product('r2', 'rice'), product('c', 'C')];
    await createProducts(ps);
    await recordSale(ps[1]!, ps[1]!.units[0]!, 2);
    await recordSale(ps[2]!, ps[2]!.units[0]!, 1);
    await pushOutbox();
    expect(await outbox()).toEqual([['products.createMany', 'acked'], ['sale', 'pending'], ['sale', 'acked'], ['product.create', 'rejected']]);
    expect((await refused()).refusal).toMatchObject({ rule: 'duplicate_name', existingProductId: 'shop-rice' });
    expect(await db().products.count()).toBe(3);
    await updateProduct('r2', { name: 'Rice 2' });
    await pushOutbox();
    expect(sales.map((e) => e.productId)).toEqual(['c', 'r2']);
  });
});

describe('way out 2: use the product the shop already has', () => {
  it('moves sales and deliveries to it with its own units, drops the creation, and keeps event ids', async () => {
    const { sale } = await refusedRice();
    await applyPull(pull({ products: [...shop.values()] }));
    const seq = (await refused()).seq!;
    expect(await planUseExisting(seq)).toMatchObject({ ok: true, existing: { id: 'shop-rice' }, recount: [] });
    await moveToExistingProduct(seq);
    await pushOutbox();
    expect(sales.map((e) => [e.type, e.productId, (e.payload as any).unitId, (e.payload as any).qtyBase])).toEqual([
      ['sale', 'shop-rice', 'shop-rice-cup', 3], ['stock_in', 'shop-rice', 'shop-rice-bag', 80],
    ]);
    expect(sales[0]!.id).toBe(sale.id);
    expect(await db().products.get('new-rice')).toBeUndefined();
    expect(calls.filter((c) => c.path === '/products')).toHaveLength(1);
  });

  it('never carries a stock count over: it is listed, dropped and recorded', async () => {
    await refusedRice();
    await applyPull(pull({ products: [...shop.values()] }));
    await submitCount({ id: 'cs', scope: 'partial', status: 'counting', startedAt: '', userId: 'u1', productIds: [], label: '', lines: { x: { productId: 'new-rice', unitId: 'new-rice-cup', qty: 9, countedBase: 9, countedAt: new Date().toISOString(), expectedBase: 0 } } });
    const seq = (await refused()).seq!;
    const plan = await planUseExisting(seq);
    expect(plan.ok && plan.recount).toHaveLength(1);
    await moveToExistingProduct(seq);
    await pushOutbox();
    expect(sales.some((e) => e.type === 'count')).toBe(false);
    expect((await db().deviceAudit.toArray())[0]!.counts).toEqual({ count: 1 });
  });

  it.each([
    ['a unit of another size', [['cup', 1], ['bag', 50]], 'no unit the same size as "bag"'],
    ['stock kept in another unit', [['kg', 1], ['bag', 40]], 'no unit the same size as "kg"'],
  ] as Array<[string, Array<[string, number]>, string]>)('is not offered with %s', async (_n, units, reason) => {
    await refusedRice(units);
    await applyPull(pull({ products: [...shop.values()] }));
    const seq = (await refused()).seq!;
    const plan = await planUseExisting(seq);
    expect(!plan.ok && plan.reason).toContain(reason);
    await expect(moveToExistingProduct(seq)).rejects.toThrow(reason);
    expect(await outbox()).toHaveLength(3);
  });
});

describe('throwing a refused product away', () => {
  it('lists everything that goes with it, removes it together, and keeps a record', async () => {
    const { rice } = await refusedRice();
    await recordAdjustment(rice.id, 1, 'found');
    const entry = await refused();
    expect(throwAwayList(entry, await db().outbox.toArray())).toHaveLength(4);
    await discardRejected(entry.seq!);
    expect(await outbox()).toEqual([['audit.record', 'pending']]);
    expect(await db().products.get(rice.id)).toBeUndefined();
    const [record] = await db().deviceAudit.toArray();
    expect(record).toMatchObject({ byUserId: 'u1', counts: { 'product.create': 1, sale: 1, stock_in: 1, adjustment: 1 } });
    expect(JSON.stringify(record)).not.toMatch(/cost/i);
    // the only copy of what was lost cannot itself be thrown away
    intercept = (p) => (p === '/audit/device-records' ? json(400, { code: 'validation_failed', message: 'no' }) : undefined);
    await pushOutbox();
    await expect(discardRejected((await refused()).seq!)).rejects.toThrow('kept');
  });
});

describe('a failed token renewal is never a refusal of the change behind it', () => {
  it.each([[429, 'rate_limited'], [404, 'not_found'], [409, 'conflict']])('%i on refresh keeps the product and its sale queued, and the person signed in', async (status, code) => {
    setSession(session({ expiresAt: Date.now() - 1000 }));
    const rice = product('p1', 'Ofada');
    await createProduct(rice);
    await recordSale(rice, rice.units[0]!, 2);
    intercept = (p) => (p === '/auth/refresh' ? json(status, { code, message: 'no' }) : undefined);
    await expect(pushOutbox()).rejects.toBeInstanceOf(NetworkError);
    expect(await outbox()).toEqual([['product.create', 'pending'], ['sale', 'pending']]);
    expect(await db().products.get('p1')).toBeDefined();
    expect(getAuthState()).not.toBe('expired');
  });

  it('429 is asked once, not retried straight away', async () => {
    setSession(session({ expiresAt: Date.now() - 1000 }));
    setApi(new HttpApiClient('http://api.test', { renewRetryDelaysMs: [1, 1] }));
    await createProduct(product('p1', 'Ofada'));
    intercept = (p) => (p === '/auth/refresh' ? json(429, {}) : undefined);
    await expect(pushOutbox()).rejects.toBeInstanceOf(NetworkError);
    expect(calls).toHaveLength(1);
  });

  it('two tabs renewing together each spend a token once, never the same one twice', async () => {
    // Browsers have Web Locks; Node only from version 24, and CI runs an older one. One name, one holder at a time.
    let last: Promise<unknown> = Promise.resolve();
    vi.stubGlobal('navigator', { locks: { request: (_name: string, work: () => Promise<unknown>) => { const mine = last.then(work); last = mine.catch(() => undefined); return mine; } } });
    setSession(session({ expiresAt: Date.now() - 1000 }));
    let valid = 1; let reused = false;
    const answer = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      if (!String(url).endsWith('/auth/refresh')) return answer(url, init);
      const sent = JSON.parse(String(init.body)).refreshToken;
      if (sent !== `refresh-${valid}`) { reused = true; return json(401, { code: 'unauthenticated' }); }
      valid += 1;
      const next = valid;
      await new Promise((r) => setTimeout(r, 20));
      const at = new Date(Date.now() + 900_000).toISOString();
      return json(200, { accessToken: `access-${next}`, accessTokenExpiresAt: at, refreshToken: `refresh-${next}`, refreshTokenExpiresAt: at, deviceId: 'd' });
    }) as typeof fetch;
    const tabs = [new HttpApiClient('http://api.test'), new HttpApiClient('http://api.test')]; // each tab has its own renewer
    await Promise.all(tabs.map((t) => t.refresh()));
    expect(reused).toBe(false);
    expect(getAuthState()).toBe('active');
  });
});
