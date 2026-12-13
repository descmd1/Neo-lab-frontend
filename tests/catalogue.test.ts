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
import { createProducts } from '@/lib/sync/actions';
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
