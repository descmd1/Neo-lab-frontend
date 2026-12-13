import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it } from 'vitest';
import type { ActivityEntry, ProductWithUnits, StockEvent, Unit } from '@/lib/api/contract';
import { ApiError } from '@/lib/api/contract';
import { activityPage, ActivityQueryError, eventEntry, mutationLogItem, withoutFinancials, type ActivityContext } from '@/lib/activity/entries';
import { project } from '@/lib/domain/projection';
import { setNetworkSim } from '@/lib/api/mock/network';
import { signIn, signOut, discardUnsent } from '@/lib/auth/account';
import { confirmCount, returnCount, sendCountForReview } from '@/lib/counts/review';
import { db } from '@/lib/db/local-db';
import { recordSale, replaceUnits, updateProduct, upsertSupplier } from '@/lib/sync/actions';
import { pullChanges, syncNow } from '@/lib/sync/engine';
import { loadLocalView } from '@/lib/sync/local-stock';
import { acct, loginAs, phone, registerAccountSetup, signInAs, uid } from './audit/account-helpers';

/**
 * FE-18.2 (Batch 4, DEF-007): the activity contract and the demo backend. Owner's decision: activity is shop-wide
 * (attendants see every entry of their shop: who, what, product, quantity, when); financial values only for callers
 * whose effective permissions include cost.view; never another shop; the actor is never replaced by the reader.
 */

// ---------- the pure rules ----------

const kg: Unit = { id: 'u-kg', productId: 'p1', name: 'kg', factor: 1, isBase: true, isDefaultSale: true, allowFraction: true, sellPriceMinor: 120000 };
const product: ProductWithUnits = { id: 'p1', name: 'Garri', category: 'Grains', reorderLevelBase: 0, isFavourite: false, updatedAt: '2026-12-01T00:00:00.000Z', units: [kg] };
const ev = (id: string, type: StockEvent['type'], userId: string, at: string, payload: object) =>
  ({ id, type, businessId: 'b1', productId: 'p1', deviceId: 'd1', userId, occurredAt: at, payload }) as StockEvent;
const events: StockEvent[] = [
  ev('e1', 'stock_in', 'owner', '2026-12-10T08:00:00.000Z', { batchId: 'b1', unitId: 'u-kg', qty: 10, qtyBase: 10, totalCostMinor: 900000 }),
  ev('e2', 'sale', 'att', '2026-12-10T09:00:00.000Z', { unitId: 'u-kg', qty: 2, qtyBase: 2, unitPriceMinor: 120000, totalMinor: 240000 }),
  ev('e3', 'spoilage', 'att', '2026-12-10T10:00:00.000Z', { unitId: 'u-kg', qty: 1, qtyBase: 1, reason: 'spoiled' }),
  ev('e4', 'count', 'mgr', '2026-12-10T11:00:00.000Z', { countSessionId: 'r1', countedByUserId: 'att', expectedBase: 7, countedBase: 6, unitId: 'u-kg', countedQty: 6 }),
];
const ctx: ActivityContext = {
  products: new Map([[product.id, product]]),
  names: new Map([['owner', 'Ngozi'], ['mgr', 'Tunde'], ['att', 'Amaka']]),
  state: project(events),
};
const entries = events.map((e) => eventEntry(e, ctx));
const money = /240000|900000|90000|2400|9000|₦|NGN/;

