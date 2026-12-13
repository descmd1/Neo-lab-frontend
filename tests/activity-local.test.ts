import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it } from 'vitest';
import type { DeviceAuditRecord, ProductWithUnits, StockEvent, Unit } from '@/lib/api/contract';
import type { OutboxEntry } from '@/lib/db/local-db';
import { localActivity, type LocalActivityInput } from '@/lib/activity/local';
import { setNetworkSim } from '@/lib/api/mock/network';
import { discardUnsent, signOut } from '@/lib/auth/account';
import { can, getSession } from '@/lib/auth/session';
import { db } from '@/lib/db/local-db';
import { recordSale } from '@/lib/sync/actions';
import { pullChanges, syncNow } from '@/lib/sync/engine';
import { loadLocalView } from '@/lib/sync/local-stock';
import { acct, registerAccountSetup, signInAs } from './audit/account-helpers';

/**
 * FE-18.3 (Batch 4): the Activity screen's "On this phone, not sent yet" (outbox) and "Thrown away on this phone"
 * (deviceAudit discard records). Actor = the person the change belongs to; same shop only; money only with
 * cost.view; someone else's held changes show their kind only unless the reader may act on them (deleteRecords).
 */

// ---------- pure rules ----------

const kg: Unit = { id: 'u-kg', productId: 'p1', name: 'kg', factor: 1, isBase: true, isDefaultSale: true, allowFraction: true, sellPriceMinor: 120000 };
const garri: ProductWithUnits = { id: 'p1', name: 'Garri', category: 'Grains', reorderLevelBase: 0, isFavourite: false, updatedAt: '2026-12-01T00:00:00.000Z', units: [kg] };
const ME = { userId: 'u-owner', userName: 'Ngozi', businessId: 'b1' };
let seq = 0;
const ev = (id: string, type: StockEvent['type'], userId: string, at: string, payload: object, businessId = 'b1') =>
  ({ id, type, businessId, productId: 'p1', deviceId: 'd1', userId, occurredAt: at, payload }) as StockEvent;
const out = (e: StockEvent, status: OutboxEntry['status'] = 'pending', userId = e.userId): OutboxEntry =>
  ({ seq: ++seq, id: e.id, kind: 'event', status, createdAt: e.occurredAt, attempts: 0, userId, businessId: e.businessId, event: e });
const mut = (id: string, mutation: OutboxEntry['mutation'], userId: string, at: string, status: OutboxEntry['status'] = 'pending', businessId = 'b1'): OutboxEntry =>
  ({ seq: ++seq, id, kind: 'mutation', status, createdAt: at, attempts: 0, userId, businessId, mutation });

const sale = ev('s1', 'sale', 'u-owner', '2026-12-13T09:00:00.000Z', { unitId: 'u-kg', qty: 2, qtyBase: 2, unitPriceMinor: 120000, totalMinor: 240000 });
const delivery = ev('d1', 'stock_in', 'u-owner', '2026-12-13T08:00:00.000Z', { batchId: 'bt1', unitId: 'u-kg', qty: 10, qtyBase: 10, totalCostMinor: 900000 });
const amakaSale = ev('s2', 'sale', 'u-att', '2026-12-13T10:00:00.000Z', { unitId: 'u-kg', qty: 1, qtyBase: 1, unitPriceMinor: 120000, totalMinor: 120000 });
const record: DeviceAuditRecord = {
  id: 'rec1', at: '2026-12-13T11:00:00.000Z', deviceId: 'd1', businessId: 'b1', action: 'outbox.discard', byUserId: 'u-mgr', byUserName: 'Tunde', byRole: 'manager',
  ofUserId: 'u-att', ofUserName: 'Amaka', counts: { sale: 2 }, items: [
    { kind: 'sale', id: 'x1', productName: 'Garri', qty: 1, unitName: 'kg', occurredAt: '2026-12-13T07:00:00.000Z' },
    { kind: 'sale', id: 'x2', productName: 'Garri', qty: 3, unitName: 'kg', occurredAt: '2026-12-13T07:30:00.000Z' },
  ],
};

const base = (patch: Partial<LocalActivityInput> = {}): LocalActivityInput => ({
  me: ME,
  outbox: [
    out(sale), out(delivery, 'sending'), out(amakaSale),
    mut('m1', { kind: 'product.update', productId: 'p1', patch: { isFavourite: true } }, 'u-owner', '2026-12-13T09:30:00.000Z', 'rejected'),
    out(ev('acked', 'sale', 'u-owner', '2026-12-13T09:45:00.000Z', { unitId: 'u-kg', qty: 1, qtyBase: 1, unitPriceMinor: 1, totalMinor: 1 }), 'acked'),
    out(ev('other-shop', 'sale', 'u-owner', '2026-12-13T09:50:00.000Z', { unitId: 'u-kg', qty: 1, qtyBase: 1, unitPriceMinor: 1, totalMinor: 1 }, 'b2')),
    mut('m-audit', { kind: 'audit.record', record }, 'u-mgr', record.at),
  ],
  deviceAudit: [record, { ...record, id: 'rec-other-shop', businessId: 'b2' }],
  products: [garri],
  names: new Map([['u-att', 'Amaka'], ['u-mgr', 'Tunde']]),
  canViewCost: true,
  canSeeOthersDetails: true,
  ...patch,
});

