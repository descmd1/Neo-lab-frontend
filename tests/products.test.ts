import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { MockApiClient, MockServer, demoSession } from '@/lib/api/mock/server';
import { setApi } from '@/lib/api';
import { setSession } from '@/lib/auth/session';
import { LocalDb, setDb, db } from '@/lib/db/local-db';
import { pullChanges, pushOutbox, cancelScheduledSync } from '@/lib/sync/engine';
import { createProduct, deleteProduct, updateProduct } from '@/lib/sync/actions';
import { loadLocalView } from '@/lib/sync/local-stock';
import { setNetworkSim } from '@/lib/api/mock/network';
import { buildProduct, emptyProductForm, matchesProduct, patchFromForm, validateProductForm, formFromProduct } from '@/lib/domain/products';
import { fitWithin } from '@/lib/photo';
import type { Role, Unit } from '@/lib/api/contract';

const units: Unit[] = [{ id: 'u1', productId: '', name: 'pack', factor: 1, isBase: true, sellPriceMinor: 50000, isDefaultSale: true, allowFraction: false }];

describe('product form (FE-06)', () => {
  const others = [{ id: 'a', name: 'Garri (white)' }, { id: 'b', name: 'Old thing', deletedAt: '2026-01-01T00:00:00Z' }];

  it('requires a name and a category, and blocks duplicate names (case-insensitive)', () => {
    expect(validateProductForm(emptyProductForm(), others)).toMatchObject({ name: expect.any(String), category: expect.any(String) });
    expect(validateProductForm({ ...emptyProductForm('Grains'), name: ' garri (WHITE) ' }, others).name).toMatch(/already/);
    expect(validateProductForm({ ...emptyProductForm('Grains'), name: 'Garri (white)' }, others, 'a')).toEqual({});
    expect(validateProductForm({ ...emptyProductForm('Grains'), name: 'Old thing' }, others)).toEqual({}); // deleted names are free
    expect(validateProductForm({ ...emptyProductForm('Grains'), name: 'X', reorderLevel: 'lots' }, others).reorderLevel).toBeDefined();
  });

  it('builds a product and patches only what changed', () => {
    const p = buildProduct({ ...emptyProductForm(' Packaged '), name: ' Milo ', reorderLevel: '1½' }, 'p1', units, 'now');
    expect(p).toMatchObject({ id: 'p1', name: 'Milo', category: 'Packaged', reorderLevelBase: 1.5, sku: undefined });
    expect(p.units[0].productId).toBe('p1');
    expect(patchFromForm(formFromProduct(p), p)).toEqual({});
    expect(patchFromForm({ ...formFromProduct(p), isFavourite: true, sku: 'MILO-400' }, p)).toEqual({ isFavourite: true, sku: 'MILO-400' });
  });

  it('searches by name, category or exact SKU', () => {
    const p = { name: 'Palm oil', category: 'Oils', sku: 'PO-1' };
    expect(matchesProduct(p, 'palm')).toBe(true);
    expect(matchesProduct(p, 'oils')).toBe(true);
    expect(matchesProduct(p, 'po-1')).toBe(true);
    expect(matchesProduct(p, 'po-')).toBe(false);
  });

  it('shrinks photos to fit 480 px without scaling small ones up', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 480, height: 360 });
    expect(fitWithin(1080, 1920)).toEqual({ width: 270, height: 480 });
    expect(fitWithin(300, 200)).toEqual({ width: 300, height: 200 });
  });
});

describe('product create / delete sync (FE-06)', () => {
  let server: MockServer;
  let n = 0;
  let role: Role = 'owner';

  beforeEach(async () => {
    cancelScheduledSync(); // no stray debounced sync from a previous test
    server = new MockServer(`prod-server-${++n}`);
    role = 'owner';
    setSession(demoSession('owner'));
    setApi(new MockApiClient({ getSession: () => demoSession(role), getRole: () => role }, server));
    setNetworkSim({ offline: false, latencyMs: 0, failRate: 0 });
    setDb(new LocalDb(`prod-device-${n}`));
    await pullChanges();
  });

  it('creates offline, shows straight away, reaches the server once', async () => {
    setNetworkSim({ offline: true });
    await createProduct(buildProduct({ ...emptyProductForm('Drinks'), name: 'Malt drink' }, 'new-1', units, new Date().toISOString()));
    expect((await loadLocalView()).products.some((p) => p.id === 'new-1')).toBe(true);
    setNetworkSim({ offline: false });
    await pushOutbox();
    await pushOutbox(); // retry is harmless
    await pullChanges();
    const serverView = await server.pull(null, 'owner');
    expect(serverView.products.filter((p) => p.id === 'new-1')).toHaveLength(1);
    expect((await loadLocalView()).products.find((p) => p.id === 'new-1')?.units[0].productId).toBe('new-1');
  });

  it('edits and soft-deletes; deleted products disappear from lists', async () => {
    const garri = (await loadLocalView()).products.find((p) => p.name.startsWith('Garri'))!;
    await updateProduct(garri.id, { sku: 'GAR-1' });
    await deleteProduct(garri.id);
    expect((await loadLocalView()).products.some((p) => p.id === garri.id)).toBe(false);
    await pushOutbox();
    await pullChanges();
    const onServer = (await server.pull(null, 'owner')).products.find((p) => p.id === garri.id)!;
    expect(onServer.sku).toBe('GAR-1');
    expect(onServer.deletedAt).toBeDefined();
    expect((await loadLocalView()).products.some((p) => p.id === garri.id)).toBe(false);
  });

  it('rejects product creation from an attendant (server enforces)', async () => {
    role = 'attendant';
    await createProduct(buildProduct({ ...emptyProductForm('Drinks'), name: 'Sneaky' }, 'new-2', units, new Date().toISOString()));
    await pushOutbox();
    const entry = (await db().outbox.toArray()).find((o) => o.mutation?.kind === 'product.create');
    expect(entry?.status).toBe('rejected');
  });
});