describe('activity entries: mapping, attribution and money', () => {
  it('maps each event with its actor (from the record), product, quantity and time', () => {
    expect(entries.map((e) => [e.kind, e.userId, e.userName, e.productName, e.qty, e.unitName, e.at])).toEqual([
      ['stock_in', 'owner', 'Ngozi', 'Garri', 10, 'kg', '2026-12-10T08:00:00.000Z'],
      ['sale', 'att', 'Amaka', 'Garri', 2, 'kg', '2026-12-10T09:00:00.000Z'],
      ['spoilage', 'att', 'Amaka', 'Garri', 1, 'kg', '2026-12-10T10:00:00.000Z'],
      ['count', 'mgr', 'Tunde', 'Garri', 6, 'kg', '2026-12-10T11:00:00.000Z'],
    ]);
    expect(entries[3]).toMatchObject({ summary: 'Confirmed a count of 6 kg', countedBy: { id: 'att', name: 'Amaka' } });
  });

  it('carries money only in valueMinor (sale total, delivery cost, spoilage at cost); summaries never contain money', () => {
    expect(entries.map((e) => e.valueMinor)).toEqual([900000, 240000, 90000, undefined]);
    for (const e of entries) expect(e.summary, e.summary).not.toMatch(money);
  });

  it('removes every financial field for callers without cost.view', () => {
    for (const e of entries.map(withoutFinancials)) {
      expect('valueMinor' in e).toBe(false);
      expect(JSON.stringify(e)).not.toMatch(money);
    }
  });

  it('copies no prices or costs from queued changes into the activity record', () => {
    const actor = { userId: 'owner', businessId: 'b1' };
    const items = [
      mutationLogItem('m1', { kind: 'units.replace', productId: 'p1', units: [{ ...kg, sellPriceMinor: 987654 }] }, actor, '2026-12-10T12:00:00.000Z'),
      mutationLogItem('m2', { kind: 'product.update', productId: 'p1', patch: { name: 'Garri (white)', reorderLevelBase: 4 } }, actor, '2026-12-10T12:01:00.000Z'),
      mutationLogItem('m3', { kind: 'po.upsert', purchaseOrder: { id: 'po1', supplierId: 's1', status: 'sent', lines: [{ productId: 'p1', unitId: 'u-kg', qty: 5, expectedCostPerUnitMinor: 987654 }], createdAt: '', updatedAt: '' } }, actor, '2026-12-10T12:02:00.000Z'),
    ];
    expect(items.map((i) => i.summary)).toEqual(['Changed the units', 'Edited the name, reorder level', 'Saved a purchase order (sent)']);
    expect(JSON.stringify(items)).not.toMatch(/987654|9876/);
    expect(items.every((i) => i.userId === 'owner')).toBe(true);
  });
});

describe('activity pages: filters, paging and the cost decision', () => {
  it('filters before paging; pages are newest first, complete and without overlap', () => {
    const all: ActivityEntry[] = [];
    let next: string | undefined;
    do {
      const page = activityPage(entries, { limit: 1, ...(next ? { before: next } : {}) }, true);
      all.push(...page.entries);
      next = page.next;
    } while (next);
    expect(all.map((e) => e.id)).toEqual(['e4', 'e3', 'e2', 'e1']);
    expect(activityPage(entries, { userId: 'att' }, true).entries.map((e) => e.id)).toEqual(['e3', 'e2']);
    expect(activityPage(entries, { type: 'sale' }, true).entries.map((e) => e.id)).toEqual(['e2']);
    expect(activityPage(entries, { productId: 'other' }, true).entries).toEqual([]);
  });

  it('without cost.view every page has no financial fields, but the same entries (shop-wide, nothing hidden)', () => {
    const withCost = activityPage(entries, {}, true).entries;
    const withoutCost = activityPage(entries, {}, false).entries;
    expect(withoutCost.map((e) => e.id)).toEqual(withCost.map((e) => e.id));
    expect(withoutCost.map((e) => e.userId)).toEqual(withCost.map((e) => e.userId));
    expect(withoutCost.some((e) => 'valueMinor' in e)).toBe(false);
    const paged = activityPage(entries, { limit: 2, before: activityPage(entries, { limit: 2 }, false).next }, false).entries;
    expect(paged.some((e) => 'valueMinor' in e)).toBe(false);
  });

  it('refuses a malformed page link or limit', () => {
    expect(() => activityPage(entries, { before: 'not-a-cursor' }, true)).toThrow(ActivityQueryError);
    for (const limit of [0, 201, 1.5]) expect(() => activityPage(entries, { limit }, true)).toThrow(ActivityQueryError);
  });
});

// ---------- the demo backend, through the real mock client ----------

registerAccountSetup();

const activity = async (q = {}) => acct.client.getActivity(q);
const allActivity = async (q: Record<string, unknown> = {}) => {
  const out: ActivityEntry[] = [];
  let next: string | undefined;
  do {
    const page = await acct.client.getActivity({ limit: 200, ...q, ...(next ? { before: next } : {}) });
    out.push(...page.entries);
    next = page.next;
  } while (next);
  return out;
};

