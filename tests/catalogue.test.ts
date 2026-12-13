import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { MockApiClient, MockServer, demoSession } from '@/lib/api/mock/server';
import { setApi } from '@/lib/api';
import { setSession } from '@/lib/auth/session';
import { LocalDb, setDb } from '@/lib/db/local-db';
import { setNetworkSim } from '@/lib/api/mock/network';
import { catalogueTemplates, seedTemplates } from '@/lib/api/mock/seed';
import { getCatalogueTemplates } from '@/lib/catalogue';
import { alreadyStocked, productFromTemplate } from '@/lib/domain/products';
import { createProducts, retryRejected } from '@/lib/sync/actions';
import { db } from '@/lib/db/local-db';
import { HttpApiClient, PENDING_ENDPOINTS } from '@/lib/api/http-client';
import { PRODUCTS_BULK_MAX } from '@/lib/api/contract';
import { pullChanges, pushOutbox, cancelScheduledSync } from '@/lib/sync/engine';
import { loadLocalView } from '@/lib/sync/local-stock';
import type { CatalogueTemplate } from '@/lib/api/contract';

let n = 0;
let server: MockServer;
beforeEach(() => {
  cancelScheduledSync(); // no stray debounced sync from a previous test
  server = new MockServer(`cat-server-${++n}`);
  setSession(demoSession('owner'));
  setApi(new MockApiClient({ getSession: () => demoSession('owner'), getRole: () => 'owner' }, server));
  setNetworkSim({ offline: false, latencyMs: 0, failRate: 0 });
  setDb(new LocalDb(`cat-device-${n}`));
});

describe('catalogue picker (FE-07)', () => {
  const garri = catalogueTemplates().find((t) => t.key === 'garri-white')!;
  let i = 0;
  const newId = () => `u${++i}`;

  it('turns a template into a product with the price on the usual sale unit', () => {
    const p = productFromTemplate(garri, { id: 'p1', newId, now: 'now', priceMinor: 35000 });
    expect(p).toMatchObject({ id: 'p1', name: 'Garri (white)', category: 'Grains & flour', reorderLevelBase: 0 });
    expect(p.units.filter((u) => u.isDefaultSale)).toEqual([expect.objectContaining({ name: 'cup', sellPriceMinor: 35000, productId: 'p1' })]);
    expect(p.units.filter((u) => u.isBase).map((u) => u.name)).toEqual(['kg']);
    expect(new Set(p.units.map((u) => u.id)).size).toBe(p.units.length);
  });

  it('falls back to the base unit as default when the template has none', () => {
    const t: CatalogueTemplate = { key: 'x', name: 'X', category: 'C', units: [{ name: 'piece', factor: 1, isBase: true, isDefaultSale: false, allowFraction: false }, { name: 'box', factor: 10, isBase: false, isDefaultSale: false, allowFraction: false }] };
    const p = productFromTemplate(t, { id: 'p', newId, now: 'now' });
    expect(p.units.find((u) => u.isDefaultSale)?.name).toBe('piece');
    expect(p.units.every((u) => u.sellPriceMinor == null)).toBe(true);
  });

  it('marks templates the shop already has', () => {
    const marked = alreadyStocked(catalogueTemplates(), [{ name: 'garri (white) ' }, { name: 'Yam (tuber)', deletedAt: 'x' }]);
    expect([...marked]).toEqual(['garri-white']);
  });

  it('keeps templates on the phone for offline use', async () => {
    const first = await getCatalogueTemplates();
    expect(first.fromCache).toBe(false);
    setNetworkSim({ offline: true });
    const second = await getCatalogueTemplates();
    expect(second.fromCache).toBe(true);
    expect(second.templates).toHaveLength(first.templates.length);
  });

  it('fails offline when nothing was cached yet', async () => {
    setNetworkSim({ offline: true });
    await expect(getCatalogueTemplates()).rejects.toThrow();
  });

  it('bulk-adds picked items and syncs them', async () => {
    await pullChanges();
    const picks = catalogueTemplates().slice(0, 3).map((t, k) => productFromTemplate({ ...t, name: `${t.name} (new ${k})` }, { id: `bulk-${k}`, newId, now: new Date().toISOString(), priceMinor: 1000 }));
    await createProducts(picks);
    expect((await loadLocalView()).products.filter((p) => p.id.startsWith('bulk-'))).toHaveLength(3);
    await pushOutbox();
    expect((await server.pull(null, 'owner')).products.filter((p) => p.id.startsWith('bulk-'))).toHaveLength(3);
  });
});

