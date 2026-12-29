import 'fake-indexeddb/auto'; // must load before Dexie
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpApiClient } from '@/lib/api/http-client';
import { setApi } from '@/lib/api';
import type { ProductWithUnits } from '@/lib/api/contract';
import { signIn } from '@/lib/auth/account';
import { db, LocalDb, setDb } from '@/lib/db/local-db';
import { expiredBatches } from '@/lib/domain/attention';
import { addDays, localDate } from '@/lib/domain/dates';
import { reportFigures } from '@/lib/domain/report-figures';
import { createProduct, recordSale, recordStockIn } from '@/lib/sync/actions';
import { cancelScheduledSync, syncNow } from '@/lib/sync/engine';

/**
 * OPT-IN REAL-BACKEND TEST: allowing expired stock, and profit with no known cost. Same variables and safety rules as
 * core-loop.staging.test.ts: skipped unless every variable is set, a controlled backend only, registers its own marked
 * shop and writes only to it.
 */
const env = process.env;
const CONFIRM = 'I_UNDERSTAND_THIS_REGISTERS_A_TEST_SHOP';
const configured = !!env.CORE_IT_API_URL && env.CORE_IT_CONFIRM === CONFIRM && !!env.CORE_IT_EMAIL_DOMAIN;
const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

describe.skipIf(!configured)('expired stock and unknown cost against a real backend (opt-in)', () => {
  const client = new HttpApiClient(env.CORE_IT_API_URL ?? '');
  const today = localDate();
  const product = (name: string): ProductWithUnits => {
    const id = randomUUID();
    return { id, name: `${name} ${run}`, category: 'Fish', reorderLevelBase: 0, isFavourite: false, updatedAt: new Date().toISOString(), units: [{ id: randomUUID(), productId: id, name: 'kg', factor: 1, isBase: true, sellPriceMinor: 100_000, isDefaultSale: true, allowFraction: true }] };
  };
  const openFlags = async () => (await db().conflicts.toArray()).filter((c) => c.status === 'open').map((c) => c.kind);
  const figures = async () => reportFigures(await client.getReportSummary({ from: today, to: today }));

  beforeAll(async () => {
    setApi(client);
    setDb(new LocalDb(`expired-it-${run}`));
    const session = await client.register({ businessName: `CORE IT TEST expired ${run}`, currency: 'NGN', timezone: 'Africa/Lagos', ownerName: `Owner ${run}`, email: `expired-${run}@${env.CORE_IT_EMAIL_DOMAIN}`, password: `Tz${randomUUID().replace(/-/g, '').slice(0, 18)}!q` });
    await signIn(session);
  }, 60_000);
  afterAll(() => cancelScheduledSync());

  it('a sale that needed expired stock is flagged; allowing the delivery clears the flag', async () => {
    const fish = product('Smoked fish');
    await createProduct(fish);
    await recordStockIn({ product: fish, unit: fish.units[0]!, qty: 5, expiryDate: addDays(today, -3) });
    await recordStockIn({ product: fish, unit: fish.units[0]!, qty: 1, expiryDate: addDays(today, 30) });
    await recordSale(fish, fish.units[0]!, 2);
    await syncNow();
    expect(await openFlags()).toEqual(['expired_stock']);

    const all = await client.listBatches(fish.id);
    const [old, ...rest] = expiredBatches(all, today);
    expect(rest).toEqual([]);
    expect(typeof old!.qtyRemainingBase).toBe('number');
    const first = await client.approveExpiredBatch(fish.id, old!.id, 'Checked by hand');
    expect(first).toMatchObject({ batchId: old!.id, note: 'Checked by hand' });
    expect((await client.approveExpiredBatch(fish.id, old!.id)).id).toBe(first.id); // repeating changes nothing
    await syncNow();
    expect(await openFlags()).toEqual([]);
    const [fresh] = await client.listBatches(fish.id).then((b) => b.filter((x) => x.expiryDate! > today));
    if (fresh) await expect(client.approveExpiredBatch(fish.id, fresh.id)).rejects.toMatchObject({ status: 409 });
    await expect(client.approveExpiredBatch(fish.id, randomUUID())).rejects.toMatchObject({ status: 404 });
  }, 60_000);

  it('profit is unknown until a sale has a known cost, and then says how much it covers', async () => {
    expect(await figures()).toMatchObject({ profitMinor: undefined, profitPct: undefined, stockPartly: true });
    const rice = product('Rice');
    await createProduct(rice);
    await recordStockIn({ product: rice, unit: rice.units[0]!, qty: 5, costPerUnitMinor: 60_000 });
    await recordSale(rice, rice.units[0]!, 2);
    await syncNow();
    // 4 kg sold at 1,000 each, of which 2 kg have a known cost of 600 each.
    expect(await figures()).toMatchObject({ profitMinor: 80_000, profitPct: 40, profitCoversPct: 50, stockMinor: 180_000, stockPartly: true });
  }, 60_000);
});