describe('FE-18.3 "On this phone, not sent yet"', () => {
  it('lists the shop\'s unsent changes (waiting, sending, refused), newest first; not ones the shop has, not another shop\'s', () => {
    const { unsent } = localActivity(base());
    expect(unsent.map((e) => [e.id, e.status])).toEqual([['s2', 'waiting'], ['m1', 'refused'], ['s1', 'waiting'], ['d1', 'sending']]);
  });

  it('keeps the person who made each change (never the reader), with product, quantity, unit and time', () => {
    const { unsent } = localActivity(base());
    expect(unsent.find((e) => e.id === 's1')).toMatchObject({ userId: 'u-owner', userName: 'Ngozi', held: false, productName: 'Garri', qty: 2, unitName: 'kg', at: sale.occurredAt, summary: 'Sold 2 kg' });
    expect(unsent.find((e) => e.id === 's2')).toMatchObject({ userId: 'u-att', userName: 'Amaka', held: true });
    expect(unsent.find((e) => e.id === 'm1')).toMatchObject({ kind: 'product.update', userId: 'u-owner', productName: 'Garri', summary: 'Edited the favourite' });
  });

  it('shows money (sale total, delivery cost) only with cost.view', () => {
    const withCost = localActivity(base()).unsent;
    expect(withCost.find((e) => e.id === 's1')?.valueMinor).toBe(240000);
    expect(withCost.find((e) => e.id === 'd1')?.valueMinor).toBe(900000);
    const without = localActivity(base({ canViewCost: false })).unsent;
    expect(without.some((e) => 'valueMinor' in e)).toBe(false);
    expect(without.map((e) => e.id)).toEqual(withCost.map((e) => e.id));
  });

  it('someone else\'s held change shows its kind only (no product, quantity or value) for a reader who may not act on held changes', () => {
    const attendantView = localActivity(base({ me: { userId: 'u-att2', userName: 'Bisi', businessId: 'b1' }, canViewCost: false, canSeeOthersDetails: false })).unsent;
    for (const e of attendantView) {
      expect(e.held).toBe(true);
      expect(e).not.toHaveProperty('productName');
      expect(e).not.toHaveProperty('qty');
      expect(e).not.toHaveProperty('valueMinor');
    }
    expect(attendantView.find((e) => e.id === 's2')).toMatchObject({ userName: 'Amaka', summary: 'A sale' });
    // Owners and managers (deleteRecords) see the details of what they may throw away.
    expect(localActivity(base()).unsent.find((e) => e.id === 's2')).toMatchObject({ productName: 'Garri', qty: 1 });
  });

  it('a change that has just reached the shop (already in the shop\'s list on screen) is not shown twice', () => {
    expect(localActivity(base({ serverIds: new Set(['s1', 'd1']) })).unsent.map((e) => e.id)).toEqual(['s2', 'm1']);
  });

  it('applies the screen\'s filters: person, type and product', () => {
    expect(localActivity(base({ filters: { userId: 'u-att' } })).unsent.map((e) => e.id)).toEqual(['s2']);
    expect(localActivity(base({ filters: { type: 'stock_in' } })).unsent.map((e) => e.id)).toEqual(['d1']);
    expect(localActivity(base({ filters: { productId: 'p1', type: 'sale' } })).unsent.map((e) => e.id)).toEqual(['s2', 's1']);
    expect(localActivity(base({ filters: { productId: 'p-none' } })).unsent).toEqual([]);
  });

  it('an unknown person is "Someone", never the reader', () => {
    const { unsent } = localActivity(base({ names: new Map(), deviceAudit: [] }));
    expect(unsent.find((e) => e.id === 's2')?.userName).toBe('Someone');
  });
});

describe('FE-18.3 "Thrown away on this phone"', () => {
  it('shows each discard record of this shop as the action of the person who threw the changes away', () => {
    const { discards, unsent } = localActivity(base());
    expect(discards).toHaveLength(1);
    expect(discards[0]).toMatchObject({ id: 'rec1', kind: 'audit.record', userId: 'u-mgr', userName: 'Tunde', ofUserId: 'u-att', ofUserName: 'Amaka', counts: { sale: 2 }, summary: "Threw away 2 unsent changes (Amaka's)", notSentYet: true });
    expect(unsent.some((e) => e.kind === 'audit.record')).toBe(false); // its queued copy is not listed a second time
    expect(JSON.stringify(discards)).not.toMatch(/Minor|₦/);
  });

  it('item details of someone else\'s discarded changes only for readers who may act on held changes, or the person whose they were', () => {
    expect(localActivity(base()).discards[0].items).toHaveLength(2);
    const otherAttendant = localActivity(base({ me: { userId: 'u-att2', userName: 'Bisi', businessId: 'b1' }, canSeeOthersDetails: false })).discards[0];
    expect(otherAttendant.items).toBeUndefined();
    expect(otherAttendant.counts).toEqual({ sale: 2 });
    const amaka = localActivity(base({ me: { userId: 'u-att', userName: 'Amaka', businessId: 'b1' }, canSeeOthersDetails: false })).discards[0];
    expect(amaka.items).toHaveLength(2);
  });

  it('is "sent" once its copy for the shop has left the outbox; filters by person and type; none under a product filter', () => {
    expect(localActivity(base({ outbox: [] })).discards[0].notSentYet).toBe(false);
    expect(localActivity(base({ filters: { userId: 'u-mgr' } })).discards).toHaveLength(1);
    expect(localActivity(base({ filters: { userId: 'u-att' } })).discards).toHaveLength(0);
    expect(localActivity(base({ filters: { type: 'sale' } })).discards).toHaveLength(0);
    expect(localActivity(base({ filters: { type: 'audit.record' } })).discards).toHaveLength(1);
    expect(localActivity(base({ filters: { productId: 'p1' } })).discards).toHaveLength(0);
  });
});

