import 'fake-indexeddb/auto'; // must load before Dexie
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpApiClient } from '@/lib/api/http-client';
import { setApi } from '@/lib/api';
import type { ProductWithUnits } from '@/lib/api/contract';
import { discardUnsent, signIn } from '@/lib/auth/account';
import { getSession } from '@/lib/auth/session';
import { db, LocalDb, setDb } from '@/lib/db/local-db';
import { createProduct, createProducts, recordSale } from '@/lib/sync/actions';
import { cancelScheduledSync, getSyncStatus, syncNow } from '@/lib/sync/engine';

/**
 * OPT-IN REAL-BACKEND TEST: discard records against the limits of backend PR #15 (500 items, 128 KiB, 20 a day for
 * one phone). Same variables and safety rules as core-loop.staging.test.ts. Needs the default daily limits.
 */
const env = process.env;
const CONFIRM = 'I_UNDERSTAND_THIS_REGISTERS_A_TEST_SHOP';
const configured = !!env.CORE_IT_API_URL && env.CORE_IT_CONFIRM === CONFIRM && !!env.CORE_IT_EMAIL_DOMAIN;
const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

describe.skipIf(!configured)('discard records against a real backend (opt-in)', () => {
  const client = new HttpApiClient(env.CORE_IT_API_URL ?? '');
  const product = (name: string): ProductWithUnits => {
    const id = randomUUID();
    return { id, name, category: 'Grains', reorderLevelBase: 0, isFavourite: false, updatedAt: new Date().toISOString(), units: [{ id: randomUUID(), productId: id, name: 'kg', factor: 1, isBase: true, sellPriceMinor: 10_000, isDefaultSale: true, allowFraction: true }] };
  };
  const rice = product(`Rice ${run}`);
  const discard = () => discardUnsent({ ofUserId: getSession()!.user.id });
  const outbox = () => db().outbox.orderBy('seq').toArray();
  let made = 0;

  beforeAll(async () => {
    setApi(client);
    setDb(new LocalDb(`discard-it-${run}`));
    await signIn(await client.register({ businessName: `CORE IT TEST discard ${run}`, currency: 'NGN', timezone: 'Africa/Lagos', ownerName: `Owner ${run}`, email: `discard-${run}@${env.CORE_IT_EMAIL_DOMAIN}`, password: `Tz${randomUUID().replace(/-/g, '').slice(0, 18)}!q` }));
    await createProduct(rice);
    await syncNow();
  }, 60_000);
  afterAll(() => cancelScheduledSync());

  it('a long discard and a bulk add are accepted', async () => {
    const event = await recordSale(rice, rice.units[0]!, 1);
    const { seq: _seq, ...rest } = (await outbox()).find((o) => o.id === event.id)!;
    await db().outbox.bulkAdd(Array.from({ length: 1100 }, () => { const id = randomUUID(); return { ...rest, id, event: { ...rest.event!, id } }; }));
    await createProducts([product(`Beans ${run}`), product(`Ogi ${run}`)]);
    const records = await discard();
    made += records.length;
    expect(records.length).toBeGreaterThanOrEqual(3);
    await syncNow();
    expect(getSyncStatus().lastError ?? null).toBeNull();
    expect(await outbox()).toHaveLength(0);
    const log = await client.listAudit({ page: 1, pageSize: 50 });
    expect(JSON.stringify(log)).toContain('device.changes_discarded');
  }, 60_000);

  it('past the daily limit the record waits, and a sale made after it still arrives', async () => {
    for (; made < 21; made++) { await recordSale(rice, rice.units[0]!, 1); await discard(); }
    const sale = await recordSale(rice, rice.units[0]!, 3);
    await syncNow();
    expect(getSyncStatus()).toMatchObject({ phase: 'idle' });
    const left = await outbox();
    expect(left.map((o) => [o.mutation?.kind, o.status])).toEqual([['audit.record', 'pending']]);
    expect(left[0]!.notBefore).toBeGreaterThan(Date.now());
    expect((await client.pushEvents({ deviceId: sale.deviceId, events: [sale] })).duplicates).toContain(sale.id);
  }, 60_000);
});