// ---------- FE-07.1 (DEF-011): the proposed catalogue ----------

describe('proposed catalogue (FE-07.1, DEF-011)', () => {
  it('has at least 30 items, unique keys and names', () => {
    const t = catalogueTemplates();
    expect(t.length).toBeGreaterThanOrEqual(30);
    expect(new Set(t.map((x) => x.key)).size).toBe(t.length);
    expect(new Set(t.map((x) => x.name.toLowerCase())).size).toBe(t.length);
  });

  it.each(catalogueTemplates().map((t) => [t.key, t] as const))('%s: exactly one base unit (size 1) and one default sale unit; positive sizes; unique unit names', (_k, t) => {
    expect(t.units.filter((u) => u.isBase)).toHaveLength(1);
    expect(t.units.find((u) => u.isBase)!.factor).toBe(1);
    expect(t.units.filter((u) => u.isDefaultSale)).toHaveLength(1);
    for (const u of t.units) expect(u.factor, u.name).toBeGreaterThan(0);
    expect(new Set(t.units.map((u) => u.name)).size).toBe(t.units.length);
  });

  it('is generated from docs/PROPOSED_CATALOGUE.md (the generated file matches the document)', async () => {
    const { readFileSync } = await import('node:fs');
    // @ts-expect-error: plain ES module without types
    const { parseCatalogue, render, DOC, OUT } = await import('../scripts/catalogue.mjs');
    const fromDoc = parseCatalogue(readFileSync(DOC, 'utf8'));
    expect(catalogueTemplates()).toEqual(fromDoc);
    expect(readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n')).toBe(render(fromDoc));
  });

  it('keeps the demo shop\'s 18 products exactly as catalogue items (same name, category and units)', () => {
    const byKey = new Map(catalogueTemplates().map((t) => [t.key, t]));
    for (const s of seedTemplates()) expect(byKey.get(s.key), s.key).toEqual(s);
  });

  it('refuses a malformed catalogue row', async () => {
    // @ts-expect-error: plain ES module without types
    const { parseCatalogue } = await import('../scripts/catalogue.mjs');
    const doc = (row: string) => `<!-- catalogue:start -->\n| Key | Name | Category | Units | To confirm |\n|---|---|---|---|---|\n${row}\n<!-- catalogue:end -->`;
    expect(() => parseCatalogue(doc('| k | N | C | kg=one base sale | |'))).toThrow(/bad unit/);
    expect(() => parseCatalogue(doc('| k | N | C | | |'))).toThrow(/required/);
  });
});

// ---------- FE-07.2 (DEF-011): one bulk change, not one per product ----------

describe('bulk add as one products.createMany change (FE-07.2, pending POST /products/bulk)', () => {
  const pick = (count: number, prefix: string) => {
    const all = catalogueTemplates();
    return Array.from({ length: count }, (_, k) => {
      const t = all[k % all.length];
      return productFromTemplate({ ...t, name: `${t.name} #${prefix}${k}` }, { id: `${prefix}-${k}`, newId: () => `${prefix}-u${k}-${Math.random()}`, now: new Date().toISOString(), priceMinor: 1000 });
    });
  };

  it('30 picked products are queued as ONE change and reach the shop in one request', async () => {
    await pullChanges();
    const products = pick(30, 'b30');
    await createProducts(products);
    const out = await db().outbox.toArray();
    expect(out).toHaveLength(1);
    expect(out[0].mutation).toMatchObject({ kind: 'products.createMany' });
    expect(out[0].mutation?.kind === 'products.createMany' && out[0].mutation.products.map((p) => p.id)).toEqual(products.map((p) => p.id));
    expect((await loadLocalView()).products.filter((p) => p.id.startsWith('b30-'))).toHaveLength(30); // usable at once, offline too
    await pushOutbox();
    expect((await db().outbox.toArray()).map((o) => o.status)).toEqual(['acked']);
    expect((await server.pull(null, 'owner')).products.filter((p) => p.id.startsWith('b30-'))).toHaveLength(30);
  });

  it(`more than ${PRODUCTS_BULK_MAX} are split into changes of at most ${PRODUCTS_BULK_MAX}`, async () => {
    await createProducts(pick(PRODUCTS_BULK_MAX + 5, 'b105'));
    const sizes = (await db().outbox.toArray()).map((o) => (o.mutation?.kind === 'products.createMany' ? o.mutation.products.length : 0));
    expect(sizes).toEqual([PRODUCTS_BULK_MAX, 5]);
  });

  it('a refused batch removes all its products from the phone; "Try again" puts them all back', async () => {
    await pullChanges();
    const products = pick(3, 'bad');
    products[1] = { ...products[1], units: products[1].units.map((u) => ({ ...u, isBase: false })) }; // invalid: no base unit
    await createProducts(products);
    await pushOutbox();
    const [entry] = await db().outbox.toArray();
    expect(entry.status).toBe('rejected');
    expect((await loadLocalView()).products.filter((p) => p.id.startsWith('bad-'))).toHaveLength(0);
    expect((await server.pull(null, 'owner')).products.filter((p) => p.id.startsWith('bad-'))).toHaveLength(0); // all or nothing
    await retryRejected(entry.seq!);
    expect((await db().products.toArray()).filter((p) => p.id.startsWith('bad-'))).toHaveLength(3);
  });

  it('the demo backend refuses an empty or oversized batch, and takes a known id as the same product', async () => {
    await expect(server.applyMutation('m-empty', { kind: 'products.createMany', products: [] }, 'owner')).rejects.toMatchObject({ status: 400 });
    await expect(server.applyMutation('m-big', { kind: 'products.createMany', products: pick(PRODUCTS_BULK_MAX + 1, 'big') }, 'owner')).rejects.toMatchObject({ status: 400 });
    const two = pick(2, 'twice');
    await server.applyMutation('m-1', { kind: 'products.createMany', products: two }, 'owner');
    await server.applyMutation('m-2', { kind: 'products.createMany', products: two }, 'owner');
    expect((await server.pull(null, 'owner')).products.filter((p) => p.id.startsWith('twice-'))).toHaveLength(2);
    await expect(server.applyMutation('m-att', { kind: 'products.createMany', products: pick(1, 'att') }, 'attendant')).rejects.toMatchObject({ status: 403 });
  });

  it('the real-backend client sends one POST /products/bulk with the change id as Idempotency-Key; a refused item refuses the change', async () => {
    const calls: Array<{ url: string; method?: string; body?: unknown; key?: string | null }> = [];
    let reply: unknown = { created: ['h-0', 'h-1'], rejected: [] };
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      calls.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined, key: new Headers(init.headers).get('Idempotency-Key') });
      return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    try {
      setSession({ ...demoSession('owner'), accessToken: 'tok', refreshToken: 'ref', expiresAt: Date.now() + 600_000 });
      const client = new HttpApiClient('https://api.example.test');
      const products = pick(2, 'h');
      await client.applyMutation('mut-1', { kind: 'products.createMany', products });
      const bulk = calls.filter((c) => c.url.endsWith('/products/bulk'));
      expect(bulk, JSON.stringify(calls.map((c) => c.url))).toHaveLength(1); // one request for both products
      expect(calls.some((c) => c.url.endsWith('/products'))).toBe(false); // never one POST /products per product
      expect(bulk[0]).toEqual({ url: 'https://api.example.test/products/bulk', method: 'POST', key: 'mut-1', body: { products: JSON.parse(JSON.stringify(products)) } });
      reply = { created: ['h-0'], rejected: [{ id: 'h-1', code: 'invalid', message: 'Bad unit' }] };
      await expect(client.applyMutation('mut-2', { kind: 'products.createMany', products })).rejects.toMatchObject({ status: 422 });
      expect(PENDING_ENDPOINTS).toContain('POST /products/bulk');
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

// ---------- FE-07.3 (DEF-011): start from an empty shop (demo tools) ----------

describe('"Start from an empty shop" in the demo tools (FE-07.3)', () => {
  it('empties the demo shop (no products, stock or history) so every catalogue item can be picked; 30 then go in one change', async () => {
    expect((await server.pull(null, 'owner')).products.length).toBeGreaterThan(0);
    await server.startEmpty();
    const empty = await server.pull(null, 'owner');
    expect(empty.products).toEqual([]);
    expect(empty.stock).toEqual([]);
    expect(empty.batches).toEqual([]);
    expect(empty.users.length).toBeGreaterThan(0); // the shop's people are kept
    expect(alreadyStocked(catalogueTemplates(), empty.products).size).toBe(0); // nothing shows as "Already added"

    await pullChanges();
    const now = new Date().toISOString();
    let k = 0;
    const thirty = catalogueTemplates().slice(0, 30).map((t) => productFromTemplate(t, { id: `empty-${t.key}`, newId: () => `eu${++k}`, now, priceMinor: 500 }));
    await createProducts(thirty);
    expect(await db().outbox.count()).toBe(1);
    await pushOutbox();
    expect((await server.pull(null, 'owner')).products).toHaveLength(30);
  });
});