// ---------- the real shared-phone flow (demo backend) ----------

async function phoneActivity() {
  const s = getSession()!;
  const d = db();
  const view = await loadLocalView();
  return localActivity({
    me: { userId: s.user.id, userName: s.user.name, businessId: s.business.id },
    outbox: await d.outbox.toArray(), deviceAudit: await d.deviceAudit.toArray(),
    names: new Map((await d.users.toArray()).map((u) => [u.id, u.name])), products: view.products, state: view.state,
    canViewCost: can(s.user.role, 'viewCost'), canSeeOthersDetails: can(s.user.role, 'deleteRecords'),
  });
}

describe('FE-18.3 on a shared phone (demo backend)', () => {
  registerAccountSetup();

  it('offline changes are listed under their maker; kept on sign-out they show as held for the next person; once sent they leave the section', async () => {
    const amaka = await signInAs('attendant');
    await pullChanges();
    const p = (await loadLocalView()).products[0];
    setNetworkSim({ offline: true });
    const e = await recordSale(p, p.units.find((u) => u.isDefaultSale) ?? p.units[0], 1);
    let mine = await phoneActivity();
    expect(mine.unsent).toHaveLength(1);
    expect(mine.unsent[0]).toMatchObject({ id: e.id, userId: amaka.user.id, userName: 'Amaka', status: 'waiting', held: false, productName: p.name });
    expect(mine.unsent[0]).not.toHaveProperty('valueMinor'); // an attendant has no cost.view
    await signOut('keep');
    setNetworkSim({ offline: false });

    const owner = await signInAs('owner');
    await pullChanges();
    const asOwner = await phoneActivity();
    expect(asOwner.unsent[0]).toMatchObject({ id: e.id, userId: amaka.user.id, userName: 'Amaka', held: true, productName: p.name });
    expect(asOwner.unsent[0].userId).not.toBe(owner.user.id);
    expect(typeof asOwner.unsent[0].valueMinor).toBe('number'); // the owner has cost.view
    await syncNow(); // held: never sent under the owner
    expect((await phoneActivity()).unsent.map((x) => x.id)).toEqual([e.id]);

    await signInAs('attendant');
    await syncNow();
    await pullChanges();
    mine = await phoneActivity();
    expect(mine.unsent).toEqual([]);
    expect((await acct.client.getActivity({ type: 'sale', limit: 5 })).entries[0]).toMatchObject({ id: e.id, userName: 'Amaka' });
  });

  it('a discard on a shared phone appears under the person who threw the changes away, with whose they were, and no cost', async () => {
    const amaka = await signInAs('attendant');
    await pullChanges();
    const p = (await loadLocalView()).products[0];
    setNetworkSim({ offline: true });
    await recordSale(p, p.units.find((u) => u.isDefaultSale) ?? p.units[0], 2);
    await signOut('keep');
    setNetworkSim({ offline: false });

    const tunde = await signInAs('manager');
    await pullChanges(); // as the app does after a sign-in (the person change wiped the cached products)
    await discardUnsent({ ofUserId: amaka.user.id, ofUserName: 'Amaka' });
    const after = await phoneActivity();
    expect(after.unsent).toEqual([]);
    let discards = after.discards;
    expect(discards).toHaveLength(1);
    expect(discards[0]).toMatchObject({ userId: tunde.user.id, userName: 'Tunde', ofUserId: amaka.user.id, ofUserName: 'Amaka', notSentYet: true });
    expect(discards[0].items?.[0]).toMatchObject({ kind: 'sale', productName: p.name, qty: 2 });
    expect(JSON.stringify(discards)).not.toMatch(/Minor/);
    await syncNow();
    ({ discards } = await phoneActivity());
    expect(discards[0].notSentYet).toBe(false);

    // Amaka later sees the record of her own discarded changes, details included.
    await signInAs('attendant');
    ({ discards } = await phoneActivity());
    expect(discards[0]).toMatchObject({ userName: 'Tunde', ofUserName: 'Amaka' });
    expect(discards[0].items).toHaveLength(1);
  });
});
