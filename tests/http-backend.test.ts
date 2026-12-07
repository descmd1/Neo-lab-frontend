import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { setApi } from '@/lib/api';
import { HttpApiClient } from '@/lib/api/http-client';
import type { ProductWithUnits } from '@/lib/api/contract';
import { __simulateRestartForTests, getRefreshStore, setSession } from '@/lib/auth/session';
import { LocalDb, db, setDb } from '@/lib/db/local-db';
import { uuid } from '@/lib/domain/ids';
import { pullChanges, pushOutbox } from '@/lib/sync/engine';
import { createProduct, recordSale, recordStockIn } from '@/lib/sync/actions';
import { loadLocalView } from '@/lib/sync/local-stock';

/**
 * Opt-in end-to-end test of the PWA's sync engine against the REAL Nest.js backend (skipped unless both
 * variables are set; not part of the frontend's local evidence).
 *   E2E_API_URL=http://localhost:3000 E2E_REGISTRATION_CODE=reg.xxx npx vitest run tests/http-backend.test.ts
 * The registration code comes from `pnpm operator registration-invite create` in the backend.
 */
const URL = process.env.E2E_API_URL;
const CODE = process.env.E2E_REGISTRATION_CODE;

describe.skipIf(!URL || !CODE)('PWA ↔ real backend', () => {
  it('registers, creates a product, syncs deliveries and sales across two phones, flags an oversell', async () => {
    const client = new HttpApiClient(URL!);
    setApi(client);

    const session = await client.register({
      registrationCode: CODE!, businessName: 'E2E Foods', currency: 'NGN', timezone: 'Africa/Lagos',
      ownerName: 'Ngozi', email: `e2e+${Date.now()}@example.com`, password: 'a long test password 42',
    });
    setSession(session);
    expect(session.business.currency).toBe('NGN');
    expect(session.permissions).toContain('cost.view');

    // phone A: create a product offline-style (outbox), then sync
    const A = new LocalDb(`e2e-A-${Date.now()}`);
    setDb(A);
    const pid = uuid();
    const kg = uuid();
    const product: ProductWithUnits = {
      id: pid, name: 'Rice (local)', category: 'Grains & flour', reorderLevelBase: 5, isFavourite: true, updatedAt: new Date().toISOString(),
      units: [{ id: kg, productId: pid, name: 'kg', factor: 1, isBase: true, sellPriceMinor: 170000, isDefaultSale: true, allowFraction: true }],
    };
    await createProduct(product);
    await pushOutbox();
    await pullChanges();
    let view = await loadLocalView();
    const rice = view.products.find((p) => p.id === pid)!;
    expect(rice.name).toBe('Rice (local)');

    await recordStockIn({ product: rice, unit: rice.units[0], qty: 10, costPerUnitMinor: 145000 });
    await recordSale(rice, rice.units[0], 3);
    await pushOutbox();
    await pullChanges();
    expect(await db().outbox.count()).toBe(0);
    view = await loadLocalView();
    expect(view.levels.get(pid)!.qtyOnHandBase).toBe(7);
    expect(view.levels.get(pid)!.valueMinor).toBe(7 * 145000);

    // phone B pulls the same business
    const B = new LocalDb(`e2e-B-${Date.now()}`);
    setDb(B);
    await pullChanges();
    expect((await loadLocalView()).levels.get(pid)!.qtyOnHandBase).toBe(7);

    // both phones sell 5 while "offline" (nothing pushed yet), then sync
    await recordSale(rice, rice.units[0], 5);
    setDb(A);
    await recordSale(rice, rice.units[0], 5);
    await pushOutbox();
    setDb(B);
    await pushOutbox();
    await pullChanges();
    view = await loadLocalView();
    expect(view.levels.get(pid)!.qtyOnHandBase).toBe(-3); // both sales kept
    const conflicts = await db().conflicts.toArray();
    expect(conflicts.some((c) => c.kind === 'negative_stock' && c.status === 'open')).toBe(true);

    // no access token in memory (as after an app restart) → refreshed transparently, once (single-use refresh token)
    __simulateRestartForTests();
    const before = getRefreshStore().get();
    const today = new Date().toISOString().slice(0, 10);
    const report = await client.getReportSummary({ from: today, to: today });
    expect(report.salesCount).toBe(3);
    expect(getRefreshStore().get()).not.toBe(before);
  }, 60_000);
});