describe('demo backend: GET /activity (pending)', () => {
  it('is shop-wide for an attendant (other people\'s entries, with names and quantities) but carries no financial fields', async () => {
    const amaka = await signInAs('attendant');
    const page = await activity({ limit: 50 });
    expect(page.entries.length).toBe(50);
    expect(page.next).toBeDefined();
    expect(page.entries.some((e) => e.userId !== amaka.user.id)).toBe(true); // not only her own
    expect(page.entries.every((e) => e.userName && e.userName !== 'Unknown person')).toBe(true);
    expect(page.entries.some((e) => e.qty != null && e.unitName)).toBe(true);
    expect(JSON.stringify(page)).not.toContain('valueMinor');
  });

  it.each(['owner', 'manager'] as const)('gives a %s financial values, because their effective permissions include cost.view', async (role) => {
    const s = await signInAs(role);
    expect(s.permissions).toContain('cost.view');
    const page = await activity({ limit: 100 });
    expect(page.entries.some((e) => typeof e.valueMinor === 'number')).toBe(true);
  });

  it('hides every financial value from an attendant on each type that has one (sale total, delivery cost, spoilage at cost); same entries otherwise', async () => {
    for (const type of ['sale', 'stock_in', 'spoilage'] as const) {
      await signInAs('owner');
      const asOwner = (await activity({ type, limit: 50 })).entries;
      expect(asOwner.length, type).toBeGreaterThan(0);
      expect(asOwner.some((e) => typeof e.valueMinor === 'number'), type).toBe(true);
      await signInAs('attendant');
      const asAttendant = (await activity({ type, limit: 50 })).entries;
      expect(asAttendant.map((e) => [e.id, e.userId, e.productId, e.qty, e.unitName, e.summary, e.at]), type)
        .toEqual(asOwner.map((e) => [e.id, e.userId, e.productId, e.qty, e.unitName, e.summary, e.at]));
      expect(asAttendant.some((e) => 'valueMinor' in e), type).toBe(false);
    }
  });

  it('keeps the actor: a sale by the attendant reads as hers to the owner, and a product edit by the owner reads as his to her', async () => {
    const amaka = await signInAs('attendant');
    await pullChanges();
    const p = (await loadLocalView()).products[0];
    await recordSale(p, p.units.find((u) => u.isDefaultSale) ?? p.units[0], 1);
    await syncNow();
    const owner = await signInAs('owner');
    await updateProduct(p.id, { isFavourite: !p.isFavourite });
    await syncNow();
    const asOwner = (await activity({ productId: p.id, limit: 10 })).entries;
    expect(asOwner.find((e) => e.kind === 'sale')).toMatchObject({ userId: amaka.user.id, userName: 'Amaka' });
    expect(asOwner.find((e) => e.kind === 'product.update')).toMatchObject({ userId: owner.user.id, userName: 'Ngozi', productId: p.id });
    await signInAs('attendant');
    const asAmaka = (await activity({ productId: p.id, limit: 10 })).entries;
    expect(asAmaka.find((e) => e.kind === 'product.update')).toMatchObject({ userId: owner.user.id, userName: 'Ngozi' });
    expect(asAmaka.find((e) => e.kind === 'sale')).toMatchObject({ userId: amaka.user.id });
    expect(JSON.stringify(asAmaka)).not.toContain('valueMinor');
  });

  it('records every kind of change with its actor: units, supplier, a discard on a shared phone, and a count review', async () => {
    const owner = await signInAs('owner');
    await pullChanges();
    const p = (await loadLocalView()).products[1];
    await replaceUnits(p.id, p.units);
    await upsertSupplier({ id: uid('sup'), name: 'Lagos Wholesale', leadTimeDays: 3, updatedAt: new Date().toISOString() });
    await syncNow();
    // a discard: Amaka's unsent sale thrown away by the manager on the same phone
    const amaka = await signInAs('attendant');
    setNetworkSim({ offline: true });
    const discarded = await recordSale(p, p.units.find((u) => u.isDefaultSale) ?? p.units[0], 1);
    await signOut('keep');
    setNetworkSim({ offline: false });
    const tunde = await signInAs('manager');
    await discardUnsent({ ofUserId: amaka.user.id, ofUserName: 'Amaka' });
    await syncNow();
    // a count sent by Amaka, returned by Tunde
    await signIn(await loginAs('attendant'));
    const countId = uid('count');
    const unit = p.units.find((u) => u.factor === 1) ?? p.units[0];
    const now = new Date().toISOString();
    await db().counts.put({ id: countId, scope: 'partial', status: 'counting', startedAt: now, userId: amaka.user.id, productIds: [p.id], label: 'x', lines: { [p.id]: { productId: p.id, unitId: unit.id, qty: 3, countedBase: 3, countedAt: now, expectedBase: 0 } } });
    await sendCountForReview(countId);
    await syncNow();
    await signInAs('manager');
    await returnCount(countId, 'Recount please');
    const log = await allActivity();
    const byKind = (k: string) => log.filter((e) => e.kind === k);
    expect(byKind('units.replace').find((e) => e.productId === p.id)).toMatchObject({ userId: owner.user.id });
    expect(byKind('supplier.upsert')[0]).toMatchObject({ userId: owner.user.id, summary: 'Saved supplier Lagos Wholesale' });
    expect(byKind('audit.record')[0]).toMatchObject({ userId: tunde.user.id, userName: 'Tunde' });
    expect(byKind('audit.record')[0].summary).toContain("Amaka's");
    expect(byKind('count.submit_for_review')[0]).toMatchObject({ userId: amaka.user.id, productId: p.id });
    expect(byKind('count.return')[0]).toMatchObject({ userId: tunde.user.id });
    expect(log.some((e) => e.id === discarded.id)).toBe(false); // the discarded sale never reached the server
    for (const e of log) expect(e.summary, e.summary).not.toMatch(/₦|NGN/);
  });

  it('a confirmed count names both the confirmer (actor) and the counter', async () => {
    const amaka = await signInAs('attendant');
    await pullChanges();
    const p = (await loadLocalView()).products[2];
    const unit = p.units.find((u) => u.factor === 1) ?? p.units[0];
    const now = new Date().toISOString();
    const countId = uid('count');
    await db().counts.put({ id: countId, scope: 'partial', status: 'counting', startedAt: now, userId: amaka.user.id, productIds: [p.id], label: 'x', lines: { [p.id]: { productId: p.id, unitId: unit.id, qty: 5, countedBase: 5, countedAt: now, expectedBase: 0 } } });
    await sendCountForReview(countId);
    await syncNow();
    const tunde = await signInAs('manager');
    await confirmCount(countId, { acknowledgeChangesSinceCount: true });
    const counts = (await activity({ productId: p.id, type: 'count', limit: 5 })).entries;
    expect(counts[0]).toMatchObject({ userId: tunde.user.id, countedBy: { id: amaka.user.id, name: 'Amaka' } });
  });

  it('filters by person, product and type, and pages without overlap, for an attendant too (no financial fields on any page)', async () => {
    await signInAs('attendant');
    const tunde = (await loginAs('manager')).user;
    const mine = await allActivity({ userId: tunde.id });
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((e) => e.userId === tunde.id)).toBe(true);
    const sales = (await activity({ type: 'sale', limit: 20 })).entries;
    expect(sales.every((e) => e.kind === 'sale')).toBe(true);
    const first = await activity({ limit: 30 });
    const second = await activity({ limit: 30, before: first.next });
    expect(second.entries.length).toBe(30);
    expect(new Set([...first.entries, ...second.entries].map((e) => e.id)).size).toBe(60);
    expect(second.entries[0].at <= first.entries[29].at).toBe(true);
    expect(JSON.stringify([first, second, mine])).not.toContain('valueMinor');
  });

  it('another shop sees only its own activity', async () => {
    const bola = await acct.client.register({ registrationCode: 'PILOT-CODE', ownerName: 'Bola', email: `${uid('bola')}@example.test`, password: 'bola-password', businessName: `Bola ${uid('b')}`, currency: 'NGN', timezone: 'Africa/Lagos' });
    await signIn(bola);
    expect((await activity()).entries).toEqual([]);
    await upsertSupplier({ id: uid('sup'), name: 'Bola Supplies', leadTimeDays: 1, updatedAt: new Date().toISOString() });
    await syncNow();
    expect((await allActivity()).map((e) => [e.kind, e.userId])).toEqual([['supplier.upsert', bola.user.id]]);
    await signInAs('owner');
    expect((await allActivity({ type: 'supplier.upsert' })).some((e) => e.summary.includes('Bola Supplies'))).toBe(false);
  });

  it('keeps the name of someone who has since been deactivated', async () => {
    await signInAs('owner');
    const invite = await acct.client.createInvite('attendant', 'Kemi');
    const kemi = await acct.client.acceptInvite({ code: invite.code, displayName: 'Kemi', phone: phone(), password: 'kemi-password' });
    await signIn(kemi);
    await pullChanges();
    const p = (await loadLocalView()).products[0];
    await recordSale(p, p.units.find((u) => u.isDefaultSale) ?? p.units[0], 1);
    await syncNow();
    await signInAs('owner');
    await acct.client.updateStaff(kemi.user.id, { status: 'deactivated' });
    const hers = await allActivity({ userId: kemi.user.id });
    expect(hers).toEqual([expect.objectContaining({ kind: 'sale', userName: 'Kemi' })]);
  });

  it('refuses a bad page link or limit with 400', async () => {
    await signInAs('owner');
    await expect(activity({ before: 'nope' })).rejects.toMatchObject({ status: 400 });
    await expect(activity({ limit: 500 })).rejects.toBeInstanceOf(ApiError);
  });
});
